import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AcousticBargeInDetector,
  computeAdaptiveSilenceMs,
  detectLiveVoiceIntent,
  LIVE_PACING_LIST,
  ProgressiveSpeechPipeline,
  resolveLiveNeuralSynthesizer,
  resolveLiveProsody,
  shapePolishForNeuralTts,
  suggestLiveFollowUps,
} from "../src/lib/liveVoicePro";
import { store } from "../src/lib/store";
import { formatForSpokenPolish } from "../src/lib/soulModes";
import { speechShape } from "../src/lib/voice";
import { buildLiveConversationPrompt, LiveSentenceStreamChunker } from "../src/lib/liveConversationIntelligence";

const REPO_ROOT = path.resolve(process.cwd());

describe("JARVIS Live Studio 2.0 — zero-gap prefetch TTS, acoustic barge-in, prosodia i komendy głosowe", () => {
  it("ProgressiveSpeechPipeline uruchamia prefetch zdania #2 RÓWNOLEGLE podczas odtwarzania zdania #1 i natychmiast przerywa po cancel()", async () => {
    const events: string[] = [];
    let releaseFirstPlay!: () => void;
    const firstPlayStarted = new Promise<void>((res) => {
      // resolved when chunk 1 starts playing
      releaseFirstPlay = res;
    });
    let finishFirstPlay!: (ok: boolean) => void;
    let playCall = 0;

    const synth = vi.fn(async (sentence: string, signal: AbortSignal) => {
      events.push(`synth_start:${sentence}`);
      if (signal.aborted) return null;
      return new Blob([sentence], { type: "audio/mpeg" });
    });

    const playBlob = vi.fn(async (blob: Blob, signal: AbortSignal) => {
      playCall += 1;
      const label = await blob.text();
      events.push(`play_start:${label}`);
      if (playCall === 1) {
        releaseFirstPlay();
        return await new Promise<boolean>((resolve) => {
          finishFirstPlay = resolve;
          signal.addEventListener("abort", () => resolve(false), { once: true });
        });
      }
      events.push(`play_end:${label}`);
      return true;
    });

    const fallbackSpeak = vi.fn(async () => {});
    const onFirstAudio = vi.fn();

    const pipe = new ProgressiveSpeechPipeline({
      synth,
      engineName: "Colab Neural Marek",
      playBlob,
      fallbackSpeak,
      onFirstAudio,
    });

    pipe.push("Zdanie pierwsze.");
    await firstPlayStarted;

    // Zdanie #1 wciąż gra — dokładamy zdanie #2 i sprawdzamy, że jego synteza rusza OD RAZU (0 ms czekania!)
    pipe.push("Zdanie drugie.");
    expect(events).toContain("synth_start:Zdanie drugie.");
    expect(events).not.toContain("play_start:Zdanie drugie.");
    expect(onFirstAudio).toHaveBeenCalledWith("Colab Neural Marek");

    // Kończymy zdanie #1 → zdanie #2 od razu gra z gotowego prefetchu
    finishFirstPlay(true);
    await pipe.finish();
    expect(events).toContain("play_start:Zdanie drugie.");
    expect(events).toContain("play_end:Zdanie drugie.");
    expect(fallbackSpeak).not.toHaveBeenCalled();
  });

  it("ProgressiveSpeechPipeline natychmiast przerywa po cancel() (Barge-In) i uruchamia fallback gdy neural zawiedzie", async () => {
    const abortedSignals: boolean[] = [];
    const pipeAbort = new ProgressiveSpeechPipeline({
      synth: async (_s, signal) => {
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            abortedSignals.push(true);
            resolve();
          }, { once: true });
        });
        return null;
      },
      playBlob: async () => true,
      fallbackSpeak: async () => {},
    });
    pipeAbort.push("To zostanie natychmiast przerwane.");
    pipeAbort.cancel();
    await pipeAbort.finish();
    expect(pipeAbort.isCancelled).toBe(true);
    expect(abortedSignals.length).toBe(1);

    // Fallback gdy pierwszy chunk neural zwraca null
    const spokenFallback: string[] = [];
    const pipeFallback = new ProgressiveSpeechPipeline({
      synth: async () => null,
      playBlob: async () => true,
      fallbackSpeak: async (s) => { spokenFallback.push(s); },
    });
    pipeFallback.push("Zdanie awaryjne.");
    await pipeFallback.finish();
    expect(spokenFallback).toEqual(["Zdanie awaryjne."]);
  });

  it("AcousticBargeInDetector odrzuca okno startu i echo głośnika, a łapie realny głos człowieka w ~140 ms", () => {
    const det = new AcousticBargeInDetector({
      minThreshold: 0.068,
      echoRejectionFactor: 0.42,
      minHotFrames: 4,
      graceMs: 360,
    });
    det.beginSpeaking(1000);

    // 1) W oknie ochronnym (< 360 ms) nawet głośny trzask NIE przerywa
    expect(det.feed(0.5, 0.1, 1100)).toBe(false);
    expect(det.feed(0.5, 0.1, 1300)).toBe(false);

    // 2) Po oknie ochronnym: echo z głośnika (speakerLevel=0.60 → próg 0.252) przy mic=0.18 NIE wyzwala barge-in
    for (let i = 0; i < 6; i++) {
      expect(det.feed(0.18, 0.6, 1500 + i * 35)).toBe(false);
    }

    // 3) Prawdziwy głos użytkownika ponad echem (mic=0.32 > 0.252) przez 4 ramki (140 ms) → Barge-In!
    expect(det.feed(0.32, 0.6, 1800)).toBe(false);
    expect(det.feed(0.34, 0.6, 1835)).toBe(false);
    expect(det.feed(0.35, 0.6, 1870)).toBe(false);
    expect(det.feed(0.33, 0.6, 1905)).toBe(true);
  });

  it("computeAdaptiveSilenceMs dopasowuje czas ciszy do profilu i wydłuża okno przy dłuższej myśli", () => {
    expect(LIVE_PACING_LIST.map((p) => p.id)).toEqual(["fast", "balanced", "patient"]);
    expect(computeAdaptiveSilenceMs("fast", 900)).toBe(550);
    expect(computeAdaptiveSilenceMs("fast", 3200)).toBe(780);
    expect(computeAdaptiveSilenceMs("balanced", 1200)).toBe(750);
    expect(computeAdaptiveSilenceMs("balanced", 3500)).toBe(1080);
    expect(computeAdaptiveSilenceMs("patient", 1000)).toBe(1200);
    expect(computeAdaptiveSilenceMs("patient", 4000)).toBe(1650);
  });

  it("formatForSpokenPolish i speechShape/shapePolishForNeuralTts nie ucinają liczb (3.3 V, 4.7 kΩ) i naturalnie czytają jednostki SI", () => {
    const sample = "Sprawdź np. rezystor 4.7 kΩ oraz napięcie 3.3 V na STM32. Potem zmierz 100 nF przy 24 GB VRAM i 120 ms.";
    const formatted = formatForSpokenPolish(sample, 1);
    expect(formatted).toBe("Sprawdź np. rezystor 4.7 kΩ oraz napięcie 3.3 V na STM32.");

    const shaped = speechShape("Użyj 4.7 kΩ, 100 nF, 3.3 V, 24 GB i 120 ms przy 90 km/h");
    expect(shaped).toContain("4,7 kilooma");
    expect(shaped).toContain("100 nanofarada");
    expect(shaped).toContain("3,3 wolta");
    expect(shaped).toContain("24 gigabajtów");
    expect(shaped).toContain("120 milisekund");
    expect(shaped).toContain("90 kilometrów na godzinę");

    const neuralShaped = shapePolishForNeuralTts("**Test** `3.3 V` oraz 4.7 kΩ 🚀 ≈ 100 nF");
    expect(neuralShaped).toContain("3,3 wolta");
    expect(neuralShaped).toContain("4,7 kilooma");
    expect(neuralShaped).toContain("około 100 nanofarada");
    expect(neuralShaped).not.toContain("**");
    expect(neuralShaped).not.toContain("🚀");
  });

  it("resolveLiveProsody, detectLiveVoiceIntent i suggestLiveFollowUps obsługują polskie polecenia i prozodię", () => {
    expect(resolveLiveProsody("mentor", 1.0).pitchHz).toBe(-2);
    expect(resolveLiveProsody("engineer", 1.0).rate).toBeGreaterThan(1.0);

    expect(detectLiveVoiceIntent("Zmień głos na Zofię")).toMatchObject({
      type: "switch_voice",
      voice: "pl-PL-ZofiaNeural",
    });
    expect(detectLiveVoiceIntent("Mów trochę szybciej")).toMatchObject({
      type: "adjust_speed",
      delta: 0.12,
    });
    expect(detectLiveVoiceIntent("Przełącz na tryb Polimaty")).toMatchObject({
      type: "switch_persona",
      persona: "polymath",
    });
    expect(detectLiveVoiceIntent("Nie przerywaj mi, daj mi pomyśleć")).toMatchObject({
      type: "set_pacing",
      pacing: "patient",
    });
    expect(detectLiveVoiceIntent("Zapamiętaj, że mój projekt używa STM32H7")).toMatchObject({
      type: "remember_fact",
      fact: "mój projekt używa STM32H7",
    });
    expect(detectLiveVoiceIntent("Spójrz na tę płytkę, co tu jest spalone?")).toEqual({
      type: "vision_look",
    });

    const fuEng = suggestLiveFollowUps("Na linii I2C w STM32 brakuje rezystorów pull-up.", "engineer");
    expect(fuEng.length).toBe(3);
    expect(fuEng[0].label).toContain("Konkretny krok");

    const camPrompt = buildLiveConversationPrompt({ persona: "natural", mode: "auto", cameraActive: true, compact: true });
    expect(camPrompt).toContain("KAMERA NA ŻYWO AKTYWNA");
    expect(camPrompt.length).toBeLessThan(1900);

    // Szybszy pierwszy chunk w LiveSentenceStreamChunker (domyślnie 72 znaki)
    const fastChunker = new LiveSentenceStreamChunker();
    const first = fastChunker.push("To bardzo ciekawe zjawisko w fizyce kwantowej, które w praktyce zmienia sposób działania ");
    expect(first.length).toBe(1);
    expect(first[0].length).toBeLessThanOrEqual(80);
  });

  it("kod liveVoicePro.ts jest w 100% ES2019 safe (brak lookbehind i Unicode property escapes), a notatnik Colab ma streaming TTS + pitch + polski Whisper prompt", () => {
    const proSrc = fs
      .readFileSync(path.join(REPO_ROOT, "src", "lib", "liveVoicePro.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(proSrc).not.toMatch(/\(\?<[=!]/);
    expect(proSrc).not.toMatch(/\\p\{/);

    const nbRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    expect(nbRaw).toContain("colab-edge-neural-stream");
    expect(nbRaw).toContain("pitch_hz");
    expect(nbRaw).toContain("tts_cache");
    expect(nbRaw).toContain("condition_on_previous_text=False");
    expect(nbRaw).toContain("initial_prompt=pl_prompt");
  });

  it("resolveLiveNeuralSynthesizer wybiera szybki Modal Voice także w trybie gemini, a detectLiveVoiceIntent łapie głośność/Grok/autonomię/tło", () => {
    const resolved = resolveLiveNeuralSynthesizer(
      {
        ...store.settings,
        voiceMode: "gemini",
        speak: true,
        modalVoiceUrl: "https://example--jarvis-voice-voiceservice-web.us-east.modal.run",
        keys: { ...store.settings.keys, modal: "jvllm_test_key" },
      },
      resolveLiveProsody("natural", 1.0),
    );
    expect(resolved?.engine).toContain("Modal Voice");

    expect(detectLiveVoiceIntent("zrób ciszej")).toMatchObject({ type: "volume_control", action: "down" });
    expect(detectLiveVoiceIntent("ustaw głośność na 35%")).toMatchObject({ type: "volume_control", action: "set", percent: 35 });
    expect(detectLiveVoiceIntent("wycisz telefon")).toMatchObject({ type: "volume_control", action: "silent" });
    expect(detectLiveVoiceIntent("przełącz na Groka")).toMatchObject({ type: "switch_provider", provider: "xai" });
    expect(detectLiveVoiceIntent("włącz pełną autonomię")).toMatchObject({ type: "set_autonomy", profile: "FULL" });
    expect(detectLiveVoiceIntent("włącz działanie w tle")).toMatchObject({ type: "toggle_background", enabled: true });
  });
});
