// Most do sterowania komputerem (Windows/desktop) wystawiony przez Electron preload.
// Na Androidzie/web window.jarvisDesktop nie istnieje — funkcje zwracają komunikat.
import { formatDesktopOutcome } from "./desktopExecutionContract";

export interface SystemDiagnosticItem {
  id: string;
  label: string;
  status: "available" | "missing" | "disabled" | "error";
  detail: string;
  fixHint?: string;
}

export interface SystemDiagnosticsReport {
  ok: boolean;
  platform: string;
  distro?: string;
  sessionType?: string;
  gpu?: string;
  vramGb?: number;
  items: SystemDiagnosticItem[];
  error?: string;
}

export interface JarvisDesktop {
  platform: string;
  linuxInstallKind?: "appimage" | "deb" | "source";
  ensureLocalSiteOs?(url: string): Promise<{ ok: boolean; started?: boolean; skipped?: boolean; token?: string; error?: string }>;
  ensureLocalForge?(url?: string): Promise<{ ok: boolean; started?: boolean; skipped?: boolean; url?: string; token?: string; error?: string }>;
  stopLocalForge?(): Promise<{ ok: boolean; stopped?: boolean; externalProcess?: boolean; alreadyOff?: boolean; error?: string }>;
  openForgeWindow?(opts?: { section?: string }): Promise<{ ok: boolean; reused?: boolean; windowState?: { maximized?: boolean; fullScreen?: boolean }; error?: string }>;
  forgeWindowControl?(action: "get_state" | "toggle_fullscreen" | "toggle_maximize" | "focus_main"): Promise<{ ok: boolean; maximized?: boolean; fullScreen?: boolean; error?: string }>;
  onForgeNavigate?(cb: (payload: { section: string }) => void): () => void;
  openModuleWindow?(moduleId: string, opts?: { section?: string }): Promise<{ ok: boolean; moduleId?: string; reused?: boolean; windowState?: { maximized?: boolean; fullScreen?: boolean }; error?: string }>;
  listModuleWindows?(): Promise<DesktopWindowInfo[]>;
  focusModuleWindow?(moduleId: string): Promise<{ ok: boolean; moduleId?: string; error?: string }>;
  closeModuleWindow?(moduleId: string): Promise<{ ok: boolean; moduleId?: string; error?: string }>;
  controlModuleWindow?(moduleId: string, action: "get_state" | "toggle_fullscreen" | "toggle_maximize" | "minimize" | "close" | "focus_main"): Promise<{ ok: boolean; moduleId?: string; maximized?: boolean; fullScreen?: boolean; error?: string }>;
  onWindowsChanged?(cb: (rows: DesktopWindowInfo[]) => void): () => void;
  onModuleNavigate?(cb: (payload: { moduleId: string; section: string }) => void): () => void;
  emitWindowSync?(msg: { topic: string; payload?: unknown; sourceId?: string; ts?: number }): Promise<{ ok: boolean; delivered?: number; error?: string }>;
  onWindowSync?(cb: (envelope: { topic: string; payload: unknown; sourceId: string; ts: number }) => void): () => void;
  ensureLocalLive?(url?: string): Promise<{ ok: boolean; started?: boolean; skipped?: boolean; url?: string; token?: string; error?: string }>;
  stopLocalLive?(): Promise<{ ok: boolean; stopped?: boolean; externalProcess?: boolean; alreadyOff?: boolean; error?: string }>;
  ensureLocalOllama?(url: string): Promise<{ ok: boolean; started?: boolean; skipped?: boolean; error?: string }>;
  stopLocalOllama?(): Promise<{ ok: boolean; stopped?: boolean; externalProcess?: boolean; alreadyOff?: boolean; error?: string }>;
  localEnginesStatus?(): Promise<{
    ok: boolean;
    live?: { ok: boolean; port?: number; running?: boolean; healthy?: boolean; ownedByApp?: boolean; pid?: number | null; starting?: boolean; url?: string; token?: string };
    forge?: { ok: boolean; port?: number; running?: boolean; healthy?: boolean; ownedByApp?: boolean; pid?: number | null; starting?: boolean; url?: string; token?: string };
    ollama?: { ok: boolean; port?: number; running?: boolean; healthy?: boolean; ownedByApp?: boolean; pid?: number | null; starting?: boolean; url?: string };
  }>;
  agentTool?(tool: string, input?: Record<string, unknown>): Promise<{ ok: boolean; error?: string; [key: string]: unknown }>;
  mcpStdioConnect?(config: Record<string, unknown>): Promise<{ ok: boolean; error?: string; tools?: unknown[] }>;
  mcpStdioCall?(server: string, tool: string, input?: Record<string, unknown>): Promise<{ ok: boolean; error?: string; result?: unknown }>;
  mcpStdioDisconnect?(server: string): Promise<{ ok: boolean; error?: string }>;
  hardwareInfo?(): Promise<{ ok: boolean; platform?: string; distro?: string; sessionType?: string; cpu?: string; cores?: number; ramGb?: number; gpu?: string; vramGb?: number; error?: string }>;
  hardwareHealth?(): Promise<HardwareHealthReport>;
  audioDevices?(): Promise<AudioDevicesReport>;
  audioSetDevice?(payload: { kind: "sink" | "source" | "output" | "input"; target: string }): Promise<{
    ok: boolean;
    status?: string;
    kind?: string;
    verified?: boolean;
    selected?: { id: string; name: string };
    currentDefault?: string;
    detail?: string;
    error?: string;
  }>;
  audioOptimizeHeadset?(payload?: { target?: string }): Promise<{
    ok: boolean;
    status?: string;
    label?: string;
    verifiedSink?: boolean;
    verifiedSource?: boolean;
    micUnmuted?: boolean;
    boostedVolume?: boolean;
    selectedSink?: string;
    selectedSource?: string;
    detail?: string;
    error?: string;
  }>;
  systemDiagnostics?(): Promise<SystemDiagnosticsReport>;
  secureStorageAvailable?(): Promise<boolean>;
  encryptSecret?(plaintext: string): Promise<{ ok: boolean; data?: string; error?: string }>;
  decryptSecret?(b64: string): Promise<{ ok: boolean; text?: string; error?: string }>;
  open(target: string): Promise<string>;
  launch(appName: string): Promise<string>;
  power(action: string): Promise<string>;
  volume(action: string): Promise<string>;
  volumeControl?(payload: { action: string; value?: number }): Promise<{
    ok: boolean;
    status?: string;
    channel?: string;
    action?: string;
    backend?: string;
    percent?: number | null;
    muted?: boolean | null;
    verified?: boolean;
    detail?: string;
    error?: string;
  }>;
  listLocalFiles?(payload: { path?: string; onlyDirs?: boolean; pattern?: string; sortBy?: "name" | "mtime"; limit?: number }): Promise<{
    ok: boolean;
    status?: string;
    channel?: string;
    resolvedPath?: string;
    entries?: Array<{ name: string; type: "directory" | "file"; sizeBytes?: number; mtimeIso?: string }>;
    totalCount?: number;
    truncated?: boolean;
    error?: string;
  }>;
  searchLocalFiles?(payload: { path?: string; query: string; onlyDirs?: boolean; maxDepth?: number; limit?: number }): Promise<{
    ok: boolean;
    status?: string;
    channel?: string;
    rootPath?: string;
    query?: string;
    matches?: Array<{ name: string; relPath: string; fullPath: string; type: "directory" | "file" }>;
    scannedDirs?: number;
    truncated?: boolean;
    error?: string;
  }>;
  listInstalledApps?(payload?: { query?: string; limit?: number }): Promise<{
    ok: boolean;
    status?: string;
    totalCount?: number;
    truncated?: boolean;
    apps?: Array<{ id: string; name: string; genericName?: string; command: string; desktopFile: string }>;
    error?: string;
  }>;
  readLocalFile?(payload: { path: string; maxBytes?: number }): Promise<{
    ok: boolean;
    status?: string;
    path?: string;
    relPath?: string;
    size?: number;
    truncated?: boolean;
    content?: string;
    error?: string;
  }>;
  writeLocalFile?(payload: { path: string; content: string; mode?: "overwrite" | "append" | "create_only" }): Promise<{
    ok: boolean;
    status?: string;
    verified?: boolean;
    path?: string;
    relPath?: string;
    bytes?: number;
    detail?: string;
    error?: string;
  }>;
  manageLocalPath?(payload: { action: "mkdir" | "copy" | "move" | "rename" | "trash"; path?: string; source?: string; destination?: string }): Promise<{
    ok: boolean;
    status?: string;
    verified?: boolean;
    action?: string;
    detail?: string;
    error?: string;
  }>;
  displayControl?(payload: { action: "status" | "set_brightness" | "night_on" | "night_off" | "reset"; percent?: number; output?: string }): Promise<{
    ok: boolean;
    status?: string;
    verified?: boolean;
    output?: string;
    brightnessPercent?: number | null;
    gamma?: string | null;
    detail?: string;
    error?: string;
  }>;
  manageProcesses?(payload: { action: "list" | "kill"; query?: string; sortBy?: "cpu" | "mem"; limit?: number; pid?: number }): Promise<{
    ok: boolean;
    status?: string;
    processes?: Array<{ pid: number; cpuPercent: number; memPercent: number; comm: string; args: string }>;
    detail?: string;
    error?: string;
  }>;
  networkStatus?(): Promise<{
    ok: boolean;
    status?: string;
    online?: boolean;
    pingMs?: number | null;
    defaultRoute?: string;
    wifi?: { ssid: string; signalPercent: number | null; rate: string; security: string } | null;
    interfaces?: string[];
    detail?: string;
    error?: string;
  }>;
  screenOcr?(payload?: { lang?: string }): Promise<{
    ok: boolean;
    status?: string;
    lang?: string;
    chars?: number;
    truncated?: boolean;
    text?: string;
    error?: string;
  }>;
  runSafeCommand?(payload: { command: string; cwd?: string; timeoutMs?: number }): Promise<{
    ok: boolean;
    status?: string;
    cwd?: string;
    exitCode?: number;
    stdout?: string;
    stderr?: string;
    error?: string;
  }>;
  docRead?(payload: { path: string; maxChars?: number; sheet?: string; maxRows?: number }): Promise<{
    ok: boolean;
    status?: string;
    format?: string;
    path?: string;
    relPath?: string;
    sheets?: string[];
    activeSheet?: string;
    rowCount?: number;
    content?: string;
    detail?: string;
    error?: string;
  }>;
  docConvert?(payload: {
    inputPath?: string;
    inputPaths?: string[];
    outputFormat?: string;
    outputDir?: string;
    outputPath?: string;
    pdfQuality?: "screen" | "ebook" | "printer" | "prepress";
  }): Promise<{
    ok: boolean;
    status?: string;
    outputPath?: string;
    relPath?: string;
    bytes?: number;
    beforeBytes?: number;
    afterBytes?: number;
    detail?: string;
    error?: string;
  }>;
  mediaConvert?(payload: {
    inputPath: string;
    action?: "resize" | "compress" | "convert_image" | "extract_audio" | "trim" | "convert_media";
    outputPath?: string;
    width?: number;
    quality?: number;
    format?: string;
    startSec?: number;
    durationSec?: number;
  }): Promise<{
    ok: boolean;
    status?: string;
    outputPath?: string;
    relPath?: string;
    bytes?: number;
    detail?: string;
    error?: string;
  }>;
  workstationProfile?(): Promise<{
    ok: boolean;
    cpuModel?: string;
    cpuCores?: number;
    ramTotalGb?: number;
    ramFreeGb?: number;
    tools?: Record<string, boolean>;
    ollama?: { running: boolean; models: string[] };
    diskSummary?: string;
    recommendedOllamaModels?: Array<{ id: string; ramGb: number; role: string }>;
    error?: string;
  }>;
  setLiveBackgroundActive?(active: boolean): Promise<{ ok: boolean; backgroundThrottling?: boolean; error?: string }>;
  securityStatus?(): Promise<{
    ok: boolean;
    safeStorageAvailable?: boolean;
    safeStorageBackend?: string;
    mitigationsOff?: boolean;
    kernel?: string;
    error?: string;
  }>;
  impulsAudit?(payload?: { baseUrl?: string; checkAllProducts?: boolean }): Promise<any>;
  impulsSaveCreds?(payload: { baseUrl?: string; adminEmail?: string; adminPassword?: string; githubPat?: string; sshKeyPath?: string; localRepoPath?: string }): Promise<any>;
  impulsCredsStatus?(): Promise<any>;
  impulsAdminRequest?(payload: { baseUrl?: string; path: string; method?: string; body?: unknown; email?: string; password?: string; requireAuth?: boolean }): Promise<any>;
  impulsOpsStatus?(): Promise<any>;
  impulsOpsRun?(payload: { action: "status" | "git_pull_ai_studio" | "ssh_health" | "ssh_sqlite_wal_backup" }): Promise<any>;
  media(action: string): Promise<string>;
  screenshot(): Promise<string>;
  notify(title: string, body: string): Promise<string>;
  activeWindow?(): Promise<{ ok: boolean; title?: string; error?: string }>;
  rollbackStage?(payload: { targetPath: string; meta?: { actionId?: string } }): Promise<{ ok: boolean; snapshotId?: string; sizeBytes?: number; sha256?: string; totalBytes?: number; count?: number; error?: string }>;
  rollbackRestore?(snapshotId: string): Promise<{ ok: boolean; restoredPath?: string; sizeBytes?: number; sha256?: string; error?: string }>;
  rollbackRestoreLatest?(): Promise<{ ok: boolean; snapshotId?: string; restoredPath?: string; sizeBytes?: number; sha256?: string; restoredAt?: number; error?: string }>;
  rollbackStatus?(): Promise<{ ok: boolean; stagingDir?: string; maxBytes?: number; totalBytes?: number; count?: number; items?: Array<{ id: string; targetPath: string; sizeBytes: number; sha256: string; createdAt: number; actionId: string }>; error?: string }>;
  nervousStatus?(): Promise<{
    ok: boolean;
    running?: boolean;
    updatedAt?: number;
    lastReason?: string;
    liveStoppedByUser?: boolean;
    services?: {
      liveVoice?: { ok: boolean; running: boolean; healthy?: boolean; url?: string; error?: string; restartsInWindow?: number };
      ollama?: { ok: boolean; running: boolean; url?: string; modelCount?: number };
      siteOs?: { ok: boolean; running: boolean; url?: string };
      browserBridge?: { ok: boolean; running: boolean; connected?: boolean };
    };
    ram?: {
      totalMb: number;
      availableMb: number;
      freeMb: number;
      usedPct: number;
      level: "ok" | "tight" | "critical";
      source?: string;
      lastTrimAt?: number;
      lastTrimReason?: string | null;
      trimmedEntries?: number;
      clearedCache?: boolean;
    };
  }>;
  nervousHeal?(payload?: { reason?: string; trimRam?: boolean }): Promise<{
    ok: boolean;
    running?: boolean;
    services?: Record<string, unknown>;
    ram?: { totalMb: number; availableMb: number; usedPct: number; level: "ok" | "tight" | "critical" };
  }>;
  onNervousStatus?(cb: (status: {
    ok: boolean;
    running?: boolean;
    services?: {
      liveVoice?: { ok: boolean; running: boolean };
      ollama?: { ok: boolean; running: boolean; modelCount?: number };
      siteOs?: { ok: boolean; running: boolean };
      browserBridge?: { ok: boolean; running: boolean };
    };
    ram?: { totalMb: number; availableMb: number; usedPct: number; level: "ok" | "tight" | "critical" };
  }) => void): () => void;
  whisperHudSyncGrace?(payload: Array<{ id: string; tool: string; label: string; summary: string; remainingMs: number; totalMs: number }> | null): Promise<{ ok: boolean }>;
  cloudBackupStatus?(): Promise<{
    ok: boolean;
    hasBackup?: boolean;
    running?: boolean;
    updatedAt?: string;
    commit?: string;
    shortCommit?: string;
    branch?: string;
    bundleSha256?: string;
    bundleBytes?: number;
    memoryCount?: number;
    summary?: string;
    mirrors?: {
      githubPrivate?: { ok?: boolean; releaseUrl?: string | null; error?: string | null };
      googleDrive?: { ok?: boolean; needsAuth?: boolean; hint?: string | null; error?: string | null };
      pendrive?: { ok?: boolean; error?: string | null };
    };
  }>;
  cloudBackupNow?(payload?: { reason?: string; skipRelease?: boolean; includePublic?: boolean }): Promise<{
    ok: boolean;
    hasBackup?: boolean;
    shortCommit?: string;
    summary?: string;
    error?: string;
    mirrors?: {
      githubPrivate?: { ok?: boolean; releaseUrl?: string | null };
      googleDrive?: { ok?: boolean; needsAuth?: boolean; hint?: string | null };
      pendrive?: { ok?: boolean };
    };
  }>;
  liveMemorySync?(payload: { action: "remember_forever" | "forget"; text?: string; query?: string }): Promise<{ ok: boolean; error?: string; removed?: number }>;
  click?(x: number, y: number, window: string): Promise<string>;
  type(text: string, window?: string): Promise<string>;
  hotkey(combo: string, window?: string): Promise<string>;
  clipWatch(enabled: boolean): Promise<boolean>;
  onClipboard(cb: (text: string) => void): () => void;
  onVoiceMode(cb: () => void): () => void;
  consumeDeepLink?(): Promise<string>;
  onDeepLink?(cb: (url: string) => void): () => void;
  // Google Colab Native / CLI
  colabOAuthConnect?(clientId: string, clientSecret: string): Promise<{ ok: boolean; refresh_token?: string; access_token?: string; error?: string }>;
  colabReadLocalToken?(): Promise<{ ok: boolean; source?: string; clientId?: string; clientSecret?: string; refreshToken?: string; quotaProject?: string; error?: string }>;
  colabMcpCall?(payload: { url: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }): Promise<{ ok: boolean; status?: number; contentType?: string; text?: string; error?: string }>;
  colabOAuthTokenExchange?(payload: Record<string, string>): Promise<{ ok: boolean; status?: number; data?: Record<string, unknown>; error?: string }>;
  colabCliStatus?(): Promise<{ ok: boolean; installed?: boolean; signedIn?: boolean; command?: string; tokenDetected?: boolean; tokenPath?: string; usage?: string; error?: string }>;
  colabCliUsage?(): Promise<{
    ok: boolean;
    installed?: boolean;
    signedIn?: boolean;
    authExpired?: boolean;
    status?: "REAL" | "UNKNOWN";
    balanceCu?: number | null;
    burnRateCuPerHour?: number | null;
    activeAssignments?: number | null;
    syncedAt?: number;
    error?: string;
  }>;
  colabCliListSessions?(): Promise<{
    ok: boolean;
    installed?: boolean;
    authExpired?: boolean;
    sessions?: Array<{ id: string; gpu?: string; status?: string }>;
    error?: string;
  }>;
  colabCliInstall?(): Promise<{ ok: boolean; output?: string; error?: string }>;
  colabCliLogin?(opts?: Record<string, unknown>): Promise<{ ok: boolean; alreadySignedIn?: boolean; clientId?: string; clientSecret?: string; refreshToken?: string; quotaProject?: string; source?: string; error?: string }>;
  colabCliStart?(opts?: Record<string, unknown>): Promise<{ ok: boolean; url?: string; token?: string; pairingCode?: string; model?: string; gpu?: string; sessionName?: string; error?: string }>;
  colabCliStop?(sessionName?: string): Promise<{ ok: boolean; error?: string }>;
  // Kaggle T4x2 Free Compute (CLI lub Zero-CLI Node.js HTTPS)
  kaggleStatus?(): Promise<{
    ok: boolean;
    installed?: boolean;
    backend?: "cli" | "https_direct";
    authenticated?: boolean;
    authMethod?: "access_token" | "kaggle_json" | "env" | "none";
    username?: string;
    needsUsernameHint?: boolean;
    phoneVerificationRequired?: boolean;
    version?: string;
    tokenPath?: string;
    permissionWarning?: string;
    error?: string;
  }>;
  kagglePushJob?(jobSpec: {
    id: string;
    title?: string;
    code: string;
    enableGpu?: boolean;
    machineShape?: string;
    enableInternet?: boolean;
    datasetSources?: string[];
    kernelSources?: string[];
  }): Promise<{
    ok: boolean;
    backend?: "cli" | "https_direct";
    kernelSlug?: string;
    url?: string;
    phoneVerificationRequired?: boolean;
    rawOutput?: string;
    error?: string;
  }>;
  kaggleJobStatus?(kernelSlug: string): Promise<{
    ok: boolean;
    backend?: "cli" | "https_direct";
    kernelSlug?: string;
    status?: "queued" | "running" | "complete" | "error" | "cancelled" | "unknown";
    failureMessage?: string;
    phoneVerificationRequired?: boolean;
    rawOutput?: string;
    error?: string;
  }>;
  kaggleDownloadOutput?(payload: { slug: string; destDir?: string }): Promise<{
    ok: boolean;
    backend?: "cli" | "https_direct";
    kernelSlug?: string;
    destDir?: string;
    files?: string[];
    log?: string;
    checkpoint?: Record<string, unknown>;
    result?: Record<string, unknown>;
    error?: string;
  }>;
  kaggleSaveCredentials?(payload: {
    rawInput: string;
    username?: string;
    replaceLegacy?: boolean;
  }): Promise<{
    ok: boolean;
    installed?: boolean;
    backend?: "cli" | "https_direct";
    authenticated?: boolean;
    authMethod?: "access_token" | "kaggle_json" | "env" | "none";
    username?: string;
    needsUsernameHint?: boolean;
    phoneVerificationRequired?: boolean;
    tokenPath?: string;
    permissionWarning?: string;
    error?: string;
  }>;
  kaggleClearCredentials?(): Promise<{ ok: boolean; cleared?: boolean; error?: string }>;
  // Antigravity K53
  agyStatus?(): Promise<{ ok: boolean; available?: boolean; detail?: string; error?: string; [key: string]: unknown }>;
  agyRun?(opts?: Record<string, unknown>): Promise<{ ok: boolean; taskId?: string; error?: string }>;
  agyStop?(taskId?: string): Promise<{ ok: boolean; error?: string }>;
  // OMNI-PILOT
  pilotCursorPos?(): Promise<{ ok: boolean; x?: number; y?: number; estimated?: boolean; error?: string }>;
  pilotMove?(payload: { mode?: "relative" | "absolute" | "named"; dx?: number; dy?: number; x?: number; y?: number; preset?: string; smooth?: boolean }): Promise<{ ok: boolean; x?: number; y?: number; error?: string }>;
  pilotMouse?(payload: { action?: "click" | "left" | "double" | "right" | "middle"; x?: number; y?: number; smooth?: boolean }): Promise<{ ok: boolean; action?: string; error?: string }>;
  pilotScroll?(payload: { direction?: "up" | "down" | "left" | "right"; amount?: number }): Promise<{ ok: boolean; direction?: string; amount?: number; error?: string }>;
  pilotDrag?(payload: { x1: number; y1: number; x2: number; y2: number }): Promise<{ ok: boolean; error?: string }>;
  pilotWindows?(): Promise<{ ok: boolean; windows?: { id: string; title: string }[]; error?: string }>;
  pilotFocus?(query: string): Promise<{ ok: boolean; window?: { id: string; title: string }; error?: string }>;
  pilotMonitors?(): Promise<{ ok: boolean; status?: string; backend?: string; monitors?: Array<{ index: number; primary?: boolean; name: string; x: number; y: number; width: number; height: number }>; error?: string }>;
  pilotManageWindow?(payload: { action: string; query?: string; monitor?: string | number; workspace?: number; x?: number; y?: number; width?: number; height?: number }): Promise<{ ok: boolean; status?: string; action?: string; backend?: string; verified?: boolean; window?: { id: string | number; title: string }; rect?: { x: number; y: number; width: number; height: number }; minimized?: number; detail?: string; error?: string }>;
  pilotArrangeWindows?(payload: { layout: string; queries: string[]; monitor?: number }): Promise<{ ok: boolean; status?: string; layout?: string; arranged?: number; verified?: number; total?: number; results?: Array<{ query: string; ok: boolean; status?: string; verified?: boolean; backend?: string; error?: string; detail?: string }>; detail?: string; error?: string }>;
  pilotSwitchWorkspace?(payload: { target: number | "next" | "prev" }): Promise<{ ok: boolean; status?: string; backend?: string; workspace?: number; total?: number; verified?: boolean; detail?: string; error?: string }>;
  pilotTypeUnicode?(text: string): Promise<{ ok: boolean; chars?: number; error?: string }>;
  pilotHotkey?(combo: string): Promise<{ ok: boolean; combo?: string; error?: string }>;
  pilotAbort?(): Promise<{ ok: boolean; seq?: number }>;
  screenshotDetailed?(): Promise<{ ok: boolean; data?: string; mediaType?: string; width?: number; height?: number; screenWidth?: number; screenHeight?: number; cursorX?: number; cursorY?: number; error?: string }>;
  pilotUiTree?(maxNodes?: number): Promise<{ ok: boolean; backend?: string; windowTitle?: string; nodes?: UiTreeNode[]; error?: string }>;
  pilotUiFind?(query: string): Promise<{ ok: boolean; found?: boolean; backend?: string; windowTitle?: string; node?: UiTreeNode; score?: number; error?: string }>;
  pilotUiNodeAt?(x: number, y: number): Promise<{ ok: boolean; found?: boolean; backend?: string; windowTitle?: string; node?: UiTreeNode; error?: string }>;
  pilotFoveatedCrop?(opts?: { x?: number; y?: number; cropSize?: number; coordSpace?: "physical" | "dip" }): Promise<FoveatedCropResult>;
  ghostShow?(payload: GhostTargetPayload): Promise<GhostShowResult>;
  ghostHide?(reason?: string): Promise<{ ok: boolean; hidden?: boolean; reason?: string }>;
  ghostSetEnabled?(enabled: boolean): Promise<GhostOverlayStatus>;
  ghostStatus?(): Promise<GhostOverlayStatus>;
  desktopDiagnose?(): Promise<DesktopDoctorReport>;
  readEnvConfig?(): Promise<{
    ok: boolean;
    values?: Record<string, string>;
    vaultMeta?: Record<string, {
      provider: string;
      hasKey: boolean;
      poolSize: number;
      maskedHints: string[];
      keyHashesSha256?: string[];
      handles: string[];
      status: string;
    }>;
    oauthPresence?: { hasColabRefreshToken?: boolean; hasColabClientSecret?: boolean };
    filesLoaded?: string[];
    error?: string;
  }>;
  scrubLeakedKeys?(keys: Record<string, string>): Promise<{
    ok: boolean;
    scrubbedCount?: number;
    cleanedKeys?: Record<string, string>;
    cleanedFiles?: string[];
  }>;
  cloudLlmRequest?(payload: {
    url: string;
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string | Record<string, unknown>;
    vaultHandle?: string;
    timeoutMs?: number;
    multipartAudio?: {
      base64: string;
      filename?: string;
      mimeType?: string;
      fields?: Record<string, string>;
    };
  }): Promise<{ ok: boolean; status: number; headers?: Record<string, string>; bodyText?: string; error?: string }>;
  cloudLlmStreamStart?(payload: {
    streamId?: string;
    url: string;
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string | Record<string, unknown>;
    vaultHandle?: string;
    connectTimeoutMs?: number;
  }): Promise<{ ok: boolean; status: number; headers?: Record<string, string>; bodyText?: string; streamId?: string; nonStreamed?: boolean; error?: string }>;
  cloudLlmStreamAbort?(streamId: string): Promise<{ ok: boolean }>;
  onCloudLlmStreamEvent?(cb: (ev: { streamId: string; kind: "chunk" | "end" | "error"; text?: string; error?: string }) => void): () => void;
  ramRuntimeInfo?(): Promise<{ ok: boolean; dir?: string; inRam?: boolean; cpu?: { hasAvx2: boolean; hasAvx: boolean; hasSse42: boolean; hasFma: boolean; safeForAvx2Binaries: boolean; recommendation: string } }>;
  neuralTtsSynth?(payload: { text: string; voice?: string; ratePct?: number }): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; engine?: string; cached?: boolean; error?: string }>;
  gdriveMemorySync?(payload: { action: "status" | "push" | "pull"; snapshot?: Record<string, unknown> }): Promise<{
    ok: boolean;
    connected?: boolean;
    found?: boolean;
    folderName?: string;
    folderId?: string | null;
    fileId?: string | null;
    sqliteFileId?: string | null;
    sqliteSynced?: boolean;
    lastSyncedAt?: number | null;
    syncedAt?: number;
    remoteModifiedTime?: string | null;
    recordsCount?: number;
    bytes?: number;
    redactedChanged?: boolean;
    snapshot?: Record<string, unknown> | null;
    error?: string;
  }>;
  pcRadarScan?(payload?: { force?: boolean; emitEvents?: boolean }): Promise<import("./pcKnowledgeRadar").PcRadarScanResult>;
  pcLaunchSmart?(app: string): Promise<{ ok: boolean; pid?: number | null; message?: string; error?: string; app?: { name: string; exec: string } }>;
  onNewAppsDetected?(cb: (apps: import("./pcKnowledgeRadar").PcRadarApp[]) => void): () => void;
  onOpenLiveAutonomous?(cb: (payload: { model?: string; provider?: string }) => void): () => void;
  artifactHandoffPublish?(payload: { title?: string; html: string; ttlMs?: number }): Promise<{ ok: boolean; url?: string; token?: string; expiresAt?: number; error?: string }>;
  remoteWandStart?(payload?: { ttlMs?: number }): Promise<{ ok: boolean; url?: string; id?: string; expiresAt?: number; error?: string }>;
  remoteWandStop?(): Promise<{ ok: boolean }>;
  remoteWandStatus?(): Promise<{ ok: boolean; active: boolean; connected?: boolean; lastClientIp?: string; eventsCount?: number; expiresAt?: number }>;
  onRemoteWandEvent?(cb: (payload: { action: string; topic?: string; clientIp?: string; at?: number; eventsCount?: number }) => void): () => void;
  docBrainIndex?(payload?: { force?: boolean; roots?: string[] }): Promise<{ ok: boolean; totalIndexed?: number; newlyIndexed?: number; skippedUnchanged?: number; removed?: number; pdfsParsed?: number; durationMs?: number; dbPath?: string; error?: string }>;
  docBrainSearch?(payload: { query: string; limit?: number }): Promise<{ ok: boolean; query?: string; durationMs?: number; results: Array<{ path: string; title: string; ext: string; snippet: string; size: number; mtimeMs: number; score: number }>; error?: string }>;
  docBrainStatus?(): Promise<{ ok: boolean; dbPath?: string; totalDocs?: number; lastIndexedAt?: number; roots?: string[]; error?: string }>;
  whisperHudToggle?(): Promise<{ ok: boolean; visible?: boolean; error?: string }>;
  whisperHudStatus?(): Promise<{ ok: boolean; visible?: boolean; created?: boolean }>;
  onWhisperCommand?(cb: (payload: { action: string; prompt?: string; clipboardText?: string }) => void): () => void;
  hardwareTier?(payload?: { force?: boolean }): Promise<{ ok: boolean; tier?: string; label?: string; qualityTier?: string; ftsMaxFiles?: number; ftsMaxPdfs?: number; ttsCacheLimit?: number; ollamaRecommended?: boolean; recommendedLocalModel?: string | null; ramGb?: number; freeRamGb?: number; cores?: number; hasAvx2?: boolean; hasDedicatedGpu?: boolean; summary?: string }>;
  prepareMigrationPack?(payload?: { outputDir?: string }): Promise<{ ok: boolean; outputDir?: string; files?: string[]; error?: string }>;
  downloadsGuardianStatus?(): Promise<{
    ok: boolean;
    running?: boolean;
    watchedDirs?: string[];
    activeWatchers?: number;
    recent?: Array<{
      id: string;
      name: string;
      path: string;
      dir: string;
      size: number;
      category: string;
      label: string;
      quickPrompt: string;
      indexed: boolean;
      snippet?: string;
      detectedAt: number;
    }>;
  }>;
  downloadsGuardianToggle?(enabled: boolean): Promise<{ ok: boolean; running?: boolean; activeWatchers?: number }>;
  onDownloadsGuardianEvent?(cb: (entry: {
    id: string;
    name: string;
    path: string;
    category: string;
    label: string;
    quickPrompt: string;
    indexed: boolean;
    detectedAt: number;
  }) => void): () => void;
  browserExtPreparePair?(): Promise<{
    ok: boolean;
    targetRoot?: string;
    unpackedDir?: string;
    firefoxXpiPath?: string;
    xpiBytes?: number;
    filesCount?: number;
    detectedBrowsers?: Array<{ id: string; label: string; path: string; loadHint: string }>;
    wsUrl?: string;
    pairingCode?: string;
    expiresAt?: number;
    error?: string;
  }>;
  browserExtOpenFolder?(): Promise<{ ok: boolean; unpackedDir?: string; firefoxXpiPath?: string; error?: string }>;
  tailscaleStatus?(): Promise<{
    ok: boolean;
    installed?: boolean;
    running?: boolean;
    tailscaleIps?: string[];
    magicDns?: string;
    peerCount?: number;
    installHint?: string;
  }>;
  safeStorageInfo?(): Promise<{ ok: boolean; available?: boolean; backend?: string; fallbackActive?: boolean }>;
  telegramStatus?(): Promise<{ ok: boolean; configured?: boolean; enabled?: boolean; running?: boolean; pairedChatCount?: number; maskedBotHint?: string; activePairCode?: string | null; processedCount?: number; rejectedCount?: number; lastError?: string | null; uptimeSec?: number }>;
  telegramConfigure?(payload: { token?: string; ownerChatId?: string; enabled?: boolean; clearToken?: boolean; clearPaired?: boolean }): Promise<{ ok: boolean; configured?: boolean; enabled?: boolean; running?: boolean; pairedChatCount?: number; maskedBotHint?: string; lastError?: string | null }>;
  telegramStart?(): Promise<{ ok: boolean; running?: boolean; lastError?: string | null }>;
  telegramStop?(): Promise<{ ok: boolean; running?: boolean }>;
  telegramPairCode?(): Promise<{ ok: boolean; code?: string; expiresAt?: number }>;
  telegramSend?(payload: { text: string }): Promise<{ ok: boolean; delivered?: number; error?: string }>;
  telegramReply?(payload: { chatId: string; text: string }): Promise<{ ok: boolean }>;
  onTelegramIncoming?(cb: (payload: { type: "ask" | "boardroom"; chatId: string; text?: string; topic?: string }) => void): () => void;
  readColabHeartbeat?(): Promise<{ ok: boolean; payload?: Record<string, unknown> | null; source?: string; error?: string }>;
  systemDoctorSweep?(): Promise<{ ok: boolean; cleaned?: string[]; error?: string }>;
  onOmniAbort?(cb: () => void): () => void;
  downloadUpdate?(payload: { url: string; expectedSha256?: string }): Promise<{
    ok: boolean;
    filePath?: string;
    filename?: string;
    bytes?: number;
    sha256?: string;
    verifiedSha256?: boolean;
    executableSet?: boolean;
    canInPlaceAppImage?: boolean;
    linuxInstallKind?: string;
    error?: string;
  }>;
  openDownloadedUpdate?(filePath: string): Promise<{ ok: boolean; restarting?: boolean; requiresDebConfirm?: boolean; error?: string }>;
  revealDownloadedUpdate?(filePath: string): Promise<{ ok: boolean; error?: string }>;
  applyDesktopUpdate?(payload: { filePath: string; restartNow?: boolean; confirmedByUser?: boolean }): Promise<{
    ok: boolean;
    mode?: string;
    updatedPath?: string;
    backupPath?: string;
    restarting?: boolean;
    deferredInTerminal?: boolean;
    requiresDebConfirm?: boolean;
    error?: string;
  }>;
  getUpdateRollbackInfo?(): Promise<{
    available: boolean;
    targetPath?: string;
    backupPath?: string;
    backupBytes?: number;
    backupMtimeMs?: number;
    error?: string;
  }>;
  rollbackDesktopUpdate?(payload?: { restartNow?: boolean }): Promise<{
    ok: boolean;
    restoredPath?: string;
    backupPath?: string;
    restarting?: boolean;
    error?: string;
  }>;
  installDebUpdate?(payload: { filePath: string; confirmedByUser: boolean; restartNow?: boolean }): Promise<{
    ok: boolean;
    mode?: string;
    installedPath?: string;
    cancelledByUser?: boolean;
    deferredInTerminal?: boolean;
    restarting?: boolean;
    output?: string;
    error?: string;
  }>;
  fetchReleaseJson?(url: string): Promise<{ ok: boolean; status?: number; data?: unknown; error?: string }>;
  onUpdateProgress?(cb: (progress: { filename: string; receivedBytes: number; totalBytes: number; pct: number; speedBps: number }) => void): () => void;
  browserBridge?(payload?: { action?: string; url?: string }): Promise<{
    ok: boolean;
    listening?: boolean;
    port?: number;
    connected?: boolean;
    browser?: string | null;
    extensionId?: string | null;
    code?: string;
    pairCode?: string | null;
    pairExpiresAt?: number | null;
    currentTab?: { tabId: number; url: string; title: string; updatedAt: number } | null;
    extensionPath?: string;
    error?: string;
  }>;
  monitorCommand?(payload?: Record<string, unknown>): Promise<{
    ok: boolean;
    data?: {
      goals?: Array<{
        id: string;
        title: string;
        state: string;
        lastResult?: string;
        lastCheckAt?: number | null;
        nextCheckAt?: number | null;
      }>;
      events?: Array<{
        id: string;
        goalId: string;
        title: string;
        url: string;
        observedAt: number;
        state: string;
      }>;
      runtime?: { active?: boolean; host?: string };
    };
    code?: string;
    error?: string;
  }>;
  monitorConnectors?(payload?: Record<string, unknown>): Promise<{
    ok: boolean;
    connectors?: Array<{ id: string; kind: string; label: string; baseUrl: string }>;
    code?: string;
    error?: string;
  }>;
  contextSnapshot?(): Promise<{
    ok: boolean;
    session?: string;
    platform?: string;
    activeWindow?: { id: string; title: string } | null;
    windowsCount?: number;
    monitors?: Array<{ index: number; primary?: boolean; name: string; x: number; y: number; width: number; height: number }>;
    monitorCount?: number;
    activeWorkspace?: number | null;
    workspaceCount?: number | null;
    terminalSessions?: Array<{ name: string; windows: number; attached: boolean; activityTs: number | null }>;
    tmuxAvailable?: boolean;
    audio?: { available: boolean; backend: string; percent: number | null; muted: boolean | null };
    browser?: { connected: boolean; activeUrl: string | null; activeTitle: string | null };
    ollama?: { status: "online" | "offline"; modelsCount: number; activeModels: string[] };
    jarvisAgent?: "online" | "offline";
    gnomeBridge?: string;
    xdgPortal?: string;
    diskFreePercent?: number | null;
    capturedAt?: number;
    error?: string;
  }>;
  clipboardRead?(): Promise<{
    ok: boolean;
    status?: string;
    backend?: string;
    text?: string;
    length?: number;
    containsSecret?: boolean;
    preview?: string;
    fixHint?: string;
    error?: string;
  }>;
  clipboardWrite?(text: string): Promise<{
    ok: boolean;
    status?: string;
    backend?: string;
    length?: number;
    verified?: boolean;
    fixHint?: string;
    error?: string;
  }>;
  tmuxCommand?(payload: {
    action: "available" | "list" | "create" | "send" | "exec_verified" | "interrupt" | "capture" | "kill";
    name?: string;
    cwd?: string;
    command?: string;
    lines?: number;
    enter?: boolean;
    timeoutMs?: number;
  }): Promise<{
    ok: boolean;
    status?: string;
    session?: string;
    sessions?: Array<{ name: string; windows: number; attached: boolean; activityTs: number | null }>;
    output?: string;
    redacted?: boolean;
    lines?: number;
    exitCode?: number;
    runningInBackground?: boolean;
    version?: string;
    cwd?: string;
    summary?: string;
    fixHint?: string;
    blocked?: boolean;
    verified?: boolean;
    error?: string;
  }>;
  eventEngineStatus?(): Promise<{
    ok: boolean;
    running?: boolean;
    downloadsDir?: string;
    rules?: Array<{ id: string; enabled: boolean; title: string }>;
    events?: Array<Record<string, unknown>>;
    undoableMoves?: Array<{ undoId: string; fileName: string; from: string; to: string; at: number }>;
    error?: string;
  }>;
  eventEngineScan?(): Promise<{ ok: boolean; emitted?: Array<Record<string, unknown>>; totalEvents?: number; error?: string }>;
  eventEngineToggleRule?(ruleId: string, enabled: boolean): Promise<{ ok: boolean; rule?: { id: string; enabled: boolean; title: string }; error?: string }>;
  eventEngineAck?(eventId: string): Promise<{ ok: boolean; error?: string }>;
  eventEngineOrganize?(fileName: string, category?: string): Promise<{ ok: boolean; undoId?: string; folder?: string; from?: string; to?: string; error?: string }>;
  eventEngineUndo?(undoId: string): Promise<{ ok: boolean; restoredTo?: string; error?: string }>;
  onDesktopEvent?(cb: (evt: Record<string, unknown>) => void): () => void;
  missionsLoad?(): Promise<{ ok: boolean; missions?: unknown[]; error?: string }>;
  missionsSave?(missions: unknown[]): Promise<{ ok: boolean; count?: number; error?: string }>;
  browserOp?(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  // === JARVIS Omni-Owner v3 — sekrety nigdy nie wracają do renderera ===
  omniStatus?(): Promise<OmniDesktopStatus>;
  omniCall?(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<{ ok: boolean; result?: unknown; error?: string }>;
  omniVaultIngest?(opts: { mode?: "vault-init" | "unlock" | "secret"; secretName?: string; title?: string; label?: string }): Promise<{ ok: boolean; cancelled?: boolean; error?: string; secretName?: string; unlocked?: boolean; initialized?: boolean }>;
  omniVaultLock?(): Promise<{ ok: boolean }>;
  omniVaultSecrets?(): Promise<{ ok: boolean; names: string[]; status: OmniVaultStatus }>;
  omniVaultDeleteSecret?(name: string): Promise<{ ok: boolean }>;
  omniPanicLock?(): Promise<{ ok: boolean; at: string }>;
  omniBlindAuthOpen?(url: string): Promise<{ ok: boolean; origin?: string; error?: string }>;
  omniIntegrations?(): Promise<{ ok: boolean; registry: { v: number; items: Record<string, OmniIntegrationItem> } }>;
  omniIntegrationSet?(payload: { id: string; state: OmniIntegrationState; detail?: string }): Promise<{ ok: boolean; item: OmniIntegrationItem }>;
  omniProviderTest?(provider: string): Promise<{ ok: boolean; item: OmniIntegrationItem }>;
  omniProviderChat?(payload: { provider: string; model: string; messages: { role: string; content: string }[]; maxTokens?: number; temperature?: number; origin?: "autonomous" | "owner-explicit" }): Promise<{ ok: boolean; status?: number; rate?: Record<string, string>; body?: string; error?: string }>;
  onOmniPanic?(cb: (payload: { at: string; source: string }) => void): () => void;
}

export type OmniIntegrationState = "CONNECTED" | "NEEDS_AUTHORIZATION" | "NEEDS_CONFIGURATION" | "LOCKED" | "UNAVAILABLE" | "ERROR";
export interface OmniIntegrationItem {
  id: string;
  state: OmniIntegrationState;
  detail: string;
  checkedAt: string;
  hostId: string;
}
export interface OmniVaultStatus {
  initialized: boolean;
  unlocked: boolean;
  secretCount?: number;
  error?: string;
  [k: string]: unknown;
}
export interface OmniDesktopStatus {
  mode: "PORTABLE_USB" | "LOCAL_FALLBACK";
  root: string;
  hostId: string;
  hostname: string;
  portable: Record<string, unknown>;
  vault: OmniVaultStatus;
  service: { running: boolean; lastError: string; restarts: number };
  lastPanicAt: string | null;
  providers: { id: string; billing: string }[];
}

export function desktop(): JarvisDesktop | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { jarvisDesktop?: JarvisDesktop; electronAPI?: JarvisDesktop };
  return w.jarvisDesktop ?? w.electronAPI ?? null;
}

