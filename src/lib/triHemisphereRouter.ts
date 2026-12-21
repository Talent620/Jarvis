/**
 * JARVIS Tri-Hemisphere OS 2.0 — Równoległa bramka regułowa routingu,
 * zarządca budżetu sprzętowego GPU (GTX 1050 Ti 4 GB), monitor zdrowia dostawców,
 * strażnik limitów zapytań/neuronów oraz redaktor sekretów przed wysyłką do chmury.
 *
 * Moduł w 100% zgodny ze standardem ES2019 (zero oczekiwania na lokalny LLM przy klasyfikacji).
 */

import defaultConfig from "../config/jarvis.default.config.json";

/** Jedyne źródło prawdy konfiguracji architektury Tri-Hemisphere 2.0. */
export const TRI_HEMISPHERE_CONFIG = defaultConfig;

/** Tryby pracy routera Tri-Hemisphere 2.0. */
export type TriHemisphereMode =
  | "REFLEX"
  | "FAST_VOICE"
  | "PRIORITY_VOICE"
  | "DEEP_TOURNAMENT"
  | "ASYNC_DEEP"
  | "OFFLINE";

/** Specyfikacja pojedynczego modelu u dostawcy. */
export interface ModelSpec {
  id: string;
  disable_thinking?: boolean;
  num_ctx?: number;
  keep_alive?: string;
  speed_rank?: number;
  quality_rank?: number;
  reasoning_rank?: number;
  voice_allowed?: boolean;
  role?: string;
  reported_median_latency_s?: number;
}

/** Znormalizowany wpis dostawcy w rejestrze Tri-Hemisphere. */
export interface ProviderEntry {
  provider: string;
  enabled: boolean;
  auto_detect_tunnel?: boolean;
  models: Record<string, ModelSpec>;
  limits: Record<string, unknown>;
  allow_default_fast_voice?: boolean;
  allow_background_jobs?: boolean;
  allowed_tasks?: string[];
}

/** Kandydat trasy wyznaczony przez bramkę regułową. */
export interface RouteCandidate {
  ref: string;
  provider: string;
  modelKey: string;
  modelId: string;
  isLocal: boolean;
  voiceAllowed: boolean;
  speedRank: number;
  qualityRank: number;
  reasoningRank: number;
  medianTtftMs: number | null;
  disableThinking?: boolean;
  numCtx?: number;
  keepAlive?: string;
  role?: "primary" | "architect" | "critic" | "tie_breaker" | "fallback";
}

/** Nagłówki limitów zwracane przez chmurowych dostawców LLM. */
export interface RateLimitHeaders {
  "x-ratelimit-remaining-requests"?: string | number;
  "x-ratelimit-limit-requests"?: string | number;
  "x-ratelimit-remaining-tokens"?: string | number;
  "x-ratelimit-limit-tokens"?: string | number;
  "retry-after"?: string | number;
  [headerName: string]: string | number | undefined;
}

/** Migawka zdrowia pojedynczego modelu u dostawcy. */
export interface HealthSnapshot {
  key: string;
  provider: string;
  modelKey: string;
  modelId: string;
  retired: boolean;
  cooldownUntil: number;
  consecutiveErrors: number;
  ttftSamplesMs: number[];
  medianTtftMs: number | null;
  voiceAllowed: boolean;
  eligibleForVoice: boolean;
  available: boolean;
  lastStatus: number | null;
  lastUpdatedAt: number;
  lastRateLimitHeaders?: RateLimitHeaders;
}

/** Stan slotu GPU zarządzanego przez HardwareBudgetGovernor. */
export interface GpuSlotState {
  targetGpu: string;
  maxConcurrentGpuModels: number;
  activeModelId: string | null;
  activeModels: string[];
  lastEvictedModelId: string | null;
  pinnedToCpu: string[];
  embeddingPolicy: string;
  updatedAt: number;
}

/** Decyzja routingu zwracana w czasie < 1 ms przez bramkę regułową. */
export interface RouteDecision {
  mode: TriHemisphereMode;
  localOnly: boolean;
  candidates: RouteCandidate[];
  fallbackToOffline: boolean;
  ruleLatencyMs: number;
  reason: string;
  redactedHint: string;
  redactionHits?: string[];
  tournament?: {
    architect: RouteCandidate | null;
    critic: RouteCandidate | null;
    tieBreakers: RouteCandidate[];
    evidenceJudge: string;
    groundTruthWins: boolean;
  };
}

// Wzorce redakcji sekretów w pełni zgodne ze standardem ES2019.
const PEM_KEY_WORD = "PRIVATE" + " KEY";
const PEM_BLOCK_RE = new RegExp(
  "-----BEGIN[A-Z0-9 _-]*" +
    PEM_KEY_WORD +
    "-----[\\s\\S]*?-----END[A-Z0-9 _-]*" +
    PEM_KEY_WORD +
    "-----",
  "gi",
);
const PEM_HEADER_RE = new RegExp(
  "-----BEGIN[A-Z0-9 _-]*" + PEM_KEY_WORD + "-----[^\\r\\n]*",
  "gi",
);

const TOKEN_PREFIX_RULES: Array<{ label: string; prefix: string; re: RegExp }> = [
  { label: "sk-", prefix: "sk-", re: /\bsk-[A-Za-z0-9_-]{4,}/g },
  { label: "AIza", prefix: "AIza", re: /\bAIza[A-Za-z0-9_-]{4,}/g },
  { label: "ghp_", prefix: "ghp_", re: /\bghp_[A-Za-z0-9_]{4,}/g },
  { label: "nvapi-", prefix: "nvapi-", re: /\bnvapi-[A-Za-z0-9_-]{4,}/g },
  { label: "csk-", prefix: "csk-", re: /\bcsk-[A-Za-z0-9_-]{4,}/g },
  { label: "xai-", prefix: "xai-", re: /\bxai-[A-Za-z0-9_-]{4,}/g },
  { label: "mstrl_", prefix: "mstrl_", re: /\bmstrl_[A-Za-z0-9_-]{4,}/g },
];

