// JARVIS Omni-Owner v3.0 — kapsuła `.jvault` (przenośna, szyfrowana kopia profilu).
// Przebieg eksportu: migawka każdej bazy przez `backup()` → kontener (manifest JSON + pliki, sha256 wpisów)
// → gzip → AES-256-GCM (klucz scrypt z hasła, sól w nagłówku) → zapis atomowy → weryfikacja odszyfrowaniem.
// Hasło nigdy nie trafia do pliku.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { atomicWriteFileSync, portableError } from "./paths.mjs";
import { getOpenDb } from "./sqliteQueue.mjs";

const { DatabaseSync, backup } = process.getBuiltinModule("node:sqlite");

export const JVAULT_MAGIC = Buffer.from("JVAULT01", "ascii");
export const JVAULT_KDF = Object.freeze({ alg: "scrypt", N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const TAG_LEN = 16;

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function scryptAsync(password, salt, kdf) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(Buffer.from(String(password), "utf8"), salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: kdf.maxmem }, (err, k) =>
      err ? reject(portableError("JVAULT_KDF_FAILED", "Wyprowadzenie klucza kapsuły nie powiodło się.")) : resolve(k),
    );
  });
}

const JVAULT_EXCLUDED_DIRS = new Set([
  "node_modules",
  ".git",
  ".jarvis",
  "worktrees",
  "cache",
  "dist",
  "release-desktop",
  "__pycache__",
]);

const JVAULT_EXCLUDED_EXTS = [".wal", "-wal", "-shm", ".tmp", ".lock"];

/**
 * Zbiera kompletny stan operacyjny profilu (`profile/`, `vault/`, `tasks/`, `releases/`,
 * `FORGE_BACKLOG.md`, `.jarvis-portable-root`, bazy `.sqlite`/`.db`) z pominięciem ciężkich
 * katalogów tymczasowych (`node_modules`, `.jarvis/worktrees`, `cache`, `dist`).
 */
export function discoverOperationalProfileFiles(root) {
  if (!root || !fs.existsSync(root)) return { dbFiles: [], extraFiles: [] };
  const absRoot = path.resolve(root);
  const dbFiles = [];
  const extraFiles = [];
  const targetTopDirs = new Set(["profile", "vault", "tasks", "releases", "rollback"]);
  const targetTopFiles = new Set([".jarvis-portable-root", "FORGE_BACKLOG.md"]);

  const walk = (dir, topSection) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (JVAULT_EXCLUDED_DIRS.has(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, topSection);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (JVAULT_EXCLUDED_EXTS.some((ext) => lower.endsWith(ext))) continue;
      if (lower.endsWith(".sqlite") || lower.endsWith(".sqlite3") || lower.endsWith(".db")) {
        dbFiles.push(full);
      } else if (topSection) {
        extraFiles.push(full);
      }
    }
  };

  for (const name of targetTopFiles) {
    const p = path.join(absRoot, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) extraFiles.push(p);
  }
  for (const dirName of targetTopDirs) {
    const d = path.join(absRoot, dirName);
    if (fs.existsSync(d) && fs.statSync(d).isDirectory()) walk(d, dirName);
  }
  return { dbFiles: dbFiles.sort(), extraFiles: extraFiles.sort() };
}

function safeErrorWithoutSecret(err, password) {
  const msg = String(err && err.message ? err.message : err || "Błąd kapsuły");
  if (!password) return msg;
  return msg.split(String(password)).join("[REDACTED]");
}

function requirePassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw portableError("JVAULT_WEAK_PASSWORD", "Hasło kapsuły musi mieć co najmniej 8 znaków.");
  }
}

/** Nazwa wpisu: ścieżka względna do root (posix) lub nazwa pliku, gdy poza root. */
function entryName(root, file) {
  const abs = path.resolve(file);
  if (root) {
    const rel = path.relative(path.resolve(root), abs);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel.split(path.sep).join("/");
  }
  return path.basename(abs);
}

