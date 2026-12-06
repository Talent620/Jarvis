// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { store } from "../src/lib/store";
import { ZERO_KEY_SENTINEL, keyList } from "../src/lib/keys";
import { hasUsableBrain, resolveProvider } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import {
  __resetReadinessForTests,
  activateBuiltInAiOneClick,
  computeReadinessSnapshot,
  evaluateFeatureGate,
  markBrainRuntimeFailure,
  markBrainVerifiedSuccess,
  toPlainPolishIssue,
  verifyActiveBrainLive,
} from "../src/lib/readinessGate";
import {
  applyUbuntuPairUri,
  buildActiveModalPairingForQr,
  buildUbuntuPairUri,
  parseUbuntuPairUri,
} from "../src/lib/ubuntuQrPair";
import { extractModalPairingUrl } from "../src/lib/intents";
import ReadinessGate from "../src/components/ReadinessGate";
import Composer from "../src/components/Composer";

const EMPTY_KEYS = {
  anthropic: "",
  openai: "",
  gemini: "",
  groq: "",
  openrouter: "",
  mistral: "",
  deepseek: "",
  qwen: "",
  xai: "",
  cerebras: "",
  sambanova: "",
  cohere: "",
  perplexity: "",
  modal: "",
  tavily: "",
  elevenlabs: "",
  fal: "",
  e2b: "",
  github: "",
  googlePlaces: "",
};