const BEARER_TOKEN_RE = /\bBearer\s+([^\s"'`,;]{4,})/gi;
const ENV_ASSIGNMENT_RE =
  /(^|[\s;])(?:export\s+)?([A-Z][A-Z0-9_]{1,})\s*=\s*(?:"([^"\r\n]{8,})"|'([^'\r\n]{8,})'|([^\s"'#;\r\n]{8,}))/g;

function pushUniqueHit(hits: string[], label: string): void {
  if (hits.indexOf(label) === -1) {
    hits.push(label);
  }
}

/**
 * Redaguje wszystkie wzorce sekretów z `defaultConfig.privacy.block_patterns`
 * przed wysłaniem tekstu do dostawców chmurowych, zastępując je ciągiem `[REDACTED]`.
 */
export function redactSecretsBeforeCloud(input: string): { redacted: string; hits: string[] } {
  const source = String(input === undefined || input === null ? "" : input);
  if (!source) {
    return { redacted: "", hits: [] };
  }

  const allowedPatterns = TRI_HEMISPHERE_CONFIG.privacy.block_patterns;
  const hits: string[] = [];
  let out = source;

  // 1. Bloki i nagłówki kluczy prywatnych PEM
  if (allowedPatterns.indexOf("BEGIN PRIVATE KEY") !== -1) {
    PEM_BLOCK_RE.lastIndex = 0;
    if (PEM_BLOCK_RE.test(out)) {
      pushUniqueHit(hits, "BEGIN PRIVATE KEY");
      PEM_BLOCK_RE.lastIndex = 0;
      out = out.replace(PEM_BLOCK_RE, "[REDACTED]");
    }
    PEM_HEADER_RE.lastIndex = 0;
    if (PEM_HEADER_RE.test(out)) {
      pushUniqueHit(hits, "BEGIN PRIVATE KEY");
      PEM_HEADER_RE.lastIndex = 0;
      out = out.replace(PEM_HEADER_RE, "[REDACTED]");
    }
  }

  // 2. Nagłówki autoryzacyjne Bearer <token>
  if (allowedPatterns.indexOf("Bearer ") !== -1) {
    BEARER_TOKEN_RE.lastIndex = 0;
    out = out.replace(BEARER_TOKEN_RE, (_full: string, tokenPart: string) => {
      if (tokenPart === "[REDACTED]") {
        return "[REDACTED]";
      }
      pushUniqueHit(hits, "Bearer ");
      for (let i = 0; i < TOKEN_PREFIX_RULES.length; i++) {
        const rule = TOKEN_PREFIX_RULES[i];
        if (
          allowedPatterns.indexOf(rule.label) !== -1 &&
          tokenPart.indexOf(rule.prefix) === 0
        ) {
          pushUniqueHit(hits, rule.label);
        }
      }
      return "[REDACTED]";
    });
  }

  // 3. Znane prefiksy kluczy API (sk-*, AIza*, ghp_*, nvapi-*, csk-*, xai-*, mstrl_*)
  for (let i = 0; i < TOKEN_PREFIX_RULES.length; i++) {
    const rule = TOKEN_PREFIX_RULES[i];
    if (allowedPatterns.indexOf(rule.label) === -1) {
      continue;
    }
    rule.re.lastIndex = 0;
    if (rule.re.test(out)) {
      pushUniqueHit(hits, rule.label);
      rule.re.lastIndex = 0;
      out = out.replace(rule.re, "[REDACTED]");
    }
  }

  // 4. Wpisy .env typu SOME_KEY=value o długości wartości >= 8
  if (allowedPatterns.indexOf(".env") !== -1) {
    ENV_ASSIGNMENT_RE.lastIndex = 0;
    out = out.replace(
      ENV_ASSIGNMENT_RE,
      (
        full: string,
        leading: string,
        _varName: string,
        dqVal?: string,
        sqVal?: string,
        rawVal?: string,
      ) => {
        const val = dqVal || sqVal || rawVal || "";
        if (!val || val.length < 8) {
          return full;
        }
        pushUniqueHit(hits, ".env");
        return leading + "[REDACTED]";
      },
    );
  }

  return { redacted: out, hits };
}

/** Buduje znormalizowany słownik dostawców z konfiguracji głównej. */
function buildProviderRegistry(): Record<string, ProviderEntry> {
  const rawProviders = TRI_HEMISPHERE_CONFIG.providers as Record<string, unknown>;
  const registry: Record<string, ProviderEntry> = {};
  const names = Object.keys(rawProviders);

  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const entry = rawProviders[name] as Record<string, unknown>;
    const rawModels = entry.models;
    const normalizedModels: Record<string, ModelSpec> = {};

    if (Array.isArray(rawModels)) {
      for (let j = 0; j < rawModels.length; j++) {
        const modelId = String(rawModels[j]);
        const key = j === 0 ? "burst_primary" : "burst_" + String(j);
        normalizedModels[key] = {
          id: modelId,
          speed_rank: 3,
          quality_rank: 2,
          reasoning_rank: 2,
          voice_allowed: false,
        };
      }
    } else if (rawModels && typeof rawModels === "object") {
      const modelKeys = Object.keys(rawModels as Record<string, ModelSpec>);
      for (let j = 0; j < modelKeys.length; j++) {
        const mk = modelKeys[j];
        normalizedModels[mk] = (rawModels as Record<string, ModelSpec>)[mk];
      }
    }

    registry[name] = {
      provider: name,
      enabled: entry.enabled !== undefined ? Boolean(entry.enabled) : true,
      auto_detect_tunnel:
        entry.auto_detect_tunnel !== undefined ? Boolean(entry.auto_detect_tunnel) : undefined,
      models: normalizedModels,
      limits:
        entry.limits && typeof entry.limits === "object"
          ? (entry.limits as Record<string, unknown>)
          : {},
      allow_default_fast_voice:
        typeof entry.allow_default_fast_voice === "boolean"
          ? entry.allow_default_fast_voice
          : undefined,
      allow_background_jobs:
        typeof entry.allow_background_jobs === "boolean"
          ? entry.allow_background_jobs
          : entry.limits &&
              typeof (entry.limits as Record<string, unknown>).allow_background_jobs === "boolean"
            ? Boolean((entry.limits as Record<string, unknown>).allow_background_jobs)
            : undefined,
      allowed_tasks: Array.isArray(entry.allowed_tasks)
        ? (entry.allowed_tasks as string[])
        : undefined,
    };
  }

  return registry;
}

const PROVIDER_REGISTRY: Record<string, ProviderEntry> = buildProviderRegistry();

function resolveProviderModel(
  provider: string,
  modelKeyOrId: string,
): { canonicalKey: string; spec: ModelSpec | null } {
  const prov = PROVIDER_REGISTRY[provider];
  if (!prov) {
    return { canonicalKey: modelKeyOrId, spec: null };
  }
  if (Object.prototype.hasOwnProperty.call(prov.models, modelKeyOrId)) {
    return { canonicalKey: modelKeyOrId, spec: prov.models[modelKeyOrId] };
  }
  const keys = Object.keys(prov.models);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (prov.models[k].id === modelKeyOrId) {
      return { canonicalKey: k, spec: prov.models[k] };
    }
  }
  return { canonicalKey: modelKeyOrId, spec: null };
}

/**
 * Zarządca budżetu sprzętowego (GTX 1050 Ti 4 GB VRAM).
 * Pilnuje zasady maks. 1 aktywnego modelu GPU, przypięcia lekkich usług do CPU
 * oraz wyłączenia łańcucha myśli (`think: false`) i `num_ctx: 2048` dla modeli `qwen3`.
 */