export const isDesktop = (): boolean => !!desktop();
export const isLinuxDesktop = (): boolean => desktop()?.platform === "linux";

/** Pobierz ujednolicony raport diagnostyczny systemu (W1: available/missing/disabled/error). */
export async function desktopDiagnostics(): Promise<SystemDiagnosticsReport | null> {
  const d = desktop();
  if (!d?.systemDiagnostics) return null;
  try { return await d.systemDiagnostics(); } catch { return null; }
}

/** Sprawdź, czy pęk kluczy systemu (Linux Secret Service / KWallet / Windows DPAPI) jest dostępny. */
export async function desktopKeyringAvailable(): Promise<boolean> {
  const d = desktop();
  if (!d?.secureStorageAvailable) return false;
  try { return await d.secureStorageAvailable(); } catch { return false; }
}

const NOT_DESKTOP = "Ta akcja działa tylko w aplikacji desktopowej JARVIS (Linux / Windows).";

export async function launchApp(appName: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const r = await d.launch(appName).catch((e) => `err:${e}`);
  return r === "ok" ? `Uruchamiam: ${appName}.` : `Nie udało się uruchomić „${appName}" (${r}).`;
}

export async function openOnPc(target: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const r = await d.open(target).catch((e) => `err:${e}`);
  return r === "ok" ? `Otwieram: ${target}.` : `Nie udało się otworzyć „${target}" (${r}).`;
}

