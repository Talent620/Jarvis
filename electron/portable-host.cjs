// JARVIS Omni-Owner v3 — synchroniczna warstwa przenośna procesu głównego (przed app.whenReady()).
// Ustala JARVIS_PORTABLE_ROOT (znacznik .jarvis-portable-root), identyfikator hosta i rozdziela
// katalogi Electrona `userData` oraz `sessionData` per host (izolacja SingletonLock, GPUCache, ciasteczek).
// Stan renderera (Local Storage + IndexedDB) wędruje między hostami przez kopię z najnowszego hosta.
// Zero powłoki, zero usuwania cudzych blokad Singleton*.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const nodeCrypto = require("node:crypto");

const MARKER_FILE = ".jarvis-portable-root";
// Wpisy sesji Chromium, które wędrują z właścicielem (stan renderera).
const SESSION_ROAMING = ["Local Storage", "IndexedDB"];
// Wpisy Chromium pozostające lokalnie na danym hoście (blokady, cache GPU, ciasteczka, stan sieci).
const PER_HOST_ONLY = new Set([
  "Local Storage",
  "IndexedDB",
  "Cookies",
  "Cookies-journal",
  "Network Persistent State",
  "TransportSecurity",
  "Trust Tokens",
  "Trust Tokens-journal",
  "Service Worker",
  "Session Storage",
  "Shared Dictionary",
  "SharedStorage",
  "WebStorage",
  "Dictionaries",
  "Preferences",
  "Local State",
  "crash-shield.log",
  "crash-shield.log.1",
]);
const NEVER_COPY = new Set([
  "SingletonLock",
  "SingletonCookie",
  "SingletonSocket",
  "GPUCache",
  "Cache",
  "Code Cache",
  "DawnCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "ShaderCache",
  "GrShaderCache",
  "Crashpad",
  "blob_storage",
  "lockfile",
]);

function readMachineId() {
  for (const p of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
    try {
      const v = fs.readFileSync(p, "utf8").trim();
      if (v) return v;
    } catch {
      /* brak pliku — próbujemy dalej */
    }
  }
  return "unknown-machine";
}

/** Ten sam algorytm co portable/core/paths.mjs → computeHostId (kontrakt P0). */
function computeHostIdSync(opts = {}) {
  const machineId = String(opts.machineId || readMachineId()).trim();
  const hostname = String(opts.hostname || os.hostname()).trim().toLowerCase();
  return nodeCrypto.createHash("sha256").update(`${machineId}|${hostname}`).digest("hex").slice(0, 16);
}

function hasMarker(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, MARKER_FILE), "utf8");
    const parsed = JSON.parse(raw);
    return Boolean(parsed && parsed.v === 1);
  } catch {
    return false;
  }
}

/** Kolejność: env JARVIS_PORTABLE_ROOT → przodkowie katalogu aplikacji (4 poziomy) → ~/JARVIS_PORTABLE. */
function resolvePortableRootSync(opts = {}) {
  const env = opts.env || process.env;
  const fromEnv = env.JARVIS_PORTABLE_ROOT ? path.resolve(String(env.JARVIS_PORTABLE_ROOT)) : "";
  if (fromEnv && hasMarker(fromEnv)) return { root: fromEnv, source: "env" };
  let cur = path.resolve(opts.appDir || path.join(__dirname, ".."));
  for (let i = 0; i < 5; i += 1) {
    if (hasMarker(cur)) return { root: cur, source: "marker" };
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  const home = path.join(opts.homeDir || os.homedir(), "JARVIS_PORTABLE");
  if (hasMarker(home)) return { root: home, source: "home-marker" };
  return { root: "", source: "none" };
}

function newestMtime(target) {
  let newest = 0;
  const walk = (p, depth) => {
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      return;
    }
    if (st.mtimeMs > newest) newest = st.mtimeMs;
    if (st.isDirectory() && depth < 3) {
      let names = [];
      try {
        names = fs.readdirSync(p);
      } catch {
        names = [];
      }
      for (const n of names) walk(path.join(p, n), depth + 1);
    }
  };
  walk(target, 0);
  return newest;
}

function copyTree(src, dst) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (NEVER_COPY.has(name)) continue;
      copyTree(path.join(src, name), path.join(dst, name));
    }
  } else if (st.isFile()) {
    fs.copyFileSync(src, dst);
  }
}

/** Kopia „nowszy wygrywa” pojedynczego wpisu (z jedną kopią zapasową .bak). */
function syncEntryNewestWins(entry, targetDir, candidates, report) {
  const to = path.join(targetDir, entry);
  const localT = newestMtime(to);
  let best = null;
  for (const dir of candidates) {
    if (!dir || path.resolve(dir) === path.resolve(targetDir)) continue;
    const from = path.join(dir, entry);
    if (!fs.existsSync(from)) continue;
    const t = newestMtime(from);
    if (!best || t > best.t) best = { from, t, dir };
  }
  if (!best || best.t <= localT + 1000) return;
  if (fs.existsSync(to)) {
    const bak = `${to}.bak`;
    fs.rmSync(bak, { recursive: true, force: true });
    fs.renameSync(to, bak);
  }
  copyTree(best.from, to);
  report.entries.push({ entry, from: best.dir });
}

