import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDefaultMicroAppValues,
  buildMicroAppStandaloneHtml,
  computeMicroAppMetrics,
  detectInlineMicroApp,
} from "../src/lib/omni/inlineMicroApps";
import {
  cycleAmbientFocusMode,
  describeAmbientMode,
  getSynapticState,
  playSynapticCue,
  resetSynapticSoundscapeForTests,
  setAmbientFocusMode,
  setSynapticCuesEnabled,
  setSynapticVoiceDucking,
} from "../src/lib/omni/synapticSoundscape";
import { parseRemoteWandEvent } from "../src/lib/omni/remoteWandBridge";
import { playBoardroomDebateAudio, runBoardroomDebate } from "../src/lib/omni/boardroomDebate";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";

const ROOT = path.resolve(__dirname, "..");

function readRel(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

describe("JARVIS 7.0 — Niezawodność i 3 funkcje 'zupełnie innego poziomu'", () => {
  beforeEach(() => {
    resetSynapticSoundscapeForTests();
  });

  it("1. desktop-pilot.cjs ma aliasy okien PL/EN, zdejmuje hidden/shaded i chroni SENSITIVE_WINDOW_RE na X11", () => {
    const src = readRel("electron/desktop-pilot.cjs");
    expect(src).toContain("WINDOW_FOCUS_ALIASES");
    expect(src).toContain("qterminal");
    expect(src).toContain("remove,hidden,shaded");
    expect(src).toContain("windowmap");
    expect(src).toContain("if (SENSITIVE_WINDOW_RE.test(`${hit.title} ${hit.wmClass || \"\"}`))");
  });

  it("2. desktop.ts ma bezpieczny fallback uruchomienia znanego aliasu przy braku otwartego okna", () => {
    const src = readRel("src/lib/desktop.ts");
    expect(src).toContain("SAFE_FOCUS_FALLBACK_LAUNCH");
    expect(src).toContain('r.error === "err:window-not-found"');
    expect(src).toContain("qterminal");
  });

  it("3. Rada Nadzorcza obsługuje żywe wzbogacanie LLM i zachowuje deterministyczny fallback przy błędzie", async () => {
    const sessOk = await runBoardroomDebate({
      topic: "Serwis rowerów elektrycznych w Gdańsku za 249 zł",
      seed: 42,
      aiGenerateTurn: async (speaker) =>
        speaker === "strateg"
          ? "Dla serwisu rowerów w Gdańsku popyt sezonowy bije rekordy od kwietnia do października."
          : "Największe ryzyko w serwisie e-bike to drogie baterie i brak części zamiennych na magazynie.",
    });
    expect(sessOk.aiEnhanced).toBe(true);
    expect(sessOk.turns[0].text).toContain("Gdańsku");
    expect(sessOk.turns[1].text).toContain("baterie");

    const sessFallback = await runBoardroomDebate({
      topic: "Lodziarnia rzemieślnicza w Sopocie",
      seed: 7,
      aiGenerateTurn: async () => {
        throw new Error("boom");
      },
    });
    expect(sessFallback.turns).toHaveLength(6);
    expect(sessFallback.aiEnhanced).toBe(false);
    expect(sessFallback.turns[0].text.length).toBeGreaterThan(20);
  });

  it("4. Zero-Gap Audio Prefetch w playBoardroomDebateAudio wstępnie syntetyzuje kolejne tury", async () => {
    const session = await runBoardroomDebate({ topic: "Kurs automatyzacji AI za 299 zł", seed: 11 });
    const spoken: string[] = [];
    const prefetched: string[] = [];
    const res = await playBoardroomDebateAudio(session, {
      speakImpl: async (text) => {
        spoken.push(text);
      },
      prefetchImpl: async (payload) => {
        prefetched.push(payload.voice);
      },
    });
    expect(res.aborted).toBe(false);
    expect(res.playedTurns).toBe(6);
    expect(res.prefetchedCount).toBe(5); // tury 1..5 wstępnie podgrzane w tle
    expect(spoken).toHaveLength(6);
    expect(prefetched).toHaveLength(5);
  });

  it("5. RAM cache TTS w electron/main.cjs mieści pełne wypowiedzi Rady (limit >= 500 znaków)", () => {
    const src = readRel("electron/main.cjs");
    expect(src).toContain("buf.length > 520_000 || text.length > 560");
  });

  it("6. ExecutionPipelineBar w stanie spoczynku używa kompaktowego paska is-compact-idle", () => {
    const src = readRel("src/components/workspace/ExecutionPipelineBar.tsx");
    expect(src).toContain("is-compact-idle");
    expect(src).toContain("Szczegóły przepływu");
  });

  it("7. Synaptic Soundscape przełącza tryby, obsługuje ducking i nie wywala się w Node bez AudioContext", () => {
    expect(getSynapticState().ambientMode).toBe("off");
    const st1 = cycleAmbientFocusMode();
    expect(st1.ambientMode).toBe("obsidian_40hz");
    expect(describeAmbientMode(st1.ambientMode)).toBe("40 Hz Gamma");

    setSynapticVoiceDucking(true);
    expect(getSynapticState().ducked).toBe(true);
    setSynapticVoiceDucking(false);
    expect(getSynapticState().ducked).toBe(false);

    const st2 = cycleAmbientFocusMode();
    expect(st2.ambientMode).toBe("rain_velvet");
    const st3 = setAmbientFocusMode("deep_space");
    expect(st3.ambientMode).toBe("deep_space");
    expect(setAmbientFocusMode("off").ambientMode).toBe("off");
  });

  it("8. Synaptic Soundscape respektuje wyłączenie mikro-sygnałów UI", () => {
    setSynapticCuesEnabled(false);
    expect(playSynapticCue("boot")).toBe(false);
    expect(getSynapticState().lastCue).toBe("boot");
  });

  it("9. Remote Wand w electron/main.cjs posiada timingSafeEqual, rate-limit oraz Kill-Switch Ctrl+Alt+X", () => {
    const main = readRel("electron/main.cjs");
    expect(main).toContain("jarvis:remote-wand-start");
    expect(main).toContain("jarvis:remote-wand-stop");
    expect(main).toContain("jarvis:remote-wand-status");
    expect(main).toContain("timingSafeEqual");
    expect(main).toContain("moveCountInSec > 35");
    expect(main).toContain("stageCountInSec > 2");
    expect(main).toContain("remoteWandSession = null;");
  });

  it("10. parseRemoteWandEvent waliduje akcje i ucina nadmiarowy tekst tematu", () => {
    expect(parseRemoteWandEvent({ action: "hack_system" })).toBeNull();
    const ok = parseRemoteWandEvent({
      action: "stage_boardroom",
      topic: "  " + "A".repeat(300),
      eventsCount: 4.9,
    });
    expect(ok).not.toBeNull();
    expect(ok!.action).toBe("stage_boardroom");
    expect(ok!.topic!.length).toBe(240);
    expect(ok!.eventsCount).toBe(5);
  });

  it("11. InlineMicroApps wykrywa kalkulator MOSFET / PWM i wyciąga parametry V/A", () => {
    const spec = detectInlineMicroApp("Ten sterownik MOSFET PWM pracuje na 24 V i obciążeniu 12 A z niskim Rds(on) 15 mΩ.");
    expect(spec).not.toBeNull();
    expect(spec!.kind).toBe("elec_pwm");
    const vals = buildDefaultMicroAppValues(spec!);
    expect(vals.voltage).toBe(24);
    expect(vals.current).toBe(12);
    expect(vals.rds).toBe(15);
    const out = computeMicroAppMetrics(spec!, vals);
    expect(out.metrics[0].value).toContain("288.0 W");
    expect(out.note).toContain("radiator");
  });

  it("12. InlineMicroApps wykrywa kalkulator Druku 3D", () => {
    const spec = detectInlineMicroApp("Obudowa na drukarkę 3D Anycubic Chiron z PETG waży około 180 g i drukuje się 8 h.");
    expect(spec).not.toBeNull();
    expect(spec!.kind).toBe("print_3d");
    const vals = buildDefaultMicroAppValues(spec!);
    expect(vals.grams).toBe(180);
    expect(vals.hours).toBe(8);
    const out = computeMicroAppMetrics(spec!, vals);
    expect(out.metrics).toHaveLength(4);
  });

  it("13. InlineMicroApps wykrywa kalkulator ROI oraz Marży/BEP", () => {
    const roi = detectInlineMicroApp("Taka inwestycja 8000 zł powinna przynieść dobry zwrot z inwestycji ROI w pierwszym roku.");
    expect(roi?.kind).toBe("finance_roi");
    const biz = detectInlineMicroApp("Oferta kursu AI w cenie 299 zł daje świetną marżę przy konwersji 4,5% na 1000 klientów.");
    expect(biz?.kind).toBe("biz_margin");
    const vals = buildDefaultMicroAppValues(biz!);
    expect(vals.price).toBe(299);
    expect(vals.conv).toBe(4.5);
  });

  it("14. InlineMicroApps ignoruje krótkie / niezwiązane odpowiedzi i bezpiecznie escapuje HTML", () => {
    expect(detectInlineMicroApp("Cześć! W czym mogę dzisiaj pomóc?")).toBeNull();
    const spec = detectInlineMicroApp("Test oferty i marży 199 zł dla 1000 klientów z dobrą konwersją 5%.");
    expect(spec).not.toBeNull();
    const html = buildMicroAppStandaloneHtml({ ...spec!, title: '<script>alert("xss")</script>' }, buildDefaultMicroAppValues(spec!));
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  it("15. Kontrakt ES2019 safe dla wszystkich nowych plików w src/ (zero lookbehind, \\p{...}, replaceAll, .at())", () => {
    const files = [
      "src/lib/omni/synapticSoundscape.ts",
      "src/lib/omni/remoteWandBridge.ts",
      "src/lib/omni/inlineMicroApps.ts",
      "src/components/InlineMicroAppWidget.tsx",
      "src/lib/omni/boardroomDebate.ts",
      "src/components/workspace/WorkspaceStatusBar.tsx",
    ];
    for (const rel of files) {
      const text = readRel(rel);
      expect(text, rel).not.toMatch(/\(\?<=|\(\?<!/);
      expect(text, rel).not.toMatch(/\\p\{/);
      expect(text, rel).not.toContain(".replaceAll(");
      expect(text, rel).not.toMatch(/\.at\(/);
    }
  });

  it("16. ambient_soundscape_control jest w LIVE_VOICE_DESKTOP_TOOLS z RISK='write', a CORE <= 62", () => {
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("ambient_soundscape_control")).toBe(true);
    expect(riskOf("ambient_soundscape_control")).toBe("write");
  });

  it("17. Voice Auto-Ducking jest podpięty w speak() oraz stopSpeaking()", () => {
    const v = readRel("src/lib/voice.ts");
    expect(v).toContain("setSynapticVoiceDucking(true)");
    expect(v).toContain("setSynapticVoiceDucking(false)");
  });

  it("18. zero backdrop-filter: blur w zmodyfikowanym CSS (ochrona Intel HD 2500)", () => {
    const css = readRel("src/styles/adaptiveCommandCenter.css");
    expect(css).not.toMatch(/backdrop-filter\s*:\s*blur/i);
  });
});

vi.restoreAllMocks();
