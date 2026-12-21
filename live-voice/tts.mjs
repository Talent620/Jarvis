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
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TARGET_SAMPLE_RATE = 24000;
const STREAM_CHUNK_BYTES = 4800; // 100 ms @ 24 kHz PCM16 mono

function whichExists(bin) {
  const dirs = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const full = path.join(dir, bin);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      if (fs.statSync(full).isFile()) return true;
    } catch {
      /* continue */
    }
  }
  return false;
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
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE") {
    let sampleRate = buf.length >= 28 ? buf.readUInt32LE(24) || TARGET_SAMPLE_RATE : TARGET_SAMPLE_RATE;
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString("ascii", offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === "fmt " && chunkSize >= 16 && offset + 8 + 8 <= buf.length) {
        sampleRate = buf.readUInt32LE(offset + 12) || sampleRate;
      }
      if (chunkId === "data") {
        const end = Math.min(buf.length, offset + 8 + chunkSize);
        return { pcm: buf.subarray(offset + 8, end), sampleRate };
      }
      const step = 8 + chunkSize + (chunkSize % 2);
      if (!Number.isFinite(step) || step < 8) break;
      offset += step;
    }
    return { pcm: buf.length >= 44 ? buf.subarray(44) : Buffer.alloc(0), sampleRate };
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
  if (signal?.aborted) return { aborted: true, bytes: 0 };
  return new Promise((resolve, reject) => {
    const proc = spawn("piper", ["--model", modelPath, "--output-raw"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let aborted = false;
    let settled = false;
    let killTimer = null;
    let leftoverByte = null;
    const cleanup = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (aborted) return;
      aborted = true;
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
      killTimer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch { /* ignore */ }
      }, 250);
      killTimer.unref?.();
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    let bytes = 0;
    proc.stdin.on("error", () => {});
    proc.stdout.on("data", (chunk) => {
      if (aborted) return;
      let pcmBuf = leftoverByte ? Buffer.concat([leftoverByte, chunk]) : chunk;
      if (pcmBuf.length % 2 === 1) {
        leftoverByte = Buffer.from([pcmBuf[pcmBuf.length - 1]]);
        pcmBuf = pcmBuf.subarray(0, pcmBuf.length - 1);
      } else {
        leftoverByte = null;
      }
      if (!pcmBuf.length) return;
      const resampled = resamplePcm16(pcmBuf, 22050, TARGET_SAMPLE_RATE);
      bytes += resampled.length;
      onChunk(resampled);
    });
    proc.on("error", (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(e);
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted) resolve({ aborted: true, bytes });
      else if (code === 0 && bytes > 0) resolve({ aborted: false, bytes });
      else reject(new Error(`piper exit ${code}`));
    });
    try {
      proc.stdin.write(text + "\n");
      proc.stdin.end();
    } catch {
      /* ignore stdin close race */
    }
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
  let leftoverByte = null;
  let bytes = 0;
  try {
    for (;;) {
      if (signal?.aborted) return { aborted: true, bytes };
      const { value, done } = await reader.read();
      if (done) break;
      let buf = leftoverByte ? Buffer.concat([leftoverByte, Buffer.from(value)]) : Buffer.from(value);
      if (buf.length % 2 === 1) {
        leftoverByte = Buffer.from([buf[buf.length - 1]]);
        buf = buf.subarray(0, buf.length - 1);
      } else {
        leftoverByte = null;
      }
      if (!buf.length) continue;
      bytes += buf.length;
      onChunk(buf);
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return { aborted: false, bytes };
}

function findWavDataStart(buf) {
  if (buf.length < 12) return { status: "need_more" };
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return { status: "raw", sampleRate: TARGET_SAMPLE_RATE, dataOffset: 0 };
  }
  let sampleRate = buf.length >= 28 ? buf.readUInt32LE(24) || TARGET_SAMPLE_RATE : TARGET_SAMPLE_RATE;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && chunkSize >= 16) {
      if (offset + 8 + 8 > buf.length) return { status: "need_more" };
      sampleRate = buf.readUInt32LE(offset + 12) || sampleRate;
    }
    if (chunkId === "data") {
      return { status: "wav", sampleRate, dataOffset: offset + 8 };
    }
    const step = 8 + chunkSize + (chunkSize % 2);
    if (!Number.isFinite(step) || step < 8) break;
    offset += step;
  }
  if (buf.length > 65536) {
    return { status: "wav", sampleRate, dataOffset: 44 };
  }
  return { status: "need_more" };
}

