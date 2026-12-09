/**
 * Globalny Rejestr Kosztów i Zasobów JARVIS Intelligence Mesh 4.0.
 *
 * Ściśle rozdziela 8 kategorii budżetów (NIGDY nie miesza USD, kredytów obliczeniowych Modal i Colab CU):
 *  1. local_zero_cost       — Ollama / lokalny Whisper / Piper / narzędzia hosta ($0)
 *  2. kaggle_free_quota     — Kaggle T4×2 (30 h/tydzień, reset w sobotę 00:00 UTC)
 *  3. colab_compute_units   — Google Colab Compute Units (rozdzielone saldo CLI / ręczne / budżet)
 *  4. modal_compute_credits — Kredyty obliczeniowe kontenerów Modal (WYŁĄCZNIE kontenery GPU Modal; zakaz użycia pod płatne API modeli!)
 *  5. gemini_api_tier       — Gemini Free Tier ($0) vs Gemini Paid API
 *  6. openai_api_credits    — Płatne OpenAI API (USD)
 *  7. anthropic_api_credits — Płatne Anthropic Claude API (USD)
 *  8. other_cloud_free      — Darmowe limity cloud (Groq / DeepSeek / OpenRouter free)
 *
 * Domyślny tryb optymalizacji: `FREE-FIRST` (dodatkowy budżet gotówkowy = $0 bez wyraźnej zgody właściciela).
 * 100% ES2019-safe.
 */
import { getColabUsageSummary, type ColabCuProvenanceKind } from "./colabTelemetry";
import { getKaggleQueueSummary } from "./kaggleProvider";
import { loadJson, saveJson } from "./lsJson";
import { MODAL_GPU_HOURLY_USD, MODAL_PRICING_VERSION, type ModalPricedGpuKey } from "./modalControl";

const STORAGE_KEY = "jarvis.cost.ledger.v1";

export type CostOptimizationMode = "FREE-FIRST" | "QUALITY" | "PREMIUM";

export type CostCategoryId =
  | "local_zero_cost"
  | "kaggle_free_quota"
  | "colab_compute_units"
  | "modal_compute_credits"
  | "gemini_api_tier"
  | "openai_api_credits"
  | "anthropic_api_credits"
  | "other_cloud_free";

export type CostProvenance = ColabCuProvenanceKind | "free_tier" | "compute_credits" | "paid_api" | "local_ledger";

export interface PaidConsentGrant {
  granted: boolean;
  scope: string[];
  maxUsd: number;
  spentUnderGrantUsd: number;
  grantedAt: number;
  expiresAt: number;
  note?: string;
}

export interface GlobalCostUsageTotals {
  localZeroCostCalls: number;
  kaggleGpuHours: number;
  colabCuSpentEstimated: number;
  modalComputeCreditsUsd: number;
  paidApiSpentUsd: number;
  geminiApiSpentUsd?: number;
  geminiLiveAudioMinutes?: number;
  geminiRateLimitEvents?: number;
  openaiSpentUsd?: number;
  anthropicSpentUsd?: number;
  cacheStagingRuns?: number;
  gpuRuntimeMinutes?: number;
  freeCloudCalls: number;
}

export interface GlobalCostCategorySnapshot {
  id: CostCategoryId;
  label: string;
  unit: "USD" | "CU" | "GPU_HOURS" | "CALLS";
  balance: number | null;
  spent: number;
  provenance: CostProvenance;
  usableForPaidModelApi: boolean;
  requiresExplicitPaidConsent: boolean;
  note: string;
}

export interface CostAllowanceDecision {
  allowed: boolean;
  costCategory: CostCategoryId;
  reasonCode:
    | "OK_FREE_OR_LOCAL"
    | "OK_COMPUTE_CREDITS"
    | "OK_COLAB_CU"
    | "OK_EXPLICIT_PAID_CONSENT"
    | "BLOCKED_ZERO_EXTRA_BUDGET"
    | "MODAL_CREDITS_COMPUTE_ONLY"
    | "PAID_CONSENT_EXPIRED_OR_EXCEEDED"
    | "QUOTA_OR_BUDGET_EXCEEDED";
  reason: string | null;
}

