// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { matchPolishContactCandidates, textContact } from "../src/lib/deviceContacts";
import { sms } from "../src/lib/deviceControl";
import {
  clearLastReadSmsPeer,
  clearLiveSmsDraft,
  getLiveSmsDraft,
  rememberLastReadSmsPeer,
} from "../src/lib/liveSmsDraft";
import { acquireVoice, releaseVoice } from "../src/lib/voiceSession";
import { buildLiveToolSignature, createLiveToolExecutor, LiveSession } from "../src/lib/liveVoice";
import { clearTurnTaint, isTurnTaintedForTool, markTurnTainted } from "../src/lib/permissions";
import { resolveProvider } from "../src/lib/brain";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { shallowEqual } from "../src/hooks/useStore";
import { detectLiveVoiceIntent } from "../src/lib/liveVoicePro";
import { store } from "../src/lib/store";

describe("Polska odmiana kontaktów (deviceContacts.matchPolishContactCandidates)", () => {
  const contacts = [
    { displayName: "Marek Nowak", phones: ["+48600100101"] },
    { displayName: "Paweł Wiśniewski", phones: ["+48600100102"] },
    { displayName: "Tomek Zieliński", phones: ["+48600100103"] },
    { displayName: "Mama", phones: ["+48600100104"] },
    { displayName: "Tata", phones: ["+48600100105"] },
    { displayName: "Kasia", phones: ["+48600100106"] },
    { displayName: "Ania", phones: ["+48600100107"] },
    { displayName: "Jan", phones: ["+48600100108"] },
    { displayName: "Łukasz Kowalczyk", phones: ["+48600100109"] },
  ];

  it("rozpoznaje odmianę imion i ruchome 'e' (Marka/Markowi, Pawła, Tomka, Mamy/Mamie, Taty/Tacie, Kasi, Łukasza)", () => {
    const cases: Array<[string, string]> = [
      ["Marka", "Marek Nowak"],
      ["Markowi", "Marek Nowak"],
      ["Pawła", "Paweł Wiśniewski"],
      ["Tomka", "Tomek Zieliński"],
      ["Mamy", "Mama"],
      ["Mamie", "Mama"],
      ["Taty", "Tata"],
      ["Tacie", "Tata"],
      ["Kasi", "Kasia"],
      ["Łukasza", "Łukasz Kowalczyk"],
      ["Lukasza", "Łukasz Kowalczyk"],
    ];
    for (const [query, expected] of cases) {
      const res = matchPolishContactCandidates(query, contacts);
      expect(res.status, `query=${query}`).toBe("matched");
      if (res.status === "matched") {
        expect(res.contact.displayName, `query=${query}`).toBe(expected);
      }
    }
  });

  it("dopasowuje 'Ani' do 'Ania', a NIE do 'Jan', 'Daniel' ani 'Kania' (i 'Oli' NIE do 'Karolina')", () => {
    const res = matchPolishContactCandidates("Ani", [
      { displayName: "Jan", phones: ["+48600100108"] },
      { displayName: "Ania", phones: ["+48600100107"] },
    ]);
    expect(res.status).toBe("matched");
    if (res.status === "matched") {
      expect(res.contact.displayName).toBe("Ania");
    }

    const noFalsePositivesAni = matchPolishContactCandidates("Ani", [
      { displayName: "Jan", phones: ["+48600100108"] },
      { displayName: "Daniel", phones: ["+48600100110"] },
      { displayName: "Kania", phones: ["+48600100111"] },
    ]);
    expect(noFalsePositivesAni.status).toBe("not_found");

    const noFalsePositivesOli = matchPolishContactCandidates("Oli", [
      { displayName: "Karolina", phones: ["+48600100112"] },
    ]);
    expect(noFalsePositivesOli.status).toBe("not_found");
  });

  it("zwraca ambiguous gdy istnieje dwóch kandydatów o tym samym imieniu (Jan Kowalski vs Jan Nowak)", () => {
    const res = matchPolishContactCandidates("Jana", [
      { displayName: "Jan Kowalski", phones: ["+48600100201"] },
      { displayName: "Jan Nowak", phones: ["+48600100202"] },
    ]);
    expect(res.status).toBe("ambiguous");
    if (res.status === "ambiguous") {
      expect(res.candidates.length).toBe(2);
    }
  });
});

