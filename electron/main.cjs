// Główny proces Electrona — JARVIS na komputer (Linux AppImage/.deb + Windows .exe), pełna wersja.
const { app, BrowserWindow, shell, session, Menu, Tray, nativeImage, safeStorage, ipcMain, desktopCapturer, screen, globalShortcut, clipboard, Notification } = require("electron");
if (process.env.JARVIS_USER_DATA_DIR) {
  // Izolowany profil testowy, aby nie kolidować z uruchomioną instancją użytkownika
  app.setPath("userData", process.env.JARVIS_USER_DATA_DIR);
}
// JARVIS Omni-Owner v3: przenośny profil na USB — osobne userData + sessionData per host PRZED ready i PRZED blokadą instancji.
let portableHostInfo = { active: false, reason: "init" };
try {
  const portableHost = require("./portable-host.cjs");
  portableHostInfo = portableHost.applyPortableHostPaths(app);
  portableHost.maybeApplyPasswordStore(app);
} catch (e) {
  portableHostInfo = { active: false, reason: "error", error: String(e && e.message ? e.message : e) };
}
const path = require("path");
const fs = require("fs");
const { fileURLToPath } = require("url");
const { spawn, exec } = require("child_process");
const os = require("os");

function requireElectronModule(fileName) {
  const localPath = path.join(__dirname, fileName);
  if (fs.existsSync(localPath)) return require(localPath);
  const resBase = typeof process.resourcesPath === "string" ? process.resourcesPath : "";
  if (resBase) {
    const bridgePath = path.join(resBase, "laptop-bridge", fileName);
    if (fs.existsSync(bridgePath)) return require(bridgePath);
  }
  return require(`./${fileName}`);
}

const { launchLinux, listInstalledLinuxApps } = requireElectronModule("launch-app.cjs");
const { createLinuxKeyboard } = requireElectronModule("linux-keyboard.cjs");
const {
  linuxPower,
  linuxVolume,
  linuxVolumeStatus,
  linuxVolumeControl,
  linuxMedia,
  detectLinuxGpu,
  readLinuxDistro,
  linuxDiagnostics,
  linuxHardwareHealth,
  linuxAudioDevices,
  linuxSetAudioDevice,
  linuxOptimizeHeadsetAudio,
  linuxDisplayControl,
  linuxProcesses,
  linuxNetworkStatus,
  linuxScreenOcr,
  linuxRunSafeCommand,
  clampWindowBounds,
  linuxClipboardRead,
  linuxClipboardWrite,
} = requireElectronModule("linux-system.cjs");
const {
  resolveXdgUserDir,
  listLocalDir,
  searchLocalFiles,
  readLocalFile,
  writeLocalFile,
  manageLocalPath,
} = requireElectronModule("linux-files.cjs");
const {
  readLocalDocument,
  convertLocalDocument,
  convertLocalMedia,
  getWorkstationProfile,
} = requireElectronModule("linux-docs.cjs");
const { createImpulsBridge } = requireElectronModule("impuls-bridge.cjs");
const { createDesktopPilot } = requireElectronModule("desktop-pilot.cjs");
const { createUiTreeInspector } = requireElectronModule("ui-tree.cjs");
const { createDesktopDoctor, sweepStaleRuntimeArtifacts } = requireElectronModule("desktop-doctor.cjs");
const { createDocBrainFts5 } = requireElectronModule("doc-brain-fts5.cjs");
const { createSafeStorageVault } = requireElectronModule("safe-storage-vault.cjs");
const { createDownloadsGuardian } = requireElectronModule("downloads-guardian.cjs");
const { createRollbackStaging } = require("./rollback-staging.cjs");
const { createNervousSystem } = require("./nervous-system.cjs");
const { createCloudBackupManager } = require("./cloud-backup.cjs");
const { prepareAndPairBrowserBridge, installBrowserExtensionPackage } = requireElectronModule("browser-bridge-installer.cjs");
const { detectTailscaleStatus } = requireElectronModule("tailscale-mesh.cjs");
const START_IN_TRAY = process.argv.includes("--tray") || process.argv.includes("--minimized");
const { createWhisperHud } = requireElectronModule("whisper-hud.cjs");
const { detectHardwareTier } = requireElectronModule("hardware-tier.cjs");
const { createTelegramBridge } = requireElectronModule("telegram-bridge.cjs");
const { createTmuxManager } = requireElectronModule("tmux-manager.cjs");
const { createContextEngine } = requireElectronModule("context-engine.cjs");
const { createDesktopEventEngine } = requireElectronModule("event-engine.cjs");
const { createGhostOverlayManager } = requireElectronModule("ghost-overlay.cjs");
const { createAetherCompanionController } = require("./aether-companion.cjs");
const { createFoveatedCropper } = requireElectronModule("foveated-crop.cjs");
const linuxKeyboard = createLinuxKeyboard();
const { createWorkspaceTools } = require("./workspace-tools.cjs");
const { createStdioMcpManager } = require("./mcp-stdio.cjs");
const { createLocalOllamaManager } = require("./local-ollama.cjs");
const { createLocalSiteOsManager } = require("./local-siteos.cjs");
const { createLocalForgeManager } = require("./local-forge.cjs");
const { createLocalLiveManager } = require("./local-live.cjs");
const { createWindowRegistry } = require("./window-registry.cjs");
const {
  downloadReleaseAsset,
  isPathInsideDir,
  fetchAllowedReleaseJson,
  resolveManifestSha256ForAsset,
  verifyFileSha256,
  detectLinuxInstallKind,
  buildLinuxAppImageLaunchSpec,
  installAppImageInPlace,
  getAppImageRollbackInfo,
  rollbackAppImageInPlace,
  installDebPackageConfirmed,
} = require("./updater-native.cjs");
const { createBrowserBridgeService } = require("./browser-bridge.cjs");
const { createGoalService } = require("./goal-service.cjs");
const { createMonitorConnectors } = require("./monitor-connectors.cjs");
const colabAuto = require("./colab-auto.cjs");
const kaggleBridge = require("./kaggle-bridge.cjs");
const { createAntigravityK53Manager } = require("./antigravity-k53.cjs");
const {
  createMainEnvVault,
  executeCloudLlmRequest,
  validateAllowedCloudUrl,
  injectVaultHeaders,
  ensureRamRuntimeDir,
  inspectCpuCapabilities,
} = require("./main-env-vault.cjs");
const localOllama = createLocalOllamaManager();
let mainEnvVaultInstance = null;
function getMainEnvVault() {
  if (!mainEnvVaultInstance) {
    mainEnvVaultInstance = createMainEnvVault({
      getUserDataDir: () => {
        try { return app.getPath("userData"); } catch { return ""; }
      },
      repoRoot: path.resolve(__dirname, ".."),
    });
    mainEnvVaultInstance.reload();
  }
  return mainEnvVaultInstance;
}

let safeVaultInstance = null;
function getSafeVault() {
  if (!safeVaultInstance) {
    safeVaultInstance = createSafeStorageVault({
      safeStorage,
      storageDir: path.join(os.homedir(), ".config", "jarvis"),
    });
  }
  return safeVaultInstance;
}

let downloadsGuardianInstance = null;
function getDownloadsGuardian() {
  if (!downloadsGuardianInstance) {
    downloadsGuardianInstance = createDownloadsGuardian({
      docBrain: getDocBrain(),
      onEvent: (entry) => {
        try {
          if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
            mainWindow.webContents.send("jarvis:downloads-guardian-event", entry);
          }
        } catch {
          /* ignore */
        }
      },
    });
  }
  return downloadsGuardianInstance;
}

