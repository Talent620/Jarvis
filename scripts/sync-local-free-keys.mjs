#!/usr/bin/env node
/**
 * JARVIS — Bezpieczna synchronizacja darmowych kluczy lokalnych (0,00 PLN) do `~/.config/jarvis/.env`.
 *
 * Zasady:
 * - NIGDY nie wypisuje wartości kluczy ani tokenów na stdout/stderr.
 * - Zapisuje atomowo z uprawnieniami 0o600 poza repozytorium.
 * - Zachowuje istniejące wpisy w `~/.config/jarvis/.env` i wymusza MAX_DAILY_BUDGET_USD=0.
 * - Źródła (tylko lokalne pliki właściciela):
 *     1) ~/.config/jarvis/.env (priorytet najwyższy — już skonfigurowane przez właściciela)
 *     2) ~/.gemini/.env (GEMINI_API_KEY)
 *     3) ~/.config/endriucotynato/.env (CUSTOM_AI_API_KEY jeśli zaczyna się od `nvapi-`)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const TARGET_DIR = path.join(HOME, ".config", "jarvis");
const TARGET_PATH = path.join(TARGET_DIR, ".env");

const ALLOWED_KEYS = new Set([
  "GEMINI_API_KEYS",
  "GEMINI_API_KEY",
  "NVIDIA_API_KEYS",
  "NVIDIA_API_KEY",
  "OPENROUTER_API_KEY",
  "GROQ_API_KEY",
  "CEREBRAS_API_KEY",
  "COHERE_API_KEY",
  "MISTRAL_API_KEY",
  "XAI_API_KEY",
  "TOGETHER_API_KEY",
  "GITHUB_MODELS_KEY",
  "OLLAMA_URL",
  "MAX_DAILY_BUDGET_USD",
  "COLAB_CLIENT_ID",
  "COLAB_QUOTA_PROJECT",
  "COLAB_TAILSCALE_HOST",
  "COLAB_HEARTBEAT_URL",
  "COLAB_HEARTBEAT_PATH",
]);

function parseEnvFile(filePath) {
  const out = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith("\"") && val.endsWith("\"")) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && val) out[key] = val;
    }
  } catch {
    /* ignoruj nieczytelny plik źródłowy */
  }
  return out;
}

function isPlaceholder(val) {
  const s = String(val || "").trim();
  return !s || s === "..." || s.startsWith("__jarvis_main_vault__:") || s === "__jarvis_zero_key__";
}

function atomicWrite0600(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  const fd = fs.openSync(tmpPath, "w", 0o600);
  try {
    fs.writeFileSync(fd, content, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, targetPath);
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      /* ignore */
    }
  }
}

export function syncLocalFreeKeys({
  targetPath = TARGET_PATH,
  geminiEnvPath = path.join(HOME, ".gemini", ".env"),
  endriuEnvPath = path.join(HOME, ".config", "endriucotynato", ".env"),
} = {}) {
  const existing = parseEnvFile(targetPath);
  const merged = {};
  for (const [k, v] of Object.entries(existing)) {
    if (ALLOWED_KEYS.has(k) && !isPlaceholder(v)) {
      merged[k] = v;
    }
  }

  const added = [];
  const geminiSrc = parseEnvFile(geminiEnvPath);
  if (isPlaceholder(merged.GEMINI_API_KEY) && isPlaceholder(merged.GEMINI_API_KEYS)) {
    const gKey = geminiSrc.GEMINI_API_KEY || geminiSrc.GOOGLE_API_KEY || "";
    if (!isPlaceholder(gKey)) {
      merged.GEMINI_API_KEY = gKey;
      added.push("GEMINI_API_KEY");
    }
  }

  const endriuSrc = parseEnvFile(endriuEnvPath);
  if (isPlaceholder(merged.NVIDIA_API_KEY) && isPlaceholder(merged.NVIDIA_API_KEYS)) {
    const nvCandidate = endriuSrc.NVIDIA_API_KEY || endriuSrc.CUSTOM_AI_API_KEY || "";
    if (!isPlaceholder(nvCandidate) && nvCandidate.startsWith("nvapi-")) {
      merged.NVIDIA_API_KEY = nvCandidate;
      added.push("NVIDIA_API_KEY");
    }
  }

  if (isPlaceholder(merged.OLLAMA_URL)) {
    merged.OLLAMA_URL = "http://127.0.0.1:11434";
    added.push("OLLAMA_URL");
  }
  // Twarda blokada budżetu 0,00 PLN
  merged.MAX_DAILY_BUDGET_USD = "0";

  const existingKeys = Object.keys(existing).filter((k) => ALLOWED_KEYS.has(k));
  const needsWrite =
    !fs.existsSync(targetPath) ||
    added.length > 0 ||
    existing.MAX_DAILY_BUDGET_USD !== "0" ||
    existingKeys.length !== Object.keys(merged).length;

  if (needsWrite) {
    const header = [
      "# JARVIS — lokalny sejf darmowych kluczy (0,00 PLN, chmod 600, poza repozytorium).",
      "# Zarządzany automatycznie przez scripts/sync-local-free-keys.mjs.",
      "",
    ];
    const body = Object.keys(merged)
      .sort()
      .map((k) => `${k}=${merged[k]}`);
    atomicWrite0600(targetPath, [...header, ...body, ""].join("\n"));
  } else if (process.platform !== "win32") {
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      /* ignore */
    }
  }

  const configuredProviders = Object.keys(merged)
    .filter((k) => !["OLLAMA_URL", "MAX_DAILY_BUDGET_USD"].includes(k))
    .sort();

  return {
    ok: true,
    targetPath,
    updated: needsWrite,
    added,
    configuredKeys: configuredProviders,
    mode: "0600",
    budgetLockUsd: 0,
  };
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCliEntry) {
  const res = syncLocalFreeKeys();
  console.log(
    `[sync-local-free-keys] ok=${res.ok} updated=${res.updated} mode=${res.mode} budgetUsd=${res.budgetLockUsd} keys=[${res.configuredKeys.join(",")}] added=[${res.added.join(",")}]`,
  );
}
