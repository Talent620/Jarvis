/**
 * JARVIS Intelligence Mesh 4.0 — zunifikowana siatka 11 dostawców + 10-rolny ModelRouter sterowany benchmarkami.
 *
 * Komponuje `engineManager.ts` (9 silników bazowych) z `kaggleProvider.ts`, `globalCostLedger.ts` oraz
 * `local-device` / `cloud-free` w jeden spójny kontrakt operacyjny bez duplikowania lub łamania `ALL_MANAGED_ENGINE_IDS`.
 * 100% ES2019-safe.
 */
import {
  getEnginesSnapshot,
  restartManagedEngine,
  startManagedEngine,
  stopManagedEngine,
  type ManagedEngineId,
  type ManagedEngineState,
} from "./engineManager";
import { getColabUsageSummary } from "./colabTelemetry";
import {
  checkKaggleAvailability,
  getActiveKaggleTransportBadge,
  getKaggleQueueSummary,
  getLocalKaggleCredentials,
  KAGGLE_CAPABILITIES,
} from "./kaggleProvider";
import {
  evaluateProviderCostAllowance,
  getGlobalCostLedgerSummary,
  type CostCategoryId,
  type CostOptimizationMode,
} from "./globalCostLedger";
import { store } from "./store";

export type MeshProviderId =
  | "colab"
  | "kaggle"
  | "modal"
  | "ollama"
  | "local-device"
  | "gemini"
  | "cloud-free"
  | "whisper-stt"
  | "tts"
  | "forge"
  | "antigravity";

export const ALL_MESH_PROVIDER_IDS: readonly MeshProviderId[] = [
  "colab",
  "kaggle",
  "modal",
  "ollama",
  "local-device",
  "gemini",
  "cloud-free",
  "whisper-stt",
  "tts",
  "forge",
  "antigravity",
];

export type MeshProviderStatus =
  | "OFF"
  | "STARTING"
  | "WARMING"
  | "READY"
  | "BUSY"
  | "DEGRADED"
  | "QUOTA_EXCEEDED"
  | "AUTH_REQUIRED"
  | "OFFLINE"
  | "ERROR";

export type MeshWorkloadRole =
  | "live_conversation"
  | "fast_reflex"
  | "deep_reasoning"
  | "coding_architecture"
  | "tool_calling"
  | "polish_naturalness"
  | "multimodal_vision"
  | "batch_background"
  | "embeddings_rag"
  | "uncensored_creative";

export const ALL_MESH_WORKLOAD_ROLES: readonly MeshWorkloadRole[] = [
  "live_conversation",
  "fast_reflex",
  "deep_reasoning",
  "coding_architecture",
  "tool_calling",
  "polish_naturalness",
  "multimodal_vision",
  "batch_background",
  "embeddings_rag",
  "uncensored_creative",
];

export interface MeshProviderCapabilities {
  liveVoice: boolean;
  streamingChat: boolean;
  toolCalling: boolean;
  vision: boolean;
  batchCompute: boolean;
  uncensored: boolean;
  embeddings: boolean;
  stt: boolean;
  tts: boolean;
}

export interface MeshProviderDescriptor {
  id: MeshProviderId;
  label: string;
  managedEngineId?: ManagedEngineId;
  status: MeshProviderStatus;
  warm: boolean;
  capabilities: MeshProviderCapabilities;
  currentModel: string;
  gpu: string | null;
  vramGb: number | null;
  warmupMs: number | null;
  avgLatencyMs: number | null;
  tokensPerSec: number | null;
  costCategory: CostCategoryId;
  isColdStartExpensive: boolean;
  lastError: string | null;
  start: () => Promise<{ ok: boolean; message: string }>;
  stop: () => Promise<{ ok: boolean; message: string }>;
  healthCheck: () => Promise<MeshProviderStatus>;
}

export interface ModelBenchmarkEntry {
  providerId: MeshProviderId;
  model: string;
  provenance: "measured" | "prior";
  samples: number;
  ttftMs: number;
  tokensPerSec: number;
  warmupMs: number;
  toolCallSuccessRate: number;
  polishQualityScore: number;
  failureCount: number;
  updatedAt: number;
}

