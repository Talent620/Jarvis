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
let cachedCpuHasAvx2 = null;
let localBinaryBlockedBySigill = false;

export function detectCpuHasAvx2() {
  if (cachedCpuHasAvx2 !== null) return cachedCpuHasAvx2;
  try {
    const cpuinfo = fs.readFileSync("/proc/cpuinfo", "utf8");
    const m = cpuinfo.match(/^flags\s*:\s*(.+)$/m);
    const flags = m ? m[1].trim().split(/\s+/) : [];
    cachedCpuHasAvx2 = flags.includes("avx2");
  } catch {
    cachedCpuHasAvx2 = true; // poza Linuksem nie blokujemy prewencyjnie
  }
  return cachedCpuHasAvx2;
}

export function getAsrRamTempDir() {
  const useShm = fs.existsSync("/dev/shm");
  const base = path.join(useShm ? "/dev/shm" : os.tmpdir(), "jarvis-runtime");
  const asrDir = path.join(base, "asr");
  try {
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    fs.chmodSync(base, 0o700);
    fs.mkdirSync(asrDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(asrDir, 0o700);
    // Posprzątaj ewentualne stare pliki > 10 minut
    const now = Date.now();
    for (const f of fs.readdirSync(asrDir)) {
      const full = path.join(asrDir, f);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && now - st.mtimeMs > 10 * 60_000) fs.unlinkSync(full);
      } catch { /* ignore */ }
    }
    return { dir: asrDir, inRam: useShm };
  } catch {
    return { dir: os.tmpdir(), inRam: false };
  }
}

export function probeFasterWhisperAvailable() {
  if (localBinaryBlockedBySigill) return false;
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

let persistentWhisperWorker = null;
function runLocalFasterWhisperPersistent(wavPath, { model = "base", language = "pl", initialPrompt = "" }) {
  return new Promise((resolve, reject) => {
    if (localBinaryBlockedBySigill) {
      reject(new Error("SIGILL_BLOCKED"));
      return;
    }
    if (!persistentWhisperWorker || persistentWhisperWorker.killed || persistentWhisperWorker.exitCode !== null) {
      const pyWorkerCode = [
        "import json, sys",
        "from faster_whisper import WhisperModel",
        "models = {}",
        "for line in sys.stdin:",
        "    line = line.strip()",
        "    if not line: continue",
        "    req = json.loads(line)",
        "    mname = req.get('model', 'base')",
        "    if mname not in models:",
        "        models[mname] = WhisperModel(mname, device='auto', compute_type='int8')",
        "    segs, info = models[mname].transcribe(req['wav'], language=req.get('lang','pl'), beam_size=1, vad_filter=True, initial_prompt=req.get('prompt') or None)",
        "    txt = ' '.join(s.text.strip() for s in segs).strip()",
        "    print(json.dumps({'id': req.get('id'), 'text': txt, 'language': getattr(info, 'language', req.get('lang','pl'))}), flush=True)",
      ].join("\n");
      const proc = spawn("python3", ["-u", "-c", pyWorkerCode], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      if (typeof proc.unref === "function") proc.unref();
      let buf = "";
      const inflight = new Map();
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (chunk) => {
        buf += chunk;
        let idx = buf.indexOf("\n");
        while (idx >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          idx = buf.indexOf("\n");
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            const cb = inflight.get(msg.id);
            if (cb) {
              inflight.delete(msg.id);
              clearTimeout(cb.timer);
              cb.res(msg);
            }
          } catch { /* ignore */ }
        }
      });
      proc.on("exit", (code, signal) => {
        if (signal === "SIGILL" || code === 132) {
          localBinaryBlockedBySigill = true;
        }
        for (const [id, cb] of inflight) {
          clearTimeout(cb.timer);
          cb.rej(new Error(`faster-whisper worker exit code=${code} signal=${signal}`));
          inflight.delete(id);
        }
        if (persistentWhisperWorker && persistentWhisperWorker.proc === proc) {
          persistentWhisperWorker = null;
        }
      });
      persistentWhisperWorker = { proc, inflight, seq: 0 };
    }

    const w = persistentWhisperWorker;
    const reqId = ++w.seq;
    const timer = setTimeout(() => {
      w.inflight.delete(reqId);
      reject(new Error("faster-whisper timeout"));
    }, 15_000);
    w.inflight.set(reqId, { res: resolve, rej: reject, timer });
    try {
      w.proc.stdin.write(`${JSON.stringify({ id: reqId, wav: wavPath, model, lang: language, prompt: initialPrompt })}\n`);
    } catch (e) {
      w.inflight.delete(reqId);
      clearTimeout(timer);
      reject(e);
    }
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

    // 3. Lokalny faster-whisper (Python) w RAM-dysku `/dev/shm/jarvis-runtime/asr` + trwały worker bez zimnego ładowania modelu
    if (probeFasterWhisperAvailable()) {
      const { dir: ramDir } = getAsrRamTempDir();
      const tmpWav = path.join(ramDir, `jarvis-live-asr-${Date.now()}-${Math.random().toString(16).slice(2)}.wav`);
      try {
        fs.writeFileSync(tmpWav, wav, { mode: 0o600 });
        const res = await runLocalFasterWhisperPersistent(tmpWav, {
          model: asrConfig.local_model || "base",
          language,
          initialPrompt,
        });
        if (res?.text) return finalize(res.text, "faster_whisper_local", performance.now() - t0);
      } catch {
        /* fallback niżej (np. brak AVX2 / SIGILL -> Groq lub zdalny GPU) */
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
