import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import {
  _resetSilentBootForTest,
  connectAnything,
  executeReadinessFix,
  inspectJarvisReadiness,
  runAutonomousZeroFrictionSetup,
  runSilentBootAutoHeal,
} from "../src/lib/autoSetup";
import { diagnoseError, executeRemedyAction } from "../src/lib/errorDoctor";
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
});