export interface MeshRouteOptions {
  requiresVision?: boolean;
  requiresUncensored?: boolean;
  requiresTools?: boolean;
  prefersStreaming?: boolean;
  isShortOrTrivial?: boolean;
  allowColdStart?: boolean;
  preferredStickyProvider?: MeshProviderId;
  estimatedPaidUsd?: number;
  now?: number;
}

export interface MeshRouteDecision {
  ok: boolean;
  role: MeshWorkloadRole;
  selectedProvider: MeshProviderId | null;
  selectedModel: string;
  costCategory: CostCategoryId | null;
  costMode: CostOptimizationMode;
  fallbackChain: MeshProviderId[];
  skippedColdStartProviders: MeshProviderId[];
  blockedByCostProviders: Array<{ providerId: MeshProviderId; reason: string }>;
  benchmarkProvenance: "measured" | "prior" | "mixed";
  rationale: string;
}

const listeners = new Set<() => void>();
const runtimeOverrides = new Map<MeshProviderId, Partial<MeshProviderDescriptor>>();
const benchmarkMap = new Map<MeshProviderId, ModelBenchmarkEntry>();

function seedInitialPriors(): void {
  if (benchmarkMap.size > 0) return;
  const baseTs = 0;
  const priors: ModelBenchmarkEntry[] = [
    {
      providerId: "modal",
      model: "Qwen/Qwen3-32B-AWQ",
      provenance: "prior",
      samples: 0,
      ttftMs: 420,
      tokensPerSec: 65,
      warmupMs: 25_000,
      toolCallSuccessRate: 0.94,
      polishQualityScore: 0.92,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "colab",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      provenance: "prior",
      samples: 0,
      ttftMs: 650,
      tokensPerSec: 42,
      warmupMs: 95_000,
      toolCallSuccessRate: 0.88,
      polishQualityScore: 0.9,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "gemini",
      model: "gemini-2.5-flash",
      provenance: "prior",
      samples: 0,
      ttftMs: 520,
      tokensPerSec: 75,
      warmupMs: 0,
      toolCallSuccessRate: 0.95,
      polishQualityScore: 0.93,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "ollama",
      model: "qwen3:4b-instruct-2507-q4_K_M",
      provenance: "prior",
      samples: 0,
      ttftMs: 260,
      tokensPerSec: 28,
      warmupMs: 1200,
      toolCallSuccessRate: 0.78,
      polishQualityScore: 0.82,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "cloud-free",
      model: "llama-3.3-70b-versatile",
      provenance: "prior",
      samples: 0,
      ttftMs: 380,
      tokensPerSec: 110,
      warmupMs: 0,
      toolCallSuccessRate: 0.86,
      polishQualityScore: 0.84,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "local-device",
      model: "refleks-local-js",
      provenance: "prior",
      samples: 0,
      ttftMs: 15,
      tokensPerSec: 999,
      warmupMs: 0,
      toolCallSuccessRate: 0.9,
      polishQualityScore: 0.72,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "kaggle",
      model: "Kaggle T4x2 Batch Worker",
      provenance: "prior",
      samples: 0,
      ttftMs: 18_000,
      tokensPerSec: 38,
      warmupMs: 45_000,
      toolCallSuccessRate: 0.8,
      polishQualityScore: 0.84,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "whisper-stt",
      model: "faster-whisper-large-v3-turbo",
      provenance: "prior",
      samples: 0,
      ttftMs: 180,
      tokensPerSec: 0,
      warmupMs: 0,
      toolCallSuccessRate: 1,
      polishQualityScore: 0.94,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "tts",
      model: "neural-tts-edge-chatterbox",
      provenance: "prior",
      samples: 0,
      ttftMs: 190,
      tokensPerSec: 0,
      warmupMs: 0,
      toolCallSuccessRate: 1,
      polishQualityScore: 0.94,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "forge",
      model: "JARVIS Forge Worker",
      provenance: "prior",
      samples: 0,
      ttftMs: 500,
      tokensPerSec: 30,
      warmupMs: 0,
      toolCallSuccessRate: 0.92,
      polishQualityScore: 0.85,
      failureCount: 0,
      updatedAt: baseTs,
    },
    {
      providerId: "antigravity",
      model: "Antigravity K53 Remote",
      provenance: "prior",
      samples: 0,
      ttftMs: 850,
      tokensPerSec: 25,
      warmupMs: 0,
      toolCallSuccessRate: 0.9,
      polishQualityScore: 0.85,
      failureCount: 0,
      updatedAt: baseTs,
    },
  ];
  for (const p of priors) benchmarkMap.set(p.providerId, p);
}

