/**
 * JARVIS Omni-Owner v3.2 — Flight Recorder JSONL (Faza 2).
 *
 * Dwuwarstwowy rejestr zdarzeń (`routing.jsonl` + `execution.jsonl`) powiązanych
 * wspólnym `traceId`, z automatyczną rotacją plików (domyślnie 10 MB) i czyszczeniem szumu `node_modules`.
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

export function cleanStderr(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  const kept = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.includes("/node_modules/") || line.includes("\\node_modules\\")) continue;
    kept.push(line);
  }
  return kept.join("\n").slice(0, 6000);
}

function appendRotatedJsonl(filePath, obj, maxBytes) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    if (fs.existsSync(filePath)) {
      const sz = fs.statSync(filePath).size;
      if (sz >= maxBytes) {
        const rotated = `${filePath}.1`;
        try {
          if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
        } catch {
          /* ignoruj */
        }
        fs.renameSync(filePath, rotated);
      }
    }
  } catch {
    /* nie blokuj zapisu logu */
  }
  fs.appendFileSync(filePath, `${JSON.stringify(obj)}\n`, { encoding: "utf8", mode: 0o600 });
}

function readJsonlEntries(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/).filter(Boolean);
  const out = [];
  for (const line of lines) {
    try {
      out.push(JSON.parse(line));
    } catch {
      /* pomiń uszkodzony wiersz */
    }
  }
  return out;
}

export function createFlightRecorder(root, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const baseDir = path.join(path.resolve(root), "logs", "forge");
  const routingFile = path.join(baseDir, "routing.jsonl");
  const executionFile = path.join(baseDir, "execution.jsonl");

  function recordRouting({
    traceId,
    provider,
    model,
    costClass = "free",
    privacyTier = "PUBLIC_FREE",
    limitState = "ESTIMATED",
    ttftMs = 0,
    switchReason = null,
  }) {
    if (costClass !== "free") {
      const err = new Error("BLOKADA_0_PLN: Flight Recorder odrzuca kosztowną trasę.");
      err.code = "PAID_API_FORBIDDEN";
      throw err;
    }
    const entry = {
      ts: new Date().toISOString(),
      layer: "routing",
      traceId: String(traceId || `tr-${Date.now()}`),
      provider: String(provider || "unknown"),
      model: String(model || "unknown"),
      costClass: "free",
      privacyTier: String(privacyTier),
      limitState: String(limitState),
      ttftMs: Math.max(0, Number(ttftMs) || 0),
      switchReason: switchReason ? String(switchReason) : null,
    };
    appendRotatedJsonl(routingFile, entry, maxBytes);
    return entry;
  }

  function recordExecution({
    traceId,
    step = "verify",
    gitDiff = "",
    exitCode = 0,
    stderr = "",
    verificationArtifact = null,
    durationMs = 0,
  }) {
    const entry = {
      ts: new Date().toISOString(),
      layer: "execution",
      traceId: String(traceId || `tr-${Date.now()}`),
      step: String(step),
      gitDiff: String(gitDiff || "").slice(0, 16000),
      exitCode: Number(exitCode) || 0,
      stderr: cleanStderr(stderr),
      verificationArtifact: verificationArtifact || null,
      durationMs: Math.max(0, Number(durationMs) || 0),
    };
    appendRotatedJsonl(executionFile, entry, maxBytes);
    return entry;
  }

  function queryByTraceId(traceId) {
    const tid = String(traceId || "");
    const routing = [...readJsonlEntries(`${routingFile}.1`), ...readJsonlEntries(routingFile)].filter(
      (e) => e.traceId === tid,
    );
    const execution = [...readJsonlEntries(`${executionFile}.1`), ...readJsonlEntries(executionFile)].filter(
      (e) => e.traceId === tid,
    );
    return { traceId: tid, routing, execution };
  }

  function listRecentTraces(limit = 30) {
    const r = readJsonlEntries(routingFile);
    const x = readJsonlEntries(executionFile);
    const byId = new Map();
    for (const e of r) {
      const cur = byId.get(e.traceId) || { traceId: e.traceId, routing: [], execution: [], lastTs: e.ts };
      cur.routing.push(e);
      cur.lastTs = e.ts;
      byId.set(e.traceId, cur);
    }
    for (const e of x) {
      const cur = byId.get(e.traceId) || { traceId: e.traceId, routing: [], execution: [], lastTs: e.ts };
      cur.execution.push(e);
      cur.lastTs = e.ts;
      byId.set(e.traceId, cur);
    }
    return [...byId.values()].sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs))).slice(0, limit);
  }

  return { baseDir, routingFile, executionFile, recordRouting, recordExecution, queryByTraceId, listRecentTraces };
}
