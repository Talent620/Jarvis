/**
 * JARVIS 7.0 — Desktop Always-On Wake-Word („Hej Jarvis”)
 *
 * Uzupełnia Androidowy `src/lib/wakeword.ts` o pasywny nasłuch słowa-klucza w Electronie/przeglądarce.
 * - Rozpoznaje polskie i angielskie frazy („hej jarvis”, „hey jarvis”, „słuchaj jarvis”, „ok jarvis”, „dżarwis”).
 * - Automatycznie pauzuje podczas mówienia TTS (`isSpeaking()`) i aktywnej rozmowy Live (zero sprzężenia zwrotnego).
 * - Samorestartuje się z bezpiecznym cooldownem (min. 1.5 s), gdy Web Speech API cicho zakończy sesję.
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode, zero replaceAll, zero at()).
 */
import { isSpeaking } from "./speakingState";
import { stopSpeaking } from "./voice";
import { cancelGeneration } from "./generation";
import { abortActiveUnifiedGatewayCalls } from "./unifiedLlmGateway";
import { prewarmLikelyDomainModules } from "./toolSelector";
import { playSynapticCue } from "./omni/synapticSoundscape";

export interface WakeCommandResult {
  triggered: boolean;
  triggerPhrase: string;
  remainder: string;
}

export interface DesktopWakeState {
  enabled: boolean;
  listening: boolean;
  supported: boolean;
  mode?: "web_speech" | "vad_stt";
  pausedReason: string | null;
  lastTriggerAt: number;
  lastTranscript: string;
  error: string | null;
}

type WakeListener = (state: DesktopWakeState) => void;
type WakeTriggerHandler = (res: WakeCommandResult) => void;

const WAKE_RE = /(?:^|\s)(hej\s+jarvis|hey\s+jarvis|ok\s+jarvis|s[lł]uchaj\s+jarvis|d[zż]arwis(?:ie)?|jarvisie|jarvis)[,.!?:;\s]*(.*)$/i;

/**
 * Czysty parser frazy wybudzającej — 100% testowalny bez mikrofonu.
 */
