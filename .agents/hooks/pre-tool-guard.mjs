#!/usr/bin/env node
/**
 * JARVIS Forge — Warstwa 3 Strażnika (PreToolUse Hook wg antigravity.google/docs/hooks.md).
 * Blokuje edycję `.env*` (poza .example/.sample/.template), kluczy i PROTECTED_FILES.
 * Zwraca ścisły kontrakt protojson na stdout: { decision: "allow" | "deny", reason?: string }.
 */
import fs from "node:fs";

const PROTECTED_FILES = [
  "android/app/capacitor.build.gradle",
  "android/capacitor.settings.gradle",
  "package-lock.json",
  "electron-builder.json",
];

const SENSITIVE_RE = /(?:^|[/\\\s"'])\.env(?:\.(?!example\b|sample\b|template\b)[A-Za-z0-9_-]+)?(?:$|[/\\\s"']|\.(?![A-Za-z0-9]))|\.(?:pem|key|p12|pfx|jks|keystore|jvault)\b/i;

function isProtectedTarget(text) {
  const s = String(text || "").replace(/\\/g, "/");
  if (!s) return null;
  if (SENSITIVE_RE.test(s)) return "plik sekretów (.env / klucz / keystore)";
  for (const pf of PROTECTED_FILES) {
    if (s.includes(pf)) return `plik chroniony (${pf})`;
  }
  return null;
}

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

const raw = readStdin();
let payload = {};
try {
  payload = raw.trim() ? JSON.parse(raw) : {};
} catch {
  payload = {};
}

const toolName = String(payload?.toolCall?.name || "");
const args = payload?.toolCall?.args || {};
const candidatePath = args.Path || args.path || "";
const candidateCmd = args.CommandLine || args.command || "";

let hit = null;
if (toolName === "edit_file" || toolName === "write_file") {
  hit = isProtectedTarget(candidatePath);
} else if (toolName === "run_command") {
  const cmdStr = String(candidateCmd || "");
  const looksLikeWrite = /(?:>|>>|\bsed\s+-i|\brm\s+|\bmv\s+|\bcp\s+|\btee\s+|\bwriteFile|\bcat\s+.*>)/i.test(cmdStr);
  if (looksLikeWrite) {
    hit = isProtectedTarget(cmdStr);
  }
}

if (hit) {
  process.stdout.write(JSON.stringify({
    decision: "deny",
    reason: `Zablokowano przez hook strażniczy Forge (.agents/hooks.json): ${hit}.`,
  }));
} else {
  process.stdout.write(JSON.stringify({ decision: "allow" }));
}
process.exit(0);
