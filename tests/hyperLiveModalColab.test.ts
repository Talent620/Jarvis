// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  detectLiveVoiceIntent,
  resolveLiveNeuralSynthesizer,
  resolveLiveProsody,
  resolveSentenceEmotionProsody,
} from "../src/lib/liveVoicePro";
import { buildLiveConversationPrompt, LiveSentenceStreamChunker } from "../src/lib/liveConversationIntelligence";
import { transcribeAudio } from "../src/lib/transcribe";
import { routeOrder } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import { COLAB_MODEL_CATALOG } from "../src/lib/modelHub";
import { setColabBudgetConfig } from "../src/lib/colabTelemetry";
import { store } from "../src/lib/store";
import type { Settings } from "../src/types";

const REPO_ROOT = path.resolve(__dirname, "..");

const noKeys = {
  anthropic: "",
  gemini: "",
  groq: "",
  cerebras: "",
  mistral: "",
  openrouter: "",
  nvidia: "",
  github: "",
  modal: "",
};

const origSettings = { ...store.settings };

beforeEach(() => {
  store.setSettings({ ...origSettings });
  setColabBudgetConfig({ smartCuSaver: false });
});

afterEach(() => {
  store.setSettings({ ...origSettings });
  setColabBudgetConfig({ smartCuSaver: false });
  vi.unstubAllGlobals();
});

describe("Hyper-Live 3.0 — dynamiczna mikro-prozodia emocjonalna, 18+ voice intent i szybszy start 1. frazy", () => {
  it("resolveSentenceEmotionProsody moduluje tempo, ton i ekspresję zależnie od emocji zdania", () => {
    const base = resolveLiveProsody("natural", 1.0);

    const excited = resolveSentenceEmotionProsody("Wow, to jest genialne!", base);
    expect(excited.mood).toBe("excited");
    expect(excited.rate).toBeGreaterThan(base.rate);
    expect(excited.pitchHz).toBeGreaterThan(base.pitchHz);
    expect(excited.exaggeration).toBeGreaterThanOrEqual(0.6);

    const curious = resolveSentenceEmotionProsody("A próbowałeś sprawdzić to od drugiej strony?", base);
    expect(curious.mood).toBe("curious");
    expect(curious.pitchHz).toBeGreaterThan(base.pitchHz);

    const warm = resolveSentenceEmotionProsody("Rozumiem, spokojnie ogarniemy to krok po kroku.", base);
    expect(warm.mood).toBe("warm");
    expect(warm.rate).toBeLessThan(base.rate);
    expect(warm.pitchHz).toBeLessThan(base.pitchHz);

    const punchy = resolveSentenceEmotionProsody("O, dobry trop.", base);
    expect(punchy.mood).toBe("punchy");
  });

  it("detectLiveVoiceIntent obsługuje głosowe włączanie i wyłączanie trybu 18+ bez filtra", () => {
    expect(detectLiveVoiceIntent("Włącz tryb 18+ bez filtra")).toMatchObject({
      type: "toggle_unfiltered",
      enabled: true,
    });
    expect(detectLiveVoiceIntent("Zdejmij cenzurę")).toMatchObject({
      type: "toggle_unfiltered",
      enabled: true,
    });
    expect(detectLiveVoiceIntent("Wyłącz tryb bez filtra")).toMatchObject({
      type: "toggle_unfiltered",
      enabled: false,
    });
  });

  it("buildLiveConversationPrompt obsługuje tryb 18+ i mieści się w kompaktowym limicie szybkiego prefillu", () => {
    const prompt = buildLiveConversationPrompt({
      persona: "natural",
      mode: "auto",
      compact: true,
      cameraActive: true,
      unfiltered: true,
    });
    expect(prompt).toContain("TRYB 18+ BEZ FILTRA");
    expect(prompt).toContain("pierwszych 4–6 słowach");
    expect(prompt.length).toBeLessThan(1900);

    const chunker = new LiveSentenceStreamChunker();
    const first = chunker.push("O, świetny pomysł, zaraz rozłożymy go na konkretne kroki i liczby ");
    expect(first.length).toBe(1);
    expect(first[0].length).toBeLessThanOrEqual(60);
  });
});