export interface GlobalCostLedgerSummary {
  mode: CostOptimizationMode;
  extraPaidBudgetUsd: number;
  paidConsent: PaidConsentGrant | null;
  categories: Record<CostCategoryId, GlobalCostCategorySnapshot>;
  totals: GlobalCostUsageTotals;
  updatedAt: number;
}

interface CostLedgerState {
  version: 1;
  mode: CostOptimizationMode;
  extraPaidBudgetUsd: number;
  modalComputeCreditsBalanceUsd: number | null;
  modalComputeCreditsSpentUsd: number;
  geminiPaidTierEnabled: boolean;
  openaiCreditsUsd: number | null;
  anthropicCreditsUsd: number | null;
  paidConsent: PaidConsentGrant | null;
  totals: GlobalCostUsageTotals;
  updatedAt: number;
}

const listeners = new Set<() => void>();
let memState: CostLedgerState | null = null;

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

function round2(n: number): number {
  return Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * 100) / 100;
}

function round4(n: number): number {
  return Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * 10_000) / 10_000;
}

function loadState(): CostLedgerState {
  const raw = hasLocalStorage()
    ? loadJson<Partial<CostLedgerState> | null>(STORAGE_KEY, memState)
    : memState;
  const mode: CostOptimizationMode =
    raw?.mode === "QUALITY" || raw?.mode === "PREMIUM" ? raw.mode : "FREE-FIRST";
  return {
    version: 1,
    mode,
    extraPaidBudgetUsd: round2(Number(raw?.extraPaidBudgetUsd ?? 0)),
    modalComputeCreditsBalanceUsd:
      typeof raw?.modalComputeCreditsBalanceUsd === "number" && Number.isFinite(raw.modalComputeCreditsBalanceUsd)
        ? round2(raw.modalComputeCreditsBalanceUsd)
        : null,
    modalComputeCreditsSpentUsd: round4(Number(raw?.modalComputeCreditsSpentUsd ?? 0)),
    geminiPaidTierEnabled: Boolean(raw?.geminiPaidTierEnabled),
    openaiCreditsUsd:
      typeof raw?.openaiCreditsUsd === "number" && Number.isFinite(raw.openaiCreditsUsd) ? round2(raw.openaiCreditsUsd) : null,
    anthropicCreditsUsd:
      typeof raw?.anthropicCreditsUsd === "number" && Number.isFinite(raw.anthropicCreditsUsd) ? round2(raw.anthropicCreditsUsd) : null,
    paidConsent: raw?.paidConsent && raw.paidConsent.granted ? raw.paidConsent : null,
    totals: {
      localZeroCostCalls: Math.max(0, Math.trunc(Number(raw?.totals?.localZeroCostCalls ?? 0))),
      kaggleGpuHours: round2(Number(raw?.totals?.kaggleGpuHours ?? 0)),
      colabCuSpentEstimated: round2(Number(raw?.totals?.colabCuSpentEstimated ?? 0)),
      modalComputeCreditsUsd: round4(Number(raw?.totals?.modalComputeCreditsUsd ?? 0)),
      paidApiSpentUsd: round4(Number(raw?.totals?.paidApiSpentUsd ?? 0)),
      geminiApiSpentUsd: round4(Number(raw?.totals?.geminiApiSpentUsd ?? 0)),
      geminiLiveAudioMinutes: round2(Number(raw?.totals?.geminiLiveAudioMinutes ?? 0)),
      geminiRateLimitEvents: Math.max(0, Math.trunc(Number(raw?.totals?.geminiRateLimitEvents ?? 0))),
      openaiSpentUsd: round4(Number(raw?.totals?.openaiSpentUsd ?? 0)),
      anthropicSpentUsd: round4(Number(raw?.totals?.anthropicSpentUsd ?? 0)),
      cacheStagingRuns: Math.max(0, Math.trunc(Number(raw?.totals?.cacheStagingRuns ?? 0))),
      gpuRuntimeMinutes: round2(Number(raw?.totals?.gpuRuntimeMinutes ?? 0)),
      freeCloudCalls: Math.max(0, Math.trunc(Number(raw?.totals?.freeCloudCalls ?? 0))),
    },
    updatedAt: Number(raw?.updatedAt || 0),
  };
}

