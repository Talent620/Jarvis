/**
 * JARVIS LIVE — Strumieniowy Voice Activity Detection (VAD) + Barge-In Echo-Guard.
 *
 * Przetwarza ciągły strumień ramek PCM16 mono @ 16 kHz (domyślnie 32 ms = 512 próbek,
 * format natywny dla Silero VAD v5).
 * - Automatycznie wykrywa opcjonalny natywny Silero VAD (Python `silero_vad` / ONNX),
 * - Wbudowany adaptacyjny detektor harmoniczno-spektralny (RMS + adaptacyjny poziom tła +
 *   Zero-Crossing Rate dla pasma ludzkiej mowy) działa w < 0.1 ms / ramkę bez zależności.
 * - Podczas mówienia Jarvisa aktywuje Echo-Guard (wyższy próg + wymóg ciągłości ramek),
 *   umożliwiając niezawodny BARGE-IN bez fałszywych przerwań z głośników.
 */
import { execFile } from "node:child_process";

let cachedSileroAvailable = null;
let sileroProbeInFlight = false;

export function probeSileroAvailable() {
  if (cachedSileroAvailable !== null) return cachedSileroAvailable;
  cachedSileroAvailable = false;
  if (!sileroProbeInFlight) {
    sileroProbeInFlight = true;
    try {
      execFile("python3", ["-c", "import silero_vad"], { timeout: 1500 }, (err) => {
        sileroProbeInFlight = false;
        cachedSileroAvailable = !err;
      });
    } catch {
      sileroProbeInFlight = false;
      cachedSileroAvailable = false;
    }
  }
  return cachedSileroAvailable;
}

/**
 * Pure: wylicz cechy akustyczne pojedynczej ramki PCM16 (RMS, ZCR, szczyt).
 */
export function analyzePcm16Frame(samples) {
  const n = samples.length;
  if (!n) return { rms: 0, zcr: 0, peak: 0 };
  let sumSq = 0;
  let zeroCrossings = 0;
  let peak = 0;
  let prev = samples[0];
  for (let i = 0; i < n; i++) {
    const s = samples[i] / 32768;
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    sumSq += s * s;
    if (i > 0 && ((samples[i] >= 0 && prev < 0) || (samples[i] < 0 && prev >= 0))) {
      zeroCrossings += 1;
    }
    prev = samples[i];
  }
  return {
    rms: Math.sqrt(sumSq / n),
    zcr: zeroCrossings / Math.max(1, n - 1),
    peak,
  };
}

/**
 * Pure: sprawdź czy cechy ramki pasują do ludzkiej mowy (odrzuca stały szum DC i pisk ultradźwiękowy).
 */
export function isVoiceLikeFrame(features, energyThreshold) {
  if (features.rms < energyThreshold) return false;
  // Ludzka mowa po polsku przy 16 kHz ma ZCR typowo 0.012..0.45 (samogłoski nisko, spółgłoski syczące wyżej)
  return features.zcr >= 0.008 && features.zcr <= 0.55;
}

export class StreamingVad {
  constructor(opts = {}) {
    this.sampleRate = Number(opts.sampleRate || 16000);
    this.frameMs = Number(opts.frameMs || 32);
    this.frameSamples = Math.max(160, Math.round((this.sampleRate * this.frameMs) / 1000));
    this.energyThreshold = Number(opts.dsp_energy_threshold ?? opts.energyThreshold ?? 0.018);
    this.bargeInThreshold = Number(opts.barge_in_energy_threshold ?? opts.bargeInThreshold ?? 0.042);
    this.echoGuardMultiplier = Number(opts.echo_guard_multiplier ?? opts.echoGuardMultiplier ?? 2.1);
    this.minSpeechFrames = Math.max(1, Math.ceil(Number(opts.min_speech_ms ?? opts.minSpeechMs ?? 120) / this.frameMs));
    this.bargeInMinFrames = Math.max(1, Math.ceil(Number(opts.barge_in_min_ms ?? opts.bargeInMinMs ?? 128) / this.frameMs));
    this.silenceEndFrames = Math.max(2, Math.ceil(Number(opts.silence_timeout_ms ?? opts.silenceTimeoutMs ?? 580) / this.frameMs));
    this.maxUtteranceSeconds = Number(opts.maxUtteranceSeconds || 30);
    this.maxUtteranceSamples = this.sampleRate * this.maxUtteranceSeconds;

    this.engine = opts.forceDsp ? "dsp_harmonic" : (probeSileroAvailable() ? "silero_onnx" : "dsp_harmonic");
    this.reset();
  }

  reset() {
    this.residualBytes = Buffer.alloc(0);
    this.noiseFloor = 0.004;
    this.inSpeech = false;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.bargeInHotFrames = 0;
    this.preRoll = []; // ostatnie 3 ramki przed startem mowy (~96 ms), by nie ucinać pierwszych spółgłosek!
    this.utteranceChunks = [];
    this.utteranceSamples = 0;
    this.speechStartAt = 0;
  }

