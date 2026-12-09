import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDelegationContext,
  cancelDelegatedTask,
  delegateTaskToQwen,
  evaluateDelegationCostAllowance,
  evaluateQwenGpuCompatibility,
  getDelegatedTask,
  getDelegatedTasks,
  getDualCortexSnapshot,
  normalizeQwenGpuClass,
  orchestrateGpuProfileSwitch,
  QWEN38_MODEL_VARIANTS,
  resetDualCortexStateForTests,
  resolveDualCortexTier,
  resumeDelegatedTask,
  runDualCortexBenchmarkSuite,
  setDualCortexRuntimeStatus,
  subscribeDualCortexState,
} from "../src/lib/qwenDualCortex";
import {
  AVAILABLE_TOOL_DOMAINS,
  listToolsForDomain,
  selectToolsTwoTier,
} from "../src/lib/toolSelector";
import { toolDefs } from "../src/lib/tools";
import {
  evaluateBudgetThresholds,
  getGlobalCostLedgerSummary,
  grantExplicitPaidConsent,
  recordGeminiLiveUsage,
  recordGeminiRateLimit,
  recordGpuSessionCost,
  recordProviderUsageCost,
  resetGlobalCostLedgerForTests,
  setPaidApiPoolConfig,
} from "../src/lib/globalCostLedger";
import {
  LIVE_VOICE_CORE_TOOLS,
  LIVE_VOICE_STYLE,
  selectLiveVoiceTools,
} from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";
import { confirmed } from "../src/lib/actionOutcome";
import { resetTaskCheckpointLedgerForTests } from "../src/lib/taskCheckpointLedger";

const REPO_ROOT = path.resolve(process.cwd());