const POWER_LABEL: Record<string, string> = {
  lock: "Blokuję komputer.",
  sleep: "Usypiam komputer.",
  restart: "Uruchamiam ponownie komputer.",
  shutdown: "Wyłączam komputer.",
  logoff: "Wylogowuję użytkownika.",
};

export async function powerPc(action: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const a = action.toLowerCase().trim();
  const r = await d.power(a).catch((e) => `err:${e}`);
  if (r === "ok") return POWER_LABEL[a] || `Wykonano: ${a}.`;
  if (r === "err:unsupported") return "Akcje zasilania są dostępne tylko na desktopie (Linux / Windows).";
  return `Nie udało się wykonać akcji „${a}" (${r}).`;
}

export async function volumePc(action: string, value?: number): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const a = action.toLowerCase().trim();
  if (d.volumeControl) {
    const res = await d.volumeControl({ action: a, value }).catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
    const resObj = res as { ok?: boolean; status?: string; backend?: string; percent?: number | null; muted?: boolean | null; verified?: boolean; detail?: string; error?: string };
    if (resObj.ok) {
      const pctText = typeof resObj.percent === "number" ? `${resObj.percent}%` : "";
      const muteText = resObj.muted ? " [WYCISZONO]" : "";
      const tag = resObj.verified ? "[SUCCESS][desktop-local]" : "[UNVERIFIED][desktop-local]";
      if (a === "get" || a === "status") {
        return `${tag} Głośność systemu: ${pctText || "nieznana"}${muteText}${resObj.backend ? ` (${resObj.backend})` : ""}.`;
      }
      return `${tag} Głośność (${a})${pctText ? `: ${pctText}` : ""}${muteText}${resObj.backend ? ` (${resObj.backend})` : ""}.`;
    }
    const st = resObj.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED";
    return `[${st}][desktop-local] ${resObj.error || "Nie udało się zmienić głośności."}`;
  }
  const r = await d.volume(a).catch((e) => `err:${e}`);
  if (r === "ok") return a === "mute" ? "Przełączam wyciszenie." : a === "up" ? "Głośniej." : a === "down" ? "Ciszej." : `Głośność ustawiona (${a}).`;
  if (r === "err:unsupported") return "Sterowanie głośnością jest dostępne tylko na desktopie (Linux / Windows).";
  if (r === "err:not-found") return "Brak narzędzia audio (zainstaluj wpctl / pactl / amixer).";
  return `Nie udało się zmienić głośności (${r}).`;
}

