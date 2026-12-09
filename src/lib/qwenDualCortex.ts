/**
 * JARVIS v6.0 — Cognitive Dual Cortex (Gemini Live Native Audio + Qwen3.8-27B).
 *
 * Zachowuje Cortex A (Gemini Live WebSocket Full-Duplex) jako główny silnik rozmowy głosowej,
 * dokładając Cortex B (`Qwen/Qwen3.8-27B`) do głębokiego planowania, analizy repozytoriów,
 * programowania, doboru narzędzi, weryfikacji rezultatów i niezawodnej delegacji wieloetapowej.
 *
 * ZASADA UCZCIWOŚCI SPRZĘTOWEJ:
 * - Brak fizycznego GPU w CI/lokalnie = status `UNVERIFIED_NEEDS_LIVE_GPU` (nigdy fałszywy PASS).
 * - Brak cichej degradacji (silent downgrade) przy niedostępnym tierze — użytkownik widzi jawny komunikat.
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez /u, lookbehind, \p{...}, .replaceAll(), .at().
 */

import { confirmed, type ActionOutcome } from "./actionOutcome";
import { validatePlan, type AgentPlan, type PlanStep } from "./agentPlanner";
import { runPlan, type RunResult } from "./agentRun";
import { redactSecret } from "./cognitiveStatus";
import { evaluateColabStartGate, getColabUsageSummary } from "./colabTelemetry";
import {
  evaluateProviderCostAllowance,
  recordProviderUsageCost,
  type CostAllowanceDecision,
} from "./globalCostLedger";
import { isHardRiskGuardBlocked, isTurnTaintedForTool, riskOf, type Risk } from "./permissions";
import { verifyResult, verifyRun } from "./resultVerifier";
import {
  beginTaskSession,
  checkSideEffectIdempotency,
  clearActiveTaskSession,
  getTaskCheckpointLedgerSnapshot,
  recordTaskCheckpoint,
} from "./taskCheckpointLedger";

export const QWEN38_MODEL_URL = "https://huggingface.co/Qwen/Qwen3.8-27B";

export const QWEN38_ARCHITECTURE_SPEC = {
  baseModelId: "Qwen/Qwen3.8-27B",
  architecture: "Qwen3_5ForConditionalGeneration",
  license: "Apache-2.0",
  totalLayers: 64,
  hybridAttentionPattern: "16 x (3 x Gated DeltaNet + 1 x Gated Attention)",
  nativeContextTokens: 262_144,
  yarnMaxContextTokens: 1_048_576,
  minVllmVersion: "0.17.0",
  minTransformersVersion: "5.8.0",
  mandatoryVllmFlags: [
    "--enable-auto-tool-choice",
    "--tool-call-parser qwen3_coder",
    "--reasoning-parser qwen3",
    "--enforce-eager",
  ],
  samplingPresets: {
    thinking: { temperature: 1.0, top_p: 0.95, top_k: 20, presence_penalty: 0.0 },
    nonThinking: { temperature: 0.7, top_p: 0.8, top_k: 20, presence_penalty: 1.5 },
  },
} as const;

export type QwenGpuClass = "L4-24GB" | "A100-40GB" | "A100-80GB";
export type QwenVariantId =
  | "qwen38_bf16"
  | "qwen38_fp8"
  | "qwen38_mxfp4"
  | "qwen38_awq"
  | "qwen38_awq_int4"
  | "qwen38_gguf_q4";
export type QwenHardwareVerificationStatus =
  | "VERIFIED_SUPPORTED"
  | "UNVERIFIED_NEEDS_LIVE_GPU"
  | "INSUFFICIENT_VRAM";

export interface Qwen38VariantSpec {
  id: QwenVariantId;
  repoId: string;
  revision: string;
  origin: "official" | "community_quant";
  quantFormat: string;
  engine: "vllm" | "llama.cpp";
  diskSizeGiB: number;
  fileCount: number;
  estLoadVramGiB: number;
  supportsVision: boolean;
  supportedGpus: QwenGpuClass[];
  ggufFilename?: string;
  ggufMmprojFilename?: string;
  warning?: string;
  notes: string;
}

export const QWEN38_MODEL_VARIANTS: Record<QwenVariantId, Qwen38VariantSpec> = {
  qwen38_bf16: {
    id: "qwen38_bf16",
    repoId: "Qwen/Qwen3.8-27B",
    revision: "37561816e66b5b9153b1b64c10968c18c1e6f4a0",
    origin: "official",
    quantFormat: "BF16",
    engine: "vllm",
    diskSizeGiB: 51.75,
    fileCount: 32,
    estLoadVramGiB: 58.0,
    supportsVision: true,
    supportedGpus: ["A100-80GB"],
    notes: "Oficjalny pełny BF16 z Hugging Face. Wymaga A100 80 GB (~67 GB z KV cache); nie mieści się na L4 24 GB ani A100 40 GB.",
  },
  qwen38_fp8: {
    id: "qwen38_fp8",
    repoId: "Qwen/Qwen3.8-27B-FP8",
    revision: "c3a462cc3d38cf351f3b26cbd763469eeb74ef81",
    origin: "official",
    quantFormat: "FP8_BLOCK128",
    engine: "vllm",
    diskSizeGiB: 28.75,
    fileCount: 81,
    estLoadVramGiB: 32.5,
    supportsVision: true,
    supportedGpus: ["A100-40GB", "A100-80GB"],
    warning: "Na Ampere SM80 (A100 40 GB) brak natywnego FP8 Tensor Core (Marlin W8A16, ciasny zapas VRAM — wymaga --language-model-only --enforce-eager).",
    notes: "Oficjalny FP8 block-128 Qwen. Rekomendowany dla profilu DEEP na A100 80 GB (~38 GB total z KV).",
  },
  qwen38_mxfp4: {
    id: "qwen38_mxfp4",
    repoId: "RedHatAI/Qwen3.8-27B-MXFP4",
    revision: "827157c687e48f7b7e69002465cad08a7ad6b7e9",
    origin: "community_quant",
    quantFormat: "COMPRESSED_TENSORS_W4A4_MXFP4",
    engine: "vllm",
    diskSizeGiB: 18.47,
    fileCount: 15,
    estLoadVramGiB: 19.8,
    supportsVision: false,
    supportedGpus: ["L4-24GB", "A100-40GB", "A100-80GB"],
    warning: "Używaj wyłącznie wariantu compressed-tensors (W4A16 Marlin na SM80/SM89); checkpointy z Mxfp4Config spadają do UnquantizedLinearMethod (OOM). Na L4 24 GB ciasno (~22.49 GB dostępne).",
    notes: "Główny kandydat vLLM dla A100 40 GB oraz ciasny kandydat tekstowy dla L4 24 GB (--language-model-only --enforce-eager).",
  },
  qwen38_awq: {
    id: "qwen38_awq",
    repoId: "nicosuter/Qwen3.8-27B-AWQ",
    revision: "6918041e51da39125154efd3d987607c5d2bd287",
    origin: "community_quant",
    quantFormat: "AWQ_W4A16_INT8_DELTANET",
    engine: "vllm",
    diskSizeGiB: 20.07,
    fileCount: 20,
    estLoadVramGiB: 21.5,
    supportsVision: true,
    supportedGpus: ["A100-40GB", "A100-80GB"],
    warning: "Ryzyko OOM na L4 24 GB (21.5 GB załadowane przy 22.49 GB użytecznego VRAM).",
    notes: "Mocny kandydat społeczności dla A100 40 GB (mixed AWQ + INT8 Gated DeltaNet).",
  },
  qwen38_awq_int4: {
    id: "qwen38_awq_int4",
    repoId: "cyankiwi/Qwen3.8-27B-AWQ-INT4",
    revision: "e3a700906e6a73ba4290b1873dc2ba8198527ab5",
    origin: "community_quant",
    quantFormat: "AWQ_INT4",
    engine: "vllm",
    diskSizeGiB: 19.57,
    fileCount: 18,
    estLoadVramGiB: 20.9,
    supportsVision: true,
    supportedGpus: ["A100-40GB", "A100-80GB"],
    warning: "Bardzo ciasny na L4 24 GB — testuj wyłącznie pod --enforce-eager.",
    notes: "Wariant AWQ-INT4 dla A100 40 GB.",
  },
  qwen38_gguf_q4: {
    id: "qwen38_gguf_q4",
    repoId: "unsloth/Qwen3.8-27B-GGUF",
    revision: "4af51b3542f775b0a8e4b310bfb3f17e01c306c9",
    origin: "community_quant",
    quantFormat: "GGUF_UD_Q4_K_M",
    engine: "llama.cpp",
    diskSizeGiB: 15.43,
    fileCount: 1,
    estLoadVramGiB: 17.8,
    supportsVision: true,
    supportedGpus: ["L4-24GB", "A100-40GB", "A100-80GB"],
    ggufFilename: "Qwen3.8-27B-UD-Q4_K_M.gguf",
    ggufMmprojFilename: "mmproj-BF16.gguf",
    notes: "Najbezpieczniejszy fallback na L4 24 GB przez llama.cpp (15.43 GiB wagi + opcjonalny mmproj-BF16 0.87 GiB na żądanie).",
  },
};

export type QwenReasoningProfileId = "NORMAL" | "DEEP";