describe("SMS w trakcie Rozmowy na żywo — szkic i cross-fallback", () => {
  const origOpen = window.open;

  beforeEach(() => {
    clearLiveSmsDraft();
    clearLastReadSmsPeer();
    acquireVoice("live", () => {});
    window.open = vi.fn(() => null) as unknown as typeof window.open;
  });

  afterEach(() => {
    releaseVoice("live");
    clearLiveSmsDraft();
    clearLastReadSmsPeer();
    window.open = origOpen;
    vi.restoreAllMocks();
  });

  it("sms() bez treści lub z draftOnly: true otwiera liveSmsDraft zamiast zewnętrznej aplikacji sms:", async () => {
    const res1 = await sms("600100200", "");
    expect(res1).toContain("szkic SMS");
    expect(getLiveSmsDraft()?.number).toBe("600100200");
    expect(getLiveSmsDraft()?.status).toBe("draft");
    expect(window.open).not.toHaveBeenCalled();

    const res2 = await sms("600100200", "Cześć, zaraz oddzwonię", { draftOnly: true });
    expect(res2).toContain("szkic SMS");
    expect(getLiveSmsDraft()?.body).toBe("Cześć, zaraz oddzwonię");
    expect(getLiveSmsDraft()?.status).toBe("draft");
    expect(window.open).not.toHaveBeenCalled();
  });

  it("textContact() z numerem telefonu przekierowuje do szkicu sms() bez błędu wyszukiwania kontaktów", async () => {
    const res = await textContact("+48 600 100 200", "Zaraz będę", { draftOnly: true });
    expect(res).toContain("szkic SMS");
    expect(getLiveSmsDraft()?.number).toBe("+48600100200");
    expect(getLiveSmsDraft()?.body).toBe("Zaraz będę");
    expect(getLiveSmsDraft()?.status).toBe("draft");
  });

  it("textContact('ostatni nadawca') korzysta z rememberLastReadSmsPeer() i bezpiecznie obsługuje nadawcę alfanumerycznego", async () => {
    rememberLastReadSmsPeer({ address: "+48600200300", contactName: "Marek" });
    const res = await textContact("ostatni nadawca", "OK, potwierdzam", { draftOnly: true });
    expect(res).toContain("Marek");
    expect(getLiveSmsDraft()?.number).toBe("+48600200300");
    expect(getLiveSmsDraft()?.recipientLabel).toBe("Marek");
    expect(getLiveSmsDraft()?.body).toBe("OK, potwierdzam");
    expect(getLiveSmsDraft()?.status).toBe("draft");

    // Nadawca alfanumeryczny (np. InPost) nie wpada w rekurencję sms() ↔ textContact()
    rememberLastReadSmsPeer({ address: "InPost" });
    const alphaRes = await textContact("ostatniego nadawcy", "OK");
    expect(alphaRes).toContain("alfanumeryczny");
  });
});