function safeEntryPath(targetDir, name) {
  if (typeof name !== "string" || !name || name.includes("\0") || name.includes("\\") || name.startsWith("/")) {
    throw portableError("JVAULT_UNSAFE_ENTRY", "Niebezpieczna nazwa wpisu w kapsule.");
  }
  const segs = name.split("/");
  if (segs.some((s) => s === ".." || s === "" || s === ".")) {
    throw portableError("JVAULT_UNSAFE_ENTRY", "Niebezpieczna nazwa wpisu w kapsule.");
  }
  const out = path.join(path.resolve(targetDir), ...segs);
  const rel = path.relative(path.resolve(targetDir), out);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw portableError("JVAULT_UNSAFE_ENTRY", "Wpis wychodzi poza katalog docelowy.");
  return out;
}

async function snapshotDb(file, dest) {
  if (!fs.existsSync(file)) throw portableError("JVAULT_DB_MISSING", `Baza nie istnieje: ${path.basename(file)}`);
  const open = getOpenDb(file);
  if (open) {
    await open.backupTo(dest); // przez kolejkę pojedynczego zapisującego
    return;
  }
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.prepare("SELECT count(*) FROM sqlite_master").get();
  } catch {
    // Baza WAL bez pliku -shm bywa nieotwieralna w trybie tylko-do-odczytu — otwieramy zwykłe połączenie (bez zapisu).
    if (db) {
      try {
        db.close();
      } catch {}
    }
    db = new DatabaseSync(file);
  }
  try {
    await backup(db, dest);
  } finally {
    db.close();
  }
}

/** Kontener: [u32 BE długość manifestu][manifest JSON][dane wpisów…]. */
function buildContainer(entries) {
  let offset = 0;
  const manifestEntries = entries.map((e) => {
    const m = { name: e.name, kind: e.kind, size: e.data.length, sha256: sha256(e.data), offset };
    offset += e.data.length;
    return m;
  });
  const manifest = { v: 1, createdAt: new Date().toISOString(), entries: manifestEntries };
  const mbuf = Buffer.from(JSON.stringify(manifest), "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(mbuf.length, 0);
  return { container: Buffer.concat([len, mbuf, ...entries.map((e) => e.data)]), manifest };
}

function parseContainer(buf) {
  if (buf.length < 4) throw portableError("JVAULT_CORRUPT", "Kontener kapsuły jest uszkodzony.");
  const mlen = buf.readUInt32BE(0);
  if (4 + mlen > buf.length) throw portableError("JVAULT_CORRUPT", "Kontener kapsuły jest uszkodzony.");
  let manifest;
  try {
    manifest = JSON.parse(buf.subarray(4, 4 + mlen).toString("utf8"));
  } catch {
    throw portableError("JVAULT_CORRUPT", "Manifest kapsuły jest uszkodzony.");
  }
  const base = 4 + mlen;
  const files = new Map();
  for (const e of manifest.entries || []) {
    const data = buf.subarray(base + e.offset, base + e.offset + e.size);
    if (data.length !== e.size || sha256(data) !== e.sha256) {
      throw portableError("JVAULT_CHECKSUM_MISMATCH", `Suma kontrolna wpisu ${e.name} nie zgadza się.`);
    }
    files.set(e.name, data);
  }
  return { manifest, files };
}

/** Odczyt i odszyfrowanie kapsuły → { header, manifest, files }. */
async function openCapsule(capsulePath, password) {
  requirePassword(password);
  const raw = fs.readFileSync(capsulePath);
  if (raw.length < JVAULT_MAGIC.length + 4 + TAG_LEN || !raw.subarray(0, 8).equals(JVAULT_MAGIC)) {
    throw portableError("JVAULT_BAD_FORMAT", "To nie jest kapsuła .jvault.");
  }
  const hlen = raw.readUInt32BE(8);
  const headerBuf = raw.subarray(12, 12 + hlen);
  let header;
  try {
    header = JSON.parse(headerBuf.toString("utf8"));
  } catch {
    throw portableError("JVAULT_BAD_FORMAT", "Nagłówek kapsuły jest uszkodzony.");
  }
  if (!header || header.alg !== "aes-256-gcm" || !header.kdf || header.kdf.alg !== "scrypt") {
    throw portableError("JVAULT_BAD_FORMAT", "Nieobsługiwany algorytm kapsuły.");
  }
  const body = raw.subarray(12 + hlen);
  const ct = body.subarray(0, body.length - TAG_LEN);
  const tag = body.subarray(body.length - TAG_LEN);
  const key = await scryptAsync(password, Buffer.from(header.kdf.saltB64, "base64"), header.kdf);
  let gz;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(header.ivB64, "base64"));
    d.setAAD(Buffer.concat([JVAULT_MAGIC, raw.subarray(8, 12), headerBuf]));
    d.setAuthTag(tag);
    gz = Buffer.concat([d.update(ct), d.final()]);
  } catch {
    throw portableError("JVAULT_DECRYPT_FAILED", "Nie można odszyfrować kapsuły (błędne hasło lub uszkodzony plik).");
  } finally {
    key.fill(0);
  }
  let container;
  try {
    container = zlib.gunzipSync(gz);
  } catch {
    throw portableError("JVAULT_CORRUPT", "Dekompresja kapsuły nie powiodła się.");
  }
  if (header.containerSha256 && sha256(container) !== header.containerSha256) {
    throw portableError("JVAULT_CHECKSUM_MISMATCH", "Suma kontrolna kontenera kapsuły nie zgadza się.");
  }
  return { header, ...parseContainer(container) };
}

