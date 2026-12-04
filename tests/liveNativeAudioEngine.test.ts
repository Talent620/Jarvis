// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildLiveRealtimeInputConfig,
  liveTurnFinalizeDelayMs,
  LiveSession,
  LIVE_MODEL_NATIVE,
  pickLiveEngine,
} from "../src/lib/liveVoice";
import {
  geminiLiveModelLabel,
  getCachedGeminiLiveModels,
  parseGeminiLiveModels,
  pickGeminiLiveModels,
  resolveGeminiLiveModels,
} from "../src/lib/geminiCapabilities";
import { analyzePolishTurnCompleteness } from "../src/lib/liveVoicePro";
import { isCoolingDown, keyList } from "../src/lib/keys";
import { store } from "../src/lib/store";

const FAKE_KEY = "AIzaTestFakeKeyLive000";

class MockWs {
  static OPEN = 1;
  static all: MockWs[] = [];
  readyState = 1;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  constructor(public url: string) {
    MockWs.all.push(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  emit(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) } as MessageEvent);
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ORIG_GEMINI_KEYS = store.settings.keys.gemini;
const ORIG_STUDIO_KEYS = store.settings.studioKeys;

beforeEach(() => {
  MockWs.all = [];
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  store.setSettings({
    keys: { ...store.settings.keys, gemini: ORIG_GEMINI_KEYS },
    studioKeys: ORIG_STUDIO_KEYS,
  });
});

describe("pickLiveEngine — Gemini Native Audio jako główna ścieżka rozmowy", () => {
  it("z kluczem Gemini wybiera natywne audio niezależnie od mózgu czatu (Colab/Modal)", () => {
    expect(pickLiveEngine({ geminiKey: FAKE_KEY })).toBe("gemini");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, preference: "auto", liveAccess: "confirmed" })).toBe("gemini");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, liveAccess: "unknown" })).toBe("gemini");
  });
  it("bez klucza, przy potwierdzonym braku dostępu lub w trybie bez filtrów → pętla STT→mózg→TTS", () => {
    expect(pickLiveEngine({ geminiKey: "" })).toBe("loop");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, liveAccess: "none" })).toBe("loop");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, unfiltered: true })).toBe("loop");
  });
  it("jawny wybór użytkownika ma pierwszeństwo", () => {
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, preference: "loop" })).toBe("loop");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, preference: "jarvis-live" })).toBe("jarvis-live");
    expect(pickLiveEngine({ geminiKey: FAKE_KEY, preference: "gemini", unfiltered: true })).toBe("gemini");
    expect(pickLiveEngine({ geminiKey: "", preference: "gemini" })).toBe("loop");
  });
});

describe("Modele Gemini Live — potwierdzony dostęp i odporność na wycofanie snapshotów", () => {
  const RAW = {
    models: [
      { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash-native-audio-preview-12-2025", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-2.5-flash-native-audio-latest", supportedGenerationMethods: ["bidiGenerateContent", "countTokens"] },
      { name: "models/gemini-3.8-live", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-3.8-live-extended-thinking", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-4-live", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-4-live-translate", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-3.5-transcribe-live", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-robotics-er-2-streaming-preview", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["bidiGenerateContent", "generateContent"] },
    ],
  };

  it("model bidi bez „live” w nazwie też potwierdza dostęp (brak fałszywego „none”)", () => {
    const live = parseGeminiLiveModels({ models: [{ name: "models/gemini-2.0-flash-exp", supportedGenerationMethods: ["bidiGenerateContent"] }] });
    expect(live).toEqual(["models/gemini-2.0-flash-exp"]);
  });

  it("filtruje tylko konwersacyjne modele bidiGenerateContent (bez translate/transcribe/robotics/extended-thinking) i stawia najnowszy na czele", () => {
    const live = parseGeminiLiveModels(RAW);
    expect(live).toEqual([
      "models/gemini-4-live",
      "models/gemini-3.8-live",
      "models/gemini-2.5-flash-native-audio-latest",
      "models/gemini-2.5-flash-native-audio-preview-12-2025",
    ]);
    const picked = pickGeminiLiveModels(live, "confirmed");
    expect(picked.primary).toBe("models/gemini-4-live");
    expect(picked.fallback).toBe("models/gemini-3.8-live");
  });

  it("pusta lista → domyślne modele (zgodne ze stałymi LiveSession)", () => {
    const picked = pickGeminiLiveModels([], "unknown");
    expect(picked.primary).toBe(LIVE_MODEL_NATIVE);
  });

  it("resolveGeminiLiveModels: klucz tylko w nagłówku, wynik w cache bez klucza, 403 → none, sieć → cache", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const okFetch = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(RAW), { status: 200 });
    };
    const now = 1_000_000;
    const res = await resolveGeminiLiveModels(FAKE_KEY, okFetch, now);
    expect(res.access).toBe("confirmed");
    expect(res.primary).toBe("models/gemini-4-live");
    expect(res.fallback).toBe("models/gemini-3.8-live");
    expect(calls[0].url).not.toContain(FAKE_KEY);
    expect((calls[0].init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(FAKE_KEY);
    expect(JSON.stringify(localStorage)).not.toContain(FAKE_KEY);
    expect(getCachedGeminiLiveModels(FAKE_KEY, now + 1000).access).toBe("confirmed");
    expect(getCachedGeminiLiveModels("inny-klucz", now + 1000).access).toBe("unknown");

    const offline = await resolveGeminiLiveModels(FAKE_KEY, async () => { throw new Error("offline"); }, now + 2000);
    expect(offline.access).toBe("confirmed");

    const denied = await resolveGeminiLiveModels(FAKE_KEY, async () => new Response("{}", { status: 403 }), now + 3000);
    expect(denied.access).toBe("none");
    expect(getCachedGeminiLiveModels(FAKE_KEY, now + 4000).access).toBe("none");
  });

  it("etykieta modelu do napisów", () => {
    expect(geminiLiveModelLabel("models/gemini-4-live")).toBe("Gemini 4 Live");
    expect(geminiLiveModelLabel("models/gemini-3.8-live")).toBe("Gemini 3.8 Live");
    expect(geminiLiveModelLabel("models/gemini-3.1-flash-live-preview")).toBe("Gemini 3.1 Flash Live");
    expect(geminiLiveModelLabel("models/gemini-2.5-flash-native-audio-latest")).toBe("Gemini 2.5 Native Audio");
  });
});

