"use strict";

/**
 * JARVIS 7.0 — Sovereign Safe Storage Vault (Ubuntu LXQt / GNOME / KDE)
 *
 * Na środowiskach Linux bez aktywnego pęku kluczy Secret Service (np. LXQt)
 * natywny `safeStorage` w Electronie zwraca `basic_text` albo `false`.
 * Ten moduł:
 *  1) Używa natywnego pęku kluczy OS (`gnome_libsecret` / `kwallet` / DPAPI / Keychain),
 *     gdy jest dostępny i NIE jest to niezabezpieczony `basic_text`.
 *  2) W przeciwnym razie automatycznie aktywuje `Sovereign AES-256-GCM Seal` (`JVS2`):
 *     - klucz główny 32 B generowany przez CSPRNG i zapisywany atomowo (`.tmp` → `fsync` → `rename`, `0600`),
 *     - klucz roboczy wyprowadzany przez `HKDF-SHA256` powiązany z `/etc/machine-id` i `uid` użytkownika,
 *     - pełne szyfrowanie uwierzytelnione AES-256-GCM z losowym IV 12 B i tagiem 16 B.
 *  3) Zachowuje pełną wsteczną kompatybilność przy odczycie wcześniejszych buforów natywnego `safeStorage`.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const nodeCrypto = require("node:crypto");

const JVS2_MAGIC = Buffer.from("JVS2", "ascii");
const SEAL_FILENAME = ".sovereign-seal.key";
const HKDF_INFO = Buffer.from("jarvis-safe-storage-v2", "utf8");

function atomicWriteFile0600(filePath, dataBuf) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmpPath, "w", 0o600);
  try {
    fs.writeSync(fd, dataBuf);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
  if (process.platform !== "win32") {
    try { fs.chmodSync(filePath, 0o600); } catch { /* ignore */ }
  }
}

function readMachineSalt(machineIdPath) {
  const candidates = machineIdPath
    ? [machineIdPath]
    : ["/etc/machine-id", "/var/lib/dbus/machine-id"];
  let rawId = "";
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        rawId = fs.readFileSync(p, "utf8").trim();
        if (rawId) break;
      }
    } catch {
      /* ignoruj */
    }
  }
  if (!rawId) {
    rawId = `${os.hostname()}:${os.platform()}:${os.arch()}`;
  }
  let uidPart = "nouid";
  try {
    if (typeof process.getuid === "function") uidPart = String(process.getuid());
  } catch {
    /* ignore */
  }
  return nodeCrypto.createHash("sha256").update(`${rawId}:${uidPart}`, "utf8").digest();
}

function hasStrongNativeSafeStorage(safeStorage) {
  if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== "function") return false;
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    if (typeof safeStorage.getSelectedStorageBackend === "function") {
      const backend = String(safeStorage.getSelectedStorageBackend() || "").toLowerCase();
      if (backend === "basic_text" || backend === "unknown") return false;
    }
    return true;
  } catch {
    return false;
  }
}

function createSafeStorageVault(opts = {}) {
  const safeStorage = opts.safeStorage || null;
  const storageDir = opts.storageDir || path.join(os.homedir(), ".config", "jarvis");
  const sealPath = path.join(storageDir, SEAL_FILENAME);
  const machineIdPath = opts.machineIdPath || "";

  let cachedMasterKey = null;

  function loadOrCreateMasterKey() {
    if (cachedMasterKey && cachedMasterKey.length === 32) return cachedMasterKey;
    try {
      if (fs.existsSync(sealPath)) {
        const existing = fs.readFileSync(sealPath);
        if (existing.length === 32) {
          cachedMasterKey = existing;
          return cachedMasterKey;
        }
      }
    } catch {
      /* regeneruj tylko jeśli brak odczytu */
    }
    const generated = nodeCrypto.randomBytes(32);
    atomicWriteFile0600(sealPath, generated);
    cachedMasterKey = generated;
    return cachedMasterKey;
  }

  function deriveAesKey() {
    const master = loadOrCreateMasterKey();
    const salt = readMachineSalt(machineIdPath);
    const derived = nodeCrypto.hkdfSync("sha256", master, salt, HKDF_INFO, 32);
    return Buffer.from(derived);
  }

  function isAvailable() {
    if (hasStrongNativeSafeStorage(safeStorage)) return true;
    try {
      // Sprawdź możliwość utworzenia / odczytu lokalnego sejfu AES-256-GCM
      return Boolean(loadOrCreateMasterKey());
    } catch {
      return false;
    }
  }

  function getBackendName() {
    if (hasStrongNativeSafeStorage(safeStorage)) {
      try {
        if (typeof safeStorage.getSelectedStorageBackend === "function") {
          const b = String(safeStorage.getSelectedStorageBackend() || "").trim();
          if (b) return b;
        }
      } catch {
        /* ignore */
      }
      return "os_keyring";
    }
    return "aes256gcm_sovereign_seal";
  }

  function isUsingFallback() {
    return !hasStrongNativeSafeStorage(safeStorage);
  }

  function encryptString(plaintext) {
    const plain = String(plaintext ?? "");
    if (hasStrongNativeSafeStorage(safeStorage)) {
      return safeStorage.encryptString(plain);
    }
    const key = deriveAesKey();
    const iv = nodeCrypto.randomBytes(12);
    const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([JVS2_MAGIC, iv, tag, enc]);
  }

  function decryptString(inputBuf) {
    const buf = Buffer.isBuffer(inputBuf) ? inputBuf : Buffer.from(inputBuf || []);
    if (buf.length >= JVS2_MAGIC.length + 12 + 16 && buf.subarray(0, 4).equals(JVS2_MAGIC)) {
      const iv = buf.subarray(4, 16);
      const tag = buf.subarray(16, 32);
      const ciphertext = buf.subarray(32);
      const key = deriveAesKey();
      const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      const dec = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return dec.toString("utf8");
    }
    // Wsteczna kompatybilność dla starszych sekretów zaszyfrowanych natywnym safeStorage
    if (safeStorage && typeof safeStorage.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(buf);
    }
    throw new Error("Nie można odszyfrować danych sejfu (brak dopasowanego backendu).");
  }

  return {
    isAvailable,
    getBackendName,
    isUsingFallback,
    encryptString,
    decryptString,
    sealPath,
  };
}

module.exports = {
  createSafeStorageVault,
  hasStrongNativeSafeStorage,
  JVS2_MAGIC,
};