let impulsBridgeInstance = null;
function getImpulsBridge() {
  if (!impulsBridgeInstance) {
    impulsBridgeInstance = createImpulsBridge({
      storageDir: path.join(app.getPath("userData"), "impuls-akademia"),
      encrypt: (plain) => {
        const sv = getSafeVault();
        if (!sv.isAvailable()) {
          throw new Error("Brak bezpiecznego magazynu kluczy (safeStorage / Sovereign Seal).");
        }
        return sv.encryptString(String(plain));
      },
      decrypt: (buf) => {
        const sv = getSafeVault();
        if (!sv.isAvailable()) {
          throw new Error("Brak bezpiecznego magazynu kluczy (safeStorage / Sovereign Seal).");
        }
        return sv.decryptString(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
      },
    });
  }
  return impulsBridgeInstance;
}

function redactCrashSecrets(text) {
  let out = String(text || "");
  try {
    out = getMainEnvVault().redactText(out);
  } catch {
    /* ignore */
  }
  return out
    .replace(/AIza[0-9A-Za-z_-]{30,}/g, "[REDACTED:google]")
    .replace(/\b(?:KGAT|KGRT)_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_TOKEN]")
    .replace(/\b(?:nvapi-|xai-|csk-|mstrl_|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gsk_[A-Za-z0-9]{20,})[A-Za-z0-9._~+/-]*/g, "[REDACTED:key]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{10,}=*/gi, "Bearer [REDACTED:token]");
}

function appendCrashShieldLog(scope, err) {
  try {
    const logPath = path.join(app.getPath("userData"), "crash-shield.log");
    try {
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > 262144) {
        fs.renameSync(logPath, `${logPath}.1`);
      }
    } catch { /* ignore */ }
    const msg = redactCrashSecrets(err && err.stack ? err.stack : err && err.message ? err.message : String(err || ""));
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] [${scope}] ${msg}\n`, "utf8");
  } catch {
    /* ignore */
  }
}

process.on("unhandledRejection", (reason) => {
  appendCrashShieldLog("main:unhandledRejection", reason);
});

process.on("uncaughtException", (err) => {
  appendCrashShieldLog("main:uncaughtException", err);
});

// Na Linuxie automatycznie dopasuj backend X11/Wayland (Ozone) zamiast twardego XWayland.
if (process.platform === "linux") {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
}

const STATE_FILE = path.join(app.getPath("userData"), "window-state.json");

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
  } catch {
    return { width: 1100, height: 820 };
  }
}
function saveState(win) {
  try {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    fs.writeFileSync(STATE_FILE, JSON.stringify(b));
  } catch {
    /* ignore */
  }
}

let mainWindow = null;
let siteOsManager = null;
let forgeManager = null;
let liveManager = null;
let stdioMcp = null;
let closingStdioMcp = false;
let isQuittingForUpdate = false;
let agyK53Manager = null;

function resolveDebInstalledBinary() {
  for (const cand of ["/opt/JARVIS/jarvis-ai-assistant", "/usr/bin/jarvis-ai-assistant", "/opt/JARVIS/jarvis", "/usr/bin/jarvis"]) {
    if (fs.existsSync(cand)) return cand;
  }
  return process.execPath;
}

function relaunchIntoUpdatedBinary(command, args = [], env = process.env) {
  isQuittingForUpdate = true;
  try { app.releaseSingleInstanceLock(); } catch { /* ignore */ }
  const childEnv = { ...(env || {}), JARVIS_UPDATING_WAIT_LOCK: "1" };
  const finalArgs = Array.isArray(args) && args.includes("--jarvis-relaunch")
    ? args
    : [...(Array.isArray(args) ? args : []), "--jarvis-relaunch"];
  const child = spawn(command, finalArgs, { detached: true, stdio: "ignore", env: childEnv });
  child.unref();
  setTimeout(() => {
    try { app.quit(); } catch { /* ignore */ }
    const hardExit = setTimeout(() => process.exit(0), 1000);
    if (typeof hardExit.unref === "function") hardExit.unref();
  }, 120);
}

function getAgyK53Manager() {
  if (!agyK53Manager) {
    agyK53Manager = createAntigravityK53Manager({
      rootDir: path.resolve(__dirname, ".."),
      resourcesDir: process.resourcesPath || path.resolve(__dirname, ".."),
      onOutput: (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("jarvis:agy-output", payload);
        }
      },
      onExit: (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("jarvis:agy-exit", payload);
        }
      },
    });
  }
  return agyK53Manager;
}

function siteOsPaths() {
  const base = path.join(app.getPath("userData"), "site-os");
  return {
    script: app.isPackaged
      ? path.join(process.resourcesPath, "site-os", "server.mjs")
      : path.join(__dirname, "..", "site-os", "server.mjs"),
    data: path.join(base, "data"),
    runtime: path.join(base, "runtime"),
    tools: path.join(base, "tools"),
  };
}

function localSiteOs() {
  if (!siteOsManager) siteOsManager = createLocalSiteOsManager({ paths: siteOsPaths() });
  return siteOsManager;
}

function forgePaths() {
  const base = path.join(app.getPath("userData"), "jarvis-forge");
  return {
    script: app.isPackaged
      ? path.join(process.resourcesPath, "forge", "server.mjs")
      : path.join(__dirname, "..", "forge", "server.mjs"),
    runtime: path.join(base, "runtime"),
    defaultRepo: app.isPackaged ? path.join(app.getPath("documents"), "JARVIS Workspace") : path.join(__dirname, ".."),
  };
}

function localForge() {
  if (!forgeManager) forgeManager = createLocalForgeManager({ paths: forgePaths() });
  return forgeManager;
}

function livePaths() {
  const base = path.join(app.getPath("userData"), "jarvis-live");
  return {
    script: app.isPackaged
      ? path.join(process.resourcesPath, "live-voice", "server.mjs")
      : path.join(__dirname, "..", "live-voice", "server.mjs"),
    runtime: path.join(base, "runtime"),
    dbPath: path.join(base, "memory.sqlite"),
    defaultRepo: app.isPackaged ? path.join(app.getPath("documents"), "JARVIS Workspace") : path.join(__dirname, ".."),
  };
}

function localLive() {
  if (!liveManager) liveManager = createLocalLiveManager({ paths: livePaths() });
  return liveManager;
}

async function startSiteOs({ tunnel = false } = {}) {
  const result = await localSiteOs().ensure("http://127.0.0.1:3210", { tunnel });
  if (!result.ok) return result;
  await shell.openExternal(result.url);
  return result;
}

// Przywołanie JARVIS-a nad każdą aplikacją (globalny skrót systemowy).
function summonWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Obserwator schowka (opt-in z ustawień aplikacji): co 1,5 s sprawdza, czy
// skopiowano NOWY tekst i wysyła go do interfejsu — JARVIS proaktywnie
// proponuje akcję w dyskretnym widgecie. Nic nie wychodzi do sieci samo.
let clipTimer = null;
let clipLast = "";
function setClipWatch(enabled) {
  if (clipTimer) {
    clearInterval(clipTimer);
    clipTimer = null;
  }
  if (!enabled) return;
  clipLast = clipboard.readText() || ""; // baza — nie reagujemy na to, co już jest
  clipTimer = setInterval(() => {
    try {
      const t = (clipboard.readText() || "").trim();
      if (!t || t === clipLast || t.length < 12 || t.length > 8000) {
        if (t && t !== clipLast) clipLast = t;
        return;
      }
      clipLast = t;
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
        mainWindow.webContents.send("jarvis:clipboard", t.slice(0, 4000));
      }
    } catch {
      /* schowek chwilowo niedostępny */
    }
  }, 1500);
}

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, "../dist/icon-192.png"),
    path.join(__dirname, "../public/icon-192.png"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

let appTray = null;
let forgeWindow = null;
let forgeStateSaveTimer = null;
let windowRegistryInstance = null;

function getWindowRegistry() {
  if (!windowRegistryInstance) {
    windowRegistryInstance = createWindowRegistry({
      app,
      BrowserWindow,
      screen,
      shell,
      clampWindowBounds,
      resolveAppIcon,
      preloadPath: path.join(__dirname, "preload.cjs"),
      distDir: path.resolve(__dirname, "../dist"),
      getMainWindow: () => mainWindow,
      summonMainWindow: () => summonWindow(),
      logError: appendCrashShieldLog,
    });
  }
  return windowRegistryInstance;
}

function getAllTrustedWindows() {
  const out = [];
  if (mainWindow && !mainWindow.isDestroyed()) out.push(mainWindow);
  if (forgeWindow && !forgeWindow.isDestroyed()) out.push(forgeWindow);
  if (windowRegistryInstance) {
    const extra = windowRegistryInstance.getAllBrowserWindows();
    for (let i = 0; i < extra.length; i++) {
      if (out.indexOf(extra[i]) < 0) out.push(extra[i]);
    }
  }
  return out;
}

function listAllOpenWindowsSnapshot() {
  const rows = getWindowRegistry().listWindows();
  if (forgeWindow && !forgeWindow.isDestroyed() && !rows.some((r) => r.moduleId === "forge")) {
    rows.push({
      moduleId: "forge",
      title: "JARVIS Forge · Sovereign Matrix Workbench",
      mode: "standalone",
      isFocused: Boolean(forgeWindow.isFocused()),
      isMinimized: Boolean(forgeWindow.isMinimized()),
      isMaximized: Boolean(forgeWindow.isMaximized()),
      isFullScreen: Boolean(forgeWindow.isFullScreen()),
    });
  }
  return rows;
}

function broadcastAllWindowsChanged() {
  const snapshot = listAllOpenWindowsSnapshot();
  const targets = getAllTrustedWindows();
  for (let i = 0; i < targets.length; i++) {
    try {
      targets[i].webContents.send("jarvis:windows-changed", snapshot);
    } catch {
      /* okno mogło zostać zamknięte */
    }
  }
}

function broadcastSyncAllWindows(senderWebContents, msg) {
  if (!msg || typeof msg !== "object") return { ok: false, error: "invalid_payload" };
  const allowedTopics = new Set([
    "store:data",
    "store:settings",
    "workspace:state",
    "layout:config",
    "tasks:autonomous",
    "tools:status",
    "multiwindow:prefs",
  ]);
  const topic = String(msg.topic || "").trim();
  if (!allowedTopics.has(topic)) return { ok: false, error: "disallowed_topic" };
  const envelope = {
    topic,
    payload: msg.payload === undefined ? null : msg.payload,
    sourceId: typeof msg.sourceId === "string" ? msg.sourceId.slice(0, 80) : "",
    ts: Number(msg.ts) || Date.now(),
  };
  let delivered = 0;
  const targets = getAllTrustedWindows();
  for (let i = 0; i < targets.length; i++) {
    const wc = targets[i].webContents;
    if (!wc || wc === senderWebContents) continue;
    try {
      wc.send("jarvis:window-sync", envelope);
      delivered++;
    } catch {
      /* pomiń zamykane okno */
    }
  }
  return { ok: true, delivered };
}

function forgeWindowStatePath() {
  return path.join(app.getPath("userData"), "forge-window-state.json");
}

function loadForgeWindowState() {
  const fallback = { width: 1520, height: 940, maximized: false, fullScreen: false };
  try {
    const raw = fs.readFileSync(forgeWindowStatePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const clamped = clampWindowBounds(
      {
        width: Math.max(1080, Number(parsed.width) || fallback.width),
        height: Math.max(680, Number(parsed.height) || fallback.height),
        x: typeof parsed.x === "number" ? parsed.x : undefined,
        y: typeof parsed.y === "number" ? parsed.y : undefined,
      },
      screen.getAllDisplays(),
    );
    return {
      width: Math.max(1080, clamped.width || fallback.width),
      height: Math.max(680, clamped.height || fallback.height),
      ...(typeof clamped.x === "number" ? { x: clamped.x, y: clamped.y } : {}),
      maximized: Boolean(parsed.maximized),
      fullScreen: Boolean(parsed.fullScreen),
    };
  } catch {
    return fallback;
  }
}

function saveForgeWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const fullScreen = win.isFullScreen();
    const bounds = maximized || fullScreen ? win.getNormalBounds() : win.getBounds();
    const payload = {
      width: Math.max(1080, Number(bounds.width) || 1520),
      height: Math.max(680, Number(bounds.height) || 940),
      x: Math.round(Number(bounds.x) || 0),
      y: Math.round(Number(bounds.y) || 0),
      maximized,
      fullScreen,
      updatedAt: new Date().toISOString(),
    };
    const filePath = forgeWindowStatePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch {
    /* izolacja błędu zapisu geometrii okna */
  }
}

function scheduleSaveForgeWindowState(win) {
  if (forgeStateSaveTimer) clearTimeout(forgeStateSaveTimer);
  forgeStateSaveTimer = setTimeout(() => {
    forgeStateSaveTimer = null;
    saveForgeWindowState(win);
  }, 350);
}

function sanitizeForgeSection(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(s) ? s : "";
}

function openForgeWindow(opts = {}) {
  const section = sanitizeForgeSection(opts && opts.section);
  if (forgeWindow && !forgeWindow.isDestroyed()) {
    if (forgeWindow.isMinimized()) forgeWindow.restore();
    forgeWindow.show();
    forgeWindow.focus();
    if (section) {
      forgeWindow.webContents.send("jarvis:forge-navigate", { section });
    }
    return {
      ok: true,
      reused: true,
      windowState: {
        maximized: forgeWindow.isMaximized(),
        fullScreen: forgeWindow.isFullScreen(),
      },
    };
  }
  const saved = loadForgeWindowState();
  const icon = resolveAppIcon();
  forgeWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    ...(typeof saved.x === "number" ? { x: saved.x, y: saved.y } : {}),
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: "#050A09",
    autoHideMenuBar: true,
    ...(icon ? { icon } : {}),
    title: "JARVIS Forge · Sovereign Matrix Workbench",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  const win = forgeWindow;
  let revealed = false;
  let revealTimer = null;
  const reveal = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (saved.maximized) win.maximize();
    if (saved.fullScreen) win.setFullScreen(true);
    win.show();
    win.focus();
    if (section) {
      win.webContents.send("jarvis:forge-navigate", { section });
    }
    broadcastAllWindowsChanged();
  };
  win.once("ready-to-show", reveal);
  revealTimer = setTimeout(reveal, 1600);

  win.on("focus", () => broadcastAllWindowsChanged());
  win.on("blur", () => broadcastAllWindowsChanged());

  for (const ev of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
    win.on(ev, () => scheduleSaveForgeWindowState(win));
  }
  win.on("close", () => {
    if (forgeStateSaveTimer) {
      clearTimeout(forgeStateSaveTimer);
      forgeStateSaveTimer = null;
    }
    saveForgeWindowState(win);
  });

  const distDir = path.resolve(__dirname, "../dist");
  const allowForgeNav = (e, rawUrl) => {
    try {
      if (typeof rawUrl !== "string" || !rawUrl.startsWith("file://")) { e.preventDefault(); return; }
      const clean = rawUrl.split("#")[0].split("?")[0];
      const target = path.resolve(fileURLToPath(clean));
      const rel = path.relative(distDir, target);
      if (rel !== "" && (rel.startsWith("..") || path.isAbsolute(rel))) e.preventDefault();
    } catch {
      e.preventDefault();
    }
  };
  win.webContents.on("will-navigate", allowForgeNav);
  win.webContents.on("will-redirect", allowForgeNav);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.on("closed", () => {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (forgeStateSaveTimer) {
      clearTimeout(forgeStateSaveTimer);
      forgeStateSaveTimer = null;
    }
    forgeWindow = null;
    broadcastAllWindowsChanged();
  });
  win.loadFile(path.join(__dirname, "../dist/index.html"), { hash: "forge" });
  broadcastAllWindowsChanged();
  return { ok: true, reused: false, windowState: { maximized: saved.maximized, fullScreen: saved.fullScreen } };
}

function ensureTray() {
  if (appTray) return;
  try {
    const iconPath = resolveAppIcon();
    const img = iconPath ? nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 }) : nativeImage.createEmpty();
    appTray = new Tray(img);
    appTray.setToolTip("JARVIS AI · Ctrl+Alt+J");
    appTray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Pokaż JARVIS (Ctrl+Alt+J)", click: () => summonWindow() },
        { label: "⚒ Otwórz Jarvis Forge Workbench (osobne okno)", click: () => openForgeWindow() },
        { label: "🧠 World Brain (osobne okno)", click: () => getWindowRegistry().openWindow("worldBrain") },
        { label: "✅ Zadania (osobne okno)", click: () => getWindowRegistry().openWindow("tasks") },
        { label: "⚙ Ustawienia (osobne okno)", click: () => getWindowRegistry().openWindow("settings") },
        {
          label: "Tryb głosowy (Ctrl+Alt+V)",
          click: () => {
            summonWindow();
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("jarvis:voicemode");
          },
        },
        {
          label: "✨ Pływający Szept (Alt+Shift+J)",
          click: () => {
            if (whisperHudInstance) void whisperHudInstance.toggle().catch(() => {});
          },
        },
        {
          label: "⏪ Cofnij ostatnią zmianę pliku",
          click: () => {
            if (rollbackStagingInstance) {
              const r = rollbackStagingInstance.restoreLatestSnapshot();
              try {
                if (Notification.isSupported()) {
                  new Notification({
                    title: "JARVIS Time-Travel",
                    body: r && r.ok
                      ? `Przywrócono plik: ${path.basename(r.restoredPath || "")}`
                      : "Brak migawek plików do cofnięcia.",
                  }).show();
                }
              } catch { /* ignore */ }
            }
          },
        },
        {
          label: "↻ Napraw połączenia / Zwolnij RAM",
          click: () => {
            if (nervousSystemInstance) void nervousSystemInstance.healNow({ reason: "tray", trimRam: true }).catch(() => {});
          },
        },
        {
          label: "☁ Kopia w chmurze teraz",
          click: () => {
            if (cloudBackupInstance) {
              void cloudBackupInstance.runBackupNow({ reason: "tray" }).then((r) => {
                try {
                  if (Notification.isSupported()) {
                    new Notification({
                      title: "JARVIS Cloud Backup",
                      body: (r && r.summary) || (r && r.ok ? "Kopia zapisana w chmurze." : "Błąd kopii w chmurze."),
                    }).show();
                  }
                } catch { /* ignore */ }
              }).catch(() => {});
            }
          },
        },
        {
          label: "🔍 Odśwież indeks plików (FTS5)",
          click: () => {
            void getDocBrain().indexAll().catch(() => {});
          },
        },
        {
          label: "🎧 Wyrównaj zestaw słuchawkowy (Jabra/USB)",
          click: () => {
            if (process.platform === "linux") void linuxOptimizeHeadsetAudio({}).catch(() => {});
          },
        },
        {
          label: "📥 Strażnik ~/Pobrane: aktywny",
          click: () => {
            const dg = getDownloadsGuardian();
            if (dg.status().running) dg.stop();
            else dg.start();
          },
        },
        { type: "separator" },
        { label: "Zamknij JARVIS", click: () => app.quit() },
      ]),
    );
    appTray.on("click", () => summonWindow());
  } catch {
    /* Środowisko bez zasobnika systemowego (np. minimalny WM/headless) — pomijamy bez błędu. */
    appTray = null;
  }
}

function createWindow() {
  const st = clampWindowBounds(loadState(), screen.getAllDisplays());
  const icon = resolveAppIcon();
  mainWindow = new BrowserWindow({
    width: st.width,
    height: st.height,
    ...(typeof st.x === "number" ? { x: st.x, y: st.y } : {}),
    minWidth: 380,
    minHeight: 560,
    show: !START_IN_TRAY,
    backgroundColor: "#050A09",
    autoHideMenuBar: true,
    ...(icon ? { icon } : {}),
    title: "JARVIS",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // izolacja renderera (mostek IPC przez preload pozostaje)
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));

  const appDistDir = path.resolve(__dirname, "../dist");
  const isTrustedAppFileUrl = (rawUrl) => {
    try {
      if (typeof rawUrl !== "string" || !rawUrl.startsWith("file://")) return false;
      const target = path.resolve(fileURLToPath(rawUrl));
      const rel = path.relative(appDistDir, target);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    } catch {
      return false;
    }
  };

  // Twarda blokada nawigacji: renderer nie może opuścić własnego katalogu dist/ (inaczej
  // lokalny plik HTML z Pobranych lub wroga strona przejęłaby mostek jarvisDesktop).
  const allowNav = (e, url) => { if (!isTrustedAppFileUrl(url)) e.preventDefault(); };
  mainWindow.webContents.on("will-navigate", allowNav);
  mainWindow.webContents.on("will-redirect", allowNav);

  // Linki zewnętrzne (Spotify, YouTube, mapy itd.) → przeglądarka systemowa.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (pendingDeepLink && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("jarvis:deep-link", pendingDeepLink);
    }
    if (pendingAutoLive && mainWindow && !mainWindow.isDestroyed()) {
      pendingAutoLive = false;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          summonWindow();
          mainWindow.webContents.send("jarvis:open-live-autonomous", {
            model: "nvidia/nemotron-3-ultra-550b-a55b",
            provider: "nvidia",
          });
        }
      }, 900);
    }
  });

  let renderCrashCount = 0;
  let lastRenderCrashAt = 0;
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    const reason = details && details.reason ? String(details.reason) : "unknown";
    if (reason === "clean-exit") return;
    appendCrashShieldLog("renderer:gone", `reason=${reason} exitCode=${details?.exitCode ?? "?"}`);
    const now = Date.now();
    if (now - lastRenderCrashAt > 120_000) renderCrashCount = 0;
    lastRenderCrashAt = now;
    if (renderCrashCount >= 3) return;
    renderCrashCount++;
    setTimeout(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
        } else {
          createWindow();
        }
      } catch (err) {
        appendCrashShieldLog("renderer:recover-failed", err);
      }
    }, 350);
  });

  let didRetryLoad = false;
  mainWindow.webContents.on("did-fail-load", (_e, errorCode, errorDesc, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || didRetryLoad) return;
    didRetryLoad = true;
    appendCrashShieldLog("renderer:did-fail-load", `code=${errorCode} desc=${errorDesc}`);
    setTimeout(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
        }
      } catch {
        /* ignore */
      }
    }, 400);
  });

  ["resize", "move"].forEach((ev) => mainWindow.on(ev, () => saveState(mainWindow)));
  mainWindow.on("close", () => {
    saveState(mainWindow);
    if (windowRegistryInstance) windowRegistryInstance.persistSessionBeforeQuit();
  });
  mainWindow.on("focus", () => broadcastAllWindowsChanged());
  mainWindow.on("closed", () => {
    mainWindow = null;
    if (ghostOverlayInstance) ghostOverlayInstance.destroy();
    broadcastAllWindowsChanged();
  });
}

function buildMenu() {
  const template = [
    {
      label: "JARVIS",
      submenu: [
        { role: "reload", label: "Odśwież" },
        // DevTools tylko w buildzie deweloperskim — w produkcji ułatwiają wyciek kluczy/tokenów.
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Narzędzia deweloperskie" }]),
        { type: "separator" },
        { role: "quit", label: "Zamknij" },
      ],
    },
    {
      label: "Edycja",
      submenu: [
        { role: "undo", label: "Cofnij" },
        { role: "redo", label: "Ponów" },
        { type: "separator" },
        { role: "cut", label: "Wytnij" },
        { role: "copy", label: "Kopiuj" },
        { role: "paste", label: "Wklej" },
        { role: "selectAll", label: "Zaznacz wszystko" },
      ],
    },
    {
      label: "Widok",
      submenu: [
        { role: "zoomIn", label: "Powiększ" },
        { role: "zoomOut", label: "Pomniejsz" },
        { role: "resetZoom", label: "Reset powiększenia" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Pełny ekran" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Sterowanie komputerem (most z renderer → system) ---

// Mapowanie przyjaznych nazw na polecenia/protokoły Windows.
const WIN_APPS = {
  spotify: "spotify:", chrome: "chrome", firefox: "firefox", edge: "msedge",
  notatnik: "notepad", notepad: "notepad", kalkulator: "calc", calc: "calc", calculator: "calc",
  eksplorator: "explorer", explorer: "explorer", pliki: "explorer", files: "explorer",
  cmd: "cmd", terminal: "wt", word: "winword", excel: "excel", powerpoint: "powerpnt",
  paint: "mspaint", malowanie: "mspaint", ustawienia: "ms-settings:", settings: "ms-settings:",
  aparat: "microsoft.windows.camera:", camera: "microsoft.windows.camera:",
  sklep: "ms-windows-store:", store: "ms-windows-store:", task: "taskmgr", menedzer: "taskmgr",
};

// Naciśnięcie klawisza systemowego (głośność/multimedia) przez keybd_event.
// SendKeys nie obsługuje klawiszy multimedialnych — używamy P/Invoke z pliku .ps1
// (omija problemy z cudzysłowami) i działa globalnie, niezależnie od aktywnego okna.
let keyScriptPath = null;
function ensureKeyScript() {
  if (keyScriptPath) return keyScriptPath;
  const p = path.join(os.tmpdir(), "jarvis-key.ps1");
  const ps =
    "param([int]$Vk)\n" +
    "Add-Type -Name JK -Namespace W -MemberDefinition '[DllImport(\"user32.dll\")]public static extern void keybd_event(byte b,byte s,uint f,System.UIntPtr e);'\n" +
    "[W.JK]::keybd_event($Vk,0,0,[System.UIntPtr]::Zero)\n";
  fs.writeFileSync(p, ps, { mode: 0o600 });
  keyScriptPath = p;
  return p;
}
function pressVk(vk) {
  const p = ensureKeyScript();
  exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${p}" ${vk}`);
}

// Wysyłanie tekstu/skrótów przez SendKeys (.ps1 + base64 = brak problemów z cudzysłowami).
// Opcjonalna aktywacja okna po tytule (AppActivate) — pozwala pisać do innej aplikacji.
let sendScriptPath = null;
function ensureSendScript() {
  if (sendScriptPath) return sendScriptPath;
  const p = path.join(os.tmpdir(), "jarvis-send.ps1");
  const ps =
    "param([string]$B64,[string]$Win)\n" +
    "$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($B64))\n" +
    "Add-Type -AssemblyName System.Windows.Forms\n" +
    "if($Win){ try { (New-Object -ComObject WScript.Shell).AppActivate($Win) | Out-Null; Start-Sleep -Milliseconds 350 } catch {} }\n" +
    "[System.Windows.Forms.SendKeys]::SendWait($t)\n";
  fs.writeFileSync(p, ps, { mode: 0o600 });
  sendScriptPath = p;
  return p;
}
function sendKeys(sk, win) {
  const p = ensureSendScript();
  const b64 = Buffer.from(String(sk), "utf8").toString("base64");
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", p, b64];
  if (win) args.push(win);
  spawn("powershell", args, { stdio: "ignore" }).unref();
}

// Tekst → łańcuch SendKeys (escape znaków specjalnych, Enter/Tab).
function escapeSendKeys(s) {
  return String(s)
    .replace(/[+^%~(){}[\]]/g, "{$&}")
    .replace(/\r\n|\r|\n/g, "{ENTER}")
    .replace(/\t/g, "{TAB}");
}

const SK_KEYS = {
  enter: "{ENTER}", tab: "{TAB}", esc: "{ESC}", escape: "{ESC}", space: " ",
  up: "{UP}", down: "{DOWN}", left: "{LEFT}", right: "{RIGHT}",
  home: "{HOME}", end: "{END}", del: "{DEL}", delete: "{DEL}", backspace: "{BACKSPACE}", bksp: "{BACKSPACE}",
  pageup: "{PGUP}", pagedown: "{PGDN}", ins: "{INSERT}", insert: "{INSERT}",
  f1: "{F1}", f2: "{F2}", f3: "{F3}", f4: "{F4}", f5: "{F5}", f6: "{F6}",
  f7: "{F7}", f8: "{F8}", f9: "{F9}", f10: "{F10}", f11: "{F11}", f12: "{F12}",
};
// Kombinacja typu "ctrl+shift+s" → łańcuch SendKeys "^+s" (bez klawisza Win).
function buildHotkey(combo) {
  const parts = String(combo).toLowerCase().split("+").map((x) => x.trim()).filter(Boolean);
  let mods = "";
  let key = "";
  for (const p of parts) {
    if (p === "ctrl" || p === "control") mods += "^";
    else if (p === "alt") mods += "%";
    else if (p === "shift") mods += "+";
    else key = SK_KEYS[p] || (p.length === 1 ? p : "");
  }
  return key ? mods + key : null;
}

// Wysyłka e-maili przez SMTP — moduł electron/smtp.cjs (testowalny bez Electrona).
const { smtpSend } = require("./smtp.cjs");

