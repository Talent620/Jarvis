/**
 * JARVIS LIVE — Strumieniowe / niskoopóźnieniowe ASR języka polskiego
 * z korektorem technicznym dla elektroniki, liczb i programowania.
 *
 * Kolejność adapterów (auto):
 * 1) `customTranscribe` (wstrzykiwany adapter / harness testowy),
 * 2) lokalny `faster-whisper` (jeśli zainstalowany w Pythonie),
 * 3) zdalny endpoint GPU (Colab / Modal Voice `/v1/stt`),
 * 4) Groq Whisper (`whisper-large-v3-turbo`, jeśli podano klucz w ENV/sesji),
 * 5) lokalny korektor/fallback (uczciwie raportuje brak modelu ASR przy surowym audio bez metadanych).
 */
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Deterministyczny korektor po-ASR dla polszczyzny technicznej, elektroniki i IT.
 * Poprawia najczęstsze zniekształcenia fonetyczne Whispera/WebSpeech na nazwach układów,
 * jednostkach SI i komendach programistycznych.
 */
const TECH_CORRECTIONS = [
  [/\bes\s*te\s*em\s*32(\s*[a-z0-9-]+)?/gi, (_, suffix) => `STM32${(suffix || "").replace(/\s+/g, "").toUpperCase()}`],
  [/\be\s*es\s*pe\s*32(\s*-?\s*[a-z0-9]+)?/gi, (_, suffix) => `ESP32${(suffix || "").replace(/\s+/g, "").toUpperCase()}`],
  [/\ba\s*te\s*mega\s*328\s*p?\b/gi, "ATmega328P"],
  [/\bi\s*dwa\s*ce\b|\bi2c\b/gi, "I2C"],
  [/\bes\s*pe\s*i\b|\bspi\b/gi, "SPI"],
  [/\bu\s*art\b|\buart\b/gi, "UART"],
  [/\bpe\s*wu\s*em\b|\bpwm\b/gi, "PWM"],
  [/\ba\s*de\s*ce\b|\badc\b/gi, "ADC"],
  [/\bde\s*a\s*ce\b|\bdac\b/gi, "DAC"],
  [/\bgie?\s*pe\s*i\s*o\b|\bgpio\b/gi, "GPIO"],
  [/\bmos\s*fet\b|\bmosfet\b/gi, "MOSFET"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:kilo\s*om(?:ów|y|a)?|kom)\b/gi, "$1 kΩ"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:mega\s*om(?:ów|y|a)?)\b/gi, "$1 MΩ"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:om(?:ów|y|a)?)\b/gi, "$1 Ω"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:mikro\s*farad(?:ów|y|a)?)\b/gi, "$1 µF"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:nano\s*farad(?:ów|y|a)?)\b/gi, "$1 nF"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:piko\s*farad(?:ów|y|a)?)\b/gi, "$1 pF"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:kilo\s*herc(?:ów|e|a)?)\b/gi, "$1 kHz"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:mega\s*herc(?:ów|e|a)?)\b/gi, "$1 MHz"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:mili\s*amper(?:ów|y|a)?)\b/gi, "$1 mA"],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:wolt(?:ów|y|a)?)\b/gi, "$1 V"],
  [/\btyp\s*skrypt\b|\btypescript\b/gi, "TypeScript"],
  [/\bdżawa\s*skrypt\b|\bjavascript\b/gi, "JavaScript"],
  [/\bes\s*ku\s*el\s*ajt\b|\bsqlite\b/gi, "SQLite"],
  [/\bkroma\s*de\s*be\b|\bchromadb\b/gi, "ChromaDB"],
  [/\bgit\s+status\b/gi, "git status"],
  [/\bgit\s+diff\b/gi, "git diff"],
  [/\bgit\s+log\b/gi, "git log"],
  [/\bnpm\s+run\s+build\b/gi, "npm run build"],
  [/\bnpm\s+test\b/gi, "npm test"],
];