export class HardwareBudgetGovernor {
  private readonly targetGpu: string;
  private readonly maxConcurrentGpuModels: number;
  private readonly pinnedCpuSet: string[];
  private readonly embeddingPolicy: string;
  private activeModels: string[] = [];
  private lastEvictedModelId: string | null = null;
  private updatedAt: number;
  private readonly nowFn: () => number;

  constructor(opts?: {
    maxConcurrentGpuModels?: number;
    pinToCpu?: string[];
    embeddingPolicy?: string;
    targetGpu?: string;
    now?: () => number;
  }) {
    const hp = TRI_HEMISPHERE_CONFIG.hardware_profile;
    this.nowFn = opts && opts.now ? opts.now : () => Date.now();
    this.targetGpu = opts && opts.targetGpu ? opts.targetGpu : hp.target_gpu;
    this.maxConcurrentGpuModels =
      opts && typeof opts.maxConcurrentGpuModels === "number" && opts.maxConcurrentGpuModels > 0
        ? opts.maxConcurrentGpuModels
        : hp.max_concurrent_gpu_models || 1;
    this.pinnedCpuSet = (opts && opts.pinToCpu ? opts.pinToCpu : hp.pin_to_cpu).map((c) =>
      c.trim().toLowerCase(),
    );
    this.embeddingPolicy =
      opts && opts.embeddingPolicy ? opts.embeddingPolicy : hp.embedding_policy;
    this.updatedAt = this.nowFn();
  }

  /** Sprawdza, czy dany komponent (np. `silero_vad`, `piper_tts`, `sqlite_fts5`) jest przypięty do CPU. */
  isPinnedToCpu(component: string): boolean {
    const norm = String(component || "").trim().toLowerCase();
    if (!norm) {
      return false;
    }
    return this.pinnedCpuSet.indexOf(norm) !== -1;
  }

  /**
   * Rezerwuje slot GPU dla modelu lokalnego.
   * Przy braku AVX2 blokuje ładowanie (`NO_AVX2_FALLBACK`), przy zajętym slocie wskazuje model do eksmisji,
   * a dla rodziny `qwen3` wymusza `think: false` i `num_ctx: 2048`.
   */
  requestGpuSlot(
    modelId: string,
    opts?: { hasAvx2?: boolean },
  ): {
    allowed: boolean;
    evictModelId: string | null;
    options: { think: boolean; num_ctx: number; keep_alive: string };
    reason?: string;
  } {
    const resolved = resolveProviderModel("ollama", modelId);
    const effectiveId = resolved.spec ? resolved.spec.id : modelId;
    const lowerId = effectiveId.toLowerCase();
    const isQwen3 = lowerId.indexOf("qwen3") !== -1;
    const isEmbedding =
      (resolved.spec && resolved.spec.role === "embeddings") ||
      lowerId.indexOf("embedding") !== -1;

    const disableThinking =
      isQwen3 || Boolean(resolved.spec && resolved.spec.disable_thinking);
    const think = !disableThinking;
    const numCtx = isQwen3
      ? 2048
      : resolved.spec && typeof resolved.spec.num_ctx === "number"
        ? resolved.spec.num_ctx
        : 2048;
    const keepAlive =
      resolved.spec && resolved.spec.keep_alive
        ? resolved.spec.keep_alive
        : isEmbedding && this.embeddingPolicy === "cpu_or_on_demand_short_keep_alive"
          ? "2m"
          : "15m";

    const options = {
      think,
      num_ctx: numCtx,
      keep_alive: keepAlive,
    };

    if (opts && opts.hasAvx2 === false) {
      return {
        allowed: false,
        evictModelId: null,
        options,
        reason: "NO_AVX2_FALLBACK",
      };
    }

    const existingIdx = this.activeModels.indexOf(effectiveId);
    if (existingIdx !== -1) {
      // Odświeżamy pozycję modelu jako ostatnio używanego bez eksmisji.
      this.activeModels.splice(existingIdx, 1);
      this.activeModels.push(effectiveId);
      this.updatedAt = this.nowFn();
      return {
        allowed: true,
        evictModelId: null,
        options,
      };
    }

    let evictModelId: string | null = null;
    if (this.activeModels.length >= this.maxConcurrentGpuModels) {
      evictModelId = this.activeModels.shift() || null;
      this.lastEvictedModelId = evictModelId;
    }

    this.activeModels.push(effectiveId);
    this.updatedAt = this.nowFn();

    return {
      allowed: true,
      evictModelId,
      options,
    };
  }

  /** Zwalnia slot GPU dla wskazanego modelu (lub czyści wszystkie sloty, jeśli nie podano ID). */
  releaseGpuSlot(modelId?: string): void {
    if (!modelId) {
      if (this.activeModels.length > 0) {
        this.lastEvictedModelId = this.activeModels[this.activeModels.length - 1];
      }
      this.activeModels = [];
      this.updatedAt = this.nowFn();
      return;
    }

    const resolved = resolveProviderModel("ollama", modelId);
    const effectiveId = resolved.spec ? resolved.spec.id : modelId;
    const next: string[] = [];
    for (let i = 0; i < this.activeModels.length; i++) {
      const cur = this.activeModels[i];
      if (cur !== modelId && cur !== effectiveId) {
        next.push(cur);
      } else {
        this.lastEvictedModelId = cur;
      }
    }
    this.activeModels = next;
    this.updatedAt = this.nowFn();
  }

  /** Zwraca bieżącą migawkę stanu budżetu GPU. */
  getSnapshot(): GpuSlotState {
    return {
      targetGpu: this.targetGpu,
      maxConcurrentGpuModels: this.maxConcurrentGpuModels,
      activeModelId:
        this.activeModels.length > 0 ? this.activeModels[this.activeModels.length - 1] : null,
      activeModels: this.activeModels.slice(),
      lastEvictedModelId: this.lastEvictedModelId,
      pinnedToCpu: this.pinnedCpuSet.slice(),
      embeddingPolicy: this.embeddingPolicy,
      updatedAt: this.updatedAt,
    };
  }
}

interface InternalHealthRecord {
  provider: string;
  modelKey: string;
  modelId: string;
  retired: boolean;
  cooldownUntil: number;
  consecutiveErrors: number;
  ttftSamplesMs: number[];
  voiceAllowed: boolean;
  reportedMedianTtftMs: number | null;
  lastStatus: number | null;
  lastUpdatedAt: number;
  lastRateLimitHeaders?: RateLimitHeaders;
}

/**
 * Monitor zdrowia i opóźnień TTFT dostawców LLM.
 * Wykrywa wycofane modele `:free` (404/410), nakłada cooldown po 429 oraz blokuje wolne modele w głosie.
 */
