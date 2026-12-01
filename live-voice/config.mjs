/**
 * JARVIS LIVE — Dynamiczna konfiguracja profili (config/voice_profiles.json)
 * z obsługą hot-reload, redakcji sekretów i telemetrii sprzętu (CPU/RAM/GPU).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");
export const DEFAULT_PROFILES_PATH = path.join(REPO_ROOT, "config", "voice_profiles.json");

const SECRET_RE = [
  /(sk-ant-|sk-|AIza|gsk_|hf_|ghp_|gho_|github_pat_|xox[baprs]-)[A-Za-z0-9_\-+=/~.]{4,}/gi,
  /(bearer\s+|basic\s+|token\s*[=:]\s*|api[_-]?key\s*[=:]\s*|password\s*[=:]\s*)[^\s"',;]{4,}/gi,
];

export function redactSecrets(raw) {
  let txt = String(raw ?? "");
  for (const re of SECRET_RE) {
    txt = txt.replace(re, "$1[REDACTED]");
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
    first_chunk_max_chars: 95,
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
      model: "qwen2.5-coder:3b",
      fallback_provider: "ollama",
      fallback_model: "qwen3:4b-instruct-2507-q4_K_M",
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

let cachedGpu = null;
let cachedGpuAt = 0;

/**
 * Sonda zasobów systemowych i GPU (nvidia-smi z krótkim cache 5 s, bez blokowania pętli audio).
 */
export function probeHardwareMetrics(force = false) {
  const totalRamGb = Number((os.totalmem() / (1024 ** 3)).toFixed(2));
  const freeRamGb = Number((os.freemem() / (1024 ** 3)).toFixed(2));
  const usedRamPct = Math.round(((totalRamGb - freeRamGb) / Math.max(0.1, totalRamGb)) * 100);
  const now = Date.now();
  if (force || now - cachedGpuAt > 5000) {
    cachedGpuAt = now;
    try {
      const out = execFileSync(
        "nvidia-smi",
        ["--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
        { encoding: "utf8", timeout: 1200, stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (out) {
        const [name, util, memUsed, memTotal] = out.split(/\r?\n/)[0].split(",").map((s) => s.trim());
        cachedGpu = {
          available: true,
          name,
          utilizationPct: Number(util) || 0,
          vramUsedMb: Number(memUsed) || 0,
          vramTotalMb: Number(memTotal) || 0,
        };
      } else {
        cachedGpu = { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
      }
    } catch {
      cachedGpu = { available: false, name: "CPU-only", utilizationPct: null, vramUsedMb: 0, vramTotalMb: 0 };
    }
  }
  return {
    cpuCores: os.cpus().length,
    totalRamGb,
    freeRamGb,
    usedRamPct,
    gpu: cachedGpu,
  };
}