function streamAudioViaFfmpegToPcm16(res, { signal, onChunk }) {
  if (signal?.aborted) return Promise.resolve({ aborted: true, bytes: 0 });
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "ffmpeg",
      ["-nostdin", "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", String(TARGET_SAMPLE_RATE), "pipe:1"],
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    let aborted = false;
    let settled = false;
    let stopped = false;
    let bytes = 0;
    let leftover = null;
    let killTimer = null;

    const cleanup = () => {
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
    };
    const stopProc = () => {
      if (stopped) return;
      stopped = true;
      try { proc.stdin.end(); } catch { /* ignore */ }
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
      killTimer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch { /* ignore */ }
      }, 200);
      killTimer.unref?.();
    };
    const onAbort = () => {
      aborted = true;
      stopProc();
      try { res.body?.cancel?.(); } catch { /* ignore */ }
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    proc.stdout.on("data", (chunk) => {
      if (aborted || signal?.aborted) return;
      let aligned = leftover ? Buffer.concat([leftover, chunk]) : Buffer.from(chunk);
      if (aligned.length % 2 === 1) {
        leftover = Buffer.from([aligned[aligned.length - 1]]);
        aligned = aligned.subarray(0, aligned.length - 1);
      } else {
        leftover = null;
      }
      for (let off = 0; off < aligned.length; off += STREAM_CHUNK_BYTES) {
        if (aborted || signal?.aborted) break;
        const slice = aligned.subarray(off, Math.min(aligned.length, off + STREAM_CHUNK_BYTES));
        bytes += slice.length;
        onChunk(slice);
      }
    });
    proc.on("error", (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted || signal?.aborted) resolve({ aborted: true, bytes });
      else if (code === 0 && bytes > 0) resolve({ aborted: false, bytes });
      else reject(new Error(`ffmpeg decode exit ${code}`));
    });

    (async () => {
      try {
        if (!res.body || typeof res.body.getReader !== "function") {
          const buf = Buffer.from(await res.arrayBuffer());
          if (!aborted && !signal?.aborted) proc.stdin.end(buf);
          return;
        }
        const reader = res.body.getReader();
        for (;;) {
          if (aborted || signal?.aborted) {
            try { await reader.cancel(); } catch { /* ignore */ }
            break;
          }
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length) {
            await new Promise((r) => {
              if (!proc.stdin.write(Buffer.from(value))) proc.stdin.once("drain", r);
              else r();
            });
          }
        }
        try { proc.stdin.end(); } catch { /* ignore */ }
      } catch (err) {
        stopProc();
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      }
    })();
  });
}

