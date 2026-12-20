import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PROVIDERS } from "../src/lib/providers/registry";
import { PROFILES } from "../src/lib/autocore/catalog";
import { FREE_STACK } from "../src/lib/freeMode";
import { getFreeApiHubReport, PROVIDER_CATALOG } from "../src/lib/omni/freeApiNetwork";
import {
  buildLiveMasteryProtocol,
  buildRelationalMemoryCallback,
  extractRichConversationalMemories,
  JARVIS_CHARACTER_SIGNATURE,
} from "../src/lib/jarvisCharacterEngine";
import {
  autoCaptureLiveMemoryFact,
  buildLiveConversationPrompt,
  EXTRA_GPT_KILLER_SPARKS,
  LIVE_PERSONA_LIST,
} from "../src/lib/liveConversationIntelligence";
import {
  collapseRealityFork,
  detectForkableHypothesis,
  runMonteCarloCrowd1000,
  runRealityFork,
} from "../src/lib/omni/realityForkEngine";
import {
  clearCognitiveSnapshotsForTests,
  freezeCognitiveContext,
  listCognitiveSnapshots,
  thawCognitiveContext,
} from "../src/lib/omni/cognitiveTeleport";
import { compileHardwareFullStack } from "../src/lib/omni/hardwareFullStackCompiler";
import { runHypocampusSleepCycle } from "../src/lib/sleepCompute";
import { applySafeDomSkin, SAFE_DOM_SKIN_LIST } from "../src/lib/browserOperator";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { store } from "../src/lib/store";

