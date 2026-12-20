// Launch without a shell; verify process survival and X11 window registration after spawn.
const { execFile, spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

let buildSanitizedChildEnv = (base = process.env) => ({ ...base });
try {
  ({ buildSanitizedChildEnv } = require("./linux-system.cjs"));
} catch {
  /* fallback */
}

let resolveXdgUserDir = null;
try {
  ({ resolveXdgUserDir } = require("./linux-files.cjs"));
} catch {
  resolveXdgUserDir = null;
}

function existingHomeDir(...candidates) {
  const home = os.homedir();
  for (const rel of candidates) {
    const p = path.join(home, rel);
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return path.join(home, candidates[0] || "");
}

function getXdgFolder(kind, ...fallbacks) {
  if (typeof resolveXdgUserDir === "function") {
    return resolveXdgUserDir(kind, fallbacks);
  }
  return existingHomeDir(...fallbacks);
}

const linuxApps = {
  kalkulator: [["gnome-calculator"], ["kcalc"], ["qalculate-gtk"], ["xcalc"]],
  calculator: [["gnome-calculator"], ["kcalc"], ["qalculate-gtk"], ["xcalc"]],
  calc: [["gnome-calculator"], ["kcalc"], ["qalculate-gtk"], ["xcalc"]],
  przeglądarka: [["firefox"], ["brave-browser"], ["google-chrome"], ["chromium"]],
  przegladarka: [["firefox"], ["brave-browser"], ["google-chrome"], ["chromium"]],
  browser: [["firefox"], ["brave-browser"], ["google-chrome"], ["chromium"]],
  brave: [["brave-browser"], ["brave"]],
  chrome: [["google-chrome"], ["chromium"], ["chromium-browser"]],
  firefox: [["firefox"]],
  firefoksa: [["firefox"]],
  "mozilla firefox": [["firefox"]],
  pliki: () => [["pcmanfm-qt"], ["xdg-open", os.homedir()]],
  files: () => [["pcmanfm-qt"], ["xdg-open", os.homedir()]],
  eksplorator: () => [["pcmanfm-qt"], ["xdg-open", os.homedir()]],
  pcmanfm: () => [["pcmanfm-qt"], ["xdg-open", os.homedir()]],
  "pcmanfm-qt": () => [["pcmanfm-qt"], ["xdg-open", os.homedir()]],
  pobrane: () => [["xdg-open", getXdgFolder("DOWNLOAD", "Pobrane", "Downloads")]],
  downloads: () => [["xdg-open", getXdgFolder("DOWNLOAD", "Downloads", "Pobrane")]],
  pulpit: () => [["xdg-open", getXdgFolder("DESKTOP", "Pulpit", "Desktop")]],
  desktop: () => [["xdg-open", getXdgFolder("DESKTOP", "Desktop", "Pulpit")]],
  dokumenty: () => [["xdg-open", getXdgFolder("DOCUMENTS", "Dokumenty", "Documents")]],
  documents: () => [["xdg-open", getXdgFolder("DOCUMENTS", "Documents", "Dokumenty")]],
  jarvis: () => [["xdg-open", existingHomeDir("Jarvis-latest", "Jarvis", "Talent620/Jarvis")]],
  notatnik: [["featherpad"], ["gnome-text-editor"], ["gedit"], ["kate"], ["mousepad"], ["leafpad"], ["xed"], ["pluma"]],
  notepad: [["featherpad"], ["gnome-text-editor"], ["gedit"], ["kate"], ["mousepad"], ["leafpad"], ["xed"], ["pluma"]],
  terminal: [["x-terminal-emulator"], ["kgx"], ["qterminal"], ["gnome-terminal"], ["konsole"], ["xfce4-terminal"], ["alacritty"], ["kitty"]],
  konsola: [["x-terminal-emulator"], ["kgx"], ["qterminal"], ["gnome-terminal"], ["konsole"], ["xfce4-terminal"], ["alacritty"], ["kitty"]],
  console: [["x-terminal-emulator"], ["kgx"], ["qterminal"], ["gnome-terminal"], ["konsole"]],
  qterminal: [["qterminal"], ["x-terminal-emulator"]],
  "gnome-console": [["kgx"], ["x-terminal-emulator"], ["gnome-terminal"]],
  kgx: [["kgx"], ["x-terminal-emulator"], ["gnome-terminal"]],
  "gnome-terminal": [["gnome-terminal"], ["kgx"], ["x-terminal-emulator"]],
  code: [["code"], ["codium"]],
  vscode: [["code"], ["codium"]],
  "vs code": [["code"], ["codium"]],
  "visual studio code": [["code"], ["codium"]],
  spotify: [["spotify"], ["flatpak", "run", "com.spotify.Client"]],
  discord: [["discord"], ["flatpak", "run", "com.discordapp.Discord"]],
  telegram: [["telegram-desktop"], ["flatpak", "run", "org.telegram.desktop"]],
  ustawienia: [["lxqt-config"], ["lxqt-config-appearance"], ["gnome-control-center"], ["systemsettings"], ["xfce4-settings-manager"]],
  settings: [["lxqt-config"], ["lxqt-config-appearance"], ["gnome-control-center"], ["systemsettings"], ["xfce4-settings-manager"]],
  monitor: [["qps"], ["lxtask"], ["xfce4-taskmanager"], ["gnome-system-monitor"], ["plasma-systemmonitor"], ["ksysguard"]],
  menedzer: [["qps"], ["lxtask"], ["xfce4-taskmanager"], ["gnome-system-monitor"], ["plasma-systemmonitor"], ["ksysguard"]],
  task: [["qps"], ["lxtask"], ["xfce4-taskmanager"], ["gnome-system-monitor"], ["plasma-systemmonitor"], ["ksysguard"]],
  gimp: [["gimp"]],
  vlc: [["vlc"]],
  obsidian: [["obsidian"], ["flatpak", "run", "md.obsidian.Obsidian"]],
  writer: [["libreoffice", "--writer"]],
  word: [["libreoffice", "--writer"]],
  excel: [["libreoffice", "--calc"]],
  libreoffice: [["libreoffice"]],
  antigravity: [["antigravity"], ["x-terminal-emulator", "-e", "agy"], ["kgx", "--", "agy"], ["gnome-terminal", "--", "agy"], ["xdg-open", "https://antigravity.google/"]],
  agy: [["x-terminal-emulator", "-e", "agy"], ["kgx", "--", "agy"], ["gnome-terminal", "--", "agy"]],
};

const DESKTOP_CACHE_TTL_MS = 30_000;
const desktopEntriesCache = { ts: 0, entries: [], key: "" };

function normalizeAppLookup(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9.+_-]+/g, " ")
    .trim();
}