describe("LiveVoice — CaMeL voice confirm, reset taint na nowej turze i rotacja klucza WS przy 429", () => {
  const origWebSocket = globalThis.WebSocket;
  const origAudioContext = globalThis.AudioContext;
  const origMediaDevices = navigator.mediaDevices;
  const origSettings = JSON.parse(JSON.stringify(store.settings));

  afterEach(() => {
    clearTurnTaint();
    globalThis.WebSocket = origWebSocket;
    globalThis.AudioContext = origAudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      value: origMediaDevices,
      configurable: true,
    });
    store.setSettings(origSettings);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("createLiveToolExecutor blokuje samo-potwierdzenie LLM w skażonej turze, a po głosowym potwierdzeniu wykonuje bez podwójnego pytania", async () => {
    clearTurnTaint();
    markTurnTainted("sms");
    let confirmedSig: string | null = null;
    const requested: Array<{ sig: string; tool: string }> = [];
    const runTool = vi.fn(async () => "✅ SMS wysłany");

    const exec = createLiveToolExecutor({
      runTool,
      riskOf: (name) => (name === "send_sms" ? "outbound" : "read"),
      isAutoAllowedByAutonomy: () => false,
      isHardRiskGuardBlocked: () => false,
      hasVerifiedUserConfirm: (sig) => {
        if (confirmedSig && confirmedSig === sig) {
          confirmedSig = null;
          clearTurnTaint();
          return true;
        }
        return false;
      },
      onRequireVerifiedUserConfirm: (req) => {
        requested.push({ sig: req.sig, tool: req.tool });
      },
    });

    // Wywołanie 1: skażona tura → kwarantanna CaMeL
    const r1 = await exec("send_sms", { number: "600100200", body: "Hej" });
    expect(r1).toMatch(/kwarantanna/i);
    expect(runTool).not.toHaveBeenCalled();
    expect(requested.length).toBe(1);

    // Wywołanie 2 (próba samo-obejścia przez LLM bez potwierdzenia użytkownika): nadal zablokowane!
    const r2 = await exec("send_sms", { number: "600100200", body: "Hej" });
    expect(r2).toMatch(/kwarantanna/i);
    expect(runTool).not.toHaveBeenCalled();

    // Użytkownik potwierdza głosem → wykonuje się za 1 razem (bez drugiego promptu outbound)
    confirmedSig = requested[0].sig;
    const r3 = await exec("send_sms", { number: "600100200", body: "Hej" });
    expect(r3).toBe("✅ SMS wysłany");
    expect(runTool).toHaveBeenCalledTimes(1);
  });

  it("LiveSession czyści taint na nowej wypowiedzi użytkownika po turnComplete oraz rotuje klucz przy 429", async () => {
    vi.useFakeTimers();
    const sockets: Array<{
      url: string;
      readyState: number;
      sent: string[];
      onopen: ((ev: Event) => void) | null;
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: Event) => void) | null;
      onclose: ((ev: CloseEvent) => void) | null;
      send: (d: string) => void;
      close: () => void;
    }> = [];

    class FakeWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 1;
      sent: string[] = [];
      onopen: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      url: string;
      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }
      send(d: string) {
        this.sent.push(d);
      }
      close() {
        this.readyState = 3;
      }
    }

    globalThis.WebSocket = FakeWS as unknown as typeof WebSocket;

    class FakeAudioCtx {
      state: AudioContextState = "running";
      sampleRate = 16000;
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {
        this.state = "running";
      });
      close = vi.fn(async () => {});
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createScriptProcessor = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null }));
      createGain = vi.fn(() => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }));
    }
    globalThis.AudioContext = FakeAudioCtx as unknown as typeof AudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: vi.fn() }],
        })),
      },
      configurable: true,
    });

    store.setSettings({
      keys: {
        ...store.settings.keys,
        gemini: "test-gem-key-alpha\ntest-gem-key-beta",
      },
    });

    const states: Array<[string, string | undefined]> = [];
    const session = new LiveSession("test-gem-key-alpha", "system", (s, d) => {
      states.push([s, d]);
    });

    await session.start();
    expect(sockets.length).toBe(1);
    expect(sockets[0].url).toContain("key=test-gem-key-alpha");

    sockets[0].onopen?.(new Event("open"));
    await sockets[0].onmessage?.({ data: JSON.stringify({ setupComplete: {} }) } as MessageEvent);

    // Tura 1: SMS skaził turę, model kończy mówić
    markTurnTainted("sms");
    expect(isTurnTaintedForTool("send_sms")).toBe(true);
    await sockets[0].onmessage?.({
      data: JSON.stringify({ serverContent: { turnComplete: true } }),
    } as MessageEvent);
    expect(isTurnTaintedForTool("send_sms")).toBe(true);

    // Tura 2: nowa wypowiedź użytkownika czyści taint (gdy nie ma prompt injection ani oczekującej zgody)
    await sockets[0].onmessage?.({
      data: JSON.stringify({ serverContent: { inputTranscription: { text: "Dobrze, odpisz OK" } } }),
    } as MessageEvent);
    expect(isTurnTaintedForTool("send_sms")).toBe(false);

    // W trakcie sesji przychodzi błąd 429 RESOURCE_EXHAUSTED → rotacja klucza na drugi i wznowienie WS
    await sockets[0].onmessage?.({
      data: JSON.stringify({ error: { message: "RESOURCE_EXHAUSTED 429 quota exceeded" } }),
    } as MessageEvent);

    await vi.advanceTimersByTimeAsync(500);
    expect(sockets.length).toBe(2);
    expect(sockets[1].url).toContain("key=test-gem-key-beta");

    session.stop();
  });

  it("buildLiveToolSignature kanonizuje kolejność kluczy i LiveSession NIE czyści taint przy canClearTaintOnFreshTurn()=false ani injectionDetected=true", async () => {
    expect(buildLiveToolSignature("send_sms", { number: "600100200", body: "Hej" })).toBe(
      buildLiveToolSignature("send_sms", { body: "Hej", number: "600100200" }),
    );

    const sockets: Array<{
      onopen: ((ev: Event) => void) | null;
      onmessage: ((ev: MessageEvent) => void) | null;
      send: (d: string) => void;
      close: () => void;
      readyState: number;
    }> = [];
    class FakeWS2 {
      static OPEN = 1;
      readyState = 1;
      onopen: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor() {
        sockets.push(this);
      }
    }
    globalThis.WebSocket = FakeWS2 as unknown as typeof WebSocket;
    class FakeAudioCtx2 {
      state: AudioContextState = "running";
      sampleRate = 16000;
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {});
      close = vi.fn(async () => {});
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createScriptProcessor = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null }));
      createGain = vi.fn(() => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }));
    }
    globalThis.AudioContext = FakeAudioCtx2 as unknown as typeof AudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })) },
      configurable: true,
    });

    let allowClear = false;
    const session = new LiveSession(
      "test-gem-key-guard",
      "system",
      () => {},
      undefined,
      [],
      undefined,
      "Charon",
      undefined,
      false,
      undefined,
      undefined,
      { canClearTaintOnFreshTurn: () => allowClear },
    );
    await session.start();
    sockets[0].onopen?.(new Event("open"));
    await sockets[0].onmessage?.({ data: JSON.stringify({ setupComplete: {} }) } as MessageEvent);

    // Przypadek A: oczekująca zgoda (canClearTaintOnFreshTurn() === false) → NIE czyść taint nawet po nowej wypowiedzi!
    markTurnTainted("sms", false);
    await sockets[0].onmessage?.({ data: JSON.stringify({ serverContent: { turnComplete: true } }) } as MessageEvent);
    await sockets[0].onmessage?.({ data: JSON.stringify({ serverContent: { inputTranscription: { text: "nie" } } }) } as MessageEvent);
    expect(isTurnTaintedForTool("send_sms")).toBe(true);

    // Przypadek B: injectionDetected === true → NIE czyść taint nawet gdy allowClear === true!
    allowClear = true;
    markTurnTainted("sms", true);
    await sockets[0].onmessage?.({ data: JSON.stringify({ serverContent: { turnComplete: true } }) } as MessageEvent);
    await sockets[0].onmessage?.({ data: JSON.stringify({ serverContent: { inputTranscription: { text: "hej" } } }) } as MessageEvent);
    expect(isTurnTaintedForTool("send_sms")).toBe(true);

    session.stop();
  });
});

