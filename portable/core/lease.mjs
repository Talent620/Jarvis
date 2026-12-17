// JARVIS Omni-Owner v3.0 — dzierżawa profilu (jeden aktywny właściciel naraz).
// Plik `profile/.lease.json` zapisywany atomowo pod blokadą O_EXCL `profile/.lease.lock`.
// Zasada bezpieczeństwa: NIE zrywamy dzierżawy po samej różnicy hostname ani po samym timeoucie.
//  - STALE_VERIFIED: ten sam boot_id ORAZ proces nie żyje lub ma inny start_time (pewność, że właściciel zniknął),
//  - UNCERTAIN: inny boot_id (inny host lub restart) / uszkodzony plik — wymaga recoverLease(..., {ownerConfirmed:true}).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { atomicWriteFileSync, computeHostId, hasMarker, portableError } from "./paths.mjs";

export const LEASE_FILE = ".lease.json";
export const LEASE_LOCK_FILE = ".lease.lock";
export const LEASE_STATES = Object.freeze({
  FREE: "FREE",
  HELD_BY_SELF: "HELD_BY_SELF",
  HELD_LIVE: "HELD_LIVE",
  STALE_VERIFIED: "STALE_VERIFIED",
  UNCERTAIN: "UNCERTAIN",
});

const LOCK_WAIT_MS = 3000;
const LOCK_STALE_MS = 30000;

/** Boot ID jądra (zmienia się po każdym restarcie). */
export function readBootId() {
  try {
    return fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  } catch {
    return "";
  }
}