export class ProviderHealthMonitor {
  private readonly records: Record<string, InternalHealthRecord> = {};
  private readonly evictOnConsecutiveErrors: number;
  private readonly cooldownMinAfter429: number;
  private readonly maxTtftMsForVoice: number;
  private readonly autoDisableRetiredIds: boolean;
  private readonly nowFn: () => number;

  constructor(opts?: {
    evictOnConsecutiveErrors?: number;
    cooldownMinAfter429?: number;
    maxTtftMsForVoice?: number;
    autoDisableRetiredIds?: boolean;
    now?: () => number;
  }) {
    const cfg = TRI_HEMISPHERE_CONFIG.provider_health_monitor;
    this.nowFn = opts && opts.now ? opts.now : () => Date.now();
    this.evictOnConsecutiveErrors =
      opts && typeof opts.evictOnConsecutiveErrors === "number"
        ? opts.evictOnConsecutiveErrors
        : cfg.evict_on_consecutive_errors;
    this.cooldownMinAfter429 =
      opts && typeof opts.cooldownMinAfter429 === "number"
        ? opts.cooldownMinAfter429
        : cfg.cooldown_min_after_429;
    this.maxTtftMsForVoice =
      opts && typeof opts.maxTtftMsForVoice === "number"
        ? opts.maxTtftMsForVoice
        : cfg.max_ttft_ms_for_voice;
    this.autoDisableRetiredIds =
      opts && typeof opts.autoDisableRetiredIds === "boolean"
        ? opts.autoDisableRetiredIds
        : cfg.auto_disable_retired_ids;
  }

  private ensureRecord(provider: string, modelKeyOrId: string): InternalHealthRecord {
    const resolved = resolveProviderModel(provider, modelKeyOrId);
    const canonicalKey = resolved.canonicalKey;
    const compositeKey = provider + ":" + canonicalKey;
    if (Object.prototype.hasOwnProperty.call(this.records, compositeKey)) {
      return this.records[compositeKey];
    }

    const spec = resolved.spec;
    const isEmbedding = Boolean(spec && spec.role === "embeddings");
    const voiceAllowed = isEmbedding
      ? false
      : spec && typeof spec.voice_allowed === "boolean"
        ? spec.voice_allowed
        : true;
    const reportedMedianTtftMs =
      spec && typeof spec.reported_median_latency_s === "number"
        ? Math.round(spec.reported_median_latency_s * 1000)
        : null;

    const rec: InternalHealthRecord = {
      provider,
      modelKey: canonicalKey,
      modelId: spec ? spec.id : modelKeyOrId,
      retired: false,
      cooldownUntil: 0,
      consecutiveErrors: 0,
      ttftSamplesMs: [],
      voiceAllowed,
      reportedMedianTtftMs,
      lastStatus: null,
      lastUpdatedAt: this.nowFn(),
    };
    this.records[compositeKey] = rec;
    return rec;
  }

  /** Rejestruje pomiar TTFT (w ms), utrzymując rolowane okno 9 ostatnich próbek do obliczania mediany. */
  recordLatency(provider: string, modelKey: string, ttftMs: number): void {
    const rec = this.ensureRecord(provider, modelKey);
    if (typeof ttftMs === "number" && isFinite(ttftMs) && ttftMs >= 0) {
      rec.ttftSamplesMs.push(ttftMs);
      if (rec.ttftSamplesMs.length > 9) {
        rec.ttftSamplesMs = rec.ttftSamplesMs.slice(rec.ttftSamplesMs.length - 9);
      }
      rec.lastUpdatedAt = this.nowFn();
    }
  }

  /** Rejestruje udane wywołanie modelu, zeruje licznik błędów z rzędu i zapisuje TTFT. */
  recordSuccess(
    provider: string,
    modelKey: string,
    ttftMs: number,
    headers?: RateLimitHeaders,
  ): void {
    const rec = this.ensureRecord(provider, modelKey);
    rec.consecutiveErrors = 0;
    rec.cooldownUntil = 0;
    rec.lastStatus = 200;
    if (headers) {
      rec.lastRateLimitHeaders = headers;
    }
    this.recordLatency(provider, modelKey, ttftMs);
    rec.lastUpdatedAt = this.nowFn();
  }

  /**
   * Rejestruje błąd wywołania dostawcy:
   * - 404 / 410 przy `auto_disable_retired_ids` trwale oznacza model jako `retired = true`,
   * - 429 ustawia cooldown na `max(retryAfterSec, cooldown_min_after_429 * 60)` sekund,
   * - 3 błędy z rzędu (`evict_on_consecutive_errors`) ustawiają 5-minutowy cooldown.
   */
  recordError(
    provider: string,
    modelKey: string,
    status?: number,
    retryAfterSec?: number,
  ): void {
    const rec = this.ensureRecord(provider, modelKey);
    const nowTs = this.nowFn();
    rec.consecutiveErrors += 1;
    rec.lastStatus = typeof status === "number" ? status : null;
    rec.lastUpdatedAt = nowTs;

    if ((status === 404 || status === 410) && this.autoDisableRetiredIds) {
      rec.retired = true;
    }

    if (status === 429) {
      const retrySec =
        typeof retryAfterSec === "number" && isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec
          : 0;
      const cooldownMs = Math.max(retrySec, this.cooldownMinAfter429 * 60) * 1000;
      rec.cooldownUntil = Math.max(rec.cooldownUntil, nowTs + cooldownMs);
    }

    if (rec.consecutiveErrors >= this.evictOnConsecutiveErrors) {
      const fiveMinMs = 5 * 60 * 1000;
      rec.cooldownUntil = Math.max(rec.cooldownUntil, nowTs + fiveMinMs);
    }
  }

  /** Zwraca rolowaną medianę TTFT z ostatnich maks. 9 pomiarów lub `null`, gdy brak pomiarów. */
  getMedianTtftMs(provider: string, modelKey: string): number | null {
    const rec = this.ensureRecord(provider, modelKey);
    if (rec.ttftSamplesMs.length === 0) {
      return null;
    }
    const sorted = rec.ttftSamplesMs.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) {
      return sorted[mid];
    }
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /** Sprawdza, czy model nie został wycofany (`retired`) ani nie przebywa w okresie cooldownu. */
  isAvailable(provider: string, modelKey: string, now?: number): boolean {
    const provEntry = PROVIDER_REGISTRY[provider];
    if (provEntry && provEntry.enabled === false) {
      return false;
    }
    const rec = this.ensureRecord(provider, modelKey);
    if (rec.retired) {
      return false;
    }
    const ts = typeof now === "number" ? now : this.nowFn();
    return rec.cooldownUntil <= ts;
  }