// Natywna synchronizacja z Kalendarzem Google (OAuth loopback) — moduł electron/google.cjs.
const googleDesk = require("./google.cjs");
const GTOK_FILE = path.join(app.getPath("userData"), "google-tokens.json");
let cachedGoogleAccess = { token: "", expiresAt: 0 };
function readGoogleTok() {
  try {
    if (!fs.existsSync(GTOK_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(GTOK_FILE, "utf8"));
    if (raw && typeof raw.encrypted === "string") {
      const sv = getSafeVault();
      if (!sv.isAvailable()) return null;
      const dec = sv.decryptString(Buffer.from(raw.encrypted, "base64"));
      const parsed = JSON.parse(dec);
      return parsed && typeof parsed === "object" ? parsed : null;
    }
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    try {
      if (fs.existsSync(GTOK_FILE)) {
        fs.renameSync(GTOK_FILE, `${GTOK_FILE}.corrupt.bak`);
      }
    } catch { /* ignore */ }
    return null;
  }
}
function writeGoogleTok(o) {
  try {
    cachedGoogleAccess = { token: "", expiresAt: 0 };
    const plain = JSON.stringify(o);
    const sv = getSafeVault();
    const payload = sv.isAvailable()
      ? JSON.stringify({ v: 1, encrypted: sv.encryptString(plain).toString("base64") })
      : plain;
    fs.writeFileSync(GTOK_FILE, payload, { encoding: "utf8", mode: 0o600 });
    if (process.platform !== "win32") {
      try { fs.chmodSync(GTOK_FILE, 0o600); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}
async function googleAccess() {
  if (cachedGoogleAccess.token && Date.now() < cachedGoogleAccess.expiresAt - 300_000) {
    return cachedGoogleAccess.token;
  }
  const t = readGoogleTok();
  if (!t || !t.refresh_token) return null;
  try {
    const detailed = googleDesk.refreshAccessTokenDetailed
      ? await googleDesk.refreshAccessTokenDetailed(t)
      : { access_token: await googleDesk.refreshAccessToken(t), expires_in: 3500 };
    if (detailed?.access_token) {
      cachedGoogleAccess = {
        token: detailed.access_token,
        expiresAt: Date.now() + Math.max(60, Number(detailed.expires_in || 3500)) * 1000,
      };
      return detailed.access_token;
    }
    return null;
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (/invalid_grant|revoked|unauthorized|401|400/i.test(msg)) {
      cachedGoogleAccess = { token: "", expiresAt: 0 };
      try { if (fs.existsSync(GTOK_FILE)) fs.unlinkSync(GTOK_FILE); } catch { /* ignore */ }
    }
    throw err;
  }
}

// Zaufane źródło IPC: wyłącznie główna ramka naszego okna ładująca plik z dist/.
const appDistDir = path.resolve(__dirname, "../dist");
const isTrustedIpc = (event) => {
  try {
    const trustedWindows = getAllTrustedWindows();
    const matched = trustedWindows.find((w) => event?.sender === w.webContents);
    if (!matched) return false;
    if (event?.senderFrame && event.senderFrame !== matched.webContents.mainFrame) return false;
    const rawUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || "";
    if (!rawUrl.startsWith("file://")) return false;
    const url = rawUrl.split("#")[0].split("?")[0];
    const target = path.resolve(fileURLToPath(url));
    const rel = path.relative(appDistDir, target);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  } catch {
    return false;
  }
};

function registerDesktopControl() {
  const verifiedUpdatePaths = new Set();
  const verifiedUpdateHashes = new Map();
  const workspaceTools = createWorkspaceTools({
    root: path.join(app.getPath("documents"), "JARVIS Workspace"),
    openExternal: (url) => shell.openExternal(url),
    onBeforeModifyFile: (targetPath, meta) => {
      if (rollbackStagingInstance) return rollbackStagingInstance.stageFileSnapshot(targetPath, meta);
      return null;
    },
  });
  stdioMcp = createStdioMcpManager({ root: workspaceTools.root });
  ipcMain.handle("jarvis:agent-tool", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return workspaceTools.call(String(payload && payload.tool || ""), payload && payload.input);
  });
  ipcMain.handle("jarvis:mcp-stdio-connect", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    let nextPayload = payload;
    if (
      payload &&
      typeof payload === "object" &&
      String(payload.command || "").trim() === "node" &&
      Array.isArray(payload.args) &&
      payload.args.length === 1 &&
      payload.args[0] === "scripts/laptop-mcp-server.mjs"
    ) {
      const candidates = [
        process.resourcesPath ? path.join(process.resourcesPath, "scripts", "laptop-mcp-server.mjs") : "",
        path.join(__dirname, "..", "scripts", "laptop-mcp-server.mjs"),
      ].filter(Boolean);
      const resolvedScript = candidates.find((p) => fs.existsSync(p));
      if (resolvedScript) {
        nextPayload = { ...payload, args: [resolvedScript] };
      }
    }
    return stdioMcp.connect(nextPayload);
  });
  ipcMain.handle("jarvis:mcp-stdio-call", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return stdioMcp.call(payload?.server, payload?.tool, payload?.input);
  });
  ipcMain.handle("jarvis:mcp-stdio-disconnect", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return stdioMcp.close(String(payload?.server || ""));
  });
  ipcMain.handle("jarvis:hardware-info", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      let gpu = "";
      let vramGb = 0;
      if (process.platform === "linux") {
        const det = await detectLinuxGpu();
        gpu = det.gpu;
        vramGb = det.vramGb;
      }
      if (!gpu) {
        const gpuInfo = await app.getGPUInfo("basic");
        const active = (gpuInfo.gpuDevice || []).find((device) => device.active) || (gpuInfo.gpuDevice || [])[0] || {};
        gpu = String(active.deviceString || active.device_string || "");
        if (!vramGb && /1050\s*ti/i.test(gpu)) vramGb = 4;
      }
      return {
        ok: true,
        platform: process.platform,
        distro: process.platform === "linux" ? readLinuxDistro() : process.platform,
        sessionType: process.platform === "linux" ? (process.env.XDG_SESSION_TYPE || (process.env.WAYLAND_DISPLAY ? "wayland" : process.env.DISPLAY ? "x11" : "headless")) : "native",
        cpu: os.cpus()[0] ? os.cpus()[0].model : "",
        cores: os.cpus().length,
        ramGb: Math.round((os.totalmem() / 1073741824) * 10) / 10,
        gpu,
        vramGb,
      };
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : String(error) };
    }
  });
  ipcMain.handle("jarvis:system-diagnostics", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    if (process.platform === "linux") return linuxDiagnostics();
    return {
      ok: true,
      platform: process.platform,
      distro: process.platform,
      sessionType: "native",
      gpu: "",
      vramGb: 0,
      items: [{ id: "desktop", label: "Środowisko desktopowe", status: "available", detail: `Platforma ${process.platform}` }],
    };
  });
  ipcMain.handle("jarvis:hardware-health", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "forbidden" };
    if (process.platform === "linux") return linuxHardwareHealth();
    return {
      ok: true,
      status: "SUCCESS",
      platform: process.platform,
      cpu: { model: os.cpus()[0] ? os.cpus()[0].model : "", cores: os.cpus().length, governor: null, loadAvg: os.loadavg() },
      memory: {
        totalRamGb: Math.round((os.totalmem() / 1073741824) * 10) / 10,
        availableRamGb: Math.round((os.freemem() / 1073741824) * 10) / 10,
        zramActive: false,
        zramGb: 0,
        swappiness: null,
        swappinessConflict: false,
      },
    };
  });
  ipcMain.handle("jarvis:audio-devices", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "forbidden" };
    if (process.platform === "linux") return linuxAudioDevices();
    return { ok: false, status: "UNAVAILABLE", error: "err:unsupported", detail: "Lista urządzeń audio jest dostępna na Linuxie (PipeWire/PulseAudio)." };
  });
  ipcMain.handle("jarvis:audio-set-device", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "forbidden" };
    if (process.platform === "linux") return linuxSetAudioDevice(payload && typeof payload === "object" ? payload : {});
    return { ok: false, status: "UNAVAILABLE", error: "err:unsupported", detail: "Przełączanie urządzeń audio jest dostępne na Linuxie (PipeWire/PulseAudio)." };
  });
  ipcMain.handle("jarvis:audio-optimize-headset", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "forbidden" };
    if (process.platform === "linux") return linuxOptimizeHeadsetAudio(payload && typeof payload === "object" ? payload : {});
    return { ok: false, status: "UNAVAILABLE", error: "err:unsupported", detail: "Auto-profil zestawu słuchawkowego jest dostępny na Linuxie (PipeWire/PulseAudio)." };
  });
  // Natywny pęk kluczy systemu lub Sovereign AES-256-GCM Seal (fallback dla LXQt).
  ipcMain.handle("jarvis:secure-available", (event) => {
    if (!isTrustedIpc(event)) return false;
    try { return Boolean(getSafeVault().isAvailable()); } catch { return false; }
  });
  ipcMain.handle("jarvis:secure-encrypt", (event, plaintext) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      const sv = getSafeVault();
      if (!sv.isAvailable()) return { ok: false, error: "unavailable" };
      const buf = sv.encryptString(String(plaintext || ""));
      return { ok: true, data: buf.toString("base64"), backend: sv.getBackendName() };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });
  ipcMain.handle("jarvis:secure-decrypt", (event, b64) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      const sv = getSafeVault();
      if (!sv.isAvailable()) return { ok: false, error: "unavailable" };
      const text = sv.decryptString(Buffer.from(String(b64 || ""), "base64"));
      return { ok: true, text };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });
  ipcMain.handle("jarvis:ollama-ensure-local", async (event, url) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return localOllama.ensure(url);
  });
  ipcMain.handle("jarvis:ollama-stop-local", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return localOllama.stop();
  });
  ipcMain.handle("jarvis:site-os-ensure-local", async (event, url) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return localSiteOs().ensure(url);
  });
  ipcMain.handle("jarvis:site-os-start", async (event, options) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      return await startSiteOs({ tunnel: Boolean(options && options.tunnel) });
    } catch (error) {
      return { ok: false, error: error && error.message ? error.message : String(error) };
    }
  });
  ipcMain.handle("jarvis:forge-ensure-local", async (event, url) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return localForge().ensure(url || "http://127.0.0.1:3220");
  });
  ipcMain.handle("jarvis:forge-stop-local", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return localForge().stop();
  });
  ipcMain.handle("jarvis:forge-open-window", async (event, opts) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const section = opts && typeof opts === "object" ? opts.section : undefined;
    return openForgeWindow({ section });
  });
  ipcMain.handle("jarvis:forge-window-control", async (event, action) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const act = String(action || "get_state");
    if (act === "focus_main") {
      summonWindow();
      return { ok: true, action: act };
    }
    if (!forgeWindow || forgeWindow.isDestroyed()) {
      return { ok: false, error: "Okno Forge nie jest otwarte." };
    }
    if (act === "get_state") {
      return {
        ok: true,
        maximized: forgeWindow.isMaximized(),
        fullScreen: forgeWindow.isFullScreen(),
        bounds: forgeWindow.getBounds(),
      };
    }
    if (act === "toggle_maximize") {
      if (forgeWindow.isMaximized()) forgeWindow.unmaximize();
      else forgeWindow.maximize();
      return { ok: true, maximized: forgeWindow.isMaximized(), fullScreen: forgeWindow.isFullScreen() };
    }
    if (act === "toggle_fullscreen") {
      const next = !forgeWindow.isFullScreen();
      forgeWindow.setFullScreen(next);
      return { ok: true, maximized: forgeWindow.isMaximized(), fullScreen: next };
    }
    return { ok: false, error: "Nieznana akcja okna Forge." };
  });
  // === JARVIS 7.0 Multi-Window Registry IPC ===
  ipcMain.handle("jarvis:window-open", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const moduleId = payload && typeof payload === "object" ? String(payload.moduleId || "") : String(payload || "");
    const section = payload && typeof payload === "object" && payload.section ? String(payload.section) : undefined;
    if (moduleId.toLowerCase() === "forge") {
      return openForgeWindow({ section });
    }
    if (moduleId.toLowerCase() === "main") {
      summonWindow();
      broadcastAllWindowsChanged();
      return { ok: true, moduleId: "main", reused: true };
    }
    return getWindowRegistry().openWindow(moduleId, { section });
  });
  ipcMain.handle("jarvis:window-list", async (event) => {
    if (!isTrustedIpc(event)) return [];
    return listAllOpenWindowsSnapshot();
  });
  ipcMain.handle("jarvis:window-focus", async (event, moduleId) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const clean = String(moduleId || "").trim();
    if (clean.toLowerCase() === "forge") {
      if (!forgeWindow || forgeWindow.isDestroyed()) return { ok: false, error: "Okno Forge nie jest otwarte." };
      if (forgeWindow.isMinimized()) forgeWindow.restore();
      forgeWindow.show();
      forgeWindow.focus();
      broadcastAllWindowsChanged();
      return { ok: true, moduleId: "forge" };
    }
    return getWindowRegistry().focusWindow(clean);
  });
  ipcMain.handle("jarvis:window-close", async (event, moduleId) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const clean = String(moduleId || "").trim();
    if (clean.toLowerCase() === "forge") {
      if (!forgeWindow || forgeWindow.isDestroyed()) return { ok: false, error: "Okno Forge nie jest otwarte." };
      forgeWindow.close();
      return { ok: true, moduleId: "forge" };
    }
    return getWindowRegistry().closeWindow(clean);
  });
  ipcMain.handle("jarvis:window-control", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const moduleId = payload && typeof payload === "object" ? String(payload.moduleId || "") : "";
    const action = payload && typeof payload === "object" ? String(payload.action || "get_state") : "get_state";
    if (moduleId.toLowerCase() === "forge") {
      if (action === "focus_main") {
        summonWindow();
        broadcastAllWindowsChanged();
        return { ok: true, action };
      }
      if (!forgeWindow || forgeWindow.isDestroyed()) return { ok: false, error: "Okno Forge nie jest otwarte." };
      if (action === "toggle_fullscreen") {
        const next = !forgeWindow.isFullScreen();
        forgeWindow.setFullScreen(next);
        broadcastAllWindowsChanged();
        return { ok: true, maximized: forgeWindow.isMaximized(), fullScreen: next };
      }
      if (action === "toggle_maximize") {
        if (forgeWindow.isMaximized()) forgeWindow.unmaximize();
        else forgeWindow.maximize();
        broadcastAllWindowsChanged();
        return { ok: true, maximized: forgeWindow.isMaximized(), fullScreen: forgeWindow.isFullScreen() };
      }
      if (action === "close") {
        forgeWindow.close();
        return { ok: true, moduleId: "forge" };
      }
      return { ok: true, maximized: forgeWindow.isMaximized(), fullScreen: forgeWindow.isFullScreen() };
    }
    return getWindowRegistry().controlWindow(moduleId, action);
  });
  ipcMain.handle("jarvis:window-sync-emit", async (event, msg) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return broadcastSyncAllWindows(event.sender, msg);
  });
  ipcMain.handle("jarvis:live-ensure-local", async (event, url) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    if (nervousSystemInstance) nervousSystemInstance.markLiveStoppedByUser(false);
    return localLive().ensure(url || "http://127.0.0.1:3230");
  });
  ipcMain.handle("jarvis:live-stop-local", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    if (nervousSystemInstance) nervousSystemInstance.markLiveStoppedByUser(true);
    return localLive().stop();
  });
  ipcMain.handle("jarvis:local-engines-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const [live, forge, ollama] = await Promise.all([
      localLive().status().catch(() => ({ ok: false, running: false })),
      localForge().status().catch(() => ({ ok: false, running: false })),
      localOllama.status().catch(() => ({ ok: false, running: false })),
    ]);
    return { ok: true, live, forge, ollama };
  });

  // --- Natywny downloader aktualizacji (GitHub Releases allowlist + SHA256 + auto chmod +x dla AppImage) ---
  ipcMain.handle("jarvis:update-download", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const url = String((payload && payload.url) || "").trim();
    let expectedSha256 = String((payload && payload.expectedSha256) || "").trim();
    if (!expectedSha256) {
      expectedSha256 = await resolveManifestSha256ForAsset(url).catch(() => "");
    }
    const destDir = app.getPath("downloads");
    const dl = await downloadReleaseAsset({
      url,
      expectedSha256,
      destDir,
      onProgress: (progress) => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("jarvis:update-progress", progress);
          }
        } catch {
          /* ignore */
        }
      },
    });
    if (dl && dl.ok && dl.filePath && dl.verifiedSha256 === true) {
      const resolved = path.resolve(dl.filePath);
      verifiedUpdatePaths.add(resolved);
      verifiedUpdateHashes.set(resolved, String(dl.sha256 || expectedSha256 || "").toLowerCase());
    }
    const canInPlaceAppImage = Boolean(
      process.platform === "linux"
      && process.env.APPIMAGE
      && /\.AppImage$/i.test(process.env.APPIMAGE),
    );
    const linuxInstallKind = detectLinuxInstallKind({
      isPackaged: app.isPackaged,
      rootDir: path.resolve(__dirname, ".."),
    });
    return dl && dl.ok ? { ...dl, canInPlaceAppImage, linuxInstallKind } : dl;
  });
  ipcMain.handle("jarvis:update-open-file", async (event, rawPath) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const downloadsDir = app.getPath("downloads");
    const target = path.resolve(String(rawPath || ""));
    if (!verifiedUpdatePaths.has(target)) {
      return { ok: false, error: "Ze względów bezpieczeństwa można uruchomić wyłącznie aktualizację pobraną i zweryfikowaną w tej sesji." };
    }
    if (!isPathInsideDir(downloadsDir, target) || !fs.existsSync(target)) {
      return { ok: false, error: "Plik instalatora nie istnieje w katalogu Pobrane." };
    }
    const expectedHash = verifiedUpdateHashes.get(target);
    if (!expectedHash || !verifyFileSha256(target, expectedHash)) {
      return { ok: false, error: "Suma kontrolna SHA256 pliku uległa zmianie po pobraniu — uruchomienie zablokowane." };
    }
    if (!/\.(?:AppImage|deb|exe|apk|zip)$/i.test(target)) {
      return { ok: false, error: "Niedozwolony typ pliku do uruchomienia." };
    }
    try {
      if (process.platform === "linux" && /\.AppImage$/i.test(target)) {
        try { fs.chmodSync(target, 0o755); } catch { /* ignore */ }
        const spec = buildLinuxAppImageLaunchSpec(target);
        relaunchIntoUpdatedBinary(spec.command, spec.args, spec.env);
        return { ok: true, restarting: true };
      }
      if (process.platform === "linux" && /\.deb$/i.test(target)) {
        return {
          ok: false,
          requiresDebConfirm: true,
          error: "Pakiet .deb wymaga potwierdzenia instalacji systemowej — kliknij „Zainstaluj .deb”.",
        };
      }
      const errMsg = await shell.openPath(target);
      if (errMsg) return { ok: false, error: errMsg };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });
  ipcMain.handle("jarvis:update-apply-desktop", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const downloadsDir = app.getPath("downloads");
    const target = path.resolve(String((payload && payload.filePath) || ""));
    const restartNow = Boolean(payload && payload.restartNow);
    if (!verifiedUpdatePaths.has(target)) {
      return { ok: false, error: "Ze względów bezpieczeństwa można wdrożyć wyłącznie aktualizację pobraną i zweryfikowaną w tej sesji." };
    }
    if (!isPathInsideDir(downloadsDir, target) || !fs.existsSync(target)) {
      return { ok: false, error: "Plik instalatora nie istnieje w katalogu Pobrane." };
    }
    const expectedHash = verifiedUpdateHashes.get(target);
    if (!expectedHash || !verifyFileSha256(target, expectedHash)) {
      return { ok: false, error: "Suma kontrolna SHA256 pliku uległa zmianie po pobraniu — aktualizacja zablokowana." };
    }
    const activeAppImage = String(process.env.APPIMAGE || "").trim();
    if (process.platform === "linux" && activeAppImage && /\.AppImage$/i.test(activeAppImage) && /\.AppImage$/i.test(target)) {
      let applied = installAppImageInPlace({
        downloadedPath: target,
        expectedSha256: expectedHash,
        targetAppImagePath: activeAppImage,
      });
      if (!applied.ok && restartNow && /uprawnień zapisu|EACCES|EPERM/i.test(String(applied.error || ""))) {
        if (!verifyFileSha256(target, expectedHash)) {
          return { ok: false, error: "Weryfikacja SHA256 przed podmianą AppImage nie powiodła się." };
        }
        const resolvedActive = path.resolve(activeAppImage);
        const { execFile } = require("node:child_process");
        const privRes = await new Promise((resolvePriv) => {
          execFile(
            "pkexec",
            ["install", "-m", "0755", target, resolvedActive],
            { timeout: 120_000, windowsHide: true },
            (privErr, _out, privStderr) => {
              if (!privErr) resolvePriv({ ok: true, updatedPath: resolvedActive, backupPath: "" });
              else resolvePriv({ ok: false, error: String(privStderr || privErr.message || "Nie udało się skopiować AppImage z uprawnieniami administratora.").trim() });
            },
          );
        });
        applied = privRes;
      }
      if (!applied.ok) return applied;
      if (restartNow) {
        try {
          const spec = buildLinuxAppImageLaunchSpec(applied.updatedPath);
          relaunchIntoUpdatedBinary(spec.command, spec.args, spec.env);
        } catch (err) {
          return { ok: false, error: `Podmieniono AppImage, ale nie udało się zrestartować: ${err && err.message ? err.message : String(err)}` };
        }
      }
      return {
        ok: true,
        mode: "appimage-inplace",
        updatedPath: applied.updatedPath,
        backupPath: applied.backupPath,
        restarting: restartNow,
      };
    }
    if (restartNow) {
      try {
        if (process.platform === "linux" && /\.AppImage$/i.test(target)) {
          try { fs.chmodSync(target, 0o755); } catch { /* ignore */ }
          const spec = buildLinuxAppImageLaunchSpec(target);
          relaunchIntoUpdatedBinary(spec.command, spec.args, spec.env);
          return { ok: true, mode: "appimage-launched", restarting: true };
        }
        if (process.platform === "linux" && /\.deb$/i.test(target)) {
          if (!(payload && payload.confirmedByUser === true)) {
            return { ok: false, requiresDebConfirm: true, error: "Instalacja pakietu .deb wymaga potwierdzenia użytkownika." };
          }
          const debRes = await installDebPackageConfirmed({
            debPath: target,
            expectedSha256: expectedHash,
            confirmedByUser: true,
          });
          if (debRes && debRes.ok && !debRes.deferredInTerminal) {
            relaunchIntoUpdatedBinary(resolveDebInstalledBinary(), [], process.env);
            return { ...debRes, restarting: true };
          }
          return debRes;
        }
        const errMsg = await shell.openPath(target);
        if (errMsg) return { ok: false, error: errMsg };
        return { ok: true, mode: "installer-launched", restarting: false };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    }
    return { ok: true, mode: "staged", restarting: false };
  });
  ipcMain.handle("jarvis:update-rollback-info", (event) => {
    if (!isTrustedIpc(event)) return { available: false, error: "forbidden" };
    return getAppImageRollbackInfo();
  });
  ipcMain.handle("jarvis:update-rollback-desktop", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const restartNow = Boolean(payload && payload.restartNow);
    const res = rollbackAppImageInPlace();
    if (!res.ok) return res;
    if (restartNow && res.restoredPath) {
      try {
        const spec = buildLinuxAppImageLaunchSpec(res.restoredPath);
        relaunchIntoUpdatedBinary(spec.command, spec.args, spec.env);
      } catch (err) {
        return {
          ok: false,
          error: `Przywrócono AppImage, ale nie udało się zrestartować: ${err && err.message ? err.message : String(err)}`,
        };
      }
    }
    return { ...res, restarting: restartNow };
  });
  ipcMain.handle("jarvis:update-install-deb", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const downloadsDir = app.getPath("downloads");
    const target = path.resolve(String((payload && payload.filePath) || ""));
    const confirmedByUser = Boolean(payload && payload.confirmedByUser === true);
    if (!confirmedByUser) {
      return { ok: false, error: "Instalacja pakietu .deb wymaga jawnego potwierdzenia użytkownika." };
    }
    if (!verifiedUpdatePaths.has(target)) {
      return { ok: false, error: "Ze względów bezpieczeństwa można zainstalować wyłącznie pakiet .deb zweryfikowany w tej sesji." };
    }
    if (!isPathInsideDir(downloadsDir, target) || !fs.existsSync(target)) {
      return { ok: false, error: "Plik .deb nie istnieje w katalogu Pobrane." };
    }
    const expectedHash = verifiedUpdateHashes.get(target);
    if (!expectedHash) {
      return { ok: false, error: "Brak zweryfikowanej sumy SHA256 dla pakietu .deb." };
    }
    const debRes = await installDebPackageConfirmed({
      debPath: target,
      expectedSha256: expectedHash,
      confirmedByUser,
    });
    if (debRes && debRes.ok && !debRes.deferredInTerminal && !(payload && payload.restartNow === false)) {
      try {
        relaunchIntoUpdatedBinary(resolveDebInstalledBinary(), [], process.env);
        return { ...debRes, restarting: true };
      } catch {
        /* zainstalowano poprawnie, restart opcjonalny */
      }
    }
    return debRes;
  });
  ipcMain.handle("jarvis:update-fetch-json", async (event, rawUrl) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return fetchAllowedReleaseJson(String(rawUrl || ""));
  });
  ipcMain.handle("jarvis:update-reveal-file", (event, rawPath) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const downloadsDir = app.getPath("downloads");
    const target = path.resolve(String(rawPath || ""));
    if (!isPathInsideDir(downloadsDir, target) || !fs.existsSync(target)) {
      return { ok: false, error: "Plik nie istnieje w katalogu Pobrane." };
    }
    try {
      shell.showItemInFolder(target);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });

  // --- Kalendarz Google (natywnie, bez serwera) ---
  ipcMain.handle("jarvis:google-connect", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const clientId = String((payload && payload.clientId) || "").trim();
    const clientSecret = String((payload && payload.clientSecret) || "").trim();
    if (!clientId || !clientSecret) return { ok: false, error: "Brak Client ID / Client Secret." };
    const r = await googleDesk.connectGoogle({ clientId, clientSecret, openUrl: (u) => shell.openExternal(u) });
    if (r.ok && r.refresh_token) { writeGoogleTok({ clientId, clientSecret, refresh_token: r.refresh_token }); return { ok: true }; }
    return { ok: false, error: r.error || "Nie udało się połączyć." };
  });
  ipcMain.handle("jarvis:google-status", (event) => {
    if (!isTrustedIpc(event)) return { connected: false, error: "forbidden" };
    return { connected: !!(readGoogleTok() && readGoogleTok().refresh_token) };
  });
  ipcMain.handle("jarvis:google-disconnect", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try { fs.unlinkSync(GTOK_FILE); } catch { /* ignore */ }
    return { ok: true };
  });
  // --- Google Colab Auto-Launcher (oficjalne Colab MCP API + google-colab-cli + OAuth loopback) ---
  ipcMain.handle("jarvis:colab-oauth-connect", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const clientId = String((payload && payload.clientId) || "").trim();
    const clientSecret = String((payload && payload.clientSecret) || "").trim();
    if (!clientId) return { ok: false, error: "Brak Google Client ID." };
    const r = await googleDesk.connectColabOAuth({ clientId, clientSecret, openUrl: (u) => shell.openExternal(u) });
    if (r.ok) return { ok: true, refresh_token: r.refresh_token || "", access_token: r.access_token || "" };
    return { ok: false, error: r.error || "Nie udało się zalogować do Google Colab." };
  });
  ipcMain.handle("jarvis:colab-read-local-token", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.readLocalGoogleColabToken();
  });
  ipcMain.handle("jarvis:colab-mcp-call", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: 403, text: "", error: "forbidden" };
    return colabAuto.colabMcpCall(payload || {});
  });
  ipcMain.handle("jarvis:colab-oauth-token-exchange", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: 403, error: "forbidden" };
    return colabAuto.colabOAuthTokenExchange(payload || {});
  });
  ipcMain.handle("jarvis:colab-cli-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabCliStatus();
  });
  ipcMain.handle("jarvis:colab-cli-usage", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "UNKNOWN", error: "forbidden" };
    return colabAuto.colabCliUsage();
  });
  ipcMain.handle("jarvis:colab-cli-sessions", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, sessions: [], error: "forbidden" };
    return colabAuto.colabCliListSessions();
  });
  ipcMain.handle("jarvis:colab-cli-install", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabCliInstall();
  });
  ipcMain.handle("jarvis:colab-cli-login", async (event, opts) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabCliLogin(opts || {});
  });
  ipcMain.handle("jarvis:colab-write-local-token", async (event, tokenData) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabWriteLocalToken(tokenData || {});
  });
  ipcMain.handle("jarvis:colab-headless-auth-start", async (event, opts) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabHeadlessAuthStart(opts || {});
  });
  ipcMain.handle("jarvis:colab-headless-auth-submit", async (event, code) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabHeadlessAuthSubmitCode(code);
  });
  ipcMain.handle("jarvis:colab-cli-start", async (event, opts) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabCliStart(opts || {}, path.join(__dirname, ".."));
  });
  ipcMain.handle("jarvis:colab-cli-stop", async (event, sessionName) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return colabAuto.colabCliStop(sessionName);
  });
  ipcMain.handle("jarvis:kaggle-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return kaggleBridge.kaggleStatus();
  });
  ipcMain.handle("jarvis:kaggle-push-job", async (event, jobSpec) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return kaggleBridge.kagglePushJob(jobSpec || {});
  });
  ipcMain.handle("jarvis:kaggle-job-status", async (event, kernelSlug) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "unknown", error: "forbidden" };
    return kaggleBridge.kaggleGetJobStatus(kernelSlug);
  });
  ipcMain.handle("jarvis:kaggle-download-output", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, files: [], error: "forbidden" };
    const p = payload && typeof payload === "object" ? payload : {};
    return kaggleBridge.kaggleDownloadOutput(p.slug, p.destDir);
  });
  ipcMain.handle("jarvis:kaggle-save-credentials", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return kaggleBridge.kaggleSaveCredentials(payload || {});
  });
  ipcMain.handle("jarvis:kaggle-clear-credentials", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return kaggleBridge.kaggleClearCredentials();
  });
  ipcMain.handle("jarvis:gcal-add", async (event, ev) => {
    if (!isTrustedIpc(event)) return { error: "forbidden" };
    try {
      const at = await googleAccess();
      if (!at) return { error: "Google niepołączone." };
      await googleDesk.calAdd({ accessToken: at, ...(ev || {}) });
      return { ok: true };
    } catch (e) { return { error: e && e.message ? e.message : String(e) }; }
  });
  ipcMain.handle("jarvis:gcal-list", async (event, opts) => {
    if (!isTrustedIpc(event)) return { error: "forbidden" };
    try {
      const at = await googleAccess();
      if (!at) return { error: "Google niepołączone." };
      const events = await googleDesk.calList({ accessToken: at, ...(opts || {}) });
      return { events };
    } catch (e) { return { error: e && e.message ? e.message : String(e) }; }
  });
  ipcMain.handle("jarvis:gmail-send", async (event, msg) => {
    if (!isTrustedIpc(event)) return { error: "forbidden" };
    try {
      const at = await googleAccess();
      if (!at) return { error: "Google niepołączone." };
      await googleDesk.gmailSend({ accessToken: at, ...(msg || {}) });
      return { ok: true };
    } catch (e) { return { error: e && e.message ? e.message : String(e) }; }
  });
  ipcMain.handle("jarvis:gmail-list", async (event, opts) => {
    if (!isTrustedIpc(event)) return { error: "forbidden" };
    try {
      const at = await googleAccess();
      if (!at) return { error: "Google niepołączone." };
      return await googleDesk.gmailList({ accessToken: at, ...(opts || {}) });
    } catch (e) { return { error: e && e.message ? e.message : String(e) }; }
  });
  ipcMain.handle("jarvis:gmail-get", async (event, opts) => {
    if (!isTrustedIpc(event)) return { error: "forbidden" };
    try {
      const at = await googleAccess();
      if (!at) return { error: "Google niepołączone." };
      return await googleDesk.gmailGet({ accessToken: at, ...(opts || {}) });
    } catch (e) { return { error: e && e.message ? e.message : String(e) }; }
  });

  const ENV_WHITELIST = new Set([
    "COLAB_HEARTBEAT_PATH",
  ]);
  const parseDotEnvFile = (filePath) => {
    const out = {};
    try {
      if (!fs.existsSync(filePath)) return out;
      const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const k = line.slice(0, eqIdx).trim().replace(/^export\s+/, "");
        if (!ENV_WHITELIST.has(k)) continue;
        let v = line.slice(eqIdx + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1);
        }
        if (v) out[k] = v;
      }
    } catch { /* ignore */ }
    return out;
  };
  ipcMain.handle("jarvis:read-env-config", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    // Zero-Renderer-Leak: Zwracamy WYŁĄCZNIE metadane `vaultMeta` i niesekretne `values`.
    return getMainEnvVault().reload();
  });
  ipcMain.handle("jarvis:scrub-leaked-keys", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return getMainEnvVault().scrubLeakedKeys(payload && payload.keys ? payload.keys : {}, app.getPath("userData"));
  });
  ipcMain.handle("jarvis:cloud-llm-request", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: 403, error: "forbidden" };
    try {
      return await executeCloudLlmRequest(payload || {}, getMainEnvVault());
    } catch (e) {
      return {
        ok: false,
        status: Number(e && e.status) || 0,
        error: redactCrashSecrets(e && e.message ? e.message : String(e)),
      };
    }
  });
  const activeCloudStreams = new Map();
  ipcMain.handle("jarvis:cloud-llm-stream-start", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: 403, error: "forbidden" };
    const streamId = String((payload && payload.streamId) || `st_${Date.now()}_${Math.random().toString(16).slice(2)}`);
    const sender = event.sender;
    const emit = (kind, data = {}) => {
      try {
        if (sender && !sender.isDestroyed()) {
          sender.send("jarvis:cloud-llm-stream-event", { streamId, kind, ...data });
        }
      } catch { /* ignore */ }
    };
    const ctrl = new AbortController();
    activeCloudStreams.set(streamId, ctrl);
    const connectTimeoutMs = Math.max(1500, Math.min(60_000, Number(payload && payload.connectTimeoutMs) || 25_000));
    const connectTimer = setTimeout(() => {
      try { ctrl.abort(new Error(`Connect timeout after ${connectTimeoutMs}ms (ETIMEDOUT)`)); } catch { /* ignore */ }
    }, connectTimeoutMs);
    try {
      const vault = getMainEnvVault();
      const u = validateAllowedCloudUrl(payload && payload.url);
      const headers = injectVaultHeaders(u, (payload && payload.headers) || {}, (payload && payload.vaultHandle) || "", vault);
      const method = String((payload && payload.method) || "POST").toUpperCase();
      const res = await fetch(u.toString(), {
        method,
        headers,
        ...(method === "POST" && payload && payload.body !== undefined
          ? { body: typeof payload.body === "string" ? payload.body : JSON.stringify(payload.body) }
          : {}),
        signal: ctrl.signal,
      });
      clearTimeout(connectTimer);
      const responseHeaders = {};
      if (res.headers && typeof res.headers.forEach === "function") {
        res.headers.forEach((v, k) => { responseHeaders[k.toLowerCase()] = v; });
      }
      if (!res.ok) {
        const errText = vault.redactText(await res.text().catch(() => ""));
        activeCloudStreams.delete(streamId);
        return { ok: false, status: res.status, headers: responseHeaders, bodyText: errText };
      }
      const reader = res.body && res.body.getReader ? res.body.getReader() : null;
      if (!reader) {
        const fullText = await res.text().catch(() => "");
        activeCloudStreams.delete(streamId);
        return { ok: true, status: res.status, headers: responseHeaders, bodyText: fullText, nonStreamed: true };
      }
      // Pomyślnie otwarto strumień — pompuj chunki asynchronicznie i zwróć od razu ok:true + headers
      (async () => {
        const dec = new TextDecoder();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.length > 0) {
              emit("chunk", { text: dec.decode(value, { stream: true }) });
            }
          }
          const tail = dec.decode();
          if (tail) emit("chunk", { text: tail });
          emit("end", {});
        } catch (err) {
          emit("error", { error: redactCrashSecrets(err && err.message ? err.message : String(err)) });
        } finally {
          activeCloudStreams.delete(streamId);
          try { reader.releaseLock(); } catch { /* ignore */ }
        }
      })();
      return { ok: true, status: res.status, headers: responseHeaders, streamId };
    } catch (e) {
      clearTimeout(connectTimer);
      activeCloudStreams.delete(streamId);
      return {
        ok: false,
        status: Number(e && e.status) || 0,
        error: redactCrashSecrets(e && e.message ? e.message : String(e)),
      };
    }
  });
  ipcMain.handle("jarvis:cloud-llm-stream-abort", (event, streamId) => {
    if (!isTrustedIpc(event)) return { ok: false };
    const ctrl = activeCloudStreams.get(String(streamId || ""));
    if (ctrl) {
      try { ctrl.abort(new Error("aborted")); } catch { /* ignore */ }
      activeCloudStreams.delete(String(streamId || ""));
    }
    return { ok: true };
  });
  ipcMain.handle("jarvis:ram-runtime-info", (event) => {
    if (!isTrustedIpc(event)) return { ok: false };
    const ram = ensureRamRuntimeDir();
    ram.cleanupOlderThan(15 * 60_000);
    return { ok: true, dir: ram.dir, inRam: ram.inRam, cpu: inspectCpuCapabilities() };
  });
  let artifactHandoffServer = null;
  let artifactHandoffPort = 0;
  const artifactHandoffEntries = new Map();
  const readJsonBodySafe = (req, maxBytes = 4096) => new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error("payload_too_large"));
        try { req.destroy(); } catch { /* ignore */ }
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
  const buildRemoteWandHtml = (id, token) => `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>JARVIS Laserowa Różdżka</title>
<style>
  :root{color-scheme:dark;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  body{margin:0;padding:12px;background:#070c17;color:#e2e8f0;min-height:100vh;display:flex;flex-direction:column;gap:10px}
  .hdr{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1px solid rgba(45,212,191,.35);border-radius:12px;background:#0d1526}
  .hdr h1{margin:0;font-size:15px;color:#2dd4bf;letter-spacing:.03em}
  .dot{width:8px;height:8px;border-radius:50%;background:#34d399;display:inline-block;margin-right:6px}
  #pad{height:230px;border-radius:16px;border:1px solid rgba(45,212,191,.45);background:radial-gradient(circle at center,rgba(45,212,191,.13),#0b1220 72%);display:flex;align-items:center;justify-content:center;flex-direction:column;touch-action:none;user-select:none;color:#94a3b8;font-size:13px;text-align:center}
  #pad.active{border-color:#2dd4bf;color:#e2e8f0}
  .row{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
  .row2{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  button{min-height:44px;border-radius:11px;border:1px solid rgba(148,163,184,.28);background:#101a2e;color:#e2e8f0;font-size:12.5px;font-weight:600;padding:6px 8px}
  button.primary{background:linear-gradient(135deg,#0d9488,#0284c7);border-color:#2dd4bf;color:#fff}
  button.warn{background:rgba(245,158,11,.16);border-color:rgba(245,158,11,.5);color:#fde68a}
  button.danger{background:rgba(239,68,68,.18);border-color:rgba(239,68,68,.55);color:#fecaca}
  button.on{background:rgba(45,212,191,.22);border-color:#2dd4bf;color:#5eead4}
  .card{border:1px solid rgba(148,163,184,.22);border-radius:14px;background:#0d1526;padding:10px;display:flex;flex-direction:column;gap:8px}
  input{width:100%;min-height:44px;border-radius:10px;border:1px solid rgba(148,163,184,.3);background:#070c17;color:#f8fafc;padding:8px 12px;font-size:14px}
  .st{font-size:11.5px;color:#94a3b8;text-align:center}
</style>
</head>
<body>
  <div class="hdr">
    <h1><span class="dot"></span>JARVIS · Laserowa Różdżka</h1>
    <button id="gyroBtn" type="button" style="min-height:36px;font-size:11px">Żyroskop: WYŁ</button>
  </div>
  <div id="pad"><div>🎯 Przesuwaj palcem po ekranie<br><small>Kursor i celownik Ghost AR na monitorze</small></div></div>
  <div class="row">
    <button type="button" data-cmd="click" data-btn="left">Klik</button>
    <button type="button" data-cmd="click" data-btn="right">Prawy</button>
    <button type="button" data-cmd="scroll" data-dir="up">Scroll ↑</button>
    <button type="button" data-cmd="scroll" data-dir="down">Scroll ↓</button>
  </div>
  <div class="card">
    <div style="font-size:12px;font-weight:700;color:#2dd4bf">🏛 Remote Stage — Rzuć pomysł Radzie Nadzorczej</div>
    <input id="topic" type="text" placeholder="Wpisz temat (np. serwis rowerów elektrycznych)..." value="Kawiarnia mobilna przy parku w weekendy" />
    <button type="button" class="primary" id="boardBtn">⚡ Odpal Radę + 1000 Klientów na monitorze</button>
  </div>
  <div class="row2">
    <button type="button" class="warn" id="eyeBtn">👁 Oko</button>
    <button type="button" id="ambientBtn">🎵 40 Hz</button>
    <button type="button" class="danger" id="stopBtn">🛑 Stop</button>
  </div>
  <div class="st" id="st">Połączono z lokalnym komputerem po szyfrowanym tokenie sesji.</div>
<script>
(function(){
  var EP = "/wand/${id}/cmd?token=" + encodeURIComponent(${JSON.stringify(token)});
  var st = document.getElementById("st");
  var pad = document.getElementById("pad");
  var pendingDx = 0, pendingDy = 0, flushing = false;
  function send(payload){
    return fetch(EP, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)})
      .then(function(r){ return r.json().catch(function(){ return {ok:false}; }); })
      .then(function(d){ if(d && d.msg) st.textContent = d.msg; return d; })
      .catch(function(){ st.textContent = "Utracono łączność z komputerem."; });
  }
  function flushMove(){
    if (flushing || (Math.abs(pendingDx) < 0.5 && Math.abs(pendingDy) < 0.5)) return;
    flushing = true;
    var dx = Math.round(pendingDx), dy = Math.round(pendingDy);
    pendingDx = 0; pendingDy = 0;
    send({action:"move", dx:dx, dy:dy}).finally(function(){
      flushing = false;
      if (Math.abs(pendingDx) >= 1 || Math.abs(pendingDy) >= 1) setTimeout(flushMove, 28);
    });
  }
  var lx = 0, ly = 0, active = false;
  pad.addEventListener("pointerdown", function(e){ active=true; lx=e.clientX; ly=e.clientY; pad.classList.add("active"); try{pad.setPointerCapture(e.pointerId);}catch(_){} });
  pad.addEventListener("pointermove", function(e){
    if(!active) return;
    pendingDx += (e.clientX - lx) * 2.4;
    pendingDy += (e.clientY - ly) * 2.4;
    lx = e.clientX; ly = e.clientY;
    flushMove();
  });
  function end(){ active=false; pad.classList.remove("active"); }
  pad.addEventListener("pointerup", end); pad.addEventListener("pointercancel", end);

  var gyroOn = false, baseB = null, baseG = null;
  var gyroBtn = document.getElementById("gyroBtn");
  function onOrient(e){
    if(!gyroOn || e.beta === null || e.gamma === null) return;
    if(baseB === null){ baseB = e.beta; baseG = e.gamma; return; }
    var dg = e.gamma - baseG, db = e.beta - baseB;
    if(Math.abs(dg) > 1.2 || Math.abs(db) > 1.2){
      pendingDx += dg * 2.1;
      pendingDy += db * 2.1;
      baseG = e.gamma; baseB = e.beta;
      flushMove();
    }
  }
  gyroBtn.addEventListener("click", function(){
    if(!gyroOn){
      var start = function(){ gyroOn=true; baseB=null; baseG=null; gyroBtn.textContent="Żyroskop: WŁ"; gyroBtn.classList.add("on"); window.addEventListener("deviceorientation", onOrient); st.textContent="Żyroskop aktywny — poruszaj telefonem."; };
      if(typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"){
        DeviceOrientationEvent.requestPermission().then(function(r){ if(r==="granted") start(); else st.textContent="Brak zgody na żyroskop."; }).catch(function(){ st.textContent="Brak żyroskopu."; });
      } else { start(); }
    } else {
      gyroOn=false; gyroBtn.textContent="Żyroskop: WYŁ"; gyroBtn.classList.remove("on"); window.removeEventListener("deviceorientation", onOrient);
    }
  });
  var btns = document.querySelectorAll("button[data-cmd]");
  for(var i=0;i<btns.length;i++){
    btns[i].addEventListener("click", function(){
      var cmd = this.getAttribute("data-cmd");
      if(cmd === "click") send({action:"click", button:this.getAttribute("data-btn") || "left"});
      if(cmd === "scroll") send({action:"scroll", direction:this.getAttribute("data-dir") || "down"});
    });
  }
  document.getElementById("boardBtn").addEventListener("click", function(){
    var topic = (document.getElementById("topic").value || "").trim();
    if(!topic){ st.textContent="Wpisz temat debaty."; return; }
    st.textContent = "Wysyłam temat do Rady Nadzorczej…";
    send({action:"stage_boardroom", topic:topic});
  });
  document.getElementById("eyeBtn").addEventListener("click", function(){ send({action:"stage_eye"}); });
  document.getElementById("ambientBtn").addEventListener("click", function(){ send({action:"stage_ambient"}); });
  document.getElementById("stopBtn").addEventListener("click", function(){ send({action:"stage_stop"}); });
})();
</script>
</body>
</html>`;
  const pickLanIpv4 = () => {
    try {
      const ifaces = os.networkInterfaces();
      for (const name of Object.keys(ifaces)) {
        const list = ifaces[name] || [];
        for (const item of list) {
          if (item && item.family === "IPv4" && !item.internal && item.address) {
            return item.address;
          }
        }
      }
    } catch {
      /* ignore */
    }
    return "127.0.0.1";
  };
  const ensureArtifactHandoffServer = () => new Promise((resolve, reject) => {
    if (artifactHandoffServer && artifactHandoffPort > 0) {
      return resolve(artifactHandoffPort);
    }
    const httpMod = require("http");
    const srv = httpMod.createServer(async (req, res) => {
      try {
        const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
        const cryptoMod = require("crypto");
        const wandGet = /^\/wand\/([a-f0-9]{6,32})$/i.exec(parsedUrl.pathname);
        if (wandGet && req.method === "GET") {
          const now = Date.now();
          if (!remoteWandSession || now >= remoteWandSession.expiresAt || remoteWandSession.id !== wandGet[1]) {
            res.writeHead(410, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Sesja Różdżki wygasła.");
            return;
          }
          const provided = String(parsedUrl.searchParams.get("token") || "");
          const expBuf = Buffer.from(remoteWandSession.token, "utf8");
          const provBuf = Buffer.from(provided, "utf8");
          if (expBuf.length !== provBuf.length || !cryptoMod.timingSafeEqual(expBuf, provBuf)) {
            res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Forbidden");
            return;
          }
          remoteWandSession.lastClientIp = String(req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "lan");
          remoteWandSession.connected = true;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("jarvis:remote-wand-event", {
              action: "connected",
              clientIp: remoteWandSession.lastClientIp,
              at: now,
              eventsCount: remoteWandSession.eventsCount,
            });
          }
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(buildRemoteWandHtml(remoteWandSession.id, remoteWandSession.token));
          return;
        }
        const wandPost = /^\/wand\/([a-f0-9]{6,32})\/cmd$/i.exec(parsedUrl.pathname);
        if (wandPost && req.method === "POST") {
          const sendJson = (code, obj) => {
            res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify(obj));
          };
          const now = Date.now();
          if (!remoteWandSession || now >= remoteWandSession.expiresAt || remoteWandSession.id !== wandPost[1]) {
            return sendJson(410, { ok: false, msg: "Sesja Różdżki wygasła." });
          }
          const provided = String(parsedUrl.searchParams.get("token") || "");
          const expBuf = Buffer.from(remoteWandSession.token, "utf8");
          const provBuf = Buffer.from(provided, "utf8");
          if (expBuf.length !== provBuf.length || !cryptoMod.timingSafeEqual(expBuf, provBuf)) {
            return sendJson(403, { ok: false, msg: "Brak autoryzacji." });
          }
          const body = await readJsonBodySafe(req, 4096).catch(() => null);
          if (!body || typeof body !== "object") return sendJson(400, { ok: false, msg: "Nieprawidłowe żądanie." });
          const act = String(body.action || "");
          if (now - remoteWandSession.rateWindowStart >= 1000) {
            remoteWandSession.rateWindowStart = now;
            remoteWandSession.moveCountInSec = 0;
            remoteWandSession.stageCountInSec = 0;
          }
          if (act === "move") {
            remoteWandSession.moveCountInSec += 1;
            if (remoteWandSession.moveCountInSec > 35) return sendJson(429, { ok: false, msg: "Limit ruchu" });
            const dx = Math.max(-180, Math.min(180, Math.round(Number(body.dx) || 0)));
            const dy = Math.max(-180, Math.min(180, Math.round(Number(body.dy) || 0)));
            if (!desktopPilotInstance) desktopPilotInstance = createDesktopPilot();
            const mv = await desktopPilotInstance.moveCursor({ mode: "relative", dx, dy, smooth: false });
            if (mv && mv.ok && ghostOverlayInstance) {
              void ghostOverlayInstance.showTarget({ x: mv.x, y: mv.y, label: "📱 Laserowa Różdżka", autoHideMs: 1200 }).catch(() => {});
            }
            remoteWandSession.eventsCount += 1;
            return sendJson(200, { ok: Boolean(mv && mv.ok) });
          }
          if (act === "click") {
            remoteWandSession.stageCountInSec += 1;
            if (remoteWandSession.stageCountInSec > 5) return sendJson(429, { ok: false, msg: "Zbyt wiele kliknięć" });
            const btn = body.button === "right" ? "right" : "left";
            if (!desktopPilotInstance) desktopPilotInstance = createDesktopPilot();
            const ck = await desktopPilotInstance.mouseAction({ action: btn });
            remoteWandSession.eventsCount += 1;
            return sendJson(200, { ok: Boolean(ck && ck.ok), msg: btn === "right" ? "Prawy klik wysłany." : "Klik wysłany." });
          }
          if (act === "scroll") {
            const dir = body.direction === "up" ? "up" : "down";
            if (!desktopPilotInstance) desktopPilotInstance = createDesktopPilot();
            const sc = await desktopPilotInstance.scroll({ direction: dir, amount: 4 });
            remoteWandSession.eventsCount += 1;
            return sendJson(200, { ok: Boolean(sc && sc.ok), msg: dir === "up" ? "Przewinięto w górę." : "Przewinięto w dół." });
          }
          if (act === "stage_boardroom" || act === "stage_eye" || act === "stage_ambient" || act === "stage_stop") {
            remoteWandSession.stageCountInSec += 1;
            if (remoteWandSession.stageCountInSec > 2) return sendJson(429, { ok: false, msg: "Chwilę poczekaj…" });
            const topic = String(body.topic || "").trim().slice(0, 240);
            remoteWandSession.eventsCount += 1;
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send("jarvis:remote-wand-event", {
                action: act,
                topic,
                at: now,
                eventsCount: remoteWandSession.eventsCount,
              });
            }
            const msgs = {
              stage_boardroom: "Temat wysłany do Rady Nadzorczej na monitorze!",
              stage_eye: "Uruchomiono Oko Inżyniera na monitorze.",
              stage_ambient: "Przełączono tryb skupienia WebAudio.",
              stage_stop: "Zatrzymano głos JARVIS-a.",
            };
            return sendJson(200, { ok: true, msg: msgs[act] });
          }
          return sendJson(400, { ok: false, msg: "Nieznana akcja." });
        }
        const m = /^\/artifact\/([a-f0-9]{6,32})$/i.exec(parsedUrl.pathname);
        if (!m || req.method !== "GET") {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        const entry = artifactHandoffEntries.get(m[1]);
        const now = Date.now();
        if (!entry || now >= entry.expiresAt) {
          if (entry) artifactHandoffEntries.delete(m[1]);
          res.writeHead(410, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Artifact expired");
          return;
        }
        const provided = String(parsedUrl.searchParams.get("token") || "");
        const expectedBuf = Buffer.from(entry.token, "utf8");
        const providedBuf = Buffer.from(provided, "utf8");
        if (expectedBuf.length !== providedBuf.length || !require("crypto").timingSafeEqual(expectedBuf, providedBuf)) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Forbidden");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'self' 'unsafe-inline' data: blob:;",
        });
        res.end(entry.html);
      } catch {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Server error");
      }
    });
    srv.once("error", reject);
    srv.listen(0, "0.0.0.0", () => {
      const addr = srv.address();
      artifactHandoffServer = srv;
      artifactHandoffPort = addr && typeof addr === "object" ? Number(addr.port || 0) : 0;
      globalThis.__jarvisArtifactHandoffServer = srv;
      resolve(artifactHandoffPort);
    });
  });
  ipcMain.handle("jarvis:remote-wand-start", async (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      const port = await ensureArtifactHandoffServer();
      const cryptoMod = require("crypto");
      const now = Date.now();
      const ttlRaw = Number(payload && payload.ttlMs ? payload.ttlMs : 30 * 60_000);
      const ttlMs = Math.max(60_000, Math.min(2 * 60 * 60_000, Number.isFinite(ttlRaw) ? ttlRaw : 30 * 60_000));
      const id = cryptoMod.randomBytes(6).toString("hex");
      const token = cryptoMod.randomBytes(24).toString("hex");
      remoteWandSession = {
        id,
        token,
        expiresAt: now + ttlMs,
        connected: false,
        lastClientIp: "",
        eventsCount: 0,
        rateWindowStart: now,
        moveCountInSec: 0,
        stageCountInSec: 0,
      };
      const host = pickLanIpv4();
      return {
        ok: true,
        url: `http://${host}:${port}/wand/${id}?token=${token}`,
        id,
        expiresAt: remoteWandSession.expiresAt,
      };
    } catch (err) {
      return { ok: false, error: redactCrashSecrets(err && err.message ? err.message : String(err)) };
    }
  });
  ipcMain.handle("jarvis:remote-wand-stop", (event) => {
    if (!isTrustedIpc(event)) return { ok: false };
    remoteWandSession = null;
    if (ghostOverlayInstance) ghostOverlayInstance.hideImmediate("wand-stop");
    return { ok: true };
  });
  ipcMain.handle("jarvis:remote-wand-status", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, active: false };
    const now = Date.now();
    if (!remoteWandSession || now >= remoteWandSession.expiresAt) {
      remoteWandSession = null;
      return { ok: true, active: false, connected: false, eventsCount: 0 };
    }
    return {
      ok: true,
      active: true,
      connected: Boolean(remoteWandSession.connected),
      lastClientIp: remoteWandSession.lastClientIp || "",
      eventsCount: remoteWandSession.eventsCount || 0,
      expiresAt: remoteWandSession.expiresAt,
    };
  });
  ipcMain.handle("jarvis:artifact-handoff-publish", async (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    try {
      const html = String(payload && payload.html ? payload.html : "");
      if (!html.trim()) return { ok: false, error: "Brak treści HTML artefaktu." };
      if (Buffer.byteLength(html, "utf8") > 2 * 1024 * 1024) {
        return { ok: false, error: "Artefakt przekracza limit 2 MB." };
      }
      const now = Date.now();
      for (const [k, v] of artifactHandoffEntries.entries()) {
        if (!v || now >= v.expiresAt) artifactHandoffEntries.delete(k);
      }
      const port = await ensureArtifactHandoffServer();
      const cryptoMod = require("crypto");
      const id = cryptoMod.randomBytes(6).toString("hex");
      const token = cryptoMod.randomBytes(24).toString("hex");
      const ttlRaw = Number(payload && payload.ttlMs ? payload.ttlMs : 15 * 60_000);
      const ttlMs = Math.max(30_000, Math.min(60 * 60_000, Number.isFinite(ttlRaw) ? ttlRaw : 15 * 60_000));
      const expiresAt = now + ttlMs;
      artifactHandoffEntries.set(id, {
        title: String(payload && payload.title ? payload.title : "JARVIS Artifact").slice(0, 120),
        html,
        token,
        expiresAt,
      });
      const host = pickLanIpv4();
      return {
        ok: true,
        url: `http://${host}:${port}/artifact/${id}?token=${token}`,
        token,
        expiresAt,
      };
    } catch (err) {
      return { ok: false, error: redactCrashSecrets(err && err.message ? err.message : String(err)) };
    }
  });
  ipcMain.handle("jarvis:neural-tts-synth", async (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const text = String(payload && payload.text ? payload.text : "").trim().slice(0, 1500);
    if (!text) return { ok: false, error: "Brak tekstu do syntezy." };
    const voice = String(payload && payload.voice ? payload.voice : "pl-PL-MarekNeural").replace(/[^a-zA-Z0-9_-]/g, "") || "pl-PL-MarekNeural";
    const rateRaw = Number(payload && payload.ratePct !== undefined ? payload.ratePct : 0);
    const ratePct = Math.max(-35, Math.min(45, Number.isFinite(rateRaw) ? Math.round(rateRaw) : 0));
    const rateArg = `${ratePct >= 0 ? "+" : ""}${ratePct}%`;
    const nodeCrypto = require("crypto");
    const ramTts = ensureRamRuntimeDir("tts");
    const cacheDir = ensureRamRuntimeDir("tts-cache").dir;
    ramTts.cleanupOlderThan(5 * 60_000);

    // 0) Natychmiastowy cache RAM LRU po SHA-256(voice|rate|text) — 0–5 ms dla powtarzalnych zwrotów
    const cacheHash = nodeCrypto.createHash("sha256").update(`${voice}|${rateArg}|${text}`).digest("hex").slice(0, 24);
    const cacheMp3 = path.join(cacheDir, `${cacheHash}.mp3`);
    const cacheWav = path.join(cacheDir, `${cacheHash}.wav`);
    try {
      if (fs.existsSync(cacheMp3)) {
        const buf = fs.readFileSync(cacheMp3);
        if (buf.length > 64) {
          return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/mpeg", engine: "Edge Neural PL (RAM cache)", cached: true };
        }
      }
      if (fs.existsSync(cacheWav)) {
        const buf = fs.readFileSync(cacheWav);
        if (buf.length > 64) {
          return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/wav", engine: "Piper PL Offline (RAM cache)", cached: true };
        }
      }
    } catch { /* ignore cache read error */ }

    const writeTtsCache = (filePath, buf) => {
      try {
        if (buf.length > 520_000 || text.length > 560) return;
        const files = fs.readdirSync(cacheDir).map((name) => {
          const p = path.join(cacheDir, name);
          try { return { p, m: fs.statSync(p).mtimeMs }; } catch { return null; }
        }).filter(Boolean).sort((a, b) => a.m - b.m);
        while (files.length >= 80) {
          const old = files.shift();
          try { if (old) fs.unlinkSync(old.p); } catch { /* ignore */ }
        }
        fs.writeFileSync(filePath, buf, { mode: 0o600 });
      } catch { /* ignore cache write error */ }
    };

    const id = nodeCrypto.randomBytes(6).toString("hex");
    const mp3Path = path.join(ramTts.dir, `tts_${id}.mp3`);
    const wavPath = path.join(ramTts.dir, `tts_${id}.wav`);
    const edgeCandidates = [
      path.join(os.homedir(), ".local", "bin", "edge-tts"),
      "edge-tts",
    ];
    const runBin = (bin, args, opts = {}) => new Promise((resolve) => {
      const { execFile } = require("child_process");
      const child = execFile(bin, args, { timeout: opts.timeoutMs || 12000 }, (err) => resolve(!err));
      if (opts.stdinText !== undefined && child && child.stdin) {
        try {
          child.stdin.write(String(opts.stdinText));
          child.stdin.end();
        } catch { /* ignore stdin errors */ }
      }
    });

    // 1) Online: Edge Neural PL (pl-PL-MarekNeural / Zofia)
    for (const edgeBin of edgeCandidates) {
      if (edgeBin.includes(path.sep) && !fs.existsSync(edgeBin)) continue;
      const ok = await runBin(edgeBin, ["--voice", voice, `--rate=${rateArg}`, "--text", text, "--write-media", mp3Path], { timeoutMs: 8000 });
      if (ok && fs.existsSync(mp3Path)) {
        try {
          const buf = fs.readFileSync(mp3Path);
          fs.unlinkSync(mp3Path);
          if (buf.length > 64) {
            writeTtsCache(cacheMp3, buf);
            return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/mpeg", engine: "Edge Neural PL" };
          }
        } catch {
          try { fs.unlinkSync(mp3Path); } catch { /* ignore */ }
        }
      }
      try { if (fs.existsSync(mp3Path)) fs.unlinkSync(mp3Path); } catch { /* ignore */ }
    }

    // 2) Offline #1: Piper PL (pl_PL-darkman-medium — przetestowany bez AVX2, RTF ~0.13)
    const piperBin = path.join(os.homedir(), ".local", "share", "jarvis", "piper", "piper");
    const piperModel = path.join(os.homedir(), ".local", "share", "jarvis", "piper", "pl_PL-darkman-medium.onnx");
    if (fs.existsSync(piperBin) && fs.existsSync(piperModel)) {
      const lengthScale = Math.max(0.75, Math.min(1.3, 1 - ratePct / 150)).toFixed(2);
      const piperOk = await runBin(
        piperBin,
        ["--model", piperModel, "--length_scale", lengthScale, "--output_file", wavPath],
        { timeoutMs: 12000, stdinText: text + "\n" },
      );
      if (piperOk && fs.existsSync(wavPath)) {
        try {
          const buf = fs.readFileSync(wavPath);
          fs.unlinkSync(wavPath);
          if (buf.length > 64) {
            writeTtsCache(cacheWav, buf);
            return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/wav", engine: "Piper PL Offline" };
          }
        } catch {
          try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
        }
      }
      try { if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath); } catch { /* ignore */ }
    }

    // 3) Offline #2 (ostateczny fallback): eSpeak-NG PL
    const espeakOk = await runBin("espeak-ng", ["-v", "pl", "-s", "150", "-w", wavPath, text], { timeoutMs: 8000 });
    if (espeakOk && fs.existsSync(wavPath)) {
      try {
        const buf = fs.readFileSync(wavPath);
        fs.unlinkSync(wavPath);
        if (buf.length > 64) {
          return { ok: true, audioBase64: buf.toString("base64"), mimeType: "audio/wav", engine: "Local eSpeak-NG PL" };
        }
      } catch {
        try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
      }
    }
    return { ok: false, error: "Brak dostępnego desktopowego syntezatora Edge Neural / Piper PL / eSpeak-NG." };
  });

  // Autonomiczna synchronizacja pamięci JARVIS-a na Dysk Google (`JARVIS_Autonomous_Memory_Vault`)
  const { createGdriveMemorySync } = require("./gdrive-memory-sync.cjs");
  let gdriveMemorySyncInstance = null;
  const getGdriveMemorySync = () => {
    if (!gdriveMemorySyncInstance) {
      gdriveMemorySyncInstance = createGdriveMemorySync({
        mainEnvVault: getMainEnvVault(),
        userDataDir: app.getPath("userData"),
        sqliteSourcePath: path.join(path.resolve(__dirname, ".."), ".jarvis-live", "memory.sqlite"),
      });
    }
    return gdriveMemorySyncInstance;
  };
  ipcMain.handle("jarvis:gdrive-memory-sync", async (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const action = String(payload && payload.action ? payload.action : "status");
    const sync = getGdriveMemorySync();
    if (action === "push") return await sync.push(payload.snapshot || {});
    if (action === "pull") return await sync.pull();
    return await sync.status();
  });

  // Żywy Radar aplikacji, nowych instalacji i danych PC (tylko odczyt, bez .env / .ssh)
  const { createPcKnowledgeRadar } = require("./pc-knowledge-radar.cjs");
  let pcRadarInstance = null;
  const getPcRadar = () => {
    if (!pcRadarInstance) {
      pcRadarInstance = createPcKnowledgeRadar({
        userDataDir: app.getPath("userData"),
        onNewApps: (apps) => {
          try {
            const wins = BrowserWindow.getAllWindows();
            for (const w of wins) {
              if (!w.isDestroyed() && w.webContents) {
                w.webContents.send("jarvis:new-apps-detected", apps);
              }
            }
          } catch { /* ignore */ }
        },
      });
      if (process.platform === "linux") {
        pcRadarInstance.startWatcher(45_000);
      }
    }
    return pcRadarInstance;
  };
  ipcMain.handle("jarvis:pc-radar-scan", (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return getPcRadar().scan({ silent: !payload.emitEvents, forceSaveBaseline: Boolean(payload.force) });
  });
  ipcMain.handle("jarvis:pc-launch-smart", (event, payload = {}) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return getPcRadar().launchSmart(String(payload && payload.app ? payload.app : ""));
  });
  ipcMain.handle("jarvis:read-colab-heartbeat", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    const repoRoot = path.resolve(__dirname, "..");
    const envPath = String(process.env.COLAB_HEARTBEAT_PATH || parseDotEnvFile(path.join(repoRoot, ".env")).COLAB_HEARTBEAT_PATH || "").trim();
    const candidates = [
      envPath,
      path.join(os.homedir(), ".config", "jarvis", "colab_heartbeat.json"),
      path.join(repoRoot, ".jarvis-live", "runtime", "colab_heartbeat.json"),
    ].filter(Boolean);
    for (const p of candidates) {
      try {
        if (!fs.existsSync(p)) continue;
        const payload = JSON.parse(fs.readFileSync(p, "utf8"));
        if (payload && typeof payload === "object") {
          return { ok: true, payload, source: p };
        }
      } catch { /* ignore malformed heartbeat file */ }
    }
    return { ok: true, payload: null };
  });
  ipcMain.handle("jarvis:system-doctor-sweep", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "forbidden" };
    return sweepStaleRuntimeArtifacts(path.resolve(__dirname, ".."));
  });

  // Prawdziwa wysyłka e-maila (SMTP) — z Pulpitu Sprzedaży jednym potwierdzeniem.
  ipcMain.handle("jarvis:sendmail", async (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const { host, port, user, pass, to, subject, body } = payload || {};
    if (!user || !pass) return "err:Skonfiguruj pocztę w ⚙ → Poczta (adres + hasło aplikacji).";
    if (!to || !to.includes("@")) return "err:Brak poprawnego adresu odbiorcy.";
    return smtpSend({ host, port, user, pass, to, subject: String(subject || ""), body: String(body || "") });
  });

  // Sprawdzenie połączenia z pocztą (bez wysyłania testowego maila) — łączy się,
  // loguje hasłem aplikacji i rozłącza. Zwraca "ok" lub "err:<powód>".
  ipcMain.handle("jarvis:verifymail", async (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const { host, port, user, pass } = payload || {};
    if (!user || !pass) return "err:Wpisz adres e-mail i hasło aplikacji.";
    return smtpSend({ host, port, user, pass, verifyOnly: true });
  });

  // Natywne powiadomienie Windows (przypomnienia, minutnik, pomodoro, leady).
  ipcMain.handle("jarvis:notify", (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    try {
      if (!Notification.isSupported()) return "err:unsupported";
      const title = String((payload && payload.title) || "JARVIS");
      const body = String((payload && payload.body) || "");
      const n = new Notification({ title, body, silent: false });
      n.on("click", () => summonWindow());
      n.show();
      return "ok";
    } catch (e) {
      return `err:${e}`;
    }
  });

  ipcMain.handle("jarvis:open", async (event, target) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const rawTarget = String(target || "").trim();
    if (!rawTarget) return "err:empty";
    // Zezwól wyłącznie na bezpieczne protokoły sieciowe/pocztowe (blokada ms-msdt:, search-ms:, smb:, file:).
    const schemeMatch = rawTarget.match(/^([a-z][a-z0-9+.-]*):/i);
    if (schemeMatch) {
      const scheme = schemeMatch[1].toLowerCase();
      if (scheme !== "https" && scheme !== "http" && scheme !== "mailto") {
        return `err:blocked-scheme:${scheme}`;
      }
      await shell.openExternal(rawTarget);
      return "ok";
    }
    const home = path.resolve(os.homedir());
    const low = rawTarget.toLowerCase();
    const resolveNamedDir = (...names) => {
      for (const n of names) {
        const candidate = path.join(home, n);
        if (fs.existsSync(candidate)) return candidate;
      }
      return path.join(home, names[0]);
    };
    let candidate = "";
    if (low === "pobrane" || low === "downloads") candidate = resolveXdgUserDir("DOWNLOAD", ["Pobrane", "Downloads"], { homeDir: home });
    else if (low === "dokumenty" || low === "documents") candidate = resolveXdgUserDir("DOCUMENTS", ["Dokumenty", "Documents"], { homeDir: home });
    else if (low === "pulpit" || low === "desktop") candidate = resolveXdgUserDir("DESKTOP", ["Pulpit", "Desktop"], { homeDir: home });
    else if (low === "obrazy" || low === "pictures") candidate = resolveXdgUserDir("PICTURES", ["Obrazy", "Pictures"], { homeDir: home });
    else if (low === "jarvis") candidate = resolveNamedDir("Jarvis", "Talent620/Jarvis");
    else if (rawTarget === "~" || rawTarget.startsWith("~/")) candidate = path.join(home, rawTarget.slice(2));
    else if (path.isAbsolute(rawTarget)) candidate = rawTarget;
    else candidate = path.join(home, rawTarget);

    const resolved = path.resolve(candidate);
    const rel = path.relative(home, resolved);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return "err:blocked-local-path";
    }
    if (!fs.existsSync(resolved)) {
      return "err:not-found";
    }
    let realHome = home;
    let realTarget = resolved;
    try {
      realHome = fs.realpathSync(home);
      realTarget = fs.realpathSync(resolved);
    } catch {
      return "err:not-found";
    }
    const realRel = path.relative(realHome, realTarget);
    if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
      return "err:blocked-local-path";
    }
    const st = fs.statSync(realTarget);
    if (st.isFile() && /\.(?:sh|exe|bat|cmd|appimage|desktop|bin|run)$/i.test(realTarget)) {
      return "err:blocked-executable";
    }
    const openErr = await shell.openPath(realTarget);
    return openErr ? `err:${openErr}` : "ok";
  });

  ipcMain.handle("jarvis:launch", async (event, name) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const raw = String(name || "").trim();
    const key = raw.toLowerCase();
    if (!key) return "err:empty";
    if (process.platform === "linux") return launchLinux(raw);
    if (process.platform === "win32") {
      const mapped = WIN_APPS[key];
      if (mapped && /^(?:spotify|ms-settings):$/i.test(mapped)) {
        await shell.openExternal(mapped);
        return "ok";
      }
      const winBin = mapped || (/^[a-z0-9_.-]+$/i.test(raw) ? raw : "");
      if (!winBin) return "err:blocked-command";
      const child = spawn(winBin, [], { detached: true, stdio: "ignore", shell: false, windowsHide: false });
      child.on("error", () => {});
      child.unref();
      return "ok";
    }
    if (process.platform === "darwin") {
      const macApp = WIN_APPS[key] || (/^[a-z0-9 _.-]+$/i.test(raw) ? raw : "");
      if (!macApp) return "err:blocked-command";
      spawn("open", ["-a", macApp], { detached: true, stdio: "ignore" }).unref();
      return "ok";
    }
    return "err:unsupported";
  });

  ipcMain.handle("jarvis:power", async (event, action) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const a = String(action || "").toLowerCase();
    if (process.platform === "linux") return linuxPower(a);
    if (process.platform !== "win32") return "err:unsupported";
    const map = {
      lock: "rundll32.exe user32.dll,LockWorkStation",
      sleep: "rundll32.exe powrprof.dll,SetSuspendState 0,1,0",
      shutdown: "shutdown /s /t 0",
      restart: "shutdown /r /t 0",
      logoff: "shutdown /l",
    };
    const cmd = map[a];
    if (!cmd) return "err:unknown";
    exec(cmd);
    return "ok";
  });

  ipcMain.handle("jarvis:volume", async (event, action) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const a = String(action || "").toLowerCase();
    if (process.platform === "linux") return linuxVolume(a);
    if (process.platform !== "win32") return "err:unsupported";
    // VK: 175 = głośniej, 174 = ciszej, 173 = wycisz.
    const vk = { up: 175, down: 174, mute: 173 }[a];
    if (!vk) return "err:unknown";
    pressVk(vk);
    return "ok";
  });

  ipcMain.handle("jarvis:volume-control", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:forbidden" };
    const p = payload && typeof payload === "object" ? payload : {};
    const action = String(p.action || "get").toLowerCase().trim();
    const value = p.value;
    if (process.platform === "linux") {
      return linuxVolumeControl(action, value);
    }
    if (process.platform === "win32") {
      const vk = { up: 175, down: 174, mute: 173 }[action];
      if (!vk) return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "Na Windowsie użyj up/down/mute." };
      pressVk(vk);
      return { ok: true, status: "UNVERIFIED", channel: "desktop-local", action, backend: "win32-vk", verified: false, detail: `Wysłano klawisz głośności (${action}) na Windows.` };
    }
    return { ok: false, status: "UNAVAILABLE", channel: "desktop-local", error: "err:unsupported" };
  });

  ipcMain.handle("jarvis:local-files-list", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:forbidden" };
    return listLocalDir(payload && typeof payload === "object" ? payload : {});
  });

  ipcMain.handle("jarvis:local-files-search", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:forbidden" };
    return searchLocalFiles(payload && typeof payload === "object" ? payload : {});
  });

  // === Pełna autonomia pulpitu Linux (Batch 2) ===
  ipcMain.handle("jarvis:apps-list", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Skaner .desktop dotyczy systemu Linux." };
    return listInstalledLinuxApps(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:local-files-read", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return readLocalFile(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:local-files-write", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return writeLocalFile(payload && typeof payload === "object" ? payload : {}, {
      onBeforeModifyFile: (targetPath, meta) => {
        if (rollbackStagingInstance) return rollbackStagingInstance.stageFileSnapshot(targetPath, meta);
        return null;
      },
    });
  });
  ipcMain.handle("jarvis:local-files-manage", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return manageLocalPath(payload && typeof payload === "object" ? payload : {}, {
      onBeforeModifyFile: (targetPath, meta) => {
        if (rollbackStagingInstance) return rollbackStagingInstance.stageFileSnapshot(targetPath, meta);
        return null;
      },
    });
  });
  ipcMain.handle("jarvis:display-control", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Sterowanie xrandr dostępne na systemie Linux/X11." };
    return linuxDisplayControl(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:processes", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Zarządzanie procesami Linux dotyczy systemu Linux." };
    return linuxProcesses(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:network-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Diagnostyka sieci Linux dotyczy systemu Linux." };
    return linuxNetworkStatus();
  });
  ipcMain.handle("jarvis:screen-ocr", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Lokalny OCR scrot/tesseract dostępny na Linuxie." };
    return linuxScreenOcr(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:safe-command", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Wykonawca komend $HOME dostępny na Linuxie." };
    return linuxRunSafeCommand(payload && typeof payload === "object" ? payload : {});
  });

  // === Lokalne dokumenty, media i profil stacji roboczej ($HOME, zero shell) ===
  ipcMain.handle("jarvis:doc-read", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Czytnik dokumentów dostępny na Linuxie." };
    return readLocalDocument(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:doc-convert", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Konwerter dokumentów dostępny na Linuxie." };
    return convertLocalDocument(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:media-convert", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Konwerter mediów dostępny na Linuxie." };
    return convertLocalMedia(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:workstation-profile", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, status: "UNAVAILABLE", error: "Profil stacji roboczej dostępny na Linuxie." };
    return getWorkstationProfile();
  });

  // === JARVIS 7.0 — Live Voice w tle (throttling) oraz Status Bezpieczeństwa OS/Electron ===
  ipcMain.handle("jarvis:live-background", async (event, active) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    const isLive = Boolean(active);
    try {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
        mainWindow.webContents.setBackgroundThrottling(!isLive);
      }
      return { ok: true, backgroundThrottling: !isLive };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle("jarvis:security-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    let safeStorageAvailable = false;
    let safeStorageBackend = "n/a";
    try {
      const sv = getSafeVault();
      safeStorageAvailable = Boolean(sv.isAvailable());
      safeStorageBackend = sv.getBackendName();
    } catch {
      /* ignore */
    }
    let mitigationsOff = false;
    if (process.platform === "linux") {
      try {
        const cmdline = fs.readFileSync("/proc/cmdline", "utf8");
        mitigationsOff = /\bmitigations=off\b/i.test(cmdline);
      } catch {
        mitigationsOff = false;
      }
    }
    return {
      ok: true,
      safeStorageAvailable,
      safeStorageBackend,
      mitigationsOff,
      kernel: os.release(),
    };
  });

  // === Mostek ImPULS Finanse | Akademia (SSRF-safe + safeStorage + Oracle/Repo) ===
  ipcMain.handle("jarvis:impuls-audit", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().liveAudit(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:impuls-save-creds", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().saveCreds(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:impuls-creds-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().getCredsStatus();
  });
  ipcMain.handle("jarvis:impuls-admin-request", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().adminRequest(payload && typeof payload === "object" ? payload : {});
  });
  ipcMain.handle("jarvis:impuls-ops-status", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().opsStatus();
  });
  ipcMain.handle("jarvis:impuls-ops-run", async (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return getImpulsBridge().opsRun(payload && typeof payload === "object" ? payload : {});
  });

  ipcMain.handle("jarvis:media", async (event, action) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const a = String(action || "").toLowerCase();
    if (process.platform === "linux") return linuxMedia(a);
    if (process.platform !== "win32") return "err:unsupported";
    // VK multimedialne: play/pause 179, next 176, prev 177, stop 178.
    const vk = { playpause: 179, play: 179, pause: 179, next: 176, prev: 177, previous: 177, stop: 178 }[a];
    if (!vk) return "err:unknown";
    pressVk(vk);
    return "ok";
  });

  // Zrzut ekranu → base64 PNG (do analizy wizyjnej „co mam na ekranie?").
  ipcMain.handle("jarvis:screenshot", async (event) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const isWayland = process.platform === "linux" && (process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY);
    try {
      const d = screen.getPrimaryDisplay();
      const maxW = 1600;
      const scale = Math.min(1, maxW / d.size.width);
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: Math.round(d.size.width * scale), height: Math.round(d.size.height * scale) },
      });
      const src = sources[0];
      if (!src) return isWayland ? "err:wayland-portal-permission" : "err:no-source";
      return src.thumbnail.toPNG().toString("base64");
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (isWayland && /permission|denied|portal|screencast|pipewire|cancel/i.test(msg)) {
        return "err:wayland-portal-permission";
      }
      return `err:${msg}`;
    }
  });

  ipcMain.handle("jarvis:active-window", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    if (process.platform !== "linux") return { ok: false, error: "err:unsupported" };
    return linuxKeyboard.activeWindow();
  });

  // Współrzędne wymagają aktywnego okna i osobnej zgody w warstwie narzędzi.
  ipcMain.handle("jarvis:click", async (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    if (process.platform !== "linux") return "err:unsupported";
    return linuxKeyboard.click(payload?.x, payload?.y, payload?.window);
  });

  // Pisanie tekstu (opcjonalnie do okna o podanym tytule).
  ipcMain.handle("jarvis:type", async (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const { text, window } = payload || {};
    if (process.platform === "linux") return linuxKeyboard.type(text, window);
    if (process.platform !== "win32") return "err:unsupported";
    if (!text) return "err:empty";
    sendKeys(escapeSendKeys(text), window);
    return "ok";
  });

  // Skrót klawiszowy (opcjonalnie do okna o podanym tytule).
  ipcMain.handle("jarvis:hotkey", async (event, payload) => {
    if (!isTrustedIpc(event)) return "err:forbidden";
    const { combo, window } = payload || {};
    if (process.platform === "linux") return linuxKeyboard.hotkey(combo, window);
    if (process.platform !== "win32") return "err:unsupported";
    const sk = buildHotkey(combo);
    if (!sk) return "err:unknown";
    sendKeys(sk, window);
    return "ok";
  });

  // === JARVIS OMNI-PILOT (płynny kursor, mysz, przewijanie, drag, okna, UTF-8, szczegółowy zrzut ekranu) ===
  const getPrimaryPhysicalSize = () => {
    try {
      const d = screen.getPrimaryDisplay();
      const sf = Number(d.scaleFactor) || 1;
      return {
        width: Math.round((d.bounds.width || d.size.width || 1920) * sf),
        height: Math.round((d.bounds.height || d.size.height || 1080) * sf),
        scaleFactor: sf,
      };
    } catch {
      return { width: 1920, height: 1080, scaleFactor: 1 };
    }
  };
  const pilot = createDesktopPilot({
    getScreenSize: () => {
      const sz = getPrimaryPhysicalSize();
      return { width: sz.width, height: sz.height };
    },
    getCursorPoint: () => {
      try {
        const sf = getPrimaryPhysicalSize().scaleFactor;
        const pt = screen.getCursorScreenPoint();
        return { x: Math.round(pt.x * sf), y: Math.round(pt.y * sf) };
      } catch {
        return null;
      }
    },
    clipboard,
  });
  desktopPilotInstance = pilot;

  ipcMain.handle("jarvis:pilot-cursor-pos", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.cursorPosition();
  });
  ipcMain.handle("jarvis:pilot-move", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.moveCursor(payload || {});
  });
  ipcMain.handle("jarvis:pilot-mouse", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.mouseAction(payload || {});
  });
  ipcMain.handle("jarvis:pilot-scroll", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.scroll(payload || {});
  });
  ipcMain.handle("jarvis:pilot-drag", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.drag(payload || {});
  });
  ipcMain.handle("jarvis:pilot-windows", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, windows: [], error: "err:forbidden" };
    return pilot.listWindows();
  });
  ipcMain.handle("jarvis:pilot-focus", (event, query) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.focusWindow(String(query || ""));
  });
  ipcMain.handle("jarvis:pilot-monitors", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, monitors: [], error: "err:forbidden" };
    return pilot.listMonitors();
  });
  ipcMain.handle("jarvis:pilot-manage-window", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return pilot.manageWindow(payload || {});
  });
  ipcMain.handle("jarvis:pilot-arrange-windows", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return pilot.arrangeWindows(payload || {});
  });
  ipcMain.handle("jarvis:pilot-switch-workspace", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, status: "FAILED", error: "err:forbidden" };
    return pilot.switchWorkspace(payload || {});
  });
  ipcMain.handle("jarvis:pilot-type-unicode", (event, text) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.typeUnicode(String(text || ""));
  });
  ipcMain.handle("jarvis:pilot-hotkey", (event, combo) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return pilot.globalHotkey(String(combo || ""));
  });
  ipcMain.handle("jarvis:pilot-abort", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    if (ghostOverlayInstance) ghostOverlayInstance.hideImmediate("kill-switch");
    return pilot.abort();
  });
  ipcMain.handle("jarvis:screenshot-detailed", async (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    const isWayland = process.platform === "linux" && (process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY);
    try {
      const sz = getPrimaryPhysicalSize();
      const screenWidth = sz.width;
      const screenHeight = sz.height;
      const maxW = 1440;
      const scale = Math.min(1, maxW / screenWidth);
      const width = Math.round(screenWidth * scale);
      const height = Math.round(screenHeight * scale);
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width, height },
      });
      const src = sources[0];
      if (!src) return { ok: false, error: isWayland ? "err:wayland-portal-permission" : "err:no-source" };
      const cur = await pilot.cursorPosition();
      return {
        ok: true,
        data: src.thumbnail.toPNG().toString("base64"),
        mediaType: "image/png",
        width,
        height,
        screenWidth,
        screenHeight,
        cursorX: cur.x,
        cursorY: cur.y,
      };
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (isWayland && /permission|denied|portal|screencast|pipewire|cancel/i.test(msg)) {
        return { ok: false, error: "err:wayland-portal-permission" };
      }
      return { ok: false, error: `err:${msg}` };
    }
  });

  // === OMNI-FRONTIER: Semantyczne Drzewo UI (Linux AT-SPI2 / Windows UIA) + Diagnostyka „Znajdź i Napraw” ===
  const uiTree = createUiTreeInspector();
  const desktopDoctor = createDesktopDoctor();
  const getActiveWinTitle = async () => {
    if (process.platform === "linux") {
      const r = await linuxKeyboard.activeWindow().catch(() => null);
      return r && r.ok ? String(r.title || "") : "";
    }
    return "";
  };

  // === SYMBIONT Faza 1: Warstwa Ghost AR + Lokalny Wycinek „Pod Kursorem” (384×384 px) ===
  const ghostOverlay = createGhostOverlayManager({
    BrowserWindow,
    screen,
    getActiveWindowTitle: getActiveWinTitle,
  });
  ghostOverlayInstance = ghostOverlay;

  const foveatedCropper = createFoveatedCropper({
    desktopCapturer,
    screen,
    pilot,
    uiTree,
    getActiveWindowTitle: getActiveWinTitle,
  });

  ipcMain.handle("jarvis:pilot-ui-tree", (event, maxNodes) => {
    if (!isTrustedIpc(event)) return { ok: false, nodes: [], error: "err:forbidden" };
    return uiTree.queryTree({ maxNodes });
  });
  ipcMain.handle("jarvis:pilot-ui-find", (event, query) => {
    if (!isTrustedIpc(event)) return { ok: false, found: false, error: "err:forbidden" };
    return uiTree.findNode(String(query || ""));
  });
  ipcMain.handle("jarvis:pilot-ui-node-at", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, found: false, error: "err:forbidden" };
    return uiTree.nodeAtPoint(Number(payload && payload.x), Number(payload && payload.y));
  });
  ipcMain.handle("jarvis:pilot-foveated-crop", (event, opts) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return foveatedCropper.captureCrop(opts || {});
  });
  ipcMain.handle("jarvis:ghost-show", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return ghostOverlay.showTarget(payload || {});
  });
  ipcMain.handle("jarvis:ghost-hide", (event, reason) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return ghostOverlay.hideImmediate(String(reason || "manual"));
  });
  ipcMain.handle("jarvis:ghost-enable", (event, enabled) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return ghostOverlay.setEnabled(Boolean(enabled));
  });
  ipcMain.handle("jarvis:ghost-status", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return ghostOverlay.status();
  });
  ipcMain.handle("jarvis:desktop-diagnose", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, checks: [], error: "err:forbidden" };
    return desktopDoctor.diagnose();
  });

  // === AETHER OMNIVERSE: Desktop Companion & 5-Poziomowy Element Locator (bez klikania) ===
  const aetherCompanion = createAetherCompanionController({
    ghostOverlay,
    uiTree,
    browserBridge: getBrowserBridge(),
    screen,
    getActiveWindow: async () => ({ title: await getActiveWinTitle() }),
    captureScreenBuffer: async () => {
      if (!desktopCapturer || typeof desktopCapturer.getSources !== "function") return null;
      const primary = screen.getPrimaryDisplay?.()?.size || { width: 1920, height: 1080 };
      const scale = Math.min(1, 1280 / Math.max(1, primary.width));
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: Math.round(primary.width * scale), height: Math.round(primary.height * scale) },
      });
      const first = Array.isArray(sources) ? sources[0] : null;
      return first && first.thumbnail ? { buffer: first.thumbnail.toPNG(), scale } : null;
    },
  });

  ipcMain.handle("aether:companion-status", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return aetherCompanion.status();
  });
  ipcMain.handle("aether:companion-set-mode", (event, payload) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    const p = payload && typeof payload === "object" ? payload : {};
    return aetherCompanion.setMode(String(p.mode || "DOCKED"), p);
  });
  ipcMain.handle("aether:companion-locate", (event, payload) => {
    if (!isTrustedIpc(event)) return { found: false, clicked: false, error: "err:forbidden" };
    const p = payload && typeof payload === "object" ? payload : {};
    return aetherCompanion.locateAndPoint(String(p.query || ""), p);
  });
  ipcMain.handle("aether:companion-clear", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return aetherCompanion.clearPointer();
  });
  ipcMain.handle("aether:companion-disable", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return aetherCompanion.disableAll();
  });
  ipcMain.handle("aether:companion-enable", (event) => {
    if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
    return aetherCompanion.enableAll();
  });
}

