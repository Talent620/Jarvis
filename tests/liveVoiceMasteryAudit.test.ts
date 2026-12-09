// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_KNOWLEDGE, KNOWLEDGE, matchVoiceKnowledge, retrieveKnowledgeItems } from "../src/lib/knowledge";
import { buildDeepThinkingBlock, buildVoiceEpistemicCue } from "../src/lib/deepThinking";
import {
  buildLiveConversationPrompt,
  LIVE_PERSONA_LIST,
  LiveSentenceStreamChunker,
} from "../src/lib/liveConversationIntelligence";
import { LIVE_MODEL_NATIVE, LiveSession, selectLiveVoiceTools } from "../src/lib/liveVoice";
import { detectLiveVoiceIntent } from "../src/lib/liveVoicePro";
import { riskOf } from "../src/lib/permissions";
import { toolDefs } from "../src/lib/tools";
import { StreamingTtsQueue } from "../src/lib/streamingTts";
import { PROVIDERS, emptyKeys } from "../src/lib/providers/registry";
import { store } from "../src/lib/store";
import { connectColabFromInput } from "../src/lib/colabConnect";
import { setColabLiveSnapshot } from "../src/lib/colabTelemetry";
import { askJarvis } from "../src/lib/brain";
import { resetHealth } from "../src/lib/autocore/health";
import { resetBudget } from "../src/lib/autocore/budget";

const origProviderImpls = Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, v.impl]));
const initialSettingsSnapshot = { ...store.settings, keys: { ...store.settings.keys } };

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [k, impl] of Object.entries(origProviderImpls)) {
    PROVIDERS[k as keyof typeof PROVIDERS].impl = impl;
  }
  store.setSettings({
    ...initialSettingsSnapshot,
    keys: { ...initialSettingsSnapshot.keys },
  });
  setColabLiveSnapshot({ configured: false, state: "disconnected", tokensPerSec: undefined });
  resetHealth();
  resetBudget();
});

describe("Audyt Live Voice — baza wiedzy 130+ modeli i wskazówka epistemiczna głosu", () => {
  it("zachowuje 66 rdzeniowych modeli KNOWLEDGE i rozszerza ALL_KNOWLEDGE do >= 130 unikalnych wpisów bez regresji top-1", () => {
    expect(KNOWLEDGE).toHaveLength(66);
    expect(ALL_KNOWLEDGE.length).toBeGreaterThanOrEqual(130);
    expect(new Set(ALL_KNOWLEDGE.map((k) => k.title)).size).toBe(ALL_KNOWLEDGE.length);

    // Kanoniczne zapytania nie mogą utracić miejsca #1
    expect(retrieveKnowledgeItems("Płot Chestertona", 3)[0]?.title).toBe("Płot Chestertona");
    expect(retrieveKnowledgeItems("Błędy poznawcze", 3)[0]?.title).toBe("Błędy poznawcze");
    expect(retrieveKnowledgeItems("Prawo Little'a ograniczanie WIP", 3)[0]?.title).toContain("Little");
    expect(retrieveKnowledgeItems("metryki KPI w firmie", 3)[0]?.title).toContain("Goodharta");
    expect(retrieveKnowledgeItems("ergonomia UX API", 3)[0]?.title).toContain("zaskoczenia");

    // Nowe obszary polimatyczne trafiają czysto
    expect(retrieveKnowledgeItems("Empatia taktyczna w negocjacjach", 3)[0]?.title).toContain("Empatia taktyczna");
    expect(retrieveKnowledgeItems("kondensator 100 nF odsprzęganie zasilania PCB", 3)[0]?.title).toContain("Odsprzęganie");
    expect(retrieveKnowledgeItems("percentyle latencji p95 p99 głos", 3)[0]?.title).toContain("Percentyle");

    const voiceTip = matchVoiceKnowledge("strategia sztangi i asymetria ryzyka", 480);
    expect(voiceTip).toContain("Wskazówka wiedzy");
    expect(voiceTip.length).toBeLessThanOrEqual(480);
  });

  it("buildVoiceEpistemicCue daje taktykę i wykrywa pułapki w <= 240 znakach, gdy buildDeepThinkingBlock(voiceMode=true) pozostaje pusty", () => {
    const q = "Czy lepiej zostać czy rzucić ten projekt, skoro już tyle czasu włożyłem?";
    expect(buildDeepThinkingBlock(q, { voiceMode: true })).toBe("");

    const cue = buildVoiceEpistemicCue(q, 240);
    expect(cue.length).toBeGreaterThan(20);
    expect(cue.length).toBeLessThanOrEqual(240);
    expect(cue).toMatch(/Architekt Trudnych Decyzji|kosztu utopionego|dychotomii/i);

    expect(buildVoiceEpistemicCue("Cześć jak leci?", 240)).toBe("");
  });
});

