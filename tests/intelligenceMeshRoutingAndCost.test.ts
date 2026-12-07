// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  repairAutonomousSystem,
  runAutonomousSelfDiagnostics,
  startAutonomousSupervisor,
  stopAutonomousSupervisor,
} from "../src/lib/autonomousSupervisor";
import { clearColabTelemetry } from "../src/lib/colabTelemetry";
import { ALL_MANAGED_ENGINE_IDS } from "../src/lib/engineManager";
import {
  evaluateProviderCostAllowance,
  getGlobalCostLedgerSummary,
  grantExplicitPaidConsent,
  recordProviderUsageCost,
  resetGlobalCostLedgerForTests,
  revokePaidConsent,
  setModalComputeCreditsBalance,
} from "../src/lib/globalCostLedger";
import {
  ALL_MESH_PROVIDER_IDS,
  ALL_MESH_WORKLOAD_ROLES,
  getIntelligenceMeshSnapshot,
  getModelBenchmarkMatrix,
  recordModelBenchmarkSample,
  resetIntelligenceMeshForTests,
  routeWorkloadToMeshProvider,
  setMeshProviderOverrideForTests,
} from "../src/lib/intelligenceMesh";
import { resetKaggleProviderForTests } from "../src/lib/kaggleProvider";
import {
  beginCoordinatorTurn,
  getSessionCoordinatorSnapshot,
  resetSessionCoordinatorForTests,
} from "../src/lib/sessionCoordinator";