  /**
   * Sprawdza kwalifikację modelu do ścieżki głosowej czasu rzeczywistego (`FAST_VOICE` / `PRIORITY_VOICE`).
   * Odrzuca modele z `voice_allowed === false`, wycofane, w cooldownie lub z medianą TTFT > 2500 ms.
   */
  isModelEligibleForVoice(provider: string, modelKey: string, now?: number): boolean {
    const rec = this.ensureRecord(provider, modelKey);
    if (!rec.voiceAllowed) {
      return false;
    }
    if (!this.isAvailable(provider, modelKey, now)) {
      return false;
    }
    const median = this.getMedianTtftMs(provider, modelKey);
    if (median !== null && median > this.maxTtftMsForVoice) {
      return false;
    }
    if (
      median === null &&
      rec.reportedMedianTtftMs !== null &&
      rec.reportedMedianTtftMs > this.maxTtftMsForVoice
    ) {
      return false;
    }
    return true;
  }

  /** Zwraca pełną migawkę zdrowia wszystkich monitorowanych oraz skonfigurowanych modeli. */
  getSnapshot(): Record<string, HealthSnapshot> {
    const providerNames = Object.keys(PROVIDER_REGISTRY);
    for (let i = 0; i < providerNames.length; i++) {
      const pName = providerNames[i];
      const modelKeys = Object.keys(PROVIDER_REGISTRY[pName].models);
      for (let j = 0; j < modelKeys.length; j++) {
        this.ensureRecord(pName, modelKeys[j]);
      }
    }

    const nowTs = this.nowFn();
    const out: Record<string, HealthSnapshot> = {};
    const recordKeys = Object.keys(this.records);
    for (let i = 0; i < recordKeys.length; i++) {
      const k = recordKeys[i];
      const rec = this.records[k];
      const medianTtftMs = this.getMedianTtftMs(rec.provider, rec.modelKey);
      const available = this.isAvailable(rec.provider, rec.modelKey, nowTs);
      const eligibleForVoice = this.isModelEligibleForVoice(rec.provider, rec.modelKey, nowTs);
      out[k] = {
        key: k,
        provider: rec.provider,
        modelKey: rec.modelKey,
        modelId: rec.modelId,
        retired: rec.retired,
        cooldownUntil: rec.cooldownUntil,
        consecutiveErrors: rec.consecutiveErrors,
        ttftSamplesMs: rec.ttftSamplesMs.slice(),
        medianTtftMs,
        voiceAllowed: rec.voiceAllowed,
        eligibleForVoice,
        available,
        lastStatus: rec.lastStatus,
        lastUpdatedAt: rec.lastUpdatedAt,
        lastRateLimitHeaders: rec.lastRateLimitHeaders,
      };
    }
    return out;
  }
}

interface ProviderQuotaUsage {
  dayKey: string;
  requestsUsed: number;
  neuronsUsed: number;
  tokensUsed: number;
  headerRemainingRequests: number | null;
  headerLimitRequests: number | null;
  headerRemainingTokens: number | null;
  headerLimitTokens: number | null;
}

function getUtcDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return String(y) + "-" + m + "-" + day;
}

function readHeaderNumber(headers: RateLimitHeaders, targetLowerName: string): number | null {
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k.toLowerCase() === targetLowerName) {
      const raw = headers[k];
      if (raw === undefined) {
        return null;
      }
      const parsed = typeof raw === "number" ? raw : Number(String(raw).trim());
      return isFinite(parsed) && parsed >= 0 ? parsed : null;
    }
  }
  return null;
}

/**
 * Strażnik dziennych limitów zapytań, tokenów i neuronów dla dostawców chmurowych.
 * Chroni rezerwę Groq (15%, brak zadań w tle, brak domyślnego `FAST_VOICE`),
 * budżet neuronów Cloudflare Workers AI (9000) oraz dzienny limit OpenRouter `:free` (45).
 */
export class QuotaGovernor {
  private readonly usageByProvider: Record<string, ProviderQuotaUsage> = {};
  private readonly nowFn: () => number;

  constructor(opts?: { now?: () => number }) {
    this.nowFn = opts && opts.now ? opts.now : () => Date.now();
  }

  private getState(provider: string): ProviderQuotaUsage {
    const today = getUtcDayKey(this.nowFn());
    const existing = this.usageByProvider[provider];
    if (existing && existing.dayKey === today) {
      return existing;
    }
    const fresh: ProviderQuotaUsage = {
      dayKey: today,
      requestsUsed: 0,
      neuronsUsed: 0,
      tokensUsed: 0,
      headerRemainingRequests: null,
      headerLimitRequests: null,
      headerRemainingTokens: null,
      headerLimitTokens: null,
    };
    this.usageByProvider[provider] = fresh;
    return fresh;
  }

  /** Rejestruje zużycie jednostek (zapytań, neuronów lub tokenów) dla wskazanego dostawcy. */
  recordUsage(
    provider: string,
    units?: { requests?: number; neurons?: number; tokens?: number },
  ): void {
    const st = this.getState(provider);
    const reqDelta =
      units && typeof units.requests === "number"
        ? units.requests
        : units && (units.neurons !== undefined || units.tokens !== undefined)
          ? 0
          : 1;
    const neuronDelta = units && typeof units.neurons === "number" ? units.neurons : 0;
    const tokenDelta = units && typeof units.tokens === "number" ? units.tokens : 0;

    if (reqDelta > 0) st.requestsUsed += reqDelta;
    if (neuronDelta > 0) st.neuronsUsed += neuronDelta;
    if (tokenDelta > 0) st.tokensUsed += tokenDelta;
  }

  /** Aktualizuje stan dostępnych limitów na podstawie nagłówków HTTP `x-ratelimit-*`. */
  updateFromHeaders(provider: string, headers: RateLimitHeaders): void {
    const st = this.getState(provider);
    const remReq = readHeaderNumber(headers, "x-ratelimit-remaining-requests");
    const limReq = readHeaderNumber(headers, "x-ratelimit-limit-requests");
    const remTok = readHeaderNumber(headers, "x-ratelimit-remaining-tokens");
    const limTok = readHeaderNumber(headers, "x-ratelimit-limit-tokens");

    if (remReq !== null) st.headerRemainingRequests = remReq;
    if (limReq !== null && limReq > 0) st.headerLimitRequests = limReq;
    if (remTok !== null) st.headerRemainingTokens = remTok;
    if (limTok !== null && limTok > 0) st.headerLimitTokens = limTok;
  }