describe("Audyt Live Voice — wczesne cięcie pierwszej klauzuli, charakter i kurator narzędzi WS", () => {
  it("LiveSentenceStreamChunker przyspiesza 1. chunk na przecinku/pauzie i chroni ułamki 3.3 V między tokenami", () => {
    const c = new LiveSentenceStreamChunker({ firstChunkMaxChars: 48, firstClauseMinChars: 20, maxChunkChars: 210 });
    const early = c.push("Rozłóżmy ten pomysł na czynniki pierwsze, a potem dobierzemy narzędzia");
    expect(early).toEqual(["Rozłóżmy ten pomysł na czynniki pierwsze,"]);
    expect(early[0].length).toBeLessThanOrEqual(48);

    // Kropka po cyfrze na końcu paczki tokenów (np. "3.") NIE może rozerwać liczby dziesiętnej przed nadejściem "3 V"
    const cDec = new LiveSentenceStreamChunker();
    expect(cDec.push("Ustaw napięcie na 3.")).toEqual([]);
    const fullDec = cDec.push("3 V na pinie PA1. ");
    expect(fullDec).toEqual(["Ustaw napięcie na 3.3 V na pinie PA1."]);
  });

  it("buildLiveConversationPrompt wstrzykuje charakter, brak korpo-wstępów i taktykę pytania w limicie kompaktowym", () => {
    expect(LIVE_PERSONA_LIST.map((p) => p.id)).toEqual(["natural", "polymath", "mentor", "engineer"]);
    const p = buildLiveConversationPrompt({
      persona: "natural",
      mode: "smart",
      compact: true,
      userQuery: "Jak negocjować wyższą stawkę w kontrakcie B2B?",
    });
    expect(p).toContain("ZERO markdownu");
    expect(p).toContain("ZERO korporacyjnych wstępów");
    expect(p).toContain("TAKTYKA ODPOWIEDZI");
    expect(p.length).toBeLessThan(1900);
  });

  // Limit 60 → 62: dodano jedno narzędzie głosowe (sync_google_keys) bez usuwania istniejących.
  it("selectLiveVoiceTools tnie deklaracje Gemini Live WS ze 163 do kuratorowanego rdzenia bez desktopowych śmieci na telefonie", () => {
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: false });
    const names = mobileTools.map((t) => t.name);
    expect(mobileTools.length).toBeGreaterThanOrEqual(30);
    expect(mobileTools.length).toBeLessThanOrEqual(62);
    expect(mobileTools.length).toBeLessThan(toolDefs.length);

    expect(names).toContain("android_read_sms");
    expect(names).toContain("android_volume");
    expect(names).toContain("android_flashlight");
    expect(names).toContain("gdrive_list");
    expect(names).toContain("update_jarvis_settings");
    expect(names).toContain("send_sms");
    expect(names).not.toContain("desktop_click");
    expect(names).not.toContain("salesos_sync");

    const deskTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: true });
    const deskNames = deskTools.map((t) => t.name);
    expect(deskNames).toContain("desktop_omni_task");
    expect(deskNames).toEqual(
      expect.arrayContaining([
        "desktop_cursor_move",
        "desktop_mouse_action",
        "desktop_scroll",
        "desktop_drag",
        "desktop_windows_list",
        "desktop_window_focus",
        "desktop_visual_locate",
        "desktop_visual_act",
        "desktop_ui_tree",
        "desktop_foveated_inspect",
        "desktop_diagnose",
      ]),
    );
    expect(deskNames.some((n) => n.startsWith("android_"))).toBe(false);
    expect(deskTools.length).toBeLessThan(toolDefs.length);
  });

  it("LiveSession obsługuje interrupt(), updateLiveDirective() i onTurnComplete przez WebSocket", async () => {
    const sent: string[] = [];
    const states: string[] = [];
    let lastWs: any = null;
    class MockWs {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      constructor(public url: string) {
        lastWs = this;
        setTimeout(() => this.onopen?.(), 0);
      }
      send(data: string) {
        sent.push(data);
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);

    const onTurnComplete = vi.fn();
    const session = new LiveSession(
      "AIzaFakeLiveKey",
      "Test system",
      (s) => states.push(s),
      undefined,
      [],
      undefined,
      "Charon",
      LIVE_MODEL_NATIVE,
      false,
      undefined,
      onTurnComplete,
    );
    await session.start();
    await new Promise((r) => setTimeout(r, 15));

    session.updateLiveDirective("TRYB POLIMATY");
    expect(sent.length).toBe(2);
    const dirPayload = JSON.parse(sent[1]);
    expect(dirPayload.clientContent.turnComplete).toBe(false);
    expect(dirPayload.clientContent.turns[0].parts[0].text).toContain("TRYB POLIMATY");

    await lastWs.onmessage?.({ data: JSON.stringify({ serverContent: { turnComplete: true } }) } as MessageEvent);
    expect(onTurnComplete).toHaveBeenCalledTimes(1);

    session.interrupt();
    expect(states[states.length - 1]).toBe("listening");
  });
});

