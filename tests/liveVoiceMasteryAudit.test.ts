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

afterEach(() => {
  vi.unstubAllGlobals();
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

  it("selectLiveVoiceTools tnie deklaracje Gemini Live WS ze 163 do kuratorowanego rdzenia bez desktopowych śmieci na telefonie", () => {
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: false });
    const names = mobileTools.map((t) => t.name);
    expect(mobileTools.length).toBeGreaterThanOrEqual(30);
    expect(mobileTools.length).toBeLessThanOrEqual(60);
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
    expect(deskTools.map((t) => t.name)).toContain("desktop_omni_task");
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
        // eslint-disable-next-line @typescript-eslint/no-this-alias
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