function tokenizeDesktopExec(rawExec) {
  const s = String(rawExec || "").trim();
  if (!s) return null;
  const tokens = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\" && quote === "\"" && i + 1 < s.length) {
        cur += s[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "\"" || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = ""; }
    } else if (ch === "\\" && i + 1 < s.length) {
      cur += s[i + 1];
      i += 1;
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  const cleaned = tokens.filter((t) => !/^%[a-zA-Z]$/.test(t));
  if (!cleaned.length) return null;
  // Jeśli linia zaczyna się od `env VAR=val cmd ...`, przekazujemy bezpiecznie `/usr/bin/env` lub `env` do spawn
  // bez wywołania powłoki, co zachowuje zmienne takie jak MOZ_X11_EGL=1.
  return cleaned;
}

function parseDesktopFileContent(raw, filePath) {
  const lines = String(raw || "").split(/\r?\n/);
  let inDesktopEntry = false;
  const fields = {};
  for (const line of lines) {
    const tr = line.trim();
    if (!tr || tr.startsWith("#")) continue;
    if (tr.startsWith("[")) {
      inDesktopEntry = tr === "[Desktop Entry]";
      continue;
    }
    if (!inDesktopEntry) continue;
    const eq = tr.indexOf("=");
    if (eq <= 0) continue;
    const k = tr.slice(0, eq).trim();
    const v = tr.slice(eq + 1).trim();
    if (!(k in fields)) fields[k] = v;
  }
  if (fields.NoDisplay === "true" || fields.Hidden === "true") return null;
  if (fields.Type && fields.Type !== "Application") return null;
  const argv = tokenizeDesktopExec(fields.Exec);
  if (!argv || !argv.length) return null;
  const name = fields["Name[pl]"] || fields.Name || "";
  const rawName = fields.Name || name;
  if (!name && !rawName) return null;
  const genericName = fields["GenericName[pl]"] || fields.GenericName || "";
  const comment = fields["Comment[pl]"] || fields.Comment || "";
  const baseId = path.basename(filePath, ".desktop");
  let displayCommand = argv[0];
  if (path.basename(argv[0]) === "env") {
    const nonEnv = argv.slice(1).find((a) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(a));
    if (nonEnv) displayCommand = nonEnv;
  }
  return {
    id: baseId,
    name: name || baseId,
    rawName: rawName || name || baseId,
    genericName,
    comment,
    argv,
    command: displayCommand,
    desktopFile: filePath,
  };
}