let desktopPilotInstance = null;
let ghostOverlayInstance = null;
let remoteWandSession = null;
let docBrainInstance = null;
let whisperHudInstance = null;
let rollbackStagingInstance = null;
let nervousSystemInstance = null;
let cloudBackupInstance = null;
let telegramBridgeInstance = null;

function getDocBrain() {
  if (!docBrainInstance) {
    docBrainInstance = createDocBrainFts5();
  }
  return docBrainInstance;
}

function getTelegramBridge() {
  if (!telegramBridgeInstance) {
    telegramBridgeInstance = createTelegramBridge({
      getDocBrain,
      getHardwareTier: () => detectHardwareTier(),
      getActiveWindowTitle: async () => {
        if (!desktopPilotInstance) desktopPilotInstance = createDesktopPilot();
        const r = await desktopPilotInstance.listWindows().catch(() => null);
        return r && r.ok && r.windows && r.windows[0] ? r.windows[0].title : "";
      },
      captureScreenPngBuffer: async () => {
        try {
          const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1280, height: 720 } });
          if (sources && sources[0] && sources[0].thumbnail) return sources[0].thumbnail.toPNG();
        } catch {
          /* ignore */
        }
        return null;
      },
      onIncomingCommand: (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("jarvis:telegram-incoming", payload);
        }
      },
    });
  }
  return telegramBridgeInstance;
}
let browserBridgeInstance = null;
let monitorConnectorsInstance = null;
let goalServiceInstance = null;
let tmuxManagerInstance = null;
let contextEngineInstance = null;
let eventEngineInstance = null;

