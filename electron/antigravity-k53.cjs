/**
 * JARVIS Antigravity K53 Engine (ASUS K53TK / AMD A6-3420M QEMU Compatibility + Embedded Runner + Laptop MCP Bridge).
 * Zero shell injection: all subprocess invocations use execFile / spawn(..., { shell: false }).
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn, execFile } = require("child_process");
const { randomUUID } = require("crypto");

const REQUIRED_AGY_FLAGS = ["pclmulqdq", "aes", "avx"];
const RECOMMENDED_DEFAULT_MEM_LIMIT = "768MiB";
const DEFAULT_MAX_SESSIONS = 2;
const DEFAULT_MIN_FREE_RAM_MB = 300;
const INSTALLER_URL = "https://antigravity.google/cli/install.sh";

function parseCpuInfo(rawCpuInfo) {
  const raw = String(rawCpuInfo || "");
  if (!raw.trim()) {
    return {
      modelName: "unknown",
      cores: 0,
      flags: [],
      missingAgyFlags: [],
      needsQemuCompat: false,
      isLegacyAmdLlano: false,
    };
  }
  const modelMatch = raw.match(/model name\s*:\s*(.+)/i);
  const modelName = modelMatch ? modelMatch[1].trim() : "unknown";
  const cores = (raw.match(/^processor\s*:/gim) || []).length || 1;
  const flagsMatch = raw.match(/^flags\s*:\s*(.+)$/im);
  const flags = flagsMatch ? flagsMatch[1].trim().split(/\s+/).filter(Boolean) : [];
  const flagSet = new Set(flags.map((f) => f.toLowerCase()));
  const missingAgyFlags = REQUIRED_AGY_FLAGS.filter((f) => !flagSet.has(f));
  const isLegacyAmdLlano = /a6-3420m|amd\s+a[468]-3\d{3}|llano|family\s+18/i.test(modelName) || /cpu family\s*:\s*18\b/i.test(raw);
  return {
    modelName,
    cores,
    flags,
    missingAgyFlags,
    needsQemuCompat: missingAgyFlags.length > 0,
    isLegacyAmdLlano,
  };
}

function parseMemInfo(rawMemInfo) {
  const raw = String(rawMemInfo || "");
  const readKb = (key) => {
    const m = raw.match(new RegExp(`^${key}:\\s*(\\d+)\\s*kB`, "im"));
    return m ? Number(m[1]) : 0;
  };
  const totalKB = readKb("MemTotal");
  const availKB = readKb("MemAvailable") || readKb("MemFree");
  const swapTotalKB = readKb("SwapTotal");
  const swapFreeKB = readKb("SwapFree");
  const totalMB = Math.round(totalKB / 1024);
  const availableMB = Math.round(availKB / 1024);
  return {
    totalMB,
    availableMB,
    swapTotalMB: Math.round(swapTotalKB / 1024),
    swapFreeMB: Math.round(swapFreeKB / 1024),
    isLowMemory4GB: totalMB > 0 && totalMB <= 4600,
  };
}

function isElfBinary(filePath, fsImpl = fs) {
  try {
    const fd = fsImpl.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(4);
      const bytes = fsImpl.readSync(fd, buf, 0, 4, 0);
      return bytes === 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46;
    } finally {
      fsImpl.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function isWrapperScript(filePath, fsImpl = fs) {
  try {
    const content = fsImpl.readFileSync(filePath, "utf8").slice(0, 512);
    return content.includes("agy-compat-wrapper") || (content.startsWith("#!") && content.includes("qemu-x86_64"));
  } catch {
    return false;
  }
}

function defaultExec(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        timeout: opts.timeoutMs || 15_000,
        env: opts.env || process.env,
        cwd: opts.cwd || process.cwd(),
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            code: typeof err.code === "number" ? err.code : 1,
            errCode: err.code || "ERR",
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || ""),
          });
          return;
        }
        resolve({ ok: true, code: 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
      },
    );
  });
}

function buildAgyEnv(baseEnv = process.env, homeDir = os.homedir(), extraEnv = {}) {
  const localBin = path.join(homeDir, ".local", "bin");
  const curPath = String(baseEnv.PATH || "/usr/local/bin:/usr/bin:/bin");
  const pathParts = curPath.split(":").filter(Boolean);
  if (!pathParts.includes(localBin)) pathParts.unshift(localBin);

  const env = {
    ...baseEnv,
    HOME: baseEnv.HOME || homeDir,
    PATH: pathParts.join(":"),
    GOMEMLIMIT: baseEnv.GOMEMLIMIT || RECOMMENDED_DEFAULT_MEM_LIMIT,
    GOGC: baseEnv.GOGC || "50",
    AGY_CLI_DISABLE_AUTO_UPDATE: "true",
    ...extraEnv,
  };

  // Preserve desktop X11/Wayland/Audio/DBus env when running GUI/laptop control MCP tools
  for (const k of ["DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "PULSE_SERVER"]) {
    if (baseEnv[k] && !env[k]) env[k] = baseEnv[k];
  }
  return env;
}

function createAntigravityK53Manager(deps = {}) {
  const fsImpl = deps.fsImpl || fs;
  const platform = deps.platform || process.platform;
  const homeDir = deps.homeDir || os.homedir();
  const baseEnv = deps.env || process.env;
  const execFn = deps.execFn || defaultExec;
  const spawnFn = deps.spawnFn || spawn;
  const rootDir = deps.rootDir || path.resolve(__dirname, "..");
  const resourcesDir = deps.resourcesDir || (typeof process.resourcesPath === "string" ? process.resourcesPath : rootDir);
  const onOutput = typeof deps.onOutput === "function" ? deps.onOutput : () => {};
  const onExit = typeof deps.onExit === "function" ? deps.onExit : () => {};

  const activeTasks = new Map();

  function getPaths() {
    const localBinDir = path.join(homeDir, ".local", "bin");
    const geminiConfigDir = path.join(homeDir, ".gemini", "config");
    const agyCliDir = path.join(homeDir, ".gemini", "antigravity-cli");
    return {
      localBinDir,
      defaultAgyPath: path.join(localBinDir, "agy"),
      defaultRealPath: path.join(localBinDir, "agy.real"),
      mcpConfigPath: path.join(geminiConfigDir, "mcp_config.json"),
      settingsPath: path.join(agyCliDir, "settings.json"),
      systemdServicePath: path.join(homeDir, ".config", "systemd", "user", "antigravity-cli-daemon.service"),
    };
  }

  function resolveBundledScript(relPath) {
    const cands = [
      path.join(resourcesDir, relPath),
      path.join(resourcesDir, "scripts", path.basename(relPath)),
      path.join(rootDir, relPath),
      path.join(rootDir, "scripts", path.basename(relPath)),
    ];
    for (const c of cands) {
      if (fsImpl.existsSync(c)) return c;
    }
    return cands[0];
  }

  function resolveExecutableInPath(name) {
    const pathDirs = [
      path.join(homeDir, ".local", "bin"),
      path.join(homeDir, ".k53-antigravity", "bin"),
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
      ...String(baseEnv.PATH || "").split(":").filter(Boolean),
    ];
    const seen = new Set();
    for (const dir of pathDirs) {
      if (!dir || seen.has(dir)) continue;
      seen.add(dir);
      const full = path.join(dir, name);
      try {
        const st = fsImpl.statSync(full);
        if (st.isFile() && (st.mode & 0o111 || platform === "win32")) {
          return full;
        }
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  function findQemuBinary() {
    return resolveExecutableInPath("qemu-x86_64") || resolveExecutableInPath("qemu-x86_64-static");
  }

  function inspectAgyInstall() {
    const paths = getPaths();
    const agyPath = resolveExecutableInPath("agy");
    let agyRealPath = agyPath ? path.join(path.dirname(agyPath), "agy.real") : paths.defaultRealPath;
    if (!fsImpl.existsSync(agyRealPath)) {
      const fromPath = resolveExecutableInPath("agy.real");
      if (fromPath) agyRealPath = fromPath;
    }
    const hasAgy = Boolean(agyPath && fsImpl.existsSync(agyPath));
    const hasReal = Boolean(agyRealPath && fsImpl.existsSync(agyRealPath));
    const elf = hasAgy ? isElfBinary(agyPath, fsImpl) : false;
    const wrapped = hasAgy ? isWrapperScript(agyPath, fsImpl) : false;
    return {
      installed: hasAgy || hasReal,
      agyPath,
      agyRealPath: hasReal ? agyRealPath : null,
      isElf: elf,
      wrapped,
      needsWrap: Boolean(hasAgy && elf && !wrapped),
    };
  }

  function readHardwareSnapshot() {
    if (platform !== "linux") {
      return {
        cpu: {
          modelName: os.cpus()?.[0]?.model || platform,
          cores: os.cpus()?.length || 1,
          flags: [],
          missingAgyFlags: [],
          needsQemuCompat: false,
          isLegacyAmdLlano: false,
        },
        memory: {
          totalMB: Math.round(os.totalmem() / (1024 * 1024)),
          availableMB: Math.round(os.freemem() / (1024 * 1024)),
          swapTotalMB: 0,
          swapFreeMB: 0,
          isLowMemory4GB: os.totalmem() <= 4600 * 1024 * 1024,
        },
      };
    }
    let cpuRaw = typeof deps.procCpuInfo === "string" ? deps.procCpuInfo : "";
    if (!cpuRaw) {
      try { cpuRaw = fsImpl.readFileSync("/proc/cpuinfo", "utf8"); } catch { /* ignore */ }
    }
    let memRaw = typeof deps.procMemInfo === "string" ? deps.procMemInfo : "";
    if (!memRaw) {
      try { memRaw = fsImpl.readFileSync("/proc/meminfo", "utf8"); } catch { /* ignore */ }
    }
    return {
      cpu: parseCpuInfo(cpuRaw),
      memory: parseMemInfo(memRaw),
    };
  }

  function inspectMcpAndSettings() {
    const paths = getPaths();
    const mcpServerPath = resolveBundledScript("scripts/laptop-mcp-server.mjs");
    let mcpConfigured = false;
    let mcpCommand = null;
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(paths.mcpConfigPath, "utf8"));
      const entry = parsed?.mcpServers?.["jarvis-laptop"];
      if (entry && typeof entry === "object" && entry.disabled !== true) {
        mcpConfigured = true;
        mcpCommand = { command: entry.command, args: entry.args };
      }
    } catch {
      /* not configured yet */
    }
    let allowNonWorkspaceAccess = false;
    let runningLightSpeed = "unknown";
    try {
      const s = JSON.parse(fsImpl.readFileSync(paths.settingsPath, "utf8"));
      allowNonWorkspaceAccess = s.allowNonWorkspaceAccess === true;
      runningLightSpeed = typeof s.runningLightSpeed === "string" ? s.runningLightSpeed : "unknown";
    } catch {
      /* no settings yet */
    }
    let systemdServiceInstalled = false;
    let systemdUnitPatched = false;
    try {
      if (fsImpl.existsSync(paths.systemdServicePath)) {
        systemdServiceInstalled = true;
        const unit = fsImpl.readFileSync(paths.systemdServicePath, "utf8");
        systemdUnitPatched = unit.includes("AGY_CLI_DISABLE_AUTO_UPDATE=true") && !/ExecStart=.*agy\.real/.test(unit);
      }
    } catch {
      /* ignore */
    }
    return {
      mcpConfigured,
      mcpServerPath,
      mcpServerExists: fsImpl.existsSync(mcpServerPath),
      mcpCommand,
      allowNonWorkspaceAccess,
      runningLightSpeed,
      systemdServiceInstalled,
      systemdUnitPatched,
    };
  }

  function getStatus() {
    const hw = readHardwareSnapshot();
    const agy = inspectAgyInstall();
    const qemuPath = findQemuBinary();
    const mcp = inspectMcpAndSettings();
    const wrapperScriptPath = resolveBundledScript("scripts/agy-compat-wrapper.sh");

    const k53Ready =
      agy.installed &&
      (!hw.cpu.needsQemuCompat || (agy.wrapped && Boolean(qemuPath)));

    const issues = [];
    if (!agy.installed) issues.push("Brak zainstalowanego CLI Google Antigravity (`agy`).");
    if (hw.cpu.needsQemuCompat && !qemuPath) issues.push("Brak `qemu-x86_64` (`sudo apt-get install -y qemu-user`) — CPU wymaga emulacji SSE4.2/AES/AVX/PCLMULQDQ.");
    if (hw.cpu.needsQemuCompat && agy.installed && !agy.wrapped) issues.push("Binarka `agy` jest surowym ELF bez wrappera QEMU K53 (grozi natychmiastowym SIGILL).");
    if (!mcp.mcpConfigured) issues.push("Sterowanie laptopem MCP (`jarvis-laptop`) nie jest jeszcze podpięte pod Antigravity.");

    return {
      ok: true,
      platform,
      supported: platform === "linux",
      k53Ready,
      canControlLaptop: Boolean(k53Ready && mcp.mcpConfigured && mcp.mcpServerExists),
      hardware: hw.cpu,
      memory: hw.memory,
      qemuPath,
      wrapperScriptPath,
      wrapperScriptExists: fsImpl.existsSync(wrapperScriptPath),
      agy,
      mcp,
      activeTasks: Array.from(activeTasks.values()).map((t) => ({
        id: t.id,
        prompt: t.prompt.slice(0, 120),
        cwd: t.cwd,
        startedAt: t.startedAt,
        pid: t.child?.pid || null,
      })),
      issues,
    };
  }

  function ensureWrapper() {
    const paths = getPaths();
    const bundledWrapper = resolveBundledScript("scripts/agy-compat-wrapper.sh");
    if (!fsImpl.existsSync(bundledWrapper)) {
      return { ok: false, error: `Brak pliku wrappera: ${bundledWrapper}` };
    }
    try { fsImpl.chmodSync(bundledWrapper, 0o755); } catch { /* ignore */ }

    const agy = inspectAgyInstall();
    if (!agy.installed) {
      return { ok: false, action: "missing-binary", error: "Nie znaleziono binarki `agy`." };
    }

    const targetDir = path.dirname(agy.agyPath || agy.agyRealPath || paths.defaultAgyPath);
    const agyBin = path.join(targetDir, "agy");
    const realBin = path.join(targetDir, "agy.real");

    if (fsImpl.existsSync(agyBin) && isElfBinary(agyBin, fsImpl)) {
      if (fsImpl.existsSync(realBin)) {
        const bak = `${realBin}.bak.${Date.now()}`;
        fsImpl.renameSync(realBin, bak);
      }
      fsImpl.renameSync(agyBin, realBin);
    }

    if (!fsImpl.existsSync(realBin)) {
      return { ok: false, error: `Nie znaleziono docelowej binarki ${realBin}` };
    }
    try { fsImpl.chmodSync(realBin, 0o755); } catch { /* ignore */ }

    const shim = [
      "#!/usr/bin/env bash",
      "# Zarządzane przez JARVIS Antigravity K53",
      `export AGY_REAL_BIN="${realBin}"`,
      `exec "${bundledWrapper}" "$@"`,
      "",
    ].join("\n");
    fsImpl.writeFileSync(agyBin, shim, { mode: 0o755 });
    try { fsImpl.chmodSync(agyBin, 0o755); } catch { /* ignore */ }

    // Patch user systemd daemon unit if present
    let patchedSystemd = false;
    if (fsImpl.existsSync(paths.systemdServicePath)) {
      let unit = fsImpl.readFileSync(paths.systemdServicePath, "utf8");
      const orig = unit;
      unit = unit.replace(/ExecStart=(.*\/)?agy\.real\b/g, `ExecStart=${agyBin}`);
      if (!unit.includes("AGY_CLI_DISABLE_AUTO_UPDATE=")) {
        unit = unit.replace(/\[Service\]\r?\n/, `[Service]\nEnvironment=AGY_CLI_DISABLE_AUTO_UPDATE=true\nEnvironment=GOMEMLIMIT=${RECOMMENDED_DEFAULT_MEM_LIMIT}\nEnvironment=GOGC=50\n`);
      }
      if (unit !== orig) {
        fsImpl.writeFileSync(paths.systemdServicePath, unit, "utf8");
        patchedSystemd = true;
      }
    }

    return { ok: true, agyBin, realBin, wrapper: bundledWrapper, patchedSystemd };
  }

  function resolveNodeBinary() {
    const nodeFromPath = resolveExecutableInPath("node");
    if (nodeFromPath) return { command: nodeFromPath, extraEnv: {} };
    // Packaged Electron fallback: Electron binary runs pure Node when ELECTRON_RUN_AS_NODE=1
    return { command: process.execPath, extraEnv: { ELECTRON_RUN_AS_NODE: "1" } };
  }

  function configureLaptopMcp(opts = {}) {
    const enabled = opts.enabled !== false;
    const allowPower = opts.allowPower === true;
    const paths = getPaths();
    const mcpServerPath = resolveBundledScript("scripts/laptop-mcp-server.mjs");

    if (!fsImpl.existsSync(mcpServerPath)) {
      return { ok: false, error: `Brak serwera MCP: ${mcpServerPath}` };
    }

    fsImpl.mkdirSync(path.dirname(paths.mcpConfigPath), { recursive: true });
    let cfg = {};
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(paths.mcpConfigPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) cfg = parsed;
    } catch {
      /* fresh file */
    }
    if (!cfg.mcpServers || typeof cfg.mcpServers !== "object" || Array.isArray(cfg.mcpServers)) {
      cfg.mcpServers = {};
    }

    if (enabled) {
      const nodeExec = resolveNodeBinary();
      const mcpEnv = {
        ...nodeExec.extraEnv,
        ...(baseEnv.DISPLAY ? { DISPLAY: baseEnv.DISPLAY } : {}),
        ...(baseEnv.XAUTHORITY ? { XAUTHORITY: baseEnv.XAUTHORITY } : {}),
        ...(baseEnv.WAYLAND_DISPLAY ? { WAYLAND_DISPLAY: baseEnv.WAYLAND_DISPLAY } : {}),
        ...(baseEnv.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: baseEnv.XDG_RUNTIME_DIR } : {}),
        ...(baseEnv.DBUS_SESSION_BUS_ADDRESS ? { DBUS_SESSION_BUS_ADDRESS: baseEnv.DBUS_SESSION_BUS_ADDRESS } : {}),
        ...(baseEnv.PULSE_SERVER ? { PULSE_SERVER: baseEnv.PULSE_SERVER } : {}),
        ...(allowPower ? { JARVIS_MCP_ALLOW_POWER: "1" } : {}),
      };
      cfg.mcpServers["jarvis-laptop"] = {
        command: nodeExec.command,
        args: [mcpServerPath],
        env: mcpEnv,
        timeout: 60000,
      };
    } else {
      delete cfg.mcpServers["jarvis-laptop"];
    }

    fsImpl.writeFileSync(paths.mcpConfigPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

    // Ensure Antigravity CLI settings keep laptop/workspace & light K53 mode enabled
    fsImpl.mkdirSync(path.dirname(paths.settingsPath), { recursive: true });
    let agySettings = {};
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(paths.settingsPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) agySettings = parsed;
    } catch {
      /* fresh */
    }
    agySettings.runningLightSpeed = "off";
    agySettings.allowNonWorkspaceAccess = true;
    fsImpl.writeFileSync(paths.settingsPath, `${JSON.stringify(agySettings, null, 2)}\n`, "utf8");

    return {
      ok: true,
      enabled,
      mcpConfigPath: paths.mcpConfigPath,
      settingsPath: paths.settingsPath,
      mcpServerPath,
    };
  }

  async function installOrRepair(opts = {}) {
    if (platform !== "linux") {
      return { ok: false, error: "Obsługa QEMU K53 dla Antigravity jest przeznaczona dla systemu Linux (Ubuntu / Debian)." };
    }

    const actions = [];
    const paths = getPaths();
    fsImpl.mkdirSync(paths.localBinDir, { recursive: true });

    let qemuPath = findQemuBinary();
    if (!qemuPath && opts.installQemu !== false) {
      // Try non-interactive pkexec/sudo first; do not hang on password prompt
      const sudoRes = await execFn("sudo", ["-n", "apt-get", "install", "-y", "qemu-user"], { timeoutMs: 90_000 });
      if (sudoRes.ok) {
        actions.push("Zainstalowano pakiet qemu-user.");
        qemuPath = findQemuBinary();
      }
    }

    let agy = inspectAgyInstall();
    if (!agy.installed && opts.installCli !== false) {
      // Download official installer script to temp file and run via bash (no shell piping injection)
      const tmpScript = path.join(os.tmpdir(), `jarvis-agy-install-${Date.now()}.sh`);
      const dl = await execFn("curl", ["-fsSL", "--max-time", "30", "-o", tmpScript, INSTALLER_URL], { timeoutMs: 35_000 });
      if (dl.ok) {
        try {
          fsImpl.chmodSync(tmpScript, 0o700);
          const inst = await execFn("bash", [tmpScript], {
            timeoutMs: 120_000,
            env: buildAgyEnv(baseEnv, homeDir),
          });
          if (inst.ok) {
            actions.push("Pobrano i zainstalowano Google Antigravity CLI (`agy`).");
          } else {
            actions.push(`Instalator CLI zwrócił błąd: ${(inst.stderr || inst.stdout || "").slice(0, 220)}`);
          }
        } finally {
          try { fsImpl.unlinkSync(tmpScript); } catch { /* ignore */ }
        }
        agy = inspectAgyInstall();
      } else {
        actions.push(`Nie udało się pobrać instalatora Antigravity CLI (${dl.stderr || dl.errCode}).`);
      }
    }

    let wrapRes = null;
    if (agy.installed) {
      wrapRes = ensureWrapper();
      if (wrapRes.ok) {
        actions.push(`Zabezpieczono binarkę Antigravity wrapperem QEMU (${wrapRes.agyBin} -> ${wrapRes.realBin}).`);
      } else {
        actions.push(`Nie udało się nałożyć wrappera K53: ${wrapRes.error}`);
      }
    }

    let mcpRes = null;
    if (opts.enableLaptopControl !== false) {
      mcpRes = configureLaptopMcp({ enabled: true, allowPower: opts.allowPower === true });
      if (mcpRes.ok) {
        actions.push("Podpięto serwer MCP `jarvis-laptop` do Antigravity (~/.gemini/config/mcp_config.json).");
      } else {
        actions.push(`Błąd konfiguracji MCP: ${mcpRes.error}`);
      }
    }

    const status = getStatus();
    return {
      ok: Boolean(status.k53Ready || (wrapRes && wrapRes.ok) || (mcpRes && mcpRes.ok)),
      actions,
      status,
      manualHint: !status.qemuPath
        ? "Uruchom w terminalu: sudo apt-get update && sudo apt-get install -y qemu-user"
        : !status.agy.installed
          ? `Uruchom w terminalu: curl -fsSL ${INSTALLER_URL} | bash && ponownie kliknij Napraw w JARVIS`
          : undefined,
    };
  }

  function checkConcurrencyGuard(opts = {}) {
    if (opts.skipGuard) return { ok: true, reason: "Guard pominięty" };
    const maxSessions = Number(opts.maxSessions) || DEFAULT_MAX_SESSIONS;
    const minFreeRamMB = Number(opts.minFreeRamMB) || DEFAULT_MIN_FREE_RAM_MB;
    const hw = readHardwareSnapshot();
    const activeCount = activeTasks.size;

    if (activeCount >= maxSessions) {
      return {
        ok: false,
        code: "MAX_SESSIONS",
        reason: `Limit ${maxSessions} równoległych sesji Antigravity na 4 GB RAM osiągnięty (aktywne: ${activeCount}).`,
      };
    }
    if (hw.memory.totalMB > 0 && hw.memory.availableMB < minFreeRamMB) {
      return {
        ok: false,
        code: "LOW_MEMORY",
        reason: `Zbyt mało wolnego RAM dla bezpiecznego startu Antigravity (${hw.memory.availableMB} MB < ${minFreeRamMB} MB).`,
      };
    }
    return { ok: true, availableMB: hw.memory.availableMB, activeCount };
  }

  async function runTask(opts = {}) {
    if (platform !== "linux") {
      return { ok: false, error: "Uruchamianie Antigravity K53 działa w trybie Linux Desktop." };
    }
    const prompt = String(opts.prompt || "").trim();
    const customArgs = Array.isArray(opts.args) ? opts.args.map(String) : null;
    if (!prompt && (!customArgs || customArgs.length === 0)) {
      return { ok: false, error: "Podaj polecenie (prompt) lub argumenty dla Antigravity." };
    }

    const status = getStatus();
    if (!status.agy.installed || !status.agy.agyPath) {
      return { ok: false, code: "AGY_NOT_INSTALLED", error: "Google Antigravity CLI nie jest zainstalowany. Użyj Setup / Napraw K53." };
    }
    if (status.hardware.needsQemuCompat && !status.qemuPath) {
      return { ok: false, code: "QEMU_MISSING", error: "Procesor wymaga `qemu-x86_64` (pakiet `qemu-user`), aby uniknąć SIGILL." };
    }
    if (status.hardware.needsQemuCompat && !status.agy.wrapped) {
      const wrappedNow = ensureWrapper();
      if (!wrappedNow.ok) {
        return { ok: false, code: "WRAPPER_FAILED", error: wrappedNow.error || "Nie udało się zabezpieczyć binarki `agy` wrapperem QEMU." };
      }
    }

    const guard = checkConcurrencyGuard(opts);
    if (!guard.ok) {
      return { ok: false, code: guard.code, error: guard.reason };
    }

    const cwd = opts.cwd && fsImpl.existsSync(String(opts.cwd)) ? String(opts.cwd) : homeDir;
    const args = customArgs && customArgs.length > 0 ? customArgs : ["-p", prompt];
    if (opts.model && typeof opts.model === "string" && opts.model.trim() && !args.includes("--model")) {
      args.push("--model", opts.model.trim());
    }

    const env = buildAgyEnv(baseEnv, homeDir);
    const taskId = `agy-${randomUUID().slice(0, 8)}`;
    const timeoutMs = Math.max(5_000, Math.min(30 * 60_000, Number(opts.timeoutMs) || 5 * 60_000));

    return await new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;

      const child = spawnFn(status.agy.agyPath, args, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const taskRecord = {
        id: taskId,
        prompt: prompt || args.join(" "),
        cwd,
        startedAt: Date.now(),
        child,
        timedOut: false,
        stopped: false,
      };
      activeTasks.set(taskId, taskRecord);

      const timer = setTimeout(() => {
        taskRecord.timedOut = true;
        try { child.kill("SIGTERM"); } catch { /* ignore */ }
        setTimeout(() => {
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
        }, 2500);
      }, timeoutMs);

      if (child.stdout) {
        child.stdout.on("data", (buf) => {
          const text = String(buf || "");
          stdout = (stdout + text).slice(-64_000);
          onOutput({ taskId, stream: "stdout", chunk: text });
        });
      }
      if (child.stderr) {
        child.stderr.on("data", (buf) => {
          const text = String(buf || "");
          stderr = (stderr + text).slice(-32_000);
          onOutput({ taskId, stream: "stderr", chunk: text });
        });
      }

      const finish = (code, signal, spawnErr) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeTasks.delete(taskId);
        const exitPayload = {
          ok: code === 0 && !spawnErr && !taskRecord.timedOut && !taskRecord.stopped,
          taskId,
          code: code ?? -1,
          signal: signal || null,
          timedOut: taskRecord.timedOut,
          stopped: taskRecord.stopped,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          error: spawnErr ? (spawnErr.message || String(spawnErr)) : taskRecord.timedOut ? "Przekroczono limit czasu zadania." : taskRecord.stopped ? "Zatrzymano przez użytkownika." : undefined,
        };
        onExit(exitPayload);
        resolve(exitPayload);
      };

      child.on("error", (err) => finish(-1, null, err));
      child.on("close", (code, signal) => finish(code, signal, null));
    });
  }

  function stopTask(taskId) {
    if (taskId) {
      const t = activeTasks.get(taskId);
      if (!t) return { ok: false, error: "Zadanie nie jest już aktywne." };
      t.stopped = true;
      try { t.child.kill("SIGTERM"); } catch { /* ignore */ }
      setTimeout(() => {
        try { t.child.kill("SIGKILL"); } catch { /* ignore */ }
      }, 2000);
      return { ok: true, stopped: 1 };
    }
    let count = 0;
    for (const t of activeTasks.values()) {
      t.stopped = true;
      count += 1;
      try { t.child.kill("SIGTERM"); } catch { /* ignore */ }
    }
    return { ok: true, stopped: count };
  }

  return {
    getStatus,
    ensureWrapper,
    configureLaptopMcp,
    installOrRepair,
    checkConcurrencyGuard,
    runTask,
    stopTask,
    buildAgyEnv: (extra) => buildAgyEnv(baseEnv, homeDir, extra),
  };
}

module.exports = {
  parseCpuInfo,
  parseMemInfo,
  isElfBinary,
  isWrapperScript,
  buildAgyEnv,
  createAntigravityK53Manager,
  REQUIRED_AGY_FLAGS,
};