export function extractWakeCommand(transcript: string): WakeCommandResult {
  const clean = String(transcript || "").replace(/\s+/g, " ").trim();
  if (!clean) return { triggered: false, triggerPhrase: "", remainder: "" };
  const m = WAKE_RE.exec(clean);
  if (!m) return { triggered: false, triggerPhrase: "", remainder: "" };
  const phrase = String(m[1] || "").trim().toLowerCase();
  const remainder = String(m[2] || "").replace(/^[,.:;!?\s]+/, "").trim();
  // Zapobiegaj fałszywemu wybudzeniu, gdy ktoś w środku długiego zdania tylko wymienił samo "jarvis" bez początku/komendy.
  if (phrase === "jarvis" && clean.length > 48 && !/^jarvis\b/i.test(clean)) {
    return { triggered: false, triggerPhrase: "", remainder: "" };
  }
  return { triggered: true, triggerPhrase: phrase, remainder };
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function getSpeechRecCtor(): (new () => SpeechRecLike) | null {
  try {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  } catch {
    return null;
  }
}

/**
 * Czysta funkcja obliczania energii RMS (0..1) próbek PCM — 100% testowalna i ES2019-safe.
 */
export function computePcmRms(samples: ArrayLike<number>): number {
  const n = samples ? samples.length : 0;
  if (n <= 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = Number(samples[i] || 0);
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / n);
}

const VAD_RMS_THRESHOLD = 0.024;
const VAD_BARGE_IN_RMS_THRESHOLD = 0.045;
const VAD_BARGE_IN_MIN_MS = 185;
const VAD_SAMPLE_MS = 80;
const VAD_TRIGGER_FRAMES = 2;
const VAD_SILENCE_STOP_MS = 550;
const VAD_MAX_CLIP_MS = 3400;

export interface DuplexBargeInEvent {
  at: number;
  reason: string;
  abortedGatewayCalls: number;
  ttsStopped: boolean;
}

type BargeInListener = (ev: DuplexBargeInEvent) => void;
type BargeInTranscriptHandler = (transcript: string) => void;

/**
 * Deterministyczny detektor pełnego dupleksu Barge-In:
 * wyzwala przerwanie TTS i LLM dopiero po ciągłej mowie użytkownika (> 180 ms) ponad progiem
 * odpornym na echo (`thresholdRms = 0.045`), ignorując krótkie trzaski (< 180 ms).
 */
export class DuplexBargeInDetector {
  readonly thresholdRms: number;
  readonly minContinuousSpeechMs: number;
  readonly cooldownMs: number;
  private speechMs = 0;
  private dipGraceFrames = 0;
  private lastTriggerAt = 0;

  constructor(opts: { thresholdRms?: number; minContinuousSpeechMs?: number; cooldownMs?: number } = {}) {
    this.thresholdRms = typeof opts.thresholdRms === "number" ? opts.thresholdRms : VAD_BARGE_IN_RMS_THRESHOLD;
    this.minContinuousSpeechMs = typeof opts.minContinuousSpeechMs === "number" ? opts.minContinuousSpeechMs : VAD_BARGE_IN_MIN_MS;
    this.cooldownMs = typeof opts.cooldownMs === "number" ? opts.cooldownMs : 600;
  }

  feedFrame(rms: number, frameDurationMs: number, ttsActive: boolean, now = Date.now()): boolean {
    if (!ttsActive) {
      this.speechMs = 0;
      this.dipGraceFrames = 0;
      return false;
    }
    if (this.lastTriggerAt > 0 && now - this.lastTriggerAt < this.cooldownMs) {
      return false;
    }
    const dur = Math.max(1, Number(frameDurationMs) || 0);
    if (rms >= this.thresholdRms) {
      this.speechMs += dur;
      this.dipGraceFrames = 0;
      if (this.speechMs >= this.minContinuousSpeechMs) {
        this.speechMs = 0;
        this.dipGraceFrames = 0;
        this.lastTriggerAt = now;
        return true;
      }
      return false;
    }
    // Tolerancja pojedynczej ramki zawahania między sylabami, potem twardy reset.
    if (this.speechMs > 0 && this.dipGraceFrames < 1 && rms >= this.thresholdRms * 0.65) {
      this.dipGraceFrames += 1;
      return false;
    }
    this.speechMs = 0;
    this.dipGraceFrames = 0;
    return false;
  }

  reset(): void {
    this.speechMs = 0;
    this.dipGraceFrames = 0;
    this.lastTriggerAt = 0;
  }
}

const duplexBargeInDetector = new DuplexBargeInDetector();
const bargeInListeners = new Set<BargeInListener>();
let bargeInTranscriptHandler: BargeInTranscriptHandler | null = null;
let vadBargeInCaptureActive = false;

export function subscribeDuplexBargeIn(cb: BargeInListener): () => void {
  bargeInListeners.add(cb);
  return () => {
    bargeInListeners.delete(cb);
  };
}

/**
 * Natychmiastowo przerywa mowę TTS, bieżącą generację oraz aktywne strumienie UnifiedLLMGateway.
 */
export function triggerDuplexBargeIn(reason = "voice_barge_in"): DuplexBargeInEvent {
  let ttsStopped = false;
  try {
    stopSpeaking();
    ttsStopped = true;
  } catch {
    ttsStopped = false;
  }
  try {
    cancelGeneration();
  } catch {
    /* ignore */
  }
  const abortedGatewayCalls = abortActiveUnifiedGatewayCalls(reason);
  const event: DuplexBargeInEvent = {
    at: Date.now(),
    reason,
    abortedGatewayCalls,
    ttsStopped,
  };
  bargeInListeners.forEach((cb) => {
    try {
      cb(event);
    } catch {
      /* isolate */
    }
  });
  return event;
}

function hasVadSttSupport(): boolean {
  try {
    return (
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      typeof window !== "undefined" &&
      typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder !== "undefined"
    );
  } catch {
    return false;
  }
}

/**
 * Stały bufor kołowy PCM (domyślnie 8960 próbek = 560 ms przy 16 kHz)
 * zachowujący początek słowa wybudzającego („Hej…”) przed przekroczeniem progu VAD.
 * 100% ES2019 safe.
 */
export class Float32PreRollRingBuffer {
  private readonly buf: Float32Array;
  private writeIdx = 0;
  private filled = 0;

  constructor(capacity = 8960) {
    const cap = Math.max(1, Math.floor(capacity));
    this.buf = new Float32Array(cap);
  }

  get size(): number {
    return this.filled;
  }

  push(chunk: ArrayLike<number>): void {
    const len = chunk ? chunk.length : 0;
    const cap = this.buf.length;
    for (let i = 0; i < len; i += 1) {
      this.buf[this.writeIdx] = Number(chunk[i] || 0);
      this.writeIdx += 1;
      if (this.writeIdx >= cap) this.writeIdx = 0;
      if (this.filled < cap) this.filled += 1;
    }
  }

  snapshot(): Float32Array {
    const out = new Float32Array(this.filled);
    if (this.filled === 0) return out;
    const cap = this.buf.length;
    const start = this.filled < cap ? 0 : this.writeIdx;
    for (let i = 0; i < this.filled; i += 1) {
      out[i] = this.buf[(start + i) % cap];
    }
    return out;
  }

  clear(): void {
    this.writeIdx = 0;
    this.filled = 0;
  }
}

/**
 * Lekki downsampler uśredniający (box-filter) z częstotliwości wejściowej (np. 48 kHz / 44.1 kHz) do 16 kHz.
 */
export function downsampleFloat32To16k(input: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (!input || input.length === 0) return new Float32Array(0);
  if (!inputSampleRate || inputSampleRate <= targetRate) {
    return new Float32Array(input);
  }
  const ratio = inputSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
    }
    out[i] = sum / (end - start);
  }
  return out;
}