describe("Zarządzanie turą (Smart Turn / hybrid VAD)", () => {
  it("serwerowy VAD per tempo: szybki reaguje szybko, spokojny czeka dłużej", () => {
    const fast = buildLiveRealtimeInputConfig("fast").automaticActivityDetection as Record<string, unknown>;
    const bal = buildLiveRealtimeInputConfig(undefined).automaticActivityDetection as Record<string, unknown>;
    const pat = buildLiveRealtimeInputConfig("patient").automaticActivityDetection as Record<string, unknown>;
    expect(fast.silenceDurationMs).toBe(450);
    expect(bal.silenceDurationMs).toBe(700);
    expect(pat.silenceDurationMs).toBe(1100);
    expect(pat.endOfSpeechSensitivity).toBe("END_SENSITIVITY_LOW");
  });

  it("klient domyka turę wcześniej tylko przy semantycznie domkniętej wypowiedzi", () => {
    expect(liveTurnFinalizeDelayMs("balanced", analyzePolishTurnCompleteness("Jaka jest pogoda w Krakowie?"))).toBe(300);
    expect(liveTurnFinalizeDelayMs("fast", analyzePolishTurnCompleteness("Jaka jest pogoda w Krakowie?"))).toBe(200);
    expect(liveTurnFinalizeDelayMs("balanced", analyzePolishTurnCompleteness("myślę, że"))).toBeNull();
    expect(liveTurnFinalizeDelayMs("patient", analyzePolishTurnCompleteness("Dzięki."))).toBeNull();
    expect(liveTurnFinalizeDelayMs("balanced", null)).toBeNull();
    // Transkrypcja bez interpunkcji („default_complete”, 0.72) NIE jest domykana przez klienta — czeka serwerowy VAD.
    expect(liveTurnFinalizeDelayMs("fast", analyzePolishTurnCompleteness("powiedz mi jaka jest pogoda"))).toBeNull();
  });

  it("LiveSession wysyła audioStreamEnd po krótkiej ciszy dla pełnego pytania, a nie dla urwanej myśli", async () => {
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);
    const session = new LiveSession(FAKE_KEY, "sys", () => {}, undefined, [], undefined, "Charon", LIVE_MODEL_NATIVE, true,
      undefined, undefined, { pacing: "balanced", turnDetector: analyzePolishTurnCompleteness });
    await session.start();
    await wait(10);
    const ws = MockWs.all[0];
    const s = session as unknown as { userTurnText: string; trackTurn: (rms: number, ms: number) => void };
    const streamEnds = () => ws.sent.filter((m) => m.includes("audioStreamEnd")).length;

    s.userTurnText = "myślę, że";
    for (let i = 0; i < 10; i++) s.trackTurn(0.05, 42);
    for (let i = 0; i < 20; i++) s.trackTurn(0.001, 42);
    expect(streamEnds()).toBe(0);

    s.userTurnText = "powiedz mi jaka jest"; // bez interpunkcji — ryzyko ucięcia myśli
    for (let i = 0; i < 10; i++) s.trackTurn(0.05, 42);
    for (let i = 0; i < 20; i++) s.trackTurn(0.001, 42);
    expect(streamEnds()).toBe(0);

    s.userTurnText = "Jaka jest pogoda w Krakowie?";
    for (let i = 0; i < 10; i++) s.trackTurn(0.05, 42);
    for (let i = 0; i < 6; i++) s.trackTurn(0.001, 42); // ~252 ms — jeszcze za wcześnie
    expect(streamEnds()).toBe(0);
    for (let i = 0; i < 3; i++) s.trackTurn(0.001, 42); // > 300 ms
    expect(streamEnds()).toBe(1);
    for (let i = 0; i < 10; i++) s.trackTurn(0.001, 42); // bez duplikatów w tej samej turze
    expect(streamEnds()).toBe(1);
    session.stop();
  });
});

