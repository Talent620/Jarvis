// Most między aplikacją webową a systemem (Windows/desktop). Wystawia bezpieczne,
// jawne metody sterowania komputerem — JARVIS może otwierać programy, pliki i
// wykonywać akcje systemowe. contextIsolation = true, więc to jedyny kanał.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jarvisDesktop", {
  platform: process.platform,
  linuxInstallKind:
    process.platform !== "linux"
      ? undefined
      : process.env.APPIMAGE && /\.AppImage$/i.test(String(process.env.APPIMAGE))
        ? "appimage"
        : /^\/(?:opt\/JARVIS|usr\/(?:lib|bin|local))/i.test(String(process.execPath || ""))
          ? "deb"
          : /node_modules[\\/]+electron/i.test(String(process.execPath || ""))
            ? "source"
            : "appimage",
  // Bezpieczna warstwa narzędzi systemowych (MCP-style): zawsze przez jeden kontrolowany IPC.
  agentTool: (tool, input = {}) => ipcRenderer.invoke("jarvis:agent-tool", { tool: String(tool || ""), input }),
  mcpStdioConnect: (config) => ipcRenderer.invoke("jarvis:mcp-stdio-connect", config),
  mcpStdioCall: (server, tool, input = {}) => ipcRenderer.invoke("jarvis:mcp-stdio-call", { server, tool, input }),
  mcpStdioDisconnect: (server) => ipcRenderer.invoke("jarvis:mcp-stdio-disconnect", { server }),
  hardwareInfo: () => ipcRenderer.invoke("jarvis:hardware-info"),
  hardwareHealth: () => ipcRenderer.invoke("jarvis:hardware-health"),
  audioDevices: () => ipcRenderer.invoke("jarvis:audio-devices"),
  audioSetDevice: (payload) => ipcRenderer.invoke("jarvis:audio-set-device", payload || {}),
  audioOptimizeHeadset: (payload) => ipcRenderer.invoke("jarvis:audio-optimize-headset", payload || {}),
  systemDiagnostics: () => ipcRenderer.invoke("jarvis:system-diagnostics"),
  secureStorageAvailable: () => ipcRenderer.invoke("jarvis:secure-available"),
  encryptSecret: (plaintext) => ipcRenderer.invoke("jarvis:secure-encrypt", String(plaintext || "")),
  decryptSecret: (b64) => ipcRenderer.invoke("jarvis:secure-decrypt", String(b64 || "")),
  ensureLocalOllama: (url) => ipcRenderer.invoke("jarvis:ollama-ensure-local", String(url || "")),
  stopLocalOllama: () => ipcRenderer.invoke("jarvis:ollama-stop-local"),
  // Otwórz URL, plik lub folder w domyślnej aplikacji systemu.
  open: (target) => ipcRenderer.invoke("jarvis:open", String(target || "")),
  ensureLocalSiteOs: (url) => ipcRenderer.invoke("jarvis:site-os-ensure-local", String(url || "")),
  // Uruchom dołączony kreator stron i otwórz go w domyślnej przeglądarce.
  siteOsStart: (tunnel = false) => ipcRenderer.invoke("jarvis:site-os-start", { tunnel: Boolean(tunnel) }),
  ensureLocalForge: (url) => ipcRenderer.invoke("jarvis:forge-ensure-local", String(url || "http://127.0.0.1:3220")),
  stopLocalForge: () => ipcRenderer.invoke("jarvis:forge-stop-local"),
  openForgeWindow: (opts) => ipcRenderer.invoke("jarvis:forge-open-window", opts && typeof opts === "object" ? { section: String(opts.section || "") } : {}),
  forgeWindowControl: (action) => ipcRenderer.invoke("jarvis:forge-window-control", String(action || "get_state")),
  onForgeNavigate: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, payload) => {
      try {
        if (payload && typeof payload.section === "string") cb({ section: payload.section });
      } catch {
        /* izolacja */
      }
    };
    ipcRenderer.on("jarvis:forge-navigate", handler);
    return () => ipcRenderer.removeListener("jarvis:forge-navigate", handler);
  },
  // === JARVIS 7.0 Multi-Window Registry & Cross-Window Sync ===
  openModuleWindow: (moduleId, opts) =>
    ipcRenderer.invoke("jarvis:window-open", {
      moduleId: String(moduleId || ""),
      section: opts && typeof opts === "object" && opts.section ? String(opts.section) : "",
    }),
  listModuleWindows: () => ipcRenderer.invoke("jarvis:window-list"),
  focusModuleWindow: (moduleId) => ipcRenderer.invoke("jarvis:window-focus", String(moduleId || "")),
  closeModuleWindow: (moduleId) => ipcRenderer.invoke("jarvis:window-close", String(moduleId || "")),
  controlModuleWindow: (moduleId, action) =>
    ipcRenderer.invoke("jarvis:window-control", {
      moduleId: String(moduleId || ""),
      action: String(action || "get_state"),
    }),
  onWindowsChanged: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, rows) => {
      try {
        if (Array.isArray(rows)) cb(rows);
      } catch {
        /* izolacja */
      }
    };
    ipcRenderer.on("jarvis:windows-changed", handler);
    return () => ipcRenderer.removeListener("jarvis:windows-changed", handler);
  },
  onModuleNavigate: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, payload) => {
      try {
        if (payload && typeof payload.moduleId === "string") {
          cb({ moduleId: payload.moduleId, section: typeof payload.section === "string" ? payload.section : "" });
        }
      } catch {
        /* izolacja */
      }
    };
    ipcRenderer.on("jarvis:module-navigate", handler);
    return () => ipcRenderer.removeListener("jarvis:module-navigate", handler);
  },
  emitWindowSync: (msg) => ipcRenderer.invoke("jarvis:window-sync-emit", msg && typeof msg === "object" ? msg : {}),
  onWindowSync: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_e, envelope) => {
      try {
        if (envelope && typeof envelope.topic === "string") cb(envelope);
      } catch {
        /* izolacja */
      }
    };
    ipcRenderer.on("jarvis:window-sync", handler);
    return () => ipcRenderer.removeListener("jarvis:window-sync", handler);
  },
  ensureLocalLive: (url) => ipcRenderer.invoke("jarvis:live-ensure-local", String(url || "http://127.0.0.1:3230")),
  stopLocalLive: () => ipcRenderer.invoke("jarvis:live-stop-local"),
  localEnginesStatus: () => ipcRenderer.invoke("jarvis:local-engines-status"),
  // Uruchom lokalny program (po nazwie znanej lub ścieżce/poleceniu).
  launch: (appName) => ipcRenderer.invoke("jarvis:launch", String(appName || "")),
  // Akcja zasilania: lock | sleep | restart | shutdown | logoff.
  power: (action) => ipcRenderer.invoke("jarvis:power", String(action || "")),
  // Sterowanie głośnością / wyciszeniem (Windows / Linux zweryfikowane): get | up | down | mute | unmute | set
  volume: (action) => ipcRenderer.invoke("jarvis:volume", String(action || "")),
  volumeControl: (payload) => ipcRenderer.invoke("jarvis:volume-control", payload || {}),
  // Bezpieczny odczyt i operacje lokalnych katalogów/plików w $HOME
  listLocalFiles: (payload) => ipcRenderer.invoke("jarvis:local-files-list", payload || {}),
  searchLocalFiles: (payload) => ipcRenderer.invoke("jarvis:local-files-search", payload || {}),
  listInstalledApps: (payload) => ipcRenderer.invoke("jarvis:apps-list", payload || {}),
  readLocalFile: (payload) => ipcRenderer.invoke("jarvis:local-files-read", payload || {}),
  writeLocalFile: (payload) => ipcRenderer.invoke("jarvis:local-files-write", payload || {}),
  manageLocalPath: (payload) => ipcRenderer.invoke("jarvis:local-files-manage", payload || {}),
  displayControl: (payload) => ipcRenderer.invoke("jarvis:display-control", payload || {}),
  manageProcesses: (payload) => ipcRenderer.invoke("jarvis:processes", payload || {}),
  networkStatus: () => ipcRenderer.invoke("jarvis:network-status"),
  screenOcr: (payload) => ipcRenderer.invoke("jarvis:screen-ocr", payload || {}),
  runSafeCommand: (payload) => ipcRenderer.invoke("jarvis:safe-command", payload || {}),
  // Lokalne dokumenty, media i profil stacji roboczej
  docRead: (payload) => ipcRenderer.invoke("jarvis:doc-read", payload || {}),
  docConvert: (payload) => ipcRenderer.invoke("jarvis:doc-convert", payload || {}),
  mediaConvert: (payload) => ipcRenderer.invoke("jarvis:media-convert", payload || {}),
  workstationProfile: () => ipcRenderer.invoke("jarvis:workstation-profile"),
  // JARVIS 7.0: rozmowa Live w tle i status bezpieczeństwa OS/Electron
  setLiveBackgroundActive: (active) => ipcRenderer.invoke("jarvis:live-background", Boolean(active)),
  securityStatus: () => ipcRenderer.invoke("jarvis:security-status"),
  // Mostek ImPULS Finanse | Akademia
  impulsAudit: (payload) => ipcRenderer.invoke("jarvis:impuls-audit", payload || {}),
  impulsSaveCreds: (payload) => ipcRenderer.invoke("jarvis:impuls-save-creds", payload || {}),
  impulsCredsStatus: () => ipcRenderer.invoke("jarvis:impuls-creds-status"),
  impulsAdminRequest: (payload) => ipcRenderer.invoke("jarvis:impuls-admin-request", payload || {}),
  impulsOpsStatus: () => ipcRenderer.invoke("jarvis:impuls-ops-status"),
  impulsOpsRun: (payload) => ipcRenderer.invoke("jarvis:impuls-ops-run", payload || {}),
  // Multimedia (Windows): playpause | next | prev | stop.
  media: (action) => ipcRenderer.invoke("jarvis:media", String(action || "")),
  // Zrzut ekranu → base64 PNG (analiza wizyjna).
  screenshot: () => ipcRenderer.invoke("jarvis:screenshot"),
  // Natywne powiadomienie systemowe Windows.
  notify: (title, body) => ipcRenderer.invoke("jarvis:notify", { title: String(title || ""), body: String(body || "") }),
  // Prawdziwa wysyłka e-maila przez SMTP (dane z ustawień aplikacji).
  sendMail: (msg) => ipcRenderer.invoke("jarvis:sendmail", msg),
  // Sprawdzenie połączenia z pocztą (logowanie SMTP bez wysyłki testowej).
  verifyMail: (msg) => ipcRenderer.invoke("jarvis:verifymail", msg),
  // Kalendarz Google i Google Colab API natywnie (OAuth loopback + Colab MCP/CLI, bez CORS).
  googleConnect: (clientId, clientSecret) => ipcRenderer.invoke("jarvis:google-connect", { clientId, clientSecret }),
  googleStatus: () => ipcRenderer.invoke("jarvis:google-status"),
  googleDisconnect: () => ipcRenderer.invoke("jarvis:google-disconnect"),
  colabOAuthConnect: (clientId, clientSecret) => ipcRenderer.invoke("jarvis:colab-oauth-connect", { clientId, clientSecret }),
  colabReadLocalToken: () => ipcRenderer.invoke("jarvis:colab-read-local-token"),
  colabWriteLocalToken: (tokenData) => ipcRenderer.invoke("jarvis:colab-write-local-token", tokenData || {}),
  colabHeadlessAuthStart: (opts) => ipcRenderer.invoke("jarvis:colab-headless-auth-start", opts || {}),
  colabHeadlessAuthSubmitCode: (code) => ipcRenderer.invoke("jarvis:colab-headless-auth-submit", String(code || "")),
  colabMcpCall: (payload) => ipcRenderer.invoke("jarvis:colab-mcp-call", payload),
  colabOAuthTokenExchange: (payload) => ipcRenderer.invoke("jarvis:colab-oauth-token-exchange", payload),
  colabCliStatus: () => ipcRenderer.invoke("jarvis:colab-cli-status"),
  colabCliUsage: () => ipcRenderer.invoke("jarvis:colab-cli-usage"),
  colabCliListSessions: () => ipcRenderer.invoke("jarvis:colab-cli-sessions"),
  colabCliInstall: () => ipcRenderer.invoke("jarvis:colab-cli-install"),
  colabCliLogin: (opts) => ipcRenderer.invoke("jarvis:colab-cli-login", opts),
  colabCliStart: (opts) => ipcRenderer.invoke("jarvis:colab-cli-start", opts),
  colabCliStop: (sessionName) => ipcRenderer.invoke("jarvis:colab-cli-stop", String(sessionName || "jarvis")),
  kaggleStatus: () => ipcRenderer.invoke("jarvis:kaggle-status"),
  kagglePushJob: (jobSpec) => ipcRenderer.invoke("jarvis:kaggle-push-job", jobSpec),
  kaggleJobStatus: (kernelSlug) => ipcRenderer.invoke("jarvis:kaggle-job-status", String(kernelSlug || "")),
  kaggleDownloadOutput: (payload) => ipcRenderer.invoke("jarvis:kaggle-download-output", payload),
  kaggleSaveCredentials: (payload) => ipcRenderer.invoke("jarvis:kaggle-save-credentials", payload),
  kaggleClearCredentials: () => ipcRenderer.invoke("jarvis:kaggle-clear-credentials"),
  gcalAdd: (ev) => ipcRenderer.invoke("jarvis:gcal-add", ev),
  gcalList: (opts) => ipcRenderer.invoke("jarvis:gcal-list", opts),
  gmailSend: (msg) => ipcRenderer.invoke("jarvis:gmail-send", msg),
  gmailList: (opts) => ipcRenderer.invoke("jarvis:gmail-list", opts),
  gmailGet: (opts) => ipcRenderer.invoke("jarvis:gmail-get", opts),
  activeWindow: () => ipcRenderer.invoke("jarvis:active-window"),
  // Klik X11: renderer przesyła współrzędne i wymagany tytuł aktywnego okna.
  click: (x, y, window) => ipcRenderer.invoke("jarvis:click", { x, y, window }),
  // Pisanie tekstu / skróty (Windows), opcjonalnie do okna o tytule.
  type: (text, window) => ipcRenderer.invoke("jarvis:type", { text: String(text || ""), window: window || "" }),
  hotkey: (combo, window) => ipcRenderer.invoke("jarvis:hotkey", { combo: String(combo || ""), window: window || "" }),
  // Obserwator schowka (opt-in): włącz/wyłącz + subskrypcja nowych tekstów.
  clipWatch: (enabled) => ipcRenderer.invoke("jarvis:clipwatch", !!enabled),
  onClipboard: (cb) => {
    const listener = (_e, text) => cb(String(text || ""));
    ipcRenderer.on("jarvis:clipboard", listener);
    return () => ipcRenderer.removeListener("jarvis:clipboard", listener);
  },
  // Globalny skrót Ctrl+Alt+V → przełącz tryb głosowy.
  onVoiceMode: (cb) => {
    const listener = () => cb();
    ipcRenderer.on("jarvis:voicemode", listener);
    return () => ipcRenderer.removeListener("jarvis:voicemode", listener);
  },
  // Deep-linki 1-klik na Ubuntu/Windows (jarvis-colab://..., jarvis://...).
  consumeDeepLink: () => ipcRenderer.invoke("jarvis:consume-deep-link"),
  onDeepLink: (cb) => {
    const listener = (_e, url) => cb(String(url || ""));
    ipcRenderer.on("jarvis:deep-link", listener);
    return () => ipcRenderer.removeListener("jarvis:deep-link", listener);
  },
  // === OMNI-PILOT (płynny kursor, mysz, przewijanie, drag, okna, UTF-8, zrzut ze skalą, Ctrl+Alt+X) ===
  pilotCursorPos: () => ipcRenderer.invoke("jarvis:pilot-cursor-pos"),
  pilotMove: (payload) => ipcRenderer.invoke("jarvis:pilot-move", payload),
  pilotMouse: (payload) => ipcRenderer.invoke("jarvis:pilot-mouse", payload),
  pilotScroll: (payload) => ipcRenderer.invoke("jarvis:pilot-scroll", payload),
  pilotDrag: (payload) => ipcRenderer.invoke("jarvis:pilot-drag", payload),
  pilotWindows: () => ipcRenderer.invoke("jarvis:pilot-windows"),
  pilotFocus: (query) => ipcRenderer.invoke("jarvis:pilot-focus", String(query || "")),
  pilotMonitors: () => ipcRenderer.invoke("jarvis:pilot-monitors"),
  pilotManageWindow: (payload) => ipcRenderer.invoke("jarvis:pilot-manage-window", payload || {}),
  pilotSwitchWorkspace: (payload) => ipcRenderer.invoke("jarvis:pilot-switch-workspace", payload || {}),
  pilotArrangeWindows: (payload) => ipcRenderer.invoke("jarvis:pilot-arrange-windows", payload || {}),
  pilotTypeUnicode: (text) => ipcRenderer.invoke("jarvis:pilot-type-unicode", String(text || "")),
  pilotHotkey: (combo) => ipcRenderer.invoke("jarvis:pilot-hotkey", String(combo || "")),
  pilotAbort: () => ipcRenderer.invoke("jarvis:pilot-abort"),
  screenshotDetailed: () => ipcRenderer.invoke("jarvis:screenshot-detailed"),
  pilotUiTree: (maxNodes) => ipcRenderer.invoke("jarvis:pilot-ui-tree", maxNodes),
  pilotUiFind: (query) => ipcRenderer.invoke("jarvis:pilot-ui-find", String(query || "")),
  pilotUiNodeAt: (x, y) => ipcRenderer.invoke("jarvis:pilot-ui-node-at", { x: Number(x), y: Number(y) }),
  pilotFoveatedCrop: (opts = {}) => ipcRenderer.invoke("jarvis:pilot-foveated-crop", opts),
  ghostShow: (payload = {}) => ipcRenderer.invoke("jarvis:ghost-show", payload),
  ghostHide: (reason = "manual") => ipcRenderer.invoke("jarvis:ghost-hide", String(reason || "manual")),
  ghostSetEnabled: (enabled) => ipcRenderer.invoke("jarvis:ghost-enable", Boolean(enabled)),
  ghostStatus: () => ipcRenderer.invoke("jarvis:ghost-status"),
  desktopDiagnose: () => ipcRenderer.invoke("jarvis:desktop-diagnose"),
  readEnvConfig: () => ipcRenderer.invoke("jarvis:read-env-config"),
  scrubLeakedKeys: (keys) => ipcRenderer.invoke("jarvis:scrub-leaked-keys", { keys: keys || {} }),
  cloudLlmRequest: (payload) => ipcRenderer.invoke("jarvis:cloud-llm-request", payload || {}),
  cloudLlmStreamStart: (payload) => ipcRenderer.invoke("jarvis:cloud-llm-stream-start", payload || {}),
  cloudLlmStreamAbort: (streamId) => ipcRenderer.invoke("jarvis:cloud-llm-stream-abort", String(streamId || "")),
  onCloudLlmStreamEvent: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on("jarvis:cloud-llm-stream-event", h);
    return () => ipcRenderer.removeListener("jarvis:cloud-llm-stream-event", h);
  },
  ramRuntimeInfo: () => ipcRenderer.invoke("jarvis:ram-runtime-info"),
  neuralTtsSynth: (payload) => ipcRenderer.invoke("jarvis:neural-tts-synth", payload || {}),
  gdriveMemorySync: (payload) => ipcRenderer.invoke("jarvis:gdrive-memory-sync", payload || {}),
  pcRadarScan: (payload) => ipcRenderer.invoke("jarvis:pc-radar-scan", payload || {}),
  pcLaunchSmart: (app) => ipcRenderer.invoke("jarvis:pc-launch-smart", { app: String(app || "") }),
  onNewAppsDetected: (cb) => {
    const h = (_e, apps) => cb(Array.isArray(apps) ? apps : []);
    ipcRenderer.on("jarvis:new-apps-detected", h);
    return () => ipcRenderer.removeListener("jarvis:new-apps-detected", h);
  },
  onOpenLiveAutonomous: (cb) => {
    const h = (_e, payload) => cb(payload || {});
    ipcRenderer.on("jarvis:open-live-autonomous", h);
    return () => ipcRenderer.removeListener("jarvis:open-live-autonomous", h);
  },
  artifactHandoffPublish: (payload) => ipcRenderer.invoke("jarvis:artifact-handoff-publish", payload || {}),
  remoteWandStart: (payload) => ipcRenderer.invoke("jarvis:remote-wand-start", payload || {}),
  remoteWandStop: () => ipcRenderer.invoke("jarvis:remote-wand-stop"),
  remoteWandStatus: () => ipcRenderer.invoke("jarvis:remote-wand-status"),
  onRemoteWandEvent: (cb) => {
    const h = (_e, payload) => cb(payload || {});
    ipcRenderer.on("jarvis:remote-wand-event", h);
    return () => ipcRenderer.removeListener("jarvis:remote-wand-event", h);
  },
  docBrainIndex: (payload) => ipcRenderer.invoke("jarvis:doc-brain-index", payload || {}),
  docBrainSearch: (payload) => ipcRenderer.invoke("jarvis:doc-brain-search", payload || {}),
  docBrainStatus: () => ipcRenderer.invoke("jarvis:doc-brain-status"),
  downloadsGuardianStatus: () => ipcRenderer.invoke("jarvis:downloads-guardian-status"),
  downloadsGuardianToggle: (enabled) => ipcRenderer.invoke("jarvis:downloads-guardian-toggle", Boolean(enabled)),
  rollbackStage: (payload) => ipcRenderer.invoke("jarvis:rollback-stage", payload || {}),
  rollbackRestore: (snapshotId) => ipcRenderer.invoke("jarvis:rollback-restore", String(snapshotId || "")),
  rollbackRestoreLatest: () => ipcRenderer.invoke("jarvis:rollback-restore-latest"),
  rollbackStatus: () => ipcRenderer.invoke("jarvis:rollback-status"),
  nervousStatus: () => ipcRenderer.invoke("jarvis:nervous-status"),
  nervousHeal: (payload) => ipcRenderer.invoke("jarvis:nervous-heal", payload || {}),
  onNervousStatus: (cb) => {
    const h = (_e, status) => cb(status || {});
    ipcRenderer.on("jarvis:nervous-status", h);
    return () => ipcRenderer.removeListener("jarvis:nervous-status", h);
  },
  whisperHudSyncGrace: (payload) => ipcRenderer.invoke("jarvis:whisper-hud-sync-grace", payload || null),
  cloudBackupStatus: () => ipcRenderer.invoke("jarvis:cloud-backup-status"),
  cloudBackupNow: (payload) => ipcRenderer.invoke("jarvis:cloud-backup-now", payload || {}),
  liveMemorySync: (payload) => ipcRenderer.invoke("jarvis:live-memory-sync", payload || {}),
  onDownloadsGuardianEvent: (cb) => {
    const h = (_e, entry) => cb(entry || {});
    ipcRenderer.on("jarvis:downloads-guardian-event", h);
    return () => ipcRenderer.removeListener("jarvis:downloads-guardian-event", h);
  },
  browserExtPreparePair: () => ipcRenderer.invoke("jarvis:browser-ext-prepare-pair"),
  browserExtOpenFolder: () => ipcRenderer.invoke("jarvis:browser-ext-open-folder"),
  tailscaleStatus: () => ipcRenderer.invoke("jarvis:tailscale-status"),
  safeStorageInfo: () => ipcRenderer.invoke("jarvis:safe-storage-info"),
  whisperHudToggle: () => ipcRenderer.invoke("jarvis:whisper-hud-toggle"),
  whisperHudStatus: () => ipcRenderer.invoke("jarvis:whisper-hud-status"),
  onWhisperCommand: (cb) => {
    const h = (_e, payload) => cb(payload || {});
    ipcRenderer.on("jarvis:whisper-command", h);
    return () => ipcRenderer.removeListener("jarvis:whisper-command", h);
  },
  hardwareTier: (payload) => ipcRenderer.invoke("jarvis:hardware-tier", payload || {}),
  prepareMigrationPack: (payload) => ipcRenderer.invoke("jarvis:prepare-migration-pack", payload || {}),
  telegramStatus: () => ipcRenderer.invoke("jarvis:telegram-status"),
  telegramConfigure: (payload) => ipcRenderer.invoke("jarvis:telegram-configure", payload || {}),
  telegramStart: () => ipcRenderer.invoke("jarvis:telegram-start"),
  telegramStop: () => ipcRenderer.invoke("jarvis:telegram-stop"),
  telegramPairCode: () => ipcRenderer.invoke("jarvis:telegram-pair-code"),
  telegramSend: (payload) => ipcRenderer.invoke("jarvis:telegram-send", payload || {}),
  telegramReply: (payload) => ipcRenderer.invoke("jarvis:telegram-reply", payload || {}),
  onTelegramIncoming: (cb) => {
    const h = (_e, payload) => cb(payload || {});
    ipcRenderer.on("jarvis:telegram-incoming", h);
    return () => ipcRenderer.removeListener("jarvis:telegram-incoming", h);
  },
  readColabHeartbeat: () => ipcRenderer.invoke("jarvis:read-colab-heartbeat"),
  systemDoctorSweep: () => ipcRenderer.invoke("jarvis:system-doctor-sweep"),
  onOmniAbort: (cb) => {
    const listener = () => cb();
    ipcRenderer.on("jarvis:omni-abort", listener);
    return () => ipcRenderer.removeListener("jarvis:omni-abort", listener);
  },
  // === Natywny downloader aktualizacji (allowlista GitHub + SHA256 + auto chmod +x dla AppImage) ===
  downloadUpdate: (payload) => ipcRenderer.invoke("jarvis:update-download", payload),
  openDownloadedUpdate: (filePath) => ipcRenderer.invoke("jarvis:update-open-file", String(filePath || "")),
  revealDownloadedUpdate: (filePath) => ipcRenderer.invoke("jarvis:update-reveal-file", String(filePath || "")),
  applyDesktopUpdate: (payload) => ipcRenderer.invoke("jarvis:update-apply-desktop", payload || {}),
  getUpdateRollbackInfo: () => ipcRenderer.invoke("jarvis:update-rollback-info"),
  rollbackDesktopUpdate: (payload) => ipcRenderer.invoke("jarvis:update-rollback-desktop", payload || {}),
  installDebUpdate: (payload) => ipcRenderer.invoke("jarvis:update-install-deb", payload || {}),
  fetchReleaseJson: (url) => ipcRenderer.invoke("jarvis:update-fetch-json", String(url || "")),
  onUpdateProgress: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on("jarvis:update-progress", listener);
    return () => ipcRenderer.removeListener("jarvis:update-progress", listener);
  },
  // === BrowserBridge (127.0.0.1:47823 WebExtension parowanie Chrome / Firefox) ===
  browserBridge: (payload = {}) => ipcRenderer.invoke("jarvis:browser-bridge", payload),
  browserOp: (payload = {}) => ipcRenderer.invoke("jarvis:browser-op", payload || {}),
  // === Trwały harmonogram monitorów i konektorów (goal-service + monitor-connectors) ===
  monitorCommand: (payload = {}) => ipcRenderer.invoke("jarvis:monitor-command", payload),
  monitorConnectors: (payload = {}) => ipcRenderer.invoke("jarvis:monitor-connectors", payload),
  // === Antigravity K53 + Sterowanie Laptopem MCP ===
  agyStatus: () => ipcRenderer.invoke("jarvis:agy-status"),
  agySetup: (opts = {}) => ipcRenderer.invoke("jarvis:agy-setup", opts),
  agyConfigureMcp: (opts = {}) => ipcRenderer.invoke("jarvis:agy-mcp", opts),
  agyRun: (opts = {}) => ipcRenderer.invoke("jarvis:agy-run", opts),
  agyStop: (taskId) => ipcRenderer.invoke("jarvis:agy-stop", taskId),
  onAgyOutput: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on("jarvis:agy-output", h);
    return () => ipcRenderer.removeListener("jarvis:agy-output", h);
  },
  onAgyExit: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on("jarvis:agy-exit", h);
    return () => ipcRenderer.removeListener("jarvis:agy-exit", h);
  },
  // === JARVIS Operator Autonomy (Context Engine, Smart Clipboard, tmux, Event Engine, Missions) ===
  contextSnapshot: () => ipcRenderer.invoke("jarvis:context-snapshot"),
  clipboardRead: () => ipcRenderer.invoke("jarvis:clipboard-read"),
  clipboardWrite: (text) => ipcRenderer.invoke("jarvis:clipboard-write", String(text || "")),
  tmuxCommand: (payload = {}) => ipcRenderer.invoke("jarvis:tmux-command", payload || {}),
  eventEngineStatus: () => ipcRenderer.invoke("jarvis:event-engine-status"),
  eventEngineScan: () => ipcRenderer.invoke("jarvis:event-engine-scan"),
  eventEngineToggleRule: (ruleId, enabled) => ipcRenderer.invoke("jarvis:event-engine-toggle-rule", { ruleId, enabled: Boolean(enabled) }),
  eventEngineAck: (eventId) => ipcRenderer.invoke("jarvis:event-engine-ack", String(eventId || "")),
  eventEngineOrganize: (fileName, category) => ipcRenderer.invoke("jarvis:event-engine-organize", { fileName, category }),
  eventEngineUndo: (undoId) => ipcRenderer.invoke("jarvis:event-engine-undo", String(undoId || "")),
  onDesktopEvent: (cb) => {
    const h = (_e, evt) => cb(evt);
    ipcRenderer.on("jarvis:event-engine-event", h);
    return () => ipcRenderer.removeListener("jarvis:event-engine-event", h);
  },
  missionsLoad: () => ipcRenderer.invoke("jarvis:missions-load"),
  missionsSave: (missions) => ipcRenderer.invoke("jarvis:missions-save", missions),
  // === JARVIS Omni-Owner v3 (sejf, darmowe API, przenośny profil, serwis SQLite) — sekrety nigdy nie wracają tym kanałem ===
  omniStatus: () => ipcRenderer.invoke("omni:status"),
  omniCall: (method, params = {}, timeoutMs) => ipcRenderer.invoke("omni:call", { method: String(method || ""), params, timeoutMs }),
  omniVaultIngest: (opts = {}) => ipcRenderer.invoke("omni:vault-open-ingest", opts || {}),
  omniVaultLock: () => ipcRenderer.invoke("omni:vault-lock"),
  omniVaultSecrets: () => ipcRenderer.invoke("omni:vault-secrets"),
  omniVaultDeleteSecret: (name) => ipcRenderer.invoke("omni:vault-delete-secret", String(name || "")),
  omniPanicLock: () => ipcRenderer.invoke("omni:panic-lock"),
  omniBlindAuthOpen: (url) => ipcRenderer.invoke("omni:blind-auth-open", String(url || "")),
  omniIntegrations: () => ipcRenderer.invoke("omni:integrations"),
  omniIntegrationSet: (payload) => ipcRenderer.invoke("omni:integration-set", payload || {}),
  omniProviderTest: (provider) => ipcRenderer.invoke("omni:provider-test", String(provider || "")),
  omniProviderChat: (payload) => ipcRenderer.invoke("omni:provider-chat", payload || {}),
  onOmniPanic: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on("omni:panic-locked", h);
    return () => ipcRenderer.removeListener("omni:panic-locked", h);
  },
  // === JARVIS AETHER OMNIVERSE: Desktop Companion & Element Locator (ograniczone, typowane IPC) ===
  aetherCompanion: {
    status: () => ipcRenderer.invoke("aether:companion-status"),
    setMode: (mode, opts = {}) => ipcRenderer.invoke("aether:companion-set-mode", { mode: String(mode || "DOCKED"), ...(opts || {}) }),
    locateAndPoint: (query, opts = {}) => ipcRenderer.invoke("aether:companion-locate", { query: String(query || ""), ...(opts || {}) }),
    clearPointer: () => ipcRenderer.invoke("aether:companion-clear"),
    disableAll: () => ipcRenderer.invoke("aether:companion-disable"),
    enableAll: () => ipcRenderer.invoke("aether:companion-enable"),
  },
});