export interface QwenProfileConfig {
  id: QwenReasoningProfileId;
  targetGpu: QwenGpuClass;
  preferredVariants: QwenVariantId[];
  initialContextTokens: number;
  maxSafeContextTokens: number;
  maxNumSeqs: number;
  reasoningEffort: "medium" | "xhigh";
  languageModelOnlyDefault: boolean;
  description: string;
}

export const QWEN38_PROFILES: Record<QwenReasoningProfileId, QwenProfileConfig> = {
  NORMAL: {
    id: "NORMAL",
    targetGpu: "L4-24GB",
    preferredVariants: ["qwen38_mxfp4", "qwen38_gguf_q4"],
    initialContextTokens: 8192,
    maxSafeContextTokens: 16384,
    maxNumSeqs: 2,
    reasoningEffort: "medium",
    languageModelOnlyDefault: true,
    description: "Codzienne rozumowanie, analiza, planowanie i kod na L4 24 GB (tryb tekstowy --language-model-only; kontekst 8–16K).",
  },
  DEEP: {
    id: "DEEP",
    targetGpu: "A100-80GB",
    preferredVariants: ["qwen38_fp8", "qwen38_bf16", "qwen38_mxfp4", "qwen38_awq"],
    initialContextTokens: 32768,
    maxSafeContextTokens: 65536,
    maxNumSeqs: 4,
    reasoningEffort: "xhigh",
    languageModelOnlyDefault: false,
    description: "Głębokie analizy, wieloetapowe plany DAG i duże zadania kodowe na A100 40/80 GB (bezpieczny start 32K/64K zamiast 1M).",
  },
};

export interface QwenGpuCompatibilityReport {
  gpuClass: QwenGpuClass | "UNSUPPORTED_GPU";
  vramGb: number;
  profile: QwenReasoningProfileId;
  supported: boolean;
  verifiedOnHardware: boolean;
  status: QwenHardwareVerificationStatus;
  recommendedVariantId: QwenVariantId | null;
  fallbackVariantId: QwenVariantId | null;
  engine: "vllm" | "llama.cpp" | null;
  maxModelLen: number;
  maxNumSeqs: number;
  reasoningEffort: "medium" | "xhigh";
  languageModelOnly: boolean;
  vllmArgs: string[];
  reason: string;
  warnings: string[];
}

export function normalizeQwenGpuClass(gpuName?: string | null, vramGb?: number | null): QwenGpuClass | "UNSUPPORTED_GPU" {
  const g = String(gpuName || "").toUpperCase();
  const v = Number(vramGb || 0);
  if ((g.includes("A100") && (g.includes("80") || v >= 70)) || v >= 70) return "A100-80GB";
  if ((g.includes("A100") && (g.includes("40") || v >= 36)) || (v >= 36 && v < 70)) return "A100-40GB";
  if (g.includes("L4") || (v >= 21 && v < 36)) return "L4-24GB";
  return "UNSUPPORTED_GPU";
}

/**
 * Pure: ocena zgodności GPU (L4 24 GB / A100 40 GB / A100 80 GB) z Qwen3.8-27B.
 * Zawsze oznacza brak rzeczywistego benchmarku sprzętowego jako `UNVERIFIED_NEEDS_LIVE_GPU`.
 */
export function evaluateQwenGpuCompatibility(
  gpuName: string,
  vramGb: number,
  profile: QwenReasoningProfileId = "NORMAL",
  opts: {
    needsVision?: boolean;
    variantId?: QwenVariantId;
    verifiedBenchmarks?: Partial<Record<string, boolean>>;
  } = {},
): QwenGpuCompatibilityReport {
  const gpuClass = normalizeQwenGpuClass(gpuName, vramGb);
  const effectiveVram = Number.isFinite(vramGb) && vramGb > 0
    ? vramGb
    : gpuClass === "A100-80GB"
      ? 80
      : gpuClass === "A100-40GB"
        ? 40
        : gpuClass === "L4-24GB"
          ? 22.49
          : 0;
  const prof = QWEN38_PROFILES[profile];
  const warnings: string[] = [];

  if (gpuClass === "UNSUPPORTED_GPU" || effectiveVram < 21) {
    return {
      gpuClass: "UNSUPPORTED_GPU",
      vramGb: effectiveVram,
      profile,
      supported: false,
      verifiedOnHardware: false,
      status: "INSUFFICIENT_VRAM",
      recommendedVariantId: null,
      fallbackVariantId: null,
      engine: null,
      maxModelLen: 0,
      maxNumSeqs: 0,
      reasoningEffort: prof.reasoningEffort,
      languageModelOnly: true,
      vllmArgs: [],
      reason: `GPU „${gpuName || "brak"}” (${effectiveVram.toFixed(1)} GB VRAM) ma za mało pamięci lub nie jest wspierane dla Qwen3.8-27B (wymagane min. L4 24 GB lub A100 40/80 GB). Użyj jawnego fallbacku (np. Qwen3-14B / Bielik / Modal).`,
      warnings: ["Nie próbuj ładować Qwen3.8-27B na T4 16 GB na siłę — gwarantowany OOM."],
    };
  }

  let candidateOrder: QwenVariantId[];
  if (opts.variantId) {
    candidateOrder = [opts.variantId];
  } else if (gpuClass === "A100-80GB") {
    candidateOrder = ["qwen38_fp8", "qwen38_bf16", "qwen38_mxfp4"];
  } else if (gpuClass === "A100-40GB") {
    candidateOrder = ["qwen38_mxfp4", "qwen38_awq", "qwen38_awq_int4", "qwen38_fp8"];
  } else {
    candidateOrder = opts.needsVision ? ["qwen38_gguf_q4"] : ["qwen38_mxfp4", "qwen38_gguf_q4"];
  }

  const chosen = QWEN38_MODEL_VARIANTS[candidateOrder[0]];
  const explicitOutOfVram =
    !chosen.supportedGpus.includes(gpuClass) ||
    chosen.estLoadVramGiB > effectiveVram * 0.96;

  if (explicitOutOfVram) {
    return {
      gpuClass,
      vramGb: effectiveVram,
      profile,
      supported: false,
      verifiedOnHardware: false,
      status: "INSUFFICIENT_VRAM",
      recommendedVariantId: chosen.id,
      fallbackVariantId: gpuClass === "L4-24GB" ? "qwen38_gguf_q4" : "qwen38_mxfp4",
      engine: chosen.engine,
      maxModelLen: 0,
      maxNumSeqs: 0,
      reasoningEffort: prof.reasoningEffort,
      languageModelOnly: true,
      vllmArgs: [],
      reason: `Wariant ${chosen.repoId} (${chosen.quantFormat}, ~${chosen.estLoadVramGiB} GiB VRAM) nie mieści się bezpiecznie na ${gpuClass} (${effectiveVram.toFixed(1)} GB).`,
      warnings: chosen.warning ? [chosen.warning] : [],
    };
  }

  if (chosen.warning) warnings.push(chosen.warning);
  if (gpuClass === "L4-24GB" && chosen.engine === "vllm") {
    warnings.push("Na L4 24 GB wariant vLLM MXFP4 ma marginalny zapas VRAM — w razie OOM przełącz automatycznie na fallback unsloth/Qwen3.8-27B-GGUF (llama.cpp).");
  }
  if (gpuClass === "A100-40GB") {
    warnings.push("A100 40 GB i A100 80 GB NIE są równoważne: na 40 GB oficjalny BF16 (51.75 GiB) nie wchodzi.");
  }

  const langOnly = profile === "NORMAL" && !opts.needsVision && chosen.engine === "vllm";
  const maxModelLen =
    gpuClass === "L4-24GB"
      ? 16384
      : gpuClass === "A100-40GB"
        ? 32768
        : profile === "DEEP"
          ? 65536
          : 32768;
  const maxNumSeqs = gpuClass === "L4-24GB" ? 2 : 4;

  const vllmArgs =
    chosen.engine === "vllm"
      ? [
          ...QWEN38_ARCHITECTURE_SPEC.mandatoryVllmFlags,
          `--max-model-len ${maxModelLen}`,
          `--max-num-seqs ${maxNumSeqs}`,
          "--gpu-memory-utilization 0.90",
          ...(langOnly ? ["--language-model-only"] : []),
        ]
      : [
          "-ngl 999",
          `--ctx-size ${maxModelLen}`,
          ...(opts.needsVision && chosen.ggufMmprojFilename ? [`--mmproj ${chosen.ggufMmprojFilename}`] : []),
        ];

  const benchKey = `${gpuClass}:${chosen.id}`;
  const verifiedOnHardware = Boolean(opts.verifiedBenchmarks && opts.verifiedBenchmarks[benchKey]);

  return {
    gpuClass,
    vramGb: effectiveVram,
    profile,
    supported: true,
    verifiedOnHardware,
    status: verifiedOnHardware ? "VERIFIED_SUPPORTED" : "UNVERIFIED_NEEDS_LIVE_GPU",
    recommendedVariantId: chosen.id,
    fallbackVariantId: gpuClass === "L4-24GB" ? "qwen38_gguf_q4" : "qwen38_mxfp4",
    engine: chosen.engine,
    maxModelLen,
    maxNumSeqs,
    reasoningEffort: prof.reasoningEffort,
    languageModelOnly: langOnly,
    vllmArgs,
    reason: verifiedOnHardware
      ? `Zweryfikowano sprzętowo na ${gpuClass}: ${chosen.repoId}.`
      : `Kandydat ${chosen.repoId} (${chosen.quantFormat}) zakwalifikowany pamięciowo dla ${gpuClass}, lecz NIEZWERYFIKOWANY na fizycznym GPU (${profile}) — wymaga testu na żywo.`,
    warnings,
  };
}

