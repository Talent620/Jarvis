// JARVIS Omni-Owner v3.0 — Single-Writer Queue dla SQLite (`node:sqlite`, systemowy Node ≥ 22.5).
// Jedna instancja na ścieżkę (rejestr), wszystkie operacje zserializowane w kolejce promise.
// WAL wyłącznie na lokalnym FS; na sieciowym (nfs/cifs/smb3/fuse.sshfs…) → journal_mode=DELETE.
// Zmiana journal_mode po otwarciu jest zablokowana.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isNetworkFs, portableError } from "./paths.mjs";

const { DatabaseSync, backup } = process.getBuiltinModule("node:sqlite");

/** Rejestr otwartych baz (jedyny dozwolony globalny singleton backendu). */
const registry = new Map();

const JOURNAL_PRAGMA_RE = /\bPRAGMA\s+(?:\w+\s*\.\s*)?journal_mode\s*=/i;

/** Wykrycie typu FS przez findmnt (bez powłoki); `unknown` gdy się nie uda. */
export function detectFsType(dir) {
  try {
    const out = execFileSync("findmnt", ["-n", "-o", "FSTYPE", "-T", dir], {
      encoding: "utf8",
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.trim().split("\n")[0] || "unknown";
  } catch {
    return "unknown";
  }
}

/** Dobór trybu dziennika: WAL tylko na znanym lokalnym FS. */
export function chooseJournalMode(fsType) {
  const t = String(fsType || "unknown").toLowerCase();
  if (isNetworkFs(t)) return "DELETE";
  if (t === "unknown" || t === "") return "DELETE";
  return "WAL";
}

function rejectJournalChange(sql) {
  if (JOURNAL_PRAGMA_RE.test(String(sql))) {
    throw portableError("JOURNAL_MODE_LOCKED", "Zmiana journal_mode po otwarciu bazy jest zabroniona.");
  }
}

/** Synchroniczny interfejs operacji (używany wewnątrz transakcji i przez adapter). */
function makeSyncOps(db, cache) {
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = db.prepare(sql);
      if (cache.size > 200) cache.clear();
      cache.set(sql, s);
    }
    return s;
  };
  return {
    run: (sql, ...params) => {
      rejectJournalChange(sql);
      return stmt(sql).run(...params);
    },
    get: (sql, ...params) => stmt(sql).get(...params),
    all: (sql, ...params) => stmt(sql).all(...params),
    exec: (sql) => {
      rejectJournalChange(sql);
      db.exec(sql);
    },
  };
}

function makeQueue() {
  let tail = Promise.resolve();
  return (fn) => {
    const p = tail.then(() => fn());
    tail = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  };
}

/**
 * Otwiera (lub zwraca już otwartą) bazę z kolejką pojedynczego zapisującego.
 * @returns {{ run, get, all, exec, transaction, backupTo, close, journalMode, file, fsType }}
 */