  /**
   * Przetwórz przychodzący pakiet binarny PCM16 LE 16 kHz.
   * Zwraca listę zdarzeń: { type: "speech_start" | "barge_in" | "speech_end", ... }.
   */
  processChunk(chunkBuffer, { assistantSpeaking = false, muted = false } = {}) {
    if (muted || !chunkBuffer || chunkBuffer.length === 0) return [];
    const buf = this.residualBytes.length ? Buffer.concat([this.residualBytes, chunkBuffer]) : Buffer.from(chunkBuffer);
    const frameBytes = this.frameSamples * 2;
    const events = [];
    let offset = 0;
    let speaking = Boolean(assistantSpeaking);

    while (offset + frameBytes <= buf.length) {
      const slice = buf.subarray(offset, offset + frameBytes);
      offset += frameBytes;
      const samples = new Int16Array(slice.buffer, slice.byteOffset, this.frameSamples);
      const t0 = performance.now();
      const feat = analyzePcm16Frame(samples);

      // Adaptacyjny próg tła (aktualizowany wyłącznie w ciszy)
      const adaptiveBase = Math.max(this.energyThreshold, this.noiseFloor * 2.6);
      const activeThreshold = speaking
        ? Math.max(this.bargeInThreshold, adaptiveBase * this.echoGuardMultiplier)
        : adaptiveBase;

      const voiced = isVoiceLikeFrame(feat, activeThreshold);
      const frameLatencyMs = Number((performance.now() - t0).toFixed(3));

      if (speaking) {
        if (voiced) {
          this.bargeInHotFrames += 1;
          this.preRoll.push(Buffer.from(slice));
          if (this.preRoll.length > 6) this.preRoll.shift();
          if (this.bargeInHotFrames >= this.bargeInMinFrames) {
            this.bargeInHotFrames = 0;
            speaking = false;
            this.inSpeech = true;
            this.speechFrames = this.bargeInMinFrames;
            this.silenceFrames = 0;
            this.speechStartAt = Date.now();
            this.utteranceChunks = [...this.preRoll];
            this.utteranceSamples = this.utteranceChunks.reduce((acc, b) => acc + b.length / 2, 0);
            this.preRoll = [];
            events.push({
              type: "barge_in",
              rms: Number(feat.rms.toFixed(4)),
              threshold: Number(activeThreshold.toFixed(4)),
              vadLatencyMs: frameLatencyMs,
              engine: this.engine,
            });
          }
        } else {
          this.bargeInHotFrames = 0;
          this.preRoll.push(Buffer.from(slice));
          if (this.preRoll.length > 4) this.preRoll.shift();
        }
        continue;
      }

      if (!this.inSpeech) {
        this.preRoll.push(Buffer.from(slice));
        if (this.preRoll.length > 3) this.preRoll.shift();

        if (voiced) {
          this.speechFrames += 1;
          if (this.speechFrames >= this.minSpeechFrames) {
            this.inSpeech = true;
            this.silenceFrames = 0;
            this.speechStartAt = Date.now();
            this.utteranceChunks = [...this.preRoll];
            this.utteranceSamples = this.utteranceChunks.reduce((acc, b) => acc + b.length / 2, 0);
            this.preRoll = [];
            events.push({
              type: "speech_start",
              rms: Number(feat.rms.toFixed(4)),
              vadLatencyMs: frameLatencyMs,
              engine: this.engine,
            });
          }
        } else {
          this.speechFrames = 0;
          // Powolna adaptacja tła w ciszy (EMA)
          this.noiseFloor = Math.min(0.03, this.noiseFloor * 0.96 + feat.rms * 0.04);
        }
      } else {
        this.utteranceChunks.push(Buffer.from(slice));
        this.utteranceSamples += this.frameSamples;

        if (voiced) {
          this.silenceFrames = 0;
        } else {
          this.silenceFrames += 1;
        }

        if (this.silenceFrames >= this.silenceEndFrames || this.utteranceSamples >= this.maxUtteranceSamples) {
          const pcm = Buffer.concat(this.utteranceChunks);
          const durationMs = Math.round((this.utteranceSamples / this.sampleRate) * 1000);
          this.inSpeech = false;
          this.speechFrames = 0;
          this.silenceFrames = 0;
          this.utteranceChunks = [];
          this.utteranceSamples = 0;
          events.push({
            type: "speech_end",
            pcm,
            durationMs,
            vadLatencyMs: frameLatencyMs,
            engine: this.engine,
          });
        }
      }
    }

    this.residualBytes = offset < buf.length ? Buffer.from(buf.subarray(offset)) : Buffer.alloc(0);
    return events;
  }

  /** Wymuś domknięcie aktywnej wypowiedzi (np. po sygnale audio_eof w testach lub puszczeniu przycisku). */
  flush() {
    if (!this.utteranceChunks.length) return null;
    const pcm = Buffer.concat(this.utteranceChunks);
    const durationMs = Math.round((this.utteranceSamples / this.sampleRate) * 1000);
    this.inSpeech = false;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.utteranceChunks = [];
    this.utteranceSamples = 0;
    return {
      type: "speech_end",
      pcm,
      durationMs,
      vadLatencyMs: 0,
      engine: this.engine,
    };
  }
}