async function streamRemoteGpuTts(text, { endpoint, token, protocol, voice, signal, onChunk }) {
  const base = String(endpoint || "").replace(/\/+$/, "").replace(/\/v1$/i, "");
  const isColab = protocol === "colab" || /trycloudflare\.com|ngrok/i.test(base);
  const candidates = isColab
    ? [
        {
          url: `${base}/v1/audio/speech`,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}`, "x-colab-token": token } : {}),
          },
          body: JSON.stringify({
            input: text,
            voice: voice || "pl-PL-MarekNeural",
            speed: 1.0,
            response_format: "wav",
          }),
        },
        {
          url: `${base}/v1/tts`,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text, language: "pl" }),
        },
      ]
    : [
        {
          url: `${base}/v1/tts`,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text, language: "pl" }),
        },
        {
          url: `${base}/v1/audio/speech`,
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}`, "x-colab-token": token } : {}),
          },
          body: JSON.stringify({
            input: text,
            voice: voice || "pl-PL-MarekNeural",
            speed: 1.0,
            response_format: "wav",
          }),
        },
      ];

  let res = null;
  let lastErr = null;
  for (const cand of candidates) {
    if (signal?.aborted) return { aborted: true, bytes: 0 };
    try {
      const r = await fetch(cand.url, {
        method: "POST",
        headers: cand.headers,
        body: cand.body,
        signal,
      });
      if (!r.ok) {
        try { await r.body?.cancel?.(); } catch { /* ignore */ }
        lastErr = new Error(`Remote TTS HTTP ${r.status}`);
        continue;
      }
      const ct = String(r.headers?.get?.("content-type") || "").toLowerCase();
      if (/text\/html|application\/json/i.test(ct)) {
        try { await r.body?.cancel?.(); } catch { /* ignore */ }
        lastErr = new Error(`Unsupported remote TTS MIME type: ${ct}`);
        continue;
      }
      if (/(?:audio\/mpeg|audio\/mp3|audio\/ogg|audio\/aac|audio\/opus|audio\/flac|audio\/webm|audio\/mp4)/i.test(ct)) {
        if (!whichExists("ffmpeg")) {
          try { await r.body?.cancel?.(); } catch { /* ignore */ }
          lastErr = new Error(`Unsupported remote TTS MIME type without ffmpeg: ${ct}`);
          continue;
        }
        return await streamAudioViaFfmpegToPcm16(r, { signal, onChunk });
      }
      res = r;
      break;
    } catch (err) {
      if (signal?.aborted) return { aborted: true, bytes: 0 };
      lastErr = err;
    }
  }
  if (!res) throw lastErr || new Error("Remote GPU TTS unreachable");
  const headerRate = Number(res.headers?.get?.("x-sample-rate") || 0) || TARGET_SAMPLE_RATE;

  if (!res.body || typeof res.body.getReader !== "function") {
    const raw = Buffer.from(await res.arrayBuffer());
    if (signal?.aborted) return { aborted: true, bytes: 0 };
    const { pcm, sampleRate } = stripWavHeader(raw);
    const normalized = resamplePcm16(pcm, sampleRate || headerRate, TARGET_SAMPLE_RATE);
    for (let off = 0; off < normalized.length; off += STREAM_CHUNK_BYTES) {
      if (signal?.aborted) return { aborted: true, bytes: off };
      onChunk(normalized.subarray(off, Math.min(normalized.length, off + STREAM_CHUNK_BYTES)));
    }
    return { aborted: false, bytes: normalized.length };
  }

  const reader = res.body.getReader();
  let headerResolved = false;
  let srcSampleRate = headerRate;
  let headerBuf = Buffer.alloc(0);
  let leftoverByte = null;
  let bytes = 0;

  const emitNormalized = (pcmSlice) => {
    if (!pcmSlice || !pcmSlice.length || signal?.aborted) return;
    let aligned = leftoverByte ? Buffer.concat([leftoverByte, pcmSlice]) : pcmSlice;
    if (aligned.length % 2 === 1) {
      leftoverByte = Buffer.from([aligned[aligned.length - 1]]);
      aligned = aligned.subarray(0, aligned.length - 1);
    } else {
      leftoverByte = null;
    }
    if (!aligned.length) return;
    const normalized = resamplePcm16(aligned, srcSampleRate, TARGET_SAMPLE_RATE);
    for (let off = 0; off < normalized.length; off += STREAM_CHUNK_BYTES) {
      if (signal?.aborted) break;
      const slice = normalized.subarray(off, Math.min(normalized.length, off + STREAM_CHUNK_BYTES));
      bytes += slice.length;
      onChunk(slice);
    }
  };

  try {
    for (;;) {
      if (signal?.aborted) return { aborted: true, bytes };
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      if (!headerResolved) {
        headerBuf = headerBuf.length ? Buffer.concat([headerBuf, chunk]) : chunk;
        const parsed = findWavDataStart(headerBuf);
        if (parsed.status === "need_more") continue;
        headerResolved = true;
        if (parsed.status === "wav") {
          srcSampleRate = parsed.sampleRate || headerRate;
        }
        const initialPcm = headerBuf.subarray(parsed.dataOffset);
        headerBuf = Buffer.alloc(0);
        emitNormalized(initialPcm);
      } else {
        emitNormalized(chunk);
      }
    }
    if (!headerResolved && headerBuf.length > 0 && !signal?.aborted) {
      const { pcm, sampleRate } = stripWavHeader(headerBuf);
      srcSampleRate = sampleRate || headerRate;
      emitNormalized(pcm);
    }
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
  return { aborted: Boolean(signal?.aborted), bytes };
}

