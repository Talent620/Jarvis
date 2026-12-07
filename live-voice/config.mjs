/**
 * JARVIS LIVE — Dynamiczna konfiguracja profili (config/voice_profiles.json)
 * z obsługą hot-reload, redakcji sekretów i telemetrii sprzętu (CPU/RAM/GPU).
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");
export const DEFAULT_PROFILES_PATH = path.join(REPO_ROOT, "config", "voice_profiles.json");

const SECRET_RULES = [
  {
    re: /(^|[^A-Za-z0-9_-])(?:sk-ant-|sk-proj-|sk-live-|sk-|AIza|gsk_|hf_|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|glpat-|xox[baprs]-|npm_|pypi-|AKIA|ASIA|xai-|r8_|csk-|tvly-)[A-Za-z0-9_\-+=/~.]{4,}/gi,
    repl: "$1[REDACTED]",
  },
  {
    re: /\b(bearer\s+|basic\s+|token\s*[=:]\s*|api[_-]?key\s*[=:]\s*|secret\s*[=:]\s*|password\s*[=:]\s*|passwd\s*[=:]\s*|x-api-key\s*[=:]\s*|x-jarvis-app-token\s*[=:]\s*|authorization\s*[=:]\s*)[^\s"',;]{4,}/gi,
    repl: "$1[REDACTED]",
  },
  {
    re: /(https?:\/\/)[^:\s/@]+:[^@\s/@]+@/gi,
    repl: "$1[REDACTED]@",
  },
  {
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
    repl: "[REDACTED]",
  },
  {
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    repl: "[REDACTED]",
  },
  {
    re: /([?&#](?:token|lt|access_token|bridgeToken|ticket)=)[^&\s"'#]+/gi,
    repl: "$1[REDACTED]",
  },
];

export function redactSecrets(raw) {
  let txt = String(raw ?? "");
  for (const { re, repl } of SECRET_RULES) {
    txt = txt.replace(re, repl);
  }
  return txt;
}

export const FALLBACK_VOICE_PROFILES = {
  schema_version: "1.0.0",
  source: "local_default",
  active_mode: "auto",
  manual_model_override: null,
  language: "pl",
  vad: {
    engine: "silero_with_dsp_fallback",
    silero_threshold: 0.5,
    dsp_energy_threshold: 0.018,
    barge_in_energy_threshold: 0.042,
    min_speech_ms: 120,
    barge_in_min_ms: 128,
    silence_timeout_ms: 580,
    sample_rate: 16000,
    frame_ms: 32,
    echo_guard_multiplier: 2.1,
  },
  asr: {
    engine: "auto",
    model: "large-v3-turbo",
    local_model: "base",
    language: "pl",
    beam_size: 1,
    vad_filter: true,
    initial_prompt:
      "Rozmowa techniczna po polsku z asystentem JARVIS. STM32, STM32H743, ESP32-S3, I2C, SPI, UART, PWM, MOSFET, 10 kΩ, 4.7 kΩ, 100 nF, 0.1 µF, 3.3 V, Git, TypeScript, Node.js, SQLite, ChromaDB.",
    enable_polish_tech_normalizer: true,
  },
  tts: {
    engine: "auto",
    preferred_order: ["piper_local", "colab_remote_tts", "elevenlabs_stream", "modal_voice_tts", "espeak_ng_local", "builtin_pcm"],
    sample_rate: 24000,
    piper_voice: "pl_PL-darkman-medium",
    elevenlabs_model: "eleven_flash_v2_5",
    elevenlabs_voice_id: "21m00Tcm4TlvDq8ikWAM",
    sentence_streaming: true,
    first_chunk_max_chars: 42,
  },
  profiles: {
    FAST: {
      label: "FAST — Błyskawiczna rozmowa codzienna",
      provider: "ollama",
      endpoint: "http://127.0.0.1:11434",
      model: "qwen3:4b-instruct-2507-q4_K_M",
      fallback_provider: "ollama",
      fallback_model: "qwen2.5-coder:3b",
      num_ctx: 4096,
      num_predict: 180,
      temperature: 0.45,
      think: false,
      tools_enabled: false,
      memory_rag_top_k: 3,
      estimated_vram_gb: 3.2,
      estimated_ram_gb: 4.2,
      max_sentences_spoken: 3,
      benchmark_metrics: { ttft_ms: null, tok_per_s: null, polish_score: null, tool_score: null },
    },
    SMART: {
      label: "SMART — Pamięć kontekstowa, elektronika, narzędzia",
      provider: "ollama",
      endpoint: "http://127.0.0.1:11434",
      model: "qwen3:4b-instruct-2507-q4_K_M",
      fallback_provider: "ollama",
      fallback_model: "qwen2.5-coder:3b",
      num_ctx: 4096,
      num_predict: 320,
      temperature: 0.35,
      think: false,
      tools_enabled: true,
      memory_rag_top_k: 6,
      estimated_vram_gb: 3.5,
      estimated_ram_gb: 4.8,
      max_sentences_spoken: 5,
      benchmark_metrics: { ttft_ms: null, tok_per_s: null, polish_score: null, tool_score: null },
    },
    DEEP: {
      label: "DEEP — Głęboka analiza kodu, dokumentacji i wieloetapowe zadania",
      provider: "ollama",
      endpoint: "http://127.0.0.1:11434",
      model: "qwen3:4b-instruct-2507-q4_K_M",
      fallback_provider: "ollama",
      fallback_model: "qwen2.5-coder:3b",
      num_ctx: 4096,
      num_predict: 512,
      temperature: 0.2,
      think: false,
      tools_enabled: true,
      forge_escalation: true,
      memory_rag_top_k: 8,
      estimated_vram_gb: 3.2,
      estimated_ram_gb: 5.0,
      max_sentences_spoken: 6,
      benchmark_metrics: { ttft_ms: null, tok_per_s: null, polish_score: null, tool_score: null },
    },
  },
  colab_benchmark: {
    imported: false,
    report_timestamp: null,
    gpu_name: null,
    gpu_vram_gb: null,
    cu_spent: 0,
    cu_budget_limit: 120,
    s2s_recommendation: "pipeline_recommended_until_colab_measured",
  },
};

function deepMerge(base, over) {
  if (!over || typeof over !== "object" || Array.isArray(over)) return over ?? base;
  const out = { ...(base || {}) };
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === "object" && !Array.isArray(v) && base && typeof base[k] === "object" && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function loadVoiceProfiles(configPath = DEFAULT_PROFILES_PATH) {
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
      return deepMerge(FALLBACK_VOICE_PROFILES, parsed);
    }
  } catch {
    /* fallback below */
  }
  return structuredClone(FALLBACK_VOICE_PROFILES);
}