describe("Audyt Live Voice — 6 nowych autonomicznych refleksów głosowych (0 ms, brak fałszywych trafień)", () => {
  it("rozpoznaje latarkę, odczyt SMS, otwarcie aplikacji, wyszukiwanie w telefonie, rollback i szybkie zadanie", () => {
    expect(detectLiveVoiceIntent("Włącz latarkę")).toMatchObject({ type: "flashlight_control", on: true });
    expect(detectLiveVoiceIntent("Zgaś latarkę proszę")).toMatchObject({ type: "flashlight_control", on: false });
    expect(detectLiveVoiceIntent("Przeczytaj ostatniego smsa")).toMatchObject({ type: "read_sms_now" });
    expect(detectLiveVoiceIntent("Sprawdź smsy od Anny")).toMatchObject({ type: "read_sms_now", query: "Anny" });
    expect(detectLiveVoiceIntent("Otwórz aplikację YouTube")).toMatchObject({ type: "open_app_now", appName: "YouTube" });
    expect(detectLiveVoiceIntent("Wyszukaj w telefonie pogodę w Gdańsku")).toMatchObject({
      type: "phone_search_now",
      query: "pogodę w Gdańsku",
    });
    expect(detectLiveVoiceIntent("Cofnij ostatnią zmianę ustawień")).toMatchObject({ type: "rollback_settings" });
    expect(detectLiveVoiceIntent("Dodaj zadanie: kupić kondensatory 100nF")).toMatchObject({
      type: "quick_task_add",
      title: "kupić kondensatory 100nF",
    });
  });

  it("nie wywołuje fałszywych alarmów dla normalnych pytań o te funkcje", () => {
    expect(detectLiveVoiceIntent("Czy latarka w telefonie mocno zużywa baterię?")).toBeNull();
    expect(detectLiveVoiceIntent("Jak działa protokół SMS w sieci GSM?")).toBeNull();
    expect(detectLiveVoiceIntent("Otwórz ze mną trudny temat budżetu na kolejny kwartał")).toBeNull();
  });
});

