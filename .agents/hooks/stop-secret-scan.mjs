#!/usr/bin/env node
/**
 * JARVIS Forge — Warstwa 3 Strażnika (Stop Hook wg antigravity.google/docs/hooks.md).
 * Przy zakończeniu pętli uruchamia `scripts/secret-scan.mjs --all`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

let payload = {};
try {
  const raw = fs.readFileSync(0, "utf8");
  payload = raw.trim() ? JSON.parse(raw) : {};
} catch {
  payload = {};
}

if (payload.continuationActive === true || payload.terminationReason === "USER_CANCELED") {
  process.stdout.write(JSON.stringify({ decision: "stop" }));
  process.exit(0);
}

const scanScript = path.join(repoRoot, "scripts", "secret-scan.mjs");
if (!fs.existsSync(scanScript)) {
  process.stdout.write(JSON.stringify({ decision: "stop" }));
  process.exit(0);
}

const res = spawnSync(process.execPath, [scanScript, "--all"], {
  cwd: repoRoot,
  encoding: "utf8",
  timeout: 20_000,
});

if (res.status !== 0) {
  process.stdout.write(JSON.stringify({
    decision: "continue",
    reason: "Hook Stop (.agents/hooks.json): skaner secret-scan wykrył potencjalny sekret — usuń go przed zakończeniem.",
  }));
  process.exit(0);
}

const memScript = path.join(repoRoot, "scripts", "agent-event.mjs");
if (fs.existsSync(memScript)) {
  const memRes = spawnSync(process.execPath, [memScript, "validate"], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 15_000,
  });
  if (memRes.status !== 0) {
    process.stdout.write(JSON.stringify({
      decision: "continue",
      reason: "Hook Stop (.agents/hooks.json): walidacja zdarzeń project-memory (agent-event.mjs validate) nie przeszła.",
    }));
    process.exit(0);
  }
}

process.stdout.write(JSON.stringify({ decision: "stop" }));
process.exit(0);