/**
 * Skanuj zainstalowane aplikacje (.desktop) na Linuksie z krótkim cache 30 s.
 * Wstrzykiwalne `opts.desktopDirs` i `opts.homeDir` do testów jednostkowych.
 */
function scanDesktopEntries(opts = {}) {
  const home = opts.homeDir || os.homedir();
  const fsImpl = opts.fsImpl || fs;
  const dirs = Array.isArray(opts.desktopDirs) && opts.desktopDirs.length
    ? opts.desktopDirs
    : [
        path.join(home, ".local", "share", "applications"),
        "/usr/share/applications",
        "/usr/local/share/applications",
        "/var/lib/flatpak/exports/share/applications",
        "/var/lib/snapd/desktop/applications",
      ];
  const cacheKey = dirs.join("|");
  const now = Date.now();
  if (!opts.noCache && !opts.desktopDirs && desktopEntriesCache.key === cacheKey && now - desktopEntriesCache.ts < DESKTOP_CACHE_TTL_MS) {
    return desktopEntriesCache.entries;
  }

  const seenIds = new Set();
  const entries = [];
  for (const dir of dirs) {
    let files = [];
    try {
      if (!fsImpl.existsSync(dir)) continue;
      files = fsImpl.readdirSync(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!String(f).endsWith(".desktop")) continue;
      const baseId = String(f).slice(0, -8);
      if (seenIds.has(baseId)) continue;
      const fullPath = path.join(dir, f);
      try {
        const raw = fsImpl.readFileSync(fullPath, "utf8");
        const parsed = parseDesktopFileContent(raw, fullPath);
        if (!parsed) continue;
        seenIds.add(baseId);
        entries.push(parsed);
      } catch {
        /* ignoruj pojedynczy uszkodzony plik .desktop */
      }
    }
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  if (!opts.desktopDirs) {
    desktopEntriesCache.ts = now;
    desktopEntriesCache.entries = entries;
    desktopEntriesCache.key = cacheKey;
  }
  return entries;
}

function listInstalledLinuxApps(opts = {}) {
  const entries = scanDesktopEntries(opts);
  const limit = Math.max(1, Math.min(250, Number(opts.limit) || 120));
  const query = normalizeAppLookup(opts.query || "");
  const filtered = query
    ? entries.filter((e) => {
        const hay = normalizeAppLookup(`${e.id} ${e.name} ${e.rawName} ${e.genericName} ${e.command}`);
        return hay.includes(query);
      })
    : entries;
  return {
    ok: true,
    status: "SUCCESS",
    channel: "desktop-local",
    totalCount: filtered.length,
    truncated: filtered.length > limit,
    apps: filtered.slice(0, limit).map((e) => ({
      id: e.id,
      name: e.name,
      genericName: e.genericName,
      command: e.command,
      desktopFile: e.desktopFile,
    })),
  };
}

function resolveCandidates(name, opts = {}) {
  const raw = String(name || "").trim();
  const key = raw.toLowerCase();
  if (!raw) return { empty: true, candidates: [] };
  const entry = linuxApps[key];
  if (typeof entry === "function") return { empty: false, candidates: entry() };
  if (Array.isArray(entry)) return { empty: false, candidates: entry };

  // Dynamiczne wyszukiwanie w plikach .desktop (po id, Name[pl], Name, GenericName lub podciągu)
  const normQuery = normalizeAppLookup(raw);
  if (normQuery) {
    const entries = scanDesktopEntries(opts);
    const exact = [];
    const partial = [];
    for (const de of entries) {
      const idNorm = normalizeAppLookup(de.id);
      const nameNorm = normalizeAppLookup(de.name);
      const rawNameNorm = normalizeAppLookup(de.rawName);
      const genNorm = normalizeAppLookup(de.genericName);
      if (normQuery === idNorm || normQuery === nameNorm || normQuery === rawNameNorm) {
        exact.push(de.argv);
      } else if (
        normQuery.length >= 3 &&
        (nameNorm.includes(normQuery) || rawNameNorm.includes(normQuery) || idNorm.includes(normQuery) || genNorm.includes(normQuery))
      ) {
        partial.push(de.argv);
      }
    }
    const matched = exact.length ? exact : partial;
    if (matched.length) {
      if (/^[\w./-]+$/.test(raw)) matched.push([raw]);
      return { empty: false, candidates: matched };
    }
  }

  return { empty: false, candidates: /^[\w./-]+$/.test(raw) ? [[raw]] : [] };
}

function checkPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function checkX11WindowForPidOrName(pid, commandName) {
  return new Promise((resolve) => {
    if (process.platform !== "linux" || !process.env.DISPLAY) {
      resolve({ checked: false, found: false });
      return;
    }
    execFile("wmctrl", ["-lp"], { timeout: 1500, env: buildSanitizedChildEnv() }, (err, stdout) => {
      if (err) {
        resolve({ checked: false, found: false });
        return;
      }
      const lines = String(stdout || "").split(/\r?\n/);
      const base = path.basename(String(commandName || "")).toLowerCase();
      for (const ln of lines) {
        if (!ln.trim()) continue;
        const cols = ln.trim().split(/\s+/);
        const winPid = Number(cols[2]);
        const title = cols.slice(4).join(" ").toLowerCase();
        if ((Number.isInteger(pid) && winPid === pid) || (base.length >= 3 && title.includes(base))) {
          resolve({ checked: true, found: true, windowTitle: cols.slice(4).join(" ") });
          return;
        }
      }
      resolve({ checked: true, found: false });
    });
  });
}

function defaultSpawnStarted(command, args) {
  return new Promise((resolve) => {
    let child;
    let earlyExitCode = null;
    let earlySignal = null;
    let earlyExited = false;
    try { child = spawn(command, args, { detached: true, stdio: "ignore", env: buildSanitizedChildEnv() }); }
    catch (err) { resolve({ ok: false, code: err.code || "spawn" }); return; }
    child.once("error", (err) => resolve({ ok: false, code: err.code || "spawn" }));
    child.once("exit", (code, signal) => {
      earlyExited = true;
      earlyExitCode = code;
      earlySignal = signal;
    });
    child.once("spawn", () => {
      const pid = child.pid;
      child.unref();
      setTimeout(async () => {
        const isOneShotWrapper = /^(?:xdg-open|gio)$/i.test(path.basename(command));
        if (earlyExited && (earlySignal || (earlyExitCode !== 0 && !isOneShotWrapper))) {
          resolve({ ok: false, code: earlySignal ? `signal-${earlySignal}` : `exit-${earlyExitCode}` });
          return;
        }
        const alive = checkPidAlive(pid);
        const x11 = await checkX11WindowForPidOrName(pid, command);
        const cleanEarlyExit = earlyExited && earlyExitCode === 0 && !earlySignal;
        if (!alive && !x11.found && !isOneShotWrapper && !cleanEarlyExit) {
          resolve({ ok: false, code: "exited-early" });
          return;
        }
        resolve({ ok: true, pid, alive, windowVerified: x11.found, windowTitle: x11.windowTitle || "" });
      }, 220);
    });
  });
}

async function launchLinuxDetailed(name, opts = {}) {
  const { empty, candidates } = resolveCandidates(name, opts);
  if (empty) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:empty", detail: "Podaj nazwę programu lub ścieżkę." };
  }
  if (!candidates.length) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:unknown", detail: `Nieobsługiwana nazwa programu: ${String(name || "").trim()}` };
  }
  const spawner = opts.spawnStarted || defaultSpawnStarted;
  const customSpawner = Boolean(opts.spawnStarted);
  for (const [command, ...args] of candidates) {
    const result = await spawner(command, args);
    if (result.ok) {
      const verified = Boolean(result.windowVerified);
      return {
        ok: true,
        status: customSpawner ? "UNVERIFIED" : verified ? "VERIFIED" : "RUNNING",
        verified,
        channel: "desktop-local",
        command,
        args,
        pid: result.pid,
        ...(result.windowTitle ? { windowTitle: result.windowTitle } : {}),
        detail: verified
          ? `Uruchomiono ${command} (potwierdzono okno X11: ${result.windowTitle}).`
          : customSpawner
            ? `Uruchomiono proces ${command} (samo uruchomienie procesu nie gwarantuje jeszcze widocznego okna).`
            : `Uruchomiono i potwierdzono żywy proces ${command} (PID ${result.pid}).`,
      };
    }
    if (result.code !== "ENOENT") {
      return {
        ok: false,
        status: "FAILED",
        channel: "desktop-local",
        command,
        args,
        error: `err:${result.code}`,
        detail: `Nie udało się uruchomić ${command}: ${result.code}`,
      };
    }
  }
  return {
    ok: false,
    status: "UNAVAILABLE",
    channel: "desktop-local",
    error: "err:not-found",
    detail: `Brak zainstalowanego programu (${candidates.map((c) => c[0]).join(", ")}).`,
  };
}

async function launchLinux(name, opts = {}) {
  const res = await launchLinuxDetailed(name, opts);
  return res.ok ? "ok" : (res.error || "err:not-found");
}

module.exports = {
  launchLinux,
  launchLinuxDetailed,
  resolveCandidates,
  scanDesktopEntries,
  listInstalledLinuxApps,
};