describe("Audyt naprawczy — bezbłędny fallback TTS oraz brak 37,5 s zastoju na Colab Qwen3-14B", () => {
  it("StreamingTtsQueue.speak zwraca false gdy pierwszy chunk nie zagra (autoplay/WebView), odblokowując NativeTTS fallback", async () => {
    const q = new StreamingTtsQueue();
    const okFirstFail = await q.speak(
      "Pierwsze zdanie.",
      async (s) => new Blob([s], { type: "audio/mpeg" }),
      async () => false,
    );
    expect(okFirstFail).toBe(false);

    // Ale przerwanie ręczne / barge-in nadal zwraca true
    const okAborted = await q.speak(
      "Zdanie pierwsze.",
      async (s) => new Blob([s], { type: "audio/mpeg" }),
      async () => {
        q.cancel();
        return false;
      },
    );
    expect(okAborted).toBe(true);
  });

  it("askModal wstrzykuje /no_think, max_tokens=384 oraz enable_thinking=false dla mlabonne/Qwen3-14B-abliterated w trybie głosowym", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        capturedBody = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({ choices: [{ message: { role: "assistant", content: "Cześć!" }, finish_reason: "stop" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    store.setSettings({
      modalUrl: "https://demo-fast.trycloudflare.com/v1",
      keys: { ...emptyKeys, modal: "tok_colab_only" },
      ollamaNoThink: true,
    });

    const reply = await PROVIDERS.modal.impl({
      system: "Jesteś JARVIS",
      history: [{ role: "user", content: "Alo." }],
      apiKey: "tok_colab_only",
      model: "mlabonne/Qwen3-14B-abliterated",
      webSearch: false,
      tools: [],
      reasoningProfile: "minimal",
    });

    expect(reply.text).toBe("Cześć!");
    expect(capturedBody).not.toBeNull();
    const msgs = capturedBody!.messages as Array<{ role: string; content: string }>;
    expect(msgs[1].content).toMatch(/\/no_think$/);
    expect(capturedBody!.max_tokens).toBe(384);
    expect(capturedBody!.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it("connectColabFromInput zachowuje klucz jvllm_ dla Modal Voice i nie włącza unfilteredLocal dla Qwen3-14B na T4", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/health")) {
          return new Response(
            JSON.stringify({
              ok: true,
              gpu: "Tesla T4",
              vram_gb: 15,
              model: "mlabonne/Qwen3-14B-abliterated",
              uncensored: true,
              voice_tts: true,
              voice_asr: true,
              tts_voice: "pl-PL-MarekNeural",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    store.setSettings({
      keys: { ...emptyKeys, modal: "jvllm_keep_me_secret" },
      unfilteredLocal: false,
    });

    const out = await connectColabFromInput(
      "jarvis-colab://t4-fast.trycloudflare.com?token=tok_colab_fresh&model=mlabonne/Qwen3-14B-abliterated",
    );
    expect(out.ok).toBe(true);
    expect(store.settings.keys.modal).toBe("tok_colab_fresh\njvllm_keep_me_secret");
    expect(store.settings.unfilteredLocal).toBe(false);
  });

  it("askJarvis w voiceMode omija wolny Colab (0.8 tok/s) i przełącza natychmiast na szybki mózg chmurowy", async () => {
    store.setSettings({
      provider: "modal",
      model: "mlabonne/Qwen3-14B-abliterated",
      modalUrl: "https://t4-slow.trycloudflare.com/v1",
      onDeviceOnly: false,
      freeMode: false,
      keys: { ...emptyKeys, modal: "tok_colab_slow", gemini: "AIza_fast_key" },
    });
    setColabLiveSnapshot({ configured: true, state: "online", tokensPerSec: 0.8 });

    const modalSpy = vi.fn(async () => ({ text: "Wolny Colab", tools: [] }));
    const geminiSpy = vi.fn(async () => ({ text: "Błyskawiczna odpowiedź!", tools: [] }));
    PROVIDERS.modal.impl = modalSpy;
    PROVIDERS.gemini.impl = geminiSpy;

    const reply = await askJarvis(
      [{ role: "user", content: "Alo." }],
      undefined,
      undefined,
      undefined,
      undefined,
      { voiceMode: true },
    );

    expect(reply.via).toBe("gemini");
    expect(reply.text).toBe("Błyskawiczna odpowiedź!");
    expect(geminiSpy).toHaveBeenCalledTimes(1);
    expect(modalSpy).not.toHaveBeenCalled();
  });
});
