// JARVIS Omni-Owner v3.0 — rozstrzyganie katalogu przenośnego, URI `jarvis://` i `host://`,
// identyfikator hosta, sonda punktu montowania i sonda możliwości systemu plików.
// Czyste ESM dla systemowego Node ≥ 22.5. Bez importu `electron`. Każda funkcja przyjmuje jawny `root`.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

// `node:sqlite` ładujemy przez process.getBuiltinModule — odporne na bundlery/transformery,
// oraz bezpieczne wewnątrz Electrona (Node 20), gdzie `node:sqlite` nie istnieje.
const sqliteBuiltin = typeof process.getBuiltinModule === "function" ? process.getBuiltinModule("node:sqlite") : null;
const DatabaseSync = sqliteBuiltin ? sqliteBuiltin.DatabaseSync : null;

export const MARKER_FILE = ".jarvis-portable-root";
export const MARKER_VERSION = 1;
export const LAYOUT_DIRS = Object.freeze([
  "launcher",
  "app",
  "releases",
  "profile",
  "vault",
  "tasks",
  "rollback",
  "logs",
  "cache",
]);
export const FALLBACK_DIR_NAME = ".jarvis-portable";
export const JARVIS_SCHEME = "jarvis://";
export const HOST_SCHEME = "host://";

/** Tworzy błąd z kodem (kod jest kontraktem, komunikat po polsku). */
export function portableError(code, message, extra) {
  const err = new Error(message || code);
  err.code = code;
  if (extra && typeof extra === "object") Object.assign(err, extra);
  return err;
}