/**
 * Skleja ramki Float32 PCM (16 kHz mono) w poprawny plik RIFF/WAVE (16-bit PCM).
 */
export function encodePcm16kToWavBlob(chunks16k: Float32Array[], sampleRate = 16000): Blob {
  let totalSamples = 0;
  for (let i = 0; i < chunks16k.length; i += 1) {
    totalSamples += chunks16k[i].length;
  }
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  let pos = 44;
  for (let c = 0; c < chunks16k.length; c += 1) {
    const ch = chunks16k[c];
    for (let i = 0; i < ch.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, ch[i]));
      view.setInt16(pos, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
      pos += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

let recognition: SpeechRecLike | null = null;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let triggerHandler: WakeTriggerHandler | null = null;
let externalPauseCheck: (() => boolean) | null = null;
const listeners = new Set<WakeListener>();

// Zasoby silnika Energy-VAD + STT (fallback dla Electrona na Linuxie bez Google Speech API)
let vadStream: MediaStream | null = null;
let vadAudioCtx: AudioContext | null = null;
let vadTimer: ReturnType<typeof setInterval> | null = null;
let vadRecorder: MediaRecorder | null = null;
let vadProcessor: ScriptProcessorNode | null = null;
let vadSilentGain: GainNode | null = null;
let vadPreRollRing = new Float32PreRollRingBuffer(8960);
let vadCapturedChunks: Float32Array[] = [];
let vadCapturingPcm = false;
let vadBusy = false;
let vadSpeechFrames = 0;
let vadSilenceMs = 0;
let vadClipStartAt = 0;
let vadStarting = false;
let webSpeechFailedCount = 0;

let state: DesktopWakeState = {
  enabled: false,
  listening: false,
  supported: Boolean(getSpeechRecCtor()) || hasVadSttSupport(),
  mode: getSpeechRecCtor() ? "web_speech" : "vad_stt",
  pausedReason: null,
  lastTriggerAt: 0,
  lastTranscript: "",
  error: null,
};

function emit(): void {
  const snap = getDesktopWakeState();
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* ignore */
    }
  });
}