/**
 * Roaming stanu właściciela między hostami: Local Storage + IndexedDB (sessionData) oraz dane aplikacji
 * w userData (np. jarvis-live, jarvis-forge, impuls-akademia, site-os) — zawsze „nowszy wygrywa”.
 * Blokady Singleton*, GPUCache, ciasteczka i cache zostają per host.
 */
function seedRoamingState({ targetUserData, targetSessionDir, sources }) {
  const report = { entries: [] };
  const sessionCandidates = sources.map((s) => s.sessionData);
  for (const entry of SESSION_ROAMING) syncEntryNewestWins(entry, targetSessionDir, sessionCandidates, report);
  const names = new Set();
  for (const s of sources) {
    try {
      for (const n of fs.readdirSync(s.userData)) names.add(n);
    } catch {
      /* źródło niedostępne */
    }
  }
  const userCandidates = sources.map((s) => s.userData);
  for (const name of names) {
    if (NEVER_COPY.has(name) || PER_HOST_ONLY.has(name) || name.endsWith(".bak")) continue;
    syncEntryNewestWins(name, targetUserData, userCandidates, report);
  }
  return report;
}

/**
 * Przełącza Electron na katalogi per host w JARVIS_PORTABLE_ROOT. Wywoływać PRZED app.whenReady()
 * i PRZED requestSingleInstanceLock(). Gdy brak znacznika — nic nie zmienia (tryb klasyczny).
 */
function applyPortableHostPaths(app, opts = {}) {
  const env = opts.env || process.env;
  if (env.JARVIS_USER_DATA_DIR) return { active: false, reason: "test-profile" };
  const { root, source } = resolvePortableRootSync(opts);
  if (!root) return { active: false, reason: "no-marker" };
  const hostId = computeHostIdSync();
  const hostBase = path.join(root, "cache", "hosts", hostId);
  const userDataDir = path.join(hostBase, "userData");
  const sessionDataDir = path.join(hostBase, "sessionData");
  let defaultUserData = "";
  try {
    defaultUserData = app.getPath("userData");
  } catch {
    defaultUserData = "";
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(sessionDataDir, { recursive: true });

  const hostsDir = path.join(root, "cache", "hosts");
  let otherHosts = [];
  try {
    otherHosts = fs
      .readdirSync(hostsDir)
      .filter((h) => h !== hostId)
      .map((h) => ({ userData: path.join(hostsDir, h, "userData"), sessionData: path.join(hostsDir, h, "sessionData") }));
  } catch {
    otherHosts = [];
  }
  const sources = otherHosts.slice();
  if (defaultUserData && path.resolve(defaultUserData) !== path.resolve(userDataDir)) {
    sources.push({ userData: defaultUserData, sessionData: defaultUserData });
  }
  let seed = { entries: [] };
  try {
    seed = seedRoamingState({ targetUserData: userDataDir, targetSessionDir: sessionDataDir, sources });
  } catch (e) {
    seed = { entries: [], error: String(e && e.message ? e.message : e) };
  }

  app.setPath("userData", userDataDir);
  app.setPath("sessionData", sessionDataDir);
  process.env.JARVIS_PORTABLE_ROOT = root;
  process.env.JARVIS_HOST_ID = hostId;

  const info = {
    active: true,
    source,
    root,
    hostId,
    hostname: os.hostname(),
    userDataDir,
    sessionDataDir,
    seededEntries: seed.entries,
    seedError: seed.error || null,
    appliedAt: new Date().toISOString(),
  };
  try {
    const logDir = path.join(root, "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "host-paths.jsonl"), `${JSON.stringify(info)}\n`, "utf8");
  } catch {
    /* logi pomocnicze — brak zapisu nie blokuje startu */
  }
  return info;
}

/** Opcjonalny magazyn haseł systemu — wyłącznie gdy właściciel jawnie włączył (plik preferencji lub env). */
function maybeApplyPasswordStore(app, opts = {}) {
  const env = opts.env || process.env;
  let wanted = String(env.JARVIS_PASSWORD_STORE || "").trim();
  const root = env.JARVIS_PORTABLE_ROOT || "";
  if (!wanted && root) {
    try {
      const pref = JSON.parse(fs.readFileSync(path.join(root, "profile", "prefs", "password-store.json"), "utf8"));
      wanted = String(pref && pref.store ? pref.store : "");
    } catch {
      wanted = "";
    }
  }
  if (wanted === "gnome-libsecret") {
    app.commandLine.appendSwitch("password-store", "gnome-libsecret");
    return "gnome-libsecret";
  }
  return "default";
}

module.exports = {
  MARKER_FILE,
  computeHostIdSync,
  resolvePortableRootSync,
  seedRoamingState,
  applyPortableHostPaths,
  maybeApplyPasswordStore,
};