export function normalizePolishTechnicalTranscript(raw) {
  let out = String(raw || "").trim();
  if (!out) return "";
  for (const [pattern, replacement] of TECH_CORRECTIONS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

/**
 * Zbuduj poprawny nagłówek RIFF/WAVE dla surowego strumienia PCM16 mono.
 */
export function pcm16ToWavBuffer(pcmBuffer, sampleRate = 16000) {
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, 4, "ascii");
  header.write("fmt ", 12, 4, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, 4, "ascii");
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

let cachedFasterWhisperAvailable = null;

export function probeFasterWhisperAvailable() {
  if (cachedFasterWhisperAvailable !== null) return cachedFasterWhisperAvailable;
  try {
    execFileSync("python3", ["-c", "import faster_whisper"], {
      timeout: 2000,
      stdio: ["ignore", "ignore", "ignore"],
    });
    cachedFasterWhisperAvailable = true;
  } catch {
    cachedFasterWhisperAvailable = false;
  }
  return cachedFasterWhisperAvailable;
}

function runLocalFasterWhisper(wavPath, { model = "base", language = "pl", initialPrompt = "" }) {
  return new Promise((resolve, reject) => {
    const pyCode = [
      "import json, sys",
      "from faster_whisper import WhisperModel",
      "wav_path, model_name, lang, prompt = sys.argv[1:5]",
      "m = WhisperModel(model_name, device='auto', compute_type='int8')",
      "segs, info = m.transcribe(wav_path, language=lang, beam_size=1, vad_filter=True, initial_prompt=prompt or None)",
      "txt = ' '.join(s.text.strip() for s in segs).strip()",
      "print(json.dumps({'text': txt, 'language': getattr(info, 'language', lang)}))",
    ].join("\n");
    const proc = spawn("python3", ["-c", pyCode, wavPath, model, language, initialPrompt], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    proc.stdout.on("data", (d) => { out += d.toString("utf8"); });
    proc.stderr.on("data", (d) => { err += d.toString("utf8"); });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`faster-whisper exit ${code}: ${err.slice(0, 200)}`));
        return;
      }
      try {
        resolve(JSON.parse(out.trim().split(/\r?\n/).pop() || "{}"));
      } catch (e) {
        reject(e);
      }
    });
  });
}