describe("Staged ReadinessGate, Zero-Key Built-in AI & Feature Locks (ADR-0012)", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    __resetReadinessForTests();
    store.setSettings({
      provider: "auto",
      model: "auto",
      zeroKeyCloudEnabled: false,
      webllmEnabled: false,
      onDeviceOnly: false,
      freeMode: false,
      ollamaUrl: "",
      modalUrl: "",
      modalVoiceUrl: "",
      proxyUrl: "",
      keys: { ...EMPTY_KEYS },
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    __resetReadinessForTests();
    vi.restoreAllMocks();
  });

  it("utrzymuje isChatUnlocked=false w etapach offline -> unconfigured -> verifying -> action_needed i odblokowuje dopiero po teście na żywo", async () => {
    // 1. Offline bez lokalnego silnika -> Etap 1 zablokowany
    const offlineSnap = computeReadinessSnapshot({ online: false });
    expect(offlineSnap.stage).toBe("offline");
    expect(offlineSnap.isChatUnlocked).toBe(false);
    expect(offlineSnap.steps[0].state).toBe("blocked");

    // 2. Online, ale nic nie włączono -> Etap 2 zablokowany (czat zamknięty!)
    const unconfSnap = computeReadinessSnapshot({ online: true });
    expect(unconfSnap.stage).toBe("unconfigured");
    expect(unconfSnap.isChatUnlocked).toBe(false);
    expect(unconfSnap.steps[0].state).toBe("ok");
    expect(unconfSnap.steps[1].state).toBe("blocked");

    // 3. Samo zapisanie ustawienia w store NIE odblokowuje czatu bez live testu (stage === verifying)
    store.setSettings({ zeroKeyCloudEnabled: true });
    expect(hasUsableBrain()).toBe(true);
    const verifyingSnap = computeReadinessSnapshot({ online: true });
    expect(verifyingSnap.stage).toBe("verifying");
    expect(verifyingSnap.isChatUnlocked).toBe(false);
    expect(verifyingSnap.steps[2].state).toBe("active");

    // 4. Błąd podczas testu -> stage === action_needed (czat nadal zamknięty, czytelny komunikat bez kodów HTTP)
    markBrainRuntimeFailure(new Error("HTTP 503 Service Unavailable at https://example.com"));
    const failedSnap = computeReadinessSnapshot({ online: true });
    expect(failedSnap.stage).toBe("action_needed");
    expect(failedSnap.isChatUnlocked).toBe(false);
    expect(failedSnap.explanation).not.toMatch(/503|https?:\/\//i);

    // 5. Po udanym teście odpowiedzi -> stage === ready, wszystkie 4 etapy zielone, czat odblokowany!
    markBrainVerifiedSuccess(145);
    const readySnap = computeReadinessSnapshot({ online: true });
    expect(readySnap.stage).toBe("ready");
    expect(readySnap.isChatUnlocked).toBe(true);
    expect(readySnap.progressPct).toBe(100);
    expect(readySnap.steps.every((s) => s.state === "ok")).toBe(true);
  });

  it("activateBuiltInAiOneClick włącza bezkluczowe AI, weryfikuje je przez fetch (stream:false, bez nagłówka Authorization) i obsługuje tool_calls", async () => {
    let toolCalledOnce = false;
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, headers, body });
      const shouldEmitTool = Array.isArray(body.tools) && body.tools.length > 0 && !toolCalledOnce;
      if (shouldEmitTool) toolCalledOnce = true;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: shouldEmitTool ? "" : "Zadanie zapisane!",
                tool_calls: shouldEmitTool
                  ? [
                      {
                        id: "call_1",
                        type: "function",
                        function: { name: "add_task", arguments: JSON.stringify({ title: "Kupić mleko" }) },
                      },
                    ]
                  : undefined,
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const act = await activateBuiltInAiOneClick();
    expect(act.ok).toBe(true);
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);
    expect(keyList("openrouter")).toContain(ZERO_KEY_SENTINEL);

    const resolved = resolveProvider();
    expect(resolved?.provider).toBe("openrouter");
    expect(resolved?.apiKey).toBe(ZERO_KEY_SENTINEL);

    const snap = computeReadinessSnapshot({ online: true });
    expect(snap.isChatUnlocked).toBe(true);
    expect(snap.stage).toBe("ready");

    // Wywołanie właściwego providera: brak nagłówka Authorization, stream: false i obsługa tool_calls
    const toolRan: string[] = [];
    const reply = await PROVIDERS.openrouter.impl({
      apiKey: ZERO_KEY_SENTINEL,
      model: "deepseek/deepseek-chat-v3-0324:free",
      system: "Jesteś JARVIS.",
      history: [{ role: "user", content: "Dodaj zadanie kupić mleko" }],
      tools: [
        {
          name: "add_task",
          description: "Dodaje zadanie",
          input_schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
        },
      ],
      runTool: async (name) => {
        toolRan.push(name);
        return "Dodano zadanie.";
      },
    });

    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls[0].body.stream).toBe(false);
    expect(calls[1].url).toBe("https://text.pollinations.ai/openai");
    expect(calls[1].headers.authorization).toBeUndefined();
    expect(calls[1].body.stream).not.toBe(true);
    expect(toolRan).toEqual(["add_task"]);
    expect(reply.tools).toEqual(["add_task"]);
    expect(reply.text).toBe("Zadanie zapisane!");
  });

  it("evaluateFeatureGate blokuje moduły AI/Forge/Screen gdy niepodpięte, a zostawia otwarte lokalne Zadania/Dziennik/Finanse", () => {
    // Gdy silnik AI jest nieuruchomiony:
    expect(evaluateFeatureGate("live", { brainStage: "unconfigured", online: true }).locked).toBe(true);
    expect(evaluateFeatureGate("galaxy", { brainStage: "unconfigured", online: true }).locked).toBe(true);
    expect(evaluateFeatureGate("sales", { brainStage: "unconfigured", online: true }).locked).toBe(true);
    expect(evaluateFeatureGate("web", { brainStage: "waking", online: true }).badge).toContain("Ładowanie");

    // Moduły sprzętowe / PC:
    expect(evaluateFeatureGate("screen", { brainStage: "ready", desktop: false }).locked).toBe(true);
    expect(evaluateFeatureGate("forge", { brainStage: "ready", forgeAvailable: false }).badge).toContain("Sparuj komputer");
    expect(evaluateFeatureGate("forge", { brainStage: "ready", forgeAvailable: true }).locked).toBe(false);
    expect(evaluateFeatureGate("hud", { brainStage: "ready", cameraAvailable: false }).locked).toBe(true);

    // Moduły w 100% lokalne są ZAWSZE dostępne (nawet offline i bez AI!):
    expect(evaluateFeatureGate("tasks", { brainStage: "offline", online: false }).locked).toBe(false);
    expect(evaluateFeatureGate("shoppinglist", { brainStage: "unconfigured", online: false }).locked).toBe(false);
    expect(evaluateFeatureGate("journal", { brainStage: "unconfigured", online: false }).locked).toBe(false);
    expect(evaluateFeatureGate("finance", { brainStage: "unconfigured", online: false }).locked).toBe(false);
    expect(evaluateFeatureGate("guardian", { brainStage: "unconfigured", online: false }).locked).toBe(false);

    // Po osiągnięciu gotowości (stage === "ready") wszystkie moduły AI są odblokowane:
    expect(evaluateFeatureGate("live", { brainStage: "ready", online: true }).locked).toBe(false);
    expect(evaluateFeatureGate("galaxy", { brainStage: "ready", online: true }).locked).toBe(false);
    expect(evaluateFeatureGate("sales", { brainStage: "ready", online: true }).locked).toBe(false);
  });

  it("toPlainPolishIssue usuwa kody HTTP 401/429/503, URL-e, JSON, stacki i żargon kluczy API", () => {
    const auth = toPlainPolishIssue('Error: HTTP 401 {"error":"Invalid API key provided at https://api.example.com/v1"}');
    expect(auth).not.toMatch(/401|https?:\/\/|API key|\{/i);
    expect(auth).toMatch(/wbudowane AI|sparowa/i);

    const net = toPlainPolishIssue(new TypeError("Failed to fetch"));
    expect(net).not.toMatch(/TypeError|Failed to fetch/i);
    expect(net).toMatch(/internet|wbudowane AI/i);

    const gpu = toPlainPolishIssue("WebLLM wymaga przeglądarki z WebGPU");
    expect(gpu).not.toMatch(/WebGPU/i);
    expect(gpu).toMatch(/wbudowane AI/i);
  });

  it("kod QR jarvis-ubuntu:// przenosi również pełne parowanie Modal 72B + Voice PL (parametr md) oraz rozpoznaje jarvis-modal://", async () => {
    store.setSettings({
      modalUrl: "https://example--jarvis-brain-serve.us-east.modal.run/v1",
      modalVoiceUrl: "https://example--jarvis-voice.us-east.modal.run",
      keys: { ...EMPTY_KEYS, modal: "jvllm_test_pair_token_12345" },
    });

    const modalPair = buildActiveModalPairingForQr();
    expect(modalPair).toMatch(/^jarvis-modal:\/\/pair\?/);
    expect(extractModalPairingUrl(`Tekst parowania: ${modalPair} koniec`)).toBe(modalPair);

    const qrUri = buildUbuntuPairUri({
      host: "192.168.1.50",
      livePort: 3230,
      ollamaPort: 11434,
      forgePort: 3220,
      modalPairing: modalPair,
    });
    const parsed = parseUbuntuPairUri(qrUri);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.modalPairing).toBe(modalPair);
    }

    // Symuluj skan na czystym telefonie
    store.setSettings({ modalUrl: "", modalVoiceUrl: "", keys: { ...EMPTY_KEYS } });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: [{ id: "Qwen/Qwen2.5-72B-Instruct-AWQ" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    const applied = await applyUbuntuPairUri(qrUri);
    expect(applied.ok).toBe(true);
    expect(store.settings.modalUrl).toContain("modal.run");
    expect(store.settings.keys.modal).toBe("jvllm_test_pair_token_12345");
    expect(await verifyActiveBrainLive({ force: true })).toBe(true);
  });

  it("ReadinessGate i zablokowany Composer renderują 4 czytelne etapy bez żadnego pola klucza API i z zablokowanym polem tekstowym", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const snap = computeReadinessSnapshot({ online: true });

    flushSync(() => {
      root.render(
        React.createElement(
          "div",
          null,
          React.createElement(ReadinessGate, { snapshot: snap }),
          React.createElement(Composer, {
            onSend: () => {},
            onMic: () => {},
            micOn: false,
            busy: false,
            micSupported: true,
            lockedReason: snap.headline,
          }),
        ),
      );
    });

    const html = container.textContent || "";
    expect(html).toContain("Etap 1:");
    expect(html).toContain("Etap 2:");
    expect(html).toContain("Etap 3:");
    expect(html).toContain("Etap 4:");
    expect(html).toContain("Włącz wbudowane AI (1 klik · bez kluczy)");
    // Brak jakiegokolwiek inputa w ReadinessGate!
    expect(container.querySelectorAll(".readiness-gate-card input").length).toBe(0);
    // Pole tekstowe czatu jest fizycznie zablokowane (disabled = true)!
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement | null;
    expect(textarea).toBeTruthy();
    expect(textarea?.disabled).toBe(true);
    expect(textarea?.placeholder).toContain("🔒");

    root.unmount();
    container.remove();
  });

  it("zapewnia spójność całego systemu z Wbudowanym AI JARVIS (SystemStatus, Guardian, SelfHeal, AutoSetup 1-klik i etykieta odpowiedzi)", async () => {
    const { formatReplyProvenance } = await import("../src/lib/providerNames");
    const { runHealthCheck, settingsFixes } = await import("../src/lib/healthCheck");
    const { guardianDiagnose, healthScore } = await import("../src/lib/guardian");
    const { aiAgent, gatherContext } = await import("../src/lib/guardianAgents");
    const { runAndFix } = await import("../src/lib/selfHeal");
    const { selectBestWorkingBrainOneClick } = await import("../src/lib/autoSetup");

    expect(formatReplyProvenance({ via: "openrouter", model: "Wbudowane AI" })).toBe("via Wbudowane AI JARVIS");

    // 1. Gdy nie skonfigurowano: Stan systemu daje 1-klik naprawę, która włącza Wbudowane AI
    const reportBefore = await runHealthCheck(undefined, false);
    const brainBefore = reportBefore.find((i) => i.id === "brain");
    expect(brainBefore?.status).toBe("err");
    expect(brainBefore?.fix).toBeTruthy();
    brainBefore?.fix?.apply();
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);

    // 2. Z włączonym Wbudowanym AI (nawet gdy provider="openrouter"): brak fałszywych alarmów w SystemStatus i Guardianie
    store.setSettings({ provider: "openrouter", zeroKeyCloudEnabled: true });
    expect(settingsFixes().find((f) => f.id === "provider-nokey")).toBeUndefined();

    const reportAfter = await runHealthCheck(undefined, false);
    const brainAfter = reportAfter.find((i) => i.id === "brain");
    expect(brainAfter?.status).toBe("ok");
    expect(brainAfter?.detail).toContain("Wbudowane AI JARVIS");

    const gDiag = await guardianDiagnose();
    expect(gDiag.brain).toBe("wbudowane AI JARVIS");
    expect(healthScore(gDiag).score).toBeGreaterThanOrEqual(85);

    const gCtx = await gatherContext();
    const gAi = aiAgent(gCtx);
    expect(gAi.state).not.toBe("problem");
    expect(gAi.score).toBeGreaterThanOrEqual(85);
    expect(gAi.findings.some((f) => f.text.includes("Wbudowane AI JARVIS"))).toBe(true);

    // 3. Na czystym telefonie „Napraw wszystko” (runAndFix) i „Ustaw najlepszy (1 klik)” same uruchamiają i weryfikują Wbudowane AI
    store.setSettings({ provider: "auto", zeroKeyCloudEnabled: false });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    const fixed = await runAndFix();
    expect(fixed.ok).toBe(true);
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);

    store.setSettings({ provider: "auto", zeroKeyCloudEnabled: false });
    const best = await selectBestWorkingBrainOneClick();
    expect(best.ok).toBe(true);
    expect(best.chosenLabel).toContain("Wbudowane AI JARVIS");
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);
    expect(computeReadinessSnapshot({ online: true }).stage).toBe("ready");
  });

  it("naprawia tryb freeMode (0 zł), domyślny provider='gemini', ochronę AutoCore Health, wyszukiwarkę bez Tavily i lokalny retusz zdjęć", async () => {
    const { askModel } = await import("../src/lib/brain");
    const { reportFailure, keyUsable } = await import("../src/lib/autocore/health");
    const { fetchOpenRouterCredits } = await import("../src/lib/openrouterBalance");
    const { freeWebSearch, freeNewsSearch } = await import("../src/lib/research");
    const { bestImageModel } = await import("../src/lib/images");
    const { applyPixelDspInPlace, classifyLocalPhotoPrompt } = await import("../src/lib/localPhotoEditor");

    // 1. Nawet z przypiętym provider="gemini" (domyślnym) i włączonym freeMode=true, zapytania heavy:true działają na Wbudowanym AI!
    store.setSettings({ provider: "gemini", model: "gemini-2.5-flash", freeMode: true, zeroKeyCloudEnabled: true });
    expect(resolveProvider()?.apiKey).toBe(ZERO_KEY_SENTINEL);

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("text.pollinations.ai/openai")) {
        return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Oferta OK" } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("wikipedia.org")) {
        return new Response(
          JSON.stringify({ query: { search: [{ title: "Warszawa", snippet: "Stolica Polski" }] } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("news.google.com/rss")) {
        return new Response(
          "<rss><channel><item><title>Wiadomość testowa</title><link>https://example.pl/news1</link><pubDate>Today</pubDate></item></channel></rss>",
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const heavyReply = await askModel({
      system: "Pomocnik",
      history: [{ role: "user", content: "Zrób analizę ofert", image: { data: "AAAA", mediaType: "image/jpeg" } }],
      heavy: true,
    });
    expect(heavyReply).toBe("Oferta OK");

    // 2. AutoCore Health NIGDY nie blokuje na stałe (FOREVER / 24h) sentinela __jarvis_zero_key__
    const t0 = Date.now();
    reportFailure("openrouter", "meta-llama/llama-3.3-70b-instruct:free", ZERO_KEY_SENTINEL, new Error("Invalid API key (401)"), t0);
    expect(keyUsable("openrouter", ZERO_KEY_SENTINEL, t0 + 15_000)).toBe(true);

    // 3. CostPanel / openrouterBalance nie wysyła __jarvis_zero_key__ do openrouter.ai
    const callsBefore = fetchSpy.mock.calls.length;
    expect(await fetchOpenRouterCredits(ZERO_KEY_SENTINEL)).toBeNull();
    expect(fetchSpy.mock.calls.length).toBe(callsBefore);

    // 4. Bezkluczowe wyszukiwanie WWW i wiadomości działa bez Tavily
    const webHits = await freeWebSearch("Warszawa");
    expect(webHits.length).toBeGreaterThan(0);
    expect(webHits[0].url).toContain("wikipedia.org");

    const newsHits = await freeNewsSearch("Polska");
    expect(newsHits.length).toBeGreaterThan(0);
    expect(newsHits[0].title).toContain("Wiadomość testowa");

    // 5. Studio Obrazów wybiera lokalny retusz w telefonie dla dołączonego zdjęcia bez kluczy
    expect(bestImageModel(false)).toBe("pollinations");
    expect(bestImageModel(true)).toBe("local-photo");
    expect(classifyLocalPhotoPrompt("Obróć o 90 stopni")).toBe("rotate90");
    expect(classifyLocalPhotoPrompt("Usuń obiekt z tła")).toBe("generative_unsupported");
    const rgba = new Uint8ClampedArray([100, 150, 200, 255]);
    applyPixelDspInPlace(rgba, 1, 1, "bw");
    expect(rgba[0]).toBe(rgba[1]);
    expect(rgba[1]).toBe(rgba[2]);
  });
});