const MEDIA_LABEL: Record<string, string> = {
  playpause: "Odtwarzam/pauzuję.", play: "Odtwarzam.", pause: "Pauzuję.",
  next: "Następny utwór.", prev: "Poprzedni utwór.", previous: "Poprzedni utwór.", stop: "Zatrzymuję.",
};

export async function mediaPc(action: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const a = action.toLowerCase().trim();
  const r = await d.media(a).catch((e) => `err:${e}`);
  if (r === "ok") return MEDIA_LABEL[a] || "Gotowe.";
  if (r === "err:unsupported") return "Sterowanie multimediami jest dostępne tylko na desktopie (Linux / Windows).";
  if (r === "err:not-found") return "Brak playerctl (zainstaluj: sudo apt install playerctl).";
  return `Nie udało się sterować odtwarzaniem (${r}).`;
}

/** Natywne powiadomienie systemowe (Linux / Windows; false poza desktopem). */
export async function desktopNotify(title: string, body: string): Promise<boolean> {
  const d = desktop();
  if (!d?.notify) return false;
  const r = await d.notify(title, body).catch(() => "err");
  return r === "ok";
}

/** Zrzut ekranu komputera → obraz do analizy wizyjnej (lub null poza desktopem). */
export async function captureScreen(): Promise<{ data: string; mediaType: string } | null> {
  const d = desktop();
  if (!d) return null;
  const r = await d.screenshot().catch(() => "err");
  if (!r || r.startsWith("err")) return null;
  return { data: r, mediaType: "image/png" };
}

function linuxInputError(r: string): string | null {
  const labels: Record<string, string> = {
    "err:linux-session": "Starsza ścieżka X11 nie obsługuje sesji Wayland — użyj OMNI-PILOT (`desktop_type` / `desktop_hotkey` z XDG RemoteDesktop Portal, `ydotool` lub `wtype`).",
    "err:wayland-portal-permission": "System Wayland wymaga zgody w oknie XDG Desktop Portal (ScreenCast / PipeWire) na dostęp do ekranu.",
    "err:wayland-window-move-unavailable": "Wayland izoluje przemieszczanie obcych okien; zainstaluj rozszerzenie `scripts/jarvis-gnome-bridge/install.sh` lub opcjonalnie użyj X11.",
    "err:wayland-workspace-unavailable": "Przełączanie obszarów roboczych na Wayland wymaga rozszerzenia `scripts/jarvis-gnome-bridge/install.sh` lub sesji X11.",
    "err:wayland-window-list": "Odczyt okien na Wayland wymaga AT-SPI2 (`python3-gi`, `gir1.2-atspi-2.0`) lub rozszerzenia JARVIS GNOME Bridge.",
    "err:linux-window-required": "Podaj fragment tytułu aktywnego okna docelowego.",
    "err:linux-window-mismatch": "Aktywne okno nie odpowiada wskazanemu tytułowi lub fokus się zmienił. Nie wysłano zdarzenia.",
    "err:linux-no-window": "Nie udało się ustalić aktywnego okna.",
    "err:linux-xdotool-missing": "Brakuje programu xdotool. Zainstaluj go w systemie, aby korzystać ze sterowania X11.",
    "err:linux-text-unsupported": "Wpisywanie X11 obsługuje obecnie tylko zwykły tekst ASCII do 2000 znaków.",
    "err:linux-pointer-mismatch": "Wskaźnik nie znajduje się nad wskazanym aktywnym oknem. Nie kliknięto.",
    "err:linux-coordinates": "Nieprawidłowe współrzędne albo punkt poza aktywnym oknem. Nie kliknięto.",
    "err:linux-input-failed": "Nie udało się wysłać zdarzenia klawiatury do okna.",
  };
  return labels[r] || null;
}

export async function activeWindowOnPc(): Promise<string> {
  const d = desktop();
  if (!d) return "Odczyt aktywnego okna wymaga aplikacji desktopowej z obsługą X11.";
  let errCode = "";
  if (d.activeWindow) {
    const r = await d.activeWindow().catch(() => ({ ok: false, error: "err:linux-input-failed" }));
    if (r.ok && "title" in r && r.title) return `Aktywne okno: ${r.title}`;
    errCode = r.error || "";
  }
  if (d.pilotUiTree) {
    const tree = await d.pilotUiTree(1).catch(() => ({ ok: false as const, windowTitle: "" }));
    if (tree.ok && tree.windowTitle) return `Aktywne okno: ${tree.windowTitle}`;
  }
  if (!d.activeWindow && !d.pilotUiTree) {
    return "Odczyt aktywnego okna wymaga aplikacji desktopowej z obsługą X11.";
  }
  return linuxInputError(errCode) || `Nie udało się odczytać aktywnego okna (${errCode || "brak odpowiedzi"}).`;
}

export async function clickOnPc(x: number, y: number, window: string): Promise<string> {
  const d = desktop();
  if (!d?.click) return "Klikanie przez tę funkcję jest dostępne w aplikacji desktopowej z obsługą X11.";
  const r = await d.click(x, y, window).catch(() => "err:linux-input-failed");
  if (r === "ok") return "Wysłano kliknięcie do wskazanego okna. Sprawdź rezultat na ekranie.";
  return linuxInputError(r) || `Nie udało się kliknąć (${r}).`;
}

export async function typeText(text: string, window?: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const win = String(window || "").trim();
  if (d.pilotTypeUnicode) {
    if (win && d.pilotFocus) {
      const f = await focusWindowOnPc(win);
      if (!f.ok) return f.message;
    }
    const r = await typeUnicodeOnPc(text);
    if (r.ok) return win ? `Wpisano tekst w „${win}” (${text.length} znaków).` : r.message;
    return r.message;
  }
  const r = await d.type(text, window).catch((e) => `err:${e}`);
  if (r === "ok") return `Wpisuję tekst${window ? ` w „${window}"` : ""}.`;
  if (r === "err:unsupported") return "Pisanie tekstu jest dostępne tylko na Windows lub X11.";
  const detail = linuxInputError(r);
  if (detail) return detail;
  return `Nie udało się wpisać tekstu (${r}).`;
}

/**
 * Obserwator schowka (desktop, opt-in): włącza nasłuch w procesie głównym i
 * subskrybuje świeżo skopiowane teksty. Zwraca funkcję sprzątającą (lub null
 * poza desktopem / gdy preload nie wspiera tej funkcji — starszy .exe).
 */
export function watchClipboard(onText: (text: string) => void): (() => void) | null {
  const d = desktop();
  if (!d?.clipWatch || !d?.onClipboard) return null;
  void d.clipWatch(true);
  const off = d.onClipboard(onText);
  return () => {
    void d.clipWatch(false);
    off();
  };
}

export async function hotkey(combo: string, window?: string): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const win = String(window || "").trim();
  if (d.pilotHotkey) {
    if (win && d.pilotFocus) {
      const f = await focusWindowOnPc(win);
      if (!f.ok) return f.message;
    }
    const raw = await d.pilotHotkey(combo).catch((e) => ({ ok: false, error: String(e) }));
    if (raw.ok) return `Wysłano skrót ${combo}${win ? ` w „${win}”` : ""}.`;
    if (raw.error === "err:hotkey-not-allowed" && win && d.hotkey) {
      const leg = await d.hotkey(combo, win).catch((e) => `err:${e}`);
      if (leg === "ok") return `Skrót: ${combo} w „${win}".`;
      if (leg === "err:unsupported") return "Skróty klawiszowe są dostępne tylko na Windows lub X11.";
      const detail = linuxInputError(leg);
      if (detail) return detail;
      if (leg === "err:unknown") return `Nie rozpoznałem skrótu „${combo}".`;
      return `Nie udało się wysłać skrótu (${leg}).`;
    }
    return `Nie udało się wysłać skrótu ${combo}: ${formatPilotError(raw.error)}`;
  }
  const r = await d.hotkey(combo, window).catch((e) => `err:${e}`);
  if (r === "ok") return `Skrót: ${combo}${window ? ` w „${window}"` : ""}.`;
  if (r === "err:unsupported") return "Skróty klawiszowe są dostępne tylko na Windows lub X11.";
  const detail = linuxInputError(r);
  if (detail) return detail;
  if (r === "err:unknown") return `Nie rozpoznałem skrótu „${combo}".`;
  return `Nie udało się wysłać skrótu (${r}).`;
}

// === OMNI-PILOT: płynny kursor, mysz, przewijanie, drag, okna, UTF-8, szczegółowy zrzut ===

export interface DetailedScreenshot {
  data: string;
  mediaType: string;
  width: number;
  height: number;
  screenWidth: number;
  screenHeight: number;
  cursorX: number;
  cursorY: number;
}

export function formatPilotError(code?: string): string {
  const c = String(code || "");
  if (c === "err:wayland-ydotool-missing") return "Na sesji Wayland zainstaluj ydotool (sudo apt install -y ydotool ydotoold && sudo systemctl enable --now ydotoold) lub włącz portal XDG RemoteDesktop.";
  if (c === "err:wayland-portal-permission") return "Wayland: system wymaga zgody XDG Desktop Portal (ScreenCast / PipeWire) w oknie systemowym.";
  if (c === "err:wayland-window-move-unavailable") return "Wayland izoluje przemieszczanie obcych okien; zainstaluj rozszerzenie `scripts/jarvis-gnome-bridge/install.sh` lub opcjonalnie użyj X11.";
  if (c === "err:wayland-workspace-unavailable") return "Przełączanie obszarów roboczych na Wayland wymaga rozszerzenia `scripts/jarvis-gnome-bridge/install.sh` lub X11.";
  if (c === "err:linux-xdotool-missing") return "Brak xdotool — zainstaluj: sudo apt install -y xdotool wmctrl.";
  if (c === "err:window-not-found") return "Nie znaleziono otwartego okna pasującego do tej nazwy.";
  if (c === "err:aborted") return "Przerwano sterowanie pulpitem.";
  if (c === "err:no-window-manager") return "Brak menedżera okien EWMH w tej sesji X11 (np. czysty Xvfb) — okno istnieje, ale system nie obsługuje przełączania fokusu.";
  return linuxInputError(c) || c || "nieznany błąd";
}

export async function captureScreenDetailed(): Promise<DetailedScreenshot | null> {
  const d = desktop();
  if (!d) return null;
  if (d.screenshotDetailed) {
    const r = await d.screenshotDetailed().catch(() => ({ ok: false as const }));
    if (r.ok && "data" in r && r.data) {
      return {
        data: r.data,
        mediaType: r.mediaType || "image/png",
        width: r.width || 1440,
        height: r.height || 810,
        screenWidth: r.screenWidth || 1920,
        screenHeight: r.screenHeight || 1080,
        cursorX: r.cursorX ?? 0,
        cursorY: r.cursorY ?? 0,
      };
    }
  }
  const fb = await captureScreen();
  if (!fb) return null;
  return {
    data: fb.data,
    mediaType: fb.mediaType,
    width: 1600,
    height: 900,
    screenWidth: typeof window !== "undefined" ? window.screen?.width || 1920 : 1920,
    screenHeight: typeof window !== "undefined" ? window.screen?.height || 1080 : 1080,
    cursorX: 0,
    cursorY: 0,
  };
}

export async function moveCursorOnPc(payload: {
  mode?: "relative" | "absolute" | "named";
  dx?: number;
  dy?: number;
  x?: number;
  y?: number;
  preset?: string;
  smooth?: boolean;
}): Promise<{ ok: boolean; x?: number; y?: number; message: string }> {
  const d = desktop();
  if (!d?.pilotMove) return { ok: false, message: NOT_DESKTOP };
  const r: { ok: boolean; x?: number; y?: number; error?: string } = await d
    .pilotMove(payload)
    .catch((e) => ({ ok: false, error: String(e) }));
  if (r.ok) return { ok: true, x: r.x, y: r.y, message: `Przesunięto kursor (${r.x ?? 0}, ${r.y ?? 0}).` };
  return { ok: false, message: `Nie udało się przesunąć kursora: ${formatPilotError(r.error)}` };
}