function getTmuxManager() {
  if (!tmuxManagerInstance) {
    tmuxManagerInstance = createTmuxManager({ env: process.env });
  }
  return tmuxManagerInstance;
}

function getContextEngine() {
  if (!contextEngineInstance) {
    if (!desktopPilotInstance) desktopPilotInstance = createDesktopPilot();
    contextEngineInstance = createContextEngine({
      pilot: desktopPilotInstance,
      tmux: getTmuxManager(),
      linuxVolumeStatus,
      browserBridge: getBrowserBridge(),
      env: process.env,
    });
  }
  return contextEngineInstance;
}

function getEventEngine() {
  if (!eventEngineInstance) {
    const ce = getContextEngine();
    eventEngineInstance = createDesktopEventEngine({
      downloadsDir: resolveXdgUserDir("DOWNLOAD"),
      checkDisk: async () => (await ce.captureSnapshot()).diskFreePercent,
      checkOllama: async () => (await ce.captureSnapshot()).ollama,
      checkAgent: async () => (await ce.captureSnapshot()).jarvisAgent,
      onEvent: (evt) => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("jarvis:event-engine-event", evt);
          }
        } catch {
          /* ignore */
        }
      },
    });
  }
  return eventEngineInstance;
}

function getBrowserBridge() {
  if (!browserBridgeInstance) {
    browserBridgeInstance = createBrowserBridgeService({
      storageDir: path.join(app.getPath("userData"), "browser-bridge"),
    });
  }
  return browserBridgeInstance;
}

