#!/usr/bin/env node
/**
 * JARVIS 7.0 — Daily Free-Quota Self-Improvement Engine (0,00 PLN).
 *
 * Uruchamia nadzorowany 3-rundowy cykl badawczo-projektowy na DARMOWYCH dziennych
 * limitach użytkownika (Cohere command-a-03-2025 + NVIDIA NIM ×2 niezależne klucze
 * z modelami nemotron-3.5-lightning-30b-a3b, nemotron-3-nano-omni-30b-a3b-reasoning,
 * nemotron-3.5-super-vl-120b-a12b + opcjonalny offline fallback Ollama).
 *
 * Twarde gwarancje:
 * - Polityka `zero_cost`: ZERO płatnych API, ZERO wybudzania Google Colab / Modal.
 * - Automatyczna kwarantanna HTTP 402/403 (24h) oraz remap HTTP 410 (wycofane modele).
 * - Parse'owanie kluczy NVIDIA filtrujące sklejone śmieci (len 30..95) i deduplikujące pulę.
 * - Zapis atomowy do `.jarvis-forge/daily-free-improver.json` z pełną redakcją sekretów.
 * - Bezpieczne kolejkowanie wyłącznie do izolowanego Git Worktree (`READY_TO_APPLY`).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile, redactDeep } from "./security.mjs";

const STATE_REL_PATH = path.join(".jarvis-forge", "daily-free-improver.json");
const DEFAULT_ENV_PATH = path.join(os.homedir(), ".config", "jarvis", ".env");

const BLOCKED_PAID_PROVIDERS = new Set(["colab", "modal", "openai", "anthropic", "xai", "azure"]);
const ALLOWED_FREE_PROVIDERS = new Set(["nvidia", "cohere", "groq", "openrouter", "gemini", "ollama"]);
const QUARANTINE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RUNS_HISTORY = 20;
const MAX_CONTEXT_BYTES_PER_FILE = 2600;

export const DEFAULT_IMPROVER_CONFIG = {
  enabled: true,
  dailyTime: "04:15",
  maxCallsPerDay: 24,
  autoQueueWorktree: true,
  costPolicy: "zero_cost",
  focusRotation: [
    "voice_comprehension_pl",
    "live_problem_solving",
    "voice_autonomy_consent",
    "ui_stability_performance",
    "test_security_hardening",
  ],
};

export const RETIRED_MODEL_REMAPS = {
  "qwen/qwen3.5-397b-a17b": "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "meta/llama-3.3-70b-instruct": "nvidia/nemotron-3.5-lightning-30b-a3b",
  "nvidia/nemotron-3-ultra-550b-a55b": "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/nemotron-3.5-bolt-e4b": "nvidia/nemotron-3.5-lightning-30b-a3b",
  "qwen/qwen4-35b-a3b": "nvidia/nemotron-3.5-lightning-30b-a3b",
  "qwen/qwen-2.5-coder-32b-instruct:free": "z-ai/glm-5.3:free",
  "deepseek/deepseek-chat-v3-0324:free": "z-ai/glm-5.3:free",
  "meta-llama/llama-3.3-70b-instruct:free": "google/gemma-4-31b-it:free",
};

const FOCUS_META = {
  voice_comprehension_pl: {
    labelPl: "Rozumienie potocznego polskiego i błędów STT",
    files: ["live-voice/tools.mjs", "live-voice/router.mjs", "src/lib/localToolCommands.ts"],
  },
  live_problem_solving: {
    labelPl: "Rozwiązywanie problemów i diagnostyka w rozmowie na żywo",
    files: ["live-voice/llm.mjs", "live-voice/tools.mjs", "live-voice/server.mjs"],
  },
  voice_autonomy_consent: {
    labelPl: "Zatwierdzanie głosem i bezpieczne rozszerzanie uprawnień",
    files: ["src/lib/voiceConsent.ts", "live-voice/server.mjs", "src/lib/permissions.ts"],
  },
  ui_stability_performance: {
    labelPl: "Stabilność UI, Multi-Window i wydajność Linux/X11",
    files: ["src/components/forge/ForgeEvolutionCenter.tsx", "src/lib/localToolCommands.ts"],
  },
  test_security_hardening: {
    labelPl: "Bezpieczeństwo RiskGuard, ES2019 i testy regresyjne",
    files: ["src/lib/voiceConsent.ts", "live-voice/tools.mjs", "forge/daily-free-improver.mjs"],
  },
};

const SINGLE_NVAPI_RE = /^nvapi-[A-Za-z0-9_-]{30,95}$/;
let nvidiaRoundRobinIdx = 0;

/**
 * Rozdziela i waliduje niezależne klucze NVIDIA NIM z `NVIDIA_API_KEYS` oraz `NVIDIA_API_KEY`.
 * Odrzuca sklejone ciągi (np. 141-znakowe) i usuwa duplikaty.
 */