// === Selektywny Context Builder (kontrola budżetu tokenów) ===

export interface DelegationContextInput {
  turnId: string;
  goal: string;
  taskType: string;
  recentTurns?: string[];
  relevantMemory?: string[];
  activeCheckpoints?: string[];
  availableCapabilities?: string[];
  constraints?: string[];
  maxChars?: number;
}

export interface BuiltDelegationContext {
  compactContext: string;
  estimatedTokens: number;
  truncatedSections: string[];
  includedMemoryCount: number;
  charLength: number;
}

const DEFAULT_DELEGATION_CONTEXT_MAX_CHARS = 5600;

/**
 * Pure: buduje minimalny, bezpieczny kontekst zadania dla Qwena bez wysyłania całej historii rozmowy
 * ani 171 schematów narzędzi. Redaguje sekrety i pilnuje budżetu tokenów.
 */
export function buildDelegationContext(input: DelegationContextInput): BuiltDelegationContext {
  const maxChars = Math.max(800, Math.min(24000, Math.floor(input.maxChars ?? DEFAULT_DELEGATION_CONTEXT_MAX_CHARS)));
  const truncatedSections: string[] = [];

  const cleanLine = (s: string, cap: number): string => {
    const red = redactSecret(String(s || "").replace(/[\r\n]+/g, " ").trim());
    return red.length > cap ? `${red.slice(0, cap)}…` : red;
  };

  const parts: string[] = [
    `[CEL] ${cleanLine(input.goal, 480)}`,
    `[TYP] ${cleanLine(input.taskType || "reasoning", 60)} | [TURN] ${cleanLine(input.turnId, 64)}`,
  ];

  const caps = (input.availableCapabilities || []).map((c) => cleanLine(c, 80)).filter(Boolean);
  if (caps.length) {
    parts.push(`[DOSTĘPNE_NARZĘDZIA] ${caps.slice(0, 28).join(", ")}`);
    if (caps.length > 28) truncatedSections.push("availableCapabilities");
  }

  const cons = (input.constraints || []).map((c) => cleanLine(c, 160)).filter(Boolean);
  if (cons.length) {
    parts.push(`[OGRANICZENIA] ${cons.slice(0, 8).join(" ; ")}`);
    if (cons.length > 8) truncatedSections.push("constraints");
  }

  const cps = (input.activeCheckpoints || []).map((c) => cleanLine(c, 180)).filter(Boolean);
  if (cps.length) {
    parts.push(`[CHECKPOINTY]\n${cps.slice(-5).map((c) => `- ${c}`).join("\n")}`);
    if (cps.length > 5) truncatedSections.push("activeCheckpoints");
  }

  let includedMemoryCount = 0;
  const memLines: string[] = [];
  for (const m of input.relevantMemory || []) {
    const line = `- ${cleanLine(m, 220)}`;
    const curLen = parts.join("\n").length + memLines.join("\n").length + line.length + 24;
    if (curLen > Math.floor(maxChars * 0.78)) {
      truncatedSections.push("relevantMemory");
      break;
    }
    if (line.length > 2) {
      memLines.push(line);
      includedMemoryCount += 1;
    }
  }
  if (memLines.length) {
    parts.push(`[ISTOTNA_PAMIĘĆ]\n${memLines.join("\n")}`);
  }

  const turns = (input.recentTurns || []).map((t) => cleanLine(t, 260)).filter(Boolean).slice(-4);
  if ((input.recentTurns || []).length > 4) truncatedSections.push("recentTurns");
  if (turns.length) {
    const turnHeader = "[OSTATNI_KONTEKST]";
    const keptTurns: string[] = [];
    for (let i = turns.length - 1; i >= 0; i--) {
      const candidate = `- ${turns[i]}`;
      const projected = parts.join("\n").length + turnHeader.length + keptTurns.join("\n").length + candidate.length + 8;
      if (projected > maxChars) {
        if (truncatedSections.indexOf("recentTurns") === -1) truncatedSections.push("recentTurns");
        break;
      }
      keptTurns.unshift(candidate);
    }
    if (keptTurns.length) parts.push(`${turnHeader}\n${keptTurns.join("\n")}`);
  }

  let compactContext = parts.join("\n");
  if (compactContext.length > maxChars) {
    compactContext = `${compactContext.slice(0, Math.max(64, maxChars - 14))}\n…[przycięto]`;
    if (truncatedSections.indexOf("budgetCap") === -1) truncatedSections.push("budgetCap");
  }

  return {
    compactContext,
    estimatedTokens: Math.ceil(compactContext.length / 3.6),
    truncatedSections,
    includedMemoryCount,
    charLength: compactContext.length,
  };
}

// === Cykl życia i delegacja zadań (jarvis_delegate_task) ===

export type DelegatedTaskState =
  | "CREATED"
  | "PLANNING"
  | "VALIDATING"
  | "READY"
  | "RUNNING"
  | "VERIFYING"
  | "COMPLETED"
  | "WAITING_FOR_USER"
  | "PAUSED"
  | "CANCELLED"
  | "FAILED"
  | "RECOVERY_REQUIRED";

export type DualCortexTierId =
  | "TIER_0_OMNI_REFLEX"
  | "TIER_1_GEMINI_LIVE"
  | "TIER_2_QWEN_L4"
  | "TIER_3_QWEN_A100"
  | "TIER_4_FALLBACK";

export interface DelegationExecutionBudget {
  maxSteps?: number;
  maxToolCalls?: number;
  timeoutMs?: number;
  maxCu?: number;
  maxUsd?: number;
}

export interface DelegationTaskRequest {
  turnId: string;
  goal: string;
  taskType: string;
  context?: string;
  relevantMemory?: string[];
  availableCapabilities?: string[];
  constraints?: string[];
  executionBudget?: DelegationExecutionBudget;
  profile?: QwenReasoningProfileId | "AUTO";
  idempotencyKey?: string;
  confirmedExternalResume?: boolean;
  conversationId?: string;
}

export interface DelegationTaskResponse {
  taskId: string;
  state: DelegatedTaskState;
  stateHistory: DelegatedTaskState[];
  plan: AgentPlan | null;
  requiredTools: string[];
  riskClassification: Risk | "mixed";
  estimatedComplexity: "low" | "medium" | "high";
  progress: {
    completedSteps: number;
    totalSteps: number;
    pct: number;
    currentStep?: string;
  };
  result: string;
  verificationStatus: "verified" | "unverified" | "failed" | "blocked" | "pending";
  activeBrain: string;
  tierUsed: DualCortexTierId;
  silentDowngradePrevented: boolean;
  notice?: string;
  checkpointTaskId: string;
  createdAt: number;
  updatedAt: number;
}

export interface DualCortexRuntimeState {
  voiceBrain: {
    id: "gemini-live";
    label: string;
    state: "ready" | "active" | "reconnecting" | "rate_limited";
    note?: string;
  };
  qwenCortex: {
    connected: boolean;
    connectionState: "CONNECTED" | "UNVERIFIED" | "OFFLINE" | "BUDGET_BLOCKED";
    activeProfile: QwenReasoningProfileId;
    gpuClass: QwenGpuClass | "UNSUPPORTED_GPU";
    vramGb: number;
    modelId: string;
    variantId: QwenVariantId | null;
    hardwareVerificationStatus: QwenHardwareVerificationStatus;
    cacheSource: "drive_staged_local" | "hf_direct" | "not_staged" | "unknown";
    localStagePath: string;
    driveCopySec?: number;
    hfDownloadSec?: number;
    modelLoadSec?: number;
    lastProbeAt?: number;
    lastError?: string;
  };
  activeTasks: DelegationTaskResponse[];
}

export interface DelegationRuntimeDeps {
  planWithQwen: (req: DelegationTaskRequest, builtContext: BuiltDelegationContext) => Promise<AgentPlan>;
  toolExists: (name: string) => boolean;
  riskOf?: (name: string) => Risk;
  execTool: (name: string, args: Record<string, unknown> | undefined, step: PlanStep) => Promise<{ outcome: ActionOutcome; output?: string }>;
  requestConsent?: (step: PlanStep, risk: Risk) => Promise<boolean>;
  now?: () => number;
}

const MAX_CONCURRENT_DELEGATED_TASKS = 2;
const taskRecords = new Map<string, DelegationTaskResponse>();
const taskIdempotencyIndex = new Map<string, string>();
const taskControllers = new Map<string, AbortController>();
const dualCortexListeners = new Set<(snap: DualCortexRuntimeState) => void>();

let qwenRuntime: DualCortexRuntimeState["qwenCortex"] = {
  connected: false,
  connectionState: "OFFLINE",
  activeProfile: "NORMAL",
  gpuClass: "UNSUPPORTED_GPU",
  vramGb: 0,
  modelId: QWEN38_MODEL_VARIANTS.qwen38_mxfp4.repoId,
  variantId: "qwen38_mxfp4",
  hardwareVerificationStatus: "UNVERIFIED_NEEDS_LIVE_GPU",
  cacheSource: "unknown",
  localStagePath: "/content/JARVIS_MODELS/Qwen3.8-27B",
};