export async function mouseActionOnPc(payload: {
  action?: "click" | "left" | "double" | "right" | "middle";
  x?: number;
  y?: number;
  smooth?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  const d = desktop();
  if (!d?.pilotMouse) return { ok: false, message: NOT_DESKTOP };
  const r = await d.pilotMouse(payload).catch((e) => ({ ok: false, error: String(e) }));
  const labels: Record<string, string> = { click: "Kliknięto", left: "Kliknięto", double: "Kliknięto dwukrotnie", right: "Kliknięto prawym", middle: "Kliknięto środkowym" };
  if (r.ok) return { ok: true, message: `${labels[payload.action || "click"] || "Kliknięto"}.` };
  return { ok: false, message: `Nie udało się kliknąć: ${formatPilotError(r.error)}` };
}

export async function scrollOnPc(direction: "up" | "down" | "left" | "right", amount = 5): Promise<{ ok: boolean; message: string }> {
  const d = desktop();
  if (!d?.pilotScroll) return { ok: false, message: NOT_DESKTOP };
  const r = await d.pilotScroll({ direction, amount }).catch((e) => ({ ok: false, error: String(e) }));
  const labels: Record<string, string> = { up: "w górę", down: "w dół", left: "w lewo", right: "w prawo" };
  if (r.ok) return { ok: true, message: `Przewinięto ${labels[direction] || direction}.` };
  return { ok: false, message: `Nie udało się przewinąć: ${formatPilotError(r.error)}` };
}

export async function dragOnPc(x1: number, y1: number, x2: number, y2: number): Promise<{ ok: boolean; message: string }> {
  const d = desktop();
  if (!d?.pilotDrag) return { ok: false, message: NOT_DESKTOP };
  const r = await d.pilotDrag({ x1, y1, x2, y2 }).catch((e) => ({ ok: false, error: String(e) }));
  if (r.ok) return { ok: true, message: `Przeciągnięto z (${x1}, ${y1}) do (${x2}, ${y2}).` };
  return { ok: false, message: `Nie udało się przeciągnąć: ${formatPilotError(r.error)}` };
}

export async function listWindowsOnPc(): Promise<{ ok: boolean; windows: { id: string; title: string }[]; message: string }> {
  const d = desktop();
  if (!d?.pilotWindows) return { ok: false, windows: [], message: NOT_DESKTOP };
  const r: { ok: boolean; windows?: { id: string; title: string }[]; error?: string } = await d
    .pilotWindows()
    .catch((e) => ({ ok: false, windows: [], error: String(e) }));
  if (r.ok) {
    const list = r.windows || [];
    const preview = list.slice(0, 12).map((w) => w.title).join(", ");
    return { ok: true, windows: list, message: list.length ? `Otwarte okna (${list.length}): ${preview}.` : "Brak wykrytych otwartych okien." };
  }
  return { ok: false, windows: [], message: `Nie udało się pobrać listy okien: ${formatPilotError(r.error)}` };
}

const SAFE_FOCUS_FALLBACK_LAUNCH: Record<string, string> = {
  terminal: "qterminal",
  konsola: "qterminal",
  qterminal: "qterminal",
  lxterminal: "lxterminal",
  firefox: "firefox",
  przeglądarka: "firefox",
  przegladarka: "firefox",
  kalkulator: "qalculate-gtk",
  pliki: "pcmanfm-qt",
  "menedżer plików": "pcmanfm-qt",
};

export async function focusWindowOnPc(query: string): Promise<{ ok: boolean; title?: string; message: string }> {
  const d = desktop();
  if (!d?.pilotFocus) return { ok: false, message: NOT_DESKTOP };
  const r: { ok: boolean; window?: { id: string; title: string }; error?: string } = await d
    .pilotFocus(query)
    .catch((e) => ({ ok: false, error: String(e) }));
  if (r.ok) return { ok: true, title: r.window?.title, message: `Przełączono na okno: ${r.window?.title || query}.` };
  if (r.error === "err:window-not-found") {
    const qLow = String(query || "").trim().toLowerCase();
    const launchTarget = SAFE_FOCUS_FALLBACK_LAUNCH[qLow];
    if (launchTarget) {
      try {
        const smart = d.pcLaunchSmart ? await d.pcLaunchSmart(launchTarget) : null;
        if (smart?.ok) {
          return { ok: true, title: launchTarget, message: `Okno nie było otwarte — uruchomiono ${launchTarget} na głównym ekranie.` };
        }
        const basic = d.launch ? await d.launch(launchTarget) : "";
        if (basic && basic.indexOf("err:") !== 0 && basic !== "not-found") {
          return { ok: true, title: launchTarget, message: `Okno nie było otwarte — uruchomiono ${launchTarget} na głównym ekranie.` };
        }
      } catch {
        /* fallback do komunikatu błędu */
      }
    }
  }
  return { ok: false, message: `Nie udało się przełączyć okna „${query}": ${formatPilotError(r.error)}` };
}

export async function typeUnicodeOnPc(text: string): Promise<{ ok: boolean; message: string }> {
  const d = desktop();
  if (!d?.pilotTypeUnicode) return { ok: false, message: NOT_DESKTOP };
  const r = await d.pilotTypeUnicode(text).catch((e) => ({ ok: false, error: String(e) }));
  if (r.ok) return { ok: true, message: `Wpisano tekst (${text.length} znaków).` };
  return { ok: false, message: `Nie udało się wpisać tekstu: ${formatPilotError(r.error)}` };
}

export async function pilotHotkeyOnPc(combo: string): Promise<{ ok: boolean; message: string }> {
  const d = desktop();
  if (!d?.pilotHotkey) return { ok: false, message: NOT_DESKTOP };
  const r = await d.pilotHotkey(combo).catch((e) => ({ ok: false, error: String(e) }));
  if (r.ok) return { ok: true, message: `Wysłano skrót ${combo}.` };
  return { ok: false, message: `Nie udało się wysłać skrótu ${combo}: ${formatPilotError(r.error)}` };
}

export async function abortDesktopPilot(): Promise<void> {
  const d = desktop();
  try { await d?.pilotAbort?.(); } catch { /* ignore */ }
}

// === OMNI-FRONTIER: Semantyczne Drzewo UI (AT-SPI2 / UIA) + Diagnostyka „Znajdź i Napraw” ===

export interface UiTreeNode {
  name: string;
  role: string;
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  isPassword?: boolean;
}

export interface UiFindResult {
  ok: boolean;
  found: boolean;
  backend?: string;
  windowTitle?: string;
  node?: UiTreeNode;
  score?: number;
  error?: string;
}

export interface DesktopDoctorCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "error";
  detail: string;
  fixHint?: string;
}

export interface DesktopDoctorReport {
  ok: boolean;
  platform: string;
  sessionType?: string;
  checks: DesktopDoctorCheck[];
  generatedAt?: string;
  error?: string;
}

export async function queryUiTreeOnPc(maxNodes = 160): Promise<{ ok: boolean; backend?: string; windowTitle?: string; nodes: UiTreeNode[]; message: string }> {
  const d = desktop();
  if (!d?.pilotUiTree) return { ok: false, nodes: [], message: NOT_DESKTOP };
  const r: { ok: boolean; backend?: string; windowTitle?: string; nodes?: UiTreeNode[]; error?: string } = await d
    .pilotUiTree(maxNodes)
    .catch((e) => ({ ok: false, nodes: [], error: String(e) }));
  if (r.ok) {
    const nodes = r.nodes || [];
    const sample = nodes.slice(0, 15).map((n) => `[${n.role}] ${n.name} (${n.centerX},${n.centerY})`).join(" | ");
    return {
      ok: true,
      backend: r.backend,
      windowTitle: r.windowTitle,
      nodes,
      message: `Drzewo UI (${r.backend || "os"}, okno „${r.windowTitle || "?"}”, ${nodes.length} elementów): ${sample || "brak widocznych etykiet"}.`,
    };
  }
  return { ok: false, nodes: [], message: `Drzewo dostępności UI niedostępne (${r.error || "brak"}) — przechodzę na analizę wizyjną.` };
}

export async function findUiNodeOnPc(query: string): Promise<UiFindResult> {
  const d = desktop();
  if (!d?.pilotUiFind) return { ok: false, found: false, error: "err:not-desktop" };
  const r: UiFindResult = await d
    .pilotUiFind(query)
    .then((res) => ({
      ok: !!res.ok,
      found: !!res.found,
      backend: res.backend,
      windowTitle: res.windowTitle,
      node: res.node,
      score: res.score,
      error: res.error,
    }))
    .catch((e) => ({ ok: false, found: false, error: String(e) }));
  return r;
}