describe("JARVIS v6.0 — Gemini Live + Qwen3.8-27B Dual Cortex", () => {
  beforeEach(() => {
    resetDualCortexStateForTests();
    resetGlobalCostLedgerForTests();
    resetTaskCheckpointLedgerForTests();
  });

  it("odróżnia oficjalne repozytoria Qwen3.8-27B od społecznościowych kwantów i przypina rewizje SHA-1", () => {
    expect(QWEN38_MODEL_VARIANTS.qwen38_bf16.repoId).toBe("Qwen/Qwen3.8-27B");
    expect(QWEN38_MODEL_VARIANTS.qwen38_bf16.origin).toBe("official");
    expect(QWEN38_MODEL_VARIANTS.qwen38_fp8.repoId).toBe("Qwen/Qwen3.8-27B-FP8");
    expect(QWEN38_MODEL_VARIANTS.qwen38_fp8.origin).toBe("official");

    expect(QWEN38_MODEL_VARIANTS.qwen38_mxfp4.origin).toBe("community_quant");
    expect(QWEN38_MODEL_VARIANTS.qwen38_awq.origin).toBe("community_quant");
    expect(QWEN38_MODEL_VARIANTS.qwen38_awq_int4.origin).toBe("community_quant");
    expect(QWEN38_MODEL_VARIANTS.qwen38_gguf_q4.origin).toBe("community_quant");

    for (const v of Object.values(QWEN38_MODEL_VARIANTS)) {
      expect(v.revision).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(getDualCortexSnapshot().qwenCortex.hardwareVerificationStatus).toBe("UNVERIFIED_NEEDS_LIVE_GPU");
  });

  it("uczciwie ocenia zgodność L4 24GB, A100 40GB, A100 80GB i odrzuca T4 16GB (bez udawania testu sprzętowego)", () => {
    expect(normalizeQwenGpuClass("NVIDIA Tesla T4", 15)).toBe("UNSUPPORTED_GPU");
    const t4 = evaluateQwenGpuCompatibility("NVIDIA Tesla T4", 15, "NORMAL");
    expect(t4.supported).toBe(false);
    expect(t4.status).toBe("INSUFFICIENT_VRAM");
    expect(t4.verifiedOnHardware).toBe(false);

    const l4Default = evaluateQwenGpuCompatibility("NVIDIA L4", 22.49, "NORMAL");
    expect(l4Default.gpuClass).toBe("L4-24GB");
    expect(l4Default.supported).toBe(true);
    expect(l4Default.verifiedOnHardware).toBe(false);
    expect(l4Default.status).toBe("UNVERIFIED_NEEDS_LIVE_GPU");
    expect(l4Default.recommendedVariantId).toBe("qwen38_mxfp4");
    expect(l4Default.fallbackVariantId).toBe("qwen38_gguf_q4");
    expect(l4Default.languageModelOnly).toBe(true);

    const l4Bf16 = evaluateQwenGpuCompatibility("NVIDIA L4", 22.49, "DEEP", { variantId: "qwen38_bf16" });
    expect(l4Bf16.supported).toBe(false);
    expect(l4Bf16.status).toBe("INSUFFICIENT_VRAM");

    const a10040Bf16 = evaluateQwenGpuCompatibility("NVIDIA A100-SXM4-40GB", 40, "DEEP", { variantId: "qwen38_bf16" });
    expect(a10040Bf16.gpuClass).toBe("A100-40GB");
    expect(a10040Bf16.supported).toBe(false);
    expect(a10040Bf16.status).toBe("INSUFFICIENT_VRAM");

    const a10040Default = evaluateQwenGpuCompatibility("NVIDIA A100-SXM4-40GB", 40, "DEEP");
    expect(a10040Default.supported).toBe(true);
    expect(a10040Default.verifiedOnHardware).toBe(false);

    const a10080Bf16 = evaluateQwenGpuCompatibility("NVIDIA A100-SXM4-80GB", 80, "DEEP", { variantId: "qwen38_bf16" });
    expect(a10080Bf16.gpuClass).toBe("A100-80GB");
    expect(a10080Bf16.supported).toBe(true);
    expect(a10080Bf16.verifiedOnHardware).toBe(false);
    expect(a10080Bf16.maxModelLen).toBe(65536);
  });

  it("nie zgłasza fałszywego CONNECTED bez przejścia pełnego health + model identity + inference probe", () => {
    const events: string[] = [];
    const unsub = subscribeDualCortexState((snap) => events.push(snap.qwenCortex.connectionState));

    setDualCortexRuntimeStatus({
      connected: true,
      connectionState: "CONNECTED",
      gpuClass: "L4-24GB",
      vramGb: 22.49,
      healthVerified: true,
      modelIdentityVerified: false,
      inferenceVerified: false,
    });
    expect(getDualCortexSnapshot().qwenCortex.connectionState).toBe("UNVERIFIED");
    expect(getDualCortexSnapshot().qwenCortex.connected).toBe(false);

    setDualCortexRuntimeStatus({
      connected: true,
      connectionState: "CONNECTED",
      gpuClass: "L4-24GB",
      vramGb: 22.49,
      healthVerified: true,
      modelIdentityVerified: true,
      inferenceVerified: true,
    });
    expect(getDualCortexSnapshot().qwenCortex.connectionState).toBe("CONNECTED");
    expect(getDualCortexSnapshot().qwenCortex.connected).toBe(true);
    expect(events).toEqual(["UNVERIFIED", "CONNECTED"]);
    unsub();
  });

  it("selektywny Context Builder respektuje budżet znaków, redaguje sekrety i nie zrzuca 171 narzędzi", () => {
    const fakeGoogle = ["AIza", "SyTestFakeKey12345678901234567890"].join("");
    const fakeKaggle = ["KGAT_", "1234567890abcdefghijklmnop"].join("");
    const fakeOpenAiProj = ["sk-proj-", "abcdef1234567890abcdef1234567890"].join("");
    const fakeOpenAiShort = ["sk-", "1234567890123456789012"].join("");
    const hugeMemory = Array.from({ length: 40 }, (_, i) => `Wpis pamięci #${i}: token ${fakeGoogle}`);
    const built = buildDelegationContext({
      turnId: "turn_ctx_1",
      goal: "Sprawdź błąd i popraw plik",
      taskType: "coding",
      relevantMemory: hugeMemory,
      recentTurns: [
        "t1: stary temat",
        "t2: jeszcze starszy",
        `t3: ${fakeKaggle}`,
        `t4: ${fakeOpenAiProj}`,
        `t5: najnowsza tura ${fakeOpenAiShort}`,
      ],
      availableCapabilities: Array.from({ length: 50 }, (_, i) => `tool_${i}`),
      maxChars: 1400,
    });

    expect(built.charLength).toBeLessThanOrEqual(1400);
    expect(built.compactContext).not.toContain("TestFakeKey");
    expect(built.compactContext).not.toContain("1234567890abcdefgh");
    expect(built.compactContext).not.toContain("abcdef1234567890");
    expect(built.truncatedSections).toContain("availableCapabilities");
    expect(built.truncatedSections).toContain("relevantMemory");
  });

  it("delegacja zadań przechodzi pełny cykl życia, obsługuje idempotencję, limit 2 zadań, anulowanie i bezpieczne wznawianie", async () => {
    const planSteps = [
      { id: "s1", intent: "Odczyt stanu", tool: "get_jarvis_status", args: {} },
    ];
    const happyDeps = {
      planWithQwen: vi.fn(async () => ({
        goal: "Diagnoza projektu",
        steps: planSteps,
        doneSummary: "Gotowe",
      })),
      toolExists: () => true,
      riskOf: () => "read" as const,
      execTool: vi.fn(async (_name: string) => ({
        outcome: confirmed("status", "OK"),
        output: "status=ok",
      })),
    };

    const res1 = await delegateTaskToQwen(
      {
        turnId: "turn_1",
        goal: "Sprawdź stan systemu",
        taskType: "diagnostics",
        idempotencyKey: "idem_diag_1",
      },
      happyDeps,
    );
    expect(res1.state).toBe("COMPLETED");
    expect(res1.stateHistory).toEqual(
      expect.arrayContaining(["CREATED", "PLANNING", "VALIDATING", "READY", "RUNNING", "VERIFYING", "COMPLETED"]),
    );
    expect(res1.verificationStatus).toBe("verified");

    // Idempotentne powtórzenie nie wykonuje zadania po raz drugi
    const resDup = await delegateTaskToQwen(
      {
        turnId: "turn_1",
        goal: "Sprawdź stan systemu",
        taskType: "diagnostics",
        idempotencyKey: "idem_diag_1",
      },
      happyDeps,
    );
    expect(resDup.taskId).toBe(res1.taskId);
    expect(happyDeps.planWithQwen).toHaveBeenCalledTimes(1);

    // Anulowanie i współbieżny limit 2 aktywnych zadań
    let releaseTask1!: () => void;
    let releaseTask2!: () => void;
    const p1Done = new Promise<void>((r) => {
      releaseTask1 = r;
    });
    const p2Done = new Promise<void>((r) => {
      releaseTask2 = r;
    });

    const slowDeps = (gate: Promise<void>) => ({
      planWithQwen: async () => {
        await gate;
        return { goal: "Wolne zadanie", steps: planSteps };
      },
      toolExists: () => true,
      riskOf: () => "read" as const,
      execTool: async () => ({ outcome: confirmed("status", "OK"), output: "OK" }),
    });

    const t1 = delegateTaskToQwen({ turnId: "t_slow_1", goal: "Wolne 1", taskType: "code", idempotencyKey: "k_s1" }, slowDeps(p1Done));
    const t2 = delegateTaskToQwen({ turnId: "t_slow_2", goal: "Wolne 2", taskType: "code", idempotencyKey: "k_s2" }, slowDeps(p2Done));
    await Promise.resolve();

    // Próba uruchomienia 3. zadania równolegle zostaje zatrzymana limitem 2 równoległych zadań
    const t3 = await delegateTaskToQwen(
      { turnId: "t_slow_3", goal: "Wolne 3", taskType: "code", idempotencyKey: "k_s3" },
      happyDeps,
    );
    expect(["FAILED", "RECOVERY_REQUIRED", "WAITING_FOR_USER"]).toContain(t3.state);
    expect(t3.result).toMatch(/równoległ|limit/i);

    const activeList = getDelegatedTasks();
    const cancelTarget = activeList.find((x) => x.state === "PLANNING");
    expect(cancelTarget).toBeDefined();
    expect(cancelDelegatedTask(cancelTarget!.taskId)).toBe(true);
    expect(getDelegatedTask(cancelTarget!.taskId)?.state).toBe("CANCELLED");

    releaseTask1();
    releaseTask2();
    await Promise.all([t1, t2]);

    // Wznowienie zadania z krokiem outbound wymaga potwierdzenia, zanim wykona krok ponownie
    const outDeps = {
      planWithQwen: async () => ({
        goal: "Wyślij e-mail",
        steps: [{ id: "mail_1", intent: "Wyślij wiadomość", tool: "email_send", args: {} }],
      }),
      toolExists: () => true,
      riskOf: () => "outbound" as const,
      requestConsent: async () => false,
      execTool: vi.fn(async () => ({ outcome: confirmed("email_send", "Wysłano"), output: "ok" })),
    };
    const blockedTask = await delegateTaskToQwen(
      { turnId: "t_out", goal: "Wyślij raport", taskType: "outbound", idempotencyKey: "k_out" },
      outDeps,
    );
    const pausedResume = await resumeDelegatedTask(blockedTask.taskId, outDeps);
    expect(pausedResume.state).toBe("WAITING_FOR_USER");
    expect(pausedResume.verificationStatus).toBe("blocked");

    const approvedResume = await resumeDelegatedTask(
      blockedTask.taskId,
      { ...outDeps, requestConsent: async () => true },
      { confirmedExternalResume: true },
    );
    expect(approvedResume.state).toBe("COMPLETED");
  });

  it("konsolidowany router TIER 0..4 nigdy nie wykonuje cichego downgrade i respektuje bramkę kosztów", () => {
    const r0 = resolveDualCortexTier({ taskType: "command", isShortDeterministicReflex: true });
    expect(r0.tierUsed).toBe("TIER_0_OMNI_REFLEX");
    expect(r0.silentDowngradePrevented).toBe(true);

    const rBudget = resolveDualCortexTier({
      taskType: "coding",
      requestedProfile: "DEEP",
      runtimeProbe: {
        l4Connected: true,
        l4Verified: true,
        a100Connected: true,
        a100Verified: true,
        colabBudgetAllowed: false,
      },
    });
    expect(rBudget.connectionState).toBe("BUDGET_BLOCKED");
    expect(rBudget.downgradedFrom).toBe("TIER_3_QWEN_A100");
    expect(rBudget.userVisibleNotice).toMatch(/budżetu/i);

    const rOffline = resolveDualCortexTier({
      taskType: "coding",
      requestedProfile: "NORMAL",
      runtimeProbe: {
        l4Connected: true,
        l4Verified: false,
        a100Connected: false,
        a100Verified: false,
        colabBudgetAllowed: true,
        fallbackName: "Modal Qwen72B",
      },
    });
    expect(rOffline.tierUsed).toBe("TIER_4_FALLBACK");
    expect(rOffline.connectionState).toBe("UNVERIFIED");
    expect(rOffline.activeBrain).toBe("Modal Qwen72B");
  });

  it("orchestrateGpuProfileSwitch zachowuje Gemini Live przy hot-swapie, półautomacie A100 i blokadzie kosztów", async () => {
    const unprobedSwap = await orchestrateGpuProfileSwitch("NORMAL", {
      getCurrentRuntime: () => ({
        gpuClass: "L4-24GB",
        vramGb: 22.49,
        modelId: QWEN38_MODEL_VARIANTS.qwen38_gguf_q4.repoId,
        supportsHotSwap: true,
        supportsProgrammaticGpuSwitch: false,
      }),
      checkCostGate: () => evaluateDelegationCostAllowance("colab"),
      hotSwapSameGpu: async (modelId) => ({ ok: true, model: modelId, message: "Przełączono" }),
    });
    expect(unprobedSwap.ok).toBe(false);
    expect(unprobedSwap.geminiLivePreserved).toBe(true);

    const sameGpu = await orchestrateGpuProfileSwitch("NORMAL", {
      getCurrentRuntime: () => ({
        gpuClass: "L4-24GB",
        vramGb: 22.49,
        modelId: QWEN38_MODEL_VARIANTS.qwen38_gguf_q4.repoId,
        supportsHotSwap: true,
        supportsProgrammaticGpuSwitch: false,
      }),
      checkCostGate: () => evaluateDelegationCostAllowance("colab"),
      hotSwapSameGpu: async (modelId) => ({ ok: true, model: modelId, message: "Przełączono" }),
      healthCheck: async () => ({ ok: true, modelId: QWEN38_MODEL_VARIANTS.qwen38_mxfp4.repoId }),
      testInference: async () => ({ ok: true, sample: "OK", ttftMs: 120 }),
    });
    expect(sameGpu.ok).toBe(true);
    expect(sameGpu.mode).toBe("same_gpu_hotswap");
    expect(sameGpu.geminiLivePreserved).toBe(true);
    expect(sameGpu.stepsExecuted).toEqual(expect.arrayContaining(["GPU_REQUEST", "TASK_CHECKPOINT", "STOP_OLD_MODEL", "LOAD_QWEN"]));

    const semiAuto = await orchestrateGpuProfileSwitch("DEEP", {
      getCurrentRuntime: () => ({
        gpuClass: "L4-24GB",
        vramGb: 22.49,
        modelId: QWEN38_MODEL_VARIANTS.qwen38_mxfp4.repoId,
        supportsHotSwap: true,
        supportsProgrammaticGpuSwitch: false,
      }),
      checkCostGate: () => evaluateDelegationCostAllowance("colab"),
    });
    expect(semiAuto.mode).toBe("semi_automatic_required");
    expect(semiAuto.geminiLivePreserved).toBe(true);
    expect(semiAuto.semiAutomaticInstructions?.length).toBeGreaterThan(0);

    const costBlocked = await orchestrateGpuProfileSwitch("DEEP", {
      getCurrentRuntime: () => ({
        gpuClass: "L4-24GB",
        vramGb: 22.49,
        modelId: QWEN38_MODEL_VARIANTS.qwen38_mxfp4.repoId,
        supportsHotSwap: true,
        supportsProgrammaticGpuSwitch: false,
      }),
      checkCostGate: () => ({
        allowed: false,
        costCategory: "colab_compute_units",
        reasonCode: "QUOTA_OR_BUDGET_EXCEEDED",
        reason: "Brak CU",
        requiresExplicitPaidConsent: false,
      }),
    });
    expect(costBlocked.ok).toBe(false);
    expect(costBlocked.mode).toBe("reverted_fallback");
    expect(costBlocked.geminiLivePreserved).toBe(true);
  });

  it("runDualCortexBenchmarkSuite wyraźnie oddziela mock CI (PASS) od testów GPU (UNVERIFIED_NEEDS_LIVE_GPU)", async () => {
    const report = await runDualCortexBenchmarkSuite([
      { id: "mock_delegation", label: "Delegacja mock", simulatedDurationMs: 12 },
      { id: "mock_router", label: "Router mock", simulatedDurationMs: 24 },
      { id: "hw_l4", label: "Qwen3.8 L4 live", requireHardware: true },
    ]);
    expect(report.mockTasksPassed).toBe(2);
    expect(report.mockTasksTotal).toBe(2);
    expect(report.endToEndTaskSuccessRate).toBe(100);
    expect(report.hardwareTasksVerified).toBe(0);
    expect(report.hardwareTasksTotal).toBe(1);
    expect(report.entries.find((e) => e.id === "hw_l4")?.status).toBe("UNVERIFIED_NEEDS_LIVE_GPU");
    expect(report.medianMs).toBeGreaterThanOrEqual(12);
    expect(report.p90Ms).toBe(24);
  });

  it("2-Tier Tool Gating ogranicza początkową pulę do <= 28 narzędzi (nie 171) i odkrywa domeny dynamicznie", () => {
    expect(toolDefs.length).toBeGreaterThan(60);
    const tierOne = selectToolsTwoTier("sprawdź błąd w kodzie projektu i pobierz pamięć", toolDefs);
    expect(tierOne.length).toBeLessThanOrEqual(28);
    expect(tierOne.some((t) => t.name === "discover_domain_tools")).toBe(true);
    expect(tierOne.some((t) => t.name === "jarvis_delegate_task")).toBe(true);

    expect(AVAILABLE_TOOL_DOMAINS).toContain("desktop");
    const disc = listToolsForDomain("desktop", toolDefs);
    expect(disc.matched).toBe(true);
    expect(disc.tools.length).toBeGreaterThan(0);
  });

  it("GlobalCostLedger rozdziela wydatki Gemini/OpenAI/Claude, licznik 429, cache staging oraz uczciwy stan konta Colab", () => {
    recordGeminiLiveUsage(3.5, 0);
    recordGeminiRateLimit();
    recordGeminiRateLimit();
    recordGeminiRateLimit();
    recordGpuSessionCost({ cacheStagingRun: true, gpuRuntimeMinutes: 14 });

    setPaidApiPoolConfig({ extraPaidBudgetUsd: 5, geminiPaidTierEnabled: true, openaiCreditsUsd: 10 });
    grantExplicitPaidConsent({ maxUsd: 2 });
    recordProviderUsageCost({ providerId: "gemini", costCategory: "gemini_api_tier", estimatedUsd: 0.25, isPaidTier: true });
    recordProviderUsageCost({ providerId: "openai", costCategory: "openai_api_credits", estimatedUsd: 0.4, isPaidTier: true });

    const sum = getGlobalCostLedgerSummary();
    expect(sum.totals.geminiLiveAudioMinutes).toBeCloseTo(3.5, 2);
    expect(sum.totals.geminiRateLimitEvents).toBe(3);
    expect(sum.totals.geminiApiSpentUsd).toBeCloseTo(0.25, 2);
    expect(sum.totals.openaiSpentUsd).toBeCloseTo(0.4, 2);
    expect(sum.totals.anthropicSpentUsd).toBe(0);
    expect(sum.totals.cacheStagingRuns).toBe(1);
    expect(sum.totals.gpuRuntimeMinutes).toBe(14);
    expect(sum.categories.colab_compute_units.balance).toBeNull();
    expect(sum.categories.colab_compute_units.note).toMatch(/niedostępne/i);

    const thr = evaluateBudgetThresholds();
    expect(thr.level).toBe("throttle");
  });

  it("liveVoice i LiveOverlay zachowują Gemini Live + delegację Dual-Cortex bez regresji UI", () => {
    expect(LIVE_VOICE_CORE_TOOLS.has("jarvis_delegate_task")).toBe(true);
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { desktop: false, allowOutbound: true });
    expect(mobileTools.length).toBeLessThanOrEqual(62);
    expect(mobileTools.some((t) => t.name === "jarvis_delegate_task")).toBe(true);
    expect(LIVE_VOICE_STYLE).toMatch(/DUAL CORTEX|jarvis_delegate_task/);

    const overlaySrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/LiveOverlay.tsx"), "utf8");
    expect(overlaySrc).toContain("Dual-Brain Status Strip");
    expect(overlaySrc).toContain("NORMAL (L4)");
    expect(overlaySrc).toContain("DEEP (A100)");
    expect(overlaySrc).toContain('(engine === "jarvis-live" || engine === "loop" || engine === "gemini") && transcript.length > 0');
    expect(overlaySrc).toContain('showKeyboard && (engine === "jarvis-live" || engine === "loop" || engine === "gemini")');
    expect(overlaySrc).toContain("liveVoiceEngine: which");
    expect(overlaySrc).not.toContain('liveVoiceEngine: which === "gemini" ? "auto" : which');
    expect(overlaySrc).not.toContain("Math.round(1000 / Math.max(1, activeEngineMeta.latencyMs))");
  });
});
