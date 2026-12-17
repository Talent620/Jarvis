/**
 * JARVIS Portable Omni-Owner Edition — Rejestr Wydań i Rollback (Etap P6).
 *
 * Przechowuje w `<portableRoot>/releases/`:
 * - `current.json` (bieżąca wersja + commit/artifact + flaga `healthy`)
 * - `previous.json` (ostatnia znana zdrowa wersja do natychmiastowego rollbacku)
 * - `history.jsonl` (dziennik zmian i automatycznych cofnięć)
 */

import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "../core/paths.mjs";

function readJsonOrNull(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function createReleaseRegistry(root) {
  const dir = path.join(root, "releases");
  const currentFile = path.join(dir, "current.json");
  const previousFile = path.join(dir, "previous.json");
  const historyFile = path.join(dir, "history.jsonl");

  function appendHistory(entry) {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(historyFile, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`, "utf8");
  }

  function getState() {
    return {
      current: readJsonOrNull(currentFile),
      previous: readJsonOrNull(previousFile),
    };
  }

  /** Rejestruje nowe wydanie; poprzednie zdrowe trafia do `previous.json`. */
  function recordRelease({ version, commitSha, label = "", artifacts = [] }) {
    fs.mkdirSync(dir, { recursive: true });
    const prev = readJsonOrNull(currentFile);
    if (prev && prev.healthy !== false) {
      atomicWriteFileSync(previousFile, JSON.stringify(prev, null, 2));
    }
    const next = {
      version: String(version),
      commitSha: String(commitSha || "unknown"),
      label: String(label),
      artifacts: Array.isArray(artifacts) ? artifacts : [],
      healthy: false,
      recordedAt: new Date().toISOString(),
    };
    atomicWriteFileSync(currentFile, JSON.stringify(next, null, 2));
    appendHistory({ kind: "RELEASE_RECORDED", version: next.version, commitSha: next.commitSha });
    return getState();
  }

  /** Oznacza bieżące wydanie jako zdrowe po udanym starcie aplikacji. */
  function markBootHealthy() {
    const cur = readJsonOrNull(currentFile);
    if (!cur) return null;
    const updated = { ...cur, healthy: true, verifiedAt: new Date().toISOString() };
    atomicWriteFileSync(currentFile, JSON.stringify(updated, null, 2));
    appendHistory({ kind: "BOOT_HEALTHY", version: updated.version, commitSha: updated.commitSha });
    return updated;
  }

  /** Cofa `current.json` do poprzedniego zdrowego wydania (`previous.json`). */
  function rollbackToPrevious({ reason = "watchdog_crash_loop" } = {}) {
    const cur = readJsonOrNull(currentFile);
    const prev = readJsonOrNull(previousFile);
    if (!prev) {
      return { ok: false, code: "NO_PREVIOUS_RELEASE", current: cur };
    }
    const rolled = {
      ...prev,
      healthy: true,
      rolledBackFrom: cur ? { version: cur.version, commitSha: cur.commitSha } : null,
      rollbackReason: reason,
      rolledBackAt: new Date().toISOString(),
    };
    atomicWriteFileSync(currentFile, JSON.stringify(rolled, null, 2));
    appendHistory({
      kind: "ROLLBACK_TRIGGERED",
      toVersion: rolled.version,
      fromVersion: cur?.version || null,
      reason,
    });
    return { ok: true, restored: rolled, rolledBackFrom: cur };
  }

  return { dir, getState, recordRelease, markBootHealthy, rollbackToPrevious };
}
