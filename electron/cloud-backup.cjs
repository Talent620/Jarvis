"use strict";

/**
 * JARVIS 7.0 — Menedżer Kopii w Chmurze dla procesu głównego Electrona.
 *
 * Czyta stan `~/.config/jarvis/cloud-backup-status.json` i uruchamia
 * `scripts/cloud-sync.mjs --json` (bez powłoki shell, z ochroną przed
 * równoległym uruchomieniem).
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const DEFAULT_STATUS_FILE = path.join(os.homedir(), ".config", "jarvis", "cloud-backup-status.json");

function createCloudBackupManager(opts = {}) {
  const repoRoot = opts.repoRoot || path.resolve(__dirname, "..");
  const statusPath = opts.statusPath || DEFAULT_STATUS_FILE;
  const execFileImpl = opts.execFileImpl || execFile;
  const fsImpl = opts.fsImpl || fs;
  const nodeBin = opts.nodeBin || "node";

  let inFlightPromise = null;

  function getStatus() {
    try {
      if (!fsImpl.existsSync(statusPath)) {
        return {
          ok: false,
          configured: true,
          hasBackup: false,
          running: Boolean(inFlightPromise),
          summary: "Brak jeszcze kopii w chmurze.",
          mirrors: {},
        };
      }
      const raw = fsImpl.readFileSync(statusPath, "utf8");
      const parsed = JSON.parse(raw);
      return {
        ...parsed,
        configured: true,
        hasBackup: Boolean(parsed && parsed.ok),
        running: Boolean(inFlightPromise),
      };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        hasBackup: false,
        running: Boolean(inFlightPromise),
        error: String(err && err.message ? err.message : err),
        summary: "Nie udało się odczytać stanu kopii w chmurze.",
        mirrors: {},
      };
    }
  }

  function runBackupNow(payload = {}) {
    if (inFlightPromise) return inFlightPromise;
    const scriptPath = path.join(repoRoot, "scripts", "cloud-sync.mjs");
    if (!fsImpl.existsSync(scriptPath)) {
      return Promise.resolve({
        ok: false,
        error: "missing_cloud_sync_script",
        summary: "Brak skryptu scripts/cloud-sync.mjs.",
      });
    }
    const reason = String(payload && payload.reason ? payload.reason : "ui").slice(0, 64);
    const args = [scriptPath, "--json", "--reason", reason];
    if (payload && payload.skipRelease) args.push("--skip-release");
    if (payload && payload.includePublic) args.push("--include-public");

    inFlightPromise = new Promise((resolve) => {
      execFileImpl(
        nodeBin,
        args,
        { cwd: repoRoot, timeout: 240_000, maxBuffer: 8 * 1024 * 1024 },
        (err, stdout, stderr) => {
          const text = String(stdout || "").trim();
          const lastLine = text ? text.split(/\r?\n/).pop() : "";
          try {
            const parsed = lastLine ? JSON.parse(lastLine) : null;
            if (parsed && typeof parsed === "object") {
              resolve({ ...parsed, hasBackup: Boolean(parsed.ok), running: false });
              return;
            }
          } catch {
            /* fallback poniżej */
          }
          if (err) {
            resolve({
              ok: false,
              hasBackup: false,
              running: false,
              error: String(stderr || err.message || err).slice(0, 300),
              summary: "Nie udało się wysłać kopii w chmurze.",
            });
            return;
          }
          resolve(getStatus());
        },
      );
    }).finally(() => {
      inFlightPromise = null;
    });

    return inFlightPromise;
  }

  return {
    getStatus,
    runBackupNow,
    statusPath,
  };
}

module.exports = {
  DEFAULT_STATUS_FILE,
  createCloudBackupManager,
};