/** fsync katalogu (best-effort — nie każdy FS na to pozwala). */
export function fsyncDirSync(dir) {
  let fd;
  try {
    fd = fs.openSync(dir, "r");
    fs.fsyncSync(fd);
  } catch {
    // np. Windows/FUSE — ignorujemy, rename i tak jest atomowy
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

/**
 * Zapis atomowy: plik tymczasowy w tym samym katalogu → fsync → rename → fsync katalogu.
 * Nie tworzy katalogu docelowego (ochrona przed odtworzeniem profilu po wyjęciu USB).
 */
export function atomicWriteFileSync(file, data, { mode = 0o600 } = {}) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) {
    throw portableError("TARGET_DIR_MISSING", `Katalog docelowy nie istnieje: ${dir}`);
  }
  const tmp = path.join(dir, `.${path.basename(file)}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  let fd;
  try {
    fd = fs.openSync(tmp, "wx", mode);
    const buf = Buffer.isBuffer(data) || data instanceof Uint8Array ? data : Buffer.from(String(data), "utf8");
    let off = 0;
    while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
    fsyncDirSync(dir);
  } catch (err) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw err;
  }
}

/** Czyta i waliduje marker; zwraca obiekt lub null (brak / uszkodzony). */
export function readMarker(root) {
  if (!root) return null;
  try {
    const raw = fs.readFileSync(path.join(root, MARKER_FILE), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hasMarker(root) {
  if (!root) return false;
  try {
    return fs.statSync(path.join(root, MARKER_FILE)).isFile();
  } catch {
    return false;
  }
}

/**
 * Rozstrzyganie korzenia: env.JARVIS_PORTABLE_ROOT → najbliższy przodek z markerem →
 * fallback `~/.jarvis-portable` (tylko jeśli został jawnie zainicjowany, czyli ma marker).
 */
export function detectPortableRoot({ startDir = process.cwd(), env = process.env, homeDir } = {}) {
  const fromEnv = env && typeof env.JARVIS_PORTABLE_ROOT === "string" ? env.JARVIS_PORTABLE_ROOT.trim() : "";
  if (fromEnv) {
    const root = path.resolve(fromEnv);
    return { root, source: "env", hasMarker: hasMarker(root) };
  }
  let dir = path.resolve(startDir || process.cwd());
  for (;;) {
    if (hasMarker(dir)) return { root: dir, source: "marker", hasMarker: true };
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const home = homeDir || os.homedir();
  const fallback = path.join(home, FALLBACK_DIR_NAME);
  if (hasMarker(fallback)) return { root: fallback, source: "fallback", hasMarker: true };
  return { root: null, source: "none", hasMarker: false, fallbackCandidate: fallback };
}

/** Jawna inicjalizacja katalogu przenośnego: marker JSON { v, ownerProfileId, createdAt } + układ. */
export function initPortableRoot(root, { ownerProfileId } = {}) {
  if (!root || typeof root !== "string") throw portableError("INVALID_ROOT", "Brak ścieżki katalogu przenośnego.");
  const abs = path.resolve(root);
  fs.mkdirSync(abs, { recursive: true });
  let marker = readMarker(abs);
  if (!marker) {
    const owner = typeof ownerProfileId === "string" && ownerProfileId.trim() ? ownerProfileId.trim() : crypto.randomUUID();
    marker = { v: MARKER_VERSION, ownerProfileId: owner, createdAt: new Date().toISOString() };
    atomicWriteFileSync(path.join(abs, MARKER_FILE), JSON.stringify(marker, null, 2) + "\n", { mode: 0o644 });
  }
  ensureLayout(abs);
  return { root: abs, marker };
}

/** Tworzy brakujące katalogi układu — ODMAWIA bez markera (`PORTABLE_ROOT_MISSING`). */
export function ensureLayout(root) {
  if (!root || !hasMarker(root)) {
    throw portableError(
      "PORTABLE_ROOT_MISSING",
      "Brak znacznika katalogu przenośnego — odmawiam tworzenia profilu (czy nośnik USB został wyjęty?).",
    );
  }
  const created = [];
  for (const name of LAYOUT_DIRS) {
    const dir = path.join(root, name);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: false });
      created.push(name);
    }
  }
  return { root: path.resolve(root), created, dirs: LAYOUT_DIRS.map((d) => path.join(root, d)) };
}

function realRoot(root) {
  try {
    return fs.realpathSync(root);
  } catch {
    throw portableError("PORTABLE_ROOT_MISSING", "Katalog przenośny nie istnieje.");
  }
}

function isInside(parent, child) {
  if (child === parent) return true;
  const rel = path.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Najdłuższy istniejący prefiks ścieżki → realpath (wykrywanie ucieczki przez symlink). */
function realpathOfExistingPrefix(abs) {
  let cur = abs;
  const rest = [];
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** Ścieżka absolutna w obrębie root → `jarvis://a/b/c` (segmenty kodowane). */
export function toJarvisUri(root, abs) {
  const rootReal = realRoot(root);
  const resolved = realpathOfExistingPrefix(path.resolve(String(abs || "")));
  if (!isInside(rootReal, resolved)) {
    throw portableError("PATH_TRAVERSAL_BLOCKED", "Ścieżka leży poza katalogiem przenośnym.");
  }
  const rel = path.relative(rootReal, resolved);
  if (!rel) return JARVIS_SCHEME;
  return JARVIS_SCHEME + rel.split(path.sep).map((s) => encodeURIComponent(s)).join("/");
}

function decodeSegments(rest, onInvalid) {
  let decoded;
  try {
    decoded = decodeURIComponent(rest);
  } catch {
    throw portableError(onInvalid, "Nieprawidłowe kodowanie URI.");
  }
  if (decoded.includes("\0")) throw portableError(onInvalid, "Bajt zerowy w URI.");
  return decoded;
}

/**
 * `jarvis://a/b` → ścieżka absolutna w root.
 * Blokuje `..`, ścieżki absolutne, ukośniki wsteczne i ucieczkę przez symlink (realpath musi zostać w root).
 */
export function resolveJarvisUri(root, uri) {
  if (typeof uri !== "string" || !uri.startsWith(JARVIS_SCHEME)) {
    throw portableError("INVALID_JARVIS_URI", "URI musi zaczynać się od jarvis://");
  }
  const rest = uri.slice(JARVIS_SCHEME.length).split(/[?#]/)[0];
  const decoded = decodeSegments(rest, "INVALID_JARVIS_URI");
  if (decoded.startsWith("/") || /^[A-Za-z]:/.test(decoded) || decoded.startsWith("~")) {
    throw portableError("PATH_TRAVERSAL_BLOCKED", "Ścieżki absolutne są zablokowane w jarvis://");
  }
  if (decoded.includes("\\")) {
    throw portableError("PATH_TRAVERSAL_BLOCKED", "Ukośnik wsteczny w jarvis:// jest zablokowany.");
  }
  const segments = decoded.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.some((s) => s === "..")) {
    throw portableError("PATH_TRAVERSAL_BLOCKED", "Segment '..' w jarvis:// jest zablokowany.");
  }
  const rootReal = realRoot(root);
  const joined = path.join(rootReal, ...segments);
  if (!isInside(rootReal, joined)) {
    throw portableError("PATH_TRAVERSAL_BLOCKED", "Ścieżka wychodzi poza katalog przenośny.");
  }
  const real = realpathOfExistingPrefix(joined);
  if (!isInside(rootReal, real)) {
    throw portableError("SYMLINK_ESCAPE_BLOCKED", "Dowiązanie symboliczne prowadzi poza katalog przenośny.");
  }
  return joined;
}

const HOST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Plik hosta (poza nośnikiem) → `host://<hostId>/abs/path`. */
export function hostUri(hostId, abs) {
  if (!HOST_ID_RE.test(String(hostId || ""))) throw portableError("INVALID_HOST_URI", "Nieprawidłowy identyfikator hosta.");
  const p = String(abs || "");
  if (!path.isAbsolute(p)) throw portableError("INVALID_HOST_URI", "host:// wymaga ścieżki absolutnej.");
  const norm = path.resolve(p);
  const segs = norm.split(path.sep).filter(Boolean).map((s) => encodeURIComponent(s));
  return `${HOST_SCHEME}${hostId}/${segs.join("/")}`;
}

export function parseHostUri(uri) {
  if (typeof uri !== "string" || !uri.startsWith(HOST_SCHEME)) {
    throw portableError("INVALID_HOST_URI", "URI musi zaczynać się od host://");
  }
  const rest = uri.slice(HOST_SCHEME.length);
  const slash = rest.indexOf("/");
  const hostId = slash === -1 ? rest : rest.slice(0, slash);
  if (!HOST_ID_RE.test(hostId)) throw portableError("INVALID_HOST_URI", "Nieprawidłowy identyfikator hosta.");
  const decoded = decodeSegments(slash === -1 ? "" : rest.slice(slash + 1), "INVALID_HOST_URI");
  const segments = decoded.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.some((s) => s === "..")) throw portableError("PATH_TRAVERSAL_BLOCKED", "Segment '..' w host:// jest zablokowany.");
  return { hostId, path: "/" + segments.join("/") };
}

function readFirst(files) {
  for (const f of files) {
    try {
      const v = fs.readFileSync(f, "utf8").trim();
      if (v) return v;
    } catch {}
  }
  return "";
}

/**
 * Identyfikator hosta — ZAMROŻONY algorytm (wspólny z electron/portable-host.cjs):
 * sha256(`${machineId.trim()}|${hostname.trim().toLowerCase()}`) → hex → pierwsze 16 znaków.
 */
export function computeHostId({ machineId, hostname } = {}) {
  const mid = machineId !== undefined && machineId !== null ? machineId : readFirst(["/etc/machine-id", "/var/lib/dbus/machine-id"]);
  const host = hostname !== undefined && hostname !== null ? hostname : os.hostname();
  return crypto
    .createHash("sha256")
    .update(`${String(mid).trim()}|${String(host).trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);
}

export const NETWORK_FS_TYPES = Object.freeze(
  new Set(["nfs", "nfs4", "cifs", "smb3", "smbfs", "smb2", "fuse.sshfs", "sshfs", "9p", "fuse.rclone", "afs", "ceph", "glusterfs"]),
);

export function isNetworkFs(fsType) {
  return NETWORK_FS_TYPES.has(String(fsType || "").toLowerCase());
}

function defaultExec(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
}

function findTransport(nodes) {
  for (const n of nodes || []) {
    if (n && n.tran) return { tran: String(n.tran), rm: n.rm };
    const deeper = findTransport(n && n.children);
    if (deeper) return deeper;
  }
  return null;
}

/** Sonda punktu montowania: findmnt -J -T + lsblk -J (execFileSync tablicowo, bez powłoki). */
export function probeMount(dir, { exec = defaultExec } = {}) {
  const out = { ok: false, dir: path.resolve(String(dir || ".")), target: null, source: null, fsType: null, options: [] };
  try {
    const fm = JSON.parse(exec("findmnt", ["-J", "-T", out.dir, "-o", "TARGET,SOURCE,FSTYPE,OPTIONS"]));
    const fsEntry = fm && Array.isArray(fm.filesystems) ? fm.filesystems[0] : null;
    if (!fsEntry) throw new Error("findmnt: brak wpisu");
    out.target = fsEntry.target || null;
    out.source = fsEntry.source || null;
    out.fsType = fsEntry.fstype || null;
    out.options = String(fsEntry.options || "").split(",").filter(Boolean);
    out.ok = true;
  } catch (err) {
    out.error = `FINDMNT_FAILED: ${err && err.message ? String(err.message).split("\n")[0] : "nieznany błąd"}`;
    return finishProbe(out);
  }
  out.readOnly = out.options.includes("ro");
  out.transport = null;
  out.removable = null;
  const src = out.source && out.source.startsWith("/dev/") ? out.source.replace(/\[.*\]$/, "") : null;
  if (src) {
    try {
      const lb = JSON.parse(exec("lsblk", ["-J", "-s", "-o", "NAME,TRAN,RM,TYPE", src]));
      const t = findTransport(lb && lb.blockdevices);
      if (t) {
        out.transport = t.tran;
        out.removable = t.rm === true || t.rm === 1 || t.rm === "1";
      } else {
        const dev = lb && lb.blockdevices && lb.blockdevices[0];
        if (dev) out.removable = dev.rm === true || dev.rm === 1 || dev.rm === "1";
      }
    } catch (err) {
      out.lsblkError = `LSBLK_FAILED: ${err && err.message ? String(err.message).split("\n")[0] : "nieznany błąd"}`;
    }
  }
  return finishProbe(out);
}

function finishProbe(out) {
  out.isNetwork = isNetworkFs(out.fsType);
  out.isUsb = out.transport === "usb";
  out.walAllowed = out.ok ? !out.isNetwork : false;
  return out;
}

function tryStep(fn) {
  try {
    const detail = fn();
    return { ok: true, ...(detail && typeof detail === "object" ? detail : {}) };
  } catch (err) {
    return { ok: false, error: err && err.code ? err.code : String((err && err.message) || err).split("\n")[0] };
  }
}

/**
 * Sonda możliwości FS — WYŁĄCZNIE na jednorazowych plikach w `<root>/cache/.probe-<rand>`,
 * usuwanych po teście. Nie tworzy katalogu `cache` (wymaga wcześniejszego ensureLayout).
 */
export function runCapabilityProbe(root) {
  const cacheDir = path.join(path.resolve(String(root || "")), "cache");
  if (!fs.existsSync(cacheDir)) {
    return { ok: false, error: "CACHE_DIR_MISSING", results: {} };
  }
  const probeDir = path.join(cacheDir, `.probe-${crypto.randomBytes(6).toString("hex")}`);
  const results = {};
  const started = Date.now();
  try {
    fs.mkdirSync(probeDir);
    const a = path.join(probeDir, "a.txt");
    const b = path.join(probeDir, "b.txt");
    results.write = tryStep(() => {
      const fd = fs.openSync(a, "wx");
      fs.writeSync(fd, "jarvis-probe");
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      if (fs.readFileSync(a, "utf8") !== "jarvis-probe") throw new Error("odczyt niezgodny");
    });
    results.rename = tryStep(() => {
      fs.renameSync(a, b);
      if (!fs.existsSync(b) || fs.existsSync(a)) throw new Error("rename nieatomowy");
    });
    results.symlink = tryStep(() => {
      const l = path.join(probeDir, "link");
      fs.symlinkSync("b.txt", l);
      if (fs.readlinkSync(l) !== "b.txt") throw new Error("readlink niezgodny");
    });
    results.lockExclusive = tryStep(() => {
      const lock = path.join(probeDir, "x.lock");
      const fd = fs.openSync(lock, "wx");
      let second = false;
      try {
        const fd2 = fs.openSync(lock, "wx");
        fs.closeSync(fd2);
        second = true;
      } catch (err) {
        if (err.code !== "EEXIST") throw err;
      }
      fs.closeSync(fd);
      if (second) throw new Error("O_EXCL nie wyklucza");
    });
    results.sqliteWal = tryStep(() => {
      if (!DatabaseSync) throw new Error("node:sqlite niedostępny w tym runtime");
      const dbFile = path.join(probeDir, "probe.sqlite");
      const db = new DatabaseSync(dbFile);
      try {
        const row = db.prepare("PRAGMA journal_mode=WAL").get();
        const mode = row ? String(Object.values(row)[0]).toLowerCase() : "";
        db.exec("CREATE TABLE t(x INTEGER); INSERT INTO t VALUES (1);");
        const cnt = db.prepare("SELECT COUNT(*) AS c FROM t").get().c;
        if (mode !== "wal") throw new Error(`journal_mode=${mode}`);
        if (cnt !== 1) throw new Error("zapis SQLite niezgodny");
        return { journalMode: mode };
      } finally {
        db.close();
      }
    });
  } catch (err) {
    results.setup = { ok: false, error: err && err.code ? err.code : String(err && err.message) };
  } finally {
    try {
      fs.rmSync(probeDir, { recursive: true, force: true });
    } catch {}
  }
  const ok = Object.values(results).every((r) => r && r.ok);
  return { ok, results, durationMs: Date.now() - started, cleaned: !fs.existsSync(probeDir) };
}