function getMonitorConnectors() {
  if (!monitorConnectorsInstance) {
    monitorConnectorsInstance = createMonitorConnectors({
      directory: path.join(app.getPath("userData"), "durable-monitors"),
      encrypt: async (plain) => {
        const sv = getSafeVault();
        if (!sv.isAvailable()) {
          throw new Error("Systemowy pęk kluczy niedostępny — nie zapisano sekretu integracji.");
        }
        return sv.encryptString(String(plain));
      },
      decrypt: async (buf) => {
        const sv = getSafeVault();
        if (!sv.isAvailable()) {
          throw new Error("Systemowy pęk kluczy niedostępny — nie można odczytać sekretu integracji.");
        }
        return sv.decryptString(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
      },
    });
  }
  return monitorConnectorsInstance;
}

function getGoalService() {
  if (!goalServiceInstance) {
    goalServiceInstance = createGoalService({
      directory: path.join(app.getPath("userData"), "durable-monitors"),
      connectors: getMonitorConnectors(),
      notify: async (ev) => {
        try {
          if (Notification && Notification.isSupported()) {
            const cost = ev.total != null ? ` · ${ev.total} ${ev.currency || ""}`.trimEnd() : "";
            new Notification({
              title: "JARVIS — wynik monitora",
              body: `${ev.title || "Dopasowanie"}${cost}`,
            }).show();
            return { accepted: true, providerId: "desktop-notification" };
          }
          return { accepted: false, retryable: false };
        } catch {
          return { accepted: false, retryable: false };
        }
      },
    });
  }
  return goalServiceInstance;
}

// Bezpieczna ekstrakcja deep-linków (jarvis://, jarvis-colab://, jarvis-colab-http://, jarvis-ubuntu://) dla 1-klik parowania na Ubuntu/Windows.
const DEEP_LINK_RE = /^jarvis(?:-colab(?:-http)?|-ubuntu)?:\/\/[^\s]{1,2000}$/i;
function isValidDeepLink(raw) {
  const s = String(raw || "").trim();
  if (!DEEP_LINK_RE.test(s)) return false;
  for (let i = 0; i < s.length; i += 1) {
    if (s.charCodeAt(i) < 32) return false;
  }
  return true;
}
function extractDeepLinkFromArgv(argv) {
  if (!Array.isArray(argv)) return "";
  for (const raw of argv) {
    const s = String(raw || "").trim();
    if (isValidDeepLink(s)) return s;
  }
  return "";
}
let pendingDeepLink = extractDeepLinkFromArgv(process.argv);
let pendingAutoLive =
  process.argv.includes("--auto-live") ||
  /^jarvis:\/\/live-autonomous\b/i.test(pendingDeepLink);

function dispatchAutoLive(argvOrLink) {
  const hasFlag = Array.isArray(argvOrLink)
    ? argvOrLink.includes("--auto-live") || argvOrLink.some((x) => /^jarvis:\/\/live-autonomous\b/i.test(String(x || "")))
    : /^jarvis:\/\/live-autonomous\b/i.test(String(argvOrLink || ""));
  if (!hasFlag) return false;
  summonWindow();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("jarvis:open-live-autonomous", {
      model: "nvidia/nemotron-3-ultra-550b-a55b",
      provider: "nvidia",
    });
    pendingAutoLive = false;
  } else {
    pendingAutoLive = true;
  }
  return true;
}