  private computeHeaderPct(st: ProviderQuotaUsage, fallbackReqLimit?: number, fallbackTokLimit?: number): number | null {
    let minPct: number | null = null;

    if (st.headerRemainingRequests !== null) {
      const denom =
        st.headerLimitRequests !== null && st.headerLimitRequests > 0
          ? st.headerLimitRequests
          : fallbackReqLimit && fallbackReqLimit > 0
            ? fallbackReqLimit
            : null;
      if (denom !== null) {
        const pct = Math.max(0, Math.min(100, (st.headerRemainingRequests / denom) * 100));
        minPct = minPct === null ? pct : Math.min(minPct, pct);
      } else if (st.headerRemainingRequests <= 0) {
        minPct = 0;
      }
    }

    if (st.headerRemainingTokens !== null) {
      const denom =
        st.headerLimitTokens !== null && st.headerLimitTokens > 0
          ? st.headerLimitTokens
          : fallbackTokLimit && fallbackTokLimit > 0
            ? fallbackTokLimit
            : null;
      if (denom !== null) {
        const pct = Math.max(0, Math.min(100, (st.headerRemainingTokens / denom) * 100));
        minPct = minPct === null ? pct : Math.min(minPct, pct);
      } else if (st.headerRemainingTokens <= 0) {
        minPct = 0;
      }
    }

    return minPct;
  }

  /**
   * Ocenia, czy dostawca może zostać użyty w danym trybie routingu i kontekście zadania.
   */
  canUseProvider(
    provider: string,
    opts: { mode: TriHemisphereMode; isBackgroundJob?: boolean },
  ): { allowed: boolean; remainingPct: number; reason?: string } {
    if (provider === "ollama" || provider === "deterministic") {
      return { allowed: true, remainingPct: 100 };
    }

    const st = this.getState(provider);

    if (provider === "groq") {
      const groqCfg = TRI_HEMISPHERE_CONFIG.providers.groq;
      const rpd = groqCfg.limits.rpd;
      const tpd = groqCfg.limits.tpd;
      const minReservePct = groqCfg.limits.min_reserve_pct;

      const localReqPct = Math.max(0, ((rpd - st.requestsUsed) / rpd) * 100);
      const localTokPct = Math.max(0, ((tpd - st.tokensUsed) / tpd) * 100);
      const hdrPct = this.computeHeaderPct(st, rpd, tpd);
      const remainingPct = Math.round(
        (hdrPct !== null
          ? Math.min(localReqPct, localTokPct, hdrPct)
          : Math.min(localReqPct, localTokPct)) * 100,
      ) / 100;

      if (opts.isBackgroundJob === true && groqCfg.allow_background_jobs === false) {
        return {
          allowed: false,
          remainingPct,
          reason: "GROQ_BACKGROUND_JOBS_BLOCKED",
        };
      }

      if (opts.mode === "FAST_VOICE" && groqCfg.allow_default_fast_voice === false) {
        return {
          allowed: false,
          remainingPct,
          reason: "GROQ_FAST_VOICE_BLOCKED",
        };
      }

      if (remainingPct < minReservePct) {
        return {
          allowed: false,
          remainingPct,
          reason: "GROQ_BELOW_MIN_RESERVE_PCT",
        };
      }

      return { allowed: true, remainingPct };
    }

    if (provider === "cloudflare_workers_ai") {
      const cfLimits = TRI_HEMISPHERE_CONFIG.providers.cloudflare_workers_ai.limits;
      const safeBudget = cfLimits.app_safe_budget;
      const localNeuronPct = Math.max(0, ((safeBudget - st.neuronsUsed) / safeBudget) * 100);
      const hdrPct = this.computeHeaderPct(st);
      const remainingPct = Math.round(
        (hdrPct !== null ? Math.min(localNeuronPct, hdrPct) : localNeuronPct) * 100,
      ) / 100;

      if (st.neuronsUsed >= safeBudget || remainingPct <= 0) {
        return {
          allowed: false,
          remainingPct: 0,
          reason: "CLOUDFLARE_SAFE_NEURON_BUDGET_EXCEEDED",
        };
      }
      return { allowed: true, remainingPct };
    }

    if (provider === "openrouter_free") {
      const orLimits = TRI_HEMISPHERE_CONFIG.providers.openrouter_free.limits;
      const safeCap = orLimits.app_safe_daily_cap;
      const localReqPct = Math.max(0, ((safeCap - st.requestsUsed) / safeCap) * 100);
      const hdrPct = this.computeHeaderPct(st, safeCap);
      const remainingPct = Math.round(
        (hdrPct !== null ? Math.min(localReqPct, hdrPct) : localReqPct) * 100,
      ) / 100;

      if (opts.isBackgroundJob === true && orLimits.allow_background_jobs === false) {
        return {
          allowed: false,
          remainingPct,
          reason: "OPENROUTER_FREE_BACKGROUND_JOBS_BLOCKED",
        };
      }

      if (st.requestsUsed >= safeCap || remainingPct <= 0) {
        return {
          allowed: false,
          remainingPct: 0,
          reason: "OPENROUTER_FREE_DAILY_CAP_EXCEEDED",
        };
      }

      return { allowed: true, remainingPct };
    }

    const hdrPct = this.computeHeaderPct(st);
    const remainingPct = hdrPct !== null ? Math.round(hdrPct * 100) / 100 : 100;
    if (remainingPct <= 0) {
      return {
        allowed: false,
        remainingPct: 0,
        reason: "PROVIDER_RATE_LIMIT_EXHAUSTED",
      };
    }

    return { allowed: true, remainingPct };
  }
}

const REFLEX_SHORT_CMD_RE =
  /^(?:stop|stój|stoj|anuluj|cisza|przerwij|pauza|wznów|wznow|status|jaki\s+status|stan\s+systemu|ping|która\s+godzina|ktora\s+godzina|jaka\s+godzina|czas|data|głośniej|glosniej|ciszej|wycisz|ok|okej|dobra|jasne|dzięki|dzieki|cześć|czesc|hej|witaj|bateria|vram|pomoc)[!?. ]*$/i;

function isShortLocalReflexCommand(text: string, hasImage?: boolean): boolean {
  if (hasImage) {
    return false;
  }
  const clean = text.trim();
  if (!clean || clean.length > 48) {
    return false;
  }
  return REFLEX_SHORT_CMD_RE.test(clean);
}

/**
 * Równoległa bramka regułowa routingu Tri-Hemisphere 2.0.
 * Klasyfikuje i wybiera trasę deterministycznie w < 1 ms bez oczekiwania na lokalny model LLM.
 */
export class TriHemisphereRouter {
  readonly health: ProviderHealthMonitor;
  readonly quota: QuotaGovernor;
  readonly hardware: HardwareBudgetGovernor;
  private readonly nowFn: () => number;

  constructor(opts?: {
    health?: ProviderHealthMonitor;
    quota?: QuotaGovernor;
    hardware?: HardwareBudgetGovernor;
    now?: () => number;
  }) {
    this.nowFn = opts && opts.now ? opts.now : () => Date.now();
    this.health =
      opts && opts.health ? opts.health : new ProviderHealthMonitor({ now: this.nowFn });
    this.quota = opts && opts.quota ? opts.quota : new QuotaGovernor({ now: this.nowFn });
    this.hardware =
      opts && opts.hardware
        ? opts.hardware
        : new HardwareBudgetGovernor({ now: this.nowFn });
  }

