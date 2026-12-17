// JARVIS Omni-Owner v3.0 — sejf sekretów właściciela `vault/secrets.jvs`.
// AES-256-GCM, klucz z hasła przez asynchroniczny `crypto.scrypt` (jedna kolejka KDF),
// klucz trzymany w Buffer zerowanym przy lock/panicLock. Żadna wartość sekretu nie trafia
// do status(), logów ani komunikatów błędów.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { atomicWriteFileSync, hasMarker, portableError } from "./paths.mjs";

export const VAULT_FILE = "secrets.jvs";
export const VAULT_FORMAT_VERSION = 1;
export const DEFAULT_KDF = Object.freeze({ alg: "scrypt", N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const CHECK_PLAINTEXT = "JARVIS-VAULT-CHECK-v1";
const NAME_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const MIN_PASSWORD_LEN = 8;

function toBuf(v) {
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  return Buffer.from(String(v ?? ""), "utf8");
}

function encrypt(key, plaintext, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return { ivB64: iv.toString("base64"), tagB64: c.getAuthTag().toString("base64"), ctB64: ct.toString("base64") };
}

/** Odszyfrowanie → Buffer (wywołujący odpowiada za wyzerowanie). Rzuca przy błędnym tagu. */
function decrypt(key, entry, aad) {
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(entry.ivB64, "base64"));
  d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(Buffer.from(entry.tagB64, "base64"));
  return Buffer.concat([d.update(Buffer.from(entry.ctB64, "base64")), d.final()]);
}

/**
 * Sejf dla danego katalogu przenośnego.
 * @param {string} root
 * @param {{ kdf?: Partial<typeof DEFAULT_KDF> }} [opts] — parametry KDF tylko dla NOWEGO sejfu
 */
export function createVault(root, opts = {}) {
  const vaultDir = path.join(root, "vault");
  const file = path.join(vaultDir, VAULT_FILE);
  const kdfDefaults = { ...DEFAULT_KDF, ...(opts.kdf || {}) };

  let key = null; // Buffer(32) gdy odblokowany
  let doc = null; // dokument JSON w pamięci (bez jawnych sekretów)
  let generation = 0; // zwiększane przy lock/panicLock — unieważnia trwające KDF
  let lastUnlockAt = null;
  let kdfTail = Promise.resolve();
  const abortables = new Set();
  const liveBuffers = new Set();

  /** Jedna kolejka KDF — wywołania scrypt nie biegną równolegle (ochrona RAM). */
  function deriveKey(password, kdf) {
    const run = () =>
      new Promise((resolve, reject) => {
        const pw = toBuf(password);
        crypto.scrypt(
          pw,
          Buffer.from(kdf.saltB64, "base64"),
          32,
          { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: kdf.maxmem },
          (err, derived) => {
            if (err) reject(portableError("VAULT_KDF_FAILED", "Wyprowadzenie klucza nie powiodło się."));
            else resolve(derived);
          },
        );
      });
    const p = kdfTail.then(run, run);
    kdfTail = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  function requireDir() {
    if (!hasMarker(root) || !fs.existsSync(vaultDir)) {
      throw portableError("PORTABLE_ROOT_MISSING", "Brak katalogu sejfu — nośnik niedostępny.");
    }
  }

  function readDoc() {
    requireDir();
    if (!fs.existsSync(file)) throw portableError("VAULT_NOT_INITIALIZED", "Sejf nie został zainicjowany.");
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw portableError("VAULT_CORRUPT", "Plik sejfu jest uszkodzony.");
    }
    if (!parsed || parsed.v !== VAULT_FORMAT_VERSION || !parsed.kdf || !parsed.check || typeof parsed.entries !== "object") {
      throw portableError("VAULT_CORRUPT", "Nieobsługiwany lub uszkodzony format sejfu.");
    }
    return parsed;
  }

  function persist() {
    requireDir();
    doc.updatedAt = new Date().toISOString();
    atomicWriteFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  }

  function zeroKey() {
    if (key) key.fill(0);
    key = null;
  }

  function requireUnlocked() {
    if (!key || !doc) throw portableError("VAULT_LOCKED", "Sejf jest zablokowany.");
  }

  function validName(name) {
    if (!NAME_RE.test(String(name || ""))) throw portableError("VAULT_INVALID_NAME", "Nieprawidłowa nazwa sekretu.");
    return String(name);
  }

  const aadFor = (name) => `jarvis-vault:v${VAULT_FORMAT_VERSION}:${name}`;

  function status() {
    let initialized = false;
    let entryCount = 0;
    let kdf = null;
    let error = null;
    try {
      const d = doc || readDoc();
      initialized = true;
      entryCount = Object.keys(d.entries).length;
      kdf = { alg: d.kdf.alg, N: d.kdf.N, r: d.kdf.r, p: d.kdf.p };
    } catch (err) {
      if (err.code !== "VAULT_NOT_INITIALIZED") error = err.code || "VAULT_ERROR";
    }
    return {
      initialized,
      locked: !key,
      unlocked: Boolean(key),
      entryCount,
      kdf,
      uri: `jarvis://vault/${VAULT_FILE}`,
      lastUnlockAt,
      pendingAbortables: abortables.size,
      error,
    };
  }

  async function initialize(password) {
    requireDir();
    if (fs.existsSync(file)) throw portableError("VAULT_ALREADY_INITIALIZED", "Sejf już istnieje.");
    if (toBuf(password).length < MIN_PASSWORD_LEN) {
      throw portableError("VAULT_WEAK_PASSWORD", `Hasło sejfu musi mieć co najmniej ${MIN_PASSWORD_LEN} znaków.`);
    }
    const kdf = { ...kdfDefaults, saltB64: crypto.randomBytes(16).toString("base64") };
    const gen = generation;
    const derived = await deriveKey(password, kdf);
    if (gen !== generation) {
      derived.fill(0);
      throw portableError("VAULT_ABORTED", "Operacja przerwana blokadą awaryjną.");
    }
    const now = new Date().toISOString();
    doc = {
      v: VAULT_FORMAT_VERSION,
      kdf: { alg: "scrypt", N: kdf.N, r: kdf.r, p: kdf.p, saltB64: kdf.saltB64, maxmem: kdf.maxmem },
      check: encrypt(derived, Buffer.from(CHECK_PLAINTEXT, "utf8"), "jarvis-vault:check"),
      entries: {},
      createdAt: now,
      updatedAt: now,
    };
    zeroKey();
    key = derived;
    persist();
    lastUnlockAt = now;
    return status();
  }

  async function unlock(password) {
    const d = readDoc();
    const gen = generation;
    const derived = await deriveKey(password, d.kdf);
    if (gen !== generation) {
      derived.fill(0);
      throw portableError("VAULT_ABORTED", "Operacja przerwana blokadą awaryjną.");
    }
    let check = null;
    try {
      check = decrypt(derived, d.check, "jarvis-vault:check");
      if (check.toString("utf8") !== CHECK_PLAINTEXT) throw new Error("check");
    } catch {
      derived.fill(0);
      throw portableError("VAULT_BAD_PASSWORD", "Nieprawidłowe hasło sejfu.");
    } finally {
      if (check) check.fill(0);
    }
    zeroKey();
    key = derived;
    doc = d;
    lastUnlockAt = new Date().toISOString();
    return status();
  }

  function lock() {
    zeroKey();
    doc = null;
    generation += 1;
    return status();
  }

  /** Blokada awaryjna: abort wszystkich zarejestrowanych operacji, zerowanie klucza i buforów. */
  function panicLock() {
    let aborted = 0;
    for (const ac of [...abortables]) {
      try {
        if (!ac.signal.aborted) {
          ac.abort(portableError("VAULT_PANIC_LOCK", "Blokada awaryjna sejfu."));
          aborted += 1;
        }
      } catch {}
    }
    abortables.clear();
    let wiped = 0;
    for (const b of liveBuffers) {
      b.fill(0);
      wiped += 1;
    }
    liveBuffers.clear();
    lock();
    return { ok: true, aborted, wipedBuffers: wiped, locked: true };
  }

  /** Rejestracja AbortController, który panicLock() przerwie. Zwraca funkcję wyrejestrowania. */
  function registerAbortable(controller) {
    if (!controller || !controller.signal || typeof controller.abort !== "function") {
      throw portableError("VAULT_INVALID_ABORTABLE", "Oczekiwano AbortController.");
    }
    abortables.add(controller);
    return () => abortables.delete(controller);
  }

  async function setSecret(name, value) {
    requireUnlocked();
    const n = validName(name);
    const buf = Buffer.from(toBuf(value)); // kopia, którą możemy wyzerować
    try {
      if (!buf.length) throw portableError("VAULT_EMPTY_SECRET", "Pusta wartość sekretu.");
      doc.entries[n] = encrypt(key, buf, aadFor(n));
      persist();
    } finally {
      buf.fill(0);
    }
    return { ok: true, name: n };
  }

  /**
   * Udostępnia sekret wyłącznie na czas `fn(buf, { signal })`; bufor jest zerowany po użyciu
   * (także przy błędzie lub panicLock).
   */
  async function getSecretForUse(name, fn) {
    requireUnlocked();
    const n = validName(name);
    if (typeof fn !== "function") throw portableError("VAULT_INVALID_CALLBACK", "Wymagana funkcja użycia sekretu.");
    const entry = doc.entries[n];
    if (!entry) throw portableError("VAULT_SECRET_NOT_FOUND", `Brak sekretu o nazwie ${n}.`);
    let buf;
    try {
      buf = decrypt(key, entry, aadFor(n));
    } catch {
      throw portableError("VAULT_ENTRY_CORRUPT", `Wpis ${n} jest uszkodzony lub zmanipulowany.`);
    }
    const ac = new AbortController();
    const unregister = registerAbortable(ac);
    liveBuffers.add(buf);
    try {
      return await fn(buf, { signal: ac.signal });
    } finally {
      buf.fill(0);
      liveBuffers.delete(buf);
      unregister();
    }
  }

  function listSecretNames() {
    requireUnlocked();
    return Object.keys(doc.entries).sort();
  }

  function hasSecret(name) {
    requireUnlocked();
    return Object.prototype.hasOwnProperty.call(doc.entries, validName(name));
  }

  async function deleteSecret(name) {
    requireUnlocked();
    const n = validName(name);
    if (!Object.prototype.hasOwnProperty.call(doc.entries, n)) return { ok: true, deleted: false };
    delete doc.entries[n];
    persist();
    return { ok: true, deleted: true };
  }

  return {
    status,
    initialize,
    unlock,
    lock,
    panicLock,
    setSecret,
    getSecretForUse,
    listSecretNames,
    hasSecret,
    deleteSecret,
    registerAbortable,
  };
}