export function formatDesktopDoctorReport(rep: DesktopDoctorReport): string {
  if (!rep.ok) return `Nie udało się uruchomić diagnostyki systemu (${rep.error || "brak danych"}).`;
  const icon = (s: DesktopDoctorCheck["status"]) => (s === "ok" ? "✅" : s === "warn" ? "⚠️" : "❌");
  const lines = [
    `🩺 **Diagnostyka systemu (${rep.platform}${rep.sessionType ? ` · ${rep.sessionType}` : ""}):**`,
    ...rep.checks.map((c) => `- ${icon(c.status)} **${c.label}:** ${c.detail}${c.fixHint ? `\n  → Naprawa: \`${c.fixHint}\`` : ""}`),
  ];
  return lines.join("\n");
}

export interface HardwareHealthReport {
  ok: boolean;
  status?: string;
  platform?: string;
  distro?: string;
  sessionType?: string;
  desktopEnv?: string;
  cpu?: { model: string; cores: number; governor: string | null; loadAvg: number[] };
  thermal?: { status: string; packageTempC: number | null; maxTempC: number | null; sensors: Array<{ label: string; tempC: number }> };
  memory?: { totalRamGb: number; availableRamGb: number; zramActive: boolean; zramGb: number; swappiness: number | null; swappinessConflict: boolean; fixHint?: string };
  gpu?: { gpu: string; vramGb: number };
  storage?: { rootSummary: string; disks: string[]; isUsbRoot: boolean };
  network?: { up: string[] };
  audio?: { defaultSink: string; defaultSource: string; sourceMuted: boolean | null; volumePercent: number | null } | null;
  error?: string;
}

export interface AudioDeviceEntry {
  id: string;
  name: string;
  driver: string;
  spec: string;
  state: string;
  isMonitor: boolean;
  isDefault: boolean;
}

export interface AudioDevicesReport {
  ok: boolean;
  status?: string;
  defaultSink?: string;
  defaultSource?: string;
  sourceMuted?: boolean | null;
  volumePercent?: number | null;
  volumeMuted?: boolean | null;
  sinks?: AudioDeviceEntry[];
  sources?: AudioDeviceEntry[];
  microphones?: AudioDeviceEntry[];
  headset?: {
    detected: boolean;
    label: string;
    sinkName: string;
    sourceName: string;
    splitRouting: boolean;
    active: boolean;
  };
  detail?: string;
  error?: string;
}

export async function getHardwareHealth(): Promise<string> {
  const d = desktop();
  if (!d?.hardwareHealth) return NOT_DESKTOP;
  const r = await d.hardwareHealth().catch((e) => ({ ok: false, error: String(e) } as HardwareHealthReport));
  if (!r.ok) return `Nie udało się odczytać telemetrii sprzętu (${r.error || "brak danych"}).`;
  const lines = [
    `🖥️ **Sprzęt i telemetria (${r.distro || r.platform || "Desktop"} · ${r.desktopEnv || r.sessionType || "?"}):**`,
    r.cpu ? `- CPU: ${r.cpu.model} (${r.cpu.cores} rdzeni, governor: ${r.cpu.governor || "?"}, load: ${r.cpu.loadAvg.join(", ")})` : "",
    r.thermal ? `- Temperatury: ${r.thermal.maxTempC !== null ? `max ${r.thermal.maxTempC}°C (${r.thermal.status})` : "brak czujników"}${r.thermal.sensors.length ? ` — ${r.thermal.sensors.slice(0, 4).map((s) => `${s.label} ${s.tempC}°C`).join(", ")}` : ""}` : "",
    r.memory ? `- Pamięć: ${r.memory.availableRamGb}/${r.memory.totalRamGb} GiB RAM wolne · ZRAM: ${r.memory.zramActive ? `${r.memory.zramGb} GiB` : "brak"} · swappiness=${r.memory.swappiness ?? "?"}${r.memory.swappinessConflict ? ` ⚠️ (konflikt z ZRAM → ${r.memory.fixHint})` : ""}` : "",
    r.gpu ? `- GPU: ${r.gpu.gpu}${r.gpu.vramGb ? ` (${r.gpu.vramGb} GB VRAM)` : ""}` : "",
    r.storage ? `- Dysk: ${r.storage.rootSummary || "?"}${r.storage.isUsbRoot ? " [system na USB]" : ""}${r.storage.disks.length ? ` (${r.storage.disks.join("; ")})` : ""}` : "",
    r.network?.up?.length ? `- Sieć: ${r.network.up.join(" | ")}` : "",
    r.audio ? `- Audio: wyjście ${r.audio.defaultSink || "?"} · mikrofon ${r.audio.defaultSource || "?"}${r.audio.sourceMuted ? " [WYCISZONY]" : ""}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

export async function listAudioDevices(): Promise<string> {
  const d = desktop();
  if (!d?.audioDevices) return NOT_DESKTOP;
  const r = await d.audioDevices().catch((e) => ({ ok: false, error: String(e) } as AudioDevicesReport));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.detail || r.error || "Nie udało się pobrać listy urządzeń audio."}`;
  const sinksText = (r.sinks || []).map((s) => `${s.isDefault ? "★ " : ""}[${s.id}] ${s.name} (${s.state})`).join("; ");
  const micsText = (r.microphones || []).map((m) => `${m.isDefault ? "★ " : ""}[${m.id}] ${m.name} (${m.state})`).join("; ");
  return [
    `🎧 **Urządzenia audio (głośność: ${r.volumePercent ?? "?"}%${r.volumeMuted ? " [WYCISZONA]" : ""})**`,
    `- Wyjścia (sinks): ${sinksText || "brak"}`,
    `- Mikrofony (sources): ${micsText || "brak"}${r.sourceMuted ? " [DOMYŚLNY MIKROFON WYCISZONY]" : ""}`,
  ].join("\n");
}

export async function switchAudioDevice(kind: "sink" | "source" | "output" | "input", target: string): Promise<string> {
  const d = desktop();
  if (!d?.audioSetDevice) return NOT_DESKTOP;
  const r: Awaited<ReturnType<NonNullable<JarvisDesktop["audioSetDevice"]>>> = await d
    .audioSetDevice({ kind, target })
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (r.ok) {
    const tag = r.verified ? "[SUCCESS][desktop-local]" : "[UNVERIFIED][desktop-local]";
    return `${tag} Przełączono ${r.kind === "source" ? "mikrofon" : "wyjście audio"} na: ${r.selected?.name || r.currentDefault || target}.`;
  }
  return `[${r.status || "FAILED"}][desktop-local] ${r.detail || r.error || "Nie udało się przełączyć urządzenia audio."}`;
}

export async function optimizeHeadsetAudio(target?: string): Promise<string> {
  const d = desktop();
  if (!d?.audioOptimizeHeadset) return NOT_DESKTOP;
  const r: Awaited<ReturnType<NonNullable<JarvisDesktop["audioOptimizeHeadset"]>>> = await d
    .audioOptimizeHeadset(target ? { target } : {})
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (r.ok) {
    const tag = r.verifiedSink && r.verifiedSource ? "[SUCCESS][desktop-local]" : "[UNVERIFIED][desktop-local]";
    return `${tag} ${r.detail || `Wyrównano audio na ${r.label || "zestaw słuchawkowy"}.`}`;
  }
  return `[${r.status || "FAILED"}][desktop-local] ${r.detail || r.error || "Nie udało się wyrównać audio."}`;
}

export async function listInstalledAppsOnPc(query?: string, limit = 60): Promise<string> {
  const d = desktop();
  if (!d?.listInstalledApps) return NOT_DESKTOP;
  const r = await d.listInstalledApps({ query, limit }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Nie udało się odczytać aplikacji .desktop."}`;
  const list = (r.apps || []).map((a: any) => `${a.name} (${a.id} -> ${a.command})`).join(", ");
  return `[SUCCESS][desktop-local] Zainstalowane aplikacje (${r.totalCount ?? 0}${r.truncated ? ", pokazano fragment" : ""}): ${list || "brak dopasowań"}`;
}

export async function readLocalFileOnPc(pathArg: string, maxBytes?: number): Promise<string> {
  const d = desktop();
  if (!d?.readLocalFile) return NOT_DESKTOP;
  const r = await d.readLocalFile({ path: pathArg, maxBytes }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Nie udało się odczytać pliku."}`;
  return `[SUCCESS][desktop-local] Plik ${r.relPath} (${r.size} B${r.truncated ? ", obcięto" : ""}):\n${r.content || ""}`;
}

export async function writeLocalFileOnPc(pathArg: string, content: string, mode: "overwrite" | "append" | "create_only" = "overwrite"): Promise<string> {
  const d = desktop();
  if (!d?.writeLocalFile) return NOT_DESKTOP;
  const r = await d.writeLocalFile({ path: pathArg, content, mode }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Nie udało się zapisać pliku."}`;
  return `[SUCCESS][desktop-local] ${r.detail || `Zapisano ${r.relPath}`}`;
}

export async function manageLocalPathOnPc(action: "mkdir" | "copy" | "move" | "rename" | "trash", pathArg: string, destination?: string): Promise<string> {
  const d = desktop();
  if (!d?.manageLocalPath) return NOT_DESKTOP;
  const r = await d.manageLocalPath({ action, path: pathArg, destination }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Operacja na ścieżce nie powiodła się."}`;
  return `[SUCCESS][desktop-local] ${r.detail || `Wykonano ${action}`}`;
}

export async function controlDisplayOnPc(action: "status" | "set_brightness" | "night_on" | "night_off" | "reset", percent?: number, output?: string): Promise<string> {
  const d = desktop();
  if (!d?.displayControl) return NOT_DESKTOP;
  const r = await d.displayControl({ action, percent, output }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Błąd sterowania ekranem."}`;
  return `[SUCCESS][desktop-local] ${r.detail || "Zaktualizowano ekran."}`;
}

export async function manageProcessesOnPc(action: "list" | "kill", opts?: { query?: string; sortBy?: "cpu" | "mem"; limit?: number; pid?: number }): Promise<string> {
  const d = desktop();
  if (!d?.manageProcesses) return NOT_DESKTOP;
  const r = await d.manageProcesses({ action, ...(opts || {}) }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Błąd operacji na procesach."}`;
  if (action === "kill") return `[SUCCESS][desktop-local] ${r.detail || "Zakończono proces."}`;
  const lines = (r.processes || []).map((p: any) => `PID ${p.pid}: ${p.comm} (CPU ${p.cpuPercent}%, RAM ${p.memPercent}%) — ${p.args}`);
  return `[SUCCESS][desktop-local] Procesy (${r.count || lines.length}):\n${lines.join("\n")}`;
}

export async function getNetworkStatusOnPc(): Promise<string> {
  const d = desktop();
  if (!d?.networkStatus) return NOT_DESKTOP;
  const r = await d.networkStatus().catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Nie udało się pobrać stanu sieci."}`;
  return `[SUCCESS][desktop-local] ${r.detail || "Sieć aktywna"}\nInterfejsy: ${(r.interfaces || []).join(" | ")}`;
}

export async function screenOcrOnPc(lang = "pol+eng"): Promise<string> {
  const d = desktop();
  if (!d?.screenOcr) return NOT_DESKTOP;
  const r = await d.screenOcr({ lang }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || "Błąd OCR ekranu."}`;
  return `[SUCCESS][desktop-local] OCR (${r.lang}, ${r.chars} znaków${r.truncated ? ", obcięto" : ""}):\n${r.text || "(brak tekstu na ekranie)"}`;
}

export async function runSafeCommandOnPc(command: string, cwd?: string, timeoutMs?: number): Promise<string> {
  const d = desktop();
  if (!d?.runSafeCommand) return NOT_DESKTOP;
  const r = await d.runSafeCommand({ command, cwd, timeoutMs }).catch((e) => ({ ok: false, error: String(e) } as any));
  if (!r.ok) return `[${r.status || "FAILED"}][desktop-local] ${r.error || r.stderr || `Kod wyjścia ${r.exitCode}`}`;
  return `[SUCCESS][desktop-local] exit=0 (cwd=${r.cwd}):\n${r.stdout || "(brak wyjścia)"}${r.stderr ? `\nstderr: ${r.stderr}` : ""}`;
}

export async function diagnoseDesktopOnPc(): Promise<{ ok: boolean; report?: DesktopDoctorReport; message: string; spokenText: string }> {
  const d = desktop();
  if (!d?.desktopDiagnose) {
    return { ok: false, message: NOT_DESKTOP, spokenText: "Diagnostyka systemu działa na komputerze z aplikacją JARVIS." };
  }
  const rep: DesktopDoctorReport = await d
    .desktopDiagnose()
    .catch((e) => ({ ok: false, platform: d.platform || "unknown", checks: [], error: String(e) }));
  const warns = (rep.checks || []).filter((c) => c.status !== "ok");
  const spokenText = !rep.ok
    ? "Nie udało się pobrać diagnostyki systemu."
    : warns.length === 0
      ? "System wygląda zdrowo: dźwięk, dysk i narzędzia OMNI-PILOT działają prawidłowo."
      : `Wykryłem ${warns.length} rzeczy do sprawdzenia: ${warns.map((w) => w.label).join(", ")}. Szczegóły i komendy naprawcze wypisałem na ekranie.`;
  return { ok: rep.ok, report: rep, message: formatDesktopDoctorReport(rep), spokenText };
}

// === SYMBIONT PHASE 1: Ghost AR Overlay + Foveated Perception („Pod Kursorem”) ===

export type GhostSourceKind = "at-spi2" | "win-uia" | "vision" | "cursor";
export type GhostApprovalStatus = "preview" | "pending_consent" | "confirmed" | "blocked";

export interface GhostTargetPayload {
  x: number;
  y: number;
  width?: number;
  height?: number;
  boxX?: number;
  boxY?: number;
  coordSpace?: "physical" | "dip";
  label: string;
  source?: GhostSourceKind;
  sourceLabel?: string;
  confidence?: number;
  plannedAction?: string;
  approvalStatus?: GhostApprovalStatus;
  approvalLabel?: string;
  windowTitle?: string;
  role?: string;
  isPassword?: boolean;
  ttlMs?: number;
}

export interface GhostShowResult {
  ok: boolean;
  fallback?: boolean;
  blocked?: boolean;
  mode?: string;
  backend?: string;
  reason?: string;
  geometry?: {
    displayId: number;
    displayBounds: { x: number; y: number; width: number; height: number };
    scaleFactor: number;
    localX: number;
    localY: number;
    localWidth: number;
    localHeight: number;
  };
}

export interface GhostOverlayStatus {
  enabled: boolean;
  visible: boolean;
  windowCreated?: boolean;
  supported: boolean;
  mode: string;
  backend?: string;
  reason?: string;
}

export interface FoveatedCropResult {
  ok: boolean;
  blocked?: boolean;
  data?: string;
  mediaType?: string;
  width?: number;
  height?: number;
  cursorX?: number;
  cursorY?: number;
  cursorRelX?: number;
  cursorRelY?: number;
  displayId?: number;
  scaleFactor?: number;
  windowTitle?: string;
  backend?: string;
  node?: UiTreeNode;
  reason?: string;
  error?: string;
}

export async function findUiNodeAtPointOnPc(x: number, y: number): Promise<UiFindResult> {
  const d = desktop();
  if (!d?.pilotUiNodeAt) return { ok: false, found: false, error: "err:not-desktop" };
  return d
    .pilotUiNodeAt(x, y)
    .then((res) => ({
      ok: !!res.ok,
      found: !!res.found,
      backend: res.backend,
      windowTitle: res.windowTitle,
      node: res.node,
      error: res.error,
    }))
    .catch((e) => ({ ok: false, found: false, error: String(e) }));
}

export async function captureFoveatedCropOnPc(opts?: {
  x?: number;
  y?: number;
  cropSize?: number;
  coordSpace?: "physical" | "dip";
}): Promise<FoveatedCropResult> {
  const d = desktop();
  if (!d?.pilotFoveatedCrop) return { ok: false, error: "err:not-desktop" };
  return d.pilotFoveatedCrop(opts || {}).catch((e) => ({ ok: false, error: String(e) }));
}

export async function showGhostTargetOnPc(payload: GhostTargetPayload): Promise<GhostShowResult> {
  const d = desktop();
  if (!d?.ghostShow) return { ok: false, fallback: true, mode: "not-desktop" };
  return d.ghostShow(payload).catch(() => ({ ok: false, fallback: true, mode: "ipc-error" }));
}

export async function hideGhostOverlayOnPc(reason = "manual"): Promise<void> {
  const d = desktop();
  try { await d?.ghostHide?.(reason); } catch { /* ignore */ }
}

export async function setGhostOverlayEnabledOnPc(enabled: boolean): Promise<GhostOverlayStatus | null> {
  const d = desktop();
  if (!d?.ghostSetEnabled) return null;
  try { return await d.ghostSetEnabled(enabled); } catch { return null; }
}

export async function getGhostOverlayStatusOnPc(): Promise<GhostOverlayStatus | null> {
  const d = desktop();
  if (!d?.ghostStatus) return null;
  try { return await d.ghostStatus(); } catch { return null; }
}

export interface AntigravityK53Status {
  ok: boolean;
  platform: string;
  supported: boolean;
  k53Ready: boolean;
  canControlLaptop: boolean;
  hardware: {
    modelName: string;
    cores: number;
    flags: string[];
    missingAgyFlags: string[];
    needsQemuCompat: boolean;
    isLegacyAmdLlano: boolean;
  };
  memory: {
    totalMB: number;
    availableMB: number;
    swapTotalMB: number;
    swapFreeMB: number;
    isLowMemory4GB: boolean;
  };
  qemuPath: string | null;
  wrapperScriptPath: string;
  wrapperScriptExists: boolean;
  agy: {
    installed: boolean;
    agyPath: string | null;
    agyRealPath: string | null;
    isElf: boolean;
    wrapped: boolean;
    needsWrap: boolean;
  };
  mcp: {
    mcpConfigured: boolean;
    mcpServerPath: string;
    mcpServerExists: boolean;
    allowNonWorkspaceAccess: boolean;
    runningLightSpeed: string;
    systemdServiceInstalled: boolean;
    systemdUnitPatched: boolean;
  };
  activeTasks: Array<{ id: string; prompt: string; cwd: string; startedAt: number; pid: number | null }>;
  issues: string[];
  error?: string;
}

export interface AntigravityK53RunResult {
  ok: boolean;
  taskId?: string;
  code?: number;
  signal?: string | null;
  timedOut?: boolean;
  stopped?: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
}

export interface AntigravityDesktopBridge {
  agyStatus?: () => Promise<AntigravityK53Status>;
  agySetup?: (opts?: { installQemu?: boolean; installCli?: boolean; enableLaptopControl?: boolean; allowPower?: boolean }) => Promise<{ ok: boolean; actions?: string[]; status?: AntigravityK53Status; manualHint?: string; error?: string }>;
  agyConfigureMcp?: (opts?: { enabled?: boolean; allowPower?: boolean }) => Promise<{ ok: boolean; enabled?: boolean; mcpConfigPath?: string; error?: string }>;
  agyRun?: (opts: { prompt: string; cwd?: string; model?: string; timeoutMs?: number }) => Promise<AntigravityK53RunResult>;
  agyStop?: (taskId?: string) => Promise<{ ok: boolean; stopped?: number; error?: string }>;
  onAgyOutput?: (cb: (ev: { taskId: string; stream: "stdout" | "stderr"; chunk: string }) => void) => () => void;
  onAgyExit?: (cb: (ev: AntigravityK53RunResult) => void) => () => void;
}

function agyBridge(): AntigravityDesktopBridge | null {
  return desktop() as unknown as AntigravityDesktopBridge | null;
}

export async function getAntigravityK53Status(): Promise<AntigravityK53Status | null> {
  const b = agyBridge();
  if (!b?.agyStatus) return null;
  return b.agyStatus().catch((e) => ({
    ok: false,
    platform: "unknown",
    supported: false,
    k53Ready: false,
    canControlLaptop: false,
    hardware: { modelName: "unknown", cores: 0, flags: [], missingAgyFlags: [], needsQemuCompat: false, isLegacyAmdLlano: false },
    memory: { totalMB: 0, availableMB: 0, swapTotalMB: 0, swapFreeMB: 0, isLowMemory4GB: false },
    qemuPath: null,
    wrapperScriptPath: "",
    wrapperScriptExists: false,
    agy: { installed: false, agyPath: null, agyRealPath: null, isElf: false, wrapped: false, needsWrap: false },
    mcp: { mcpConfigured: false, mcpServerPath: "", mcpServerExists: false, allowNonWorkspaceAccess: false, runningLightSpeed: "unknown", systemdServiceInstalled: false, systemdUnitPatched: false },
    activeTasks: [],
    issues: [],
    error: String(e),
  }));
}

export async function setupAntigravityK53(opts?: {
  installQemu?: boolean;
  installCli?: boolean;
  enableLaptopControl?: boolean;
  allowPower?: boolean;
}): Promise<{ ok: boolean; actions?: string[]; status?: AntigravityK53Status; manualHint?: string; error?: string }> {
  const b = agyBridge();
  if (!b?.agySetup) return { ok: false, error: "err:not-desktop" };
  return b.agySetup(opts || {}).catch((e) => ({ ok: false, error: String(e) }));
}

export async function configureAntigravityLaptopMcp(opts?: { enabled?: boolean; allowPower?: boolean }): Promise<{ ok: boolean; enabled?: boolean; mcpConfigPath?: string; error?: string }> {
  const b = agyBridge();
  if (!b?.agyConfigureMcp) return { ok: false, error: "err:not-desktop" };
  return b.agyConfigureMcp(opts || {}).catch((e) => ({ ok: false, error: String(e) }));
}

export async function runAntigravityK53(opts: { prompt: string; cwd?: string; model?: string; timeoutMs?: number }): Promise<AntigravityK53RunResult> {
  const b = agyBridge();
  if (!b?.agyRun) return { ok: false, error: "err:not-desktop" };
  return b.agyRun(opts).catch((e) => ({ ok: false, error: String(e) }));
}

export async function stopAntigravityK53(taskId?: string): Promise<{ ok: boolean; stopped?: number; error?: string }> {
  const b = agyBridge();
  if (!b?.agyStop) return { ok: false, error: "err:not-desktop" };
  return b.agyStop(taskId).catch((e) => ({ ok: false, error: String(e) }));
}

export function subscribeAntigravityK53Output(cb: (ev: { taskId: string; stream: "stdout" | "stderr"; chunk: string }) => void): () => void {
  const b = agyBridge();
  if (!b?.onAgyOutput) return () => {};
  return b.onAgyOutput(cb);
}

export function subscribeAntigravityK53Exit(cb: (ev: AntigravityK53RunResult) => void): () => void {
  const b = agyBridge();
  if (!b?.onAgyExit) return () => {};
  return b.onAgyExit(cb);
}

// === Rozszerzone funkcje desktop_local (pliki $HOME/XDG, okna/obszary robocze, uczciwy podgląd pulpitu) ===

export async function listLocalFilesOnPc(opts: {
  path?: string;
  onlyDirs?: boolean;
  pattern?: string;
  sortBy?: "name" | "mtime";
  limit?: number;
} = {}): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  if (!d.listLocalFiles) {
    return "[UNAVAILABLE][desktop-local] Przeglądanie lokalnych katalogów wymaga aktualnego mostka Electron desktop.";
  }
  type ListLocalRes = Awaited<ReturnType<NonNullable<JarvisDesktop["listLocalFiles"]>>>;
  const r: ListLocalRes = await d
    .listLocalFiles(opts)
    .catch((e): ListLocalRes => ({ ok: false, status: "FAILED", error: String(e) }));
  if (!r.ok) {
    const st = r.status || "FAILED";
    return `[${st}][desktop-local] ${r.error || "Nie udało się odczytać lokalnego katalogu."}`;
  }
  const entries = r.entries || [];
  if (!entries.length) {
    return `[SUCCESS][desktop-local] Katalog ${r.resolvedPath || opts.path || "~"} jest pusty (lub brak pasujących wpisów).`;
  }
  const lines = entries.map((e) => {
    const kind = e.type === "directory" ? "[DIR]" : "[FILE]";
    return `${kind} ${e.name}`;
  });
  const trunc = r.truncated ? `\n… pokazano ${entries.length} z ${r.totalCount}` : "";
  return `[SUCCESS][desktop-local] Katalog: ${r.resolvedPath} (${entries.length} wpisów):\n${lines.join("\n")}${trunc}`;
}

export async function searchLocalFilesOnPc(opts: {
  query: string;
  path?: string;
  onlyDirs?: boolean;
  maxDepth?: number;
  limit?: number;
}): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  if (!d.searchLocalFiles) {
    return "[UNAVAILABLE][desktop-local] Wyszukiwanie lokalnych plików wymaga aktualnego mostka Electron desktop.";
  }
  type SearchLocalRes = Awaited<ReturnType<NonNullable<JarvisDesktop["searchLocalFiles"]>>>;
  const r: SearchLocalRes = await d
    .searchLocalFiles(opts)
    .catch((e): SearchLocalRes => ({ ok: false, status: "FAILED", error: String(e) }));
  if (!r.ok) {
    const st = r.status || "FAILED";
    return `[${st}][desktop-local] ${r.error || "Nie udało się przeszukać lokalnych plików."}`;
  }
  const matches = r.matches || [];
  if (!matches.length) {
    return `[SUCCESS][desktop-local] Brak wyników dla „${opts.query}” w ${r.rootPath || "~"} (przeskanowano katalogów: ${r.scannedDirs ?? 0}).`;
  }
  const lines = matches.map((m) => `${m.type === "directory" ? "[DIR]" : "[FILE]"} ${m.relPath} (${m.fullPath})`);
  return `[SUCCESS][desktop-local] Wyniki wyszukiwania „${opts.query}” w ${r.rootPath} (${matches.length}):\n${lines.join("\n")}${r.truncated ? "\n… osiągnięto limit wyników" : ""}`;
}

export const DESKTOP_WINDOW_ACTIONS = [
  "focus", "move_monitor", "move_workspace", "minimize", "maximize", "restore",
  "close", "fullscreen", "unfullscreen", "pin_top", "unpin_top",
  "snap_left", "snap_right", "snap_top", "snap_bottom",
  "snap_top_left", "snap_top_right", "snap_bottom_left", "snap_bottom_right",
  "center", "move_resize", "show_desktop",
] as const;
export type DesktopWindowAction = (typeof DESKTOP_WINDOW_ACTIONS)[number];

export const DESKTOP_WINDOW_LAYOUTS = ["side_by_side", "grid", "columns", "rows", "cascade", "focus", "spread_monitors"] as const;
export type DesktopWindowLayout = (typeof DESKTOP_WINDOW_LAYOUTS)[number];

const LEGACY_PILOT_WINDOW_ACTIONS = ["focus", "move_monitor", "move_workspace", "minimize", "maximize", "restore"];

const WINDOW_ACTION_PL: Record<string, string> = {
  focus: "fokus",
  move_monitor: "przeniesiono na monitor",
  move_workspace: "przeniesiono na obszar roboczy",
  minimize: "zminimalizowano",
  maximize: "zmaksymalizowano",
  restore: "przywrócono",
  close: "zamknięto",
  fullscreen: "pełny ekran",
  unfullscreen: "wyjście z pełnego ekranu",
  pin_top: "zawsze na wierzchu",
  unpin_top: "zdjęto „zawsze na wierzchu”",
  snap_left: "lewa połowa ekranu",
  snap_right: "prawa połowa ekranu",
  snap_top: "górna połowa ekranu",
  snap_bottom: "dolna połowa ekranu",
  snap_top_left: "lewa górna ćwiartka",
  snap_top_right: "prawa górna ćwiartka",
  snap_bottom_left: "lewa dolna ćwiartka",
  snap_bottom_right: "prawa dolna ćwiartka",
  center: "wyśrodkowano",
  move_resize: "nowa pozycja i rozmiar",
  show_desktop: "pokazano pulpit",
};

export async function manageWindowOnPc(payload: {
  action: DesktopWindowAction;
  query: string;
  monitor?: string | number;
  workspace?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  if (!d.pilotManageWindow) {
    if (payload.action === "focus") {
      const f = await focusWindowOnPc(payload.query);
      return `${f.ok ? "[SUCCESS]" : "[FAILED]"}[desktop-local] ${f.message}`;
    }
    return "[UNAVAILABLE][desktop-local] Przenoszenie i zmiana stanu okien wymagają aktualnego mostka OMNI-PILOT.";
  }
  const r = await d
    .pilotManageWindow(payload)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  const rObj = r as {
    ok?: boolean;
    status?: string;
    backend?: string;
    verified?: boolean;
    window?: { title?: string };
    rect?: { x: number; y: number; width: number; height: number };
    minimized?: number;
    detail?: string;
    error?: string;
  };
  // Starsza wersja mostka Electron (sprzed 6.3.2) nie zna nowych akcji — zgłoś uczciwie, zamiast udawać sukces.
  if (!rObj.ok && rObj.error === "err:unknown-action" && LEGACY_PILOT_WINDOW_ACTIONS.indexOf(payload.action) < 0) {
    return `[UNAVAILABLE][desktop-local] Akcja „${payload.action}” wymaga JARVIS Desktop 6.3.2+ (zaktualizuj aplikację).`;
  }
  if (rObj.ok) {
    const st = rObj.status || (rObj.verified ? "SUCCESS" : "UNVERIFIED");
    const label = WINDOW_ACTION_PL[payload.action] || payload.action;
    const target = payload.action === "show_desktop" ? "pulpit" : `„${rObj.window?.title || payload.query}”`;
    const geo = rObj.rect ? ` → ${rObj.rect.width}×${rObj.rect.height} @ ${rObj.rect.x},${rObj.rect.y}` : "";
    const extra = typeof rObj.minimized === "number" ? ` (zminimalizowano okien: ${rObj.minimized})` : "";
    const note = rObj.detail && st !== "SUCCESS" ? ` ${rObj.detail}` : "";
    return `[${st}][desktop-local] Akcja okna (${payload.action}: ${label}) dla ${target}${geo}${extra}${rObj.backend ? ` [${rObj.backend}]` : ""}.${note}`;
  }
  const errMsg = rObj.detail || formatPilotError(rObj.error);
  const st = rObj.status || (rObj.error && rObj.error.indexOf("wayland") >= 0 ? "UNAVAILABLE" : "FAILED");
  return `[${st}][desktop-local] ${errMsg}`;
}

/** Lista monitorów + obszarów roboczych + liczba okien (most `pilotMonitors` był wystawiony, ale nieużywany). */
export async function listMonitorsOnPc(): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  if (!d.pilotMonitors) return "[UNAVAILABLE][desktop-local] Lista monitorów wymaga aktualnego mostka OMNI-PILOT.";
  const r = await d.pilotMonitors().catch((e) => ({ ok: false as const, error: String(e) }));
  const mons = "monitors" in r && Array.isArray(r.monitors) ? r.monitors : [];
  if (!r.ok || !mons.length) {
    return `[UNAVAILABLE][desktop-local] Nie udało się odczytać monitorów (${formatPilotError((r as { error?: string }).error)}).`;
  }
  const lines = mons.map(
    (m) => `#${m.index}${m.primary ? " (główny)" : ""} ${m.name}: ${m.width}×${m.height} @ ${m.x},${m.y}`,
  );
  let wsLine = "";
  let winLine = "";
  if (d.contextSnapshot) {
    const snap = await d.contextSnapshot().catch(() => null);
    if (snap && snap.ok) {
      if (snap.workspaceCount != null) {
        wsLine = `Obszary robocze: ${snap.workspaceCount}${snap.activeWorkspace != null ? ` (aktywny #${Number(snap.activeWorkspace) + 1})` : ""}.`;
      }
      if (snap.windowsCount != null) winLine = `Otwarte okna: ${snap.windowsCount}${snap.activeWindow?.title ? ` · aktywne: „${snap.activeWindow.title}”` : ""}.`;
    }
  }
  const backend = (r as { backend?: string }).backend;
  return [
    `[SUCCESS][desktop-local] Monitory (${mons.length})${backend ? ` [${backend}]` : ""}:`,
    ...lines,
    wsLine,
    winLine,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Układ wielu okien jednym poleceniem (side_by_side, grid, columns, rows, cascade, focus, spread_monitors). */
export async function arrangeWindowsOnPc(payload: { layout: DesktopWindowLayout; queries: string[]; monitor?: number }): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  const queries = (payload.queries || []).map((q) => String(q || "").trim()).filter(Boolean);
  if (!queries.length) return "[FAILED][desktop-local] Podaj okna do ułożenia, np. queries: ['firefox', 'terminal'].";
  if (!d.pilotArrangeWindows) {
    return "[UNAVAILABLE][desktop-local] Układanie wielu okien wymaga JARVIS Desktop 6.3.2+ (zaktualizuj aplikację).";
  }
  const r = await d
    .pilotArrangeWindows({ layout: payload.layout, queries, monitor: payload.monitor })
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  const rObj = r as {
    ok?: boolean;
    status?: string;
    arranged?: number;
    verified?: number;
    total?: number;
    results?: Array<{ query: string; ok: boolean; status?: string; verified?: boolean; backend?: string; error?: string; detail?: string }>;
    detail?: string;
    error?: string;
  };
  const st = rObj.status || (rObj.ok ? "UNVERIFIED" : "FAILED");
  const rows = (rObj.results || []).map(
    (x) =>
      `• ${x.query}: ${x.ok ? (x.verified ? "✅ zweryfikowano" : "⚠ wysłano (bez pełnej weryfikacji)") : `❌ ${x.detail || formatPilotError(x.error)}`}${x.backend ? ` [${x.backend}]` : ""}`,
  );
  if (!rObj.ok && !rows.length) return `[${st}][desktop-local] ${rObj.detail || formatPilotError(rObj.error)}`;
  return [
    `[${st}][desktop-local] Układ „${payload.layout}”: ułożono ${rObj.arranged ?? 0}/${rObj.total ?? queries.length} okien (zweryfikowano: ${rObj.verified ?? 0}).`,
    ...rows,
  ].join("\n");
}

export async function switchWorkspaceOnPc(target: number | "next" | "prev"): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;
  if (!d.pilotSwitchWorkspace) {
    return "[UNAVAILABLE][desktop-local] Przełączanie obszarów roboczych wymaga aktualnego mostka OMNI-PILOT.";
  }
  const r = await d
    .pilotSwitchWorkspace({ target })
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  const rObj = r as { ok?: boolean; status?: string; backend?: string; workspace?: number; verified?: boolean; detail?: string; error?: string };
  if (rObj.ok) {
    const st = rObj.status || (rObj.verified ? "SUCCESS" : "UNVERIFIED");
    return `[${st}][desktop-local] Aktywny obszar roboczy: #${(rObj.workspace ?? 0) + 1}${rObj.backend ? ` [${rObj.backend}]` : ""}.`;
  }
  const st = rObj.status || "UNAVAILABLE";
  return `[${st}][desktop-local] ${rObj.detail || formatPilotError(rObj.error)}`;
}

export async function inspectDesktopScreenOnPc(includeUiTree = true): Promise<string> {
  const d = desktop();
  if (!d) return NOT_DESKTOP;

  let shotErr = "";
  let shotInfo: DetailedScreenshot | null = null;
  if (d.screenshotDetailed) {
    const raw = await d.screenshotDetailed().catch((e) => ({ ok: false as const, error: String(e) }));
    if (raw.ok && "data" in raw && raw.data) {
      shotInfo = {
        data: raw.data,
        mediaType: raw.mediaType || "image/png",
        width: raw.width || 1440,
        height: raw.height || 810,
        screenWidth: raw.screenWidth || 1920,
        screenHeight: raw.screenHeight || 1080,
        cursorX: raw.cursorX ?? 0,
        cursorY: raw.cursorY ?? 0,
      };
    } else {
      shotErr = String((raw as { error?: string }).error || "");
    }
  } else {
    const fb = await d.screenshot().catch((e) => `err:${e}`);
    if (fb && !fb.startsWith("err")) {
      shotInfo = { data: fb, mediaType: "image/png", width: 1600, height: 900, screenWidth: 1920, screenHeight: 1080, cursorX: 0, cursorY: 0 };
    } else {
      shotErr = String(fb || "");
    }
  }

  const wins = await listWindowsOnPc();
  const active = await activeWindowOnPc();
  let uiSnippet = "";
  if (includeUiTree && d.pilotUiTree) {
    const tree = await queryUiTreeOnPc(25);
    if (tree.ok && tree.nodes.length > 0) {
      uiSnippet = `Elementy UI (${tree.nodes.length}): ${tree.nodes.slice(0, 10).map((n) => `[${n.role}] ${n.name}`).join(", ")}`;
    }
  }

  if (shotInfo) {
    const parts = [
      `[SUCCESS][desktop-local] Przechwycono aktualny pulpit (${shotInfo.screenWidth}x${shotInfo.screenHeight}, kursor: ${shotInfo.cursorX},${shotInfo.cursorY}).`,
      active,
      wins.ok && wins.windows.length ? `Widoczne okna (${wins.windows.length}): ${wins.windows.slice(0, 6).map((w) => w.title).join(" | ")}` : "",
      uiSnippet,
    ].filter(Boolean);
    return parts.join("\n");
  }

  if (shotErr === "err:wayland-portal-permission") {
    return [
      `[PERMISSION_REQUIRED][desktop-local] Wayland: system wymaga zatwierdzenia okna XDG Desktop Portal (ScreenCast / PipeWire), aby przechwycić obraz pulpitu.`,
      wins.ok && wins.windows.length ? `Częściowy odczyt okien bez zrzutu: ${wins.windows.slice(0, 6).map((w) => w.title).join(" | ")}` : "",
      uiSnippet,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `[UNAVAILABLE][desktop-local] Nie udało się przechwycić obrazu pulpitu (${formatPilotError(shotErr)}). Kanał desktop-local (nie dotyczy ADB telefonu).`,
    wins.ok && wins.windows.length ? `Dostępne okna: ${wins.windows.slice(0, 6).map((w) => w.title).join(" | ")}` : "",
    uiSnippet,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function readClipboardOnPc(): Promise<string> {
  const d = desktop();
  if (!d?.clipboardRead) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "clipboard_read",
      summary: "Odczyt schowka systemowego wymaga aplikacji desktopowej Electron.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["clipboardRead"]>>> = await d
    .clipboardRead()
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "clipboard_read",
      summary: `Schowek (${res.backend || "desktop"}, ${res.length ?? 0} zn.)${res.containsSecret ? " [SEKRET ZREDAGOWANY]" : ""}: ${res.text || "(pusty)"}`,
      verified: true,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: "clipboard_read",
    summary: res.error || "Nie udało się odczytać schowka.",
    fixHint: res.fixHint,
    verified: false,
  });
}

export async function writeClipboardOnPc(text: string): Promise<string> {
  const d = desktop();
  if (!d?.clipboardWrite) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "clipboard_write",
      summary: "Zapis do schowka systemowego wymaga aplikacji desktopowej Electron.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["clipboardWrite"]>>> = await d
    .clipboardWrite(text)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "clipboard_write",
      summary: `Skopiowano do schowka (${res.backend || "desktop"}, ${res.length ?? text.length} zn.).`,
      verified: true,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: "clipboard_write",
    summary: res.error || "Nie udało się zapisać do schowka.",
    fixHint: res.fixHint,
    verified: false,
  });
}

export async function runTmuxOnPc(payload: {
  action: "available" | "list" | "create" | "send" | "exec_verified" | "interrupt" | "capture" | "kill";
  name?: string;
  cwd?: string;
  command?: string;
  lines?: number;
  timeoutMs?: number;
}): Promise<string> {
  const d = desktop();
  if (!d?.tmuxCommand) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: `tmux_${payload.action}`,
      summary: "Trwałe sesje tmux wymagają aplikacji desktopowej Electron.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["tmuxCommand"]>>> = await d
    .tmuxCommand(payload)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    if (payload.action === "list") {
      const list = Array.isArray(res.sessions) ? res.sessions : [];
      return formatDesktopOutcome({
        status: "SUCCESS",
        channel: "desktop-local",
        action: "tmux_list",
        summary: list.length
          ? `Sesje tmux (${list.length}): ${list.map((s) => `${s.name} (${s.windows} ok., ${s.attached ? "podłączona" : "w tle"})`).join("; ")}`
          : "Brak aktywnych sesji tmux.",
        verified: true,
      });
    }
    if (payload.action === "capture") {
      return formatDesktopOutcome({
        status: "SUCCESS",
        channel: "desktop-local",
        action: "tmux_capture",
        summary: `Wyjście sesji tmux „${res.session || payload.name}” (${res.lines ?? 80} linii)${res.redacted ? " [ZREDAGOWANO]" : ""}:\n${res.output || "(puste)"}`,
        verified: true,
      });
    }
    const isUnverified = res.status === "UNVERIFIED" || res.verified === false;
    const outputTail = payload.action === "exec_verified" && res.output ? `\n${res.output.slice(-800)}` : "";
    return formatDesktopOutcome({
      status: isUnverified ? "UNVERIFIED" : "SUCCESS",
      channel: "desktop-local",
      action: `tmux_${payload.action}`,
      summary: `${res.summary || `Wykonano tmux ${payload.action} (${res.session || res.version || "OK"}).`}${outputTail}`,
      verified: !isUnverified,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: `tmux_${payload.action}`,
    summary: `${res.error || "Błąd operacji tmux."}${res.output ? `\n${res.output.slice(-600)}` : ""}`,
    fixHint: res.fixHint,
    verified: res.verified === true,
  });
}

export async function readLocalDocOnPc(payload: {
  path: string;
  maxChars?: number;
  sheet?: string;
  maxRows?: number;
}): Promise<string> {
  const d = desktop();
  if (!d?.docRead) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "doc_read",
      summary: "Czytnik dokumentów (PDF/DOCX/XLSX) wymaga aplikacji desktopowej Electron na Linuxie.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["docRead"]>>> = await d
    .docRead(payload)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    const sheetsInfo = res.sheets?.length ? `\nArkusze: ${res.sheets.join(", ")} (aktywny: ${res.activeSheet || "?"})` : "";
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "doc_read",
      summary: `${res.detail || `Odczytano ${res.relPath}`}${sheetsInfo}\n\n${res.content || "(Dokument jest pusty)"}`,
      verified: true,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: "doc_read",
    summary: res.error || "Nie udało się odczytać dokumentu.",
    verified: false,
  });
}

export async function convertLocalDocOnPc(payload: {
  inputPath?: string;
  inputPaths?: string[];
  outputFormat?: string;
  outputDir?: string;
  outputPath?: string;
  pdfQuality?: "screen" | "ebook" | "printer" | "prepress";
}): Promise<string> {
  const d = desktop();
  if (!d?.docConvert) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "doc_convert",
      summary: "Konwerter dokumentów (LibreOffice / Ghostscript) wymaga aplikacji desktopowej Electron na Linuxie.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["docConvert"]>>> = await d
    .docConvert(payload)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "doc_convert",
      summary: res.detail || `Zapisano: ${res.outputPath || ""}`,
      verified: true,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: "doc_convert",
    summary: res.error || "Konwersja dokumentu nie powiodła się.",
    verified: false,
  });
}

export async function convertLocalMediaOnPc(payload: {
  inputPath: string;
  action?: "resize" | "compress" | "convert_image" | "extract_audio" | "trim" | "convert_media";
  outputPath?: string;
  width?: number;
  quality?: number;
  format?: string;
  startSec?: number;
  durationSec?: number;
}): Promise<string> {
  const d = desktop();
  if (!d?.mediaConvert) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "media_convert",
      summary: "Lokalne przetwarzanie mediów (ImageMagick / FFmpeg) wymaga aplikacji desktopowej Electron na Linuxie.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["mediaConvert"]>>> = await d
    .mediaConvert(payload)
    .catch((e) => ({ ok: false, status: "FAILED", error: String(e) }));
  if (res.ok) {
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "media_convert",
      summary: res.detail || `Zapisano: ${res.outputPath || ""}`,
      verified: true,
    });
  }
  return formatDesktopOutcome({
    status: res.status === "UNAVAILABLE" ? "UNAVAILABLE" : "FAILED",
    channel: "desktop-local",
    action: "media_convert",
    summary: res.error || "Konwersja multimediów nie powiodła się.",
    verified: false,
  });
}