export function getDesktopWakeState(): DesktopWakeState {
  return { ...state, supported: Boolean(getSpeechRecCtor()) || hasVadSttSupport() };
}

export function subscribeDesktopWake(cb: WakeListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function configureDesktopWakeHandlers(opts: {
  onTrigger?: WakeTriggerHandler;
  onBargeInTranscript?: BargeInTranscriptHandler;
  isExternallyPaused?: () => boolean;
}): void {
  if (opts.onTrigger) triggerHandler = opts.onTrigger;
  if (opts.onBargeInTranscript) bargeInTranscriptHandler = opts.onBargeInTranscript;
  if (opts.isExternallyPaused) externalPauseCheck = opts.isExternallyPaused;
}

function teardownVadResources(): void {
  if (vadTimer) {
    clearInterval(vadTimer);
    vadTimer = null;
  }
  if (vadProcessor) {
    try {
      vadProcessor.onaudioprocess = null;
      vadProcessor.disconnect();
    } catch {
      /* ignore */
    }
    vadProcessor = null;
  }
  if (vadSilentGain) {
    try {
      vadSilentGain.disconnect();
    } catch {
      /* ignore */
    }
    vadSilentGain = null;
  }
  vadPreRollRing.clear();
  vadCapturedChunks = [];
  vadCapturingPcm = false;
  if (vadRecorder) {
    try {
      if (vadRecorder.state !== "inactive") vadRecorder.stop();
    } catch {
      /* ignore */
    }
    vadRecorder = null;
  }
  if (vadStream) {
    try {
      const tracks = vadStream.getTracks();
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].stop();
      }
    } catch {
      /* ignore */
    }
    vadStream = null;
  }
  if (vadAudioCtx) {
    try {
      void vadAudioCtx.close().catch(() => {});
    } catch {
      /* ignore */
    }
    vadAudioCtx = null;
  }
  vadBusy = false;
  vadStarting = false;
  vadSpeechFrames = 0;
  vadSilenceMs = 0;
  vadClipStartAt = 0;
}