/** Czas startu procesu (pole 22 z /proc/<pid>/stat, w tikach od startu systemu) lub null. */
export function readProcessStartTime(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${Number(pid)}/stat`, "utf8");
    // Nazwa procesu (pole 2) może zawierać spacje i nawiasy — tniemy po OSTATNIM ')'.
    const rest = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
    // rest[0] = pole 3 (stan) → pole 22 = rest[19]
    const v = rest[19];
    return v !== undefined ? String(v) : null;
  } catch {
    return null;
  }
}

export function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err && err.code === "EPERM";
  }
}

const defaultSys = {
  bootId: readBootId,
  startTime: readProcessStartTime,
  isAlive: isProcessAlive,
  pid: () => process.pid,
};

function sysOf(opts) {
  return { ...defaultSys, ...((opts && opts.sys) || {}) };
}

function profileDir(root) {
  return path.join(root, "profile");
}

function requireProfile(root) {
  if (!root || !hasMarker(root) || !fs.existsSync(profileDir(root))) {
    throw portableError("PORTABLE_ROOT_MISSING", "Brak katalogu przenośnego lub profilu — dzierżawa niemożliwa.");
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Krótkotrwała blokada O_EXCL na czas operacji odczyt-zmiana-zapis dzierżawy. */
function withLock(root, fn, sys) {
  const lockPath = path.join(profileDir(root), LEASE_LOCK_FILE);
  const deadline = Date.now() + LOCK_WAIT_MS;
  let fd;
  for (;;) {
    try {
      fd = fs.openSync(lockPath, "wx", 0o600);
      fs.writeSync(fd, JSON.stringify({ pid: sys.pid(), bootId: sys.bootId(), at: Date.now() }));
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      // Osierocona blokada: ten sam boot i proces nie żyje, albo blokada bardzo stara.
      try {
        const info = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        const orphan = (info.bootId === sys.bootId() && !sys.isAlive(info.pid)) || Date.now() - Number(info.at || 0) > LOCK_STALE_MS;
        if (orphan) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {}
      if (Date.now() > deadline) throw portableError("LEASE_LOCK_BUSY", "Blokada dzierżawy jest zajęta — spróbuj ponownie.");
      sleepSync(25);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {}
    try {
      fs.unlinkSync(lockPath);
    } catch {}
  }
}

function readLeaseFile(root) {
  const file = path.join(profileDir(root), LEASE_FILE);
  if (!fs.existsSync(file)) return { exists: false, lease: null };
  try {
    const lease = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!lease || typeof lease !== "object") return { exists: true, lease: null, corrupt: true };
    return { exists: true, lease };
  } catch {
    return { exists: true, lease: null, corrupt: true };
  }
}

function writeLease(root, lease) {
  atomicWriteFileSync(path.join(profileDir(root), LEASE_FILE), JSON.stringify(lease, null, 2) + "\n");
}

function classify(root, sys) {
  const { exists, lease, corrupt } = readLeaseFile(root);
  if (!exists) return { state: LEASE_STATES.FREE, lease: null };
  if (corrupt) return { state: LEASE_STATES.UNCERTAIN, lease: null, reason: "LEASE_FILE_CORRUPT" };
  if (lease.lease_state === "RELEASED") return { state: LEASE_STATES.FREE, lease };
  const heartbeatAgeMs = Date.now() - Date.parse(lease.heartbeat_timestamp || 0);
  const base = { lease, heartbeatAgeMs: Number.isFinite(heartbeatAgeMs) ? heartbeatAgeMs : null };
  const myBoot = sys.bootId();
  if (!myBoot || !lease.boot_id || lease.boot_id !== myBoot) {
    // Inny boot (inny komputer lub restart) — nie da się zweryfikować procesu. Nigdy nie zrywamy automatycznie.
    return { ...base, state: LEASE_STATES.UNCERTAIN, reason: "DIFFERENT_BOOT_OR_HOST" };
  }
  const pid = Number(lease.process_id);
  const alive = sys.isAlive(pid);
  const start = alive ? sys.startTime(pid) : null;
  const sameProcess = alive && start !== null && String(start) === String(lease.process_start_time);
  if (!sameProcess) {
    return { ...base, state: LEASE_STATES.STALE_VERIFIED, reason: alive ? "PID_REUSED" : "PROCESS_DEAD" };
  }
  if (pid === sys.pid()) return { ...base, state: LEASE_STATES.HELD_BY_SELF };
  return { ...base, state: LEASE_STATES.HELD_LIVE };
}

function buildLease(root, opts, sys, previous) {
  const pid = sys.pid();
  const now = new Date().toISOString();
  return {
    v: 1,
    owner_profile_id: String(opts.ownerProfileId || (previous && previous.owner_profile_id) || ""),
    host_id: String(opts.hostId || computeHostId()),
    process_id: pid,
    process_start_time: sys.startTime(pid),
    boot_id: sys.bootId(),
    session_id: String(opts.sessionId || crypto.randomUUID()),
    heartbeat_timestamp: now,
    acquired_at: now,
    lease_state: "HELD",
  };
}

/** Stan dzierżawy: FREE / HELD_BY_SELF / HELD_LIVE / STALE_VERIFIED / UNCERTAIN. */
export function inspectLease(root, opts = {}) {
  requireProfile(root);
  return classify(root, sysOf(opts));
}

/** Przejęcie dzierżawy — dozwolone tylko dla FREE, STALE_VERIFIED lub HELD_BY_SELF. */
export function acquireLease(root, opts = {}) {
  requireProfile(root);
  const sys = sysOf(opts);
  return withLock(
    root,
    () => {
      const info = classify(root, sys);
      if (info.state === LEASE_STATES.HELD_LIVE) {
        throw portableError("LEASE_HELD", "Profil jest używany przez inny działający proces JARVIS.", { leaseState: info.state });
      }
      if (info.state === LEASE_STATES.UNCERTAIN) {
        throw portableError(
          "LEASE_UNCERTAIN",
          "Nie można zweryfikować poprzedniego właściciela dzierżawy (inny host lub restart) — wymagane potwierdzenie właściciela.",
          { leaseState: info.state, reason: info.reason },
        );
      }
      const lease = buildLease(root, opts, sys, info.lease);
      writeLease(root, lease);
      return { ok: true, state: LEASE_STATES.HELD_BY_SELF, previousState: info.state, lease };
    },
    sys,
  );
}

/** Odświeżenie heartbeat — tylko przez bieżącego właściciela. */
export function heartbeatLease(root, opts = {}) {
  requireProfile(root);
  const sys = sysOf(opts);
  return withLock(
    root,
    () => {
      const info = classify(root, sys);
      if (info.state !== LEASE_STATES.HELD_BY_SELF) {
        throw portableError("LEASE_NOT_HELD", "Ten proces nie posiada dzierżawy profilu.", { leaseState: info.state });
      }
      if (opts.sessionId && info.lease.session_id !== String(opts.sessionId)) {
        throw portableError("LEASE_NOT_HELD", "Dzierżawa należy do innej sesji tego procesu.", { leaseState: info.state });
      }
      const lease = { ...info.lease, heartbeat_timestamp: new Date().toISOString() };
      writeLease(root, lease);
      return { ok: true, lease };
    },
    sys,
  );
}

/** Zwolnienie dzierżawy (zapis lease_state=RELEASED, plik zostaje jako ślad). */
export function releaseLease(root, opts = {}) {
  requireProfile(root);
  const sys = sysOf(opts);
  return withLock(
    root,
    () => {
      const info = classify(root, sys);
      if (info.state === LEASE_STATES.FREE) return { ok: true, state: LEASE_STATES.FREE, released: false };
      if (info.state !== LEASE_STATES.HELD_BY_SELF) {
        throw portableError("LEASE_NOT_HELD", "Nie można zwolnić cudzej dzierżawy.", { leaseState: info.state });
      }
      const lease = { ...info.lease, lease_state: "RELEASED", released_at: new Date().toISOString() };
      writeLease(root, lease);
      return { ok: true, state: LEASE_STATES.FREE, released: true };
    },
    sys,
  );
}

/**
 * Odzyskanie dzierżawy. STALE_VERIFIED — bez potwierdzenia; UNCERTAIN — wyłącznie z `ownerConfirmed:true`;
 * HELD_LIVE — zawsze odmowa. Poprzednia dzierżawa archiwizowana w `profile/.lease.recovered-<ts>.json`.
 */
export function recoverLease(root, opts = {}) {
  requireProfile(root);
  const sys = sysOf(opts);
  return withLock(
    root,
    () => {
      const info = classify(root, sys);
      if (info.state === LEASE_STATES.HELD_LIVE) {
        throw portableError("LEASE_HELD", "Dzierżawa należy do żywego procesu — odzyskanie zablokowane.", { leaseState: info.state });
      }
      if (info.state === LEASE_STATES.UNCERTAIN && opts.ownerConfirmed !== true) {
        throw portableError(
          "LEASE_RECOVERY_REQUIRES_OWNER",
          "Stan dzierżawy niepewny — odzyskanie wymaga jawnego potwierdzenia właściciela.",
          { leaseState: info.state, reason: info.reason },
        );
      }
      let archived = null;
      const file = path.join(profileDir(root), LEASE_FILE);
      if (fs.existsSync(file) && info.state !== LEASE_STATES.FREE && info.state !== LEASE_STATES.HELD_BY_SELF) {
        archived = `.lease.recovered-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
        fs.copyFileSync(file, path.join(profileDir(root), archived));
      }
      const lease = buildLease(root, opts, sys, info.lease);
      lease.recovered_from_state = info.state;
      writeLease(root, lease);
      return { ok: true, state: LEASE_STATES.HELD_BY_SELF, recoveredFrom: info.state, archived, lease };
    },
    sys,
  );
}