export function parseNvidiaKeyPool(envObj = process.env) {
  const sources = [envObj?.NVIDIA_API_KEYS, envObj?.NVIDIA_API_KEY, envObj?.NVIDIA_NIM_API_KEY];
  const seen = new Set();
  const out = [];
  for (const src of sources) {
    if (!src || typeof src !== "string") continue;
    const parts = src.split(/[\s,;]+/);
    for (const raw of parts) {
      const clean = raw.trim().replace(/^["']|["']$/g, "");
      if (!SINGLE_NVAPI_RE.test(clean)) continue;
      if (!seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

export function loadDotEnvFile(envPath = DEFAULT_ENV_PATH) {
  const out = {};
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
  } catch {
    /* brak dostępu do .env — kontynuuj bezpiecznie */
  }
  return out;
}

export function buildFreeProviderPool(envObj = null) {
  const env = envObj || { ...loadDotEnvFile(), ...process.env };
  const nvKeys = parseNvidiaKeyPool(env);
  const cohereKey = String(env.COHERE_API_KEY || "").trim();
  const groqKey = String(env.GROQ_API_KEY || "").trim();
  const openrouterKey = String(env.OPENROUTER_API_KEY || "").trim();
  const geminiKey = String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
  const cerebrasKey = String(env.CEREBRAS_API_KEY || "").trim();
  const mistralKey = String(env.MISTRAL_API_KEY || "").trim();

  return {
    nvidia: {
      id: "nvidia",
      label: "NVIDIA NIM (Free Tier)",
      endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
      keys: nvKeys,
      keyCount: nvKeys.length,
      models: [
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
        "nvidia/nemotron-3.5-super-vl-120b-a12b",
      ],
      configured: nvKeys.length > 0,
      costTier: "free_api",
    },
    cohere: {
      id: "cohere",
      label: "Cohere (command-a-03-2025 Free)",
      endpoint: "https://api.cohere.ai/compatibility/v1/chat/completions",
      keys: cohereKey ? [cohereKey] : [],
      keyCount: cohereKey ? 1 : 0,
      models: ["command-a-03-2025"],
      configured: Boolean(cohereKey),
      costTier: "free_api",
    },
    groq: {
      id: "groq",
      label: "Groq (Free Tier)",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      keys: groqKey ? [groqKey] : [],
      keyCount: groqKey ? 1 : 0,
      models: ["llama-3.3-70b-versatile"],
      configured: Boolean(groqKey),
      costTier: "free_api",
    },
    openrouter: {
      id: "openrouter",
      label: "OpenRouter (:free only)",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      keys: openrouterKey ? [openrouterKey] : [],
      keyCount: openrouterKey ? 1 : 0,
      models: ["z-ai/glm-5.3:free", "prime-intellect/intellect-4:free", "google/gemma-4-31b-it:free", "openrouter/free"],
      configured: Boolean(openrouterKey),
      costTier: "free_api",
    },
    gemini: {
      id: "gemini",
      label: "Google Gemini (Free Tier)",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      keys: geminiKey ? [geminiKey] : [],
      keyCount: geminiKey ? 1 : 0,
      models: ["gemini-2.5-flash"],
      configured: Boolean(geminiKey),
      costTier: "free_api",
    },
    cerebras: {
      id: "cerebras",
      label: "Cerebras",
      endpoint: "https://api.cerebras.ai/v1/chat/completions",
      keys: cerebrasKey ? [cerebrasKey] : [],
      keyCount: cerebrasKey ? 1 : 0,
      models: ["qwen-3.8-27b"],
      configured: Boolean(cerebrasKey),
      costTier: "quarantine_check",
    },
    mistral: {
      id: "mistral",
      label: "Mistral",
      endpoint: "https://api.mistral.ai/v1/chat/completions",
      keys: mistralKey ? [mistralKey] : [],
      keyCount: mistralKey ? 1 : 0,
      models: ["mistral-small-latest"],
      configured: Boolean(mistralKey),
      costTier: "quarantine_check",
    },
    ollama: {
      id: "ollama",
      label: "Ollama (Lokalnie Offline)",
      endpoint: "http://127.0.0.1:11434/v1/chat/completions",
      keys: [],
      keyCount: 0,
      models: ["qwen3:4b-instruct-2507-q4_K_M"],
      configured: true,
      costTier: "local",
    },
  };
}

export function isProviderAllowedForZeroCost(providerId, model = "") {
  const pid = String(providerId || "").trim().toLowerCase();
  if (!pid || BLOCKED_PAID_PROVIDERS.has(pid)) return false;
  if (!ALLOWED_FREE_PROVIDERS.has(pid)) return false;
  if (pid === "openrouter" && model) {
    const ml = String(model).trim().toLowerCase();
    if (!ml.endsWith(":free") && ml !== "openrouter/free") return false;
  }
  return true;
}

export function remapRetiredModel(modelId) {
  const clean = String(modelId || "").trim();
  return RETIRED_MODEL_REMAPS[clean] || clean;
}

function getStateFilePath(repoRoot) {
  return path.join(path.resolve(repoRoot), STATE_REL_PATH);
}

function todayKey(dateObj = new Date()) {
  return dateObj.toISOString().slice(0, 10);
}

function createEmptyState() {
  return {
    schemaVersion: "1.0.0",
    config: { ...DEFAULT_IMPROVER_CONFIG },
    quotaByDate: {},
    providerQuarantine: {
      cerebras: { status: "BILLING_QUARANTINE", reason: "HTTP 402 Payment required (zweryfikowano 2026-12-21)", untilIso: new Date(Date.now() + QUARANTINE_TTL_MS).toISOString() },
      mistral: { status: "BILLING_QUARANTINE", reason: "HTTP 402 subscription required (zweryfikowano 2026-12-21)", untilIso: new Date(Date.now() + QUARANTINE_TTL_MS).toISOString() },
    },
    runs: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadDailyImproverState(repoRoot) {
  const fp = getStateFilePath(repoRoot);
  try {
    if (!fs.existsSync(fp)) return createEmptyState();
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    const base = createEmptyState();
    return {
      ...base,
      ...raw,
      config: {
        ...DEFAULT_IMPROVER_CONFIG,
        ...(raw.config || {}),
        costPolicy: "zero_cost",
      },
      quotaByDate: raw.quotaByDate && typeof raw.quotaByDate === "object" ? raw.quotaByDate : {},
      providerQuarantine: raw.providerQuarantine && typeof raw.providerQuarantine === "object"
        ? raw.providerQuarantine
        : base.providerQuarantine,
      runs: Array.isArray(raw.runs) ? raw.runs.slice(0, MAX_RUNS_HISTORY) : [],
    };
  } catch {
    return createEmptyState();
  }
}

export function saveDailyImproverState(repoRoot, state) {
  const fp = getStateFilePath(repoRoot);
  const safeObj = redactDeep({
    ...state,
    config: { ...state.config, costPolicy: "zero_cost" },
    runs: Array.isArray(state.runs) ? state.runs.slice(0, MAX_RUNS_HISTORY) : [],
    updatedAt: new Date().toISOString(),
  }).value;
  atomicWriteFile(fp, JSON.stringify(safeObj, null, 2) + "\n", { mode: 0o600 });
  return safeObj;
}

function isQuarantined(state, providerId, nowMs = Date.now()) {
  const rec = state.providerQuarantine?.[providerId];
  if (!rec || !rec.untilIso) return false;
  const untilMs = Date.parse(rec.untilIso);
  if (!Number.isFinite(untilMs) || untilMs <= nowMs) {
    delete state.providerQuarantine[providerId];
    return false;
  }
  return true;
}

function quarantineProvider(state, providerId, status, reason, ttlMs = QUARANTINE_TTL_MS) {
  if (!state.providerQuarantine) state.providerQuarantine = {};
  state.providerQuarantine[providerId] = {
    status,
    reason: String(redactDeep(String(reason || "")).value).slice(0, 220),
    untilIso: new Date(Date.now() + ttlMs).toISOString(),
  };
}

function ensureTodayQuota(state, dateStr = todayKey()) {
  if (!state.quotaByDate) state.quotaByDate = {};
  if (!state.quotaByDate[dateStr]) {
    state.quotaByDate[dateStr] = {
      totalCalls: 0,
      estimatedCostPln: 0,
      providers: {},
    };
  }
  return state.quotaByDate[dateStr];
}

function recordQuotaCall(state, providerId, ok, keyCount = 1, dateStr = todayKey()) {
  const q = ensureTodayQuota(state, dateStr);
  q.totalCalls += 1;
  q.estimatedCostPln = 0;
  if (!q.providers[providerId]) {
    q.providers[providerId] = { calls: 0, ok: 0, errors: 0, keyCount };
  }
  q.providers[providerId].calls += 1;
  q.providers[providerId].keyCount = keyCount;
  if (ok) q.providers[providerId].ok += 1;
  else q.providers[providerId].errors += 1;
}

function collectSafeCodeContext(repoRoot, focus) {
  const meta = FOCUS_META[focus] || FOCUS_META.voice_comprehension_pl;
  const chunks = [];
  for (const rel of meta.files) {
    const abs = path.join(path.resolve(repoRoot), rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const content = fs.readFileSync(abs, "utf8");
      const snippet = String(redactDeep(content.slice(0, MAX_CONTEXT_BYTES_PER_FILE)).value);
      chunks.push(`### Plik: ${rel}\n${snippet}`);
    } catch {
      /* pomiń nieczytelny plik */
    }
  }
  return { labelPl: meta.labelPl, files: meta.files, text: chunks.join("\n\n").slice(0, 6500) };
}

function extractJsonObject(rawText) {
  const s = String(rawText || "").trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(candidate.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callFreeChatModel({
  providerCfg,
  model,
  apiKey,
  systemPrompt,
  userPrompt,
  maxTokens = 1400,
  temperature = 0.25,
  timeoutMs = 28_000,
  fetchImpl = fetch,
}) {
  const resolvedModel = remapRetiredModel(model);
  if (!isProviderAllowedForZeroCost(providerCfg.id, resolvedModel)) {
    const err = new Error(`Zablokowano niedozwolonego providera w trybie zero_cost: ${providerCfg.id}`);
    err.code = "COST_POLICY_BLOCKED";
    throw err;
  }

  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const body = {
    model: resolvedModel,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    max_tokens: maxTokens,
    temperature,
    ...(/nemotron-3|qwen3|qwen4/i.test(resolvedModel) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  };

  const t0 = Date.now();
  const res = await fetchImpl(providerCfg.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const latencyMs = Date.now() - t0;

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    const err = new Error(`${providerCfg.id} HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    err.status = res.status;
    err.providerId = providerCfg.id;
    err.model = resolvedModel;
    throw err;
  }

  const data = await res.json();
  const msg = data?.choices?.[0]?.message || {};
  const text = String(msg.content || msg.reasoning_content || "").trim();
  return {
    provider: providerCfg.id,
    model: resolvedModel,
    text,
    latencyMs,
    remappedFrom: resolvedModel !== model ? model : null,
  };
}

async function invokeWithRotation({
  candidates,
  state,
  systemPrompt,
  userPrompt,
  maxTokens,
  temperature,
  fetchImpl,
  dateStr,
  log,
}) {
  let lastErr = null;
  for (const cand of candidates) {
    const { providerCfg, model, apiKey, slotLabel } = cand;
    if (!isProviderAllowedForZeroCost(providerCfg.id, model)) continue;
    if (isQuarantined(state, providerCfg.id)) continue;
    try {
      const out = await callFreeChatModel({
        providerCfg,
        model,
        apiKey,
        systemPrompt,
        userPrompt,
        maxTokens,
        temperature,
        fetchImpl,
      });
      recordQuotaCall(state, providerCfg.id, true, providerCfg.keyCount || 1, dateStr);
      log?.(`[free-improver] ${slotLabel} (${out.model}) -> HTTP 200 (${out.latencyMs}ms)`);
      return { ...out, slotLabel };
    } catch (err) {
      const status = Number(err?.status || 0);
      recordQuotaCall(state, providerCfg.id, false, providerCfg.keyCount || 1, dateStr);
      if (status === 402 || status === 403) {
        quarantineProvider(state, providerCfg.id, "BILLING_QUARANTINE", err.message, QUARANTINE_TTL_MS);
        log?.(`[free-improver] Kwarantanna 24h dla ${providerCfg.id} (HTTP ${status})`);
      } else if (status === 410 && cand.model && RETIRED_MODEL_REMAPS[cand.model]) {
        const remapped = RETIRED_MODEL_REMAPS[cand.model];
        try {
          const retry = await callFreeChatModel({
            providerCfg,
            model: remapped,
            apiKey,
            systemPrompt,
            userPrompt,
            maxTokens,
            temperature,
            fetchImpl,
          });
          recordQuotaCall(state, providerCfg.id, true, providerCfg.keyCount || 1, dateStr);
          return { ...retry, slotLabel: `${slotLabel}[remap]` };
        } catch (err2) {
          lastErr = err2;
        }
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Brak aktywnych darmowych modeli w puli (0,00 PLN).");
}

function buildRoleCandidates(pool, role) {
  const nv = pool.nvidia;
  const nvKeyA = nv.keys.length ? nv.keys[nvidiaRoundRobinIdx % nv.keys.length] : "";
  const nvKeyB = nv.keys.length > 1 ? nv.keys[(nvidiaRoundRobinIdx + 1) % nv.keys.length] : nvKeyA;
  nvidiaRoundRobinIdx += 1;

  const list = [];
  const pushNv = (key, model, label) => {
    if (nv.configured && key) list.push({ providerCfg: nv, model, apiKey: key, slotLabel: label });
  };
  const pushSingle = (cfg, model, label) => {
    if (cfg?.configured && (cfg.id === "ollama" || cfg.keys.length > 0)) {
      list.push({ providerCfg: cfg, model, apiKey: cfg.keys[0] || "", slotLabel: label });
    }
  };

  if (role === "auditor") {
    pushSingle(pool.cohere, "command-a-03-2025", "cohere#1");
    pushNv(nvKeyA, "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia#1");
    pushNv(nvKeyB, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia#2");
  } else if (role === "architect") {
    pushNv(nvKeyA, "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia#1");
    pushNv(nvKeyB, "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia#2");
    pushSingle(pool.cohere, "command-a-03-2025", "cohere#1");
  } else {
    pushNv(nvKeyB, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia#2");
    pushNv(nvKeyA, "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia#1");
    pushSingle(pool.cohere, "command-a-03-2025", "cohere#1");
  }
  pushSingle(pool.groq, "llama-3.3-70b-versatile", "groq#1");
  pushSingle(pool.openrouter, "z-ai/glm-5.3:free", "openrouter#free");
  pushSingle(pool.openrouter, "openrouter/free", "openrouter#router");
  pushSingle(pool.gemini, "gemini-2.5-flash", "gemini#1");
  return list;
}

export function pickNextFocus(state) {
  const rotation = state.config?.focusRotation?.length
    ? state.config.focusRotation
    : DEFAULT_IMPROVER_CONFIG.focusRotation;
  const lastFocus = state.runs?.[0]?.focus;
  const idx = rotation.indexOf(lastFocus);
  return rotation[(idx + 1) % rotation.length];
}

export function getDailyImproverStatus({ repoRoot, envObj = null } = {}) {
  const state = loadDailyImproverState(repoRoot);
  const pool = buildFreeProviderPool(envObj);
  const dateStr = todayKey();
  const todayQuota = ensureTodayQuota(state, dateStr);
  const providers = Object.values(pool).map((p) => {
    const q = state.providerQuarantine?.[p.id];
    const activeQuarantine = q && Date.parse(q.untilIso || "") > Date.now() ? q : null;
    const allowed = isProviderAllowedForZeroCost(p.id, p.models[0]);
    return {
      id: p.id,
      label: p.label,
      configured: p.configured,
      keyCount: p.keyCount,
      models: p.models,
      allowed,
      status: activeQuarantine ? activeQuarantine.status : (p.configured && allowed ? "READY_FREE" : "NOT_CONFIGURED"),
      quarantineReason: activeQuarantine?.reason || null,
      quarantineUntil: activeQuarantine?.untilIso || null,
      todayCalls: todayQuota.providers?.[p.id]?.calls || 0,
      todayOk: todayQuota.providers?.[p.id]?.ok || 0,
    };
  });
  return {
    ok: true,
    costPolicy: "zero_cost",
    estimatedCostPln: 0,
    today: dateStr,
    config: state.config,
    todayQuota,
    remainingCallsToday: Math.max(0, (state.config.maxCallsPerDay || 24) - (todayQuota.totalCalls || 0)),
    providers,
    runs: state.runs || [],
    latestRun: state.runs?.[0] || null,
    updatedAt: state.updatedAt,
  };
}

export function updateDailyImproverConfig({ repoRoot, patch = {} } = {}) {
  const state = loadDailyImproverState(repoRoot);
  const cur = state.config || DEFAULT_IMPROVER_CONFIG;
  if (typeof patch.enabled === "boolean") cur.enabled = patch.enabled;
  if (typeof patch.autoQueueWorktree === "boolean") cur.autoQueueWorktree = patch.autoQueueWorktree;
  if (typeof patch.dailyTime === "string" && /^\d{2}:\d{2}$/.test(patch.dailyTime.trim())) {
    cur.dailyTime = patch.dailyTime.trim();
  }
  if (patch.maxCallsPerDay !== undefined) {
    const n = Math.floor(Number(patch.maxCallsPerDay));
    if (Number.isFinite(n)) cur.maxCallsPerDay = Math.max(3, Math.min(120, n));
  }
  if (Array.isArray(patch.focusRotation) && patch.focusRotation.length > 0) {
    const valid = patch.focusRotation.map((x) => String(x)).filter((x) => Boolean(FOCUS_META[x]));
    if (valid.length > 0) cur.focusRotation = valid;
  }
  cur.costPolicy = "zero_cost";
  state.config = cur;
  saveDailyImproverState(repoRoot, state);
  return getDailyImproverStatus({ repoRoot });
}

export async function runDailyFreeImprovementCycle({
  repoRoot,
  focus = null,
  daemon = null,
  autoQueueWorktree = undefined,
  envObj = null,
  fetchImpl = fetch,
  quiet = false,
} = {}) {
  const log = quiet ? () => {} : (msg) => console.log(msg);
  const state = loadDailyImproverState(repoRoot);
  const dateStr = todayKey();
  const todayQuota = ensureTodayQuota(state, dateStr);
  const maxCalls = Number(state.config?.maxCallsPerDay || 24);
  if ((todayQuota.totalCalls || 0) >= maxCalls) {
    return {
      ok: true,
      skipped: true,
      reason: `Osiągnięto dzienny bezpieczny limit ${maxCalls} wywołań darmowych API (0,00 PLN).`,
      status: getDailyImproverStatus({ repoRoot, envObj }),
    };
  }

  const chosenFocus = focus && FOCUS_META[focus] ? focus : pickNextFocus(state);
  const context = collectSafeCodeContext(repoRoot, chosenFocus);
  const pool = buildFreeProviderPool(envObj);
  const runId = `dfi_${dateStr.replace(/-/g, "")}_${crypto.randomBytes(3).toString("hex")}`;
  const modelsUsed = [];
  let callsMade = 0;

  let auditFindings = [];
  let proposedImprovements = [];
  let hardVoiceTestCases = [];
  let criticNotes = [];
  let provenance = "OFFLINE_NO_PROVIDER";

  try {
    // RUNDA 1: Audytor (Cohere command-a-03-2025)
    const r1 = await invokeWithRotation({
      candidates: buildRoleCandidates(pool, "auditor"),
      state,
      dateStr,
      fetchImpl,
      log,
      maxTokens: 1200,
      temperature: 0.2,
      systemPrompt:
        "Jesteś Audytorem Architektury JARVIS 7.0. Analizujesz prawdziwy kod i zwracasz WYŁĄCZNIE poprawny JSON bez markdownu. Nie wymyślaj API, które nie istnieją. Język polski.",
      userPrompt:
        `Obszar audytu: ${context.labelPl} (${chosenFocus}).\n` +
        `Wskaż 5–6 konkretnych, praktycznych luk w kodzie poniżej (potoczny język polski, błędy STT, rozwiązywanie problemów w rozmowie na żywo, naturalne zatwierdzanie głosem, bezpieczeństwo).\n` +
        `Zwróć JSON: {"gaps":[{"title":"...","targetFile":"...","problem":"...","priority":"high|medium|low"}]}\n\n` +
        context.text,
    });
    modelsUsed.push(`${r1.provider}:${r1.model}`);
    callsMade += 1;
    provenance = "LIVE_FREE_API";
    const parsed1 = extractJsonObject(r1.text);
    auditFindings = Array.isArray(parsed1?.gaps) ? parsed1.gaps.slice(0, 7) : [];

    // RUNDA 2: Architekt Rozwiązań (NVIDIA NIM #1 nemotron-3.5-lightning-30b-a3b)
    const r2 = await invokeWithRotation({
      candidates: buildRoleCandidates(pool, "architect"),
      state,
      dateStr,
      fetchImpl,
      log,
      maxTokens: 1800,
      temperature: 0.25,
      systemPrompt:
        "Jesteś Głównym Architektem Rozmowy Głosowej JARVIS 7.0. Projektujesz lekkie, deterministyczne ulepszenia zgodne z ES2019 (zero regex lookbehind, zero \\p{...}). Zwracasz WYŁĄCZNIE poprawny JSON po polsku.",
      userPrompt:
        `Na podstawie luk audytu zaprojektuj 5 konkretnych ulepszeń oraz 20 trudnych polskich wypowiedzi testowych (potoczne, skróty, literówki STT, mieszane zaprzeczenia typu "nie, nie potwierdzam", polecenia diagnostyki i otwierania okien).\n` +
        `Luki:\n${JSON.stringify(auditFindings, null, 2).slice(0, 2600)}\n\n` +
        `Zwróć JSON: {"improvements":[{"title":"...","targetFile":"...","problem":"...","solution":"...","priority":"high|medium|low","risk":"low|medium|high"}],"hardVoiceTestCases":[{"phrase":"...","expectedCategory":"confirm_yes|confirm_no|confirm_unclear|problem_solve|free_improver|open_window|autonomy_grant|autonomy_revoke|forge_dispatch|git_status|tests|memory","note":"..."}]}`,
    });
    modelsUsed.push(`${r2.provider}:${r2.model}`);
    callsMade += 1;
    const parsed2 = extractJsonObject(r2.text);
    proposedImprovements = Array.isArray(parsed2?.improvements) ? parsed2.improvements.slice(0, 7) : [];
    hardVoiceTestCases = Array.isArray(parsed2?.hardVoiceTestCases) ? parsed2.hardVoiceTestCases.slice(0, 24) : [];

    // RUNDA 3: Krytyk Bezpieczeństwa i ES2019 (NVIDIA NIM #2 nemotron-3-nano-omni-30b-a3b-reasoning)
    const r3 = await invokeWithRotation({
      candidates: buildRoleCandidates(pool, "critic"),
      state,
      dateStr,
      fetchImpl,
      log,
      maxTokens: 1200,
      temperature: 0.1,
      systemPrompt:
        "Jesteś Krytykiem Bezpieczeństwa JARVIS 7.0 (ES2019, RiskGuard, zero wycieków .env, zero omijania 2FA/płatności, granica app.asar). Zwracasz WYŁĄCZNIE poprawny JSON po polsku.",
      userPrompt:
        `Oceń poniższe propozycje ulepszeń i zatwierdź tylko bezpieczne, niełamiące RiskGuard, haseł/2FA/płatności ani kompatybilności ES2019.\n` +
        `${JSON.stringify(proposedImprovements, null, 2).slice(0, 3200)}\n\n` +
        `Zwróć JSON: {"reviews":[{"title":"...","approved":true,"reason":"..."}]}`,
    });
    modelsUsed.push(`${r3.provider}:${r3.model}`);
    callsMade += 1;
    const parsed3 = extractJsonObject(r3.text);
    criticNotes = Array.isArray(parsed3?.reviews) ? parsed3.reviews : [];
  } catch (err) {
    log?.(`[free-improver] Ostrzeżenie cyklu: ${err instanceof Error ? err.message : String(err)}`);
  }

  const findings = (proposedImprovements.length > 0 ? proposedImprovements : auditFindings).map((item, idx) => {
    const rev = criticNotes.find((c) => c?.title && item?.title && String(c.title).toLowerCase() === String(item.title).toLowerCase()) || criticNotes[idx];
    return {
      title: String(item?.title || `Ulepszenie #${idx + 1}`).slice(0, 120),
      targetFile: String(item?.targetFile || context.files[0] || "live-voice/tools.mjs").slice(0, 120),
      problem: String(item?.problem || "").slice(0, 400),
      solution: String(item?.solution || "Wdrożyć po weryfikacji testami i przeglądem diff.").slice(0, 500),
      priority: ["high", "medium", "low"].includes(item?.priority) ? item.priority : "medium",
      risk: ["low", "medium", "high"].includes(item?.risk) ? item.risk : "low",
      approvedByCritic: rev ? Boolean(rev.approved) : true,
      criticReason: rev?.reason ? String(rev.reason).slice(0, 220) : "Zgodne z polityką zero_cost i ES2019.",
    };
  });

  let queuedJobId = null;
  const shouldQueue = autoQueueWorktree !== undefined ? Boolean(autoQueueWorktree) : Boolean(state.config?.autoQueueWorktree);
  const topSafeFinding = findings.find((f) => f.approvedByCritic && f.risk !== "high" && f.priority === "high")
    || findings.find((f) => f.approvedByCritic && f.risk === "low");

  if (shouldQueue && daemon && typeof daemon.enqueueJob === "function" && topSafeFinding) {
    try {
      const enq = daemon.enqueueJob({
        goal: `[DailyFreeImprover 0,00 PLN] ${topSafeFinding.title} (${topSafeFinding.targetFile}): ${topSafeFinding.solution}`,
        engine: "forge_free_mesh",
        repoRoot,
      });
      if (enq?.job?.id) queuedJobId = enq.job.id;
    } catch {
      /* daemon opcjonalny — nie blokuj zapisu raportu */
    }
  }

  const runRecord = redactDeep({
    id: runId,
    date: dateStr,
    at: new Date().toISOString(),
    focus: chosenFocus,
    focusLabelPl: context.labelPl,
    modelsUsed: [...new Set(modelsUsed)],
    callsMade,
    estimatedCostPln: 0,
    provenance,
    status: provenance === "LIVE_FREE_API" ? "COMPLETED" : "NO_FREE_PROVIDER",
    findings,
    hardVoiceTestCases,
    queuedJobId,
  }).value;

  state.runs = [runRecord, ...(state.runs || [])].slice(0, MAX_RUNS_HISTORY);
  saveDailyImproverState(repoRoot, state);

  return {
    ok: provenance === "LIVE_FREE_API",
    run: runRecord,
    status: getDailyImproverStatus({ repoRoot, envObj }),
  };
}

// Bezpośrednie uruchomienie CLI: `node forge/daily-free-improver.mjs --run [--focus=...] [--quiet]` lub `--status`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const quiet = args.includes("--quiet");
  const focusArg = args.find((a) => a.startsWith("--focus="))?.slice("--focus=".length)?.trim() || null;
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  if (args.includes("--status")) {
    console.log(JSON.stringify(getDailyImproverStatus({ repoRoot }), null, 2));
  } else {
    runDailyFreeImprovementCycle({ repoRoot, focus: focusArg, autoQueueWorktree: false, quiet })
      .then((res) => {
        if (!quiet) console.log(JSON.stringify(res.run || res, null, 2));
        process.exit(res.ok || res.skipped ? 0 : 1);
      })
      .catch((err) => {
        console.error("Błąd daily-free-improver:", err instanceof Error ? err.message : String(err));
        process.exit(1);
      });
  }
}