export function openSerializedDb(file, { fsType, busyTimeoutMs = 5000 } = {}) {
  if (!file || typeof file !== "string") throw portableError("INVALID_DB_PATH", "Brak ścieżki bazy danych.");
  const abs = file === ":memory:" ? file : path.resolve(file);
  const existing = abs !== ":memory:" ? registry.get(abs) : null;
  if (existing && !existing.closed) {
    existing.refs += 1;
    return existing.handle;
  }
  if (abs !== ":memory:" && !fs.existsSync(path.dirname(abs))) {
    throw portableError("TARGET_DIR_MISSING", "Katalog bazy danych nie istnieje (nie tworzę go automatycznie).");
  }
  const resolvedFs = abs === ":memory:" ? "memory" : fsType || detectFsType(path.dirname(abs));
  const wanted = abs === ":memory:" ? "MEMORY" : chooseJournalMode(resolvedFs);
  const db = new DatabaseSync(abs);
  let journalMode;
  try {
    db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(Number(busyTimeoutMs) || 0))}`);
    const row = db.prepare(`PRAGMA journal_mode = ${wanted}`).get();
    journalMode = String(row ? Object.values(row)[0] : "").toLowerCase();
    db.exec(journalMode === "wal" ? "PRAGMA synchronous = NORMAL" : "PRAGMA synchronous = FULL");
    db.exec("PRAGMA foreign_keys = ON");
  } catch (err) {
    db.close();
    throw err;
  }
  const cache = new Map();
  const ops = makeSyncOps(db, cache);
  const enqueue = makeQueue();
  const entry = { refs: 1, closed: false, handle: null };

  const ensureOpen = () => {
    if (entry.closed) throw portableError("DB_CLOSED", "Baza danych została zamknięta.");
  };

  const handle = {
    file: abs,
    fsType: resolvedFs,
    journalMode,
    run: (sql, ...params) => enqueue(() => (ensureOpen(), ops.run(sql, ...params))),
    get: (sql, ...params) => enqueue(() => (ensureOpen(), ops.get(sql, ...params))),
    all: (sql, ...params) => enqueue(() => (ensureOpen(), ops.all(sql, ...params))),
    exec: (sql) => enqueue(() => (ensureOpen(), ops.exec(sql))),
    /**
     * Transakcja: `fn(tx)` dostaje synchroniczne `tx.run/get/all/exec`.
     * UWAGA: wewnątrz `fn` nie wolno wołać metod `handle.*` (zakleszczenie kolejki).
     */
    transaction: (fn) =>
      enqueue(async () => {
        ensureOpen();
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn(ops);
          db.exec("COMMIT");
          return result;
        } catch (err) {
          try {
            db.exec("ROLLBACK");
          } catch {}
          throw err;
        }
      }),
    /** Spójna kopia przez API `backup()` (online, bez blokowania czytelników). */
    backupTo: (dest) =>
      enqueue(async () => {
        ensureOpen();
        const target = path.resolve(dest);
        if (!fs.existsSync(path.dirname(target))) {
          throw portableError("TARGET_DIR_MISSING", "Katalog docelowy kopii nie istnieje.");
        }
        await backup(db, target);
        return { ok: true, path: target, size: fs.statSync(target).size };
      }),
    close: () => {
      if (entry.closed) return Promise.resolve();
      entry.refs -= 1;
      if (entry.refs > 0) return Promise.resolve();
      return enqueue(() => {
        if (entry.closed) return;
        entry.closed = true;
        cache.clear();
        db.close();
        if (registry.get(abs) === entry) registry.delete(abs);
      });
    },
    /** Wymuszone zamknięcie niezależnie od licznika referencji. */
    forceClose: () => {
      entry.refs = 1;
      return handle.close();
    },
    get closed() {
      return entry.closed;
    },
  };
  entry.handle = handle;
  if (abs !== ":memory:") registry.set(abs, entry);
  return handle;
}

/** Zwraca otwarty uchwyt dla ścieżki (bez zwiększania licznika) lub null. */
export function getOpenDb(file) {
  const e = registry.get(path.resolve(file));
  return e && !e.closed ? e.handle : null;
}

/** Zamyka wszystkie bazy z rejestru (np. przy UNPLUGGED lub wyjściu). */
export async function closeAllDbs() {
  const entries = [...registry.values()];
  await Promise.all(entries.map((e) => e.handle.forceClose()));
  registry.clear();
  return { closed: entries.length };
}

/**
 * Adapter: surowy `DatabaseSync` → ten sam asynchroniczny interfejs co `openSerializedDb`.
 * Pozwala modułom mózgu przyjmować zarówno uchwyt kolejki, jak i bazę w pamięci (testy).
 */
export function toAsyncDb(db) {
  if (!db) throw portableError("INVALID_DB", "Brak bazy danych.");
  if (typeof db.transaction === "function" && typeof db.prepare !== "function") return db;
  if (typeof db.prepare !== "function") throw portableError("INVALID_DB", "Nieobsługiwany obiekt bazy danych.");
  const ops = makeSyncOps(db, new Map());
  const enqueue = makeQueue();
  return {
    run: (sql, ...p) => enqueue(() => ops.run(sql, ...p)),
    get: (sql, ...p) => enqueue(() => ops.get(sql, ...p)),
    all: (sql, ...p) => enqueue(() => ops.all(sql, ...p)),
    exec: (sql) => enqueue(() => ops.exec(sql)),
    transaction: (fn) =>
      enqueue(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const r = await fn(ops);
          db.exec("COMMIT");
          return r;
        } catch (err) {
          try {
            db.exec("ROLLBACK");
          } catch {}
          throw err;
        }
      }),
    backupTo: async (dest) => {
      await backup(db, path.resolve(dest));
      return { ok: true, path: path.resolve(dest) };
    },
  };
}