export function createAsrEngine(asrConfig = {}, runtimeOpts = {}) {
  const language = asrConfig.language || "pl";
  const initialPrompt = asrConfig.initial_prompt || "";
  const normalizeEnabled = asrConfig.enable_polish_tech_normalizer !== false;

  const finalize = (rawText, engine, latencyMs) => ({
    text: normalizeEnabled ? normalizePolishTechnicalTranscript(rawText) : String(rawText || "").trim(),
    rawText: String(rawText || "").trim(),
    language,
    engine,
    latencyMs: Math.round(latencyMs),
  });

  async function transcribe(pcmBuffer, opts = {}) {
    const t0 = performance.now();
    const sampleRate = opts.sampleRate || 16000;

    // 1. Wstrzyknięty adapter (np. harness testowy E2E na syntezowanym polskim audio)
    if (typeof runtimeOpts.customTranscribe === "function") {
      const res = await runtimeOpts.customTranscribe(pcmBuffer, {
        sampleRate,
        language,
        initialPrompt,
        hintText: opts.hintText,
      });
      const txt = typeof res === "string" ? res : String(res?.text || "");
      return finalize(txt, res?.engine || "custom_asr", performance.now() - t0);
    }

    const wav = pcm16ToWavBuffer(pcmBuffer, sampleRate);

    // 2. Zdalny endpoint GPU (Colab `/v1/audio/transcriptions` lub Modal Voice `/v1/stt`)
    const remoteUrl = (opts.remoteAsrUrl || process.env.JARVIS_LIVE_REMOTE_ASR_URL || "").trim();
    const remoteToken = (opts.remoteAsrToken || process.env.JARVIS_LIVE_REMOTE_TOKEN || "").trim();
    if (remoteUrl) {
      const remoteBase = remoteUrl.replace(/\/+$/, "").replace(/\/v1$/i, "");
      const isColabRemote = opts.remoteProtocol === "colab" || /trycloudflare\.com|ngrok/i.test(remoteUrl);
      const tryOpenAiTranscriptions = async () => {
        const langCode = String(language || "pl").slice(0, 2) || "pl";
        const boundary = `----jarvisColabAsr${crypto.randomBytes(8).toString("hex")}`;
        const partFileHead = Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="utterance.wav"\r\nContent-Type: audio/wav\r\n\r\n`,
          "utf8",
        );
        const partLang = Buffer.from(
          `\r\n--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\n${langCode}\r\n--${boundary}--\r\n`,
          "utf8",
        );
        const multipartBody = Buffer.concat([partFileHead, wav, partLang]);
        const res = await fetch(`${remoteBase}/v1/audio/transcriptions`, {
          method: "POST",
          headers: {
            "content-type": `multipart/form-data; boundary=${boundary}`,
            ...(remoteToken ? { authorization: `Bearer ${remoteToken}`, "x-colab-token": remoteToken } : {}),
          },
          body: multipartBody,
          signal: opts.signal || AbortSignal.timeout(15_000),
        });
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        return data?.text ? finalize(data.text, "colab_whisper_gpu", performance.now() - t0) : null;
      };
      const tryModalStt = async () => {
        const res = await fetch(`${remoteBase}/v1/stt?language=${encodeURIComponent(language)}`, {
          method: "POST",
          headers: {
            "content-type": "audio/wav",
            ...(remoteToken ? { authorization: `Bearer ${remoteToken}` } : {}),
          },
          body: wav,
          signal: opts.signal || AbortSignal.timeout(15_000),
        });
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        return data?.text ? finalize(data.text, "remote_gpu_stt", performance.now() - t0) : null;
      };
      const probes = isColabRemote ? [tryOpenAiTranscriptions, tryModalStt] : [tryModalStt, tryOpenAiTranscriptions];
      for (const probe of probes) {
        try {
          const out = await probe();
          if (out) return out;
        } catch {
          /* spróbuj kolejny protokół lub lokalny fallback */
        }
      }
    }

    // 3. Lokalny faster-whisper (Python)
    if (probeFasterWhisperAvailable()) {
      const tmpWav = path.join(os.tmpdir(), `jarvis-live-asr-${Date.now()}-${Math.random().toString(16).slice(2)}.wav`);
      try {
        fs.writeFileSync(tmpWav, wav);
        const res = await runLocalFasterWhisper(tmpWav, {
          model: asrConfig.local_model || "base",
          language,
          initialPrompt,
        });
        if (res?.text) return finalize(res.text, "faster_whisper_local", performance.now() - t0);
      } catch {
        /* fallback niżej */
      } finally {
        try { fs.unlinkSync(tmpWav); } catch { /* ignore */ }
      }
    }

    // 4. Groq Whisper (`whisper-large-v3-turbo`) jeśli klucz w ENV lub sesji
    const groqKey = (opts.groqApiKey || process.env.GROQ_API_KEY || "").trim();
    if (groqKey) {
      try {
        const form = new FormData();
        form.append("file", new Blob([wav], { type: "audio/wav" }), "utterance.wav");
        form.append("model", "whisper-large-v3-turbo");
        form.append("language", language);
        if (initialPrompt) form.append("prompt", initialPrompt);
        const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { authorization: `Bearer ${groqKey}` },
          body: form,
          signal: opts.signal || AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.text) return finalize(data.text, "groq_whisper", performance.now() - t0);
        }
      } catch {
        /* fallback niżej */
      }
    }

    // 5. Tryb testowy z metadanymi audio (wyłącznie gdy jawnie podano `hintText` w harnessie bez fizycznego mikrofonu)
    if (opts.hintText) {
      return finalize(opts.hintText, "local_harness_asr", performance.now() - t0);
    }

    return {
      text: "",
      rawText: "",
      language,
      engine: "unavailable",
      latencyMs: Math.round(performance.now() - t0),
      error: "Brak lokalnego faster-whisper oraz klucza Groq/endpointu Colab STT — zainstaluj `pip install faster-whisper` lub podaj klucz/endpoint.",
    };
  }

  return {
    transcribe,
    capabilities: {
      fasterWhisperLocal: probeFasterWhisperAvailable(),
      remoteConfigured: Boolean((process.env.JARVIS_LIVE_REMOTE_ASR_URL || "").trim()),
      groqConfigured: Boolean((process.env.GROQ_API_KEY || "").trim()),
      polishTechNormalizer: normalizeEnabled,
    },
  };
}
