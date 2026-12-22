/**
 * JARVIS FORGE 8.0 — Universal CLI Coding Harnesses & Account Matrix.
 *
 * Bezpieczna orkiestracja zewnętrznych agentów kodujących CLI (twarda biała lista,
 * `shell: false`, zero wypisywania sekretów, redakcja przez `redactDeep()`):
 * - `antigravity` (`agy` — Google AI Ultra)
 * - `codex` (`codex` — OpenAI ChatGPT Sub, `exec` / `review`)
 * - `gemini_cli` (`gemini` z automatycznym mostkiem Antigravity Ultra gdy brak `GEMINI_API_KEY`)
 * - `opencode` (`opencode` — 100% darmowy agent CLI na NVIDIA NIM `qwen/qwen4-35b-a3b`, 0.00 PLN)
 * - `claude_code` (`claude` — Anthropic Claude Code CLI, status + 1-klik logowanie OAuth)
 * - `arena` — równoległe porównanie do 3 gotowych silników w trybie read-only.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { redactDeep, sanitizeChildEnv } from "./security.mjs";
import {
  buildGuardrailPromptBlock,
  loadGuardrailConfig,
  validateWorktreeSafety,
} from "./guardrail-prompts.mjs";
import {
  cleanupWorktree,
  createIsolatedWorktree,
  isGitWorktreeCapable,
  listWorktreeChanges,
  mergeWorktreesIntoRepo,
} from "./worktree.mjs";

const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), ".local", "bin"),
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
];

const MAX_OUTPUT_CHARS = 32_000;
const MAX_DIFF_CHARS = 40_000;

export function buildCliEnv(extra = {}) {
  const base = sanitizeChildEnv(process.env);
  const currentPath = String(base.PATH || process.env.PATH || "");
  const parts = currentPath.split(path.delimiter).filter(Boolean);
  for (let i = EXTRA_BIN_DIRS.length - 1; i >= 0; i -= 1) {
    const dir = EXTRA_BIN_DIRS[i];
    if (!parts.includes(dir)) parts.unshift(dir);
  }
  return {
    ...base,
    PATH: parts.join(path.delimiter),
    HOME: process.env.HOME || os.homedir(),
    TERM: process.env.TERM || "xterm-256color",
    DISPLAY: process.env.DISPLAY || ":0",
    ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}),
    ...extra,
  };
}

function findBinary(names) {
  for (const name of names) {
    for (const dir of EXTRA_BIN_DIRS) {
      const candidate = path.join(dir, name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch { /* try next */ }
    }
    try {
      const out = execFileSync("which", [name], {
        encoding: "utf8",
        env: buildCliEnv(),
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 2000,
      }).trim().split(/\r?\n/)[0];
      if (out) return out;
    } catch { /* missing */ }
  }
  return null;
}

const versionCache = new Map();
function getBinaryVersion(binPath, skipProbe = false) {
  if (!binPath) return null;
  if (versionCache.has(binPath)) return versionCache.get(binPath);
  if (skipProbe) return "zainstalowany";
  let ver = "zainstalowany";
  try {
    const out = execFileSync(binPath, ["--version"], {
      encoding: "utf8",
      env: buildCliEnv(),
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3500,
    }).trim().split(/\r?\n/)[0];
    if (out) ver = out.slice(0, 64);
  } catch { /* fallback */ }
  versionCache.set(binPath, ver);
  return ver;
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function firstPoolKey(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .find(Boolean) || "";
}

function hasNonEmptyFile(filePath) {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).size > 2;
  } catch {
    return false;
  }
}

function readDotenvFallback() {
  const out = {};
  if (process.env.VITEST || process.env.FORGE_DISABLE_DOTENV === "1") return out;
  const envPath = process.env.FORGE_DOTENV_PATH || path.join(os.homedir(), ".config", "jarvis", ".env");
  try {
    if (!fs.existsSync(envPath)) return out;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1).trim();
      }
      if (v) out[k] = v;
    }
  } catch { /* ignore unreadable dotenv */ }
  return out;
}

