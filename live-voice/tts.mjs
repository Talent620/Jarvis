/**
 * JARVIS LIVE — Modularny strumieniowy silnik TTS (24 kHz mono PCM16).
 *
 * Adaptery przełączalne w locie:
 * 1) `piper_local`       — lokalny Piper CLI (`piper --output-raw`) strumieniujący PCM z stdout,
 * 2) `colab_remote_tts`  — zdalny GPU endpoint (`/v1/tts`, np. VibeVoice Realtime / XTTS / Chatterbox),
 * 3) `elevenlabs_stream` — strumieniowe ElevenLabs (`output_format=pcm_24000`) z kluczem z ENV,
 * 4) `espeak_ng_local`   — systemowy `espeak-ng -v pl --stdout` (jeśli obecny),
 * 5) `builtin_pcm`       — deterministyczny syntezator formantowy PCM16 24 kHz (działa zawsze w <2 ms,
 *                          zapewnia prawdziwe ramki audio i testowalny barge-in bez zewnętrznych binarek).
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TARGET_SAMPLE_RATE = 24000;
const STREAM_CHUNK_BYTES = 4800; // 100 ms @ 24 kHz PCM16 mono

function whichExists(bin) {
  try {
    execFileSync("which", [bin], { stdio: ["ignore", "ignore", "ignore"], timeout: 1000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Prosty liniowy resampler PCM16 mono (np. 22050 Hz z Pipera -> 24000 Hz WebSocket).
 */
export function resamplePcm16(pcmBuf, srcRate, dstRate = TARGET_SAMPLE_RATE) {
  if (!pcmBuf.length || srcRate === dstRate) return pcmBuf;
  const srcSamples = Math.floor(pcmBuf.length / 2);
  if (srcSamples < 2) return pcmBuf;
  const ratio = srcRate / dstRate;
  const dstSamples = Math.max(1, Math.floor(srcSamples / ratio));
  const out = Buffer.alloc(dstSamples * 2);
  for (let i = 0; i < dstSamples; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = pcmBuf.readInt16LE(Math.min(idx, srcSamples - 1) * 2);
    const s1 = pcmBuf.readInt16LE(Math.min(idx + 1, srcSamples - 1) * 2);
    const val = Math.round(s0 + (s1 - s0) * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, val)), i * 2);
  }
  return out;
}

/**
 * Zdejmij nagłówek RIFF/WAV (jeśli obecny) i wyciągnij sampleRate + czysty bufor PCM16.
 */
export function stripWavHeader(buf) {
  if (buf.length >= 44 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE") {
    const sampleRate = buf.readUInt32LE(24) || TARGET_SAMPLE_RATE;
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString("ascii", offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === "data") {
        return { pcm: buf.subarray(offset + 8, Math.min(buf.length, offset + 8 + chunkSize)), sampleRate };
      }
      offset += 8 + chunkSize;
    }
    return { pcm: buf.subarray(44), sampleRate };
  }
  return { pcm: buf, sampleRate: TARGET_SAMPLE_RATE };
}

/**
 * Deterministyczny syntezator formantowy PCM16 24 kHz (polski rytm sylabowy + obwiednia mowy).
 * Używany jako lokalny fallback i w automatycznych testach strumieniowania WebSocket/barge-in.
 */
export function synthesizeProsodicPcm16(text, sampleRate = TARGET_SAMPLE_RATE) {
  const clean = String(text || "").trim();
  const syllables = Math.max(2, Math.min(36, Math.ceil(clean.length / 4.2)));
  const durationSec = Math.min(4.0, Math.max(0.18, syllables * 0.085));
  const totalSamples = Math.floor(sampleRate * durationSec);
  const out = Buffer.alloc(totalSamples * 2);
  const baseF0 = 132; // męski baryton zbliżony do głosu JARVIS

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const sylPhase = (t / durationSec) * syllables;
    const sylFrac = sylPhase - Math.floor(sylPhase);
    const charCode = clean.charCodeAt(Math.min(clean.length - 1, Math.floor(sylPhase * 4))) || 97;
    // Obwiednia sylabowa (płynny atak i opadanie, bez trzasków)
    const env = Math.sin(Math.PI * Math.min(1, sylFrac * 1.15)) * (i < 240 ? i / 240 : 1) * (totalSamples - i < 240 ? (totalSamples - i) / 240 : 1);
    const f0 = baseF0 + ((charCode % 19) - 9) * 2.2 - (t / durationSec) * 14;
    const f1 = 420 + (charCode % 7) * 55;
    const f2 = 1350 + (charCode % 11) * 70;
    const sig =
      0.55 * Math.sin(2 * Math.PI * f0 * t) +
      0.28 * Math.sin(2 * Math.PI * f1 * t) +
      0.17 * Math.sin(2 * Math.PI * f2 * t);
    const val = Math.round(sig * env * 12000);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, val)), i * 2);
  }
  return out;
}