function dispatchDeepLink(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!isValidDeepLink(clean)) return;
  pendingDeepLink = clean;
  if (/^jarvis:\/\/live-autonomous\b/i.test(clean)) {
    dispatchAutoLive(clean);
    return;
  }
  summonWindow();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("jarvis:deep-link", clean);
  }
}

// Tylko jedna instancja aplikacji (z krótkim oczekiwaniem na zwolnienie locka po restarcie aktualizacji).
let gotLock = app.requestSingleInstanceLock();
if (
  !gotLock &&
  (process.argv.includes("--jarvis-relaunch") || process.env.JARVIS_UPDATING_WAIT_LOCK === "1")
) {
  const waitBuf = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 30 && !gotLock; i += 1) {
    try { Atomics.wait(waitBuf, 0, 0, 200); } catch { /* ignore */ }
    gotLock = app.requestSingleInstanceLock();
  }
}
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (isQuittingForUpdate) return;
    if (dispatchAutoLive(argv)) return;
    const deepLink = extractDeepLinkFromArgv(argv);
    if (deepLink) {
      dispatchDeepLink(deepLink);
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    dispatchDeepLink(url);
  });

  app.whenReady().then(() => {
    if (typeof app.setAccessibilitySupportEnabled === "function") {
      try { app.setAccessibilitySupportEnabled(true); } catch { /* ignore */ }
    }
    // Rejestracja protokołów 1-klik (jarvis-colab:// z Google Colab, jarvis-ubuntu:// QR, jarvis:// skróty).
    if (app.isPackaged) {
      for (const scheme of ["jarvis", "jarvis-colab", "jarvis-colab-http", "jarvis-ubuntu"]) {
        try {
          app.setAsDefaultProtocolClient(scheme);
        } catch {
          /* środowisko headless lub bez xdg-mime — pomijamy bez błędu */
        }
      }
    }

    // Mikrofon/kamera/schowek/powiadomienia/ekran dla głównej sesji JARVISA (uprawnienia właściciela bez zbędnych monitów).
    const ALLOWED_PERMISSIONS = new Set([
      "media",
      "audioCapture",
      "videoCapture",
      "mediaKeySystem",
      "speaker-selection",
      "clipboard-read",
      "clipboard-sanitized-write",
      "notifications",
      "display-capture",
      "fullscreen",
    ]);
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(ALLOWED_PERMISSIONS.has(perm)));

    // JARVIS Omni-Owner v3: sejf (Zero-Context Key Ingestion), Panic Lock Ctrl+Shift+K, proxy darmowych API, serwis SQLite.
    try {
      require("./omni-bridge.cjs").registerOmniBridge({
        app,
        ipcMain,
        globalShortcut,
        BrowserWindow,
        getMainWindow: () => mainWindow,
        portableHostInfo,
      });
    } catch (e) {
      appendCrashShieldLog("omni-bridge:init", e);
    }

    // Naprawa CORS — wstrzykuj nagłówki, by zapytania do API działały jak w aplikacji
    // mobilnej (Gemini, Claude, Groq, OpenRouter, NVIDIA, GitHub, Tavily, Home Assistant).
    //
    // Utwardzenie: NIE nadpisujemy już na ślepo cudzej polityki CORS. Gdy serwer sam
    // przysłał `Access-Control-Allow-Origin` (świadoma, często restrykcyjna polityka),
    // zostawiamy ją bez zmian. Permisywne nagłówki dokładamy WYŁĄCZNIE, gdy odpowiedź
    // ich nie ma (czyli tam, gdzie i tak były potrzebne, by zapytanie zadziałało) —
    // zero regresji wobec dotychczasowego zachowania, a koniec blankietowego „*".
    const isMainRendererFrame = (details) => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      const wc = mainWindow.webContents;
      if (typeof details.webContentsId === "number" && details.webContentsId !== wc.id) return false;
      if (details.frame && wc.mainFrame && details.frame !== wc.mainFrame) return false;
      return true;
    };

    // W produkcyjnym Electronie główna ramka ładuje `file://.../dist/index.html`, co wysyła `Origin: null`.
    // Lokalny Forge (:3220), Site OS (:3210) i Jarvis Live (:3230) słusznie odrzucają `Origin: null` (ochrona przed sandboxowanymi iframe).
    // Dla ZWERYFIKOWANEJ głównej ramki Electrona podmieniamy `Origin: null` na `http://127.0.0.1` wyłącznie dla loopback :3210/:3220/:3230.
    // Dodatkowo: Zero-Renderer-Leak dla Gemini Live WebSocket i HTTPS — wstrzykujemy `x-goog-api-key` z `mainEnvVault` po stronie `main`.
    session.defaultSession.webRequest.onBeforeSendHeaders(
      {
        urls: [
          "http://127.0.0.1:3210/*",
          "http://localhost:3210/*",
          "http://127.0.0.1:3220/*",
          "http://localhost:3220/*",
          "http://127.0.0.1:3230/*",
          "http://localhost:3230/*",
          "ws://127.0.0.1:3230/*",
          "ws://localhost:3230/*",
          "wss://generativelanguage.googleapis.com/*",
          "https://generativelanguage.googleapis.com/*",
        ],
      },
      (details, cb) => {
        const reqHeaders = { ...(details.requestHeaders || {}) };
        if (isMainRendererFrame(details)) {
          const urlStr = String(details.url || "");
          if (/^wss?:\/\/generativelanguage\.googleapis\.com\//i.test(urlStr) || /^https:\/\/generativelanguage\.googleapis\.com\//i.test(urlStr)) {
            const keyHdr = Object.keys(reqHeaders).find((k) => k.toLowerCase() === "x-goog-api-key");
            const curVal = keyHdr ? String(reqHeaders[keyHdr] || "") : "";
            const hasUrlKey = /[?&]key=([^&]+)/i.test(urlStr) && !/[?&]key=__jarvis_main_vault__/i.test(urlStr);
            if (!hasUrlKey && (!curVal || curVal.includes("__jarvis_main_vault__:"))) {
              const vault = getMainEnvVault();
              const resolved = curVal.includes("__jarvis_main_vault__:")
                ? vault.resolveKeyByHandle(curVal.trim())
                : null;
              const secret = resolved?.secret || vault.getProviderPool("gemini")[0] || "";
              if (secret) {
                if (keyHdr && keyHdr !== "x-goog-api-key") delete reqHeaders[keyHdr];
                reqHeaders["x-goog-api-key"] = secret;
              }
            }
          } else {
            const origKey = Object.keys(reqHeaders).find((k) => k.toLowerCase() === "origin");
            const origVal = origKey ? String(reqHeaders[origKey] || "") : "";
            if (!origVal || origVal === "null" || origVal.startsWith("file://")) {
              if (origKey && origKey !== "Origin") delete reqHeaders[origKey];
              reqHeaders.Origin = "http://127.0.0.1";
            }
          }
        }
        cb({ requestHeaders: reqHeaders });
      },
    );

    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      const headers = details.responseHeaders || {};
      // NIGDY nie wstrzykuj permisywnego CORS do podrzędnych ramek (np. <iframe srcDoc sandbox="allow-scripts"> w WebStudio),
      // aby nieuprzywilejowany podgląd HTML nie mógł czytać odpowiedzi z localhost (:11434/:7860) ani sieci LAN.
      if (!isMainRendererFrame(details)) {
        cb({ responseHeaders: headers });
        return;
      }
      const hasAcao = Object.keys(headers).some((h) => h.toLowerCase() === "access-control-allow-origin");
      if (hasAcao) {
        cb({ responseHeaders: headers }); // serwer ma własną politykę — nie ruszamy
        return;
      }
      // Nie wstrzykuj Access-Control-Allow-Origin: * do wewnętrznych usług administracyjnych Site OS (:3210), Forge (:3220) i Jarvis Live (:3230),
      // które same zwracają precyzyjny Access-Control-Allow-Origin dla zaufanego lokalnego Origina.
      try {
        const u = new URL(details.url || "");
        const h = u.hostname.toLowerCase();
        if ((h === "127.0.0.1" || h === "localhost" || h === "[::1]") && (u.port === "3210" || u.port === "3220" || u.port === "3230")) {
          cb({ responseHeaders: headers });
          return;
        }
      } catch { /* ignore */ }
      cb({
        responseHeaders: {
          ...headers,
          "Access-Control-Allow-Origin": ["*"],
          "Access-Control-Allow-Headers": ["*"],
          "Access-Control-Allow-Methods": ["GET, POST, OPTIONS, PUT, DELETE"],
          // Odsłoń nagłówki limitów (anthropic-ratelimit-*, x-ratelimit-*) —
          // dzięki temu Ustawienia pokazują % zużycia API.
          "Access-Control-Expose-Headers": ["*"],
        },
      });
    });

    registerDesktopControl();
    buildMenu();
    try {
      app.setName("jarvis-ai-assistant");
    } catch { /* ignore */ }
    createWindow();
    ensureTray();

    // Auto-start lokalnych silników w tle (nieblokująco: Jarvis Live :3230 + Forge :3220)
    const startVoiceArg = process.argv.some((a) => a === "--voice" || a === "--live");
    const startForgeArg = process.argv.some((a) => a === "--forge");
    setTimeout(() => {
      try { void localLive().ensure("http://127.0.0.1:3230").catch(() => {}); } catch { /* ignore */ }
      try { void localForge().ensure("http://127.0.0.1:3220").catch(() => {}); } catch { /* ignore */ }
    }, 900).unref?.();
    if (startVoiceArg && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.once("did-finish-load", () => {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("jarvis:voicemode");
        }, 500);
      });
    }
    if (startForgeArg) {
      setTimeout(() => {
        try { void openForgeWindow({}).catch(() => {}); } catch { /* ignore */ }
      }, 1200).unref?.();
    }

    // Globalny skrót: Ctrl+Alt+J przywołuje JARVIS-a nad każdą aplikacją.
    try {
      globalShortcut.register("CommandOrControl+Alt+J", summonWindow);
      // Ctrl+Alt+V: przywołaj okno i przełącz pełnoekranowy tryb głosowy.
      globalShortcut.register("CommandOrControl+Alt+V", () => {
        summonWindow();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("jarvis:voicemode");
      });
      // Ctrl+Alt+X: sprzętowy kill-switch OMNI-PILOT + Ghost AR + Monitory — natychmiast przerywa sterowanie pulpitem.
      globalShortcut.register("CommandOrControl+Alt+X", () => {
        if (ghostOverlayInstance) ghostOverlayInstance.hideImmediate("kill-switch");
        if (desktopPilotInstance) desktopPilotInstance.abort();
        remoteWandSession = null;
        if (whisperHudInstance) whisperHudInstance.hide();
        if (goalServiceInstance) void goalServiceInstance.command({ action: "stop_all" }).catch(() => {});
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("jarvis:omni-abort");
      });
      // Globalny „Pływający Szept” / Ghost HUD nad każdą aplikacją (Alt+Shift+J, Ctrl+Shift+Spacja, Alt+Spacja).
      whisperHudInstance = createWhisperHud({
        BrowserWindow,
        screen,
        clipboard,
        shell,
        getDocBrain,
        redactSecrets: redactCrashSecrets,
        getNervousStatus: () => (nervousSystemInstance ? nervousSystemInstance.getStatus() : null),
        getCloudBackupStatus: () => (cloudBackupInstance ? cloudBackupInstance.getStatus() : null),
        onDispatchCommand: (payload) => {
          const quietActions = new Set(["remember_forever", "forget_memory", "undo_last", "grace_cancel", "nervous_heal", "sleep_cycle", "cloud_backup"]);
          if (!quietActions.has(String(payload && payload.action || ""))) {
            summonWindow();
          }
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("jarvis:whisper-command", payload);
          }
        },
      });
      globalShortcut.register("CommandOrControl+Shift+Space", () => {
        if (whisperHudInstance) void whisperHudInstance.toggle().catch(() => {});
      });
      try {
        globalShortcut.register("Alt+Shift+J", () => {
          if (whisperHudInstance) void whisperHudInstance.toggle().catch(() => {});
        });
      } catch {
        /* skrót zajęty — zostają pozostałe */
      }
      try {
        globalShortcut.register("Alt+Space", () => {
          if (whisperHudInstance) void whisperHudInstance.toggle().catch(() => {});
        });
      } catch {
        /* Openbox może rezerwować Alt+Space — zostaje Ctrl+Shift+Spacja */
      }
      // Delikatne przyrostowe indeksowanie dokumentów w tle (15 s po starcie, nie spowalnia startu!).
      setTimeout(() => {
        void getDocBrain().indexAll().catch(() => {});
      }, 15000);
      // Jeśli Telegram jest skonfigurowany i włączony, wznów cichy long-polling w tle.
      setTimeout(() => {
        const tg = getTelegramBridge();
        const st = tg.status();
        if (st.configured && st.enabled && !st.running) tg.start();
      }, 4000);
      // Aktywny Strażnik ~/Pobrane i ~/Pulpit (inotify + FTS5) — lekki start po 4,5 s.
      setTimeout(() => {
        try { getDownloadsGuardian().start(); } catch { /* ignore */ }
      }, 4500);
      // Autonomiczna kolejka JARVIS Forge 24/7 (0,00 PLN) — cichy start lokalnego demona :3220 po 6 s.
      setTimeout(() => {
        try { void localForge().ensure("http://127.0.0.1:3220").catch(() => {}); } catch { /* ignore */ }
      }, 6000);
    } catch {
      /* skrót zajęty przez inny program — trudno */
    }
    ipcMain.handle("jarvis:downloads-guardian-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getDownloadsGuardian().status();
    });
    ipcMain.handle("jarvis:downloads-guardian-toggle", (event, enabled) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      const dg = getDownloadsGuardian();
      return enabled ? dg.start() : dg.stop();
    });
    rollbackStagingInstance = createRollbackStaging();
    ipcMain.handle("jarvis:rollback-stage", (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return rollbackStagingInstance.stageFileSnapshot(payload && payload.targetPath, payload && payload.meta);
    });
    ipcMain.handle("jarvis:rollback-restore", (event, snapshotId) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return rollbackStagingInstance.restoreSnapshot(String(snapshotId || ""));
    });
    ipcMain.handle("jarvis:rollback-restore-latest", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return rollbackStagingInstance.restoreLatestSnapshot();
    });
    ipcMain.handle("jarvis:rollback-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return rollbackStagingInstance.getRollbackStatus();
    });
    nervousSystemInstance = createNervousSystem({
      localLive,
      localSiteOs,
      localOllama,
      getBrowserBridge,
      getMainWindow: () => mainWindow,
      ensureRamRuntimeDir,
    });
    ipcMain.handle("jarvis:nervous-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return nervousSystemInstance.getStatus();
    });
    ipcMain.handle("jarvis:nervous-heal", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return await nervousSystemInstance.healNow(payload || {});
    });
    ipcMain.handle("jarvis:whisper-hud-sync-grace", (event, payload) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      if (!whisperHudInstance || typeof whisperHudInstance.setGraceState !== "function") return { ok: false };
      return whisperHudInstance.setGraceState(Array.isArray(payload) ? payload : []);
    });
    cloudBackupInstance = createCloudBackupManager({
      repoRoot: app.isPackaged ? path.join(os.homedir(), "Jarvis-latest") : path.join(__dirname, ".."),
    });
    ipcMain.handle("jarvis:cloud-backup-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return cloudBackupInstance.getStatus();
    });
    ipcMain.handle("jarvis:cloud-backup-now", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return await cloudBackupInstance.runBackupNow(payload || {});
    });
    ipcMain.handle("jarvis:live-memory-sync", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        const st = await localLive().status();
        const tok = st && typeof st.token === "string" ? st.token : "";
        if (!st || !st.healthy || !tok) {
          return { ok: false, error: "live_offline" };
        }
        const action = String(payload && payload.action || "");
        const endpoint = action === "remember_forever"
          ? "http://127.0.0.1:3230/api/memory/remember-forever"
          : action === "forget"
            ? "http://127.0.0.1:3230/api/memory/forget"
            : "";
        if (!endpoint) return { ok: false, error: "invalid_action" };
        const bodyObj = action === "remember_forever"
          ? { text: String(payload && payload.text || "") }
          : { query: String(payload && payload.query || "") };
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", "x-jarvis-token": tok },
          body: JSON.stringify(bodyObj),
          signal: AbortSignal.timeout(2500),
        });
        const data = await res.json().catch(() => ({ ok: res.ok }));
        return data && typeof data === "object" ? data : { ok: res.ok };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });
    ipcMain.handle("jarvis:browser-ext-prepare-pair", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return await prepareAndPairBrowserBridge({ browserBridge: getBrowserBridge() });
    });
    ipcMain.handle("jarvis:browser-ext-open-folder", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      const pkg = installBrowserExtensionPackage();
      if (!pkg.ok) return pkg;
      try {
        shell.showItemInFolder(pkg.firefoxXpiPath);
      } catch {
        void shell.openPath(pkg.targetRoot);
      }
      return pkg;
    });
    ipcMain.handle("jarvis:tailscale-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return detectTailscaleStatus();
    });
    ipcMain.handle("jarvis:safe-storage-info", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      const sv = getSafeVault();
      return {
        ok: true,
        available: sv.isAvailable(),
        backend: sv.getBackendName(),
        fallbackActive: sv.isUsingFallback(),
      };
    });
    ipcMain.handle("jarvis:doc-brain-index", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getDocBrain().indexAll(payload || {});
    });
    ipcMain.handle("jarvis:doc-brain-search", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden", results: [] };
      const q = String((payload && payload.query) || "");
      const limit = Number(payload && payload.limit) || 8;
      return getDocBrain().search(q, { limit });
    });
    ipcMain.handle("jarvis:doc-brain-status", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getDocBrain().status();
    });
    ipcMain.handle("jarvis:whisper-hud-toggle", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      if (!whisperHudInstance) return { ok: false, error: "err:unavailable" };
      return whisperHudInstance.toggle();
    });
    ipcMain.handle("jarvis:whisper-hud-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, visible: false };
      return whisperHudInstance ? whisperHudInstance.status() : { ok: true, visible: false, created: false };
    });
    ipcMain.handle("jarvis:hardware-tier", (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return { ok: true, ...detectHardwareTier(Boolean(payload && payload.force)) };
    });
    ipcMain.handle("jarvis:prepare-migration-pack", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        const { pathToFileURL } = require("url");
        const scriptPath = path.join(__dirname, "..", "scripts", "migrate-to-new-pc.mjs");
        const mod = await import(pathToFileURL(scriptPath).href);
        return mod.buildMigrationPack({ outputDir: payload && payload.outputDir ? String(payload.outputDir) : undefined });
      } catch (e) {
        return { ok: false, error: redactCrashSecrets(e && e.message ? e.message : String(e)) };
      }
    });
    ipcMain.handle("jarvis:telegram-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().status();
    });
    ipcMain.handle("jarvis:telegram-configure", (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().configure(payload || {});
    });
    ipcMain.handle("jarvis:telegram-start", (event) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().start();
    });
    ipcMain.handle("jarvis:telegram-stop", (event) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().stop();
    });
    ipcMain.handle("jarvis:telegram-pair-code", (event) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().generatePairCode();
    });
    ipcMain.handle("jarvis:telegram-send", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().sendOwnerMessage(String((payload && payload.text) || ""));
    });
    ipcMain.handle("jarvis:telegram-reply", async (event, payload = {}) => {
      if (!isTrustedIpc(event)) return { ok: false };
      return getTelegramBridge().replyToChat(String((payload && payload.chatId) || ""), String((payload && payload.text) || ""));
    });
    ipcMain.handle("jarvis:clipwatch", (event, enabled) => {
      if (!isTrustedIpc(event)) return false;
      setClipWatch(!!enabled);
      return true;
    });
    ipcMain.handle("jarvis:consume-deep-link", (event) => {
      if (!isTrustedIpc(event)) return "";
      const out = pendingDeepLink || "";
      pendingDeepLink = "";
      return out;
    });
    ipcMain.handle("jarvis:browser-bridge", (event, payload) => {
      if (!isTrustedIpc(event)) {
        return { ok: false, error: "err:forbidden" };
      }
      return getBrowserBridge().command(payload || {});
    });
    ipcMain.handle("jarvis:browser-op", async (event, payload) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        return await require("./browser-operator.cjs").handleBrowserOpCommand(payload || {});
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    });
    ipcMain.handle("jarvis:monitor-command", async (event, payload) => {
      if (!isTrustedIpc(event)) {
        return { ok: false, error: "err:forbidden" };
      }
      try {
        const data = await getGoalService().command(payload || {}, {
          trustedUserAction: Boolean(payload && payload.trustedUserAction),
        });
        return { ok: true, data };
      } catch (e) {
        return {
          ok: false,
          code: (e && e.code) || "MONITOR_ERROR",
          error: e && e.message ? e.message : String(e),
        };
      }
    });
    ipcMain.handle("jarvis:monitor-connectors", async (event, payload) => {
      if (!isTrustedIpc(event)) {
        return { ok: false, error: "err:forbidden" };
      }
      try {
        const mc = getMonitorConnectors();
        const action = String((payload && payload.action) || "list");
        if (action === "list") return { ok: true, connectors: await mc.list() };
        if (action === "configure") {
          const item = await mc.configure(payload.input || {}, { trustedUserAction: true });
          return { ok: true, connector: item };
        }
        if (action === "remove") {
          const out = await mc.remove(String(payload.id || ""), { trustedUserAction: true });
          return { ok: true, ...out };
        }
        return { ok: false, error: `Nieobsługiwana akcja konektora: ${action}` };
      } catch (e) {
        return {
          ok: false,
          code: (e && e.code) || "CONNECTOR_ERROR",
          error: e && e.message ? e.message : String(e),
        };
      }
    });
    ipcMain.handle("jarvis:agy-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return getAgyK53Manager().getStatus(); } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
    });
    ipcMain.handle("jarvis:agy-setup", async (event, opts) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return await getAgyK53Manager().installOrRepair(opts || {}); } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
    });
    ipcMain.handle("jarvis:agy-mcp", (event, opts) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return getAgyK53Manager().configureLaptopMcp(opts || {}); } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
    });
    ipcMain.handle("jarvis:agy-run", async (event, opts) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return await getAgyK53Manager().runTask(opts || {}); } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
    });
    ipcMain.handle("jarvis:agy-stop", (event, taskId) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return getAgyK53Manager().stopTask(taskId); } catch (e) { return { ok: false, error: e && e.message ? e.message : String(e) }; }
    });
    ipcMain.handle("jarvis:context-snapshot", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try { return await getContextEngine().captureSnapshot(); } catch (e) { return { ok: false, error: e?.message || String(e) }; }
    });
    ipcMain.handle("jarvis:clipboard-read", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        if (process.platform !== "linux") {
          const raw = String(clipboard.readText() || "").slice(0, 8000);
          const { redactClipboardSecrets } = requireElectronModule("linux-system.cjs");
          const red = redactClipboardSecrets(raw);
          return { ok: true, status: "SUCCESS", channel: "desktop-local", backend: "electron-clipboard", text: red.text, length: raw.length, containsSecret: red.containsSecret, preview: red.text.slice(0, 160) };
        }
        return await linuxClipboardRead({ env: process.env, electronClipboard: clipboard });
      } catch (e) {
        return { ok: false, status: "FAILED", channel: "desktop-local", error: e?.message || String(e) };
      }
    });
    ipcMain.handle("jarvis:clipboard-write", async (event, text) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        if (process.platform !== "linux") {
          const val = String(text || "");
          clipboard.writeText(val);
          return { ok: true, status: "SUCCESS", channel: "desktop-local", backend: "electron-clipboard", length: val.length, verified: true };
        }
        return await linuxClipboardWrite(String(text || ""), { env: process.env, electronClipboard: clipboard });
      } catch (e) {
        return { ok: false, status: "FAILED", channel: "desktop-local", error: e?.message || String(e) };
      }
    });
    ipcMain.handle("jarvis:tmux-command", async (event, payload) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        const tm = getTmuxManager();
        const act = String(payload?.action || "list").toLowerCase();
        if (act === "available") return await tm.isAvailable();
        if (act === "list") return await tm.listSessions();
        if (act === "create") return await tm.createSession(payload || {});
        if (act === "send") return await tm.sendKeys(payload || {});
        if (act === "exec_verified") return await tm.runVerifiedCommand(payload || {});
        if (act === "interrupt") return await tm.interruptSession(payload || {});
        if (act === "capture") return await tm.capturePane(payload || {});
        if (act === "kill") return await tm.killSession(payload || {});
        return { ok: false, status: "FAILED", error: `Nieznana akcja tmux: ${act}` };
      } catch (e) {
        return { ok: false, status: "FAILED", error: e?.message || String(e) };
      }
    });
    ipcMain.handle("jarvis:event-engine-status", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getEventEngine().getStatus();
    });
    ipcMain.handle("jarvis:event-engine-scan", async (event) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return await getEventEngine().scanNow();
    });
    ipcMain.handle("jarvis:event-engine-toggle-rule", (event, payload) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getEventEngine().setRuleEnabled(payload?.ruleId, payload?.enabled);
    });
    ipcMain.handle("jarvis:event-engine-ack", (event, eventId) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getEventEngine().acknowledgeEvent(eventId);
    });
    ipcMain.handle("jarvis:event-engine-organize", (event, payload) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getEventEngine().organizeDownloadFile(payload || {});
    });
    ipcMain.handle("jarvis:event-engine-undo", (event, undoId) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      return getEventEngine().undoOrganize(undoId);
    });
    const missionsFile = path.join(app.getPath("userData"), "missions-v1.json");
    ipcMain.handle("jarvis:missions-load", (event) => {
      if (!isTrustedIpc(event)) return { ok: false, missions: [], error: "err:forbidden" };
      try {
        if (!fs.existsSync(missionsFile)) return { ok: true, missions: [] };
        const parsed = JSON.parse(fs.readFileSync(missionsFile, "utf8"));
        return { ok: true, missions: Array.isArray(parsed) ? parsed : [] };
      } catch (e) {
        return { ok: false, missions: [], error: e?.message || String(e) };
      }
    });
    ipcMain.handle("jarvis:missions-save", (event, missions) => {
      if (!isTrustedIpc(event)) return { ok: false, error: "err:forbidden" };
      try {
        const list = Array.isArray(missions) ? missions.slice(0, 40) : [];
        const tmp = `${missionsFile}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { encoding: "utf8", mode: 0o600 });
        fs.renameSync(tmp, missionsFile);
        return { ok: true, count: list.length };
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    });
    void getBrowserBridge().ensureStarted();
    getGoalService().start();
    getEventEngine().start();
    if (nervousSystemInstance) nervousSystemInstance.start();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (isQuittingForUpdate || !stdioMcp || closingStdioMcp) return;
    event.preventDefault();
    closingStdioMcp = true;
    void stdioMcp.closeAll().finally(() => app.quit());
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    if (ghostOverlayInstance) {
      ghostOverlayInstance.destroy();
      ghostOverlayInstance = null;
    }
    if (whisperHudInstance) {
      whisperHudInstance.destroy();
      whisperHudInstance = null;
    }
    if (telegramBridgeInstance) {
      telegramBridgeInstance.stop();
      telegramBridgeInstance = null;
    }
    if (browserBridgeInstance) {
      browserBridgeInstance.close();
      browserBridgeInstance = null;
    }
    if (goalServiceInstance) {
      void goalServiceInstance.stop();
      goalServiceInstance = null;
    }
    if (eventEngineInstance) {
      eventEngineInstance.stop();
      eventEngineInstance = null;
    }
    if (nervousSystemInstance) {
      nervousSystemInstance.stop();
      nervousSystemInstance = null;
    }
    if (agyK53Manager) {
      try { agyK53Manager.stopTask(); } catch { /* ignore */ }
      agyK53Manager = null;
    }
    localOllama.close();
    setClipWatch(false);
    if (siteOsManager) siteOsManager.close();
    if (forgeManager) forgeManager.close();
    if (liveManager) liveManager.close();
    try { void require("./browser-operator.cjs").getBrowserOperator().shutdown(); } catch { /* ignore */ }
    if (globalThis.__jarvisArtifactHandoffServer) {
      try { globalThis.__jarvisArtifactHandoffServer.close(); } catch { /* ignore */ }
      globalThis.__jarvisArtifactHandoffServer = null;
    }
    if (appTray) { try { appTray.destroy(); } catch { /* ignore */ } appTray = null; }
  });
}