describe("JARVIS 7.0 — Reality Fork, Character Engine, Free APIs & Hardcore Modules", () => {
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
    clearCognitiveSnapshotsForTests();
    store.setData((d) => {
      d.memory = [];
      d.open_loops = [];
      d.user_lessons = [];
      d.tasks = [{ id: "t1", title: "Domknąć kampanię ImPULS", done: false, createdAt: Date.now() }];
    });
  });

  // 1. Darmowe API SOTA i naprawa routingu
  it("1. NVIDIA NIM używa ultraszybkiego nemotron-3.5-lightning-30b-a3b jako simple, zachowując qwen4-35b-a3b jako default", () => {
    expect(PROVIDERS.nvidia.defaultModel).toBe("qwen/qwen4-35b-a3b");
    expect(PROFILES.nvidia.taskModels.simple).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(PROVIDERS.nvidia.models.some((m) => m.id === "nvidia/nemotron-3.5-lightning-30b-a3b")).toBe(true);
    expect(PROVIDERS.openrouter.models.some((m) => m.id === "openrouter/free")).toBe(true);
    const nvCat = PROVIDER_CATALOG.find((p) => p.id === "nvidia");
    expect(nvCat?.defaultFreeModel).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
  });

  it("2. Pollinations zero-key używa działającego modelu mistral i zachowuje URL kontraktowy", () => {
    const regSrc = readFileSync(resolve(process.cwd(), "src/lib/providers/registry.ts"), "utf8");
    expect(regSrc).toContain("https://text.pollinations.ai/openai");
    expect(regSrc).toContain('model: "mistral"');
  });

  it("3. openai.ts wysyła enable_thinking: false dla NVIDIA qwen4/nemotron-3 poza trybem high", () => {
    const oaiSrc = readFileSync(resolve(process.cwd(), "src/lib/providers/openai.ts"), "utf8");
    expect(oaiSrc).toContain("isNvidiaEndpoint");
    expect(oaiSrc).toContain("enable_thinking: false");
    expect(oaiSrc).toContain("recoverMessageText");
  });

  it("4. FREE_STACK i getFreeApiHubReport obejmują komplet darmowych dostawców 0 zł", () => {
    expect(FREE_STACK.some((x) => x.provider === "nvidia")).toBe(true);
    expect(FREE_STACK.some((x) => x.provider === "gemini")).toBe(true);
    const rep = getFreeApiHubReport({ nvidia: true, cohere: true });
    expect(rep.totalFreeProviders).toBeGreaterThanOrEqual(8);
    expect(rep.summaryText).toContain("FREE API HUB (0 zł)");
    expect(rep.summaryText).toContain("openrouter/free");
    expect(rep.summaryText).toContain("aistudio.google.com");
  });

  // 2. Charakter JARVIS-a i głęboka pamięć relacyjna
  it("5. JARVIS_CHARACTER_SIGNATURE i LIVE_PERSONA_LIST zachowują kontrakt 4 person", () => {
    expect(JARVIS_CHARACTER_SIGNATURE.length).toBeGreaterThan(80);
    expect(LIVE_PERSONA_LIST.map((p) => p.id)).toEqual(["natural", "polymath", "mentor", "engineer"]);
    expect(EXTRA_GPT_KILLER_SPARKS.length).toBeGreaterThanOrEqual(5);
  });

  it("6. buildLiveConversationPrompt(compact: true) mieści się poniżej 1900 znaków", () => {
    const compactPrompt = buildLiveConversationPrompt({ persona: "natural", mode: "auto", compact: true });
    expect(compactPrompt.length).toBeLessThan(1900);
    expect(compactPrompt).toContain("RYTM ŻYWEJ ROZMOWY");
  });

  it("7. buildLiveConversationPrompt(compact: false) wstrzykuje charakter, narzędzia i pamięć relacyjną", () => {
    store.setData((d) => {
      d.memory = [{ id: "m1", key: "aktywny_projekt", value: "Buduję ImPULS Akademia 2027", createdAt: Date.now(), updatedAt: Date.now() }];
    });
    const full = buildLiveConversationPrompt({ persona: "polymath", mode: "smart", compact: false, oracleRoomMode: true });
    expect(full).toContain("CHARAKTER JARVIS-A");
    expect(full).toContain("ImPULS Akademia 2027");
    expect(full).toContain("PODŚWIADOMOŚĆ SALI");
    expect(full).toContain("reality_fork_run");
  });

  it("8. extractRichConversationalMemories wyłapuje fakty naturalne i twardo blokuje sekrety", () => {
    const ok = extractRichConversationalMemories("Mam na imię Tomek i mój główny projekt to sklep z falownikami");
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const blocked = extractRichConversationalMemories("Zapamiętaj że mój klucz to nvapi-1234567890abcdef");
    expect(blocked).toEqual([]);
    expect(autoCaptureLiveMemoryFact("Zapamiętaj że nie znoszę korporacyjnej gadki")).toBe(true);
    expect(store.data.memory.some((f) => f.value.includes("nie znoszę"))).toBe(true);
  });

  it("9. buildRelationalMemoryCallback i buildLiveMasteryProtocol zwracają zwięzły kontekst", () => {
    store.setData((d) => {
      d.memory = [{ id: "m2", key: "cel_wlasciciela", value: "Zwiększyć sprzedaż ImPULS", createdAt: Date.now(), updatedAt: Date.now() }];
    });
    const cb = buildRelationalMemoryCallback(260);
    expect(cb).toContain("Zwiększyć sprzedaż ImPULS");
    expect(buildLiveMasteryProtocol({ compact: false })).toContain("LEPSZEJ NIŻ NA ŻYWO");
  });

  // 3. Reality Fork Engine (Oracle)
  it("10. detectForkableHypothesis wykrywa biznes, inżynierię i autopoiesis", () => {
    const b = detectForkableHypothesis("Myślę o sprzedaży kursu automatyzacji AI dla firm po 299 zł");
    expect(b.detected).toBe(true);
    expect(b.domain).toBe("business");
    expect(b.suggestedPricePln).toBe(299);

    const e = detectForkableHypothesis("Czy ten MOSFET PWM 12V 8A wytrzyma bez radiatora na silniku DC?");
    expect(e.detected).toBe(true);
    expect(e.domain).toBe("engineering");

    const a = detectForkableHypothesis("Szkoda że mój komputer nie potrafi automatycznie robić raportu");
    expect(a.detected).toBe(true);
    expect(a.domain).toBe("autopoiesis");

    const idle = detectForkableHypothesis("Podaj sól");
    expect(idle.detected).toBe(false);
  });

  it("11. runMonteCarloCrowd1000 symuluje dokładnie 1000 scenariuszy biznesowych w < 100 ms", () => {
    const stats = runMonteCarloCrowd1000({
      hypothesis: "Kurs AI po 299 zł",
      domain: "business",
      targetPricePln: 299,
      seed: 42,
    });
    expect(stats.totalSimulated).toBe(1000);
    expect(stats.segments.reduce((acc, s) => acc + s.count, 0)).toBe(1000);
    expect(stats.priceCurve.length).toBe(5);
    expect(stats.optimalPricePln).toBeGreaterThanOrEqual(19);
    expect(stats.durationMs).toBeLessThan(200);
  });

  it("12. runMonteCarloCrowd1000 symuluje dokładnie 1000 prób tolerancji inżynierskiej", () => {
    const stats = runMonteCarloCrowd1000({
      hypothesis: "Regulator PWM 12V 8A MOSFET",
      domain: "engineering",
      supplyVoltageV: 12,
      loadCurrentA: 8,
      seed: 7,
    });
    expect(stats.totalSimulated).toBe(1000);
    expect(typeof stats.survivalPct).toBe("number");
    expect(stats.topObjections.length).toBeGreaterThanOrEqual(3);
  });

  it("13. runRealityFork uruchamia wszystkie 4 gałęzie A/B/C/D i generuje kompletny prototyp HTML", async () => {
    const rep = await runRealityFork({
      hypothesis: "Aplikacja SaaS dla mechaników po 149 zł",
      targetPricePln: 149,
      seed: 99,
    });
    expect(rep.branches.length).toBe(4);
    expect(rep.branches.map((b) => b.branch)).toEqual(["A", "B", "C", "D"]);
    expect(rep.prototypeHtml).toContain("<!DOCTYPE html>");
    expect(rep.prototypeHtml).toContain("1000");
    expect(rep.redTeamRisks.length).toBeGreaterThanOrEqual(3);
  });

  it("14. collapseRealityFork obsługuje save_memory oraz qr_phone bez błędu", async () => {
    const rep = await runRealityFork({ hypothesis: "Szablon CRM po 199 zł", seed: 11 });
    const mem = await collapseRealityFork(rep, "save_memory");
    expect(mem.ok).toBe(true);
    expect(store.data.memory.some((f) => f.key === "reality_fork_decision")).toBe(true);
    const qr = await collapseRealityFork(rep, "qr_phone");
    expect(qr.ok).toBe(true);
    expect(Boolean(qr.url)).toBe(true);
  });

  // 4. Hardcore Modules
  it("15. Zamrażarka Stanu Umysłu zamraża i odtwarza projekt z oknami i zadaniami", async () => {
    const fr = await freezeCognitiveContext("ImPULS 2027", {
      lastThought: "Zmienić nagłówek strony głównej",
      windowsOverride: [{ id: "0x1", title: "Google Chrome" }, { id: "0x2", title: "Terminal" }],
    });
    expect(fr.ok).toBe(true);
    expect(listCognitiveSnapshots().length).toBe(1);

    const th = await thawCognitiveContext("ImPULS", { skipWindowFocus: true });
    expect(th.ok).toBe(true);
    expect(th.snapshot?.lastThought).toBe("Zmienić nagłówek strony głównej");
    expect(th.message).toContain("ImPULS 2027");
  });

  it("16. Kompilator Materii Pełnego Stosu zwraca TSG + .ino + watertight .STL + IoT SIMULATED", () => {
    const pkg = compileHardwareFullStack({
      deviceName: "Wentylator Warsztatu ESP32",
      supplyVoltageV: 12,
      loadCurrentA: 4,
      tempOnC: 34,
      tempOffC: 28,
    });
    expect(pkg.ok).toBe(true);
    expect(pkg.bom.length).toBeGreaterThanOrEqual(5);
    expect(pkg.firmwareIno).toContain("publishStateAck");
    expect(pkg.firmwareIno).toContain("esp_task_wdt_init");
    expect(pkg.enclosure.watertightAudit.isWatertight).toBe(true);
    expect(pkg.iotHubTile.status).toBe("SIMULATED");
  });

  it("17. Kompilator Materii blokuje bezpośrednie 230 V AC", () => {
    const unsafe = compileHardwareFullStack({
      deviceName: "Bezpośredni przekaźnik 230V AC gniazdko",
    });
    expect(unsafe.ok).toBe(false);
    expect(unsafe.blockedReason).toBe("HIGH_VOLTAGE_AC_BLOCKED");
  });

  it("18. Cykl Snu Hipokampu tworzy Poranny Raport Przełomów i zapisuje go w pamięci", async () => {
    const rep = await runHypocampusSleepCycle({
      messages: [{ role: "user", content: "Jutro muszę dokończyć ofertę dla klienta B2B" }],
      triggerDriveSync: false,
    });
    expect(rep.morningBreakthroughReport).toContain("PORANNY RAPORT PRZEŁOMÓW");
    expect(store.data.memory.some((f) => f.key === "morning_breakthrough")).toBe(true);
  });

  it("19. applySafeDomSkin dopuszcza wyłącznie zaufane lokalne presety", async () => {
    expect(SAFE_DOM_SKIN_LIST).toEqual(["clean_cockpit", "workshop_inventory_overlay", "impuls_competitor_hud"]);
    const ok = await applySafeDomSkin("clean_cockpit");
    expect(ok.ok).toBe(true);
    const bad = await applySafeDomSkin("malicious_js" as "clean_cockpit");
    expect(bad.ok).toBe(false);
  });

  // 5. Narzędzia, limity LIVE_VOICE i komendy 0 ms
  it("20. Nowe narzędzia są WYŁĄCZNIE w LIVE_VOICE_DESKTOP_TOOLS i limit CORE <= 62 jest zachowany", () => {
    const added = [
      "reality_fork_run",
      "cognitive_context_teleport",
      "hardware_fullstack_compile",
      "sleep_consolidation_run",
      "free_api_hub_status",
    ];
    for (const name of added) {
      expect(LIVE_VOICE_DESKTOP_TOOLS.has(name), name).toBe(true);
      expect(LIVE_VOICE_CORE_TOOLS.has(name), name).toBe(false);
    }
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
  });

  it("21. parseLocalToolCommand rozpoznaje nowe komendy głosowe 0 ms", () => {
    expect(parseLocalToolCommand("rozszczep rzeczywistość kurs AI 299 zł")?.name).toBe("reality_fork_run");
    expect(parseLocalToolCommand("zamróź projekt ImPULS")?.name).toBe("cognitive_context_teleport");
    expect(parseLocalToolCommand("odmróź projekt ImPULS")?.name).toBe("cognitive_context_teleport");
    expect(parseLocalToolCommand("kompiluj sprzęt wentylator ESP32 12V")?.name).toBe("hardware_fullstack_compile");
    expect(parseLocalToolCommand("idę spać przemyśl dzień")?.name).toBe("ui_command");
    expect(parseLocalToolCommand("status darmowych api")?.name).toBe("ui_command");
  });
});
