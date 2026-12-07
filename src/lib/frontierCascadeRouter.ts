/**
 * JARVIS FrontierCascadeRouter (Tier 1 Free SOTA -> Tier 2 Zero-Touch Colab -> Tier 3 Paid Burst -> Tier 4 Local Survival)
 *
 * Zachowuje SOTA Quality Floor: zawsze wybiera najmocniejszy dostępny model bez obniżania jakości
 * poniżej klasy SOTA, dopóki działa jakikolwiek zasób chmurowy lub Colab GPU.
 * Zawiera Pre-Flight Credit & Budget Guard dla OpenRouter (`/api/v1/auth/key`, cache 60 s)
 * oraz dzienny strażnik `MAX_DAILY_BUDGET_USD`.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — zero lookbehind i zero `\p{...}`.
 */

import { store } from "./store";
import { fetchWithConnectTimeout } from "./http";
import { ZERO_KEY_SENTINEL } from "./keys";
import {
  getCredentialVaultConfig,
  getOrderedPoolKeys,
} from "./credentialVault";
import { getColabZeroTouchSnapshot } from "./colabZeroTouchDiscovery";
import { budgetState } from "./autocore/budget";
import { providerSupportsVision } from "./autocore/catalog";
import { keyFingerprint, keyUsable, providerUsable } from "./autocore/health";
import { classifyTaskClass, type TaskClass } from "./autocore/router";
import type { Msg, ProviderId } from "./providers/types";

export type CascadeTier =
  | "TIER1_FREE_SOTA"
  | "TIER2_COLAB_GPU"
  | "TIER3_PAID_BURST"
  | "TIER4_LOCAL_SURVIVAL";

export interface CascadeCandidate {
  tier: CascadeTier;
  endpointId: string;
  provider: ProviderId;
  model: string;
  apiKey: string;
  endpointUrl?: string;
  connectTimeoutMs: number;
  isPaid: boolean;
  label: string;
}

export interface CascadeRouteOptions {
  history: Msg[];
  task?: TaskClass;
  criticalReasoning?: boolean;
  fastAuxiliary?: boolean;
  needsVision?: boolean;
  now?: number;
  isEndpointBlockedFn?: (endpointId: string, now?: number) => boolean;
}

export interface PaidBurstPreFlightResult {
  allowed: boolean;
  reason?: string;
  remainingUsd?: number | null;
  spentTodayUsd: number;
  maxDailyBudgetUsd: number;
  cached?: boolean;
}

const DAILY_SPEND_STORAGE_KEY = "jarvis.gateway.dailySpend.v1";
const AUTH_KEY_CACHE_TTL_MS = 60_000;
const MIN_OPENROUTER_CREDIT_USD = 0.05;

interface OpenRouterAuthKeyCacheEntry {
  checkedAt: number;
  allowed: boolean;
  reason?: string;
  remainingUsd: number | null;
}

const openRouterAuthKeyCache = new Map<string, OpenRouterAuthKeyCacheEntry>();

function todayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function getGatewayDailySpendUsd(now = Date.now()): number {
  const day = todayKey(now);
  let gatewaySpent = 0;
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(DAILY_SPEND_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { day?: string; usd?: number } | null;
        if (parsed?.day === day && typeof parsed.usd === "number" && Number.isFinite(parsed.usd)) {
          gatewaySpent = Math.max(0, parsed.usd);
        }
      }
    }
  } catch {
    /* ignore */
  }
  const autoSpent = budgetState(now).spentTodayUsd || 0;
  return Number(Math.max(gatewaySpent, autoSpent).toFixed(4));
}

export function recordGatewayPaidSpendUsd(amountUsd: number, now = Date.now()): number {
  const add = Number.isFinite(amountUsd) && amountUsd > 0 ? amountUsd : 0;
  const day = todayKey(now);
  const current = getGatewayDailySpendUsd(now);
  const next = Number((current + add).toFixed(4));
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DAILY_SPEND_STORAGE_KEY, JSON.stringify({ day, usd: next }));
    }
  } catch {
    /* ignore */
  }
  return next;
}

export function clearOpenRouterAuthKeyCache(): void {
  openRouterAuthKeyCache.clear();
}

/**
 * Pre-Flight Credit & Budget Guard dla Tier 3 (Paid SOTA Burst).
 * - Weryfikuje lokalny dzienny limit `MAX_DAILY_BUDGET_USD` (domyślnie $2.00/dzień).
 * - Dla OpenRouter Paid odpytuje `GET https://openrouter.ai/api/v1/auth/key` (cache 60 s)
 *   i weryfikuje `limit_remaining > 0.05`.
 * - Brak środków = płynne pominięcie bez błędu (`allowed: false`).
 */
