// Launch without a shell; a spawn event proves only that a process started, not that a window opened.
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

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
  terminal: [["x-terminal-emulator"], ["qterminal"], ["kgx"], ["gnome-terminal"], ["konsole"], ["xfce4-terminal"], ["alacritty"], ["kitty"]],
  konsola: [["x-terminal-emulator"], ["qterminal"], ["kgx"], ["gnome-terminal"], ["konsole"], ["xfce4-terminal"], ["alacritty"], ["kitty"]],
  console: [["x-terminal-emulator"], ["qterminal"], ["kgx"], ["gnome-terminal"], ["konsole"]],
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

function resolveCandidates(name) {
  const raw = String(name || "").trim();
  const key = raw.toLowerCase();
  if (!raw) return { empty: true, candidates: [] };
  const entry = linuxApps[key];
  if (typeof entry === "function") return { empty: false, candidates: entry() };
  if (Array.isArray(entry)) return { empty: false, candidates: entry };
  return { empty: false, candidates: /^[\w./-]+$/.test(raw) ? [[raw]] : [] };
}

function defaultSpawnStarted(command, args) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(command, args, { detached: true, stdio: "ignore" }); }
    catch (err) { resolve({ ok: false, code: err.code || "spawn" }); return; }
    child.once("error", (err) => resolve({ ok: false, code: err.code || "spawn" }));
    child.once("spawn", () => { child.unref(); resolve({ ok: true, pid: child.pid }); });
  });
}

async function launchLinuxDetailed(name, opts = {}) {
  const { empty, candidates } = resolveCandidates(name);
  if (empty) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:empty", detail: "Podaj nazwę programu lub ścieżkę." };
  }
  if (!candidates.length) {
    return { ok: false, status: "FAILED", channel: "desktop-local", error: "err:unknown", detail: `Nieobsługiwana nazwa programu: ${String(name || "").trim()}` };
  }
  const spawner = opts.spawnStarted || defaultSpawnStarted;
  for (const [command, ...args] of candidates) {
    const result = await spawner(command, args);
    if (result.ok) {
      return {
        ok: true,
        status: "UNVERIFIED",
        channel: "desktop-local",
        command,
        args,
        pid: result.pid,
        detail: `Uruchomiono proces ${command} (samo uruchomienie procesu nie gwarantuje jeszcze widocznego okna).`,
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

module.exports = { launchLinux, launchLinuxDetailed, resolveCandidates };