describe("P4/P5 — 11-Provider Intelligence Mesh, 8-Category Global Cost Ledger ($0 FREE-FIRST) & 10-Role Router", () => {
  beforeEach(() => {
    try { localStorage.clear(); } catch { /* ignore */ }
    clearColabTelemetry();
    resetGlobalCostLedgerForTests();
    resetKaggleProviderForTests();
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
  });

  afterEach(async () => {
    await stopAutonomousSupervisor().catch(() => {});
    resetGlobalCostLedgerForTests();
    resetKaggleProviderForTests();
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
    try { localStorage.clear(); } catch { /* ignore */ }
  });

  it("zachowuje kontrakt 9 ManagedEngineId oraz eksponuje pełną siatkę 11 dostawców i 10 ról", () => {
    expect(ALL_MANAGED_ENGINE_IDS).toHaveLength(9);
    expect(ALL_MESH_PROVIDER_IDS).toHaveLength(11);
    expect(ALL_MESH_WORKLOAD_ROLES).toHaveLength(10);

    const snap = getIntelligenceMeshSnapshot();
    expect(snap.providers).toHaveLength(11);
    expect(Object.keys(snap.costSummary.categories)).toHaveLength(8);
  });

  it("wymusza domyślny tryb FREE-FIRST ($0 ekstra), izoluje kredyty Modal od płatnych API i respektuje limit grantExplicitPaidConsent", () => {
    const initial = getGlobalCostLedgerSummary();
    expect(initial.mode).toBe("FREE-FIRST");
    expect(initial.extraPaidBudgetUsd).toBe(0);
    expect(initial.totals.paidApiSpentUsd).toBe(0);

    // Płatne API modeli zablokowane bez zgody
    expect(evaluateProviderCostAllowance("openai", { estimatedUsd: 0.25 })).toMatchObject({
      allowed: false,
      reasonCode: "BLOCKED_ZERO_EXTRA_BUDGET",
    });
    expect(evaluateProviderCostAllowance("anthropic", { estimatedUsd: 0.25 })).toMatchObject({
      allowed: false,
      reasonCode: "BLOCKED_ZERO_EXTRA_BUDGET",
    });
    expect(evaluateProviderCostAllowance("gemini", { isPaidTier: true, estimatedUsd: 0.25 })).toMatchObject({
      allowed: false,
      reasonCode: "BLOCKED_ZERO_EXTRA_BUDGET",
    });

    // Kredyty obliczeniowe Modal zasilają wyłącznie własne kontenery Modal, NIGDY zewnętrzne płatne API
    setModalComputeCreditsBalance(30);
    expect(evaluateProviderCostAllowance("modal", { estimatedUsd: 0.5 })).toMatchObject({
      allowed: true,
      costCategory: "modal_compute_credits",
      reasonCode: "OK_COMPUTE_CREDITS",
    });
    expect(
      evaluateProviderCostAllowance("openai", {
        estimatedUsd: 0.1,
        isExternalPaidModelApi: true,
        fundSource: "modal_compute_credits",
      }),
    ).toMatchObject({
      allowed: false,
      reasonCode: "MODAL_CREDITS_COMPUTE_ONLY",
    });
    expect(
      evaluateProviderCostAllowance("anthropic", {
        estimatedUsd: 0.1,
        isExternalPaidModelApi: true,
        fundSource: "modal_compute_credits",
      }),
    ).toMatchObject({
      allowed: false,
      reasonCode: "MODAL_CREDITS_COMPUTE_ONLY",
    });

    // Jawna zgoda z limitem $2.00 dla anthropic_api_credits -> działa w granicach limitu, blokuje po wyczerpaniu
    grantExplicitPaidConsent({ maxUsd: 2.0, scope: ["anthropic_api_credits"], ttlMinutes: 30, note: "Test limit" });
    expect(evaluateProviderCostAllowance("anthropic", { estimatedUsd: 1.5 })).toMatchObject({
      allowed: true,
      reasonCode: "OK_EXPLICIT_PAID_CONSENT",
    });
    recordProviderUsageCost({ providerId: "anthropic", estimatedUsd: 2.0 });
    expect(getGlobalCostLedgerSummary().totals.paidApiSpentUsd).toBeCloseTo(2.0, 2);
    expect(evaluateProviderCostAllowance("anthropic", { estimatedUsd: 0.05 })).toMatchObject({
      allowed: false,
      reasonCode: "PAID_CONSENT_EXPIRED_OR_EXCEEDED",
    });

    revokePaidConsent();
    expect(evaluateProviderCostAllowance("anthropic", { estimatedUsd: 0.05 })).toMatchObject({
      allowed: false,
      reasonCode: "BLOCKED_ZERO_EXTRA_BUDGET",
    });
  });

  it("trasuje wszystkie 10 ról, blokuje Kaggle dla Live/refleksu, wybiera Kaggle dla batch/RAG, unika zimnych GPU przy prostym ruchu i premiuje ciepłe GPU", () => {
    // Wszystkie 11 głównych typów trasowalnych gotowe (modal, colab, kaggle, gemini, ollama, local-device, cloud-free, forge)
    setMeshProviderOverrideForTests("modal", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("colab", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("kaggle", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("gemini", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("ollama", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("local-device", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("cloud-free", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("forge", { status: "READY", warm: true });

    for (const role of ALL_MESH_WORKLOAD_ROLES) {
      const dec = routeWorkloadToMeshProvider(role);
      expect(dec.ok).toBe(true);
      expect(dec.selectedProvider).not.toBeNull();
    }

    // Kaggle NIGDY nie wygrywa w Live ani fast_reflex (nawet przy wyłączonych innych chmurach!)
    setMeshProviderOverrideForTests("modal", { status: "OFF", warm: false });
    setMeshProviderOverrideForTests("colab", { status: "OFF", warm: false });
    const liveDec = routeWorkloadToMeshProvider("live_conversation");
    const trivialDec = routeWorkloadToMeshProvider("live_conversation", { isShortOrTrivial: true });
    const reflexDec = routeWorkloadToMeshProvider("fast_reflex");
    expect(liveDec.selectedProvider).not.toBe("kaggle");
    expect(reflexDec.selectedProvider).not.toBe("kaggle");
    expect(liveDec.fallbackChain).not.toContain("kaggle");

    // Anti-waste: przy prostym pytaniu i ciepłym lokalnym dostawcy NIE budzimy zimnego Modal/Colab
    expect(trivialDec.skippedColdStartProviders).toEqual(expect.arrayContaining(["modal", "colab"]));

    // Kaggle JEST wybierany do wsadowego batch_background oraz embeddings_rag
    expect(routeWorkloadToMeshProvider("batch_background").selectedProvider).toBe("kaggle");
    expect(routeWorkloadToMeshProvider("embeddings_rag").selectedProvider).toBe("kaggle");

    // Sticky warm GPU bonus + realne próbki benchmarków zmieniają proweniencję z prior -> measured
    setMeshProviderOverrideForTests("modal", { status: "READY", warm: true });
    setMeshProviderOverrideForTests("colab", { status: "READY", warm: true });
    recordModelBenchmarkSample({
      providerId: "colab",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      ttftMs: 180,
      tokensPerSec: 85,
      polishQualityScore: 0.96,
    });
    const bm = getModelBenchmarkMatrix().find((b) => b.providerId === "colab");
    expect(bm?.provenance).toBe("measured");

    const stickyColab = routeWorkloadToMeshProvider("live_conversation", {
      preferredStickyProvider: "colab",
    });
    expect(stickyColab.selectedProvider).toBe("colab");
  });

  it("uruchamia AutonomousSupervisor, utrzymuje RiskGuard i wykonuje samonaprawę z failoverem przy awarii aktywnego dostawcy", async () => {
    const started = await startAutonomousSupervisor();
    expect(started.mode).toBe("ACTIVE");
    expect(started.riskGuardActive).toBe(true);

    // Wymuś stan ERROR dla aktualnie aktywnego dostawcy ("modal") oraz READY dla fallbacku ("ollama")
    expect(getSessionCoordinatorSnapshot().activeProvider).toBe("modal");
    setMeshProviderOverrideForTests("modal", { status: "ERROR", warm: false, lastError: "HTTP 502 Bad Gateway" });
    setMeshProviderOverrideForTests("ollama", { status: "READY", warm: true });
    beginCoordinatorTurn({ role: "user", text: "Sprawdź naprawę", providerId: "modal" });

    const diagBefore = runAutonomousSelfDiagnostics();
    expect(diagBefore.riskGuardActive).toBe(true);
    expect(diagBefore.degradedProviders).toContain("modal");

    const repaired = await repairAutonomousSystem();
    expect(repaired.ok).toBe(true);
    expect(repaired.failoverResult?.ok).toBe(true);
    expect(repaired.failoverResult?.fromProvider).toBe("modal");
    expect(repaired.failoverResult?.toProvider).toBe("ollama");
    expect(getSessionCoordinatorSnapshot().activeProvider).toBe("ollama");

    const stopped = await stopAutonomousSupervisor({ reason: "Koniec testu" });
    expect(stopped.mode).toBe("STOPPED");
    expect(stopped.riskGuardActive).toBe(true);
  });
});