function beginVadSttFallback(): void {
  if (!state.enabled || vadStarting || vadTimer || vadProcessor || vadStream) return;
  if (!hasVadSttSupport()) {
    state = { ...state, listening: false, mode: "vad_stt", error: "Brak wsparcia SpeechRecognition / mikrofonu (MediaRecorder) w tej sesji." };
    emit();
    return;
  }
  vadStarting = true;
  state = { ...state, mode: "vad_stt", error: null };
  emit();
  navigator.mediaDevices
    .getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    .then((stream) => {
      vadStarting = false;
      if (!state.enabled) {
        const tracks = stream.getTracks();
        for (let i = 0; i < tracks.length; i++) tracks[i].stop();
        return;
      }
      vadStream = stream;
      const AudioCtx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        teardownVadResources();
        state = { ...state, listening: false, error: "Brak AudioContext dla nasłuchu VAD." };
        emit();
        return;
      }
      const ctx = new AudioCtx();
      vadAudioCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);

      const dispatchWakeBlob = (blob: Blob, fromBargeIn = false) => {
        if (!state.enabled || blob.size < 900 || vadBusy) return;
        vadBusy = true;
        import("./transcribe")
          .then((mod) => mod.transcribeAudio(blob, "pl"))
          .then((res) => {
            if (!state.enabled || (!fromBargeIn && isSpeaking()) || (externalPauseCheck && externalPauseCheck())) return;
            if ("text" in res && res.text && res.text.trim()) {
              const text = res.text.trim();
              prewarmLikelyDomainModules(text);
              state = { ...state, lastTranscript: text, error: null };
              if (fromBargeIn && bargeInTranscriptHandler) {
                playSynapticCue("wand_connect");
                emit();
                bargeInTranscriptHandler(text);
                return;
              }
              const parsed = extractWakeCommand(text);
              if (parsed.triggered) {
                const now = Date.now();
                if (now - state.lastTriggerAt >= 2500) {
                  state = { ...state, lastTriggerAt: now, pausedReason: null };
                  playSynapticCue("wand_connect");
                  emit();
                  if (triggerHandler) triggerHandler(parsed);
                }
              } else if (fromBargeIn && triggerHandler) {
                state = { ...state, lastTriggerAt: Date.now(), pausedReason: null };
                emit();
                triggerHandler({ triggered: true, triggerPhrase: "barge_in", remainder: text });
              }
            }
          })
          .catch(() => {
            /* Cicha odporność na chwilowy błąd STT w tle */
          })
          .then(() => {
            vadBusy = false;
          });
      };

      // Ścieżka preferowana dla Jabra Link 370 / PipeWire:
      // ciągły bufor kołowy pre-roll 560 ms (zero zamykania/otwierania urządzenia, zero ucinania "Hej…")
      if (typeof ctx.createScriptProcessor === "function") {
        vadPreRollRing = new Float32PreRollRingBuffer(8960);
        vadCapturedChunks = [];
        vadCapturingPcm = false;
        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        vadProcessor = proc;
        vadSilentGain = silentGain;

        const finishPcmClip = () => {
          if (!vadCapturingPcm) return;
          vadCapturingPcm = false;
          const fromBargeIn = vadBargeInCaptureActive;
          vadBargeInCaptureActive = false;
          const chunks = vadCapturedChunks;
          vadCapturedChunks = [];
          if (!chunks.length) return;
          dispatchWakeBlob(encodePcm16kToWavBlob(chunks, 16000), fromBargeIn);
        };

        proc.onaudioprocess = (ev) => {
          if (!state.enabled) {
            teardownVadResources();
            return;
          }
          const inData = ev.inputBuffer.getChannelData(0);
          const rms = computePcmRms(inData);
          const chunk16 = downsampleFloat32To16k(inData, ctx.sampleRate || 48000);
          const frameMs = Math.max(10, Math.round((chunk16.length / 16000) * 1000));

          if (externalPauseCheck && externalPauseCheck()) {
            vadSpeechFrames = 0;
            duplexBargeInDetector.reset();
            vadPreRollRing.clear();
            if (vadCapturingPcm) {
              vadCapturingPcm = false;
              vadBargeInCaptureActive = false;
              vadCapturedChunks = [];
            }
            if (state.pausedReason !== "Aktywna rozmowa Live") {
              state = { ...state, pausedReason: "Aktywna rozmowa Live" };
              emit();
            }
            return;
          }

          // Pełny dupleks Barge-In podczas mówienia TTS: nie czyścimy pre-roll 560 ms!
          if (isSpeaking() && !vadCapturingPcm) {
            vadPreRollRing.push(chunk16);
            if (duplexBargeInDetector.feedFrame(rms, frameMs, true)) {
              triggerDuplexBargeIn("vad_duplex_barge_in");
              vadCapturingPcm = true;
              vadBargeInCaptureActive = true;
              vadClipStartAt = Date.now();
              vadSilenceMs = 0;
              vadCapturedChunks = [vadPreRollRing.snapshot()];
              if (state.pausedReason) {
                state = { ...state, pausedReason: null };
                emit();
              }
            }
            return;
          }
          duplexBargeInDetector.reset();
          if (state.pausedReason) {
            state = { ...state, pausedReason: null };
            emit();
          }

          if (!vadCapturingPcm) {
            vadPreRollRing.push(chunk16);
            if (rms >= VAD_RMS_THRESHOLD) {
              vadSpeechFrames += 1;
              if (!vadBusy && vadSpeechFrames >= VAD_TRIGGER_FRAMES) {
                vadCapturingPcm = true;
                vadClipStartAt = Date.now();
                vadSilenceMs = 0;
                vadCapturedChunks = [vadPreRollRing.snapshot()];
              }
            } else {
              vadSpeechFrames = 0;
            }
          } else {
            vadCapturedChunks.push(chunk16);
            if (rms >= VAD_RMS_THRESHOLD) {
              vadSilenceMs = 0;
            } else {
              vadSilenceMs += frameMs;
            }
            const elapsed = Date.now() - vadClipStartAt;
            if (vadSilenceMs >= VAD_SILENCE_STOP_MS || elapsed >= VAD_MAX_CLIP_MS) {
              finishPcmClip();
            }
          }
        };

        src.connect(proc);
        proc.connect(silentGain);
        silentGain.connect(ctx.destination);
        state = { ...state, listening: true, mode: "vad_stt", pausedReason: null, error: null };
        emit();
        return;
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const pcmBuf = new Float32Array(analyser.fftSize);

      const startClip = () => {
        if (!vadStream || vadRecorder || vadBusy || !state.enabled) return;
        try {
          const chunks: BlobPart[] = [];
          const rec = new MediaRecorder(vadStream);
          vadRecorder = rec;
          vadClipStartAt = Date.now();
          vadSilenceMs = 0;
          rec.ondataavailable = (ev) => {
            if (ev && ev.data && ev.data.size > 0) chunks.push(ev.data);
          };
          rec.onstop = () => {
            if (vadRecorder === rec) vadRecorder = null;
            if (!state.enabled || !chunks.length) return;
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            dispatchWakeBlob(blob);
          };
          rec.start();
        } catch {
          vadRecorder = null;
        }
      };

      const stopClip = () => {
        if (!vadRecorder) return;
        try {
          if (vadRecorder.state !== "inactive") vadRecorder.stop();
        } catch {
          vadRecorder = null;
        }
      };

      vadTimer = setInterval(() => {
        if (!state.enabled) {
          teardownVadResources();
          return;
        }
        if (isSpeaking() || (externalPauseCheck && externalPauseCheck())) {
          vadSpeechFrames = 0;
          if (vadRecorder) stopClip();
          if (state.pausedReason !== "Aktywna rozmowa Live") {
            state = { ...state, pausedReason: "Aktywna rozmowa Live" };
            emit();
          }
          return;
        }
        if (state.pausedReason) {
          state = { ...state, pausedReason: null };
          emit();
        }
        analyser.getFloatTimeDomainData(pcmBuf);
        const rms = computePcmRms(pcmBuf);
        if (rms >= VAD_RMS_THRESHOLD) {
          vadSpeechFrames += 1;
          vadSilenceMs = 0;
          if (!vadRecorder && !vadBusy && vadSpeechFrames >= VAD_TRIGGER_FRAMES) {
            startClip();
          }
        } else {
          vadSpeechFrames = 0;
          if (vadRecorder) {
            vadSilenceMs += VAD_SAMPLE_MS;
          }
        }
        if (vadRecorder) {
          const elapsed = Date.now() - vadClipStartAt;
          if (vadSilenceMs >= VAD_SILENCE_STOP_MS || elapsed >= VAD_MAX_CLIP_MS) {
            stopClip();
          }
        }
      }, VAD_SAMPLE_MS);

      state = { ...state, listening: true, mode: "vad_stt", pausedReason: null, error: null };
      emit();
    })
    .catch((err) => {
      vadStarting = false;
      state = {
        ...state,
        enabled: false,
        listening: false,
        mode: "vad_stt",
        error: `Brak dostępu do mikrofonu dla „Hej Jarvis”: ${err && err.message ? err.message : String(err)}`,
      };
      emit();
    });
}

