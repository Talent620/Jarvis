import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCapabilityGapEngine, SHADOW_PROMOTION_THRESHOLD } from "../../portable/brain/capabilityGapEngine.mjs";
import { filterOpportunitiesByCritic, scanOpportunities } from "../../portable/brain/insightWorker.mjs";
import { openSerializedDb, toAsyncDb, closeAllDbs } from "../../portable/core/sqliteQueue.mjs";
import { createOmniService } from "../../portable/omni-service.mjs";
import { critiqueResponse, isTutorialFallback } from "../../src/lib/omni/jarvisCritic";

const tempDirs: string[] = [];

function makeTempDir(prefix = "jarvis-f3-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await closeAllDbs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Faza 3 — Capability Gap Engine, Shadow Mode 5/5 i Opportunity Engine", () => {
  it("wykrywa wszystkie 4 typy luk kompetencyjnych (0 tokenów) oraz TUTORIAL_FALLBACK w Jarvis Critic", async () => {
    const root = makeTempDir();
    const db = toAsyncDb(openSerializedDb(path.join(root, "gaps.sqlite")));
    const engine = createCapabilityGapEngine({ db });
    await engine.init();

    // 1. TUTORIAL_FALLBACK w Jarvis Critic + CapabilityGapEngine
    const manualDraft = "Otwórz terminal i wpisz komendę systemctl restart pipewire, krok 1: edytuj plik.";
    expect(isTutorialFallback(manualDraft)).toBe(true);
    const criticRes = critiqueResponse({ draft: manualDraft, hasExecutedTool: false });
    expect(criticRes.issues.some((i) => i.code === "TUTORIAL_FALLBACK")).toBe(true);

    const g1 = await engine.detectTutorialFallback({
      draft: manualDraft,
      domain: "audio",
      toolHint: "linux_service_restart",
    });
    expect(g1.detected).toBe(true);
    expect(g1.gap?.detector).toBe("TUTORIAL_FALLBACK");

    // 2. HUMAN_TAKEOVER z deltą i wpisem w OwnerExpectationGenome
    const g2 = await engine.detectHumanTakeover({
      jarvisProposal: "Wyjaśnię jak użyć grep w 5 krokach",
      ownerAction: "Zrób to jedną komendą automatycznie i pokaż dowód",
      bargeIn: true,
      domain: "shell",
    });
    expect(g2.detected).toBe(true);
    expect(g2.delta).toContain("Jarvis:");
    expect(g2.gap?.evidence.ownerAction).toContain("jedną komendą");

    // 3. BLIND_SPOT (MISSING_TOOL + nieindeksowany zasób)
    const g3 = await engine.detectBlindSpot({
      missingTool: "kicad_erc_check",
      resourceUri: "pcb://amplifier/rev2",
      domain: "electronics",
    });
    expect(g3.detected).toBe(true);
    expect(g3.gap?.detector).toBe("BLIND_SPOT");

    // 4. RECURRING_SCAR (>= 2 powtórzenia)
    const g4 = await engine.detectRecurringScar({
      symptom: "ENOENT worktree node_modules symlink",
      errorCode: "ENOENT",
      occurrences: 2,
      domain: "forge",
    });
    expect(g4.detected).toBe(true);
    expect(g4.gap?.detector).toBe("RECURRING_SCAR");

    const allGaps = await engine.listGaps();
    expect(allGaps.length).toBe(4);
    const genome = await engine.listGenome();
    expect(genome.some((r) => r.key === "prefer_one_command")).toBe(true);
  });

  it("realizuje Synaptic Pruning: wygasza surowe logi TTL po ekstrakcji preferencji właściciela", async () => {
    const root = makeTempDir();
    const db = toAsyncDb(openSerializedDb(path.join(root, "prune.sqlite")));
    const engine = createCapabilityGapEngine({ db });
    await engine.init();

    const baseNow = 1_700_000_000_000;
    await engine.recordEphemeralDialogue({
      sessionId: "s1",
      role: "user",
      content: "Odpowiadaj krótko i bez gadania, daj od razu dowód testów.",
      ttlMs: 1000,
      now: baseNow,
    });
    await engine.recordEphemeralDialogue({
      sessionId: "s1",
      role: "user",
      content: "Świeży wpis jeszcze nie wygasły",
      ttlMs: 60_000,
      now: baseNow,
    });

    const pruneRes = await engine.pruneExpiredLogs({ now: baseNow + 2000 });
    expect(pruneRes.prunedCount).toBe(1);
    expect(pruneRes.remainingCount).toBe(1);
    expect(pruneRes.extractedRules.some((r) => r.key === "prefer_concise_pl")).toBe(true);
    expect(pruneRes.extractedRules.some((r) => r.key === "prefer_proof_first")).toBe(true);
  });

  it("egzekwuje dokładnie 5 zatwierdzeń bez odrzuceń w Shadow Mode przed awansem do INSTANT_REFLEX", async () => {
    const root = makeTempDir();
    const db = toAsyncDb(openSerializedDb(path.join(root, "shadow.sqlite")));
    const engine = createCapabilityGapEngine({ db });
    await engine.init();

    expect(SHADOW_PROMOTION_THRESHOLD).toBe(5);

    const crystalOk = await engine.crystallizeGapToShadow({
      gapKey: "gap_ok",
      title: "Auto-restart PipeWire 1 kliknięciem",
      description: "Deterministyczny skrypt przywracania Jabra Link 370",
      codeArtifact: "portable/skills/pipewireReset.mjs",
    });
    expect(crystalOk.status).toBe("SHADOW");

    for (let i = 1; i <= 4; i++) {
      const step = await engine.recordOwnerFeedback(crystalOk.id, { approved: true });
      expect(step.approvals).toBe(i);
      expect(step.status).toBe("SHADOW");
    }

    const promoted = await engine.recordOwnerFeedback(crystalOk.id, { approved: true });
    expect(promoted.approvals).toBe(5);
    expect(promoted.rejections).toBe(0);
    expect(promoted.status).toBe("INSTANT_REFLEX");
    expect(promoted.promotedAt).toBeTruthy();

    // Przypadek z odrzuceniem: nawet 5 późniejszych zatwierdzeń nie awansuje automatycznie
    const crystalRejected = await engine.crystallizeGapToShadow({
      gapKey: "gap_rejected",
      title: "Ryzykowna automatyzacja",
      description: "Odrzucona raz przez właściciela",
    });
    const afterReject = await engine.recordOwnerFeedback(crystalRejected.id, { approved: false });
    expect(afterReject.status).toBe("REJECTED_QUARANTINED");
    expect(afterReject.rejections).toBe(1);

    for (let i = 0; i < 5; i++) {
      const retry = await engine.recordOwnerFeedback(crystalRejected.id, { approved: true });
      expect(retry.status).not.toBe("INSTANT_REFLEX");
    }
  });

  it("filtruje okazje przez Jarvis Critic (Warstwa 1) i wykrywa realne duplikacje + ślady w Opportunity Engine", async () => {
    const repoDir = makeTempDir("jarvis-opp-repo-");
    const srcDir = path.join(repoDir, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    const duplicatedBlock = [
      "const normalizedHeaderKey = rawHeaderName.trim().toLowerCase();",
      "const normalizedHeaderVal = String(rawHeaderValue || '').trim();",
      "if (normalizedHeaderKey === 'retry-after') {",
      "  cooldownTargetEpochMs = Date.now() + Number(normalizedHeaderVal) * 1000;",
      "  rateLimitStatusLabel = 'RETRY_AFTER_EXACT';",
      "}",
    ].join("\n");
    fs.writeFileSync(path.join(srcDir, "alphaModule.ts"), duplicatedBlock, "utf8");
    fs.writeFileSync(path.join(srcDir, "betaModule.ts"), duplicatedBlock, "utf8");

    // Test filtra Warstwy 1
    const criticFilter = filterOpportunitiesByCritic([
      { id: "bad-no-file", title: "Brak pliku", estimatedGain: "-10 LOC", riskLevel: "low", testMethod: "vitest" },
      { id: "bad-no-gain", sourceFile: "src/a.ts", title: "Brak mierzalnego zysku", estimatedGain: "lepiej", riskLevel: "low", testMethod: "vitest" },
      { id: "bad-no-test", sourceFile: "src/a.ts", title: "Brak testu", estimatedGain: "-20 ms", riskLevel: "medium" },
      { id: "good-1", sourceFile: "src/a.ts", title: "Poprawna okazja", estimatedGain: "-25 LOC", riskLevel: "low", testMethod: "vitest run" },
    ]);
    expect(criticFilter.accepted.map((o) => o.id)).toEqual(["good-1"]);
    expect(criticFilter.rejected.length).toBe(3);

    // Integracja przez OmniService
    const portableRoot = makeTempDir("jarvis-opp-root-");
    const prevRepo = process.env.JARVIS_REPO_DIR;
    process.env.JARVIS_REPO_DIR = repoDir;
    const service = await createOmniService({ root: portableRoot, enableUnplugGuard: false, heartbeatMs: 60_000 });
    try {
      await service.handle("gaps.record", {
        detector: "BLIND_SPOT",
        missingTool: "mqtt_ack_verify",
        domain: "iot",
      });
      const scanRes = await service.handle("opportunity.scan", { repoDir });
      expect(scanRes.opportunities.some((o) => o.kind === "CODE_DUPLICATION")).toBe(true);
      expect(scanRes.opportunities.some((o) => o.kind === "CRYSTALLIZE_CAPABILITY_GAP")).toBe(true);
    } finally {
      await service.shutdown();
      if (prevRepo === undefined) delete process.env.JARVIS_REPO_DIR;
      else process.env.JARVIS_REPO_DIR = prevRepo;
    }

    // Bezpośredni scanOpportunities
    const directRes = await scanOpportunities({
      repoDir,
      candidates: [{ id: "incomplete", title: "Odrzucona okazja bez testu", sourceFile: "src/a.ts", estimatedGain: "-5 LOC", riskLevel: "low" }],
    });
    expect(directRes.rejectedByCritic.some((r) => r.id === "incomplete")).toBe(true);
  });
});