function tempDirFor(root) {
  const cache = root ? path.join(root, "cache") : null;
  const base = cache && fs.existsSync(cache) ? cache : os.tmpdir();
  return fs.mkdtempSync(path.join(base, ".jvault-tmp-"));
}

/**
 * Eksport kapsuły.
 * @param {{ root?: string, dbFiles?: string[], extraFiles?: string[], password: string, outPath: string, kdf?: object }} opts
 */
export async function exportCapsule({
  root,
  dbFiles = [],
  extraFiles = [],
  fullProfile = true,
  password,
  outPath,
  kdf,
} = {}) {
  requirePassword(password);
  if (!outPath) throw portableError("JVAULT_INVALID_OUT", "Brak ścieżki wyjściowej kapsuły.");
  if (!fs.existsSync(path.dirname(path.resolve(outPath)))) {
    throw portableError("TARGET_DIR_MISSING", "Katalog docelowy kapsuły nie istnieje.");
  }
  const tmp = tempDirFor(root);
  try {
    const discovered = root && fullProfile !== false ? discoverOperationalProfileFiles(root) : { dbFiles: [], extraFiles: [] };
    const mergedDbFiles = [];
    const seenDb = new Set();
    for (const f of [...dbFiles, ...discovered.dbFiles]) {
      const abs = path.resolve(f);
      if (!seenDb.has(abs) && fs.existsSync(abs)) {
        seenDb.add(abs);
        mergedDbFiles.push(abs);
      }
    }
    const mergedExtraFiles = [];
    const seenExtra = new Set();
    for (const f of [...extraFiles, ...discovered.extraFiles]) {
      const abs = path.resolve(f);
      if (!seenExtra.has(abs) && !seenDb.has(abs) && fs.existsSync(abs)) {
        seenExtra.add(abs);
        mergedExtraFiles.push(abs);
      }
    }

    const entries = [];
    const names = new Set();
    const addName = (n) => {
      if (names.has(n)) throw portableError("JVAULT_DUPLICATE_ENTRY", `Zduplikowany wpis kapsuły: ${n}`);
      names.add(n);
      return n;
    };
    let i = 0;
    for (const f of mergedDbFiles) {
      const name = addName(entryName(root, f));
      const snap = path.join(tmp, `db-${i++}.sqlite`);
      await snapshotDb(f, snap);
      entries.push({ name, kind: "sqlite", data: fs.readFileSync(snap) });
    }
    for (const f of mergedExtraFiles) {
      const name = addName(entryName(root, f));
      entries.push({ name, kind: "file", data: fs.readFileSync(f) });
    }
    const { container, manifest } = buildContainer(entries);
    const gz = zlib.gzipSync(container, { level: 6 });
    const kdfParams = { ...JVAULT_KDF, ...(kdf || {}), saltB64: crypto.randomBytes(16).toString("base64") };
    const iv = crypto.randomBytes(12);
    const header = {
      v: 1,
      alg: "aes-256-gcm",
      kdf: { alg: "scrypt", N: kdfParams.N, r: kdfParams.r, p: kdfParams.p, maxmem: kdfParams.maxmem, saltB64: kdfParams.saltB64 },
      ivB64: iv.toString("base64"),
      createdAt: manifest.createdAt,
      entryCount: entries.length,
      containerSha256: sha256(container),
    };
    const headerBuf = Buffer.from(JSON.stringify(header), "utf8");
    const hlen = Buffer.alloc(4);
    hlen.writeUInt32BE(headerBuf.length, 0);
    const key = await scryptAsync(password, Buffer.from(kdfParams.saltB64, "base64"), kdfParams);
    let ct;
    let tag;
    try {
      const c = crypto.createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.concat([JVAULT_MAGIC, hlen, headerBuf]));
      ct = Buffer.concat([c.update(gz), c.final()]);
      tag = c.getAuthTag();
    } finally {
      key.fill(0);
    }
    const out = path.resolve(outPath);
    const fileBuf = Buffer.concat([JVAULT_MAGIC, hlen, headerBuf, ct, tag]);
    atomicWriteFileSync(out, fileBuf);
    // Weryfikacja: odszyfrowanie zapisanego pliku i porównanie sum z migawkami.
    try {
      const check = await openCapsule(out, password);
      for (const m of manifest.entries) {
        const got = check.files.get(m.name);
        if (!got || sha256(got) !== m.sha256) throw portableError("JVAULT_VERIFY_FAILED", `Weryfikacja wpisu ${m.name} nie powiodła się.`);
      }
    } catch (err) {
      try {
        fs.unlinkSync(out);
      } catch {}
      if (err.code === "JVAULT_VERIFY_FAILED") throw err;
      throw portableError("JVAULT_VERIFY_FAILED", `Weryfikacja kapsuły nie powiodła się (${err.code || safeErrorWithoutSecret(err, password)}).`);
    }
    return {
      ok: true,
      outPath: out,
      size: fileBuf.length,
      sha256: sha256(fileBuf),
      entries: manifest.entries.map(({ name, kind, size, sha256: s }) => ({ name, kind, size, sha256: s })),
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Odtworzenie kapsuły do targetDir (bez nadpisywania istniejących plików, chyba że overwrite). */
export async function restoreCapsule({ capsulePath, password, targetDir, overwrite = false } = {}) {
  if (!targetDir) throw portableError("JVAULT_INVALID_TARGET", "Brak katalogu docelowego.");
  const { manifest, files } = await openCapsule(capsulePath, password);
  const planned = manifest.entries.map((e) => ({ e, out: safeEntryPath(targetDir, e.name) }));
  if (!overwrite) {
    const clash = planned.find((p) => fs.existsSync(p.out));
    if (clash) throw portableError("JVAULT_TARGET_EXISTS", `Plik docelowy już istnieje: ${clash.e.name}`);
  }
  fs.mkdirSync(targetDir, { recursive: true });
  for (const { e, out } of planned) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    atomicWriteFileSync(out, files.get(e.name));
  }
  return {
    ok: true,
    targetDir: path.resolve(targetDir),
    restored: manifest.entries.map((e) => ({ name: e.name, kind: e.kind, size: e.size })),
  };
}

/** Próbne odtworzenie do izolowanego katalogu tymczasowego + PRAGMA integrity_check każdej bazy. */
export async function verifyCapsuleRestore({ capsulePath, password } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jvault-verify-"));
  try {
    const res = await restoreCapsule({ capsulePath, password, targetDir: path.join(tmp, "restore") });
    const checks = [];
    for (const e of res.restored) {
      if (e.kind !== "sqlite") continue;
      // Kopia tymczasowa — zwykłe połączenie (baza WAL bez -shm nie zawsze otwiera się tylko-do-odczytu).
      const db = new DatabaseSync(safeEntryPath(path.join(tmp, "restore"), e.name));
      try {
        const rows = db.prepare("PRAGMA integrity_check").all();
        const values = rows.map((r) => String(Object.values(r)[0]));
        checks.push({ name: e.name, integrity: values.length === 1 && values[0] === "ok" ? "ok" : values.slice(0, 5).join("; ") });
      } finally {
        db.close();
      }
    }
    return { ok: checks.every((c) => c.integrity === "ok"), entries: res.restored.length, checks };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