seedInitialPriors();

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeIntelligenceMesh(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setMeshProviderOverrideForTests(providerId: MeshProviderId, patch: Partial<MeshProviderDescriptor> | null): void {
  if (!patch) runtimeOverrides.delete(providerId);
  else runtimeOverrides.set(providerId, patch);
  notify();
}

export function recordModelBenchmarkSample(sample: {
  providerId: MeshProviderId;
  model?: string;
  ttftMs?: number;
  tokensPerSec?: number;
  warmupMs?: number;
  toolCallOk?: boolean;
  polishQualityScore?: number;
  failed?: boolean;
  now?: number;
}): ModelBenchmarkEntry {
  seedInitialPriors();
  const prev = benchmarkMap.get(sample.providerId) || {
    providerId: sample.providerId,
    model: sample.model || sample.providerId,
    provenance: "prior" as const,
    samples: 0,
    ttftMs: 500,
    tokensPerSec: 25,
    warmupMs: 0,
    toolCallSuccessRate: 0.85,
    polishQualityScore: 0.8,
    failureCount: 0,
    updatedAt: 0,
  };
  const nextSamples = prev.samples + 1;
  const alpha = Math.max(0.2, 1 / Math.min(8, nextSamples));
  const next: ModelBenchmarkEntry = {
    providerId: sample.providerId,
    model: sample.model || prev.model,
    provenance: "measured",
    samples: nextSamples,
    ttftMs: typeof sample.ttftMs === "number" && sample.ttftMs >= 0
      ? Math.round(prev.samples === 0 ? sample.ttftMs : prev.ttftMs * (1 - alpha) + sample.ttftMs * alpha)
      : prev.ttftMs,
    tokensPerSec: typeof sample.tokensPerSec === "number" && sample.tokensPerSec >= 0
      ? Math.round((prev.samples === 0 ? sample.tokensPerSec : prev.tokensPerSec * (1 - alpha) + sample.tokensPerSec * alpha) * 10) / 10
      : prev.tokensPerSec,
    warmupMs: typeof sample.warmupMs === "number" && sample.warmupMs >= 0 ? Math.round(sample.warmupMs) : prev.warmupMs,
    toolCallSuccessRate: typeof sample.toolCallOk === "boolean"
      ? Math.round((prev.toolCallSuccessRate * (1 - alpha) + (sample.toolCallOk ? 1 : 0) * alpha) * 100) / 100
      : prev.toolCallSuccessRate,
    polishQualityScore: typeof sample.polishQualityScore === "number"
      ? Math.round((prev.polishQualityScore * (1 - alpha) + Math.max(0, Math.min(1, sample.polishQualityScore)) * alpha) * 100) / 100
      : prev.polishQualityScore,
    failureCount: prev.failureCount + (sample.failed ? 1 : 0),
    updatedAt: sample.now ?? Date.now(),
  };
  benchmarkMap.set(sample.providerId, next);
  notify();
  return next;
}

export function getModelBenchmarkMatrix(): ModelBenchmarkEntry[] {
  seedInitialPriors();
  return ALL_MESH_PROVIDER_IDS
    .map((id) => benchmarkMap.get(id))
    .filter((x): x is ModelBenchmarkEntry => Boolean(x));
}

function mapEngineStatus(e?: ManagedEngineState): MeshProviderStatus {
  if (!e) return "OFF";
  if (e.status === "READY") return "READY";
  if (e.status === "STARTING") return "STARTING";
  if (e.status === "BUSY") return "BUSY";
  if (e.status === "ERROR") return "ERROR";
  return "OFF";
}

function defaultCapabilitiesFor(id: MeshProviderId): MeshProviderCapabilities {
  switch (id) {
    case "colab":
      return {
        liveVoice: true,
        streamingChat: true,
        toolCalling: true,
        vision: true,
        batchCompute: true,
        uncensored: true,
        embeddings: true,
        stt: true,
        tts: true,
      };
    case "kaggle":
      return {
        liveVoice: KAGGLE_CAPABILITIES.canServeLive, // false
        streamingChat: KAGGLE_CAPABILITIES.streamingChatAllowed, // false
        toolCalling: false,
        vision: false,
        batchCompute: true,
        uncensored: true,
        embeddings: true,
        stt: false,
        tts: false,
      };
    case "modal":
      return {
        liveVoice: true,
        streamingChat: true,
        toolCalling: true,
        vision: true,
        batchCompute: true,
        uncensored: true,
        embeddings: true,
        stt: true,
        tts: true,
      };
    case "ollama":
      return {
        liveVoice: true,
        streamingChat: true,
        toolCalling: true,
        vision: false,
        batchCompute: true,
        uncensored: true,
        embeddings: true,
        stt: false,
        tts: false,
      };
    case "local-device":
      return {
        liveVoice: true,
        streamingChat: false,
        toolCalling: true,
        vision: false,
        batchCompute: false,
        uncensored: true,
        embeddings: false,
        stt: false,
        tts: false,
      };
    case "gemini":
      return {
        liveVoice: true,
        streamingChat: true,
        toolCalling: true,
        vision: true,
        batchCompute: false,
        uncensored: false,
        embeddings: true,
        stt: false,
        tts: true,
      };
    case "cloud-free":
      return {
        liveVoice: true,
        streamingChat: true,
        toolCalling: true,
        vision: false,
        batchCompute: false,
        uncensored: false,
        embeddings: false,
        stt: false,
        tts: false,
      };
    case "whisper-stt":
      return {
        liveVoice: false,
        streamingChat: false,
        toolCalling: false,
        vision: false,
        batchCompute: false,
        uncensored: true,
        embeddings: false,
        stt: true,
        tts: false,
      };
    case "tts":
      return {
        liveVoice: false,
        streamingChat: false,
        toolCalling: false,
        vision: false,
        batchCompute: false,
        uncensored: true,
        embeddings: false,
        stt: false,
        tts: true,
      };
    case "forge":
    case "antigravity":
      return {
        liveVoice: false,
        streamingChat: true,
        toolCalling: true,
        vision: false,
        batchCompute: true,
        uncensored: false,
        embeddings: false,
        stt: false,
        tts: false,
      };
  }
}

export function getIntelligenceMeshSnapshot(now = Date.now()): {
  providers: MeshProviderDescriptor[];
  benchmarks: ModelBenchmarkEntry[];
  costSummary: ReturnType<typeof getGlobalCostLedgerSummary>;
  updatedAt: number;
} {
  seedInitialPriors();
  const engineSnap = getEnginesSnapshot();
  const byEng = new Map<ManagedEngineId, ManagedEngineState>();
  for (const e of engineSnap) byEng.set(e.id, e);

  const kaggleSnap = getKaggleQueueSummary(now);
  const colabSummary = getColabUsageSummary(undefined, now);
  const costSummary = getGlobalCostLedgerSummary(now);
  const s = store.settings;

  const mkEngineOps = (engId: ManagedEngineId) => ({
    start: async () => {
      const r = await startManagedEngine(engId);
      return { ok: r.ok, message: r.message || r.error || engId };
    },
    stop: async () => {
      const r = await stopManagedEngine(engId);
      return { ok: r.ok, message: r.message || r.error || engId };
    },
    healthCheck: async () => {
      const r = await restartManagedEngine(engId).catch(() => null);
      return r?.ok ? ("READY" as MeshProviderStatus) : mapEngineStatus(byEng.get(engId));
    },
  });

  const buildDescriptor = (id: MeshProviderId): MeshProviderDescriptor => {
    const ov = runtimeOverrides.get(id);
    const bm = benchmarkMap.get(id)!;
    const baseCaps = defaultCapabilitiesFor(id);

    if (id === "kaggle") {
      const hasLocalCreds = getLocalKaggleCredentials().ok;
      const transport = getActiveKaggleTransportBadge();
      let status: MeshProviderStatus = "OFF";
      if (kaggleSnap.quota.remainingGpuHoursThisWeek <= 0.1) {
        status = "QUOTA_EXCEEDED";
      } else if (kaggleSnap.activeGpuJobsCount > 0) {
        status = "BUSY";
      } else if (kaggleSnap.auth.authenticated) {
        status = "READY";
      } else if (hasLocalCreds && kaggleSnap.auth.checkedAt === 0) {
        status = "READY";
      } else if (kaggleSnap.auth.installed || hasLocalCreds || transport.mode !== "unconfigured") {
        status = "AUTH_REQUIRED";
      } else {
        status = "OFFLINE";
      }
      const base: MeshProviderDescriptor = {
        id: "kaggle",
        label: "Kaggle T4×2 (Free Batch)",
        status,
        warm: status === "READY" || status === "BUSY",
        capabilities: baseCaps,
        currentModel: `Tesla T4 ×2 · 30h/tydz. (${transport.label})`,
        gpu: "NVIDIA T4 ×2",
        vramGb: 32,
        warmupMs: bm.warmupMs,
        avgLatencyMs: bm.ttftMs,
        tokensPerSec: bm.tokensPerSec,
        costCategory: "kaggle_free_quota",
        isColdStartExpensive: false,
        lastError: kaggleSnap.auth.error || kaggleSnap.blockReason,
        start: async () => {
          const st = await checkKaggleAvailability();
          return {
            ok: st.authenticated,
            message: st.authenticated
              ? `Kaggle T4×2 gotowy do zadań wsadowych (${transport.label}).`
              : (st.error || "Wymagana konfiguracja tokenu Kaggle (KGAT_… lub kaggle.json)."),
          };
        },
        stop: async () => ({ ok: true, message: "Kaggle działa zadaniowo (wsad kończy się sam)." }),
        healthCheck: async () => {
          const st = await checkKaggleAvailability();
          if (st.authenticated) return "READY";
          return st.installed || getLocalKaggleCredentials().ok ? "AUTH_REQUIRED" : "OFFLINE";
        },
      };
      return ov ? { ...base, ...ov, capabilities: { ...base.capabilities, ...(ov.capabilities || {}), liveVoice: false } } : base;
    }

    if (id === "local-device") {
      const base: MeshProviderDescriptor = {
        id: "local-device",
        label: "Lokalny Refleks / Urządzenie ($0)",
        status: "READY",
        warm: true,
        capabilities: baseCaps,
        currentModel: "refleks-local-js",
        gpu: null,
        vramGb: null,
        warmupMs: 0,
        avgLatencyMs: bm.ttftMs,
        tokensPerSec: bm.tokensPerSec,
        costCategory: "local_zero_cost",
        isColdStartExpensive: false,
        lastError: null,
        start: async () => ({ ok: true, message: "Lokalny Refleks aktywny ($0)." }),
        stop: async () => ({ ok: true, message: "Lokalny Refleks pozostaje gotowy w trybie czuwania." }),
        healthCheck: async () => "READY",
      };
      return ov ? { ...base, ...ov, capabilities: { ...base.capabilities, ...(ov.capabilities || {}) } } : base;
    }

    if (id === "cloud-free") {
      const hasGroq = Boolean(String(s.keys?.groq || "").trim());
      const hasOpenRouter = Boolean(String(s.keys?.openrouter || "").trim());
      const status: MeshProviderStatus = hasGroq || hasOpenRouter ? "READY" : "AUTH_REQUIRED";
      const base: MeshProviderDescriptor = {
        id: "cloud-free",
        label: "Cloud Free Tier (Groq / OpenRouter Free)",
        status,
        warm: status === "READY",
        capabilities: baseCaps,
        currentModel: hasGroq ? "llama-3.3-70b-versatile" : "openrouter/free",
        gpu: null,
        vramGb: null,
        warmupMs: 0,
        avgLatencyMs: bm.ttftMs,
        tokensPerSec: bm.tokensPerSec,
        costCategory: "other_cloud_free",
        isColdStartExpensive: false,
        lastError: status === "AUTH_REQUIRED" ? "Brak darmowego klucza Groq / OpenRouter Free." : null,
        start: async () => ({ ok: status === "READY", message: status === "READY" ? "Cloud Free gotowy." : "Dodaj darmowy klucz Groq lub OpenRouter." }),
        stop: async () => ({ ok: true, message: "Cloud Free bezstanowy." }),
        healthCheck: async () => status,
      };
      return ov ? { ...base, ...ov, capabilities: { ...base.capabilities, ...(ov.capabilities || {}) } } : base;
    }

    const engMap: Record<Exclude<MeshProviderId, "kaggle" | "local-device" | "cloud-free">, ManagedEngineId> = {
      colab: "colab",
      modal: "modal",
      ollama: "ollama",
      gemini: "gemini-live",
      "whisper-stt": "whisper-stt",
      tts: "tts",
      forge: "forge",
      antigravity: "antigravity",
    };
    const engId = engMap[id];
    const eng = byEng.get(engId);
    let status = mapEngineStatus(eng);
    if (id === "colab" && colabSummary.limits.exceeded) {
      status = "QUOTA_EXCEEDED";
    }
    const costCategory: CostCategoryId =
      id === "colab"
        ? "colab_compute_units"
        : id === "modal"
          ? "modal_compute_credits"
          : id === "gemini"
            ? "gemini_api_tier"
            : "local_zero_cost";
    const base: MeshProviderDescriptor = {
      id,
      label: eng?.label || id,
      managedEngineId: engId,
      status,
      warm: status === "READY" || status === "BUSY",
      capabilities: baseCaps,
      currentModel: eng?.model || bm.model,
      gpu: eng?.gpu || null,
      vramGb: eng?.vramTotalGb ?? null,
      warmupMs: bm.warmupMs,
      avgLatencyMs: eng?.latencyMs ?? bm.ttftMs,
      tokensPerSec: bm.tokensPerSec,
      costCategory,
      isColdStartExpensive: id === "colab" || id === "modal",
      lastError: eng?.lastError || null,
      ...mkEngineOps(engId),
    };
    return ov ? { ...base, ...ov, capabilities: { ...base.capabilities, ...(ov.capabilities || {}) } } : base;
  };

  return {
    providers: ALL_MESH_PROVIDER_IDS.map(buildDescriptor),
    benchmarks: getModelBenchmarkMatrix(),
    costSummary,
    updatedAt: now,
  };
}

const ROLE_PRIORITY: Record<MeshWorkloadRole, MeshProviderId[]> = {
  live_conversation: ["modal", "colab", "gemini", "ollama", "cloud-free", "local-device"],
  fast_reflex: ["local-device", "ollama", "cloud-free", "gemini", "modal", "colab"],
  deep_reasoning: ["modal", "colab", "gemini", "ollama", "cloud-free"],
  coding_architecture: ["modal", "colab", "gemini", "ollama", "forge"],
  tool_calling: ["modal", "gemini", "colab", "ollama", "cloud-free", "local-device"],
  polish_naturalness: ["gemini", "modal", "colab", "ollama", "cloud-free"],
  multimodal_vision: ["gemini", "modal", "colab"],
  batch_background: ["kaggle", "ollama", "colab", "modal", "forge"],
  embeddings_rag: ["kaggle", "ollama", "local-device", "gemini", "colab"],
  uncensored_creative: ["colab", "modal", "ollama", "kaggle"],
};

/** Wybiera najlepszego dostawcę z siatki 11 dostawców dla podanej roli przy zachowaniu budżetu $0 i anti-waste. */
export function routeWorkloadToMeshProvider(
  role: MeshWorkloadRole,
  opts: MeshRouteOptions = {},
): MeshRouteDecision {
  const now = opts.now ?? Date.now();
  const snap = getIntelligenceMeshSnapshot(now);
  const byId = new Map<MeshProviderId, MeshProviderDescriptor>();
  for (const p of snap.providers) byId.set(p.id, p);
  const bmById = new Map<MeshProviderId, ModelBenchmarkEntry>();
  for (const b of snap.benchmarks) bmById.set(b.providerId, b);

  const candidates = ROLE_PRIORITY[role] || ROLE_PRIORITY.live_conversation;
  const cheapWarmReady = snap.providers.some(
    (p) => !p.isColdStartExpensive && (p.status === "READY" || p.status === "BUSY") && p.id !== "kaggle",
  );
  const skipColdStartForTrivial =
    (role === "fast_reflex" || Boolean(opts.isShortOrTrivial)) && opts.allowColdStart !== true && cheapWarmReady;

  const skippedColdStartProviders: MeshProviderId[] = [];
  const blockedByCostProviders: Array<{ providerId: MeshProviderId; reason: string }> = [];
  const scored: Array<{ p: MeshProviderDescriptor; score: number }> = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const pid = candidates[idx];
    const p = byId.get(pid);
    if (!p) continue;

    // Twarde wykluczenie Kaggle z zadań Live / streamingowych!
    if (pid === "kaggle" && (role === "live_conversation" || role === "fast_reflex" || opts.prefersStreaming)) {
      continue;
    }

    if (opts.requiresVision && !p.capabilities.vision) continue;
    if (opts.requiresUncensored && !p.capabilities.uncensored) continue;
    if (opts.requiresTools && !p.capabilities.toolCalling) continue;
    if (opts.prefersStreaming && !p.capabilities.streamingChat) continue;

    if (p.status === "QUOTA_EXCEEDED" || p.status === "OFFLINE" || p.status === "ERROR" || p.status === "AUTH_REQUIRED") {
      continue;
    }

    // Reguła anti-waste: nie budź zimnego GPU do prostego zapytania, gdy jest tańszy/ciepły dostawca!
    if (skipColdStartForTrivial && p.isColdStartExpensive && p.status !== "READY" && p.status !== "BUSY") {
      skippedColdStartProviders.push(pid);
      continue;
    }

    // Kontrola budżetu globalCostLedger
    const costCheck = evaluateProviderCostAllowance(pid, {
      costCategory: p.costCategory,
      estimatedUsd: opts.estimatedPaidUsd ?? 0,
      now,
    });
    if (!costCheck.allowed) {
      blockedByCostProviders.push({ providerId: pid, reason: costCheck.reason || costCheck.reasonCode });
      continue;
    }

    const bm = bmById.get(pid);
    let score = (candidates.length - idx) * 20;
    if (p.status === "READY" || p.warm) score += 35; // sticky warm bonus
    if (opts.preferredStickyProvider === pid && p.warm) score += 25;
    if (p.costCategory === "local_zero_cost" || p.costCategory === "kaggle_free_quota" || p.costCategory === "other_cloud_free") {
      score += snap.costSummary.mode === "FREE-FIRST" ? 18 : 6;
    }
    if (bm && bm.ttftMs > 0 && bm.ttftMs < 500) score += 10;
    if (bm && bm.failureCount > 0) score -= Math.min(25, bm.failureCount * 5);

    scored.push({ p, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const winner = scored[0]?.p || null;
  const fallbackChain = scored.slice(1).map((x) => x.p.id);
  const measuredCount = scored.filter((x) => bmById.get(x.p.id)?.provenance === "measured").length;
  const benchmarkProvenance: MeshRouteDecision["benchmarkProvenance"] =
    measuredCount === 0 ? "prior" : measuredCount === scored.length ? "measured" : "mixed";

  return {
    ok: Boolean(winner),
    role,
    selectedProvider: winner?.id ?? null,
    selectedModel: winner?.currentModel || "",
    costCategory: winner?.costCategory ?? null,
    costMode: snap.costSummary.mode,
    fallbackChain,
    skippedColdStartProviders,
    blockedByCostProviders,
    benchmarkProvenance,
    rationale: winner
      ? `Wybrano ${winner.label} (${winner.status}) dla roli ${role} w trybie ${snap.costSummary.mode}.`
      : `Brak kwalifikującego się dostawcy dla roli ${role}.`,
  };
}

export function resetIntelligenceMeshForTests(): void {
  runtimeOverrides.clear();
  benchmarkMap.clear();
  seedInitialPriors();
}