function saveState(st: CostLedgerState): void {
  st.updatedAt = Date.now();
  memState = JSON.parse(JSON.stringify(st)) as CostLedgerState;
  if (hasLocalStorage()) saveJson(STORAGE_KEY, memState);
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeGlobalCostLedger(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setCostOptimizationMode(mode: CostOptimizationMode): CostOptimizationMode {
  const st = loadState();
  st.mode = mode;
  saveState(st);
  return st.mode;
}

export function setModalComputeCreditsBalance(balanceUsd: number | null): void {
  const st = loadState();
  st.modalComputeCreditsBalanceUsd =
    balanceUsd !== null && Number.isFinite(balanceUsd) ? round2(Math.max(0, balanceUsd)) : null;
  saveState(st);
}

export function setPaidApiPoolConfig(patch: {
  extraPaidBudgetUsd?: number;
  geminiPaidTierEnabled?: boolean;
  openaiCreditsUsd?: number | null;
  anthropicCreditsUsd?: number | null;
}): void {
  const st = loadState();
  if (patch.extraPaidBudgetUsd !== undefined) st.extraPaidBudgetUsd = round2(Math.max(0, patch.extraPaidBudgetUsd));
  if (patch.geminiPaidTierEnabled !== undefined) st.geminiPaidTierEnabled = Boolean(patch.geminiPaidTierEnabled);
  if (patch.openaiCreditsUsd !== undefined) {
    st.openaiCreditsUsd = patch.openaiCreditsUsd !== null ? round2(Math.max(0, patch.openaiCreditsUsd)) : null;
  }
  if (patch.anthropicCreditsUsd !== undefined) {
    st.anthropicCreditsUsd = patch.anthropicCreditsUsd !== null ? round2(Math.max(0, patch.anthropicCreditsUsd)) : null;
  }
  saveState(st);
}

export function grantExplicitPaidConsent(opts: {
  scope?: string[];
  maxUsd: number;
  ttlMinutes?: number;
  note?: string;
}): PaidConsentGrant {
  const now = Date.now();
  const maxUsd = round2(Math.max(0.01, Number(opts.maxUsd) || 0));
  const ttlMs = Math.max(60_000, (opts.ttlMinutes ?? 120) * 60_000);
  const st = loadState();
  const grant: PaidConsentGrant = {
    granted: true,
    scope: opts.scope && opts.scope.length > 0 ? opts.scope : ["openai_api_credits", "anthropic_api_credits", "gemini_api_tier"],
    maxUsd,
    spentUnderGrantUsd: 0,
    grantedAt: now,
    expiresAt: now + ttlMs,
    ...(opts.note ? { note: String(opts.note).slice(0, 120) } : {}),
  };
  st.paidConsent = grant;
  if (st.extraPaidBudgetUsd < maxUsd) st.extraPaidBudgetUsd = maxUsd;
  saveState(st);
  return grant;
}

export function revokePaidConsent(): void {
  const st = loadState();
  st.paidConsent = null;
  st.extraPaidBudgetUsd = 0;
  saveState(st);
}

export function resolveProviderCostCategory(providerId: string, isPaidTier = false): CostCategoryId {
  const id = String(providerId || "").toLowerCase();
  if (id === "kaggle") return "kaggle_free_quota";
  if (id === "colab") return "colab_compute_units";
  if (id === "modal") return "modal_compute_credits";
  if (id === "gemini") return isPaidTier ? "gemini_api_tier" : "gemini_api_tier";
  if (id === "openai") return "openai_api_credits";
  if (id === "claude" || id === "anthropic") return "anthropic_api_credits";
  if (id === "cloud-free" || id === "groq" || id === "deepseek" || id === "openrouter-free") return "other_cloud_free";
  return "local_zero_cost";
}

/**
 * Egzekwuje bezwzględne reguły budżetu 0 USD i separacji kredytów Modal od płatnych API modeli.
 */
export function evaluateProviderCostAllowance(
  providerId: string,
  opts: {
    costCategory?: CostCategoryId;
    estimatedUsd?: number;
    isPaidTier?: boolean;
    isExternalPaidModelApi?: boolean;
    fundSource?: "modal_compute_credits" | "default";
    now?: number;
  } = {},
): CostAllowanceDecision {
  const now = opts.now ?? Date.now();
  const st = loadState();
  const category = opts.costCategory || resolveProviderCostCategory(providerId, opts.isPaidTier);
  const estUsd = round4(Number(opts.estimatedUsd || 0));

  // Bezwzględna blokada mieszania kredytów obliczeniowych Modal z płatnymi API modeli!
  if (
    opts.fundSource === "modal_compute_credits"
    && (opts.isExternalPaidModelApi || category === "openai_api_credits" || category === "anthropic_api_credits" || (category === "gemini_api_tier" && (opts.isPaidTier || estUsd > 0)))
  ) {
    return {
      allowed: false,
      costCategory: category,
      reasonCode: "MODAL_CREDITS_COMPUTE_ONLY",
      reason: "Kredyty Modal dotyczą wyłącznie kontenerów GPU Modal (`modal_compute_credits`) — nie można ich użyć do finansowania zewnętrznych płatnych API (OpenAI / Claude / płatne Gemini).",
    };
  }

  if (category === "local_zero_cost" || category === "other_cloud_free") {
    return { allowed: true, costCategory: category, reasonCode: "OK_FREE_OR_LOCAL", reason: null };
  }

  if (category === "kaggle_free_quota") {
    const kg = getKaggleQueueSummary(now);
    if (!kg.canSubmitNewGpuJob) {
      return {
        allowed: false,
        costCategory: category,
        reasonCode: "QUOTA_OR_BUDGET_EXCEEDED",
        reason: kg.blockReason || "Przekroczono tygodniowy limit Kaggle GPU.",
      };
    }
    return { allowed: true, costCategory: category, reasonCode: "OK_FREE_OR_LOCAL", reason: null };
  }

  if (category === "colab_compute_units") {
    const colab = getColabUsageSummary(undefined, now);
    if (colab.limits.exceeded || colab.startGate.remediationCode === "BUDGET_EXCEEDED") {
      return {
        allowed: false,
        costCategory: category,
        reasonCode: "QUOTA_OR_BUDGET_EXCEEDED",
        reason: colab.limits.reason || colab.startGate.reason || "Przekroczono limit Compute Units Google Colab.",
      };
    }
    return { allowed: true, costCategory: category, reasonCode: "OK_COLAB_CU", reason: null };
  }

  if (category === "modal_compute_credits") {
    if (st.modalComputeCreditsBalanceUsd !== null && st.modalComputeCreditsBalanceUsd <= 0) {
      return {
        allowed: false,
        costCategory: category,
        reasonCode: "QUOTA_OR_BUDGET_EXCEEDED",
        reason: "Saldo kredytów obliczeniowych Modal (`compute_credits`) wynosi 0 USD.",
      };
    }
    return { allowed: true, costCategory: category, reasonCode: "OK_COMPUTE_CREDITS", reason: null };
  }

  // gemini_api_tier free tier ($0)
  const isPaidModelApi =
    category === "openai_api_credits"
    || category === "anthropic_api_credits"
    || (category === "gemini_api_tier" && (Boolean(opts.isPaidTier) || st.geminiPaidTierEnabled || estUsd > 0));

  if (!isPaidModelApi) {
    return { allowed: true, costCategory: category, reasonCode: "OK_FREE_OR_LOCAL", reason: null };
  }

  // Płatne wywołanie API wymaga jawnej zgody oraz niezerowego budżetu (domyślny budżet dodatkowy = $0!)
  const consent = st.paidConsent;
  if (!consent || !consent.granted) {
    return {
      allowed: false,
      costCategory: category,
      reasonCode: "BLOCKED_ZERO_EXTRA_BUDGET",
      reason: `Zablokowano płatne API (${category}) — domyślny dodatkowy budżet wynosi $0. Wymagana jawna zgoda użytkownika.`,
    };
  }
  if (now > consent.expiresAt) {
    return {
      allowed: false,
      costCategory: category,
      reasonCode: "PAID_CONSENT_EXPIRED_OR_EXCEEDED",
      reason: `Zgoda na płatne API (${category}) wygasła.`,
    };
  }
  const scopeAllowed = consent.scope.includes(category) || consent.scope.includes("*");
  const projected = consent.spentUnderGrantUsd + estUsd;
  if (!scopeAllowed || projected > consent.maxUsd || (st.extraPaidBudgetUsd > 0 && st.totals.paidApiSpentUsd + estUsd > st.extraPaidBudgetUsd)) {
    return {
      allowed: false,
      costCategory: category,
      reasonCode: "PAID_CONSENT_EXPIRED_OR_EXCEEDED",
      reason: `Przekroczono zatwierdzony limit płatnego API (${projected.toFixed(2)}/${consent.maxUsd.toFixed(2)} USD).`,
    };
  }

  return {
    allowed: true,
    costCategory: category,
    reasonCode: "OK_EXPLICIT_PAID_CONSENT",
    reason: null,
  };
}

export function recordProviderUsageCost(entry: {
  providerId: string;
  costCategory?: CostCategoryId;
  estimatedUsd?: number;
  gpuHours?: number;
  cuSpent?: number;
  isPaidTier?: boolean;
}): void {
  const st = loadState();
  const cat = entry.costCategory || resolveProviderCostCategory(entry.providerId, entry.isPaidTier);
  const usd = round4(Number(entry.estimatedUsd || 0));

  if (cat === "local_zero_cost") {
    st.totals.localZeroCostCalls += 1;
  } else if (cat === "other_cloud_free") {
    st.totals.freeCloudCalls += 1;
  } else if (cat === "kaggle_free_quota") {
    st.totals.kaggleGpuHours = round2(st.totals.kaggleGpuHours + Math.max(0, Number(entry.gpuHours || 0)));
  } else if (cat === "colab_compute_units") {
    st.totals.colabCuSpentEstimated = round2(st.totals.colabCuSpentEstimated + Math.max(0, Number(entry.cuSpent || 0)));
  } else if (cat === "modal_compute_credits") {
    st.modalComputeCreditsSpentUsd = round4(st.modalComputeCreditsSpentUsd + usd);
    st.totals.modalComputeCreditsUsd = round4(st.totals.modalComputeCreditsUsd + usd);
    if (st.modalComputeCreditsBalanceUsd !== null) {
      st.modalComputeCreditsBalanceUsd = round2(Math.max(0, st.modalComputeCreditsBalanceUsd - usd));
    }
  } else if (cat === "gemini_api_tier" && !entry.isPaidTier && !st.geminiPaidTierEnabled && usd === 0) {
    st.totals.freeCloudCalls += 1;
  } else {
    st.totals.paidApiSpentUsd = round4(st.totals.paidApiSpentUsd + usd);
    if (cat === "gemini_api_tier") {
      st.totals.geminiApiSpentUsd = round4((st.totals.geminiApiSpentUsd ?? 0) + usd);
    } else if (cat === "openai_api_credits") {
      st.totals.openaiSpentUsd = round4((st.totals.openaiSpentUsd ?? 0) + usd);
    } else if (cat === "anthropic_api_credits") {
      st.totals.anthropicSpentUsd = round4((st.totals.anthropicSpentUsd ?? 0) + usd);
    }
    if (st.paidConsent && st.paidConsent.granted) {
      st.paidConsent.spentUnderGrantUsd = round4(st.paidConsent.spentUnderGrantUsd + usd);
    }
  }
  saveState(st);
}

export function recordGeminiLiveUsage(minutes: number, estimatedUsd = 0): void {
  const st = loadState();
  st.totals.geminiLiveAudioMinutes = round2((st.totals.geminiLiveAudioMinutes ?? 0) + Math.max(0, Number(minutes || 0)));
  const usd = round4(Number(estimatedUsd || 0));
  if (usd > 0) {
    st.totals.geminiApiSpentUsd = round4((st.totals.geminiApiSpentUsd ?? 0) + usd);
    st.totals.paidApiSpentUsd = round4(st.totals.paidApiSpentUsd + usd);
  }
  saveState(st);
}

export function recordGeminiRateLimit(): void {
  const st = loadState();
  st.totals.geminiRateLimitEvents = Math.max(0, (st.totals.geminiRateLimitEvents ?? 0) + 1);
  saveState(st);
}

export function recordGpuSessionCost(entry: { cacheStagingRun?: boolean; gpuRuntimeMinutes?: number }): void {
  const st = loadState();
  if (entry.cacheStagingRun) {
    st.totals.cacheStagingRuns = Math.max(0, (st.totals.cacheStagingRuns ?? 0) + 1);
  }
  if (entry.gpuRuntimeMinutes && Number.isFinite(entry.gpuRuntimeMinutes)) {
    st.totals.gpuRuntimeMinutes = round2((st.totals.gpuRuntimeMinutes ?? 0) + Math.max(0, entry.gpuRuntimeMinutes));
  }
  saveState(st);
}

export interface BudgetThresholdEvaluation {
  level: "ok" | "warning" | "throttle" | "hard_stop";
  category: CostCategoryId | "mixed";
  message: string | null;
  requiresExplicitOwnerOverride: boolean;
}

export function evaluateBudgetThresholds(opts: { now?: number; projectedColabCu?: number } = {}): BudgetThresholdEvaluation {
  const now = opts.now ?? Date.now();
  const st = loadState();
  const colab = getColabUsageSummary(undefined, now);
  const projectedCu = Math.max(0, Number(opts.projectedColabCu || 0));

  if (colab.limits.exceeded || colab.startGate.remediationCode === "BUDGET_EXCEEDED") {
    return {
      level: "hard_stop",
      category: "colab_compute_units",
      message: colab.limits.reason || colab.startGate.reason || "Osiągnięto twardy limit Colab CU — wymagana zgoda właściciela.",
      requiresExplicitOwnerOverride: true,
    };
  }
  if (colab.limits.warning || (colab.remainingPoolCu !== null && projectedCu > 0 && projectedCu >= colab.remainingPoolCu * 0.8)) {
    return {
      level: "warning",
      category: "colab_compute_units",
      message: "Ostrzeżenie budżetu Colab CU (>=80% limitu lub blisko progu).",
      requiresExplicitOwnerOverride: false,
    };
  }
  if (st.extraPaidBudgetUsd > 0 && st.totals.paidApiSpentUsd >= st.extraPaidBudgetUsd) {
    return {
      level: "hard_stop",
      category: "gemini_api_tier",
      message: `Osiągnięto dzienny limit płatnych API ($${st.extraPaidBudgetUsd.toFixed(2)}).`,
      requiresExplicitOwnerOverride: true,
    };
  }
  if ((st.totals.geminiRateLimitEvents ?? 0) >= 3) {
    return {
      level: "throttle",
      category: "gemini_api_tier",
      message: `Wykryto ${st.totals.geminiRateLimitEvents} ograniczeń Gemini 429 — włączam tryb oszczędny/rotację.`,
      requiresExplicitOwnerOverride: false,
    };
  }
  return {
    level: "ok",
    category: "local_zero_cost",
    message: null,
    requiresExplicitOwnerOverride: false,
  };
}

export function getGlobalCostLedgerSummary(now = Date.now()): GlobalCostLedgerSummary {
  const st = loadState();
  const colab = getColabUsageSummary(undefined, now);
  const kaggle = getKaggleQueueSummary(now);
  const colabBal = colab.envelopes.realAccountBalance.value ?? colab.remainingPoolCu;

  const categories: Record<CostCategoryId, GlobalCostCategorySnapshot> = {
    local_zero_cost: {
      id: "local_zero_cost",
      label: "Lokalne ($0 · Ollama / Whisper / Piper)",
      unit: "CALLS",
      balance: null,
      spent: st.totals.localZeroCostCalls,
      provenance: "local_ledger",
      usableForPaidModelApi: false,
      requiresExplicitPaidConsent: false,
      note: "Zasoby lokalne komputera/telefonu bez kosztów finansowych.",
    },
    kaggle_free_quota: {
      id: "kaggle_free_quota",
      label: "Kaggle T4×2 (30 h/tydzień · Free Batch)",
      unit: "GPU_HOURS",
      balance: kaggle.quota.remainingGpuHoursThisWeek,
      spent: kaggle.quota.usedGpuHoursThisWeek,
      provenance: kaggle.quota.provenance,
      usableForPaidModelApi: false,
      requiresExplicitPaidConsent: false,
      note: "Wyłącznie zadania wsadowe; reset limitu w sobotę 00:00 UTC.",
    },
    colab_compute_units: {
      id: "colab_compute_units",
      label: "Google Colab Compute Units",
      unit: "CU",
      balance: colabBal,
      spent: colab.allTimeCu,
      provenance: colab.envelopes.realAccountBalance.value !== null
        ? colab.envelopes.realAccountBalance.provenance
        : colab.envelopes.localBudgetRemaining.value !== null
          ? "configured_budget"
          : colab.envelopes.manualBalance.provenance,
      usableForPaidModelApi: false,
      requiresExplicitPaidConsent: false,
      note: colabBal === null
        ? `${colab.balanceProvenanceLabel} Saldo konta niedostępne przez API — sprawdź w panelu Google Colab.`
        : colab.balanceProvenanceLabel,
    },
    modal_compute_credits: {
      id: "modal_compute_credits",
      label: "Modal Compute Credits (tylko GPU/Voice kontenery)",
      unit: "USD",
      balance: st.modalComputeCreditsBalanceUsd,
      spent: st.modalComputeCreditsSpentUsd,
      provenance: "compute_credits",
      usableForPaidModelApi: false,
      requiresExplicitPaidConsent: false,
      note: "WYŁĄCZNIE do własnych kontenerów GPU Modal; nigdy pod płatne API OpenAI/Anthropic.",
    },
    gemini_api_tier: {
      id: "gemini_api_tier",
      label: st.geminiPaidTierEnabled ? "Google Gemini Paid API" : "Google Gemini Free Tier ($0)",
      unit: "USD",
      balance: st.geminiPaidTierEnabled ? st.extraPaidBudgetUsd : null,
      spent: st.geminiPaidTierEnabled ? (st.totals.geminiApiSpentUsd ?? 0) : 0,
      provenance: st.geminiPaidTierEnabled ? "paid_api" : "free_tier",
      usableForPaidModelApi: true,
      requiresExplicitPaidConsent: st.geminiPaidTierEnabled,
      note: st.geminiPaidTierEnabled ? "Wymaga jawnej zgody na wydatki USD." : "Darmowy limit Gemini bez opłat (osobny licznik Live Audio & 429).",
    },
    openai_api_credits: {
      id: "openai_api_credits",
      label: "OpenAI Paid API (USD)",
      unit: "USD",
      balance: st.openaiCreditsUsd,
      spent: st.totals.openaiSpentUsd ?? 0,
      provenance: "paid_api",
      usableForPaidModelApi: true,
      requiresExplicitPaidConsent: true,
      note: "Płatne API — zablokowane domyślnie przy dodatkowym budżecie $0.",
    },
    anthropic_api_credits: {
      id: "anthropic_api_credits",
      label: "Anthropic Claude Paid API (USD)",
      unit: "USD",
      balance: st.anthropicCreditsUsd,
      spent: st.totals.anthropicSpentUsd ?? 0,
      provenance: "paid_api",
      usableForPaidModelApi: true,
      requiresExplicitPaidConsent: true,
      note: "Płatne API — zablokowane domyślnie przy dodatkowym budżecie $0.",
    },
    other_cloud_free: {
      id: "other_cloud_free",
      label: "Darmowe chmury cloud (Groq / DeepSeek / OpenRouter Free)",
      unit: "CALLS",
      balance: null,
      spent: st.totals.freeCloudCalls,
      provenance: "free_tier",
      usableForPaidModelApi: false,
      requiresExplicitPaidConsent: false,
      note: "Modele darmowe / limity RPS bez obciążania karty.",
    },
  };

  return {
    mode: st.mode,
    extraPaidBudgetUsd: st.extraPaidBudgetUsd,
    paidConsent: st.paidConsent,
    categories,
    totals: st.totals,
    updatedAt: st.updatedAt,
  };
}

export function resetGlobalCostLedgerForTests(): void {
  memState = null;
}

export const MODAL_MONTHLY_STARTER_CREDIT_USD = 30;
const MODAL_CPU_CORE_HOURLY_USD = 0.0472;
const MODAL_RAM_GIB_HOURLY_USD = 0.008;

export interface ConcurrentModalCostEstimate {
  pricingVersion: typeof MODAL_PRICING_VERSION;
  brainGpu: string;
  voiceGpu: string | null;
  brainUsd: number;
  voiceUsd: number;
  cpuRamUsd: number;
  hourlyBurnUsd: number;
  totalSessionUsd: number;
  coveredByStarterCreditUsd: number;
  outOfPocketUsd: number;
  separateFromColabCu: true;
}

function resolveModalGpuRateUsd(gpuRaw?: string | null): number {
  const up = String(gpuRaw || "").trim().toUpperCase();
  if (!up || up === "NONE" || up === "CPU") return 0;
  if (up in MODAL_GPU_HOURLY_USD) {
    return MODAL_GPU_HOURLY_USD[up as ModalPricedGpuKey];
  }
  if (up.includes("H100")) return MODAL_GPU_HOURLY_USD.H100;
  if (up.includes("A100") && up.includes("80")) return MODAL_GPU_HOURLY_USD["A100-80GB"];
  if (up.includes("A100")) return MODAL_GPU_HOURLY_USD["A100-40GB"];
  if (up.includes("L40S")) return MODAL_GPU_HOURLY_USD.L40S;
  if (up.includes("L4")) return MODAL_GPU_HOURLY_USD.L4;
  if (up.includes("T4")) return MODAL_GPU_HOURLY_USD.T4;
  return MODAL_GPU_HOURLY_USD.L4;
}

/**
 * Pure: liczy łączny koszt sesji Modal (Brain GPU + równolegle działający Voice GPU + CPU/RAM)
 * wg stawek z grudnia 2026 z uwzględnieniem miesięcznego darmowego kredytu $30 (`starterCreditRemainingUsd`).
 * Nigdy nie miesza kosztów USD Modala z Compute Units Google Colab.
 */
export function estimateConcurrentModalSessionUsd(params: {
  brainGpu: ModalPricedGpuKey | string;
  voiceGpu?: ModalPricedGpuKey | string | null;
  durationSec: number;
  cpuCoresTotal?: number;
  ramGbTotal?: number;
  starterCreditRemainingUsd?: number;
}): ConcurrentModalCostEstimate {
  const hours = Math.max(0, Number(params.durationSec || 0)) / 3600;
  const brainRate = resolveModalGpuRateUsd(params.brainGpu);
  const voiceRate = params.voiceGpu ? resolveModalGpuRateUsd(params.voiceGpu) : 0;
  const cpuCores = Math.max(0, Number(params.cpuCoresTotal ?? 4));
  const ramGb = Math.max(0, Number(params.ramGbTotal ?? 16));
  const cpuRamRate = cpuCores * MODAL_CPU_CORE_HOURLY_USD + ramGb * MODAL_RAM_GIB_HOURLY_USD;

  const brainUsd = round4(brainRate * hours);
  const voiceUsd = round4(voiceRate * hours);
  const cpuRamUsd = round4(cpuRamRate * hours);
  const hourlyBurnUsd = round4(brainRate + voiceRate + cpuRamRate);
  const totalSessionUsd = round4(brainUsd + voiceUsd + cpuRamUsd);

  const st = loadState();
  const creditPool =
    params.starterCreditRemainingUsd !== undefined
      ? Math.max(0, Number(params.starterCreditRemainingUsd) || 0)
      : st.modalComputeCreditsBalanceUsd !== null
        ? st.modalComputeCreditsBalanceUsd
        : MODAL_MONTHLY_STARTER_CREDIT_USD;

  const coveredByStarterCreditUsd = round4(Math.min(creditPool, totalSessionUsd));
  const outOfPocketUsd = round4(Math.max(0, totalSessionUsd - coveredByStarterCreditUsd));

  return {
    pricingVersion: MODAL_PRICING_VERSION,
    brainGpu: String(params.brainGpu || "L4"),
    voiceGpu: params.voiceGpu ? String(params.voiceGpu) : null,
    brainUsd,
    voiceUsd,
    cpuRamUsd,
    hourlyBurnUsd,
    totalSessionUsd,
    coveredByStarterCreditUsd,
    outOfPocketUsd,
    separateFromColabCu: true,
  };
}