async function streamEspeakLocal(text, { signal, timeoutMs = 6000, onChunk }) {
  if (signal?.aborted) return { aborted: true, bytes: 0 };
  return new Promise((resolve, reject) => {
    const proc = spawn("espeak-ng", ["-v", "pl", "--stdout", text], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    const chunks = [];
    let aborted = false;
    let timedOut = false;
    let settled = false;
    let stopped = false;
    let killTimer = null;
    const cleanup = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
    };
    const stopProc = () => {
      if (stopped) return;
      stopped = true;
      try { proc.kill("SIGTERM"); } catch { /* ignore */ }
      killTimer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch { /* ignore */ }
      }, 200);
      killTimer.unref?.();
    };
    const onAbort = () => {
      aborted = true;
      stopProc();
    };
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      stopProc();
    }, timeoutMs);
    timeoutTimer.unref?.();
    signal?.addEventListener("abort", onAbort, { once: true });
    proc.stdout.on("data", (d) => chunks.push(d));
    proc.on("error", (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(e);
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted) return resolve({ aborted: true, bytes: 0 });
      if (timedOut || code !== 0 || chunks.length === 0) {
        return reject(new Error(timedOut ? "espeak-ng timeout" : `espeak-ng exit ${code}`));
      }
      const wav = Buffer.concat(chunks);
      const { pcm, sampleRate } = stripWavHeader(wav);
      const norm = resamplePcm16(pcm, sampleRate, TARGET_SAMPLE_RATE);
      let bytes = 0;
      for (let off = 0; off < norm.length; off += STREAM_CHUNK_BYTES) {
        if (signal?.aborted) return resolve({ aborted: true, bytes });
        const slice = norm.subarray(off, Math.min(norm.length, off + STREAM_CHUNK_BYTES));
        bytes += slice.length;
        onChunk(slice);
      }
      return resolve({ aborted: false, bytes });
    });
  });
}

export function createTtsEngine(ttsConfig = {}, runtimeOpts = {}) {
  const hasPiperBin = whichExists("piper");
  const hasEspeak = whichExists("espeak-ng");
  const piperModelDir = process.env.PIPER_MODEL_DIR || path.join(process.env.HOME || "", ".local", "share", "piper");
  const piperVoiceName = ttsConfig.piper_voice || "pl_PL-darkman-medium";
  const piperModelPath = path.join(piperModelDir, `${piperVoiceName}.onnx`);
  const isVitestAuto = Boolean(process.env.VITEST) && ttsConfig.allowExternalPiperInTests !== true;
  const piperReady = !isVitestAuto && hasPiperBin && fs.existsSync(piperModelPath);

  async function synthesizeSentenceStream(
    text,
    { signal, preferredEngine, onChunk, remoteEndpoint, remoteToken, remoteProtocol, voice } = {},
  ) {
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

    const dynEndpoint = String(remoteEndpoint || process.env.JARVIS_LIVE_REMOTE_TTS_URL || "").trim();
    const dynToken = String(remoteToken || process.env.JARVIS_LIVE_REMOTE_TOKEN || "").trim();
    const effectiveProtocol =
      remoteProtocol ||
      (/\.modal\.run/i.test(dynEndpoint) ? "modal" : /trycloudflare\.com|ngrok/i.test(dynEndpoint) ? "colab" : "");
    const baseOrder = ttsConfig.preferred_order || ["piper_local", "colab_remote_tts", "elevenlabs_stream", "espeak_ng_local", "builtin_pcm"];
    const order = preferredEngine && preferredEngine !== "auto"
      ? [preferredEngine, "builtin_pcm"]
      : (dynEndpoint && effectiveProtocol === "modal"
          ? ["modal_voice_tts", ...baseOrder.filter((a) => a !== "modal_voice_tts" && a !== "colab_remote_tts")]
          : (dynEndpoint && effectiveProtocol === "colab"
              ? ["colab_remote_tts", ...baseOrder.filter((a) => a !== "colab_remote_tts")]
              : baseOrder));

    for (const adapter of order) {
      if (signal?.aborted) break;
      try {
        if (adapter === "piper_local" && piperReady) {
          const r = await streamPiperLocal(text, { modelPath: piperModelPath, signal, onChunk: emitChunk });
          return { engine: "piper_local", aborted: r.aborted, firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
        }
        if ((adapter === "colab_remote_tts" || adapter === "modal_voice_tts") && dynEndpoint) {
          const r = await streamRemoteGpuTts(text, {
            endpoint: dynEndpoint,
            token: dynToken,
            protocol: remoteProtocol,
            voice,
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
          const r = await streamEspeakLocal(text, { signal, onChunk: emitChunk });
          return { engine: "espeak_ng_local", aborted: Boolean(signal?.aborted || r.aborted), firstChunkMs: firstChunkMs ?? 0, totalBytes, sampleRate: TARGET_SAMPLE_RATE };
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