async function streamPiperLocal(text, { modelPath, signal, onChunk }) {
  return new Promise((resolve, reject) => {
    const proc = spawn("piper", ["--model", modelPath, "--output-raw"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        resolve({ aborted: true, bytes: 0 });
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    let bytes = 0;
    proc.stdout.on("data", (chunk) => {
      if (aborted) return;
      const resampled = resamplePcm16(chunk, 22050, TARGET_SAMPLE_RATE);
      bytes += resampled.length;
      onChunk(resampled);
    });
    proc.on("error", (e) => {
      signal?.removeEventListener("abort", onAbort);
      reject(e);
    });
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (aborted) resolve({ aborted: true, bytes });
      else if (code === 0 && bytes > 0) resolve({ aborted: false, bytes });
      else reject(new Error(`piper exit ${code}`));
    });
    proc.stdin.write(text + "\n");
    proc.stdin.end();
  });
}

async function streamElevenLabs(text, { apiKey, voiceId, modelId, signal, onChunk }) {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=pcm_24000`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        text,
        model_id: modelId || "eleven_flash_v2_5",
        voice_settings: { stability: 0.48, similarity_boost: 0.78 },
      }),
      signal,
    },
  );
  if (!res.ok || !res.body) throw new Error(`ElevenLabs HTTP ${res.status}`);
  const reader = res.body.getReader();
  let bytes = 0;
  try {
    for (;;) {
      if (signal?.aborted) return { aborted: true, bytes };
      const { value, done } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      bytes += buf.length;
      onChunk(buf);
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return { aborted: false, bytes };
}

async function streamRemoteGpuTts(text, { endpoint, token, signal, onChunk }) {
  const base = endpoint.replace(/\/+$/, "");
  const res = await fetch(`${base}/v1/tts`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ text, language: "pl" }),
    signal,
  });
  if (!res.ok) throw new Error(`Remote TTS HTTP ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  if (signal?.aborted) return { aborted: true, bytes: 0 };
  const { pcm, sampleRate } = stripWavHeader(raw);
  const normalized = resamplePcm16(pcm, sampleRate, TARGET_SAMPLE_RATE);
  for (let off = 0; off < normalized.length; off += STREAM_CHUNK_BYTES) {
    if (signal?.aborted) return { aborted: true, bytes: off };
    onChunk(normalized.subarray(off, Math.min(normalized.length, off + STREAM_CHUNK_BYTES)));
  }
  return { aborted: false, bytes: normalized.length };
}

