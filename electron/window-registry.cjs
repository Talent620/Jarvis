/**
 * JARVIS 7.0 — Centralny Rejestr Okien Electron (WindowRegistry)
 *
 * 100% samowystarczalny moduł pozostający w app.asar/electron/ (ZERO require do extraResources/laptop-bridge).
 * Zapewnia architekturę Multi-Window na jednym wspólnym procesie głównym Electron:
 * - single-instance per moduleId (ponowne otwarcie = aktywacja istniejącego okna);
 * - atomowy zapis geometrii, maksymalizacji, fullscreen i sesji otwartych modułów;
 * - ochrona przed odłączonym monitorem (clampWindowBounds);
 * - pełna izolacja bezpieczeństwa (contextIsolation: true, nodeIntegration: false, sandbox: true,
 *   twarda allowlista nawigacji do distDir i walidacja routingu modułów);
 * - synchronizacja stanu i listy otwartych okien między oknami bez duplikowania usług w tle.
 */
const fs = require("fs");
const path = require("path");
const { fileURLToPath } = require("url");

const MODULE_WINDOW_SPECS = Object.freeze({
  forge: {
    moduleId: "forge",
    hash: "forge",
    title: "JARVIS Forge · Sovereign Matrix Workbench",
    width: 1520,
    height: 940,
    minWidth: 1080,
    minHeight: 680,
    mode: "standalone",
    stateFile: "forge-window-state.json",
  },
  history: {
    moduleId: "history",
    hash: "module/history",
    title: "JARVIS · Historia rozmów",
    width: 1180,
    height: 820,
    minWidth: 780,
    minHeight: 540,
    mode: "module",
  },
  recall: {
    moduleId: "recall",
    hash: "module/recall",
    title: "JARVIS · Recall (Wyszukiwarka)",
    width: 1180,
    height: 800,
    minWidth: 780,
    minHeight: 540,
    mode: "module",
  },
  mind: {
    moduleId: "mind",
    hash: "module/mind",
    title: "JARVIS · Umysł JARVIS-a",
    width: 1320,
    height: 860,
    minWidth: 880,
    minHeight: 580,
    mode: "module",
  },
  worldBrain: {
    moduleId: "worldBrain",
    hash: "module/worldBrain",
    title: "JARVIS · World Brain",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
  memory: {
    moduleId: "memory",
    hash: "module/memory",
    title: "JARVIS · Pamięć i Fakty",
    width: 1220,
    height: 820,
    minWidth: 800,
    minHeight: 540,
    mode: "module",
  },
  goalStatus: {
    moduleId: "goalStatus",
    hash: "module/goalStatus",
    title: "JARVIS · Centrum Autonomii",
    width: 1320,
    height: 860,
    minWidth: 880,
    minHeight: 580,
    mode: "module",
  },
  agentWorkspace: {
    moduleId: "agentWorkspace",
    hash: "module/agentWorkspace",
    title: "JARVIS · Agenci DAG",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
  browserOperator: {
    moduleId: "browserOperator",
    hash: "module/browserOperator",
    title: "JARVIS · Browser Operator",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
  electronicLab: {
    moduleId: "electronicLab",
    hash: "module/electronicLab",
    title: "JARVIS · Electronic Lab",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
  iotHub: {
    moduleId: "iotHub",
    hash: "module/iotHub",
    title: "JARVIS · IoT & Druk 3D",
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 580,
    mode: "module",
  },
  tasks: {
    moduleId: "tasks",
    hash: "module/tasks",
    title: "JARVIS · Zadania",
    width: 1280,
    height: 840,
    minWidth: 840,
    minHeight: 560,
    mode: "module",
  },
  projects: {
    moduleId: "projects",
    hash: "module/projects",
    title: "JARVIS · Projekty",
    width: 1280,
    height: 840,
    minWidth: 840,
    minHeight: 560,
    mode: "module",
  },
  growthDay: {
    moduleId: "growthDay",
    hash: "module/growthDay",
    title: "JARVIS · Puls Dnia",
    width: 1280,
    height: 840,
    minWidth: 840,
    minHeight: 560,
    mode: "module",
  },
  flow: {
    moduleId: "flow",
    hash: "module/flow",
    title: "JARVIS · Tryb Flow",
    width: 1180,
    height: 800,
    minWidth: 780,
    minHeight: 540,
    mode: "module",
  },
  audit: {
    moduleId: "audit",
    hash: "module/audit",
    title: "JARVIS · Historia działań",
    width: 1240,
    height: 820,
    minWidth: 820,
    minHeight: 540,
    mode: "module",
  },
  sales: {
    moduleId: "sales",
    hash: "module/sales",
    title: "JARVIS · Klienci (CRM)",
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 580,
    mode: "module",
  },
  finance: {
    moduleId: "finance",
    hash: "module/finance",
    title: "JARVIS · Finanse",
    width: 1340,
    height: 860,
    minWidth: 900,
    minHeight: 580,
    mode: "module",
  },
  impuls: {
    moduleId: "impuls",
    hash: "module/impuls",
    title: "JARVIS · ImPULS CMS",
    width: 1420,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    mode: "module",
  },
  web: {
    moduleId: "web",
    hash: "module/web",
    title: "JARVIS · Kreator Stron WWW",
    width: 1420,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    mode: "module",
  },
  integrations: {
    moduleId: "integrations",
    hash: "module/integrations",
    title: "JARVIS · Integracje i Połączenia",
    width: 1340,
    height: 860,
    minWidth: 880,
    minHeight: 580,
    mode: "module",
  },
  skillsManager: {
    moduleId: "skillsManager",
    hash: "module/skillsManager",
    title: "JARVIS · Skille & MCP",
    width: 1320,
    height: 840,
    minWidth: 880,
    minHeight: 580,
    mode: "module",
  },
  portableProfile: {
    moduleId: "portableProfile",
    hash: "module/portableProfile",
    title: "JARVIS · Profil USB & Kopia",
    width: 1260,
    height: 820,
    minWidth: 820,
    minHeight: 560,
    mode: "module",
  },
  guardian: {
    moduleId: "guardian",
    hash: "module/guardian",
    title: "JARVIS · Diagnostyka i Strażnik",
    width: 1280,
    height: 840,
    minWidth: 840,
    minHeight: 560,
    mode: "module",
  },
  "command-center": {
    moduleId: "command-center",
    hash: "module/command-center",
    title: "JARVIS · Command Center 3.0",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
  "cloud-control": {
    moduleId: "cloud-control",
    hash: "module/cloud-control",
    title: "JARVIS · GPU Hub (Colab / Modal)",
    width: 1340,
    height: 860,
    minWidth: 880,
    minHeight: 580,
    mode: "module",
  },
  missionControl: {
    moduleId: "missionControl",
    hash: "module/missionControl",
    title: "JARVIS · Mission Control",
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 580,
    mode: "module",
  },
  costs: {
    moduleId: "costs",
    hash: "module/costs",
    title: "JARVIS · Koszty & Limity AI",
    width: 1220,
    height: 820,
    minWidth: 800,
    minHeight: 540,
    mode: "module",
  },
  settings: {
    moduleId: "settings",
    hash: "module/settings",
    title: "JARVIS · Ustawienia i Wygląd",
    width: 1260,
    height: 860,
    minWidth: 840,
    minHeight: 580,
    mode: "module",
  },
  aether: {
    moduleId: "aether",
    hash: "module/aether",
    title: "JARVIS · AETHER 3D Omniverse",
    width: 1420,
    height: 900,
    minWidth: 940,
    minHeight: 600,
    mode: "module",
  },
  showcase: {
    moduleId: "showcase",
    hash: "module/showcase",
    title: "JARVIS · Live Showcase",
    width: 1380,
    height: 880,
    minWidth: 920,
    minHeight: 600,
    mode: "module",
  },
});

const MODULE_WINDOW_ALIASES = Object.freeze({
  conversation: "history",
  pulse: "growthDay",
  "daily-pulse": "growthDay",
  gpu: "cloud-control",
  "gpu-hub": "cloud-control",
  crm: "sales",
  diagnostics: "guardian",
  "desktop-operator": "browserOperator",
  "world-brain": "worldBrain",
  "command-center": "command-center",
  "mission-control": "missionControl",
  "electronic-lab": "electronicLab",
  "iot-hub": "iotHub",
  "skills-manager": "skillsManager",
  "agent-workspace": "agentWorkspace",
  "goal-status": "goalStatus",
  "portable-profile": "portableProfile",
});

const SAFE_SECTION_RE = /^[a-z0-9_-]{1,40}$/i;
const ALLOWED_SYNC_TOPICS = new Set([
  "store:data",
  "store:settings",
  "workspace:state",
  "layout:config",
  "tasks:autonomous",
  "tools:status",
  "multiwindow:prefs",
]);

function resolveModuleWindowSpec(rawId) {
  const clean = String(rawId || "").trim();
  if (!clean) return null;
  if (Object.prototype.hasOwnProperty.call(MODULE_WINDOW_SPECS, clean)) {
    return MODULE_WINDOW_SPECS[clean];
  }
  const lower = clean.toLowerCase();
  const aliased = MODULE_WINDOW_ALIASES[lower];
  if (aliased && Object.prototype.hasOwnProperty.call(MODULE_WINDOW_SPECS, aliased)) {
    return MODULE_WINDOW_SPECS[aliased];
  }
  const keys = Object.keys(MODULE_WINDOW_SPECS);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) return MODULE_WINDOW_SPECS[keys[i]];
  }
  return null;
}

function sanitizeSection(raw) {
  const s = String(raw || "").trim();
  return SAFE_SECTION_RE.test(s) ? s : "";
}

function defaultClampBounds(bounds, displays) {
  const b = bounds && typeof bounds === "object" ? bounds : { width: 1280, height: 820 };
  const w = Math.max(640, Number(b.width) || 1280);
  const h = Math.max(480, Number(b.height) || 820);
  if (typeof b.x !== "number" || typeof b.y !== "number" || !Array.isArray(displays) || displays.length === 0) {
    return { width: w, height: h };
  }
  const fits = displays.some((d) => {
    const area = d && d.workArea ? d.workArea : d && d.bounds ? d.bounds : null;
    if (!area) return false;
    return b.x + 80 > area.x && b.x < area.x + area.width - 80 && b.y + 40 > area.y && b.y < area.y + area.height - 40;
  });
  if (!fits) {
    const primary = displays[0] && (displays[0].workArea || displays[0].bounds);
    return {
      width: Math.min(w, primary && primary.width ? primary.width : w),
      height: Math.min(h, primary && primary.height ? primary.height : h),
    };
  }
  return { width: w, height: h, x: Math.round(b.x), y: Math.round(b.y) };
}

function createWindowRegistry(deps) {
  const {
    app,
    BrowserWindow,
    screen,
    shell,
    clampWindowBounds = defaultClampBounds,
    resolveAppIcon = () => undefined,
    preloadPath,
    distDir,
    getMainWindow = () => null,
    summonMainWindow = () => {},
    logError = () => {},
  } = deps;

  const openWindows = new Map();
  const saveTimers = new Map();
  let lastSessionModules = [];

  function registryFilePath() {
    return path.join(app.getPath("userData"), "jarvis-window-registry.json");
  }

  function legacySpecStatePath(spec) {
    return spec && spec.stateFile ? path.join(app.getPath("userData"), spec.stateFile) : null;
  }

  function readJsonFileSafe(filePath) {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null;
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeJsonAtomic(filePath, data) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + "\n", "utf8");
      fs.renameSync(tmpPath, filePath);
      return true;
    } catch (err) {
      logError("window-registry:write", err);
      return false;
    }
  }

  function readRegistryData() {
    const parsed = readJsonFileSafe(registryFilePath());
    if (!parsed) return { version: 1, bounds: {}, sessionOpenModules: [] };
    return {
      version: 1,
      bounds: parsed.bounds && typeof parsed.bounds === "object" ? parsed.bounds : {},
      sessionOpenModules: Array.isArray(parsed.sessionOpenModules)
        ? parsed.sessionOpenModules.filter((id) => Boolean(resolveModuleWindowSpec(id)))
        : [],
    };
  }

  function loadModuleBounds(spec) {
    const fallback = { width: spec.width, height: spec.height, maximized: false, fullScreen: false };
    const reg = readRegistryData();
    const savedRaw = reg.bounds[spec.moduleId] || readJsonFileSafe(legacySpecStatePath(spec));
    if (!savedRaw || typeof savedRaw !== "object") return fallback;
    const displays = screen && typeof screen.getAllDisplays === "function" ? screen.getAllDisplays() : [];
    const clamped = clampWindowBounds(
      {
        width: Math.max(spec.minWidth, Number(savedRaw.width) || fallback.width),
        height: Math.max(spec.minHeight, Number(savedRaw.height) || fallback.height),
        x: typeof savedRaw.x === "number" ? savedRaw.x : undefined,
        y: typeof savedRaw.y === "number" ? savedRaw.y : undefined,
      },
      displays,
    );
    return {
      width: Math.max(spec.minWidth, Number(clamped.width) || fallback.width),
      height: Math.max(spec.minHeight, Number(clamped.height) || fallback.height),
      ...(typeof clamped.x === "number" && typeof clamped.y === "number" ? { x: clamped.x, y: clamped.y } : {}),
      maximized: Boolean(savedRaw.maximized),
      fullScreen: Boolean(savedRaw.fullScreen),
    };
  }

  function saveModuleBounds(spec, win) {
    if (!spec || !win || win.isDestroyed()) return;
    try {
      const maximized = Boolean(win.isMaximized && win.isMaximized());
      const fullScreen = Boolean(win.isFullScreen && win.isFullScreen());
      const rawBounds = (maximized || fullScreen) && win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
      const entry = {
        width: Math.max(spec.minWidth, Number(rawBounds.width) || spec.width),
        height: Math.max(spec.minHeight, Number(rawBounds.height) || spec.height),
        x: Math.round(Number(rawBounds.x) || 0),
        y: Math.round(Number(rawBounds.y) || 0),
        maximized,
        fullScreen,
        updatedAt: new Date().toISOString(),
      };
      const reg = readRegistryData();
      reg.bounds[spec.moduleId] = entry;
      reg.sessionOpenModules = Array.from(openWindows.keys());
      writeJsonAtomic(registryFilePath(), reg);
      const legacyPath = legacySpecStatePath(spec);
      if (legacyPath) {
        writeJsonAtomic(legacyPath, entry);
      }
    } catch (err) {
      logError(`window-registry:save:${spec.moduleId}`, err);
    }
  }

  function scheduleSaveBounds(spec, win) {
    const prev = saveTimers.get(spec.moduleId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      saveTimers.delete(spec.moduleId);
      saveModuleBounds(spec, win);
    }, 350);
    saveTimers.set(spec.moduleId, timer);
  }

  function listWindows() {
    const rows = [];
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      rows.push({
        moduleId: "main",
        title: "JARVIS · Okno główne",
        mode: "main",
        isFocused: Boolean(main.isFocused && main.isFocused()),
        isMinimized: Boolean(main.isMinimized && main.isMinimized()),
        isMaximized: Boolean(main.isMaximized && main.isMaximized()),
        isFullScreen: Boolean(main.isFullScreen && main.isFullScreen()),
      });
    }
    openWindows.forEach((win, moduleId) => {
      if (!win || win.isDestroyed()) return;
      const spec = resolveModuleWindowSpec(moduleId);
      rows.push({
        moduleId,
        title: spec ? spec.title : moduleId,
        mode: spec ? spec.mode : "module",
        isFocused: Boolean(win.isFocused && win.isFocused()),
        isMinimized: Boolean(win.isMinimized && win.isMinimized()),
        isMaximized: Boolean(win.isMaximized && win.isMaximized()),
        isFullScreen: Boolean(win.isFullScreen && win.isFullScreen()),
      });
    });
    return rows;
  }

  function getAllBrowserWindows() {
    const list = [];
    openWindows.forEach((win) => {
      if (win && !win.isDestroyed()) list.push(win);
    });
    return list;
  }

  function broadcastWindowsChanged() {
    const snapshot = listWindows();
    const targets = [];
    const main = getMainWindow();
    if (main && !main.isDestroyed()) targets.push(main);
    openWindows.forEach((win) => {
      if (win && !win.isDestroyed()) targets.push(win);
    });
    for (let i = 0; i < targets.length; i++) {
      try {
        targets[i].webContents.send("jarvis:windows-changed", snapshot);
      } catch {
        /* okno mogło zostać zamknięte w trakcie rozgłoszenia */
      }
    }
  }

  function broadcastSync(senderWebContents, msg) {
    if (!msg || typeof msg !== "object") return { ok: false, error: "invalid_payload" };
    const topic = String(msg.topic || "").trim();
    if (!ALLOWED_SYNC_TOPICS.has(topic)) return { ok: false, error: "disallowed_topic" };
    const envelope = {
      topic,
      payload: msg.payload === undefined ? null : msg.payload,
      sourceId: typeof msg.sourceId === "string" ? msg.sourceId.slice(0, 80) : "",
      ts: Number(msg.ts) || Date.now(),
    };
    let delivered = 0;
    const targets = [];
    const main = getMainWindow();
    if (main && !main.isDestroyed()) targets.push(main);
    openWindows.forEach((win) => {
      if (win && !win.isDestroyed()) targets.push(win);
    });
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

  function createAllowNavGuard() {
    const resolvedDist = path.resolve(distDir);
    return (e, rawUrl) => {
      try {
        if (typeof rawUrl !== "string" || !rawUrl.startsWith("file://")) {
          e.preventDefault();
          return;
        }
        const clean = rawUrl.split("#")[0].split("?")[0];
        const target = path.resolve(fileURLToPath(clean));
        const rel = path.relative(resolvedDist, target);
        if (rel !== "" && (rel.startsWith("..") || path.isAbsolute(rel))) {
          e.preventDefault();
        }
      } catch {
        e.preventDefault();
      }
    };
  }

  function sendNavigateEvent(spec, win, section) {
    if (!section || !win || win.isDestroyed()) return;
    try {
      if (spec.moduleId === "forge") {
        win.webContents.send("jarvis:forge-navigate", { section });
      }
      win.webContents.send("jarvis:module-navigate", { moduleId: spec.moduleId, section });
    } catch {
      /* ignore */
    }
  }

  function openWindow(rawId, opts = {}) {
    const spec = resolveModuleWindowSpec(rawId);
    if (!spec) {
      return { ok: false, error: `Nieznany moduł okna: ${String(rawId || "")}` };
    }
    const section = sanitizeSection(opts && opts.section);
    const existing = openWindows.get(spec.moduleId);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized && existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      sendNavigateEvent(spec, existing, section);
      broadcastWindowsChanged();
      return {
        ok: true,
        moduleId: spec.moduleId,
        reused: true,
        windowState: {
          maximized: Boolean(existing.isMaximized && existing.isMaximized()),
          fullScreen: Boolean(existing.isFullScreen && existing.isFullScreen()),
        },
      };
    }

    const saved = loadModuleBounds(spec);
    const icon = resolveAppIcon();
    const win = new BrowserWindow({
      width: saved.width,
      height: saved.height,
      ...(typeof saved.x === "number" ? { x: saved.x, y: saved.y } : {}),
      minWidth: spec.minWidth,
      minHeight: spec.minHeight,
      show: false,
      backgroundColor: "#050A09",
      autoHideMenuBar: true,
      ...(icon ? { icon } : {}),
      title: spec.title,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: preloadPath,
      },
    });
    openWindows.set(spec.moduleId, win);

    let revealed = false;
    let revealTimer = null;
    const reveal = () => {
      if (revealed || win.isDestroyed()) return;
      revealed = true;
      if (revealTimer) {
        clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (saved.maximized && win.maximize) win.maximize();
      if (saved.fullScreen && win.setFullScreen) win.setFullScreen(true);
      win.show();
      win.focus();
      sendNavigateEvent(spec, win, section);
      broadcastWindowsChanged();
    };
    win.once("ready-to-show", reveal);
    revealTimer = setTimeout(reveal, 1600);

    for (const ev of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
      win.on(ev, () => scheduleSaveBounds(spec, win));
    }
    win.on("focus", () => broadcastWindowsChanged());
    win.on("blur", () => broadcastWindowsChanged());
    win.on("close", () => {
      const pending = saveTimers.get(spec.moduleId);
      if (pending) {
        clearTimeout(pending);
        saveTimers.delete(spec.moduleId);
      }
      saveModuleBounds(spec, win);
    });

    const allowNav = createAllowNavGuard();
    win.webContents.on("will-navigate", allowNav);
    win.webContents.on("will-redirect", allowNav);
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });

    let retriedLoad = false;
    win.webContents.on("did-fail-load", (_e, errorCode, errorDesc, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || retriedLoad) return;
      retriedLoad = true;
      logError(`window-registry:load:${spec.moduleId}`, `code=${errorCode} desc=${errorDesc}`);
      setTimeout(() => {
        if (!win.isDestroyed()) {
          win.loadFile(path.join(distDir, "index.html"), { hash: spec.hash });
        }
      }, 350);
    });

    win.on("closed", () => {
      if (revealTimer) {
        clearTimeout(revealTimer);
        revealTimer = null;
      }
      const pending = saveTimers.get(spec.moduleId);
      if (pending) {
        clearTimeout(pending);
        saveTimers.delete(spec.moduleId);
      }
      openWindows.delete(spec.moduleId);
      broadcastWindowsChanged();
    });

    win.loadFile(path.join(distDir, "index.html"), { hash: spec.hash });
    broadcastWindowsChanged();
    return {
      ok: true,
      moduleId: spec.moduleId,
      reused: false,
      windowState: { maximized: saved.maximized, fullScreen: saved.fullScreen },
    };
  }

  function focusWindow(rawId) {
    const clean = String(rawId || "").trim().toLowerCase();
    if (clean === "main") {
      summonMainWindow();
      broadcastWindowsChanged();
      return { ok: true, moduleId: "main" };
    }
    const spec = resolveModuleWindowSpec(rawId);
    if (!spec) return { ok: false, error: "Nieznany moduł okna." };
    const win = openWindows.get(spec.moduleId);
    if (!win || win.isDestroyed()) return { ok: false, error: "Okno modułu nie jest otwarte." };
    if (win.isMinimized && win.isMinimized()) win.restore();
    win.show();
    win.focus();
    broadcastWindowsChanged();
    return { ok: true, moduleId: spec.moduleId };
  }

  function closeWindow(rawId) {
    const spec = resolveModuleWindowSpec(rawId);
    if (!spec) return { ok: false, error: "Nieznany moduł okna." };
    const win = openWindows.get(spec.moduleId);
    if (!win || win.isDestroyed()) return { ok: false, error: "Okno modułu nie jest otwarte." };
    win.close();
    return { ok: true, moduleId: spec.moduleId };
  }

  function controlWindow(rawId, action) {
    const act = String(action || "get_state");
    if (act === "focus_main") {
      summonMainWindow();
      broadcastWindowsChanged();
      return { ok: true, action: act };
    }
    const spec = resolveModuleWindowSpec(rawId);
    if (!spec) return { ok: false, error: "Nieznany moduł okna." };
    const win = openWindows.get(spec.moduleId);
    if (!win || win.isDestroyed()) return { ok: false, error: `Okno ${spec.moduleId} nie jest otwarte.` };
    if (act === "get_state") {
      return {
        ok: true,
        moduleId: spec.moduleId,
        maximized: Boolean(win.isMaximized && win.isMaximized()),
        fullScreen: Boolean(win.isFullScreen && win.isFullScreen()),
        bounds: win.getBounds ? win.getBounds() : undefined,
      };
    }
    if (act === "toggle_maximize") {
      if (win.isMaximized && win.isMaximized()) win.unmaximize();
      else if (win.maximize) win.maximize();
      broadcastWindowsChanged();
      return {
        ok: true,
        moduleId: spec.moduleId,
        maximized: Boolean(win.isMaximized && win.isMaximized()),
        fullScreen: Boolean(win.isFullScreen && win.isFullScreen()),
      };
    }
    if (act === "toggle_fullscreen") {
      const next = !(win.isFullScreen && win.isFullScreen());
      if (win.setFullScreen) win.setFullScreen(next);
      broadcastWindowsChanged();
      return {
        ok: true,
        moduleId: spec.moduleId,
        maximized: Boolean(win.isMaximized && win.isMaximized()),
        fullScreen: next,
      };
    }
    if (act === "minimize") {
      if (win.minimize) win.minimize();
      broadcastWindowsChanged();
      return { ok: true, moduleId: spec.moduleId };
    }
    if (act === "close") {
      win.close();
      return { ok: true, moduleId: spec.moduleId };
    }
    return { ok: false, error: "Nieznana akcja okna." };
  }

  function persistSessionBeforeQuit() {
    lastSessionModules = Array.from(openWindows.keys());
    const reg = readRegistryData();
    reg.sessionOpenModules = lastSessionModules;
    writeJsonAtomic(registryFilePath(), reg);
  }

  function restoreSessionWindows(enabled = true) {
    if (!enabled) return [];
    const reg = readRegistryData();
    const opened = [];
    for (let i = 0; i < reg.sessionOpenModules.length; i++) {
      const id = reg.sessionOpenModules[i];
      const res = openWindow(id);
      if (res && res.ok) opened.push(id);
    }
    return opened;
  }

  function closeAllModuleWindows() {
    const wins = getAllBrowserWindows();
    for (let i = 0; i < wins.length; i++) {
      try {
        if (!wins[i].isDestroyed()) wins[i].close();
      } catch {
        /* ignore */
      }
    }
  }

  return {
    openWindow,
    focusWindow,
    closeWindow,
    controlWindow,
    listWindows,
    getWindow: (id) => {
      const spec = resolveModuleWindowSpec(id);
      if (!spec) return null;
      const w = openWindows.get(spec.moduleId);
      return w && !w.isDestroyed() ? w : null;
    },
    getAllBrowserWindows,
    broadcastSync,
    broadcastWindowsChanged,
    persistSessionBeforeQuit,
    restoreSessionWindows,
    closeAllModuleWindows,
  };
}

module.exports = {
  MODULE_WINDOW_SPECS,
  MODULE_WINDOW_ALIASES,
  resolveModuleWindowSpec,
  createWindowRegistry,
};
