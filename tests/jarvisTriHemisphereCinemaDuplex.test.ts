import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  TRI_HEMISPHERE_CONFIG,
  HardwareBudgetGovernor,
  ProviderHealthMonitor,
  QuotaGovernor,
  TriHemisphereRouter,
  redactSecretsBeforeCloud,
} from "../src/lib/triHemisphereRouter";
import {
  EPISTEMIC_COLORS,
  NegativeKnowledgeStore,
  ShadowProofRunner,
  buildCriticTaskContract,
  getEpistemicSnapshot,
  publishEpistemicState,
  runDeepTournament,
  subscribeEpistemicState,
} from "../src/lib/omni/trustEngine";
import {
  AudioArbiter,
  CallbackEngine,
  DialogueDirector,
  InterimPrefetchGate,
  SemanticEotAnalyzer,
  canRunInterimPrefetch,
  classifyBargeInIntent,
  clearLastCinemaEarcon,
  computeSemanticEotSilenceMs,
  evaluatePreEmptiveDejaVu,
  getActiveDialogueRegister,
  getLastCinemaEarcon,
  isResumeCutThoughtRequest,
  normalizePolishCinemaSpeech,
  polishCinemaPostProcess,
  resolveTurnVoice,
  subscribeDialogueRegister,
} from "../src/lib/omni/cinemaDuplex";

const ROOT = path.resolve(__dirname, "..");