function scheduleRestart(delayMs = 1600): void {
  if (restartTimer) clearTimeout(restartTimer);
  if (!state.enabled) return;
  if (state.mode === "vad_stt") return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (state.enabled) beginRecognition();
  }, Math.max(1500, delayMs));
}

function beginRecognition(): void {
  const Ctor = getSpeechRecCtor();
  if (!Ctor) {
    beginVadSttFallback();
    return;
  }
  if (state.mode === "vad_stt" && webSpeechFailedCount > 0) {
    beginVadSttFallback();
    return;
  }
  if (externalPauseCheck && externalPauseCheck()) {
    state = { ...state, listening: false, pausedReason: "Aktywna rozmowa Live" };
    emit();
    scheduleRestart(2500);
    return;
  }
  try {
    if (recognition) {
      recognition.onend = null;
      recognition.stop();
    }
  } catch {
    /* ignore */
  }
  try {
    const rec = new Ctor();
    rec.lang = "pl-PL";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      if (!state.enabled || isSpeaking() || (externalPauseCheck && externalPauseCheck())) return;
      webSpeechFailedCount = 0;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (!res || !res[0]) continue;
        const text = String(res[0].transcript || "").trim();
        if (!text) continue;
        state = { ...state, lastTranscript: text };
        const parsed = extractWakeCommand(text);
        if (parsed.triggered) {
          const now = Date.now();
          if (now - state.lastTriggerAt < 2500) continue;
          // Gdy mamy dalszą komendę, poczekaj na wynik końcowy (isFinal) lub zaakceptuj samo "Hej Jarvis".
          if (parsed.remainder && !res.isFinal) continue;
          state = { ...state, lastTriggerAt: now, pausedReason: null };
          playSynapticCue("wand_connect");
          emit();
          if (triggerHandler) triggerHandler(parsed);
        }
      }
    };
    rec.onerror = (ev) => {
      const errCode = String((ev && ev.error) || "unknown");
      if (errCode === "not-allowed") {
        state = { ...state, enabled: false, listening: false, error: "Brak zgody na mikrofon dla „Hej Jarvis”." };
        emit();
        return;
      }
      // W Electronie na Linuxie Web Speech API zwraca `network` lub `service-not-allowed` (brak kluczy Google Chrome).
      // Płynnie przełączamy się na natywny nasłuch Energy-VAD + STT przez mostek `.env`!
      if (errCode === "network" || errCode === "service-not-allowed") {
        webSpeechFailedCount += 1;
        try {
          rec.onend = null;
          rec.stop();
        } catch {
          /* ignore */
        }
        recognition = null;
        if (hasVadSttSupport()) {
          beginVadSttFallback();
          return;
        }
        state = { ...state, enabled: false, listening: false, error: "Web Speech niedostępne w tej sesji." };
        emit();
        return;
      }
      state = { ...state, error: errCode === "no-speech" ? null : errCode };
      emit();
    };
    rec.onend = () => {
      state = { ...state, listening: false };
      emit();
      if (state.enabled && state.mode !== "vad_stt") scheduleRestart(1600);
    };
    recognition = rec;
    rec.start();
    state = { ...state, listening: true, mode: "web_speech", pausedReason: null, error: null };
    emit();
  } catch (e) {
    state = { ...state, listening: false, error: String(e) };
    emit();
    if (hasVadSttSupport()) {
      beginVadSttFallback();
    } else {
      scheduleRestart(3000);
    }
  }
}

export function startDesktopWakeWord(): DesktopWakeState {
  state = { ...state, enabled: true, error: null };
  emit();
  beginRecognition();
  return getDesktopWakeState();
}

export function stopDesktopWakeWord(): DesktopWakeState {
  state = { ...state, enabled: false, listening: false, pausedReason: null };
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (recognition) {
    try {
      recognition.onend = null;
      recognition.stop();
    } catch {
      /* ignore */
    }
    recognition = null;
  }
  teardownVadResources();
  emit();
  return getDesktopWakeState();
}

export function toggleDesktopWakeWord(): DesktopWakeState {
  return state.enabled ? stopDesktopWakeWord() : startDesktopWakeWord();
}

export function resetDesktopWakeForTests(): void {
  stopDesktopWakeWord();
  webSpeechFailedCount = 0;
  triggerHandler = null;
  externalPauseCheck = null;
  listeners.clear();
  state = {
    enabled: false,
    listening: false,
    supported: Boolean(getSpeechRecCtor()) || hasVadSttSupport(),
    mode: getSpeechRecCtor() ? "web_speech" : "vad_stt",
    pausedReason: null,
    lastTriggerAt: 0,
    lastTranscript: "",
    error: null,
  };
}