export function createTtsEngine(ttsConfig = {}, runtimeOpts = {}) {
  const hasPiperBin = whichExists("piper");
  const hasEspeak = whichExists("espeak-ng");
  const piperModelDir = process.env.PIPER_MODEL_DIR || path.join(process.env.HOME || "", ".local", "share", "piper");
  const piperVoiceName = ttsConfig.piper_voice || "pl_PL-darkman-medium";
  const piperModelPath = path.join(piperModelDir, `${piperVoiceName}.onnx`);
  const piperReady = hasPiperBin && fs.existsSync(piperModelPath);

  async function synthesizeSentenceStream(text, { signal, preferredEngine, onChunk } = {}) {
    const t0 = performance.now();
    let firstChunkMs = null;
    let totalBytes = 0;
    const emitChunk = (buf) => {
      if (!buf || !buf.length || signal?.aborted) return;
      if (firstChunkMs === null) firstChunkMs = Math.round(performance.now() - t0);
      totalBytes += buf.length;
      onChunk?.(buf);
    };

    if (!String(text || "").trim() || signal?.aborted) {
      return { engine: "none", aborted: Boolean(signal?.aborted), firstChunkMs: 0, totalBytes: 0, sampleRate: TARGET_SAMPLE_RATE };
    }

    if (typeof runtimeOpts.customSynthesize === "function") {
      const r = await runtimeOpts.customSynthesize(text, { signal, onChunk: emitChunk });
      return {
        engine: r?.engine || "custom_tts",
        aborted: Boolean(signal?.aborted || r?.aborted),
        firstChunkMs: firstChunkMs ?? Math.round(performance.now() - t0),
        totalBytes,
        sampleRate: TARGET_SAMPLE_RATE,
      };
    }

    const order = preferredEngine && preferredEngine !== "auto"
      ? [preferredEngine, "builtin_pcm"]
      : (ttsConfig.preferred_order || ["piper_local", "colab_remote_tts", "elevenlabs_stream", "espeak_ng_local", "builtin_pcm"]);

    for (const adapter of order) {
      if (signal?.aborted) break;
      try {
        if (adapter === "piper_local" && piperReady) {
          const r = await streamPiperLocal(text, { modelPath: piperModelPath, signal, onChunk: emitChunk });
          return { engine: "piper_local", aborted: r.aborted, firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
        if ((adapter === "colab_remote_tts" || adapter === "modal_voice_tts") && process.env.JARVIS_LIVE_REMOTE_TTS_URL) {
          const r = await streamRemoteGpuTts(text, {
            endpoint: process.env.JARVIS_LIVE_REMOTE_TTS_URL,
            token: process.env.JARVIS_LIVE_REMOTE_TOKEN || "",
            signal,
            onChunk: emitChunk,
          });
          return { engine: adapter, aborted: r.aborted, firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
        if (adapter === "elevenlabs_stream" && process.env.ELEVENLABS_API_KEY) {
          const r = await streamElevenLabs(text, {
            apiKey: process.env.ELEVENLABS_API_KEY,
            voiceId: ttsConfig.elevenlabs_voice_id || "21m00Tcm4TlvDq8ikWAM",
            modelId: ttsConfig.elevenlabs_model || "eleven_flash_v2_5",
            signal,
            onChunk: emitChunk,
          });
          return { engine: "elevenlabs_stream", aborted: r.aborted, firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
        if (adapter === "espeak_ng_local" && hasEspeak) {
          const wav = execFileSync("espeak-ng", ["-v", "pl", "--stdout", text], { timeout: 6000 });
          const { pcm, sampleRate } = stripWavHeader(wav);
          const norm = resamplePcm16(pcm, sampleRate, TARGET_SAMPLE_RATE);
          for (let off = 0; off < norm.length; off += STREAM_CHUNK_BYTES) {
            if (signal?.aborted) break;
            emitChunk(norm.subarray(off, Math.min(norm.length, off + STREAM_CHUNK_BYTES)));
          }
          return { engine: "espeak_ng_local", aborted: Boolean(signal?.aborted), firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
        if (adapter === "builtin_pcm") {
          const pcm = synthesizeProsodicPcm16(text, TARGET_SAMPLE_RATE);
          for (let off = 0; off < pcm.length; off += STREAM_CHUNK_BYTES) {
            if (signal?.aborted) break;
            emitChunk(pcm.subarray(off, Math.min(pcm.length, off + STREAM_CHUNK_BYTES)));
          }
          return { engine: "builtin_pcm", aborted: Boolean(signal?.aborted), firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
      } catch {
        /* przejdź płynnie do kolejnego adaptera */
      }
    }

    return {
      engine: "builtin_pcm",
      aborted: Boolean(signal?.aborted),
      firstChunkMs: firstChunkMs ?? 0,
      totalBytes,
      sampleRate: TARGET_SAMPLE_RATE,
    };
  }

  return {
    synthesizeSentenceStream,
    capabilities: {
      piperInstalled: hasPiperBin,
      piperModelReady: piperReady,
      espeakInstalled: hasEspeak,
      elevenlabsConfigured: Boolean((process.env.ELEVENLABS_API_KEY || "").trim()),
      remoteConfigured: Boolean((process.env.JARVIS_LIVE_REMOTE_TTS_URL || "").trim()),
      builtinPcmReady: true,
      sampleRate: TARGET_SAMPLE_RATE,
    },
  };
}