  private buildCandidateFromRef(
    ref: string,
    role: RouteCandidate["role"] = "primary",
  ): RouteCandidate | null {
    if (ref === "deterministic_rules" || ref === "deterministic_tools") {
      return {
        ref,
        provider: "deterministic",
        modelKey: ref,
        modelId: ref,
        isLocal: true,
        voiceAllowed: true,
        speedRank: ref === "deterministic_rules" ? 0 : 99,
        qualityRank: 5,
        reasoningRank: 5,
        medianTtftMs: 0,
        role,
      };
    }

    if (ref === "colab_burst_gpu") {
      const colabProv = PROVIDER_REGISTRY.colab_burst_gpu;
      if (!colabProv || !colabProv.enabled) {
        return null;
      }
      const spec = colabProv.models.burst_primary;
      if (!spec) {
        return null;
      }
      return {
        ref: "colab_burst_gpu:burst_primary",
        provider: "colab_burst_gpu",
        modelKey: "burst_primary",
        modelId: spec.id,
        isLocal: false,
        voiceAllowed: false,
        speedRank: spec.speed_rank || 3,
        qualityRank: spec.quality_rank || 2,
        reasoningRank: spec.reasoning_rank || 2,
        medianTtftMs: this.health.getMedianTtftMs("colab_burst_gpu", "burst_primary"),
        role,
      };
    }

    const colonIdx = ref.indexOf(":");
    if (colonIdx === -1) {
      return null;
    }

    const provider = ref.slice(0, colonIdx);
    const modelKey = ref.slice(colonIdx + 1);
    const resolved = resolveProviderModel(provider, modelKey);
    if (!resolved.spec) {
      return null;
    }

    const spec = resolved.spec;
    const isLocal = provider === "ollama";
    const isEmbedding = spec.role === "embeddings";
    const voiceAllowed = isEmbedding
      ? false
      : typeof spec.voice_allowed === "boolean"
        ? spec.voice_allowed
        : true;

    return {
      ref: provider + ":" + resolved.canonicalKey,
      provider,
      modelKey: resolved.canonicalKey,
      modelId: spec.id,
      isLocal,
      voiceAllowed,
      speedRank: typeof spec.speed_rank === "number" ? spec.speed_rank : 3,
      qualityRank: typeof spec.quality_rank === "number" ? spec.quality_rank : 3,
      reasoningRank: typeof spec.reasoning_rank === "number" ? spec.reasoning_rank : 3,
      medianTtftMs: this.health.getMedianTtftMs(provider, resolved.canonicalKey),
      disableThinking: spec.disable_thinking,
      numCtx: spec.num_ctx,
      keepAlive: spec.keep_alive,
      role,
    };
  }

  private isCandidateEligible(
    candidate: RouteCandidate,
    opts: {
      mode: TriHemisphereMode;
      localOnly: boolean;
      isOffline: boolean;
      isBackgroundJob?: boolean;
      hasAvx2?: boolean;
      nowTs: number;
    },
  ): boolean {
    if ((opts.localOnly || opts.isOffline) && !candidate.isLocal) {
      return false;
    }

    if (candidate.provider === "ollama" && opts.hasAvx2 === false) {
      return false;
    }

    if (candidate.provider === "deterministic") {
      return true;
    }

    if (!this.health.isAvailable(candidate.provider, candidate.modelKey, opts.nowTs)) {
      return false;
    }

    if (opts.mode === "FAST_VOICE" || opts.mode === "PRIORITY_VOICE") {
      if (!this.health.isModelEligibleForVoice(candidate.provider, candidate.modelKey, opts.nowTs)) {
        return false;
      }
    }

    const quotaRes = this.quota.canUseProvider(candidate.provider, {
      mode: opts.mode,
      isBackgroundJob: opts.isBackgroundJob,
    });
    if (!quotaRes.allowed) {
      return false;
    }

    return true;
  }

  private buildOfflineFallbackCandidates(hasAvx2?: boolean, nowTs?: number): RouteCandidate[] {
    const offlineRefs = TRI_HEMISPHERE_CONFIG.routing_2_0.OFFLINE;
    const out: RouteCandidate[] = [];
    const ts = typeof nowTs === "number" ? nowTs : this.nowFn();

    for (let i = 0; i < offlineRefs.length; i++) {
      const cand = this.buildCandidateFromRef(offlineRefs[i], "fallback");
      if (!cand) {
        continue;
      }
      if (cand.provider === "ollama" && hasAvx2 === false) {
        continue;
      }
      if (
        cand.provider !== "deterministic" &&
        !this.health.isAvailable(cand.provider, cand.modelKey, ts)
      ) {
        continue;
      }
      out.push(cand);
    }

    if (out.length === 0) {
      const det = this.buildCandidateFromRef("deterministic_tools", "fallback");
      if (det) {
        out.push(det);
      }
    }

    return out;
  }