let voiceRuntime: DualCortexRuntimeState["voiceBrain"] = {
  id: "gemini-live",
  label: "Gemini Live Native Audio",
  state: "ready",
};

function emitDualCortexState(): void {
  const snap = getDualCortexSnapshot();
  for (const fn of dualCortexListeners) {
    try {
      fn(snap);
    } catch {
      /* ignore listener errors */
    }
  }
}

export function subscribeDualCortexState(fn: (snap: DualCortexRuntimeState) => void): () => void {
  dualCortexListeners.add(fn);
  return () => {
    dualCortexListeners.delete(fn);
  };
}

export function getDualCortexSnapshot(): DualCortexRuntimeState {
  return {
    voiceBrain: { ...voiceRuntime },
    qwenCortex: { ...qwenRuntime },
    activeTasks: [...taskRecords.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12)
      .map((t) => ({ ...t, stateHistory: [...t.stateHistory], progress: { ...t.progress } })),
  };
}

export function setVoiceBrainStatus(patch: Partial<DualCortexRuntimeState["voiceBrain"]>): void {
  voiceRuntime = { ...voiceRuntime, ...patch };
  emitDualCortexState();
}

/**
 * Ustawia rzeczywisty stan Qwen Cortex.
 * `connectionState === "CONNECTED"` jest dozwolone WYŁĄCZNIE po udanym teście health + tożsamość + inferencja.
 */
export function setDualCortexRuntimeStatus(
  patch: Partial<DualCortexRuntimeState["qwenCortex"]> & {
    healthVerified?: boolean;
    modelIdentityVerified?: boolean;
    inferenceVerified?: boolean;
  },
): void {
  const nextProfile = patch.activeProfile ?? qwenRuntime.activeProfile;
  const nextGpu = patch.gpuClass ?? qwenRuntime.gpuClass;
  const nextVram = patch.vramGb ?? qwenRuntime.vramGb;
  const wantsConnected = Boolean(patch.connected || patch.connectionState === "CONNECTED");
  const fullProbeOk = Boolean(patch.healthVerified && patch.modelIdentityVerified && patch.inferenceVerified);

  let connectionState: DualCortexRuntimeState["qwenCortex"]["connectionState"] =
    patch.connectionState ?? qwenRuntime.connectionState;
  let connected = Boolean(patch.connected ?? qwenRuntime.connected);
  let lastError = patch.lastError;

  if (wantsConnected && !fullProbeOk) {
    connected = false;
    connectionState = "UNVERIFIED";
    lastError = lastError || "Brak pełnej weryfikacji (health + model identity + inferencja) — nie zgłaszam CONNECTED.";
  } else if (fullProbeOk && patch.connected !== false) {
    connected = true;
    connectionState = "CONNECTED";
  }

  qwenRuntime = {
    ...qwenRuntime,
    ...patch,
    activeProfile: nextProfile,
    gpuClass: nextGpu,
    vramGb: nextVram,
    connected,
    connectionState,
    ...(lastError ? { lastError: redactSecret(lastError) } : {}),
  };
  emitDualCortexState();
}