describe("Poprawki rdzenia — freeMode, localToolCommands, shallowEqual, send_sms_now", () => {
  const origSettings = JSON.parse(JSON.stringify(store.settings));

  afterEach(() => {
    store.setSettings(origSettings);
  });

  it("resolveProvider() w freeMode: true blokuje płatne dostawcy (anthropic, xai, together, github, płatny Modal) i przepuszcza darmowy Colab oraz :free OpenRouter", () => {
    const emptyKeys = {
      ...origSettings.keys,
      anthropic: "",
      xai: "",
      together: "",
      github: "",
      gemini: "",
      groq: "",
      openrouter: "",
      mistral: "",
      cohere: "",
      nvidia: "",
      cerebras: "",
      modal: "",
    };

    // 1. Jawny anthropic → null
    store.setSettings({
      freeMode: true,
      zeroKeyCloudEnabled: false,
      provider: "anthropic",
      model: "claude-sonnet-4-20250514",
      keys: { ...emptyKeys, anthropic: "test-anth-key" },
    });
    expect(resolveProvider()).toBeNull();

    // 2. Jawny płatny Modal (*.modal.run) → zablokowany (null)
    store.setSettings({
      freeMode: true,
      zeroKeyCloudEnabled: false,
      provider: "modal",
      model: "auto",
      modalUrl: "https://user--jarvis.modal.run/v1",
      keys: { ...emptyKeys, modal: "test-modal-key" },
    });
    expect(resolveProvider()).toBeNull();

    // 3. Tryb auto z płatnym Modalem + płatnymi kluczami (xai, together, github) → żaden płatny nie przechodzi
    store.setSettings({
      freeMode: true,
      zeroKeyCloudEnabled: false,
      provider: "auto",
      model: "auto",
      modalUrl: "https://user--jarvis.modal.run/v1",
      ollamaUrl: "",
      keys: {
        ...emptyKeys,
        xai: "test-xai-key",
        together: "test-together-key",
        github: "test-gh-key",
        modal: "test-modal-key",
      },
    });
    expect(resolveProvider()).toBeNull();

    // 4. Darmowy tunel Colab (*.trycloudflare.com) w trybie freeMode → DOZWOLONY
    store.setSettings({
      freeMode: true,
      zeroKeyCloudEnabled: false,
      provider: "modal",
      model: "auto",
      modalUrl: "https://abc.trycloudflare.com/v1",
      keys: { ...emptyKeys, modal: "test-colab-token" },
    });
    const colabPick = resolveProvider();
    expect(colabPick?.provider).toBe("modal");

    // 5. Jawny OpenRouter z płatnym modelem → spada do domyślnego modelu :free
    store.setSettings({
      freeMode: true,
      zeroKeyCloudEnabled: false,
      provider: "openrouter",
      model: "anthropic/claude-3.5-sonnet",
      keys: { ...emptyKeys, openrouter: "test-or-key" },
    });
    const orPick = resolveProvider();
    expect(orPick?.provider).toBe("openrouter");
    expect(orPick?.model).toMatch(/:free$/);
  });

  it("parseLocalToolCommand obsługuje +48 600100200, nie zjada cyfr z treści SMS i odrzuca wielolinijkowe / analityczne / daty ISO", () => {
    expect(parseLocalToolCommand("wyślij sms na 600100200 15 minut się spóźnię")).toEqual({
      name: "send_sms",
      input: { number: "600100200", body: "15 minut się spóźnię" },
    });
    expect(parseLocalToolCommand("wyślij sms na +48 600100200 już jadę")).toEqual({
      name: "send_sms",
      input: { number: "+48600100200", body: "już jadę" },
    });
    expect(parseLocalToolCommand("wyślij sms na 600100200 linia 1\nlinia 2")).toBeNull();
    expect(parseLocalToolCommand("napisz smsa na 600100200 po angielsku z przeprosinami")).toBeNull();
    expect(parseLocalToolCommand("wybierz na 2026-12-20")).toBeNull();
    expect(parseLocalToolCommand("wyślij sms na 600100200 hej. A potem przeanalizuj budżet")).toBeNull();
  });

  it("shallowEqual poprawnie odróżnia {a: undefined} od {b: undefined} oraz [] od {}", () => {
    expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false);
    expect(shallowEqual([], {})).toBe(false);
    expect(shallowEqual([1, 2], [1, 2])).toBe(true);
    expect(shallowEqual([1, 2], [1, 3])).toBe(false);
  });

  it("detectLiveVoiceIntent rozpoznaje natychmiastową komendę send_sms_now dla kontaktu i numeru", () => {
    const byContact = detectLiveVoiceIntent("wyślij sms do Marka: zaraz będę");
    expect(byContact).toMatchObject({
      type: "send_sms_now",
      recipient: "Marka",
      isPhone: false,
      body: "zaraz będę",
    });

    const byContactPhrase = detectLiveVoiceIntent("wyślij sms do Marka o treści będę za 5 minut");
    expect(byContactPhrase).toMatchObject({
      type: "send_sms_now",
      recipient: "Marka",
      isPhone: false,
      body: "będę za 5 minut",
    });

    const byPhone = detectLiveVoiceIntent("wyślij sms na 600 100 200: już jadę");
    expect(byPhone).toMatchObject({
      type: "send_sms_now",
      recipient: "600100200",
      isPhone: true,
      body: "już jadę",
    });

    const multiClausePhone = detectLiveVoiceIntent("wyślij sms na 600100200: cześć a potem sprawdź pocztę");
    expect(multiClausePhone).toBeNull();
  });
});