let cachedGpu = { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
let cachedGpuAt = 0;
let gpuProbeInFlight = false;

function parseNvidiaSmiOutput(out) {
  const trimmed = String(out || "").trim();
  if (!trimmed) {
    return { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
  }
  const [name, util, memUsed, memTotal] = trimmed.split(/\r?\n/)[0].split(",").map((s) => s.trim());
  return {
    available: true,
    name,
    utilizationPct: Number(util) || 0,
    vramUsedMb: Number(memUsed) || 0,
    vramTotalMb: Number(memTotal) || 0,
  };
}

export function refreshHardwareMetricsAsync(force = false) {
  const now = Date.now();
  if (gpuProbeInFlight) return Promise.resolve(cachedGpu);
  if (!force && cachedGpuAt > 0 && now - cachedGpuAt <= 5000) {
    return Promise.resolve(cachedGpu);
  }
  gpuProbeInFlight = true;
  cachedGpuAt = now;
  return new Promise((resolve) => {
    try {
      execFile(
        "nvidia-smi",
        ["--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
        { encoding: "utf8", timeout: 1200 },
        (err, stdout) => {
          gpuProbeInFlight = false;
          cachedGpuAt = Date.now();
          if (err) {
            cachedGpu = { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
          } else {
            cachedGpu = parseNvidiaSmiOutput(stdout);
          }
          resolve(cachedGpu);
        },
      );
    } catch {
      gpuProbeInFlight = false;
      cachedGpu = { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
      resolve(cachedGpu);
    }
  });
}

/**
 * Sonda zasobów systemowych i GPU (nieblokujący execFile + cache 5 s, 0 ms blokowania pętli audio).
 */
export function probeHardwareMetrics(force = false) {
  const totalRamGb = Number((os.totalmem() / (1024 ** 3)).toFixed(2));
  const freeRamGb = Number((os.freemem() / (1024 ** 3)).toFixed(2));
  const usedRamPct = Math.round(((totalRamGb - freeRamGb) / Math.max(0.1, totalRamGb)) * 100);
  const now = Date.now();
  if (force || cachedGpuAt === 0 || now - cachedGpuAt > 5000) {
    void refreshHardwareMetricsAsync(force);
  }
  return {
    cpuCores: os.cpus().length,
    totalRamGb,
    freeRamGb,
    usedRamPct,
    gpu: cachedGpu,
  };
}