export async function getWorkstationProfileOnPc(): Promise<string> {
  const d = desktop();
  if (!d?.workstationProfile) {
    return formatDesktopOutcome({
      status: "SUCCESS",
      channel: "desktop-local",
      action: "workstation_profile",
      summary:
        "Środowisko stacji roboczej: Dell OptiPlex 7010 (i5-3570S 4c, 8 GB RAM + ZRAM, Intel HD 2500, Ubuntu 24.04 LXQt). Uruchom aplikację desktopową Electron, aby odczytać na żywo zajętość RAM, dysku i listę narzędzi.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["workstationProfile"]>>> = await d
    .workstationProfile()
    .catch((e) => ({ ok: false, error: String(e) }));
  if (!res.ok) {
    return formatDesktopOutcome({
      status: "FAILED",
      channel: "desktop-local",
      action: "workstation_profile",
      summary: res.error || "Nie udało się pobrać profilu stacji roboczej.",
      verified: false,
    });
  }
  const toolsList = Object.entries(res.tools || {})
    .map(([k, ok]) => `${ok ? "✓" : "✗"} ${k}`)
    .join(", ");
  const ollamaTxt = res.ollama?.running
    ? res.ollama.models.length
      ? `Ollama ONLINE (${res.ollama.models.join(", ")})`
      : "Ollama ONLINE (0 pobranych modeli — polecane: ollama pull qwen2.5:3b)"
    : "Ollama zatrzymana";
  const recs = (res.recommendedOllamaModels || [])
    .map((r) => `- ${r.id} (~${r.ramGb} GB RAM): ${r.role}`)
    .join("\n");
  return formatDesktopOutcome({
    status: "SUCCESS",
    channel: "desktop-local",
    action: "workstation_profile",
    summary: [
      `Stacja robocza: ${res.cpuModel || "CPU"} (${res.cpuCores || 4} rdzenie) · RAM: ${res.ramFreeGb ?? "?"}/${res.ramTotalGb ?? 8} GB`,
      res.diskSummary ? `Dysk ($HOME): ${res.diskSummary}` : "",
      `Narzędzia lokalne: ${toolsList}`,
      `Lokalne AI: ${ollamaTxt}`,
      recs ? `Rekomendowane modele lokalne:\n${recs}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    verified: true,
  });
}

export async function getSecurityStatusOnPc(): Promise<string> {
  const d = desktop();
  if (!d?.securityStatus) {
    return formatDesktopOutcome({
      status: "UNAVAILABLE",
      channel: "desktop-local",
      action: "security_status",
      summary: "Diagnostyka bezpieczeństwa jądra i safeStorage wymaga aplikacji desktopowej Electron.",
      verified: false,
    });
  }
  const res: Awaited<ReturnType<NonNullable<JarvisDesktop["securityStatus"]>>> = await d
    .securityStatus()
    .catch((e) => ({ ok: false, error: String(e) }));
  if (!res.ok) {
    return formatDesktopOutcome({
      status: "FAILED",
      channel: "desktop-local",
      action: "security_status",
      summary: res.error || "Nie udało się odczytać stanu bezpieczeństwa.",
      verified: false,
    });
  }
  const safeLine = res.safeStorageAvailable
    ? `safeStorage: aktywne (${res.safeStorageBackend || "keyring"})`
    : `safeStorage: NIEZABEZPIECZONE (${res.safeStorageBackend || "basic_text"} — sekrety nie są szyfrowane kluczem OS!)`;
  const mitLine = res.mitigationsOff
    ? "⚠ Kernel /proc/cmdline zawiera mitigations=off — zalecenie: przywróć domyślne ochrony CPU w GRUB."
    : "Ochrona CPU (mitigations): domyślna (brak mitigations=off).";
  return formatDesktopOutcome({
    status: "SUCCESS",
    channel: "desktop-local",
    action: "security_status",
    summary: `Kernel: ${res.kernel || "?"}\n${safeLine}\n${mitLine}`,
    verified: true,
  });
}

/** Otwórz Jarvis Forge Workbench w osobnym, dedykowanym oknie Electron (lub nowej karcie w trybie przeglądarkowym). */
export async function openForgeWindowOnPc(opts?: { section?: string }): Promise<{ ok: boolean; reused?: boolean; windowState?: { maximized?: boolean; fullScreen?: boolean }; error?: string }> {
  const d = desktop();
  if (d && d.openForgeWindow) {
    try {
      return await d.openForgeWindow(opts);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open("#forge", "_blank", "noopener");
    return { ok: true, reused: false };
  }
  return { ok: false, error: "Brak obsługi osobnego okna w tym środowisku." };
}

export async function controlForgeWindowOnPc(
  action: "get_state" | "toggle_fullscreen" | "toggle_maximize" | "focus_main",
): Promise<{ ok: boolean; maximized?: boolean; fullScreen?: boolean; error?: string }> {
  const d = desktop();
  if (d && d.forgeWindowControl) {
    try {
      return await d.forgeWindowControl(action);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: false, error: "Kontrola okna Forge jest dostępna tylko w aplikacji desktopowej Electron." };
}

export interface DesktopWindowInfo {
  moduleId: string;
  title: string;
  mode: "main" | "standalone" | "module";
  isFocused: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  isFullScreen: boolean;
}

export interface CrossWindowSyncEnvelope {
  topic: string;
  payload: unknown;
  sourceId: string;
  ts: number;
}

export async function openModuleWindowOnPc(
  moduleId: string,
  opts?: { section?: string },
): Promise<{ ok: boolean; moduleId?: string; reused?: boolean; windowState?: { maximized?: boolean; fullScreen?: boolean }; error?: string }> {
  const clean = String(moduleId || "").trim();
  if (!clean) return { ok: false, error: "Brak identyfikatora modułu." };
  if (clean.toLowerCase() === "forge") return openForgeWindowOnPc(opts);
  const d = desktop();
  if (d && d.openModuleWindow) {
    try {
      return await d.openModuleWindow(clean, opts);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(`#module/${encodeURIComponent(clean)}`, "_blank", "noopener");
    return { ok: true, moduleId: clean, reused: false };
  }
  return { ok: false, error: "Osobne okna modułów są dostępne w aplikacji desktopowej Electron." };
}

export async function listModuleWindowsOnPc(): Promise<DesktopWindowInfo[]> {
  const d = desktop();
  if (d && d.listModuleWindows) {
    try {
      const rows = await d.listModuleWindows();
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }
  return [
    {
      moduleId: "main",
      title: "JARVIS · Okno główne",
      mode: "main",
      isFocused: typeof document !== "undefined" ? document.hasFocus() : true,
      isMinimized: false,
      isMaximized: false,
      isFullScreen: false,
    },
  ];
}

export async function focusModuleWindowOnPc(moduleId: string): Promise<{ ok: boolean; moduleId?: string; error?: string }> {
  const d = desktop();
  if (d && d.focusModuleWindow) {
    try {
      return await d.focusModuleWindow(moduleId);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: false, error: "Aktywacja okien jest dostępna w aplikacji desktopowej Electron." };
}

export async function closeModuleWindowOnPc(moduleId: string): Promise<{ ok: boolean; moduleId?: string; error?: string }> {
  const d = desktop();
  if (d && d.closeModuleWindow) {
    try {
      return await d.closeModuleWindow(moduleId);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: false, error: "Zamykanie okien modułów jest dostępne w aplikacji desktopowej Electron." };
}

export async function controlModuleWindowOnPc(
  moduleId: string,
  action: "get_state" | "toggle_fullscreen" | "toggle_maximize" | "minimize" | "close" | "focus_main",
): Promise<{ ok: boolean; moduleId?: string; maximized?: boolean; fullScreen?: boolean; error?: string }> {
  const d = desktop();
  if (d && d.controlModuleWindow) {
    try {
      return await d.controlModuleWindow(moduleId, action);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: false, error: "Kontrola okien jest dostępna tylko w aplikacji desktopowej Electron." };
}

export function subscribeModuleWindowsChanged(cb: (rows: DesktopWindowInfo[]) => void): () => void {
  const d = desktop();
  if (d && d.onWindowsChanged) return d.onWindowsChanged(cb);
  return () => {};
}

export async function emitCrossWindowSync(msg: CrossWindowSyncEnvelope): Promise<{ ok: boolean; delivered?: number; error?: string }> {
  const d = desktop();
  if (d && d.emitWindowSync) {
    try {
      return await d.emitWindowSync(msg);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ok: false, delivered: 0 };
}

export function subscribeCrossWindowSync(cb: (envelope: CrossWindowSyncEnvelope) => void): () => void {
  const d = desktop();
  if (d && d.onWindowSync) return d.onWindowSync(cb);
  return () => {};
}