export async function verifyPaidBurstPreFlight(
  candidate: Pick<CascadeCandidate, "provider" | "model" | "apiKey" | "isPaid">,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<PaidBurstPreFlightResult> {
  const cfg = getCredentialVaultConfig();
  const maxDailyBudgetUsd = cfg.maxDailyBudgetUsd > 0 ? cfg.maxDailyBudgetUsd : 2.0;
  const spentTodayUsd = getGatewayDailySpendUsd(now);

  if (spentTodayUsd >= maxDailyBudgetUsd) {
    return {
      allowed: false,
      reason: "MAX_DAILY_BUDGET_EXCEEDED",
      remainingUsd: 0,
      spentTodayUsd,
      maxDailyBudgetUsd,
    };
  }

  if (!candidate.isPaid) {
    return { allowed: true, spentTodayUsd, maxDailyBudgetUsd };
  }

  // OpenRouter Paid Pre-Flight Check (`GET /api/v1/auth/key`, cache 60 s)
  if (candidate.provider === "openrouter" && !candidate.model.endsWith(":free")) {
    const cleanKey = String(candidate.apiKey || "").trim();
    if (!cleanKey || cleanKey === ZERO_KEY_SENTINEL) {
      return {
        allowed: false,
        reason: "NO_PAID_OPENROUTER_KEY",
        remainingUsd: 0,
        spentTodayUsd,
        maxDailyBudgetUsd,
      };
    }
    const fp = keyFingerprint(cleanKey);
    const cached = openRouterAuthKeyCache.get(fp);
    if (cached && now - cached.checkedAt < AUTH_KEY_CACHE_TTL_MS) {
      return {
        allowed: cached.allowed,
        reason: cached.reason,
        remainingUsd: cached.remainingUsd,
        spentTodayUsd,
        maxDailyBudgetUsd,
        cached: true,
      };
    }

    try {
      const headers = { Authorization: `Bearer ${cleanKey}` };
      const res =
        fetchImpl === fetch
          ? await fetchWithConnectTimeout("https://openrouter.ai/api/v1/auth/key", { headers, connectTimeoutMs: 3000 }, 3000)
          : await fetchImpl("https://openrouter.ai/api/v1/auth/key", { headers });

      if (res.status === 401 || res.status === 403) {
        const entry: OpenRouterAuthKeyCacheEntry = { checkedAt: now, allowed: false, reason: "INVALID_AUTH", remainingUsd: 0 };
        openRouterAuthKeyCache.set(fp, entry);
        return { allowed: false, reason: "INVALID_AUTH", remainingUsd: 0, spentTodayUsd, maxDailyBudgetUsd };
      }
      if (res.status === 402) {
        const entry: OpenRouterAuthKeyCacheEntry = { checkedAt: now, allowed: false, reason: "INSUFFICIENT_CREDITS", remainingUsd: 0 };
        openRouterAuthKeyCache.set(fp, entry);
        return { allowed: false, reason: "INSUFFICIENT_CREDITS", remainingUsd: 0, spentTodayUsd, maxDailyBudgetUsd };
      }
      if (!res.ok) {
        return { allowed: false, reason: `PREFLIGHT_HTTP_${res.status}`, remainingUsd: null, spentTodayUsd, maxDailyBudgetUsd };
      }

      const payload = (await res.json().catch(() => null)) as {
        data?: { limit?: number | null; limit_remaining?: number | null; is_free_tier?: boolean };
      } | null;
      const d = payload?.data;
      if (!d) {
        return { allowed: false, reason: "INVALID_PREFLIGHT_PAYLOAD", remainingUsd: null, spentTodayUsd, maxDailyBudgetUsd };
      }
      if (typeof d.limit_remaining === "number") {
        if (d.limit_remaining <= MIN_OPENROUTER_CREDIT_USD) {
          const entry: OpenRouterAuthKeyCacheEntry = {
            checkedAt: now,
            allowed: false,
            reason: "INSUFFICIENT_CREDITS",
            remainingUsd: d.limit_remaining,
          };
          openRouterAuthKeyCache.set(fp, entry);
          return {
            allowed: false,
            reason: "INSUFFICIENT_CREDITS",
            remainingUsd: d.limit_remaining,
            spentTodayUsd,
            maxDailyBudgetUsd,
          };
        }
        const entry: OpenRouterAuthKeyCacheEntry = {
          checkedAt: now,
          allowed: true,
          remainingUsd: d.limit_remaining,
        };
        openRouterAuthKeyCache.set(fp, entry);
        return {
          allowed: true,
          remainingUsd: d.limit_remaining,
          spentTodayUsd,
          maxDailyBudgetUsd,
        };
      }
      // Konto free-tier bez przyznanego limitu nie ma płatnych środków
      if (d.limit === null && d.is_free_tier === true) {
        const entry: OpenRouterAuthKeyCacheEntry = {
          checkedAt: now,
          allowed: false,
          reason: "INSUFFICIENT_CREDITS",
          remainingUsd: 0,
        };
        openRouterAuthKeyCache.set(fp, entry);
        return {
          allowed: false,
          reason: "INSUFFICIENT_CREDITS",
          remainingUsd: 0,
          spentTodayUsd,
          maxDailyBudgetUsd,
        };
      }
      // Konto prepaid bez sztywnego limitu klucza
      const entry: OpenRouterAuthKeyCacheEntry = {
        checkedAt: now,
        allowed: true,
        remainingUsd: null,
      };
      openRouterAuthKeyCache.set(fp, entry);
      return { allowed: true, remainingUsd: null, spentTodayUsd, maxDailyBudgetUsd };
    } catch {
      return { allowed: false, reason: "PREFLIGHT_NETWORK_ERROR", remainingUsd: null, spentTodayUsd, maxDailyBudgetUsd };
    }
  }

  return { allowed: true, spentTodayUsd, maxDailyBudgetUsd };
}

function endpointIdOf(provider: ProviderId, model: string, endpointUrl?: string): string {
  if (endpointUrl) return `${provider}::${endpointUrl}`;
  if (provider === "openrouter") {
    return model.endsWith(":free") ? "openrouter::free" : "openrouter::paid";
  }
  return provider;
}

function resolveOpenRouterFreeModel(task: TaskClass, needsVision: boolean): string {
  if (needsVision) return "google/gemini-2.0-flash-exp:free";
  if (task === "A_reasoning") return "deepseek/deepseek-r1:free";
  if (task === "C_coding" || task === "D_repo") return "qwen/qwen3-coder:free";
  return "deepseek/deepseek-chat-v3-0324:free";
}

function resolveOpenRouterPaidModel(task: TaskClass, needsVision: boolean): string {
  if (needsVision) return "anthropic/claude-3.7-sonnet";
  if (task === "A_reasoning") return "deepseek/deepseek-r1";
  if (task === "C_coding" || task === "D_repo" || task === "J_agent") return "anthropic/claude-3.7-sonnet";
  return "google/gemini-2.5-pro";
}

/**
 * Buduje uporządkowaną kaskadę kandydatów:
 *  TIER 1 (Free SOTA Cloud $0) -> TIER 2 (Zero-Touch Colab GPU $0) -> TIER 3 (Paid SOTA Burst) -> TIER 4 (Local Survival)
 * Z flagą `criticalReasoning: true` promuje Tier 3 Paid Frontier przed Tier 1/2 (chyba że budżet wyczerpany).
 */
export function buildFrontierCascade(opts: CascadeRouteOptions): CascadeCandidate[] {
  const now = opts.now ?? Date.now();
  const s = store.settings;
  const lastMsg = opts.history[opts.history.length - 1];
  const needsVision = Boolean(opts.needsVision || opts.history.some((m) => Boolean(m.image)));
  const taskCls =
    opts.task ?? classifyTaskClass(lastMsg?.content || "", { hasImage: needsVision });
  const fastAux = Boolean(opts.fastAuxiliary);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  const isEndpointAvailable = (endpointId: string, provider: ProviderId): boolean => {
    if (!providerUsable(provider, now)) return false;
    if (opts.isEndpointBlockedFn && opts.isEndpointBlockedFn(endpointId, now)) return false;
    return true;
  };

  const tier4: CascadeCandidate[] = [];
  const vaultCfg = getCredentialVaultConfig();
  const ollamaUrl = String(s.ollamaUrl || vaultCfg.ollamaUrl || "").trim();
  if (ollamaUrl) {
    const olModel =
      needsVision
        ? s.ollamaModelVision || "gemma3:4b-it-qat"
        : taskCls === "C_coding" || taskCls === "D_repo" || taskCls === "A_reasoning"
          ? s.ollamaModelComplex || "qwen3.5:4b"
          : s.ollamaModelSimple || "qwen3:1.7b";
    tier4.push({
      tier: "TIER4_LOCAL_SURVIVAL",
      endpointId: `ollama::${ollamaUrl}`,
      provider: "ollama",
      model: olModel,
      apiKey: "local",
      endpointUrl: ollamaUrl,
      connectTimeoutMs: 1500,
      isPaid: false,
      label: `Ollama Local (${olModel})`,
    });
  }
  if (s.webllmEnabled && !needsVision) {
    tier4.push({
      tier: "TIER4_LOCAL_SURVIVAL",
      endpointId: "webllm",
      provider: "webllm",
      model: s.webllmModel || "Qwen2.5-3B-Instruct-q4f16_1-MLC",
      apiKey: "local",
      connectTimeoutMs: 1500,
      isPaid: false,
      label: "WebLLM Offline",
    });
  }

  if (offline || s.onDeviceOnly) {
    return tier4;
  }

  // ── TIER 1: FREE SOTA CLOUD ($0) ──
  const tier1Primary: CascadeCandidate[] = [];
  const tier1FastAux: CascadeCandidate[] = [];

  const gemKeys = getOrderedPoolKeys("gemini", now).filter((k) => keyUsable("gemini", k, now));
  const gemModel = fastAux ? "gemini-2.5-flash-lite" : "gemini-2.5-flash";
  for (const gKey of gemKeys) {
    const eid = endpointIdOf("gemini", gemModel);
    if (!isEndpointAvailable(eid, "gemini")) break;
    tier1Primary.push({
      tier: "TIER1_FREE_SOTA",
      endpointId: eid,
      provider: "gemini",
      model: gemModel,
      apiKey: gKey,
      connectTimeoutMs: 3000,
      isPaid: false,
      label: `Gemini Free SOTA (${gemModel})`,
    });
  }

  const orKeys = getOrderedPoolKeys("openrouter", now).filter(
    (k) => k !== ZERO_KEY_SENTINEL && keyUsable("openrouter", k, now),
  );
  const orFreePrimaryModel = resolveOpenRouterFreeModel(taskCls, needsVision);
  const orFreeBackupModel = needsVision ? "google/gemini-2.0-flash-exp:free" : "meta-llama/llama-3.3-70b-instruct:free";
  for (const orKey of orKeys) {
    if (isEndpointAvailable("openrouter::free", "openrouter")) {
      tier1Primary.push({
        tier: "TIER1_FREE_SOTA",
        endpointId: "openrouter::free",
        provider: "openrouter",
        model: orFreePrimaryModel,
        apiKey: orKey,
        connectTimeoutMs: 3000,
        isPaid: false,
        label: `OpenRouter SOTA Free (${orFreePrimaryModel})`,
      });
      if (orFreeBackupModel !== orFreePrimaryModel) {
        tier1Primary.push({
          tier: "TIER1_FREE_SOTA",
          endpointId: "openrouter::free-backup",
          provider: "openrouter",
          model: orFreeBackupModel,
          apiKey: orKey,
          connectTimeoutMs: 3000,
          isPaid: false,
          label: `OpenRouter Free (${orFreeBackupModel})`,
        });
      }
    }
  }

  // Groq & Cerebras (błyskawiczne zadania pomocnicze i klasyfikacja intencji, plus free SOTA)
  if (!needsVision || providerSupportsVision("groq")) {
    const groqKeys = getOrderedPoolKeys("groq", now).filter((k) => keyUsable("groq", k, now));
    const groqModel = fastAux ? "meta-llama/llama-4-scout-17b-16e-instruct" : "moonshotai/kimi-k2-instruct";
    if (!needsVision) {
      for (const gk of groqKeys) {
        if (!isEndpointAvailable("groq", "groq")) break;
        tier1FastAux.push({
          tier: "TIER1_FREE_SOTA",
          endpointId: "groq",
          provider: "groq",
          model: groqModel,
          apiKey: gk,
          connectTimeoutMs: 3000,
          isPaid: false,
          label: `Groq Free (${groqModel})`,
        });
      }
    }
  }
  if (!needsVision) {
    const cerKeys = getOrderedPoolKeys("cerebras", now).filter((k) => keyUsable("cerebras", k, now));
    const cerModel = fastAux ? "llama3.1-8b" : "llama-3.3-70b";
    for (const ck of cerKeys) {
      if (!isEndpointAvailable("cerebras", "cerebras")) break;
      tier1FastAux.push({
        tier: "TIER1_FREE_SOTA",
        endpointId: "cerebras",
        provider: "cerebras",
        model: cerModel,
        apiKey: ck,
        connectTimeoutMs: 3000,
        isPaid: false,
        label: `Cerebras Free (${cerModel})`,
      });
    }
  }

  const mistralKeys = getOrderedPoolKeys("mistral", now).filter((k) => keyUsable("mistral", k, now));
  const mistralModel = needsVision ? "pixtral-12b-2409" : "mistral-large-latest";
  const tier1Tail: CascadeCandidate[] = [];
  for (const mk of mistralKeys) {
    if (!isEndpointAvailable("mistral", "mistral")) break;
    tier1Tail.push({
      tier: "TIER1_FREE_SOTA",
      endpointId: "mistral",
      provider: "mistral",
      model: mistralModel,
      apiKey: mk,
      connectTimeoutMs: 3000,
      isPaid: false,
      label: `Mistral Free (${mistralModel})`,
    });
  }

  if (s.zeroKeyCloudEnabled && !s.onDeviceOnly && isEndpointAvailable("openrouter::zerokey", "openrouter")) {
    tier1Tail.push({
      tier: "TIER1_FREE_SOTA",
      endpointId: "openrouter::zerokey",
      provider: "openrouter",
      model: "meta-llama/llama-3.3-70b-instruct:free",
      apiKey: ZERO_KEY_SENTINEL,
      connectTimeoutMs: 3000,
      isPaid: false,
      label: "JARVIS Built-in Free AI",
    });
  }

  const tier1 = fastAux
    ? [...tier1FastAux, ...tier1Primary, ...tier1Tail]
    : [...tier1Primary, ...tier1FastAux, ...tier1Tail];

  // ── TIER 2: ZERO-TOUCH GOOGLE COLAB GPU ($0, omijany w 0 ms gdy SLEEPING) ──
  const tier2: CascadeCandidate[] = [];
  const colabSnap = getColabZeroTouchSnapshot(now);
  if (colabSnap.state === "ONLINE" && colabSnap.endpointUrl) {
    const colabEid = `colab::${colabSnap.endpointUrl}`;
    if (isEndpointAvailable(colabEid, "modal")) {
      tier2.push({
        tier: "TIER2_COLAB_GPU",
        endpointId: colabEid,
        provider: "modal",
        model: colabSnap.model || s.colabPreferredModel || s.model || "qwen2.5-coder:14b",
        apiKey: colabSnap.token || s.keys?.modal || "colab-live",
        endpointUrl: colabSnap.endpointUrl,
        connectTimeoutMs: 1500,
        isPaid: false,
        label: `Colab GPU (${colabSnap.model || "Online"})`,
      });
    }
  }

  // ── TIER 3: PAID SOTA ON-DEMAND ──
  const tier3: CascadeCandidate[] = [];
  const spentToday = getGatewayDailySpendUsd(now);
  const maxDaily = vaultCfg.maxDailyBudgetUsd > 0 ? vaultCfg.maxDailyBudgetUsd : 2.0;
  if (!s.freeMode && spentToday < maxDaily) {
    const antKeys = getOrderedPoolKeys("anthropic", now).filter((k) => keyUsable("anthropic", k, now));
    for (const ak of antKeys) {
      if (!isEndpointAvailable("anthropic", "anthropic")) break;
      const antModel = fastAux ? "claude-haiku-4-5" : "claude-opus-4-8";
      tier3.push({
        tier: "TIER3_PAID_BURST",
        endpointId: "anthropic",
        provider: "anthropic",
        model: antModel,
        apiKey: ak,
        connectTimeoutMs: 3000,
        isPaid: true,
        label: `Claude Paid Frontier (${antModel})`,
      });
    }

    const orPaidModel = resolveOpenRouterPaidModel(taskCls, needsVision);
    for (const orKey of orKeys) {
      if (!isEndpointAvailable("openrouter::paid", "openrouter")) break;
      tier3.push({
        tier: "TIER3_PAID_BURST",
        endpointId: "openrouter::paid",
        provider: "openrouter",
        model: orPaidModel,
        apiKey: orKey,
        connectTimeoutMs: 3000,
        isPaid: true,
        label: `OpenRouter Paid Burst (${orPaidModel})`,
      });
    }

    const xaiKeys = getOrderedPoolKeys("xai", now).filter((k) => keyUsable("xai", k, now));
    const xaiModel = needsVision ? "grok-2-vision-1212" : "grok-3";
    for (const xk of xaiKeys) {
      if (!isEndpointAvailable("xai", "xai")) break;
      tier3.push({
        tier: "TIER3_PAID_BURST",
        endpointId: "xai",
        provider: "xai",
        model: xaiModel,
        apiKey: xk,
        connectTimeoutMs: 3000,
        isPaid: true,
        label: `xAI Paid Burst (${xaiModel})`,
      });
    }
  }

  if (opts.criticalReasoning && tier3.length > 0) {
    return [...tier3, ...tier1, ...tier2, ...tier4];
  }
  return [...tier1, ...tier2, ...tier3, ...tier4];
}