function detectAuthStates(runtimeKeys = {}) {
  const home = os.homedir();
  const dotEnv = readDotenvFallback();

  // Google accounts / Gemini CLI
  const googleAccounts = readJsonSafe(path.join(home, ".gemini", "google_accounts.json"));
  const activeGoogleEmail = typeof googleAccounts?.active === "string" ? googleAccounts.active : "";
  const geminiOauthCreds = readJsonSafe(path.join(home, ".gemini", "oauth_creds.json"));
  const geminiOauthConnected = Boolean(geminiOauthCreds?.refresh_token);

  // Antigravity (`agy`)
  const agyCredScope = path.join(home, ".config", "antigravity", "credential-user-scope");
  const agyLoggedIn = hasNonEmptyFile(agyCredScope) || Boolean(activeGoogleEmail);

  // Google OAuth JARVIS (`colab_token.json`)
  const colabTokenPath = path.join(home, ".config", "jarvis", "colab_token.json");
  const colabTokenObj = readJsonSafe(colabTokenPath);
  const googleOauthConnected = Boolean(
    colabTokenObj?.refresh_token || colabTokenObj?.refreshToken || process.env.COLAB_REFRESH_TOKEN,
  );

  // Codex CLI (`~/.codex/auth.json`)
  const codexAuthPath = path.join(home, ".codex", "auth.json");
  const codexLoggedIn = hasNonEmptyFile(codexAuthPath);

  // Claude Code (`~/.claude/.credentials.json` or `~/.claude.json` with oauthAccount or ANTHROPIC_API_KEY)
  const claudeCreds = path.join(home, ".claude", ".credentials.json");
  const claudeGlobalCfg = readJsonSafe(path.join(home, ".claude.json"));
  const hasAnthropicKey = Boolean(firstPoolKey(runtimeKeys?.anthropic || process.env.ANTHROPIC_API_KEY));
  const claudeLoggedIn = hasAnthropicKey || hasNonEmptyFile(claudeCreds) || Boolean(claudeGlobalCfg?.oauthAccount);

  // GitHub CLI (`gh auth status`)
  const ghBin = findBinary(["gh"]);
  let ghLoggedIn = false;
  let ghUser = "";
  if (ghBin) {
    try {
      const ghHosts = path.join(home, ".config", "gh", "hosts.yml");
      if (hasNonEmptyFile(ghHosts)) {
        const yml = fs.readFileSync(ghHosts, "utf8");
        const m = yml.match(/user:\s*([^\s\r\n]+)/);
        if (m && m[1]) {
          ghLoggedIn = true;
          ghUser = m[1];
        }
      }
    } catch { /* ignore */ }
  }

  // API keys from runtime RAM / env / ~/.config/jarvis/.env
  const geminiKey = firstPoolKey(runtimeKeys?.gemini || dotEnv.GEMINI_API_KEY || dotEnv.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  const nvCombined = [
    runtimeKeys?.nvidia,
    dotEnv.NVIDIA_API_KEYS,
    dotEnv.NVIDIA_API_KEY,
    process.env.NVIDIA_API_KEYS,
    process.env.NVIDIA_API_KEY,
  ].filter(Boolean).join(",");
  const nvUnique = [];
  for (const part of nvCombined.split(",")) {
    const clean = part.trim();
    if (clean && !clean.startsWith("__jarvis_") && !nvUnique.includes(clean)) nvUnique.push(clean);
  }
  const nvidiaCount = nvUnique.length;
  const nvidiaKey = nvUnique[0] || "";
  const cohereKey = firstPoolKey(runtimeKeys?.cohere || dotEnv.COHERE_API_KEY || process.env.COHERE_API_KEY);
  const cerebrasKey = firstPoolKey(runtimeKeys?.cerebras || dotEnv.CEREBRAS_API_KEY || process.env.CEREBRAS_API_KEY);
  const mistralKey = firstPoolKey(runtimeKeys?.mistral || dotEnv.MISTRAL_API_KEY || process.env.MISTRAL_API_KEY);
  const groqKey = firstPoolKey(runtimeKeys?.groq || dotEnv.GROQ_API_KEY || process.env.GROQ_API_KEY);
  const openrouterKey = firstPoolKey(runtimeKeys?.openrouter || dotEnv.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY);
  const siliconflowKey = firstPoolKey(runtimeKeys?.siliconflow || dotEnv.SILICONFLOW_API_KEY || process.env.SILICONFLOW_API_KEY);

  return {
    activeGoogleEmail,
    geminiOauthConnected,
    agyLoggedIn,
    googleOauthConnected,
    codexLoggedIn,
    claudeLoggedIn,
    claudeAccountLabel: claudeGlobalCfg?.oauthAccount?.emailAddress || (hasAnthropicKey ? "ANTHROPIC_API_KEY" : ""),
    ghBin: Boolean(ghBin),
    ghLoggedIn,
    ghUser,
    hasGeminiKey: Boolean(geminiKey),
    nvidiaCount,
    nvidiaKey,
    hasCohereKey: Boolean(cohereKey),
    hasCerebrasKey: Boolean(cerebrasKey),
    hasMistralKey: Boolean(mistralKey),
    hasGroqKey: Boolean(groqKey),
    hasOpenrouterKey: Boolean(openrouterKey),
    hasSiliconflowKey: Boolean(siliconflowKey),
    hasAnthropicKey,
  };
}

export const SUPPORTED_HARNESS_IDS = new Set([
  "antigravity",
  "claude_ultra",
  "codex",
  "gemini_cli",
  "opencode",
  "qwen_code",
  "claude_code",
  "arena",
]);

export const LOGIN_ALLOWED_HARNESS_IDS = new Set([
  "antigravity",
  "codex",
  "gemini_cli",
  "claude_code",
  "github_cli",
]);

export const ULTRA_MODEL_CHOICES = [
  { id: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
  { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
  { id: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)" },
  { id: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)" },
  { id: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)" },
];

/**
 * Zwróć bezpieczną matrycę wszystkich zewnętrznych silników CLI i kont użytkownika (ZERO surowych sekretów).
 */
export function getHarnessesAndAccountsStatus({ runtimeKeys = {}, providerMatrix = null, skipVersionProbe = false } = {}) {
  const auth = detectAuthStates(runtimeKeys);
  const agyBin = findBinary(["agy"]);
  const codexBin = findBinary(["codex"]);
  const geminiBin = findBinary(["gemini"]);
  const opencodeBin = findBinary(["opencode"]);
  const qwenBin = findBinary(["qwen"]);
  const claudeBin = findBinary(["claude"]);
  const verOf = (bin) => getBinaryVersion(bin, skipVersionProbe);

  const billingOf = (id) => {
    if (!Array.isArray(providerMatrix)) return null;
    return providerMatrix.find((p) => p.id === id) || null;
  };
  const mistralStatus = billingOf("mistral")?.status;
  const cerebrasStatus = billingOf("cerebras")?.status;

  const harnesses = [
    {
      id: "antigravity",
      label: "Antigravity CLI (agy)",
      shortLabel: "Antigravity",
      binaryFound: Boolean(agyBin),
      binaryPath: agyBin ? path.basename(agyBin) : null,
      version: verOf(agyBin),
      status: !agyBin ? "missing" : (auth.agyLoggedIn ? "ready" : "needs_login"),
      statusLabel: !agyBin ? "Brak binarki" : (auth.agyLoggedIn ? "Zalogowany" : "Wymaga logowania"),
      authSource: auth.activeGoogleEmail ? `Google AI Ultra (${auth.activeGoogleEmail})` : "Antigravity Ultra",
      costLabel: "W pakiecie Ultra (0 PLN dopłat)",
      protocol: "ACP + stream-json",
      acpSupported: true,
      modes: ["write", "read_only", "plan"],
      canLoginInteractive: Boolean(agyBin),
      loginHint: auth.agyLoggedIn ? "Sesja aktywna" : "Otworzy terminal z `agy`",
    },
    {
      id: "claude_ultra",
      label: "Claude Opus 5.5 / Sonnet 5.5 (Ultra)",
      shortLabel: "Claude 5.5 Ultra",
      binaryFound: Boolean(agyBin),
      binaryPath: agyBin ? path.basename(agyBin) : null,
      version: verOf(agyBin),
      status: !agyBin ? "missing" : (auth.agyLoggedIn ? "ready" : "needs_login"),
      statusLabel: !agyBin ? "Brak agy" : (auth.agyLoggedIn ? "Aktywny (Ultra)" : "Wymaga logowania"),
      authSource: auth.activeGoogleEmail ? `Antigravity Ultra (${auth.activeGoogleEmail})` : "Antigravity Ultra",
      costLabel: "W pakiecie Ultra (0 PLN dopłat)",
      protocol: "ACP + stream-json",
      acpSupported: true,
      modes: ["write", "read_only", "plan"],
      canLoginInteractive: Boolean(agyBin),
      loginHint: "Natywny Claude Opus 5.5 / Sonnet 5.5 z Twojej sesji Google AI Ultra — działa od razu!",
    },
    {
      id: "codex",
      label: "OpenAI Codex CLI",
      shortLabel: "Codex CLI",
      binaryFound: Boolean(codexBin),
      binaryPath: codexBin ? path.basename(codexBin) : null,
      version: verOf(codexBin),
      status: !codexBin ? "missing" : (auth.codexLoggedIn ? "ready" : "needs_login"),
      statusLabel: !codexBin ? "Brak binarki" : (auth.codexLoggedIn ? "Zalogowany" : "Wymaga logowania"),
      authSource: auth.codexLoggedIn ? "ChatGPT Sub (~/.codex/auth.json)" : "Brak sesji",
      costLabel: "W subskrypcji ChatGPT (0 PLN dopłat)",
      protocol: "JSONL (--json)",
      acpSupported: false,
      modes: ["write", "read_only", "review"],
      canLoginInteractive: Boolean(codexBin),
      loginHint: auth.codexLoggedIn ? "Sesja ChatGPT aktywna" : "Otworzy terminal z `codex login`",
    },
    {
      id: "gemini_cli",
      label: "Gemini CLI / Ultra Bridge",
      shortLabel: "Gemini CLI",
      binaryFound: Boolean(geminiBin || agyBin),
      binaryPath: geminiBin ? path.basename(geminiBin) : (agyBin ? "agy (bridge)" : null),
      version: verOf(geminiBin || agyBin),
      status: (!geminiBin && !agyBin)
        ? "missing"
        : (auth.hasGeminiKey || (agyBin && auth.agyLoggedIn) ? "ready" : "needs_login"),
      statusLabel: (!geminiBin && !agyBin)
        ? "Brak binarki"
        : (auth.hasGeminiKey
            ? "Zalogowany (API)"
            : (agyBin && auth.agyLoggedIn ? "Mostek Ultra (OK)" : "Wymaga klucza")),
      authSource: auth.hasGeminiKey
        ? "GEMINI_API_KEY"
        : (agyBin && auth.agyLoggedIn
            ? `antigravity_ultra_bridge (${auth.activeGoogleEmail || "Google Ultra"})${auth.geminiOauthConnected ? " + oauth_creds" : ""}`
            : (auth.geminiOauthConnected ? "oauth_creds.json" : (auth.activeGoogleEmail || "Brak"))),
      costLabel: "0.00 PLN (Free API / Ultra Bridge)",
      protocol: "stream-json",
      acpSupported: false,
      modes: ["write", "read_only", "plan"],
      canLoginInteractive: Boolean(geminiBin || agyBin),
      loginHint: auth.hasGeminiKey
        ? "Bezpośrednie Gemini CLI"
        : "Google przeniósł indywidualne Code Assist do Antigravity (18.06.2026) — deleguje pełne zadanie przez `agy`!",
    },
    {
      id: "opencode",
      label: "OpenCode Free Agent",
      shortLabel: "OpenCode",
      binaryFound: Boolean(opencodeBin),
      binaryPath: opencodeBin ? path.basename(opencodeBin) : null,
      version: verOf(opencodeBin),
      status: !opencodeBin ? "missing" : (auth.nvidiaCount > 0 ? "ready" : "needs_login"),
      statusLabel: !opencodeBin ? "Brak binarki" : (auth.nvidiaCount > 0 ? "Darmowy (0 PLN)" : "Brak klucza NIM"),
      authSource: auth.nvidiaCount > 0 ? `NVIDIA NIM Free (qwen4-35b-a3b, ×${auth.nvidiaCount})` : "Brak NVIDIA_API_KEY",
      costLabel: "0.00 PLN (Free NVIDIA NIM)",
      protocol: "ACP + json",
      acpSupported: true,
      modes: ["write", "read_only"],
      canLoginInteractive: false,
      loginHint: auth.nvidiaCount > 0
        ? "Gotowy od razu — klucz wstrzykiwany wyłącznie w RAM procesu"
        : "Dodaj klucz NVIDIA NIM w Ustawieniach",
    },
    {
      id: "qwen_code",
      label: "Qwen Code Free CLI",
      shortLabel: "Qwen Code",
      binaryFound: Boolean(qwenBin),
      binaryPath: qwenBin ? path.basename(qwenBin) : null,
      version: verOf(qwenBin),
      status: !qwenBin ? "missing" : (auth.nvidiaCount > 0 ? "ready" : "needs_login"),
      statusLabel: !qwenBin ? "Brak binarki" : (auth.nvidiaCount > 0 ? "Darmowy (0 PLN)" : "Brak klucza NIM"),
      authSource: auth.nvidiaCount > 0 ? `NVIDIA NIM OpenAI-compat (×${auth.nvidiaCount})` : "Brak NVIDIA_API_KEY",
      costLabel: "0.00 PLN (Free NVIDIA NIM)",
      protocol: "stream-json",
      acpSupported: false,
      modes: ["write", "read_only"],
      canLoginInteractive: false,
      loginHint: "Darmowy OAuth Qwen zamknięto w 04.2026 — działa w 100% za darmo przez pulę NVIDIA NIM w RAM!",
    },
    {
      id: "claude_code",
      label: "Claude Code (claude)",
      shortLabel: "Claude Code",
      binaryFound: Boolean(claudeBin),
      binaryPath: claudeBin ? path.basename(claudeBin) : null,
      version: verOf(claudeBin),
      status: !claudeBin ? "missing" : (auth.claudeLoggedIn ? "ready" : "needs_login"),
      statusLabel: !claudeBin ? "Brak binarki" : (auth.claudeLoggedIn ? "Zalogowany" : "Wymaga OAuth"),
      authSource: auth.claudeLoggedIn ? (auth.claudeAccountLabel || "Sesja Anthropic") : "Brak sesji OAuth",
      costLabel: "Subskrypcja Claude / API",
      protocol: "stream-json",
      acpSupported: false,
      modes: ["write", "read_only", "plan"],
      canLoginInteractive: Boolean(claudeBin),
      loginHint: auth.claudeLoggedIn
        ? "Sesja Claude Code aktywna"
        : "Kliknij Zaloguj OAuth — otworzy terminal i Google Chrome",
    },
  ];

  const readyHarnessesCount = harnesses.filter((h) => h.status === "ready").length;

  const accounts = [
    {
      id: "google_oauth",
      label: "Google OAuth (Drive / Gmail / Colab)",
      connected: auth.googleOauthConnected,
      status: auth.googleOauthConnected ? "connected" : "needs_login",
      accountLabel: auth.activeGoogleEmail || "ajozefczak59@gmail.com",
      costBadge: "POŁĄCZONY",
      detail: auth.googleOauthConnected
        ? "Aktywny refresh_token (JARVIS_Wiedza, Kalendarz, Poczta, Colab)"
        : "Brak colab_token.json — połącz konto w Ustawieniach Google",
      canLoginInteractive: false,
    },
    {
      id: "antigravity_ultra",
      label: "Google Antigravity Ultra (agy)",
      connected: Boolean(agyBin && auth.agyLoggedIn),
      status: agyBin && auth.agyLoggedIn ? "connected" : "needs_login",
      accountLabel: auth.activeGoogleEmail || "Google AI Ultra",
      costBadge: "ULTRA",
      detail: agyBin && auth.agyLoggedIn
        ? `${verOf(agyBin) || "agy"} · gotowy do kodowania i planowania`
        : "Zaloguj się w Antigravity CLI",
      canLoginInteractive: Boolean(agyBin),
      loginHarnessId: "antigravity",
    },
    {
      id: "chatgpt_codex",
      label: "OpenAI Codex (ChatGPT Sub)",
      connected: Boolean(codexBin && auth.codexLoggedIn),
      status: codexBin && auth.codexLoggedIn ? "connected" : "needs_login",
      accountLabel: auth.codexLoggedIn ? "ChatGPT OAuth (~/.codex)" : "Wylogowany",
      costBadge: "SUB",
      detail: codexBin && auth.codexLoggedIn
        ? `${verOf(codexBin) || "codex"} · exec + review aktywne`
        : "Kliknij Zaloguj aby otworzyć codex login",
      canLoginInteractive: Boolean(codexBin),
      loginHarnessId: "codex",
    },
    {
      id: "nvidia_nim_free",
      label: "NVIDIA NIM Free Pool",
      connected: auth.nvidiaCount > 0,
      status: auth.nvidiaCount > 0 ? "connected" : "needs_login",
      accountLabel: auth.nvidiaCount > 0 ? `Pula kluczy: ×${auth.nvidiaCount}` : "Brak klucza",
      costBadge: "0.00 PLN",
      detail: auth.nvidiaCount > 0
        ? "qwen/qwen4-35b-a3b + nemotron-3.5-lightning (rotacja round-robin)"
        : "Dodaj NVIDIA_API_KEYS w ~/.config/jarvis/.env",
      canLoginInteractive: false,
    },
    {
      id: "cohere_free",
      label: "Cohere Trial (Command-A)",
      connected: auth.hasCohereKey,
      status: auth.hasCohereKey ? "connected" : "needs_login",
      accountLabel: auth.hasCohereKey ? "command-a-03-2025" : "Brak klucza",
      costBadge: "0.00 PLN",
      detail: auth.hasCohereKey
        ? "Darmowy klucz Trial aktywny jako niezależny recenzent/rezerwa"
        : "Dodaj COHERE_API_KEY",
      canLoginInteractive: false,
    },
    {
      id: "claude_code",
      label: "Anthropic Claude Code",
      connected: Boolean(claudeBin && auth.claudeLoggedIn),
      status: !claudeBin ? "missing" : (auth.claudeLoggedIn ? "connected" : "needs_login"),
      accountLabel: auth.claudeLoggedIn ? (auth.claudeAccountLabel || "Aktywna sesja") : "Wymaga logowania OAuth",
      costBadge: auth.claudeLoggedIn ? "AKTYWNY" : "ZALOGUJ",
      detail: !claudeBin
        ? "Nie znaleziono binarki claude"
        : (auth.claudeLoggedIn ? `${verOf(claudeBin) || "claude"} gotowy` : "Kliknij Zaloguj OAuth (otworzy terminal + Chrome)"),
      canLoginInteractive: Boolean(claudeBin),
      loginHarnessId: "claude_code",
    },
    {
      id: "cerebras_api",
      label: "Cerebras Cloud",
      connected: auth.hasCerebrasKey && cerebrasStatus !== "billing_quarantine",
      status: !auth.hasCerebrasKey
        ? "needs_login"
        : (cerebrasStatus === "billing_quarantine" ? "billing_quarantine" : "connected"),
      accountLabel: auth.hasCerebrasKey ? "gpt-oss-120b / qwen-3.8-27b" : "Brak klucza",
      costBadge: cerebrasStatus === "billing_quarantine" ? "402 LIMIT" : "Klucz OK",
      detail: cerebrasStatus === "billing_quarantine"
        ? "Kwarantanna bilingowa (HTTP 402) — pomijany w trybie 0.00 PLN"
        : (auth.hasCerebrasKey ? "Klucz obecny w RAM (sprawdź biling w razie HTTP 402)" : "Brak klucza CEREBRAS_API_KEY"),
      canLoginInteractive: false,
    },
    {
      id: "mistral_api",
      label: "Mistral La Plateforme",
      connected: auth.hasMistralKey && mistralStatus !== "billing_quarantine",
      status: !auth.hasMistralKey
        ? "needs_login"
        : (mistralStatus === "billing_quarantine" ? "billing_quarantine" : "connected"),
      accountLabel: auth.hasMistralKey ? "codestral-latest" : "Brak klucza",
      costBadge: mistralStatus === "billing_quarantine" ? "402 LIMIT" : "Klucz OK",
      detail: mistralStatus === "billing_quarantine"
        ? "Kwarantanna bilingowa (HTTP 402) — pomijany w trybie 0.00 PLN"
        : (auth.hasMistralKey ? "Klucz obecny w RAM (sprawdź subskrypcję w razie HTTP 402)" : "Brak klucza MISTRAL_API_KEY"),
      canLoginInteractive: false,
    },
    {
      id: "gemini_api_free",
      label: "Google AI Studio (Gemini 3.8 Free)",
      connected: auth.hasGeminiKey,
      status: auth.hasGeminiKey ? "connected" : "needs_login",
      accountLabel: auth.hasGeminiKey ? "GEMINI_API_KEY aktywny" : "Brak klucza AI Studio",
      costBadge: auth.hasGeminiKey ? "0.00 PLN" : "OPCJONALNY",
      detail: auth.hasGeminiKey
        ? "EOG/Polska: dane nie służą do trenowania modeli także na darmowej kwocie."
        : "Wklej darmowy klucz z aistudio.google.com/apikey w panelu powyżej (tymczasem działa Mostek Ultra).",
      canLoginInteractive: false,
    },
    {
      id: "groq_free",
      label: "Groq Cloud LPU (Free)",
      connected: auth.hasGroqKey,
      status: auth.hasGroqKey ? "connected" : "needs_login",
      accountLabel: auth.hasGroqKey ? "GROQ_API_KEY aktywny" : "Brak klucza Groq",
      costBadge: auth.hasGroqKey ? "0.00 PLN" : "DODAJ KLUCZ",
      detail: auth.hasGroqKey
        ? "Superszybkie modele LPU (0,00 PLN) podłączone do puli Forge."
        : "Darmowy klucz w console.groq.com/keys — najszybsza rezerwa dla kolejki 24/7.",
      canLoginInteractive: false,
    },
    {
      id: "openrouter_free",
      label: "OpenRouter (:free Modele)",
      connected: auth.hasOpenrouterKey,
      status: auth.hasOpenrouterKey ? "connected" : "needs_login",
      accountLabel: auth.hasOpenrouterKey ? "OPENROUTER_API_KEY aktywny" : "Brak klucza OpenRouter",
      costBadge: auth.hasOpenrouterKey ? "0.00 PLN" : "DODAJ KLUCZ",
      detail: auth.hasOpenrouterKey
        ? "Dostęp do dynamicznej puli darmowych modeli :free (blokada płatnych aktywna)."
        : "Darmowy klucz w openrouter.ai/settings/keys (wykorzystuje wyłącznie modele :free).",
      canLoginInteractive: false,
    },
    {
      id: "siliconflow_free",
      label: "SiliconFlow Free Tier",
      connected: auth.hasSiliconflowKey,
      status: auth.hasSiliconflowKey ? "connected" : "needs_login",
      accountLabel: auth.hasSiliconflowKey ? "SILICONFLOW_API_KEY aktywny" : "Brak klucza SiliconFlow",
      costBadge: auth.hasSiliconflowKey ? "0.00 PLN" : "DODAJ KLUCZ",
      detail: auth.hasSiliconflowKey
        ? "Dodatkowa darmowa pula modeli kodujących w rotacji 24/7."
        : "Darmowy klucz z cloud.siliconflow.cn (konto darmowe).",
      canLoginInteractive: false,
    },
    {
      id: "github_cli",
      label: "GitHub CLI (gh)",
      connected: auth.ghLoggedIn,
      status: !auth.ghBin ? "missing" : (auth.ghLoggedIn ? "connected" : "needs_login"),
      accountLabel: auth.ghLoggedIn ? `@${auth.ghUser}` : "Wymaga OAuth (gh auth login)",
      costBadge: auth.ghLoggedIn ? "POŁĄCZONY" : "ZALOGUJ",
      detail: !auth.ghBin
        ? "Brak binarki gh w ~/.local/bin"
        : (auth.ghLoggedIn ? "Połączone konto GitHub do PR/bundle/issues." : "Kliknij Zaloguj OAuth — otworzy terminal z gh auth login --web."),
      canLoginInteractive: Boolean(auth.ghBin),
      loginHarnessId: "github_cli",
    },
  ];

  return {
    ok: true,
    harnesses,
    accounts,
    ultraModels: ULTRA_MODEL_CHOICES,
    summary: {
      harnessesReady: readyHarnessesCount,
      harnessesTotal: harnesses.length,
      accountsConnected: accounts.filter((a) => a.connected).length,
      accountsTotal: accounts.length,
    },
  };
}

function captureGitSnapshot(repoRoot) {
  let gitStatus = "";
  let gitDiff = "";
  try {
    gitStatus = execFileSync("git", ["status", "--short"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
  } catch { /* not a git repo */ }
  try {
    gitDiff = execFileSync("git", ["diff"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 4000,
      maxBuffer: 2_000_000,
    }).slice(0, MAX_DIFF_CHARS);
  } catch { /* ignore */ }
  return { gitStatus, gitDiff };
}

function parseStreamJsonLine(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return null;
  if (trimmed.charAt(0) !== "{") {
    return { kind: "text", summary: trimmed.slice(0, 260), text: trimmed };
  }
  try {
    const obj = JSON.parse(trimmed);
    const type = String(obj.type || obj.event || "status").toLowerCase();
    if (type === "assistant" && obj.message && Array.isArray(obj.message.content)) {
      const txt = obj.message.content
        .filter((p) => p && p.type === "text" && p.text)
        .map((p) => String(p.text))
        .join(" ");
      return txt ? { kind: "text", summary: txt.slice(0, 260), text: txt } : null;
    }
    if (typeof obj.text === "string" && obj.text.trim()) {
      return { kind: type.includes("think") ? "thinking" : "text", summary: obj.text.trim().slice(0, 260), text: obj.text };
    }
    if (obj.delta && typeof obj.delta.text === "string") {
      return { kind: "text", summary: obj.delta.text.slice(0, 260), text: obj.delta.text };
    }
    if (obj.item && typeof obj.item.text === "string") {
      return { kind: "text", summary: obj.item.text.slice(0, 260), text: obj.item.text };
    }
    if (typeof obj.result === "string" && obj.result.trim()) {
      return { kind: "status", summary: obj.result.trim().slice(0, 260), text: obj.result };
    }
    if (type.includes("tool") || obj.tool_name || obj.tool) {
      const label = String(obj.tool_name || obj.tool || obj.name || type);
      return { kind: "tool", summary: `[narzędzie] ${label}`.slice(0, 260), text: "" };
    }
    if (type.includes("error") || obj.error) {
      const errMsg = typeof obj.error === "string" ? obj.error : String(obj.error?.message || obj.message || type);
      return { kind: "error", summary: errMsg.slice(0, 260), text: "" };
    }
    if (typeof obj.message === "string" && obj.message.trim()) {
      return { kind: "status", summary: obj.message.trim().slice(0, 260), text: "" };
    }
    return { kind: "status", summary: `[${type}]`, text: "" };
  } catch {
    return { kind: "text", summary: trimmed.slice(0, 260), text: trimmed };
  }
}

function execHarnessCommand({ bin, args, cwd, env, timeoutMs, signal, streamJson = false, onStreamEvent = null }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = "";
    let stderr = "";
    let parsedText = "";
    let lineBuf = "";
    let done = false;
    let timedOut = false;
    const events = [];

    let proc;
    try {
      proc = spawn(bin, args, {
        cwd,
        env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (e) {
      resolve({ ok: false, exitCode: -1, durationMs: Date.now() - startedAt, stdout: "", stderr: e instanceof Error ? e.message : String(e), timedOut: false, events: [] });
      return;
    }

    const pushLine = (line) => {
      const ev = parseStreamJsonLine(line);
      if (!ev) return;
      if (ev.text) {
        parsedText = (parsedText + (parsedText ? "\n" : "") + ev.text).slice(0, MAX_OUTPUT_CHARS);
      }
      const entry = { at: new Date().toISOString(), kind: ev.kind, summary: ev.summary };
      if (events.length < 80) events.push(entry);
      if (typeof onStreamEvent === "function") {
        try { onStreamEvent(entry); } catch { /* ignore */ }
      }
    };

    const finish = (code) => {
      if (done) return;
      done = true;
      if (streamJson && lineBuf.trim()) pushLine(lineBuf);
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      const finalOut = (streamJson && parsedText.trim()) ? parsedText : stdout;
      resolve({
        ok: !timedOut && code === 0,
        exitCode: typeof code === "number" ? code : -1,
        durationMs: Date.now() - startedAt,
        stdout: finalOut.slice(0, MAX_OUTPUT_CHARS),
        stderr: stderr.slice(0, MAX_OUTPUT_CHARS),
        timedOut,
        events,
      });
    };

    const onAbort = () => {
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
      setTimeout(() => { try { proc.kill("SIGKILL"); } catch { /* ignore */ } }, 1200);
      finish(-2);
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
      setTimeout(() => { try { proc.kill("SIGKILL"); } catch { /* ignore */ } }, 1500);
      finish(-3);
    }, timeoutMs);

    proc.stdout.on("data", (chunk) => {
      const txt = chunk.toString("utf8");
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += txt;
      if (streamJson) {
        lineBuf += txt;
        let idx = lineBuf.indexOf("\n");
        while (idx !== -1) {
          const line = lineBuf.slice(0, idx);
          lineBuf = lineBuf.slice(idx + 1);
          pushLine(line);
          idx = lineBuf.indexOf("\n");
        }
      }
    });
    proc.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_OUTPUT_CHARS) stderr += chunk.toString("utf8");
    });
    proc.on("error", (err) => {
      stderr += `\n${err instanceof Error ? err.message : String(err)}`;
      finish(-1);
    });
    proc.on("close", (code) => finish(code));
  });
}

function buildSingleHarnessInvocation({ harnessId, prompt, mode = "read_only", effort = "medium", sandbox, agyModel, guardrailBlock = "", runtimeKeys = {} }) {
  const auth = detectAuthStates(runtimeKeys);
  const safeMode = ["write", "read_only", "plan", "review"].includes(mode) ? mode : "read_only";
  const safeEffort = ["low", "medium", "high"].includes(effort) ? effort : "medium";
  const allowedUltra = new Set(ULTRA_MODEL_CHOICES.map((m) => m.id));
  const safeAgyModel = agyModel && allowedUltra.has(String(agyModel)) ? String(agyModel) : "";
  const effectivePrompt = guardrailBlock ? `${guardrailBlock}\n\n${prompt}` : prompt;

  if (harnessId === "antigravity") {
    const bin = findBinary(["agy"]);
    if (!bin) return { error: "Nie znaleziono binarki Antigravity CLI (`agy`)." };
    const agyMode = safeMode === "write" ? "accept-edits" : "plan";
    const args = ["-p", effectivePrompt, "--mode", agyMode, "--effort", safeEffort, "--output-format", "stream-json"];
    if (safeAgyModel) args.push("--model", safeAgyModel);
    return {
      bin,
      args,
      env: buildCliEnv(),
      streamJson: true,
      resolvedEngine: `antigravity (${safeAgyModel || "domyślny"})`,
    };
  }

  if (harnessId === "claude_ultra") {
    const bin = findBinary(["agy"]);
    if (!bin) return { error: "Nie znaleziono binarki Antigravity CLI (`agy`) dla Claude 5.5 Ultra." };
    const model = safeAgyModel.startsWith("claude-") ? safeAgyModel : "claude-opus-5-5-high";
    const agyMode = safeMode === "write" ? "accept-edits" : "plan";
    return {
      bin,
      args: ["-p", effectivePrompt, "--model", model, "--mode", agyMode, "--output-format", "stream-json"],
      env: buildCliEnv(),
      streamJson: true,
      resolvedEngine: `Claude 5.5 Ultra (${model})`,
    };
  }

  if (harnessId === "codex") {
    const bin = findBinary(["codex"]);
    if (!bin) return { error: "Nie znaleziono binarki OpenAI Codex CLI (`codex`)." };
    if (safeMode === "review") {
      return {
        bin,
        args: ["review"],
        env: buildCliEnv(),
        streamJson: false,
        resolvedEngine: "codex review",
      };
    }
    const effectiveSandbox = sandbox === "workspace-write" || safeMode === "write" ? "workspace-write" : "read-only";
    return {
      bin,
      args: ["exec", "--json", "--skip-git-repo-check", "-s", effectiveSandbox, "-a", "never", effectivePrompt],
      env: buildCliEnv(),
      streamJson: true,
      resolvedEngine: `codex exec (${effectiveSandbox})`,
    };
  }

  if (harnessId === "gemini_cli") {
    const geminiBin = findBinary(["gemini"]);
    const agyBin = findBinary(["agy"]);
    if (auth.hasGeminiKey && geminiBin) {
      const gKey = firstPoolKey(runtimeKeys?.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
      return {
        bin: geminiBin,
        args: ["--skip-trust", "-p", effectivePrompt, "--output-format", "stream-json"],
        env: buildCliEnv({ GEMINI_CLI_TRUST_WORKSPACE: "true", GEMINI_API_KEY: gKey }),
        streamJson: true,
        resolvedEngine: "gemini CLI (API Key)",
      };
    }
    if (agyBin && auth.agyLoggedIn) {
      const agyMode = safeMode === "write" ? "accept-edits" : "plan";
      return {
        bin: agyBin,
        args: ["-p", effectivePrompt, "--model", "gemini-4-neon-high", "--mode", agyMode, "--output-format", "stream-json"],
        env: buildCliEnv(),
        streamJson: true,
        resolvedEngine: "gemini_cli → Mostek Antigravity Ultra (gemini-4-neon-high)",
      };
    }
    return { error: "Gemini CLI wymaga GEMINI_API_KEY lub aktywnej sesji Antigravity Ultra (`agy`)." };
  }

  if (harnessId === "opencode") {
    const bin = findBinary(["opencode"]);
    if (!bin) return { error: "Nie znaleziono binarki OpenCode CLI (`opencode`)." };
    if (!auth.nvidiaKey) return { error: "OpenCode Free wymaga klucza NVIDIA_API_KEYS w ~/.config/jarvis/.env." };
    return {
      bin,
      args: ["run", "--format", "json", effectivePrompt],
      env: buildCliEnv({
        JARVIS_FORGE_NIM_KEY: auth.nvidiaKey,
        OPENAI_API_KEY: auth.nvidiaKey,
      }),
      streamJson: true,
      resolvedEngine: "opencode (Free NVIDIA NIM qwen4-35b-a3b)",
    };
  }

  if (harnessId === "qwen_code") {
    const bin = findBinary(["qwen"]);
    if (!bin) return { error: "Nie znaleziono binarki Qwen Code CLI (`qwen`)." };
    if (!auth.nvidiaKey) return { error: "Qwen Code Free wymaga klucza NVIDIA_API_KEYS w ~/.config/jarvis/.env." };
    return {
      bin,
      args: ["-p", effectivePrompt, "--output-format", "stream-json"],
      env: buildCliEnv({
        OPENAI_API_KEY: auth.nvidiaKey,
        OPENAI_BASE_URL: "https://integrate.api.nvidia.com/v1",
        OPENAI_MODEL: "qwen/qwen4-35b-a3b",
      }),
      streamJson: true,
      resolvedEngine: "qwen_code (Free NVIDIA NIM qwen4-35b-a3b)",
    };
  }

  if (harnessId === "claude_code") {
    const bin = findBinary(["claude"]);
    if (!bin) return { error: "Nie znaleziono binarki Claude Code (`claude`)." };
    if (!auth.claudeLoggedIn) {
      return { error: "Claude Code wymaga logowania OAuth — kliknij przycisk „Zaloguj OAuth” w karcie Claude Code." };
    }
    const extraEnv = auth.hasAnthropicKey
      ? { ANTHROPIC_API_KEY: firstPoolKey(runtimeKeys?.anthropic || process.env.ANTHROPIC_API_KEY) }
      : {};
    const args = safeMode === "write"
      ? ["-p", prompt, "--allowedTools", "Read,Edit,Write,MultiEdit,Glob,Grep,LS,Bash", "--output-format", "stream-json"]
      : ["-p", prompt, "--allowedTools", "Read", "--output-format", "stream-json"];
    if (guardrailBlock) {
      args.push("--append-system-prompt", guardrailBlock);
    }
    return {
      bin,
      args,
      env: buildCliEnv(extraEnv),
      streamJson: true,
      resolvedEngine: "claude code",
    };
  }

  return { error: `Nieznany silnik CLI: ${harnessId}` };
}

/**
 * Uruchom wybrany silnik CLI lub tryb równoległej Areny (do 3 silników read-only).
 */
export async function runCliHarness({
  harnessId,
  harnessIds,
  prompt,
  repoRoot,
  mode = "read_only",
  effort = "medium",
  sandbox,
  agyModel,
  isolateInWorktree = true,
  onStreamEvent = null,
  runtimeKeys = {},
  timeoutMs = 120_000,
  signal,
}) {
  const id = String(harnessId || "").trim();
  if (!SUPPORTED_HARNESS_IDS.has(id)) {
    return redactDeep({ ok: false, error: `Niedozwolony lub nieznany silnik CLI: "${id}".` }).value;
  }
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt && id !== "codex") {
    return { ok: false, error: "Podaj treść zadania dla silnika kodującego." };
  }
  const safeTimeout = Math.max(5_000, Math.min(240_000, Number(timeoutMs) || 120_000));
  const guardrailBlock = buildGuardrailPromptBlock(loadGuardrailConfig(repoRoot));

  if (id === "arena") {
    const statusSnap = getHarnessesAndAccountsStatus({ runtimeKeys });
    const readyIds = statusSnap.harnesses
      .filter((h) => h.status === "ready" && h.id !== "gemini_cli" && h.id !== "claude_ultra")
      .map((h) => h.id);
    const requested = Array.isArray(harnessIds) && harnessIds.length
      ? harnessIds.filter((x) => SUPPORTED_HARNESS_IDS.has(x) && x !== "arena").slice(0, 3)
      : readyIds.slice(0, 3);
    if (!requested.length) {
      return { ok: false, harnessId: "arena", error: "Brak gotowych silników CLI do uruchomienia Areny." };
    }
    const results = await Promise.all(
      requested.map(async (subId) => {
        const spec = buildSingleHarnessInvocation({ harnessId: subId, prompt: cleanPrompt, mode: "read_only", effort, agyModel, guardrailBlock, runtimeKeys });
        if (spec.error) {
          return { harnessId: subId, ok: false, exitCode: -1, durationMs: 0, stdout: "", stderr: spec.error, resolvedEngine: subId, events: [] };
        }
        const execRes = await execHarnessCommand({
          bin: spec.bin,
          args: spec.args,
          cwd: repoRoot,
          env: spec.env,
          timeoutMs: safeTimeout,
          signal,
          streamJson: spec.streamJson,
          onStreamEvent,
        });
        return { harnessId: subId, resolvedEngine: spec.resolvedEngine, ...execRes };
      }),
    );
    const payload = {
      ok: results.some((r) => r.ok),
      harnessId: "arena",
      mode: "read_only",
      results,
      gitStatus: "",
      gitDiff: "",
    };
    return redactDeep(payload).value;
  }

  const spec = buildSingleHarnessInvocation({ harnessId: id, prompt: cleanPrompt, mode, effort, sandbox, agyModel, guardrailBlock, runtimeKeys });
  if (spec.error) {
    return redactDeep({ ok: false, harnessId: id, error: spec.error }).value;
  }

  // Izolacja write w git worktree (chroni główne drzewo robocze przed zepsuciem!)
  let wt = null;
  let execCwd = repoRoot;
  if (mode === "write" && isolateInWorktree && isGitWorktreeCapable(repoRoot)) {
    try {
      wt = createIsolatedWorktree({
        repoRoot,
        storageDir: path.join(repoRoot, ".jarvis-forge"),
        taskId: `cli-${id}-${Date.now()}`,
      });
      execCwd = wt.worktreePath;
    } catch {
      wt = null;
      execCwd = repoRoot;
    }
  }

  const execRes = await execHarnessCommand({
    bin: spec.bin,
    args: spec.args,
    cwd: execCwd,
    env: spec.env,
    timeoutMs: safeTimeout,
    signal,
    streamJson: spec.streamJson,
    onStreamEvent,
  });

  let gitSnap = { gitStatus: "", gitDiff: "" };
  let safetyReport = null;
  let worktreeMerged = false;
  if (wt) {
    const changes = listWorktreeChanges(wt);
    gitSnap = captureGitSnapshot(wt.worktreePath);
    safetyReport = validateWorktreeSafety(wt.worktreePath, changes);
    if (execRes.ok && safetyReport.ok && changes.length > 0) {
      const mRes = mergeWorktreesIntoRepo(repoRoot, [wt]);
      worktreeMerged = Boolean(mRes.ok);
    }
    try { cleanupWorktree(wt); } catch { /* ignore */ }
  } else if (mode === "write") {
    gitSnap = captureGitSnapshot(repoRoot);
  }

  const payload = {
    harnessId: id,
    resolvedEngine: spec.resolvedEngine,
    mode,
    ...execRes,
    gitStatus: gitSnap.gitStatus,
    gitDiff: gitSnap.gitDiff,
    ...(safetyReport ? { safetyReport, worktreeMerged } : {}),
  };
  return redactDeep(payload).value;
}

/**
 * Uruchom interaktywne okno terminala X11 z logowaniem OAuth dla wybranego silnika z białej listy.
 */
export function launchInteractiveHarnessLogin({ harnessId }) {
  const id = String(harnessId || "").trim();
  if (!LOGIN_ALLOWED_HARNESS_IDS.has(id)) {
    return { ok: false, error: `Logowanie interaktywne nie jest obsługiwane dla "${id}".` };
  }
  const cmdMap = {
    antigravity: { bin: findBinary(["agy"]), args: [] },
    codex: { bin: findBinary(["codex"]), args: ["login"] },
    gemini_cli: { bin: findBinary(["gemini"]), args: [] },
    claude_code: { bin: findBinary(["claude"]), args: [] },
    github_cli: { bin: findBinary(["gh"]), args: ["auth", "login", "--web", "-p", "https"] },
  };
  const target = cmdMap[id];
  if (!target || !target.bin) {
    return { ok: false, error: `Nie znaleziono zainstalowanej binarki dla "${id}".` };
  }

  const termBin = findBinary(["qterminal", "x-terminal-emulator", "lxterminal", "xterm"]);
  if (!termBin) {
    return {
      ok: false,
      error: `Brak emulatora terminala X11. Uruchom ręcznie: ${path.basename(target.bin)} ${target.args.join(" ")}`.trim(),
    };
  }

  const termName = path.basename(termBin);
  const termArgs = termName === "lxterminal"
    ? ["-e", [target.bin, ...target.args].join(" ")]
    : ["-e", target.bin, ...target.args];

  try {
    const child = spawn(termBin, termArgs, {
      detached: true,
      stdio: "ignore",
      shell: false,
      env: buildCliEnv(),
    });
    child.unref();
    return {
      ok: true,
      harnessId: id,
      terminal: termName,
      message: `Otwarto terminal (${termName}) z logowaniem dla ${id}. Dokończ OAuth w Google Chrome.`,
    };
  } catch (e) {
    return { ok: false, error: `Nie udało się otworzyć terminala: ${e instanceof Error ? e.message : String(e)}` };
  }
}