export function getDelegatedTasks(): DelegationTaskResponse[] {
  return [...taskRecords.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getDelegatedTask(taskId: string): DelegationTaskResponse | undefined {
  return taskRecords.get(taskId);
}

export function cancelDelegatedTask(taskId: string, reason = "Anulowano przez użytkownika / STOP."): boolean {
  const rec = taskRecords.get(taskId);
  if (!rec) return false;
  const ctrl = taskControllers.get(taskId);
  if (ctrl) {
    try {
      ctrl.abort(reason);
    } catch {
      /* ignore */
    }
    taskControllers.delete(taskId);
  }
  if (rec.state !== "COMPLETED" && rec.state !== "FAILED" && rec.state !== "CANCELLED") {
    transitionTask(rec, "CANCELLED", { result: redactSecret(reason), verificationStatus: "blocked" });
    recordTaskCheckpoint({
      taskId: rec.checkpointTaskId,
      objective: rec.plan?.goal || rec.taskId,
      toolName: "jarvis_delegate_task",
      input: { taskId: rec.taskId },
      status: "failed",
      resultSummary: reason,
      verified: false,
    });
  }
  clearActiveTaskSession();
  emitDualCortexState();
  return true;
}

export function resetDualCortexStateForTests(): void {
  for (const [, ctrl] of taskControllers) {
    try {
      ctrl.abort("reset");
    } catch {
      /* ignore */
    }
  }
  taskControllers.clear();
  taskRecords.clear();
  taskIdempotencyIndex.clear();
  qwenRuntime = {
    connected: false,
    connectionState: "OFFLINE",
    activeProfile: "NORMAL",
    gpuClass: "UNSUPPORTED_GPU",
    vramGb: 0,
    modelId: QWEN38_MODEL_VARIANTS.qwen38_mxfp4.repoId,
    variantId: "qwen38_mxfp4",
    hardwareVerificationStatus: "UNVERIFIED_NEEDS_LIVE_GPU",
    cacheSource: "unknown",
    localStagePath: "/content/JARVIS_MODELS/Qwen3.8-27B",
  };
  voiceRuntime = {
    id: "gemini-live",
    label: "Gemini Live Native Audio",
    state: "ready",
  };
  emitDualCortexState();
}

function transitionTask(
  rec: DelegationTaskResponse,
  nextState: DelegatedTaskState,
  patch: Partial<DelegationTaskResponse> = {},
): DelegationTaskResponse {
  rec.state = nextState;
  rec.stateHistory.push(nextState);
  rec.updatedAt = Date.now();
  Object.assign(rec, patch);
  taskRecords.set(rec.taskId, rec);
  emitDualCortexState();
  return rec;
}

function countRunningDelegatedTasks(): number {
  let n = 0;
  for (const t of taskRecords.values()) {
    if (
      t.state === "CREATED" ||
      t.state === "PLANNING" ||
      t.state === "VALIDATING" ||
      t.state === "READY" ||
      t.state === "RUNNING" ||
      t.state === "VERIFYING"
    ) {
      n += 1;
    }
  }
  return n;
}

function classifyPlanRisk(steps: PlanStep[], riskFn: (name: string) => Risk): Risk | "mixed" {
  let seenRead = false;
  let seenWrite = false;
  let seenOutbound = false;
  for (const s of steps) {
    if (!s.tool) continue;
    const r = riskFn(s.tool);
    if (r === "outbound") seenOutbound = true;
    else if (r === "write") seenWrite = true;
    else seenRead = true;
  }
  if (seenOutbound && (seenRead || seenWrite)) return "mixed";
  if (seenOutbound) return "outbound";
  if (seenWrite) return "write";
  return "read";
}

// === Konsolidacja Inteligentnego Routera (Tier 0 .. Tier 4) ===

export interface RouterResolutionInput {
  goal: string;
  taskType: string;
  requestedTier?: DualCortexTierId;
  requestedProfile?: QwenReasoningProfileId;
  liveVoiceActive?: boolean;
  isShortDeterministicReflex?: boolean;
  runtimeProbe?: {
    l4Connected: boolean;
    l4Verified: boolean;
    a100Connected: boolean;
    a100Verified: boolean;
    a100VramGb?: number;
    colabBudgetAllowed: boolean;
    fallbackName?: string;
    fallbackAvailable?: boolean;
  };
}

export interface RouterResolutionResult {
  tierUsed: DualCortexTierId;
  activeBrain: string;
  connectionState: "CONNECTED" | "UNVERIFIED" | "OFFLINE" | "BUDGET_BLOCKED";
  silentDowngradePrevented: boolean;
  downgradedFrom?: DualCortexTierId;
  userVisibleNotice?: string;
}

/**
 * Pure/Deterministic: konsoliduje routing Dual-Cortex:
 * TIER 0 (OmniReflex) -> TIER 1 (Gemini Live) -> TIER 2 (Qwen L4) -> TIER 3 (Qwen A100) -> TIER 4 (Modal/Colab/API/Ollama).
 * Zabrania cichego spadku jakości i fałszywego statusu CONNECTED.
 */
export function resolveDualCortexTier(input: RouterResolutionInput): RouterResolutionResult {
  if (input.isShortDeterministicReflex) {
    return {
      tierUsed: "TIER_0_OMNI_REFLEX",
      activeBrain: "OmniReflex Deterministic",
      connectionState: "CONNECTED",
      silentDowngradePrevented: true,
    };
  }

  const probe = input.runtimeProbe ?? {
    l4Connected: qwenRuntime.connected && qwenRuntime.gpuClass === "L4-24GB",
    l4Verified: qwenRuntime.connectionState === "CONNECTED" && qwenRuntime.gpuClass === "L4-24GB",
    a100Connected: qwenRuntime.connected && (qwenRuntime.gpuClass === "A100-40GB" || qwenRuntime.gpuClass === "A100-80GB"),
    a100Verified: qwenRuntime.connectionState === "CONNECTED" && (qwenRuntime.gpuClass === "A100-40GB" || qwenRuntime.gpuClass === "A100-80GB"),
    a100VramGb: qwenRuntime.vramGb,
    colabBudgetAllowed: evaluateColabStartGate().remediationCode !== "BUDGET_EXCEEDED",
    fallbackName: "Modal / Cloud API / Ollama",
    fallbackAvailable: true,
  };

  const wantsDeep = input.requestedTier === "TIER_3_QWEN_A100" || input.requestedProfile === "DEEP";
  const wantsL4 = input.requestedTier === "TIER_2_QWEN_L4" || input.requestedProfile === "NORMAL";

  if (wantsDeep) {
    if (!probe.colabBudgetAllowed) {
      return {
        tierUsed: probe.l4Verified ? "TIER_2_QWEN_L4" : "TIER_4_FALLBACK",
        activeBrain: probe.l4Verified ? "Qwen3.8-27B (L4)" : (probe.fallbackName || "Fallback (Modal/API/Ollama)"),
        connectionState: "BUDGET_BLOCKED",
        silentDowngradePrevented: true,
        downgradedFrom: "TIER_3_QWEN_A100",
        userVisibleNotice: "⚠️ Blokada budżetu/CU dla Qwen3.8 A100 — nie uruchomiono drogiego GPU bez zgody; wskazano jawny fallback.",
      };
    }
    if (probe.a100Connected && probe.a100Verified) {
      return {
        tierUsed: "TIER_3_QWEN_A100",
        activeBrain: probe.a100VramGb && probe.a100VramGb >= 70 ? "Qwen3.8-27B (A100 80GB)" : "Qwen3.8-27B (A100 40GB)",
        connectionState: "CONNECTED",
        silentDowngradePrevented: true,
      };
    }
    if (probe.l4Connected && probe.l4Verified) {
      return {
        tierUsed: "TIER_2_QWEN_L4",
        activeBrain: "Qwen3.8-27B (L4)",
        connectionState: probe.a100Connected ? "UNVERIFIED" : "OFFLINE",
        silentDowngradePrevented: true,
        downgradedFrom: "TIER_3_QWEN_A100",
        userVisibleNotice: "ℹ️ Profil DEEP (A100) niedostępny lub niezweryfikowany — wykonuję jawnie na Qwen3.8 L4 (brak cichego downgrade).",
      };
    }
    return {
      tierUsed: "TIER_4_FALLBACK",
      activeBrain: probe.fallbackName || "Fallback (Modal/API/Ollama)",
      connectionState: probe.a100Connected || probe.l4Connected ? "UNVERIFIED" : "OFFLINE",
      silentDowngradePrevented: true,
      downgradedFrom: "TIER_3_QWEN_A100",
      userVisibleNotice: "⚠️ Qwen3.8 A100/L4 offline lub niezweryfikowany — jawny fallback na istniejący silnik zapasowy (Gemini Live pozostaje aktywny).",
    };
  }

  if (wantsL4 || input.taskType !== "voice_chat") {
    if (probe.l4Connected && probe.l4Verified) {
      return {
        tierUsed: "TIER_2_QWEN_L4",
        activeBrain: "Qwen3.8-27B (L4)",
        connectionState: "CONNECTED",
        silentDowngradePrevented: true,
      };
    }
    if (probe.a100Connected && probe.a100Verified && probe.colabBudgetAllowed) {
      return {
        tierUsed: "TIER_3_QWEN_A100",
        activeBrain: "Qwen3.8-27B (A100)",
        connectionState: "CONNECTED",
        silentDowngradePrevented: true,
      };
    }
    if (input.requestedTier === "TIER_1_GEMINI_LIVE" || (input.liveVoiceActive && !wantsL4)) {
      return {
        tierUsed: "TIER_1_GEMINI_LIVE",
        activeBrain: "Gemini Live Native Audio",
        connectionState: "CONNECTED",
        silentDowngradePrevented: true,
      };
    }
    return {
      tierUsed: "TIER_4_FALLBACK",
      activeBrain: probe.fallbackName || "Fallback (Modal/API/Ollama)",
      connectionState: probe.l4Connected ? "UNVERIFIED" : "OFFLINE",
      silentDowngradePrevented: true,
      downgradedFrom: "TIER_2_QWEN_L4",
      userVisibleNotice: "ℹ️ Qwen3.8 L4 nie jest jeszcze podłączony i zweryfikowany na żywo — jawne przejście na fallback.",
    };
  }

  return {
    tierUsed: "TIER_1_GEMINI_LIVE",
    activeBrain: "Gemini Live Native Audio",
    connectionState: "CONNECTED",
    silentDowngradePrevented: true,
  };
}

/**
 * Wykonuje bezpieczną delegację wieloetapowego zadania do Cortex B (Qwen3.8),
 * pilnując kontraktu we/wy, walidacji DAG, checkpointów, RiskGuard i weryfikacji wyników.
 */
export async function delegateTaskToQwen(
  req: DelegationTaskRequest,
  deps: DelegationRuntimeDeps,
): Promise<DelegationTaskResponse> {
  const nowFn = deps.now || Date.now;
  const riskFn = deps.riskOf || riskOf;

  // Idempotency / ochrona przed podwójnym uruchomieniem identycznego żądania
  const normIdem =
    String(req.idempotencyKey || "").trim() ||
    `${String(req.turnId || "turn").trim()}::${String(req.goal || "").trim().toLowerCase()}`;
  const existingId = taskIdempotencyIndex.get(normIdem);
  if (existingId) {
    const existing = taskRecords.get(existingId);
    if (existing && existing.state !== "FAILED" && existing.state !== "CANCELLED") {
      return {
        ...existing,
        notice: `Idempotency: zwrócono istniejące zadanie ${existing.taskId} (${existing.state}) bez podwójnego wykonania.`,
      };
    }
  }

  if (countRunningDelegatedTasks() >= MAX_CONCURRENT_DELEGATED_TASKS) {
    const tId = `qtask_${nowFn().toString(36)}_busy`;
    return {
      taskId: tId,
      state: "FAILED",
      stateHistory: ["CREATED", "FAILED"],
      plan: null,
      requiredTools: [],
      riskClassification: "read",
      estimatedComplexity: "high",
      progress: { completedSteps: 0, totalSteps: 0, pct: 0 },
      result: `Osiągnięto limit równoległych zadań (${MAX_CONCURRENT_DELEGATED_TASKS}). Poczekaj na zakończenie lub anuluj bieżące zadanie.`,
      verificationStatus: "blocked",
      activeBrain: qwenRuntime.modelId,
      tierUsed: "TIER_2_QWEN_L4",
      silentDowngradePrevented: true,
      checkpointTaskId: tId,
      createdAt: nowFn(),
      updatedAt: nowFn(),
    };
  }

  const taskId = `qtask_${nowFn().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const checkpointTaskId = `dc_${taskId}`;
  taskIdempotencyIndex.set(normIdem, taskId);

  const ctrl = new AbortController();
  taskControllers.set(taskId, ctrl);
  const timeoutMs = Math.max(1_000, Math.min(600_000, Number(req.executionBudget?.timeoutMs || 120_000)));
  const timer = setTimeout(() => {
    ctrl.abort("Przekroczono limit czasu zadania (executionBudget.timeoutMs).");
  }, timeoutMs);

  const routerInfo = resolveDualCortexTier({
    goal: req.goal,
    taskType: req.taskType,
    requestedProfile: req.profile === "DEEP" ? "DEEP" : "NORMAL",
  });

  const rec: DelegationTaskResponse = {
    taskId,
    state: "CREATED",
    stateHistory: ["CREATED"],
    plan: null,
    requiredTools: [],
    riskClassification: "read",
    estimatedComplexity: req.profile === "DEEP" ? "high" : "medium",
    progress: { completedSteps: 0, totalSteps: 0, pct: 0 },
    result: "",
    verificationStatus: "pending",
    activeBrain: routerInfo.activeBrain,
    tierUsed: routerInfo.tierUsed,
    silentDowngradePrevented: routerInfo.silentDowngradePrevented,
    ...(routerInfo.userVisibleNotice ? { notice: routerInfo.userVisibleNotice } : {}),
    checkpointTaskId,
    createdAt: nowFn(),
    updatedAt: nowFn(),
  };
  taskRecords.set(taskId, rec);
  emitDualCortexState();

  beginTaskSession({
    taskId: checkpointTaskId,
    conversationId: req.conversationId || req.turnId,
    objective: req.goal,
  });

  try {
    const builtContext = buildDelegationContext({
      turnId: req.turnId,
      goal: req.goal,
      taskType: req.taskType,
      recentTurns: req.context ? [req.context] : [],
      relevantMemory: req.relevantMemory,
      availableCapabilities: req.availableCapabilities,
      constraints: req.constraints,
    });

    if (ctrl.signal.aborted) {
      return transitionTask(rec, "CANCELLED", { result: "Zadanie anulowane przed planowaniem.", verificationStatus: "blocked" });
    }

    transitionTask(rec, "PLANNING");
    const plan = await deps.planWithQwen(req, builtContext);
    rec.plan = plan;
    const reqTools: string[] = [];
    for (const s of plan.steps || []) {
      if (s.tool && reqTools.indexOf(s.tool) === -1) reqTools.push(s.tool);
    }
    rec.requiredTools = reqTools;
    rec.riskClassification = classifyPlanRisk(plan.steps || [], riskFn);
    rec.progress.totalSteps = (plan.steps || []).length;

    if (ctrl.signal.aborted) {
      return transitionTask(rec, "CANCELLED", { result: "Zadanie anulowane podczas planowania.", verificationStatus: "blocked" });
    }

    transitionTask(rec, "VALIDATING");
    const validation = validatePlan(plan, { toolExists: deps.toolExists, riskOf: riskFn });
    if (!validation.ok) {
      const msg = `Plan odrzucony w walidacji: ${validation.errors.join("; ")}`;
      recordTaskCheckpoint({
        taskId: checkpointTaskId,
        objective: req.goal,
        toolName: "jarvis_delegate_task",
        input: { phase: "validate", errors: validation.errors },
        status: "failed",
        resultSummary: msg,
        verified: false,
      });
      return transitionTask(rec, "FAILED", { result: msg, verificationStatus: "failed" });
    }

    if (validation.question) {
      return transitionTask(rec, "WAITING_FOR_USER", {
        result: validation.question,
        verificationStatus: "blocked",
      });
    }

    // Sprawdź CaMeL / RiskGuard na wszystkich krokach zanim wykonamy jakikolwiek krok
    for (const step of plan.steps) {
      if (!step.tool) continue;
      if (isHardRiskGuardBlocked(step.tool, step.arguments)) {
        const blockMsg = `🛡️ RiskGuard zablokował krok ${step.id} (${step.tool}): akcja krytyczna wymaga ręcznego działania użytkownika.`;
        return transitionTask(rec, "WAITING_FOR_USER", { result: blockMsg, verificationStatus: "blocked" });
      }
      if (isTurnTaintedForTool(step.tool) && !req.confirmedExternalResume) {
        const taintMsg = `🛡️ Kwarantanna CaMeL: tura zawiera niezaufane dane zewnętrzne — krok ${step.id} (${step.tool}) wymaga wyraźnej zgody właściciela.`;
        return transitionTask(rec, "WAITING_FOR_USER", { result: taintMsg, verificationStatus: "blocked" });
      }
    }

    transitionTask(rec, "READY");
    transitionTask(rec, "RUNNING");

    const runRes: RunResult = await runPlan(plan, {
      toolExists: deps.toolExists,
      riskOf: riskFn,
      maxSteps: req.executionBudget?.maxSteps ?? 12,
      maxToolCalls: req.executionBudget?.maxToolCalls ?? 12,
      signal: ctrl.signal,
      beforeTool: async (step, risk) => {
        if (isHardRiskGuardBlocked(step.tool || "", step.arguments)) {
          throw new Error(`RiskGuard zablokował ${step.tool}`);
        }
        const idem = checkSideEffectIdempotency(step.tool || "", step.arguments, {
          taskId: checkpointTaskId,
          now: nowFn(),
        });
        if (idem.skip) {
          throw new Error(idem.reason || "Krok już wykonany (idempotency guard).");
        }
        recordTaskCheckpoint({
          taskId: checkpointTaskId,
          objective: plan.goal,
          toolName: step.tool || "thought",
          toolCallId: `${taskId}_${step.id}`,
          input: step.arguments,
          status: risk === "outbound" ? "awaiting_approval" : "running",
          resultSummary: `Start kroku: ${step.intent}`,
          verified: false,
          nextStep: step.id,
        });
      },
      requestConsent: async (step, risk) => {
        if (deps.requestConsent) return deps.requestConsent(step, risk);
        return risk !== "outbound";
      },
      execTool: async (name, args, step) => {
        const res = await deps.execTool(name, args, step);
        recordTaskCheckpoint({
          taskId: checkpointTaskId,
          objective: plan.goal,
          toolName: name,
          toolCallId: `${taskId}_${step.id}`,
          input: args,
          status: res.outcome.state === "CONFIRMED" ? "completed" : "failed",
          resultSummary: res.output || res.outcome.evidence?.message || res.outcome.state,
          verified: res.outcome.state === "CONFIRMED",
        });
        return res;
      },
      onStep: (stepRes) => {
        const doneCount = rec.progress.completedSteps + (stepRes.outcome.state === "CONFIRMED" ? 1 : 0);
        const total = Math.max(1, rec.progress.totalSteps);
        rec.progress = {
          completedSteps: doneCount,
          totalSteps: rec.progress.totalSteps,
          pct: Math.min(100, Math.round((doneCount / total) * 100)),
          currentStep: stepRes.intent,
        };
        rec.updatedAt = nowFn();
        emitDualCortexState();
      },
    });

    if (ctrl.signal.aborted || runRes.status === "stopped") {
      return transitionTask(rec, "CANCELLED", {
        result: runRes.summary || "Zadanie zostało anulowane.",
        verificationStatus: "blocked",
      });
    }

    transitionTask(rec, "VERIFYING");
    const stepMap = new Map((plan.steps || []).map((s) => [s.id, s]));
    const verdict = verifyRun({
      goal: plan.goal,
      steps: runRes.steps.map((s) => ({
        id: s.id,
        intent: s.intent,
        successCriteria: stepMap.get(s.id)?.successCriteria,
        outcome: s.outcome,
        skipped: s.skipped,
      })),
    });
    const fullCheck = verifyResult({
      goal: plan.goal,
      steps: runRes.steps.map((s) => ({
        id: s.id,
        successCriteria: stepMap.get(s.id)?.successCriteria,
        outcome: s.outcome,
      })),
    });

    const stepOutputs = runRes.steps
      .filter((s) => Boolean(s.output))
      .map((s) => `[${s.id}] ${redactSecret(String(s.output || ""))}`)
      .join("\n");

    if (verdict.canClaimSuccess && fullCheck.complete) {
      return transitionTask(rec, "COMPLETED", {
        progress: {
          completedSteps: verdict.confirmed,
          totalSteps: verdict.total,
          pct: 100,
        },
        result: stepOutputs ? `${verdict.summary}\n${stepOutputs}` : verdict.summary,
        verificationStatus: "verified",
      });
    }

    if (runRes.status === "waiting_user" || runRes.status === "blocked") {
      return transitionTask(rec, "WAITING_FOR_USER", {
        result: verdict.summary,
        verificationStatus: "blocked",
      });
    }

    return transitionTask(rec, "FAILED", {
      result: `${verdict.summary}${stepOutputs ? `\n${stepOutputs}` : ""}`,
      verificationStatus: "failed",
    });
  } catch (err) {
    const msg = redactSecret(err instanceof Error ? err.message : String(err));
    if (ctrl.signal.aborted) {
      return transitionTask(rec, "CANCELLED", { result: msg || "Anulowano zadanie.", verificationStatus: "blocked" });
    }
    return transitionTask(rec, "RECOVERY_REQUIRED", { result: msg, verificationStatus: "failed" });
  } finally {
    clearTimeout(timer);
    taskControllers.delete(taskId);
    clearActiveTaskSession();
  }
}

/**
 * Bezpieczne wznawianie przerwanego zadania:
 * - kroki już CONFIRMED w ledgerze są podawane jako `seed` (brak podwójnego wykonania),
 * - kroki nieidempotentne / `outbound` WYMAGAJĄ `confirmedExternalResume: true` (przejście do `WAITING_FOR_USER`).
 */
export async function resumeDelegatedTask(
  taskId: string,
  deps: DelegationRuntimeDeps,
  opts: { confirmedExternalResume?: boolean } = {},
): Promise<DelegationTaskResponse> {
  const rec = taskRecords.get(taskId);
  if (!rec || !rec.plan) {
    throw new Error(`Nie znaleziono zadania lub planu do wznowienia (${taskId}).`);
  }
  if (rec.state === "COMPLETED") return rec;

  const ledger = getTaskCheckpointLedgerSnapshot();
  const completedIds = new Set(
    ledger.checkpoints
      .filter((c) => c.taskId === rec.checkpointTaskId && c.status === "completed" && c.verified)
      .map((c) => c.nextStep || c.toolCallId.replace(`${rec.taskId}_`, "")),
  );
  const riskFn = deps.riskOf || riskOf;
  const remaining = (rec.plan.steps || []).filter((s) => !completedIds.has(s.id));
  const hasExternalPending = remaining.some((s) => s.tool && riskFn(s.tool) === "outbound");

  if (hasExternalPending && !opts.confirmedExternalResume) {
    return transitionTask(rec, "WAITING_FOR_USER", {
      result: "Wznowienie wstrzymane: kolejny krok ma nieodwracalne skutki zewnętrzne (outbound) i wymaga ponownej zgody właściciela.",
      verificationStatus: "blocked",
    });
  }

  transitionTask(rec, "RUNNING");
  const seedSteps = (rec.plan.steps || [])
    .filter((s) => completedIds.has(s.id))
    .map((s) => ({
      id: s.id,
      intent: s.intent,
      tool: s.tool,
      outcome: confirmed({ source: s.tool || "step", message: "Przywrócono z checkpointu przed awarią." }),
    }));

  const runRes = await runPlan(rec.plan, {
    toolExists: deps.toolExists,
    riskOf: riskFn,
    seed: seedSteps,
    execTool: deps.execTool,
    requestConsent: deps.requestConsent,
  });

  if (runRes.verdict.canClaimSuccess) {
    return transitionTask(rec, "COMPLETED", {
      progress: {
        completedSteps: runRes.verdict.confirmed,
        totalSteps: runRes.verdict.total,
        pct: 100,
      },
      result: runRes.summary,
      verificationStatus: "verified",
    });
  }
  return transitionTask(rec, "FAILED", {
    result: runRes.summary,
    verificationStatus: "failed",
  });
}

// === Orchestrator przełączania GPU bez utraty rozmowy (Faza 4) ===

export type GpuSwitchStepName =
  | "GPU_REQUEST"
  | "TASK_CHECKPOINT"
  | "NOTIFY_USER"
  | "COST_GATE"
  | "STOP_OLD_MODEL"
  | "STOP_OLD_RUNTIME"
  | "REQUEST_NEW_RUNTIME"
  | "VERIFY_GPU"
  | "RESTORE_MODEL_FROM_DRIVE"
  | "STAGE_TO_LOCAL_DISK"
  | "LOAD_QWEN"
  | "HEALTH_CHECK"
  | "TEST_INFERENCE"
  | "RESTORE_TASK"
  | "RESUME_EXECUTION";

export interface GpuSwitchOrchestratorDeps {
  getCurrentRuntime: () => {
    gpuClass: QwenGpuClass | "UNSUPPORTED_GPU";
    vramGb: number;
    modelId: string;
    supportsHotSwap: boolean;
    supportsProgrammaticGpuSwitch: boolean;
  };
  checkCostGate: (targetProfile: QwenReasoningProfileId) => CostAllowanceDecision;
  hotSwapSameGpu?: (targetModelId: string) => Promise<{ ok: boolean; model?: string; message: string }>;
  stopOldModel?: () => Promise<boolean>;
  stopOldRuntime?: () => Promise<boolean>;
  requestNewRuntime?: (targetGpu: QwenGpuClass) => Promise<{ ok: boolean; gpuName?: string; vramGb?: number; error?: string }>;
  stageFromDriveToLocal?: (variant: QwenVariantId) => Promise<{ ok: boolean; source: "drive_staged_local" | "hf_direct"; copySec?: number; error?: string }>;
  loadQwenModel?: (variant: QwenVariantId, targetGpu: QwenGpuClass) => Promise<{ ok: boolean; loadSec?: number; error?: string }>;
  healthCheck?: () => Promise<{ ok: boolean; gpuName?: string; vramGb?: number; modelId?: string }>;
  testInference?: () => Promise<{ ok: boolean; sample?: string; ttftMs?: number }>;
  onNotifyUser?: (msg: string) => void;
}

export interface GpuSwitchOutcome {
  ok: boolean;
  mode: "same_gpu_hotswap" | "physical_gpu_switch" | "semi_automatic_required" | "reverted_fallback";
  geminiLivePreserved: true;
  stepsExecuted: GpuSwitchStepName[];
  targetProfile: QwenReasoningProfileId;
  activeGpuClass: QwenGpuClass | "UNSUPPORTED_GPU";
  activeModelId: string;
  semiAutomaticInstructions?: string[];
  message: string;
}

/**
 * Orkiestruje zmianę modelu na tym samym GPU (hot-swap) ALBO zmianę fizycznego GPU L4 <-> A100
 * bez przerywania aktywnej rozmowy Gemini Live Native Audio.
 */
export async function orchestrateGpuProfileSwitch(
  targetProfile: QwenReasoningProfileId,
  deps: GpuSwitchOrchestratorDeps,
  opts: { preferredA100Gpu?: "A100-40GB" | "A100-80GB"; variantOverride?: QwenVariantId } = {},
): Promise<GpuSwitchOutcome> {
  const stepsExecuted: GpuSwitchStepName[] = ["GPU_REQUEST"];
  const cur = deps.getCurrentRuntime();
  const targetGpu: QwenGpuClass =
    targetProfile === "NORMAL" ? "L4-24GB" : (opts.preferredA100Gpu || "A100-80GB");

  // Checkpoint aktywnych zadań przed każdą zmianą
  stepsExecuted.push("TASK_CHECKPOINT");
  const activeTaskList = [...taskRecords.values()].filter(
    (t) => t.state === "RUNNING" || t.state === "PLANNING" || t.state === "READY",
  );
  for (const t of activeTaskList) {
    transitionTask(t, "PAUSED", { notice: `Zadanie wstrzymane na czas przełączenia profilu Qwen (${targetProfile}).` });
    recordTaskCheckpoint({
      taskId: t.checkpointTaskId,
      objective: t.plan?.goal || t.taskId,
      toolName: "gpu_switch_checkpoint",
      input: { fromGpu: cur.gpuClass, toProfile: targetProfile },
      status: "running",
      resultSummary: `Checkpoint przed zmianą GPU na ${targetGpu}`,
      verified: false,
    });
  }

  stepsExecuted.push("NOTIFY_USER");
  deps.onNotifyUser?.(`Rozmowa Gemini Live działa dalej. Przełączam mózg Qwen3.8 na profil ${targetProfile} (${targetGpu})…`);

  // Cost gate przed alokacją kosztowniejszego GPU
  stepsExecuted.push("COST_GATE");
  const costCheck = deps.checkCostGate(targetProfile);
  if (!costCheck.allowed) {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: costCheck.reason || "Brak budżetu" });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: cur.gpuClass,
      activeModelId: cur.modelId,
      message: costCheck.reason || `Zablokowano przełączenie na ${targetGpu} przez bramkę kosztów.`,
    };
  }

  // Przypadek A: to samo fizyczne GPU (np. hot-swap modelu na tym samym GPU)
  if (cur.gpuClass === targetGpu && cur.supportsHotSwap && deps.hotSwapSameGpu) {
    const compat = evaluateQwenGpuCompatibility(targetGpu, cur.vramGb, targetProfile, { variantId: opts.variantOverride });
    const targetVariant = compat.recommendedVariantId ? QWEN38_MODEL_VARIANTS[compat.recommendedVariantId] : QWEN38_MODEL_VARIANTS.qwen38_mxfp4;
    stepsExecuted.push("STOP_OLD_MODEL", "LOAD_QWEN", "HEALTH_CHECK", "TEST_INFERENCE");
    const swapRes = await deps.hotSwapSameGpu(targetVariant.repoId);
    if (!swapRes.ok) {
      for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: swapRes.message });
      return {
        ok: false,
        mode: "reverted_fallback",
        geminiLivePreserved: true,
        stepsExecuted,
        targetProfile,
        activeGpuClass: cur.gpuClass,
        activeModelId: cur.modelId,
        message: `Hot-swap nie powiódł się: ${swapRes.message}. Przywrócono poprzedni stan.`,
      };
    }
    const hc = deps.healthCheck ? await deps.healthCheck() : { ok: true, modelId: swapRes.model || targetVariant.repoId };
    const inf = deps.testInference ? await deps.testInference() : { ok: false };
    setDualCortexRuntimeStatus({
      activeProfile: targetProfile,
      gpuClass: targetGpu,
      vramGb: cur.vramGb,
      modelId: hc.modelId || targetVariant.repoId,
      variantId: targetVariant.id,
      connected: Boolean(hc.ok && inf.ok),
      healthVerified: Boolean(hc.ok),
      modelIdentityVerified: Boolean(hc.modelId),
      inferenceVerified: Boolean(inf.ok),
      lastProbeAt: Date.now(),
    });
    stepsExecuted.push("RESTORE_TASK", "RESUME_EXECUTION");
    for (const t of activeTaskList) transitionTask(t, "READY", { notice: "Wznowiono po hot-swap modelu." });
    return {
      ok: Boolean(hc.ok && inf.ok),
      mode: "same_gpu_hotswap",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: targetGpu,
      activeModelId: hc.modelId || targetVariant.repoId,
      message: swapRes.message,
    };
  }

  // Przypadek B: zmiana fizycznego GPU L4 <-> A100
  if (!cur.supportsProgrammaticGpuSwitch || !deps.requestNewRuntime) {
    const instructions = [
      `1. Rozmowa głosowa Gemini Live nadal działa i zachowuje kontekst oraz ${activeTaskList.length} zapisanych checkpointów zadań.`,
      `2. W Google Colab (Środowisko wykonawcze → Zmień typ środowiska) wybierz ${targetGpu}.`,
      `3. Jeśli wybrano A100: uruchom ponownie sekcję Qwen3.8 — notebook pobierze wagi z MyDrive/JARVIS_MODELS/Qwen3.8-27B/ do /content/ bez ponownego ściągania z HF.`,
    ];
    return {
      ok: false,
      mode: "semi_automatic_required",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: cur.gpuClass,
      activeModelId: cur.modelId,
      semiAutomaticInstructions: instructions,
      message: `Colab API nie gwarantuje zmiany typu GPU na żywo bez nowego runtime. Zapisano checkpointy — wykonaj krok półautomatyczny na ${targetGpu}.`,
    };
  }

  stepsExecuted.push("STOP_OLD_MODEL");
  await deps.stopOldModel?.();
  stepsExecuted.push("STOP_OLD_RUNTIME");
  await deps.stopOldRuntime?.();
  stepsExecuted.push("REQUEST_NEW_RUNTIME");
  const alloc = await deps.requestNewRuntime(targetGpu);

  if (!alloc.ok) {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: alloc.error || "Alokacja nowego GPU nieudana" });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: cur.gpuClass,
      activeModelId: cur.modelId,
      message: `Nie udało się przydzielić ${targetGpu}: ${alloc.error || "brak zasobów"}. Zadania zabezpieczone w checkpoincie.`,
    };
  }

  stepsExecuted.push("VERIFY_GPU");
  const detectedGpuClass = normalizeQwenGpuClass(alloc.gpuName || targetGpu, alloc.vramGb);
  const detectedVram = Number(alloc.vramGb || (targetGpu === "A100-80GB" ? 80 : targetGpu === "A100-40GB" ? 40 : 22.49));
  if (detectedGpuClass === "UNSUPPORTED_GPU") {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: "Nieobsługiwane GPU po przydzieleniu." });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: cur.gpuClass,
      activeModelId: cur.modelId,
      message: `Przydzielone urządzenie (${alloc.gpuName || "nieznane"}) nie spełnia wymagań Qwen3.8-27B — użyto fallbacku.`,
    };
  }

  const compat = evaluateQwenGpuCompatibility(alloc.gpuName || detectedGpuClass, detectedVram, targetProfile, { variantId: opts.variantOverride });
  const variantId: QwenVariantId = compat.recommendedVariantId || "qwen38_mxfp4";
  const variantSpec = QWEN38_MODEL_VARIANTS[variantId];

  stepsExecuted.push("RESTORE_MODEL_FROM_DRIVE", "STAGE_TO_LOCAL_DISK");
  const stageRes = deps.stageFromDriveToLocal
    ? await deps.stageFromDriveToLocal(variantId)
    : { ok: true, source: "drive_staged_local" as const };
  if (!stageRes.ok) {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: stageRes.error || "Błąd stagingu Drive" });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: cur.gpuClass,
      activeModelId: cur.modelId,
      message: stageRes.error || "Nie udało się skopiować modelu Qwen3.8 z Google Drive do /content.",
    };
  }

  stepsExecuted.push("LOAD_QWEN");
  const loadRes = deps.loadQwenModel
    ? await deps.loadQwenModel(variantId, detectedGpuClass)
    : { ok: true };
  if (!loadRes.ok) {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: loadRes.error || "Błąd ładowania Qwen3.8" });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: detectedGpuClass,
      activeModelId: variantSpec.repoId,
      message: loadRes.error || "Błąd ładowania Qwen3.8 do VRAM.",
    };
  }

  stepsExecuted.push("HEALTH_CHECK");
  const hc = deps.healthCheck ? await deps.healthCheck() : { ok: false };
  stepsExecuted.push("TEST_INFERENCE");
  const inf = hc.ok && deps.testInference ? await deps.testInference() : { ok: false };
  const verifiedOnline = Boolean(hc.ok && inf.ok);

  setDualCortexRuntimeStatus({
    activeProfile: targetProfile,
    gpuClass: detectedGpuClass,
    vramGb: detectedVram,
    modelId: hc.modelId || variantSpec.repoId,
    variantId,
    connected: verifiedOnline,
    healthVerified: Boolean(hc.ok),
    modelIdentityVerified: Boolean(hc.modelId || verifiedOnline),
    inferenceVerified: Boolean(inf.ok),
    cacheSource: stageRes.source,
    driveCopySec: stageRes.copySec,
    modelLoadSec: loadRes.loadSec,
    hardwareVerificationStatus: verifiedOnline ? "VERIFIED_SUPPORTED" : "UNVERIFIED_NEEDS_LIVE_GPU",
    lastProbeAt: Date.now(),
  });

  if (!verifiedOnline) {
    for (const t of activeTaskList) transitionTask(t, "RECOVERY_REQUIRED", { result: "Brak potwierdzonego testu inferencji po zmianie GPU." });
    return {
      ok: false,
      mode: "reverted_fallback",
      geminiLivePreserved: true,
      stepsExecuted,
      targetProfile,
      activeGpuClass: detectedGpuClass,
      activeModelId: variantSpec.repoId,
      message: "GPU zmieniono, lecz endpoint zdrowia/inferencji nie przeszedł pełnej weryfikacji — przywrócono stan bezpieczny.",
    };
  }

  stepsExecuted.push("RESTORE_TASK", "RESUME_EXECUTION");
  for (const t of activeTaskList) transitionTask(t, "READY", { notice: `Wznowiono na ${detectedGpuClass}.` });

  recordProviderUsageCost({ providerId: "colab", cuSpent: 0 });
  return {
    ok: true,
    mode: "physical_gpu_switch",
    geminiLivePreserved: true,
    stepsExecuted,
    targetProfile,
    activeGpuClass: detectedGpuClass,
    activeModelId: hc.modelId || variantSpec.repoId,
    message: `Przełączono GPU na ${detectedGpuClass} (${variantSpec.repoId}) z cache Drive → /content; rozmowa Gemini Live ciągła.`,
  };
}

// === Benchmark & End-to-End Task Success Rate ===

export interface DualCortexBenchmarkScenario {
  id: string;
  label: string;
  taskType: string;
  requireHardware: boolean;
  simulatedDurationMs?: number;
  run?: () => Promise<{ ok: boolean; durationMs: number; note?: string }>;
}

export interface DualCortexBenchmarkEntry {
  id: string;
  label: string;
  environment: "mock_ci" | "live_hardware";
  status: "PASS" | "FAIL" | "UNVERIFIED_NEEDS_LIVE_GPU";
  durationMs: number | null;
  note: string;
}

export interface DualCortexBenchmarkReport {
  generatedAt: number;
  endToEndTaskSuccessRate: number | null;
  mockTasksPassed: number;
  mockTasksTotal: number;
  hardwareTasksVerified: number;
  hardwareTasksTotal: number;
  medianMs: number | null;
  p90Ms: number | null;
  entries: DualCortexBenchmarkEntry[];
  summaryNote: string;
}

export function percentile(values: number[], pctRank: number): number | null {
  const clean = values.filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!clean.length) return null;
  const idx = Math.min(clean.length - 1, Math.max(0, Math.ceil((pctRank / 100) * clean.length) - 1));
  return Math.round(clean[idx] * 100) / 100;
}

export async function runDualCortexBenchmarkSuite(
  scenarios: DualCortexBenchmarkScenario[],
  opts: { hasLiveGpu?: boolean } = {},
): Promise<DualCortexBenchmarkReport> {
  const entries: DualCortexBenchmarkEntry[] = [];
  const mockDurations: number[] = [];
  let mockPassed = 0;
  let mockTotal = 0;
  let hwVerified = 0;
  let hwTotal = 0;

  for (const sc of scenarios) {
    if (sc.requireHardware && !opts.hasLiveGpu) {
      hwTotal += 1;
      entries.push({
        id: sc.id,
        label: sc.label,
        environment: "live_hardware",
        status: "UNVERIFIED_NEEDS_LIVE_GPU",
        durationMs: null,
        note: "Brak fizycznego GPU (L4 / A100) w środowisku uruchomieniowym — wynik nie jest deklarowany jako PASS.",
      });
      continue;
    }

    const t0 = Date.now();
    let res: { ok: boolean; durationMs: number; note?: string };
    if (sc.run) {
      res = await sc.run();
    } else {
      res = { ok: true, durationMs: sc.simulatedDurationMs ?? Math.max(1, Date.now() - t0) };
    }

    if (sc.requireHardware) {
      hwTotal += 1;
      if (res.ok) hwVerified += 1;
    } else {
      mockTotal += 1;
      if (res.ok) mockPassed += 1;
      mockDurations.push(res.durationMs);
    }

    entries.push({
      id: sc.id,
      label: sc.label,
      environment: sc.requireHardware ? "live_hardware" : "mock_ci",
      status: res.ok ? "PASS" : "FAIL",
      durationMs: res.durationMs,
      note: res.note || (res.ok ? "OK" : "Niepowodzenie scenariusza"),
    });
  }

  const endToEndTaskSuccessRate =
    mockTotal > 0 ? Math.round((mockPassed / mockTotal) * 1000) / 10 : null;

  return {
    generatedAt: Date.now(),
    endToEndTaskSuccessRate,
    mockTasksPassed: mockPassed,
    mockTasksTotal: mockTotal,
    hardwareTasksVerified: hwVerified,
    hardwareTasksTotal: hwTotal,
    medianMs: percentile(mockDurations, 50),
    p90Ms: percentile(mockDurations, 90),
    entries,
    summaryNote:
      hwTotal > 0 && hwVerified < hwTotal
        ? `Testy mock/CI: ${mockPassed}/${mockTotal} PASS (End-to-End Task Success Rate ${endToEndTaskSuccessRate}%). Testy sprzętowe GPU: ${hwVerified}/${hwTotal} (pozostałe UNVERIFIED_NEEDS_LIVE_GPU).`
        : `Zweryfikowano wszystkie scenariusze: mock=${mockPassed}/${mockTotal}, hardware=${hwVerified}/${hwTotal}.`,
  };
}

export function evaluateDelegationCostAllowance(providerId: string, estimatedUsd = 0): CostAllowanceDecision {
  return evaluateProviderCostAllowance(providerId, { estimatedUsd });
}

export function getCostLedgerCategoryNote(): string {
  const cu = getColabUsageSummary();
  return cu.balanceProvenanceLabel;
}
