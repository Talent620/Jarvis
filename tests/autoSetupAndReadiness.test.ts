import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import {
  _resetSilentBootForTest,
  connectAnything,
  executeReadinessFix,
  inspectJarvisReadiness,
  runAutonomousZeroFrictionSetup,
  runSilentBootAutoHeal,
  selectBestWorkingBrainOneClick,
} from "../src/lib/autoSetup";
import { probeAllConfiguredModelsLive } from "../src/lib/liveModelStatus";
import { diagnoseError, executeRemedyAction } from "../src/lib/errorDoctor";
import { clearOllamaEmpty, isOllamaConfirmedEmpty, markOllamaEmpty } from "../src/lib/providers/ollama";
import type { Settings } from "../src/types";

describe("Autonomous Zero-Friction Setup, Readiness Inspector & ErrorDoctor 1-Click Remedies", () => {
  let prevSettings: Settings;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    prevSettings = JSON.parse(JSON.stringify(store.settings));
    _resetSilentBootForTest();
  });

  afterEach(() => {
    store.setSettings(prevSettings);
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("inspectJarvisReadiness wykrywa braki (mózg, STT, zepsuty głos TTS, pułapka On-Device) i podaje akcje 1-klik", () => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      keys: {
        anthropic: "",
        openai: "",
        gemini: "",
        groq: "",
        openrouter: "",
        deepseek: "",
        xai: "",
        mistral: "",
        nvidia: "",
        cerebras: "",
        modal: "",
        ollama: "",
        webllm: "",
      },
      ollamaUrl: "",
      modalUrl: "",
      webllmEnabled: false,
      localStt: false,
      liveVoiceUrl: "",
      speak: true,
      voiceMode: "eleven",
      elevenLabsApiKey: "",
      onDeviceOnly: true,
    });

    const snap = inspectJarvisReadiness();
    expect(snap.overall).toBe("needs_setup");
    expect(snap.readyCount).toBe(0);
    expect(snap.pillars.find((p) => p.id === "brain")?.fixId).toBe("auto_setup");
    expect(snap.pillars.find((p) => p.id === "speech")?.fixId).toBe("enable_local_stt");
    expect(snap.pillars.find((p) => p.id === "voice")?.fixId).toBe("fix_voice");
    expect(snap.pillars.find((p) => p.id === "autonomy")?.fixId).toBe("enable_webllm");
  });

  it("runAutonomousZeroFrictionSetup z allowWebllmFallback doprowadza świeżą aplikację do 4/4 gotowości", async () => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      keys: {
        anthropic: "",
        openai: "",
        gemini: "",
        groq: "",
        openrouter: "",
        deepseek: "",
        xai: "",
        mistral: "",
        nvidia: "",
        cerebras: "",
        modal: "",
        ollama: "",
        webllm: "",
      },
      ollamaUrl: "",
      modalUrl: "",
      webllmEnabled: false,
      localStt: false,
      liveVoiceUrl: "",
      speak: false,
      voiceMode: "eleven",
      elevenLabsApiKey: "",
      onDeviceOnly: false,
    });

    const res = await runAutonomousZeroFrictionSetup({ allowWebllmFallback: true });
    expect(res.ok).toBe(true);
    expect(store.settings.voiceMode).toBe("system");
    expect(store.settings.speak).toBe(true);
    expect(store.settings.localStt).toBe(true);
    expect(store.settings.webllmEnabled).toBe(true);
    expect(res.readiness.overall).toBe("ready");
    expect(res.readiness.readyCount).toBe(4);
  });

  it("connectAnything automatycznie rozpoznaje link jarvis-colab:// oraz lokalną Ollamę", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ ok: true, model: "speakleash/Bielik-11B-v2.6-Instruct", gpu: "NVIDIA L4", vram_gb: 22.5 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const colabRes = await connectAnything(
      "jarvis-colab://demo-auto.trycloudflare.com?token=tok_demo_auto_123456&model=speakleash/Bielik-11B-v2.6-Instruct",
    );
    expect(colabRes.ok).toBe(true);
    expect(colabRes.kind).toBe("colab");

    const ollamaRes = await connectAnything("http://127.0.0.1:11434");
    expect(ollamaRes.ok).toBe(true);
    expect(ollamaRes.kind).toBe("ollama");
    expect(store.settings.ollamaUrl).toContain("11434");
    expect(store.settings.ollamaModelComplex).toBe("qwen2.5:7b");

    const badRes = await connectAnything("losowy-tekst-bez-sensu");
    expect(badRes.ok).toBe(false);
    expect(badRes.kind).toBe("unknown");
  });

  it("runSilentBootAutoHeal cicho naprawia zepsuty tryb TTS, zachowując blokadę prywatności onDeviceOnly", async () => {
    store.setSettings({
      voiceMode: "fish",
      fishAudioApiKey: "",
      onDeviceOnly: true,
      modalUrl: "",
    });
    await runSilentBootAutoHeal();
    expect(store.settings.voiceMode).toBe("system");
    expect(store.settings.onDeviceOnly).toBe(true);
  });

  it("errorDoctor diagnozuje wygasły Colab oraz brak STT z 1-klik akcjami naprawczymi", async () => {
    const colabDiag = diagnoseError("Przekroczono czas oczekiwania na odpowiedź trycloudflare.com (502 Bad Gateway)");
    expect(colabDiag.code).toBe("colab_unreachable");
    expect(colabDiag.actions.some((a) => a.id === "reconnect_colab_clipboard")).toBe(true);
    expect(colabDiag.actions.some((a) => a.id === "switch_cloud_auto")).toBe(true);

    store.setSettings({ localStt: false });
    const sttDiag = diagnoseError("Mowa wymaga rozpoznawania: dodaj klucz Groq albo włącz lokalny Whisper.");
    expect(sttDiag.code).toBe("mic_permission_denied");
    expect(sttDiag.actions.some((a) => a.id === "enable_local_stt")).toBe(true);

    const fixMsg = await executeRemedyAction("enable_local_stt");
    expect(fixMsg).toContain("Whisper");
    expect(store.settings.localStt).toBe(true);

    const fixVoice = await executeReadinessFix("fix_voice");
    expect(fixVoice.ok).toBe(true);
    expect(store.settings.voiceMode).toBe("system");
  });

  it("probeAllConfiguredModelsLive z deepCloudCheck rozpoznaje stan Modal GPU (online / sleeping / error 401) i wykrywa błędne klucze chmurowe", async () => {
    const emptyKeys = {
      anthropic: "",
      gemini: "demo-invalid-gemini-key",
      groq: "demo-valid-groq-key",
      openrouter: "",
      mistral: "",
      nvidia: "",
      cerebras: "",
      cohere: "",
      github: "",
      modal: "demo-modal-token-ok",
      ollama: "",
      webllm: "",
    };
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      modalUrl: "https://demo--jarvis-brain-serve.modal.run/v1",
      modalVoiceUrl: "https://demo--jarvis-voice-web.modal.run",
      ollamaUrl: "",
      liveVoiceUrl: "",
      webllmEnabled: false,
      keys: emptyKeys,
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(".modal.run/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: "Qwen/Qwen2.5-72B-Instruct-AWQ" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "API key not valid" } }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const snap = await probeAllConfiguredModelsLive(3000, { deepCloudCheck: true });
    const modal = snap.items.find((i) => i.kind === "modal");
    const gemini = snap.items.find((i) => i.provider === "gemini");
    const groq = snap.items.find((i) => i.provider === "groq");

    expect(modal?.state).toBe("online");
    expect(modal?.modelId).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
    expect(gemini?.state).toBe("error");
    expect(groq?.state).toBe("online");

    // 401 z Modal oznacza błędny VLLM_API_KEY
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(".modal.run/v1/models")) {
        return new Response("Unauthorized", { status: 401 });
      }
      return new Response("Unauthorized", { status: 401 });
    }) as typeof fetch;

    const errSnap = await probeAllConfiguredModelsLive(3000, { deepCloudCheck: false });
    const errModal = errSnap.items.find((i) => i.kind === "modal");
    expect(errModal?.state).toBe("error");
    expect(errModal?.detail).toMatch(/VLLM_API_KEY/i);
  });

  it("selectBestWorkingBrainOneClick pomija zepsuty klucz Gemini i aktywuje działający Modal 72B (nie dziedzicząc starego modelu Gemini)", async () => {
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      freeMode: true,
      onDeviceOnly: true,
      modalUrl: "https://demo--jarvis-brain-serve.modal.run/v1",
      modalVoiceUrl: "https://demo--jarvis-voice-web.modal.run",
      ollamaUrl: "",
      liveVoiceUrl: "",
      webllmEnabled: false,
      keys: {
        anthropic: "",
        gemini: "demo-broken-gemini-key",
        groq: "",
        openrouter: "",
        mistral: "",
        nvidia: "",
        cerebras: "",
        cohere: "",
        github: "",
        modal: "demo-modal-token-valid",
        ollama: "",
        webllm: "",
      },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(".modal.run/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: "Qwen/Qwen2.5-72B-Instruct-AWQ" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const res = await selectBestWorkingBrainOneClick();
    expect(res.ok).toBe(true);
    expect(res.chosenProvider).toBe("modal");
    expect(res.chosenModel).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
    expect(res.brokenCount).toBeGreaterThanOrEqual(1);
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.model).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
    expect(store.settings.freeMode).toBe(false);
    expect(store.settings.onDeviceOnly).toBe(false);
  });

  it("selectBestWorkingBrainOneClick bez Modal/Colab pomija zepsuty klucz Gemini i przełącza na działający Groq", async () => {
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      modalUrl: "",
      modalVoiceUrl: "",
      ollamaUrl: "",
      liveVoiceUrl: "",
      webllmEnabled: false,
      keys: {
        anthropic: "",
        gemini: "demo-broken-gemini-key",
        groq: "demo-working-groq-key",
        openrouter: "",
        mistral: "",
        nvidia: "",
        cerebras: "",
        cohere: "",
        github: "",
        modal: "",
        ollama: "",
        webllm: "",
      },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "API key expired" } }), { status: 401 });
      }
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const res = await selectBestWorkingBrainOneClick();
    expect(res.ok).toBe(true);
    expect(res.chosenProvider).toBe("groq");
    expect(res.brokenCount).toBe(1);
    expect(store.settings.provider).toBe("groq");
    expect(res.summary).toMatch(/Groq/i);
  });

  it("odłącza pustą Ollamę (0 modeli) i wyłącza localFirstSimple przy działającej chmurze", async () => {
    const emptyUrl = "http://127.0.0.1:11434";
    clearOllamaEmpty(emptyUrl);
    store.setSettings({
      provider: "auto",
      model: "auto",
      ollamaUrl: emptyUrl,
      localFirstSimple: true,
      onDeviceOnly: false,
      keys: {
        ...store.settings.keys,
        nvidia: "nvapi-demo-working-key-000000000000",
      },
    });
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("11434/api/tags")) {
        return new Response(JSON.stringify({ models: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const res = await runAutonomousZeroFrictionSetup({ tryClipboardColab: false });
    expect(store.settings.ollamaUrl).toBe("");
    expect(store.settings.localFirstSimple).toBe(false);
    expect(isOllamaConfirmedEmpty(emptyUrl)).toBe(true);
    expect(res.actions.some((a) => /0 pobranych modeli/i.test(a))).toBe(true);

    clearOllamaEmpty(emptyUrl);
    expect(isOllamaConfirmedEmpty(emptyUrl)).toBe(false);
    markOllamaEmpty(emptyUrl, 60_000);
    expect(isOllamaConfirmedEmpty(emptyUrl)).toBe(true);
    clearOllamaEmpty(emptyUrl);
  });

  it("nie podłącza automatycznie pustej Ollamy (0 modeli), gdy ollamaUrl jest puste", async () => {
    const emptyUrl = "http://127.0.0.1:11434";
    clearOllamaEmpty(emptyUrl);
    store.setSettings({
      provider: "auto",
      model: "auto",
      ollamaUrl: "",
      localFirstSimple: false,
      onDeviceOnly: false,
      keys: {
        ...store.settings.keys,
        nvidia: "nvapi-demo-working-key-000000000000",
      },
    });
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("11434/api/tags")) {
        return new Response(JSON.stringify({ models: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    await runAutonomousZeroFrictionSetup({ tryClipboardColab: false });
    expect(store.settings.ollamaUrl).toBe("");
    clearOllamaEmpty(emptyUrl);
  });
});