describe("Hyper-Live 3.0 — Modal Voice auto-wiring (TTS + STT) i Hybrid Smart Credit-Saver", () => {
  it("resolveLiveNeuralSynthesizer automatycznie podpina Modal Voice nawet w trybie system i przekazuje mikro-prozodię", async () => {
    const capturedBodies: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body || "{}")));
        return new Response(new Blob(["mock-mp3-data"], { type: "audio/mpeg" }), { status: 200 });
      }),
    );

    const settings = {
      ...store.settings,
      speak: true,
      voiceMode: "system",
      modalVoiceUrl: "https://demo--jarvis-voice-web.modal.run",
      colabTtsVoice: "pl-PL-ZofiaNeural",
      keys: { ...noKeys, modal: "demo-modal-tok" },
    } as unknown as Settings;

    const resolved = resolveLiveNeuralSynthesizer(settings, resolveLiveProsody("natural", 1.0));
    expect(resolved).not.toBeNull();
    expect(resolved?.engine).toContain("Modal Voice");
    expect(resolved?.engine).toContain("Zofia");

    const blob = await resolved!.synth("Wow, to brzmi niesamowicie!", new AbortController().signal);
    expect(blob).not.toBeNull();
    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].voice).toBe("pl-PL-ZofiaNeural");
    expect(capturedBodies[0].pitch_hz).toBeGreaterThan(0);
    expect(capturedBodies[0].exaggeration).toBeGreaterThanOrEqual(0.6);
  });

  it("transcribeAudio korzysta z Modal Voice Whisper (/v1/stt) bez wymaganego klucza Groq", async () => {
    let calledUrl = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calledUrl = String(url);
        return new Response(JSON.stringify({ text: "Hej Jarvis, ruszamy!", language: "pl", latency_ms: 140 }), {
          status: 200,
        });
      }),
    );

    store.setSettings({
      modalVoiceUrl: "https://demo--jarvis-voice-web.modal.run",
      keys: { ...noKeys, modal: "demo-modal-tok" },
      localStt: false,
    });

    const out = await transcribeAudio(new Blob(["audio-bytes-0123456789"], { type: "audio/webm" }), "pl");
    expect(calledUrl).toContain("demo--jarvis-voice-web.modal.run/v1/stt");
    expect("text" in out && out.text).toBe("Hej Jarvis, ruszamy!");
  });

  it("Hybrid Smart Credit-Saver oszczędza kredyty Modal Serverless na prostych pytaniach, a 18+ i złożone wysyła na flagowe GPU", () => {
    setColabBudgetConfig({ smartCuSaver: true });
    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: "https://demo--jarvis-brain-serve.modal.run/v1",
      keys: { ...noKeys, modal: "demo-modal-tok", groq: "demo-groq-tok" },
      unfilteredLocal: false,
      freeMode: false,
      onDeviceOnly: false,
    });

    const simpleOrder = routeOrder([{ role: "user", content: "Hej, co tam?" }]);
    expect(simpleOrder[0].provider).toBe("groq");
    expect(simpleOrder.some((x) => x.provider === "modal")).toBe(true);

    // Tryb 18+ bez filtra → ZAWSZE bezpośrednio na flagowe GPU bez cenzury
    store.setSettings({ unfilteredLocal: true });
    const uncOrder = routeOrder([{ role: "user", content: "Hej, co tam?" }]);
    expect(uncOrder[0].provider).toBe("modal");
  });
});

describe("Hyper-Live 3.0 — Katalog flagowców 1150 CU (Colab + Modal) i poprawność plików deploy", () => {
  it("PROVIDERS.modal i COLAB_MODEL_CATALOG zawierają flagowe modele 24B/35B-MoE/70B/72B", () => {
    const modalIds = PROVIDERS.modal.models.map((m) => m.id);
    const colabIds = COLAB_MODEL_CATALOG.map((m) => m.id);
    for (const id of [
      "dphn/Dolphin-Mistral-24B-Venice-Edition",
      "TheDrummer/Cydonia-24B-v4.3",
      "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
      "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
      "Sao10K/L3.3-70B-Euryale-v2.3",
      "Qwen/Qwen2.5-72B-Instruct-AWQ",
    ]) {
      expect(modalIds).toContain(id);
      expect(colabIds).toContain(id);
    }
  });

  it("deploy/modal_brain.py, deploy/modal_voice.py, deploy-modal.yml i JARVIS_COLAB_LIVE_PHONE.ipynb są spójne i mają poprawny AST", () => {
    const brainPy = fs.readFileSync(path.join(REPO_ROOT, "deploy", "modal_brain.py"), "utf8");
    const voicePy = fs.readFileSync(path.join(REPO_ROOT, "deploy", "modal_voice.py"), "utf8");
    const wfYml = fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "deploy-modal.yml"), "utf8");
    const nbRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");

    expect(brainPy).toContain("MODAL_BRAIN_PRESETS");
    expect(brainPy).toContain("dolphin-24b-uncensored");
    expect(brainPy).toContain("qwen3.6-35b-moe-uncensored");
    expect(brainPy).toContain("euryale-70b-uncensored");
    expect(brainPy).toContain("enable_gpu_snapshot");
    expect(voicePy).toContain("edge-tts");
    expect(voicePy).toContain("/v1/audio/speech");
    expect(voicePy).toContain("/v1/audio/transcriptions");
    expect(wfYml).toContain("brain_preset");
    expect(wfYml).toContain("tts_engine");
    expect(nbRaw).toContain("Sao10K/L3.3-70B-Euryale-v2.3");
    expect(nbRaw).toContain("Qwen/Qwen2.5-72B-Instruct-AWQ");

    const out = execFileSync(
      "python3",
      [
        "-c",
        `import ast; [ast.parse(open(p, encoding='utf-8').read(), filename=p) for p in ('deploy/modal_brain.py', 'deploy/modal_voice.py')]; print('PY_AST_OK')`,
      ],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    expect(out).toContain("PY_AST_OK");
  });
});
