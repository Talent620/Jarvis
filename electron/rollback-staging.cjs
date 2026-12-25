"use strict";

/**
 * JARVIS 7.0 — RAM Rollback Staging (samowystarczalny moduł app.asar)
 *
 * Przechowuje tymczasowe migawki kompensacyjne plików przed mutacją w pamięci RAM
 * (`/dev/shm/jarvis-runtime/rollback-staging`, fallback `os.tmpdir()`).
 * Twardy limit budżetu: 32 MB (maks. 8 MB na pojedynczy plik) z rotacją FIFO.
 *
 * WAŻNE: Moduł jest w 100% samowystarczalny (nie importuje zewnętrznych mostków laptop-bridge),
 * zgodnie z granicą pakowania app.asar vs extraResources/laptop-bridge.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const nodeCrypto = require("node:crypto");

const MAX_STAGING_BYTES = 32 * 1024 * 1024; // 32 MB
const MAX_SINGLE_FILE_BYTES = 8 * 1024 * 1024; // 8 MB

function resolveDefaultStagingDir() {
  try {
    if (fs.existsSync("/dev/shm") && fs.statSync("/dev/shm").isDirectory()) {
      return path.join("/dev/shm", "jarvis-runtime", "rollback-staging");
    }
  } catch {
    /* fallback poniżej */
  }
  return path.join(os.tmpdir(), "jarvis-rollback-staging");
}

function createRollbackStaging(opts = {}) {
  const stagingDir = opts.stagingDir || resolveDefaultStagingDir();
  const maxBytes = Number.isFinite(opts.maxBytes) && opts.maxBytes > 0 ? Math.floor(opts.maxBytes) : MAX_STAGING_BYTES;
  const maxSingleFileBytes = Number.isFinite(opts.maxSingleFileBytes) && opts.maxSingleFileBytes > 0
    ? Math.floor(opts.maxSingleFileBytes)
    : MAX_SINGLE_FILE_BYTES;

  // Kolejka FIFO od najstarszego do najnowszego snapshotu.
  const index = [];
  let totalBytes = 0;

  function ensureDir() {
    fs.mkdirSync(stagingDir, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(stagingDir, 0o700);
    } catch {
      /* ignore na systemach bez chmod POSIX */
    }
  }

  function removeSnapshotRecord(idx) {
    const rec = index[idx];
    if (!rec) return;
    index.splice(idx, 1);
    totalBytes = Math.max(0, totalBytes - rec.sizeBytes);
    try {
      if (rec.backupPath && fs.existsSync(rec.backupPath)) {
        fs.unlinkSync(rec.backupPath);
      }
    } catch {
      /* ignore */
    }
  }

  function enforceFifoBudget(incomingBytes) {
    while (index.length > 0 && totalBytes + incomingBytes > maxBytes) {
      removeSnapshotRecord(0);
    }
  }

  function stageFileSnapshot(targetPath, meta = {}) {
    try {
      const absTarget = path.resolve(String(targetPath || ""));
      if (!absTarget || !fs.existsSync(absTarget)) {
        return { ok: false, error: "err:target-missing" };
      }
      const stat = fs.statSync(absTarget);
      if (!stat.isFile()) {
        return { ok: false, error: "err:target-not-file" };
      }
      if (stat.size > maxSingleFileBytes) {
        return { ok: false, error: "err:file-too-large", sizeBytes: stat.size, maxSingleFileBytes };
      }

      ensureDir();
      enforceFifoBudget(stat.size);

      const id = `rb_${Date.now().toString(36)}_${nodeCrypto.randomBytes(4).toString("hex")}`;
      const backupPath = path.join(stagingDir, `${id}.bak`);
      const buf = fs.readFileSync(absTarget);
      const sha256 = nodeCrypto.createHash("sha256").update(buf).digest("hex");

      const tmpPath = `${backupPath}.tmp`;
      fs.writeFileSync(tmpPath, buf, { mode: 0o600 });
      fs.renameSync(tmpPath, backupPath);

      const record = {
        id,
        targetPath: absTarget,
        backupPath,
        sizeBytes: buf.length,
        sha256,
        createdAt: Date.now(),
        actionId: meta.actionId ? String(meta.actionId).slice(0, 80) : "file_mutation",
      };
      index.push(record);
      totalBytes += record.sizeBytes;

      return {
        ok: true,
        snapshotId: record.id,
        targetPath: record.targetPath,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256,
        totalBytes,
        count: index.length,
        stagingDir,
      };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  function restoreSnapshot(snapshotId) {
    try {
      const idx = index.findIndex((r) => r.id === String(snapshotId || ""));
      if (idx < 0) {
        return { ok: false, error: "err:snapshot-not-found" };
      }
      const rec = index[idx];
      if (!fs.existsSync(rec.backupPath)) {
        removeSnapshotRecord(idx);
        return { ok: false, error: "err:backup-missing" };
      }
      const buf = fs.readFileSync(rec.backupPath);
      const targetDir = path.dirname(rec.targetPath);
      fs.mkdirSync(targetDir, { recursive: true });
      const tmpTarget = `${rec.targetPath}.jarvis-restore.tmp`;
      fs.writeFileSync(tmpTarget, buf);
      fs.renameSync(tmpTarget, rec.targetPath);

      removeSnapshotRecord(idx);
      return {
        ok: true,
        snapshotId: rec.id,
        id: rec.id,
        targetPath: rec.targetPath,
        restoredPath: rec.targetPath,
        restoredAt: Date.now(),
        sizeBytes: buf.length,
        sha256: rec.sha256,
      };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  function restoreLatestSnapshot() {
    if (index.length === 0) {
      return { ok: false, error: "err:no-snapshots" };
    }
    const latest = index[index.length - 1];
    return restoreSnapshot(latest.id);
  }

  function getRollbackStatus() {
    return {
      ok: true,
      stagingDir,
      maxBytes,
      maxSingleFileBytes,
      totalBytes,
      count: index.length,
      items: index.slice(-20).reverse().map((r) => ({
        id: r.id,
        targetPath: r.targetPath,
        sizeBytes: r.sizeBytes,
        sha256: r.sha256,
        createdAt: r.createdAt,
        actionId: r.actionId,
      })),
    };
  }

  function purgeAllSnapshots() {
    while (index.length > 0) {
      removeSnapshotRecord(0);
    }
    return { ok: true, totalBytes: 0, count: 0 };
  }

  return {
    stagingDir,
    stageFileSnapshot,
    restoreSnapshot,
    restoreLatestSnapshot,
    getRollbackStatus,
    purgeAllSnapshots,
  };
}

module.exports = {
  MAX_STAGING_BYTES,
  MAX_SINGLE_FILE_BYTES,
  resolveDefaultStagingDir,
  createRollbackStaging,
};