describe("JARVIS TRI-HEMISPHERE OS 2.0 + CINEMA-DUPLEX", () => {
  it("0. Wszystkie 3 pliki jarvis.default.config.json są identyczne 1:1 i mają poprawne ID Cloudflare oraz rankingi", () => {
    const rootCfg = fs.readFileSync(path.join(ROOT, "jarvis.default.config.json"), "utf8");
    const cfgDir = fs.readFileSync(path.join(ROOT, "config/jarvis.default.config.json"), "utf8");
    const srcCfg = fs.readFileSync(path.join(ROOT, "src/config/jarvis.default.config.json"), "utf8");
    expect(rootCfg).toBe(cfgDir);
    expect(rootCfg).toBe(srcCfg);
    expect(TRI_HEMISPHERE_CONFIG.schema_version).toBe("2.0.0");
    expect(TRI_HEMISPHERE_CONFIG.providers.cloudflare_workers_ai.models.cf_fast_gemma.id).toBe(
      "@cf/google/gemma-4-26b-a4b-it",
    );
    expect(TRI_HEMISPHERE_CONFIG.providers.openrouter_free.models.async_glm.voice_allowed).toBe(false);
    expect(TRI_HEMISPHERE_CONFIG.providers.groq.allow_default_fast_voice).toBe(false);
    expect(TRI_HEMISPHERE_CONFIG.providers.groq.limits.min_reserve_pct).toBe(15);
    expect(TRI_HEMISPHERE_CONFIG.trust_engine_and_shadow_proof.same_hypothesis_max_attempts).toBe(2);
  });

  it("1A. redactSecretsBeforeCloud wycina sk-, AIza, ghp_, nvapi-, .env, PRIVATE KEY i Bearer", () => {
    const dirty = [
      "KEY=sk-proj-1234567890abcdef",
      "gemini=AIzaSyA1234567890bcdefghij",
      "gh=ghp_1234567890abcdefghij",
      "nv=nvapi-1234567890abcdefghij",
      "Authorization: " + "Bea" + "rer eyJhbGciOiJIUzI1NiJ9.abcdefghij.klmnop",
      "MY_SECRET_TOKEN=supersecretvalue123",
      "-----BEGIN RSA " + "PRIVATE KEY-----\nMIIEOWIBAAKCAQEA\n-----END RSA " + "PRIVATE KEY-----",
    ].join("\n");
    const res = redactSecretsBeforeCloud(dirty);
    expect(res.hits.length).toBeGreaterThanOrEqual(4);
    expect(res.redacted).not.toContain("sk-proj-1234567890");
    expect(res.redacted).not.toContain("AIzaSyA1234567890");
    expect(res.redacted).not.toContain("ghp_1234567890");
    expect(res.redacted).not.toContain("nvapi-1234567890");
    expect(res.redacted).not.toContain("MIIEOWIBAAKCAQEA");
    expect(res.redacted).toContain("[REDACTED]");
  });

  it("1B. HardwareBudgetGovernor pilnuje GTX 1050 Ti 4 GB (max 1 GPU model, think:false, num_ctx:2048, brak AVX2)", () => {
    const hw = new HardwareBudgetGovernor();
    expect(hw.isPinnedToCpu("piper_tts")).toBe(true);
    expect(hw.isPinnedToCpu("silero_vad")).toBe(true);
    expect(hw.isPinnedToCpu("faster_whisper_fallback")).toBe(true);

    const noAvx = hw.requestGpuSlot("qwen3:4b", { hasAvx2: false });
    expect(noAvx.allowed).toBe(false);
    expect(noAvx.reason).toBe("NO_AVX2_FALLBACK");

    const slot1 = hw.requestGpuSlot("qwen3:4b", { hasAvx2: true });
    expect(slot1.allowed).toBe(true);
    expect(slot1.evictModelId).toBeNull();
    expect(slot1.options.think).toBe(false);
    expect(slot1.options.num_ctx).toBe(2048);

    const slot2 = hw.requestGpuSlot("qwen3.5:2b", { hasAvx2: true });
    expect(slot2.allowed).toBe(true);
    expect(slot2.evictModelId).toBe("qwen3:4b");
    expect(hw.getSnapshot().activeModelId).toBe("qwen3.5:2b");
  });

  it("1C. ProviderHealthMonitor obsługuje HTTP 429 cooldown, 404/410 retirement i wyklucza wolny async_glm z głosu", () => {
    const monitor = new ProviderHealthMonitor();
    expect(monitor.isModelEligibleForVoice("openrouter_free", "async_glm")).toBe(false);
    expect(monitor.isModelEligibleForVoice("google_ai_studio", "fast_default")).toBe(true);

    // 429 -> cooldown
    monitor.recordError("google_ai_studio", "fast_default", 429, 60);
    expect(monitor.isAvailable("google_ai_studio", "fast_default")).toBe(false);

    // 404 -> model :free trwale wycofany
    monitor.recordError("openrouter_free", "council_gemma", 404);
    expect(monitor.isAvailable("openrouter_free", "council_gemma")).toBe(false);

    // Przekroczenie TTFT dla głosu
    for (let i = 0; i < 5; i++) {
      monitor.recordLatency("cerebras_fast", "cb_fast", 3200);
    }
    expect(monitor.getMedianTtftMs("cerebras_fast", "cb_fast")).toBe(3200);
    expect(monitor.isModelEligibleForVoice("cerebras_fast", "cb_fast")).toBe(false);
  });

  it("1D. QuotaGovernor chroni 15% rezerwy Groq poza FAST_VOICE i Router 2.0 kieruje private/offline wyłącznie lokalnie", () => {
    const quota = new QuotaGovernor();
    const fastGroq = quota.canUseProvider("groq", { mode: "FAST_VOICE" });
    expect(fastGroq.allowed).toBe(false);

    const bgGroq = quota.canUseProvider("groq", { mode: "ASYNC_DEEP", isBackgroundJob: true });
    expect(bgGroq.allowed).toBe(false);

    const prioGroq = quota.canUseProvider("groq", { mode: "PRIORITY_VOICE" });
    expect(prioGroq.allowed).toBe(true);

    // Wyzerowanie rezerwy poniżej 15%
    quota.updateFromHeaders("groq", {
      "x-ratelimit-limit-requests": "100",
      "x-ratelimit-remaining-requests": "10",
    });
    expect(quota.canUseProvider("groq", { mode: "PRIORITY_VOICE" }).allowed).toBe(false);

    const router = new TriHemisphereRouter({ quota });
    const fastDec = router.classifyAndRoute({ text: "Opowiedz szybko o architekturze audio." });
    expect(fastDec.mode).toBe("FAST_VOICE");
    expect(fastDec.candidates.some((c) => c.provider === "groq")).toBe(false);
    expect(fastDec.candidates.some((c) => c.modelKey === "async_glm")).toBe(false);

    const privDec = router.classifyAndRoute({ text: "Sprawdź moje finanse", tags: ["financial"] });
    expect(privDec.localOnly).toBe(true);
    expect(privDec.candidates.every((c) => c.isLocal && (c.provider === "ollama" || c.provider === "deterministic"))).toBe(true);

    const offlineDec = router.classifyAndRoute({ text: "Pomóż z kodem", isOffline: true });
    expect(offlineDec.mode).toBe("OFFLINE");
    expect(offlineDec.fallbackToOffline).toBe(true);
  });

  it("2A. NegativeKnowledgeStore blokuje 3. próbę tej samej hipotezy i wymaga uzasadnienia dla nowej", () => {
    const store = new NegativeKnowledgeStore();
    const a1 = store.checkAndRecordHypothesisAttempt({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Restart kontenera naprawi port 8000",
      action: "docker restart backend",
    });
    expect(a1.allowed).toBe(true);
    store.recordFailure({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Restart kontenera naprawi port 8000",
      action: "docker restart backend",
      evidence: "port 8000 nadal zajęty",
    });

    const a2 = store.checkAndRecordHypothesisAttempt({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Restart kontenera naprawi port 8000",
      action: "docker restart backend",
    });
    expect(a2.allowed).toBe(true);
    store.recordFailure({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Restart kontenera naprawi port 8000",
      action: "docker restart backend",
      evidence: "EADDRINUSE",
    });

    const a3 = store.checkAndRecordHypothesisAttempt({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Restart kontenera naprawi port 8000",
      action: "docker restart backend",
    });
    expect(a3.allowed).toBe(false);
    expect(a3.requiresNewHypothesis).toBe(true);
    expect(a3.reason).toBe("HYPOTHESIS_LOOP_BLOCKED");

    const noJust = store.checkAndRecordHypothesisAttempt({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Sprawdź osierocony proces na porcie 8000",
      action: "ss -tlnp",
    });
    expect(noJust.allowed).toBe(false);
    expect(noJust.reason).toBe("NEW_HYPOTHESIS_JUSTIFICATION_REQUIRED");

    const withJust = store.checkAndRecordHypothesisAttempt({
      envFingerprint: "ubuntu-fx4100",
      hypothesis: "Sprawdź osierocony proces na porcie 8000",
      action: "ss -tlnp",
      justificationForNewHypothesis: "Poprzednie restarty dały EADDRINUSE — podejrzewam obcy proces hosta.",
    });
    expect(withJust.allowed).toBe(true);
  });

  it("2B. ShadowProofRunner blokuje mutacje, egzekwuje limit 2 sond i aktualizuje pub/sub AETHER HUD", async () => {
    const events: string[] = [];
    const unsub = subscribeEpistemicState((s) => events.push(`${s.state}:${s.color}`));
    try {
      const runner = new ShadowProofRunner();
      const unsafe = await runner.runProbe(
        { id: "p0", mode: "read_only", command: "rm -rf /tmp/prod", hypothesis: "zła sonda" },
        async () => ({ ok: true, evidence: "nie powinno się uruchomić", definitive: true }),
      );
      expect(unsafe.epistemicState).toBe("unverified");
      expect(unsafe.blockedReason).toBeTruthy();

      const okRes = await runner.runProbe(
        { id: "p1", mode: "read_only", command: "ss -tlnp", hypothesis: "port 8000 jest wolny" },
        async () => ({ ok: true, evidence: "brak listenera", definitive: true }),
      );
      expect(okRes.epistemicState).toBe("verified");
      expect(EPISTEMIC_COLORS[okRes.epistemicState]).toBe("emerald");

      publishEpistemicState("falsified", "port nadal zajęty");
      expect(getEpistemicSnapshot().color).toBe("crimson");
      expect(events.some((e) => e === "verified:emerald")).toBe(true);
      expect(events.some((e) => e === "falsified:crimson")).toBe(true);
    } finally {
      unsub();
    }
  });

  it("2C. DEEP_TOURNAMENT przekazuje Krytykowi wyłącznie TaskContract bez sekretów i ground_truth_wins=true wygrywa z głosowaniem", async () => {
    const contract = buildCriticTaskContract({
      goal: "Napraw port 8000",
      constraints: ["zero downtime"],
      passCriteria: ["brak EADDRINUSE"],
      planOrDiff: "key=sk-proj-9999999999999999",
      logs: "Bearer supersecrettoken123456",
    });
    expect(contract.planOrDiff).not.toContain("sk-proj-9999999999999999");
    expect(contract.logs).not.toContain("supersecrettoken123456");

    const criticSpy = vi.fn().mockResolvedValue({
      approved: false,
      critique: "Moim zdaniem plan się nie uda.",
      concerns: ["hipotetyczne ryzyko"],
    });

    const result = await runDeepTournament({
      goal: "Zweryfikuj port 8000",
      architectModel: "google_ai_studio:brain_primary",
      criticModel: "groq:critic_primary",
      architect: async () => ({ planOrDiff: "zwolnij osierocony PID na porcie 8000" }),
      critic: criticSpy,
      probeRequest: {
        id: "sp-1",
        mode: "read_only",
        command: "ss -tlnp",
        hypothesis: "zwolnienie PID usuwa EADDRINUSE",
      },
      probeExecutor: async () => ({
        ok: true,
        evidence: "test port_probe_readonly: HTTP 200",
        definitive: true,
      }),
    });

    expect(criticSpy).toHaveBeenCalledTimes(1);
    const receivedContract = criticSpy.mock.calls[0][0];
    expect(receivedContract).not.toHaveProperty("history");
    expect(result.epistemicState).toBe("verified");
    expect(result.groundTruthWins).toBe(true);
  });

  it("3A. SemanticEotAnalyzer i BACKCHANNEL vs HARD_BARGE_IN działają po polsku", () => {
    const analyzer = new SemanticEotAnalyzer();
    expect(computeSemanticEotSilenceMs("stop").silenceMs).toBe(400);
    expect(analyzer.computeSemanticEotSilenceMs("Zróbmy to ale").silenceMs).toBe(1700);
    expect(computeSemanticEotSilenceMs("Kontener działa poprawnie.").silenceMs).toBe(750);

    expect(classifyBargeInIntent("mhm")).toBe("BACKCHANNEL");
    expect(classifyBargeInIntent("no jasne")).toBe("BACKCHANNEL");
    expect(classifyBargeInIntent("czekaj")).toBe("HARD_BARGE_IN");
    expect(classifyBargeInIntent("stop, cofnij to")).toBe("HARD_BARGE_IN");
    expect(classifyBargeInIntent("!")).toBe("IGNORE_NOISE");
  });

  it("3B. AudioArbiter: single_voice_per_turn, Spoken-Only Commit, Resume-Cut-Thought oraz Mid-Speech Pivot", () => {
    clearLastCinemaEarcon();
    const stopSpy = vi.fn();
    const arbiter = new AudioArbiter({ onStopAudio: stopSpy });

    expect(resolveTurnVoice({ isOffline: false })).toContain("pl-PL-MarekNeural");
    expect(resolveTurnVoice({ isOffline: true })).toContain("pl_PL-darkman-medium");

    // Scenariusz B: Backchannel nie przerywa; Hard Barge-In tnie i odkłada Resume-Cut-Thought
    const turn = arbiter.beginTurn(
      [
        "Masz dwie opcje: szybkie obejście zmienną środowiskową.",
        "Albo wyczyszczenie źródła błędu w routerze co zajmie dwadzieścia minut.",
      ],
      { isOffline: false },
    );
    expect(turn.voiceId).toContain("pl-PL-MarekNeural");
    arbiter.markClauseStarted(0);
    arbiter.markClauseProgress(0, 1.0);
    arbiter.markClauseCompleted(0);
    arbiter.markClauseStarted(1);
    arbiter.markClauseProgress(1, 0.5);

    const bc = arbiter.handleUserSpeechDuringPlayback("mhm");
    expect(bc.action).toBe("CONTINUE_PLAYING");
    expect(stopSpy).not.toHaveBeenCalled();

    const bi = arbiter.handleUserSpeechDuringPlayback("Czekaj — bierzemy drugą.");
    expect(bi.action).toBe("STOP_AND_COMMIT");
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(bi.commit?.spokenTag).toBe("[SPOKEN]");
    expect(bi.commit?.unheardTag).toBe("[CUT_OFF_UNHEARD]");
    expect(bi.commit?.spokenText).toContain("szybkie obejście");
    expect(bi.commit?.unheardText.length).toBeGreaterThan(5);
    expect(isResumeCutThoughtRequest("dokończ myśl")).toBe(true);
    const resumed = arbiter.consumeCutThoughtIfRequested("dokończ myśl");
    expect(resumed).toBeTruthy();

    // Scenariusz A: Mid-Speech Pivot zachowuje ten sam głos tury i emituje conflict_detected
    const turn2 = arbiter.beginTurn(
      ["Nie wywalaj kontenera.", "Sprawdź plik konfiguracyjny w drugiej kolejności."],
      { isOffline: true },
    );
    arbiter.markClauseStarted(0);
    arbiter.markClauseCompleted(0);
    const pivot = arbiter.triggerMidSpeechPivot({
      probeEvidence: "PID 4120 nadal trzyma port 8000",
      correctionText: "port osiem tysięcy trzyma osierocony proces po poprzednim restarcie.",
    });
    expect(pivot.voiceId).toBe(turn2.voiceId);
    expect(pivot.earcon.event).toBe("conflict_detected");
    expect(getLastCinemaEarcon()?.event).toBe("conflict_detected");
    expect(pivot.pivotClause).toContain("osierocony proces");
  });

  it("3C. Normalizator fonetyczny 2.0, InterimPrefetchGate (read-only) i Pre-Emptive Déjà-Vu Shield", () => {
    const raw = "Sprawdź `/home/ubuntu/Jarvis/server.mjs` po błędzie HTTP 429 na :8000 (v2.0) ```rm -rf /```";
    const spoken = normalizePolishCinemaSpeech(raw);
    expect(spoken).not.toContain("/home/ubuntu/");
    expect(spoken).not.toContain("rm -rf");
    expect(spoken.toLowerCase()).toContain("plik na ekranie");
    expect(spoken.toLowerCase()).toContain("czterysta dwadzieścia dziewięć");
    expect(spoken.toLowerCase()).toContain("port osiem tysięcy");
    expect(spoken.toLowerCase()).toContain("wersja dwa zero");

    const gate = new InterimPrefetchGate();
    expect(canRunInterimPrefetch("sqlite_fts5").allowed).toBe(true);
    expect(gate.canRunInterimPrefetch("port_probe_readonly").allowed).toBe(true);
    expect(gate.canRunInterimPrefetch("file_delete").allowed).toBe(false);
    expect(gate.canRunInterimPrefetch("shell_write").allowed).toBe(false);
    expect(gate.canRunInterimPrefetch("nieznana_mutacja").allowed).toBe(false);

    const dv = evaluatePreEmptiveDejaVu("wywal kontener backendu bo znowu nie odpowiada", [
      {
        hypothesis: "restart lub usunięcie kontenera backendu naprawi port 8000",
        evidence: "port 8000 trzymał osierocony proces hosta",
        revalidation_condition: "sprawdź ss -tlnp",
      },
    ]);
    expect(dv.warning).toBeTruthy();
    expect(dv.matchedFailure?.evidence).toContain("osierocony proces");
  });

  it("4. DialogueDirector (rejestry, banned_openers, kontrast) i CallbackEngine (próg >=0.78 + cooldown 6 tur)", () => {
    const regs: string[] = [];
    const unsub = subscribeDialogueRegister((r) => regs.push(r));
    try {
      const director = new DialogueDirector();
      const dTriage = director.selectDirective({ userText: "Awaria 502 na produkcji, padło API!", hourLocal: 14, turnIndex: 1 });
      expect(dTriage.register).toBe("triage");
      expect(dTriage.witBudget).toBe(0);
      expect(dTriage.maxSentences).toBe(2);
      expect(getActiveDialogueRegister()).toBe("triage");

      const dNight = director.selectDirective({ userText: "Pogadajmy o pomyśle na moduł", hourLocal: 1, turnIndex: 2 });
      expect(dNight.register).toBe("late_night");
      expect(dNight.rate).toBe("-4%");

      const dSpar = director.selectDirective({ userText: "Porównaj dwie architektury cache", hourLocal: 15, turnIndex: 3 });
      expect(dSpar.register).toBe("sparring");

      const cleaned = polishCinemaPostProcess(
        "Świetne pytanie! Chętnie pomogę! Port działa. Test przeszedł. Dodatkowe trzecie zdanie. Czwarte zdanie.",
        dTriage,
      );
      expect(cleaned.toLowerCase()).not.toContain("świetne pytanie");
      expect(cleaned.toLowerCase()).not.toContain("chętnie pomogę");
      expect(cleaned.split(/[.!?]+/).filter((x) => x.trim()).length).toBeLessThanOrEqual(2);
      expect(regs).toContain("triage");
    } finally {
      unsub();
    }

    const cbEngine = new CallbackEngine({ minSimilarityScore: 0.78, cooldownTurns: 6 });
    cbEngine.indexMemories([
      {
        id: "m1",
        text: "czwarty węzeł głosowania zabił budżet OpenRoutera przed wieczorem",
        summary: "czwarty węzeł głosowania zabił budżet OpenRoutera",
      },
    ]);
    const hit1 = cbEngine.findCallback("czwarty węzeł głosowania zabił budżet OpenRoutera", 10);
    expect(hit1).not.toBeNull();
    // Zablokowany przez cooldown (< 6 tur)
    expect(cbEngine.findCallback("czwarty węzeł głosowania zabił budżet OpenRoutera", 12)).toBeNull();
    // Odblokowany po >= 6 turach
    expect(cbEngine.findCallback("czwarty węzeł głosowania zabił budżet OpenRoutera", 16)).not.toBeNull();
  });
});