describe("LiveSession — setup i przezroczyste wznawianie sesji", () => {
  it("setup zawiera VAD, kompresję kontekstu i wznawianie; safeConfig to minimalny zgodny wariant", () => {
    const full = new LiveSession(FAKE_KEY, "sys", () => {}, undefined, [], undefined, "Puck", LIVE_MODEL_NATIVE, true,
      undefined, undefined, { pacing: "fast" });
    const p = full.buildSetupPayload().setup as Record<string, any>;
    expect(p.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBe(450);
    expect(p.contextWindowCompression).toEqual({ slidingWindow: {} });
    expect(p.sessionResumption).toEqual({});
    expect(p.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Puck");

    const safe = new LiveSession(FAKE_KEY, "sys", () => {}, undefined, [], undefined, "Puck", LIVE_MODEL_NATIVE, false,
      undefined, undefined, { safeConfig: true });
    const q = safe.buildSetupPayload().setup as Record<string, any>;
    expect(q.realtimeInputConfig).toBeUndefined();
    expect(q.contextWindowCompression).toBeUndefined();
    expect(q.sessionResumption).toBeUndefined();
  });

  it("zerwanie WS w trakcie rozmowy → nowe połączenie z uchwytem wznowienia, bez stanu błędu", async () => {
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);
    const states: string[] = [];
    const session = new LiveSession(FAKE_KEY, "sys", (st, d) => states.push(`${st}:${d ?? ""}`), undefined, [], undefined,
      "Charon", LIVE_MODEL_NATIVE, true);
    (session as unknown as { stream: unknown }).stream = {}; // mikrofon „już działa” — test nie dotyka getUserMedia
    await session.start();
    await wait(10);
    const first = MockWs.all[0];
    first.emit({ setupComplete: {} });
    await wait(5);
    first.emit({ sessionResumptionUpdate: { newHandle: "uchwyt-1", resumable: true } });
    await wait(5);
    first.onclose?.({ code: 1006, reason: "" } as CloseEvent);
    await wait(250);
    expect(MockWs.all.length).toBe(2);
    expect(states.some((x) => x.startsWith("connecting:Wznawiam"))).toBe(true);
    expect(states.some((x) => x.startsWith("error"))).toBe(false);
    await wait(10);
    const second = MockWs.all[1];
    const setup = JSON.parse(second.sent[0]).setup;
    expect(setup.sessionResumption).toEqual({ handle: "uchwyt-1" });
    second.emit({ setupComplete: {} });
    await wait(5);
    expect(states[states.length - 1]).toBe("listening:");
    session.stop();
  });

  it("goAway w ciszy → proaktywne wznowienie; odrzucenie przed setupComplete przy pierwszym połączeniu → błąd (fallback modelu)", async () => {
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);
    const states: string[] = [];
    const session = new LiveSession(FAKE_KEY, "sys", (st) => states.push(st), undefined, [], undefined, "Charon", LIVE_MODEL_NATIVE, true);
    (session as unknown as { stream: unknown }).stream = {};
    await session.start();
    await wait(10);
    MockWs.all[0].emit({ setupComplete: {} });
    await wait(5);
    MockWs.all[0].emit({ goAway: { timeLeft: "50s" } });
    await wait(250);
    expect(MockWs.all.length).toBe(2);
    expect(MockWs.all[0].closed).toBe(true);
    session.stop();

    // goAway w trakcie mowy → czekamy aż audio wybrzmi (bez ucinania JARVIS-a w pół zdania)
    const s3 = new LiveSession(FAKE_KEY, "sys", () => {}, undefined, [], undefined, "Charon", LIVE_MODEL_NATIVE, true);
    (s3 as unknown as { stream: unknown }).stream = {};
    await s3.start();
    await wait(10);
    const before = MockWs.all.length;
    const w3 = MockWs.all[before - 1];
    w3.emit({ setupComplete: {} });
    await wait(5);
    const internals = s3 as unknown as { sources: unknown[]; maybeResumeAfterGoAway: () => void };
    internals.sources = [{}];
    w3.emit({ goAway: { timeLeft: "50s" } });
    await wait(50);
    expect(MockWs.all.length).toBe(before);
    internals.sources = [];
    internals.maybeResumeAfterGoAway();
    await wait(50);
    expect(MockWs.all.length).toBe(before + 1);
    s3.stop();

    const states2: string[] = [];
    const s2 = new LiveSession(FAKE_KEY, "sys", (st) => states2.push(st), undefined, [], undefined, "Charon", LIVE_MODEL_NATIVE, true);
    await s2.start();
    await wait(10);
    const lastIdx = MockWs.all.length - 1;
    MockWs.all[lastIdx].onclose?.({ code: 1007, reason: "Invalid argument" } as CloseEvent);
    await wait(250);
    expect(MockWs.all.length).toBe(lastIdx + 1);
    expect(states2[states2.length - 1]).toBe("error");
  });

  it("emituje ttfaMs przez onMetrics przy pierwszej ramce audio i chłodzi odrzucony klucz Gemini", async () => {
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);
    const metrics: Array<{ ttfaMs?: number; model: string }> = [];
    const metricKey = "AIzaTestMetricKey0001";
    const s = new LiveSession(
      metricKey,
      "sys",
      () => {},
      undefined,
      [],
      undefined,
      "Charon",
      "models/gemini-4-live",
      true,
      undefined,
      undefined,
      { onMetrics: (m) => metrics.push(m) },
    );
    (s as unknown as { stream: unknown }).stream = {};
    await s.start();
    await wait(10);
    const ws = MockWs.all[MockWs.all.length - 1];
    ws.emit({ setupComplete: {} });
    await wait(5);
    s.sendText("Cześć");
    await wait(15);
    // 4 bajty zerowego PCM16 w base64
    ws.emit({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAAAA==" } }] } } });
    expect(metrics.length).toBe(1);
    expect(metrics[0].model).toBe("models/gemini-4-live");
    expect(metrics[0].ttfaMs).toBeGreaterThanOrEqual(40);
    s.stop();

    const failKey = "AIzaTestCooldown0001";
    expect(isCoolingDown("gemini", failKey)).toBe(false);
    const sFail = new LiveSession(failKey, "sys", () => {}, undefined, [], undefined, "Charon", "models/gemini-4-live", true);
    await sFail.start();
    await wait(10);
    const wsFail = MockWs.all[MockWs.all.length - 1];
    wsFail.onclose?.({ code: 1008, reason: "quota exceeded" } as CloseEvent);
    await wait(10);
    expect(isCoolingDown("gemini", failKey)).toBe(true);
  });
});

describe("keyList('gemini') — automatyczny fallback na klucze AIza* ze Studio", () => {
  it("dołącza klucze AIza* z studioKeys bez duplikatów i ignoruje nie-AIza tokeny", () => {
    store.setSettings({
      keys: { ...store.settings.keys, gemini: "AIzaMainKey0001" },
      studioKeys: "AIzaMainKey0001\nAIzaStudioKey0002\ninny_token_bez_aiza",
    });
    expect(keyList("gemini")).toEqual(["AIzaMainKey0001", "AIzaStudioKey0002"]);

    store.setSettings({
      keys: { ...store.settings.keys, gemini: "" },
      studioKeys: "AIzaStudioOnly0003",
    });
    expect(keyList("gemini")).toEqual(["AIzaStudioOnly0003"]);
  });
});

describe("sanitizeLiveToolSchemas (1007: Unknown name additionalProperties)", () => {
  it("usuwa pola spoza podzbioru OpenAPI rekurencyjnie i zostawia resztę", async () => {
    const { sanitizeLiveToolSchemas } = await import("../src/lib/liveVoice");
    const out = sanitizeLiveToolSchemas([
      {
        name: "t",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: { a: { type: "object", additionalProperties: true, properties: { b: { type: "string", default: "x" } } } },
          required: ["a"],
        },
      },
    ]);
    const s = JSON.stringify(out);
    expect(s).not.toContain("additionalProperties");
    expect(s).not.toContain("default");
    expect(s).toContain('"required":["a"]');
  });
});