  /**
   * Klasyfikuje zapytanie i wyznacza uporządkowaną listę kandydatów z bezpiecznym fallbackiem `OFFLINE`.
   */
  classifyAndRoute(input: {
    text: string;
    isOffline?: boolean;
    escalated?: boolean;
    isBackgroundJob?: boolean;
    tags?: string[];
    requiresDeepReasoning?: boolean;
    hasImage?: boolean;
    hasAvx2?: boolean;
  }): RouteDecision {
    const perfNow =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? () => performance.now()
        : () => Date.now();
    const t0 = perfNow();
    const nowTs = this.nowFn();

    const rawText = String(input && input.text ? input.text : "");
    const redaction = TRI_HEMISPHERE_CONFIG.privacy.redact_secrets_before_cloud
      ? redactSecretsBeforeCloud(rawText)
      : { redacted: rawText, hits: [] };

    const blockedLocalTags = TRI_HEMISPHERE_CONFIG.privacy.local_only_tags.map((t) =>
      t.toLowerCase(),
    );
    let matchedLocalTag: string | null = null;
    if (input.tags && Array.isArray(input.tags)) {
      for (let i = 0; i < input.tags.length; i++) {
        const tagNorm = String(input.tags[i] || "").trim().toLowerCase();
        if (blockedLocalTags.indexOf(tagNorm) !== -1) {
          matchedLocalTag = tagNorm;
          break;
        }
      }
    }

    const localOnly = matchedLocalTag !== null;
    const isOffline = Boolean(input.isOffline);

    let mode: TriHemisphereMode;
    let reason: string;

    if (localOnly) {
      mode = "OFFLINE";
      reason = "LOCAL_ONLY_TAG:" + matchedLocalTag;
    } else if (isOffline) {
      mode = "OFFLINE";
      reason = "OFFLINE_NETWORK_MODE";
    } else if (input.isBackgroundJob) {
      mode = "ASYNC_DEEP";
      reason = "BACKGROUND_ASYNC_JOB";
    } else if (input.requiresDeepReasoning) {
      mode = "DEEP_TOURNAMENT";
      reason = "DEEP_REASONING_TOURNAMENT";
    } else if (input.escalated) {
      mode = "PRIORITY_VOICE";
      reason = "ESCALATED_PRIORITY_VOICE";
    } else if (isShortLocalReflexCommand(rawText, input.hasImage)) {
      mode = "REFLEX";
      reason = "SHORT_LOCAL_REFLEX_COMMAND";
    } else {
      mode = "FAST_VOICE";
      reason = "DEFAULT_FAST_VOICE_GATE";
    }

    const routingCfg = TRI_HEMISPHERE_CONFIG.routing_2_0;
    let primaryRefs: Array<{ ref: string; role: RouteCandidate["role"] }> = [];

    if (mode === "OFFLINE") {
      primaryRefs = routingCfg.OFFLINE.map((r) => ({ ref: r, role: "primary" as const }));
    } else if (mode === "REFLEX") {
      primaryRefs = routingCfg.REFLEX.map((r) => ({ ref: r, role: "primary" as const }));
    } else if (mode === "FAST_VOICE") {
      primaryRefs = routingCfg.FAST_VOICE.map((r) => ({ ref: r, role: "primary" as const }));
    } else if (mode === "PRIORITY_VOICE") {
      primaryRefs = routingCfg.PRIORITY_VOICE.map((r) => ({ ref: r, role: "primary" as const }));
    } else if (mode === "ASYNC_DEEP") {
      primaryRefs = routingCfg.ASYNC_DEEP.map((r) => ({ ref: r, role: "primary" as const }));
      if (input.hasImage) {
        primaryRefs.unshift({ ref: "nvidia_nim:nv_vision", role: "primary" });
      }
    } else {
      // DEEP_TOURNAMENT
      const dt = routingCfg.DEEP_TOURNAMENT;
      primaryRefs.push({ ref: dt.architect, role: "architect" });
      primaryRefs.push({ ref: dt.critic, role: "critic" });
      if (input.hasImage) {
        primaryRefs.push({ ref: "nvidia_nim:nv_vision", role: "tie_breaker" });
      }
      for (let i = 0; i < dt.tie_breaker_optional.length; i++) {
        primaryRefs.push({ ref: dt.tie_breaker_optional[i], role: "tie_breaker" });
      }
    }

    const indexedEligible: Array<{ cand: RouteCandidate; idx: number }> = [];
    for (let i = 0; i < primaryRefs.length; i++) {
      const item = primaryRefs[i];
      const cand = this.buildCandidateFromRef(item.ref, item.role);
      if (!cand) {
        continue;
      }
      if (
        this.isCandidateEligible(cand, {
          mode,
          localOnly,
          isOffline,
          isBackgroundJob: input.isBackgroundJob,
          hasAvx2: input.hasAvx2,
          nowTs,
        })
      ) {
        indexedEligible.push({ cand, idx: i });
      }
    }

    if (mode === "FAST_VOICE" || mode === "PRIORITY_VOICE") {
      // Sortowanie po speed_rank (chmurowe modele głosowe przed lokalnym fallbackiem, potem TTFT i kolejność bazowa)
      indexedEligible.sort((a, b) => {
        if (a.cand.isLocal !== b.cand.isLocal) {
          return a.cand.isLocal ? 1 : -1;
        }
        if (a.cand.speedRank !== b.cand.speedRank) {
          return a.cand.speedRank - b.cand.speedRank;
        }
        if (a.cand.medianTtftMs !== null && b.cand.medianTtftMs !== null) {
          if (a.cand.medianTtftMs !== b.cand.medianTtftMs) {
            return a.cand.medianTtftMs - b.cand.medianTtftMs;
          }
        }
        return a.idx - b.idx;
      });
    } else if (mode === "DEEP_TOURNAMENT" || mode === "ASYNC_DEEP") {
      // Sortowanie po sumie quality_rank + reasoning_rank (mniejsza ranga = wyższa jakość/rozumowanie)
      indexedEligible.sort((a, b) => {
        const scoreA = a.cand.qualityRank + a.cand.reasoningRank;
        const scoreB = b.cand.qualityRank + b.cand.reasoningRank;
        if (scoreA !== scoreB) {
          return scoreA - scoreB;
        }
        return a.idx - b.idx;
      });
    }

    const candidates: RouteCandidate[] = [];
    const seenRefs: Record<string, boolean> = {};
    let hasCloudCandidate = false;

    for (let i = 0; i < indexedEligible.length; i++) {
      const c = indexedEligible[i].cand;
      if (!seenRefs[c.ref]) {
        seenRefs[c.ref] = true;
        if (!c.isLocal) {
          hasCloudCandidate = true;
        }
        candidates.push(c);
      }
    }

    // Zawsze dokładamy bezpieczny fallback OFFLINE na koniec listy (gwarancja ciągłości działania).
    const offlineFallback = this.buildOfflineFallbackCandidates(input.hasAvx2, nowTs);
    for (let i = 0; i < offlineFallback.length; i++) {
      const fb = offlineFallback[i];
      if (!seenRefs[fb.ref]) {
        seenRefs[fb.ref] = true;
        candidates.push(fb);
      }
    }

    const expectsCloud =
      mode === "FAST_VOICE" ||
      mode === "PRIORITY_VOICE" ||
      mode === "DEEP_TOURNAMENT" ||
      mode === "ASYNC_DEEP";
    const fallbackToOffline = mode === "OFFLINE" || (expectsCloud && !hasCloudCandidate);

    if (expectsCloud && !hasCloudCandidate) {
      reason = reason + ":FALLBACK_TO_OFFLINE";
    }

    let tournament: RouteDecision["tournament"] = undefined;
    if (mode === "DEEP_TOURNAMENT") {
      let architect: RouteCandidate | null = null;
      let critic: RouteCandidate | null = null;
      const tieBreakers: RouteCandidate[] = [];
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        if (c.role === "architect" && !architect) {
          architect = c;
        } else if (c.role === "critic" && !critic) {
          critic = c;
        } else if (c.role === "tie_breaker") {
          tieBreakers.push(c);
        }
      }
      tournament = {
        architect,
        critic,
        tieBreakers,
        evidenceJudge: routingCfg.DEEP_TOURNAMENT.evidence_judge,
        groundTruthWins: routingCfg.DEEP_TOURNAMENT.ground_truth_wins,
      };
    }

    const ruleLatencyMs = Math.max(0, Math.round((perfNow() - t0) * 1000) / 1000);

    return {
      mode,
      localOnly,
      candidates,
      fallbackToOffline,
      ruleLatencyMs,
      reason,
      redactedHint: redaction.redacted,
      redactionHits: redaction.hits,
      tournament,
    };
  }
}
