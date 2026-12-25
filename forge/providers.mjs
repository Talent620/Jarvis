/**
 * JARVIS FORGE — Universal Free-First & Local-Aware Provider Mesh.
 *
 * Architektura bez vendor lock-in:
 * - 14 dostawców w jednym katalogu z ścisłą 4-klasową taksonomią kosztów:
 *   `local` (0 USD, offline) | `free_api` (0 USD, limity RPM/RPD/TPM) |
 *   `promo_credit` (kredyty czasowe/miesięczne — wyłączone w zero_cost) | `paid` (blokowane w zero_cost).
 * - Domyślna polityka `zero_cost` GWARANTUJE 0 USD wydatków:
 *   * dopuszcza wyłącznie `local` i `free_api`,
 *   * dla OpenRoutera TWARDO wymusza sufiks `:free` na ID modelu,
 *   * blokuje Modal ($30 kredytów GPU), Hugging Face ($0.10) oraz Anthropic.
 * - Hardware Profiler (`detectHardwareProfile`) sprawdza CPU, RAM, GPU/VRAM i lokalną Ollamę
 *   (`/api/tags`) i dobiera optymalny podział Local ↔ Free Cloud pod konkretny sprzęt.
 * - Dynamiczny Router Ról (`selectCandidatesForRole`) przydziela różne modele do ról
 *   (`architect`, `developer`, `debugger`, `reviewer`), uwzględnia zdrowie (`429 Retry-After`),
 *   realną skuteczność z `ExperienceMemory` i preferuje INNEGO dostawcę do `reviewer` (cross-model review!).
 * - Wymienialność: `registerCustomProvider()` pozwala podpiąć dowolny nowy model/serwer bez zmian silnika.
 */
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  COST_CATEGORIES,
  costCategoryOf,
  createPromoBudgetGovernor,
  validatePromoBudgetSpec,
  verifyModalPromoStatus,
} from "./budget.mjs";
import {
  computeNextZoneMidnightMs,
  createQuotaEngine,
  getDstAwareResetWindowLabelPl,
} from "./quota-engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODAL_BRIDGE_SCRIPT = path.join(__dirname, "modal-bridge.py");

/** Usuń bloki rozumowania `<think>...</think>` emitowane przez modele Qwen3 / DeepSeek-R1 przed parsowaniem JSON/narzędzi. */
export function stripThinkingTags(text) {
  return String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/** Local CPU models need more time than API calls on a 4-core host. */
export function resolveOllamaTimeoutMs(hardware = null, timeoutMs = null) {
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) return timeoutMs;
  const isCpuLight = Boolean(hardware && !hardware.gpu && hardware.cpuCores <= 4);
  return isCpuLight ? 600_000 : 120_000;
}

/** @typedef {"local" | "free_api" | "promo_credit" | "paid"} CostTier */
/** @typedef {"architect" | "developer" | "debugger" | "reviewer"} ForgeRole */

export const FORGE_PROVIDERS = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude (Płatne)',
    costTier: 'paid',
    protocol: 'anthropic',
    endpoint: 'https://api.anthropic.com/v1/messages',
    envKeys: ['ANTHROPIC_API_KEY'],
    requiresKey: true,
    limitsNote: 'Płatne za token — twardo ZABLOKOWANE w trybie zero_cost.',
    privacyNote: 'Wymaga jawnej zgody costPolicy=allow_paid.',
    contextChars: 140_000,
    roleModels: {
      architect: 'claude-sonnet-4-6',
      developer: 'claude-sonnet-4-6',
      debugger: 'claude-sonnet-4-6',
      reviewer: 'claude-sonnet-4-6',
    },
    rolePriority: { architect: 100, developer: 100, debugger: 100, reviewer: 100 },
  },
  ollama: {
    id: "ollama",
    label: "Ollama (Lokalny CPU/GPU)",
    costTier: "local",
    protocol: "ollama",
    endpoint: process.env.OLLAMA_URL || "http://127.0.0.1:11434",
    envKeys: [],
    requiresKey: false,
    limitsNote: "Bez limitów API, 0 USD, 100% prywatne i offline.",
    privacyNote: "Dane nigdy nie opuszczają urządzenia.",
    contextChars: 24_000,
    roleModels: {
      architect: "qwen3:8b",
      developer: "qwen2.5-coder:7b",
      debugger: "qwen2.5-coder:7b",
      reviewer: "qwen3:8b",
    },
    rolePriority: { architect: 72, developer: 78, debugger: 76, reviewer: 72 },
  },
  gemini: {
    id: "gemini",
    label: "Google AI Studio (Gemini Free)",
    costTier: "free_api",
    protocol: "gemini",
    endpoint: "https://generativelanguage.googleapis.com/v1beta",
    envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    requiresKey: true,
    limitsNote: "~10–15 RPM, 250–1500 RPD (Gemini 3.8 Flash / 3.5 Flash-Lite), reset północ PT, bez karty.",
    privacyNote: "Dla użytkowników z EOG/Polski bezpłatna kwota Google AI Studio jest objęta zasadami ochrony danych jak Paid Services (bez trenowania modeli); Forge dodatkowo redaguje sekrety.",
    contextChars: 120_000,
    roleModels: {
      architect: "gemini-3.8-flash",
      developer: "gemini-3.8-flash",
      debugger: "gemini-3.8-flash",
      reviewer: "gemini-3.5-flash-lite",
    },
    fallbackModels: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
    rolePriority: { architect: 96, developer: 90, debugger: 92, reviewer: 94 },
  },
  cerebras: {
    id: "cerebras",
    label: "Cerebras Inference (Free ~2000 tok/s)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.cerebras.ai/v1/chat/completions",
    extraHeaders: { "User-Agent": "JARVIS-Forge/7.0" },
    envKeys: ["CEREBRAS_API_KEY"],
    requiresKey: true,
    limitsNote: "~1M tokenów/dzień, 5–30 RPM, ekstremalna szybkość, bez karty.",
    privacyNote: "API chmurowe; nie wysyłać sekretów.",
    contextChars: 48_000,
    roleModels: {
      architect: "gpt-oss-120b",
      developer: "qwen-3.8-27b",
      debugger: "gpt-oss-120b",
      reviewer: "qwen-3.8-27b",
    },
    rolePriority: { architect: 86, developer: 93, debugger: 90, reviewer: 85 },
  },
  groq: {
    id: "groq",
    label: "Groq Cloud (Free Fast LPU)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    envKeys: ["GROQ_API_KEY"],
    requiresKey: true,
    limitsNote: "30 RPM, ~1000 RPD, ciasne ~8K TPM / 200K TPD — idealne z kompaktowaną Repo Map.",
    privacyNote: "API chmurowe; bez karty.",
    contextChars: 18_000, // celowo mniejsze okno pod 8K TPM!
    roleModels: {
      architect: "moonshotai/kimi-k2-instruct",
      developer: "moonshotai/kimi-k2-instruct",
      debugger: "llama-3.3-70b-versatile",
      reviewer: "llama-3.3-70b-versatile",
    },
    rolePriority: { architect: 82, developer: 88, debugger: 86, reviewer: 82 },
  },
  mistral: {
    id: "mistral",
    label: "Mistral La Plateforme (Experiment Free)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.mistral.ai/v1/chat/completions",
    envKeys: ["MISTRAL_API_KEY"],
    requiresKey: true,
    limitsNote: "Plan Experiment: ~1 req/s, wysoki limit miesięczny, bez karty (wymaga weryfikacji tel.).",
    privacyNote: "Przetwarzanie w UE dostępne; plan Experiment może używać danych do ulepszania.",
    contextChars: 64_000,
    roleModels: {
      architect: "mistral-large-latest",
      developer: "codestral-latest",
      debugger: "mistral-large-latest",
      reviewer: "mistral-small-latest",
    },
    rolePriority: { architect: 88, developer: 91, debugger: 88, reviewer: 87 },
  },
  nvidia: {
    id: "nvidia",
    label: "NVIDIA NIM (Developer Free)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
    envKeys: ["NVIDIA_API_KEYS", "NVIDIA_API_KEY", "NVIDIA_NIM_API_KEY"],
    requiresKey: true,
    limitsNote: "Darmowy katalog Developer Program (~40 RPM), rotacja puli kluczy round-robin.",
    privacyNote: "Do prototypowania i rozwoju.",
    contextChars: 48_000,
    roleModels: {
      architect: "nvidia/nemotron-3-ultra-550b-a55b",
      developer: "qwen/qwen4-35b-a3b",
      debugger: "qwen/qwen4-35b-a3b",
      reviewer: "nvidia/nemotron-3.5-lightning-30b-a3b",
    },
    fallbackModels: [
      "qwen/qwen4-35b-a3b",
      "nvidia/nemotron-3-ultra-550b-a55b",
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
    ],
    rolePriority: { architect: 85, developer: 92, debugger: 91, reviewer: 84 },
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter (:free only)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    extraHeaders: { "HTTP-Referer": "https://jarvis.app", "X-Title": "JARVIS Forge" },
    envKeys: ["OPENROUTER_API_KEY"],
    requiresKey: true,
    requireFreeSuffixInZeroCost: true,
    limitsNote: "20 RPM, 50 RPD. W trybie zero_cost wyłącznie modele `:free` za 0.00 PLN (bez doładowania $10 i bez płatnych modeli).",
    privacyNote: "Zależy od upstream dostawcy modelu `:free`.",
    contextChars: 48_000,
    roleModels: {
      architect: "prime-intellect/intellect-4:free",
      developer: "z-ai/glm-5.3:free",
      debugger: "z-ai/glm-5.3:free",
      reviewer: "google/gemma-4-31b-it:free",
    },
    fallbackModels: [
      "z-ai/glm-5.3:free",
      "prime-intellect/intellect-4:free",
      "google/gemma-4-31b-it:free",
      "google/gemma-4-26b-a4b-it:free",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "nvidia/nemotron-3.5-lightning:free",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
      "scaledown/toolcall:free",
      "scaledown/toolcall-fast:free",
      "recursive/flint-v1.1:free",
      "openrouter/free",
    ],
    rolePriority: { architect: 84, developer: 86, debugger: 85, reviewer: 86 },
  },
  github: {
    id: "github",
    label: "GitHub Models (Wycofane 30.07.2026)",
    deprecated: true,
    retiredNote: "GitHub Models zakończyło działanie 30.07.2026 — użyj NVIDIA NIM, Google AI Studio lub OpenCode.",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://models.github.ai/inference/chat/completions",
    envKeys: ["GITHUB_MODELS_TOKEN", "GITHUB_TOKEN"],
    requiresKey: true,
    limitsNote: "USŁUGA WYŁĄCZONA 30.07.2026 (zachowane tylko dla kompatybilności konfiguracji).",
    privacyNote: "Wycofane — wykluczone z automatycznego routingu.",
    contextChars: 48_000,
    roleModels: {
      architect: "openai/gpt-4.1-mini",
      developer: "openai/gpt-4.1-mini",
      debugger: "openai/gpt-4.1-mini",
      reviewer: "openai/gpt-4.1-mini",
    },
    rolePriority: { architect: 0, developer: 0, debugger: 0, reviewer: 0 },
  },
  sambanova: {
    id: "sambanova",
    label: "SambaNova Cloud (Free Tier)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.sambanova.ai/v1/chat/completions",
    envKeys: ["SAMBANOVA_API_KEY"],
    requiresKey: true,
    limitsNote: "Darmowy tier OpenAI-compat z limitami RPM/RPD, szybkie Qwen/Llama, bez karty.",
    privacyNote: "API chmurowe.",
    contextChars: 32_000,
    roleModels: {
      architect: "Meta-Llama-3.3-70B-Instruct",
      developer: "Qwen2.5-Coder-32B-Instruct",
      debugger: "Meta-Llama-3.3-70B-Instruct",
      reviewer: "Meta-Llama-3.3-70B-Instruct",
    },
    rolePriority: { architect: 80, developer: 87, debugger: 84, reviewer: 80 },
  },
  siliconflow: {
    id: "siliconflow",
    label: "SiliconFlow Free Tier (Qwen/DeepSeek/GLM)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.siliconflow.com/v1/chat/completions",
    envKeys: ["SILICONFLOW_API_KEY"],
    requiresKey: true,
    limitsNote: "Darmowe warianty modeli open-weight (Qwen2.5-Coder 7B, Qwen3 8B, DeepSeek-R1 8B, GLM-4 9B), OpenAI-compat.",
    privacyNote: "API chmurowe; nie wysyłać sekretów.",
    contextChars: 32_000,
    roleModels: {
      architect: "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
      developer: "Qwen/Qwen2.5-Coder-7B-Instruct",
      debugger: "Qwen/Qwen3-8B",
      reviewer: "THUDM/GLM-4-9B-0414",
    },
    fallbackModels: [
      "Qwen/Qwen2.5-Coder-7B-Instruct",
      "Qwen/Qwen3-8B",
      "deepseek-ai/DeepSeek-R1-0528-Qwen3-8B",
      "THUDM/GLM-4-9B-0414",
    ],
    rolePriority: { architect: 76, developer: 82, debugger: 79, reviewer: 78 },
  },
  cloudflare: {
    id: "cloudflare",
    label: "Cloudflare Workers AI (10K Neurons/dzień)",
    costTier: "free_api",
    protocol: "cloudflare",
    endpoint: "https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/chat/completions",
    envKeys: ["CLOUDFLARE_API_TOKEN", "CF_API_TOKEN"],
    accountEnvKeys: ["CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID"],
    requiresKey: true,
    limitsNote: "10 000 Neurons/dzień (reset 00:00 UTC). Wymaga Workers Free (na Paid nalicza powyżej 10K!).",
    privacyNote: "Wymaga CF_ACCOUNT_ID + CF_API_TOKEN.",
    contextChars: 24_000,
    roleModels: {
      architect: "@cf/qwen/qwen2.5-coder-32b-instruct",
      developer: "@cf/qwen/qwen2.5-coder-32b-instruct",
      debugger: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      reviewer: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    },
    rolePriority: { architect: 74, developer: 77, debugger: 76, reviewer: 75 },
  },
  colab: {
    id: "colab",
    label: "Google Colab Pro+ (GPU / limit CU)",
    costTier: "paid",
    protocol: "openai",
    endpoint: process.env.JARVIS_COLAB_URL || "",
    envKeys: ["JARVIS_COLAB_TOKEN"],
    requiresKey: true,
    limitsNote: "Domyślnie zablokowany. Wymaga allow_paid, jawnego JARVIS_COLAB_MAX_CU i aktywnej sesji GPU.",
    privacyNote: "Zdalny runtime Google Colab. Lokalny Forge wykonuje narzędzia; notebook zwraca jedynie tool_calls.",
    contextChars: 24_000,
    roleModels: {
      architect: "jarvis-colab-current",
      developer: "jarvis-colab-current",
      debugger: "jarvis-colab-current",
      reviewer: "jarvis-colab-current",
    },
    rolePriority: { architect: 91, developer: 93, debugger: 92, reviewer: 90 },
  },
  cohere: {
    id: "cohere",
    label: "Cohere (Trial 1000/mies.)",
    costTier: "free_api",
    protocol: "openai",
    endpoint: "https://api.cohere.ai/compatibility/v1/chat/completions",
    envKeys: ["COHERE_API_KEY"],
    requiresKey: true,
    limitsNote: "20 RPM, 1000 wywołań/mies., bez karty.",
    privacyNote: "Klucz Trial — używać jako rezerwa.",
    contextChars: 48_000,
    roleModels: {
      architect: "command-a-03-2025",
      developer: "command-a-03-2025",
      debugger: "command-a-03-2025",
      reviewer: "command-a-03-2025",
    },
    rolePriority: { architect: 75, developer: 70, debugger: 72, reviewer: 78 },
  },
  huggingface: {
    id: "huggingface",
    label: "Hugging Face Inference ($0.10/mies.)",
    costTier: "promo_credit",
    protocol: "openai",
    endpoint: "https://router.huggingface.co/v1/chat/completions",
    envKeys: ["HF_TOKEN", "HUGGINGFACE_API_KEY"],
    requiresKey: true,
    limitsNote: "Tylko $0.10/mies. kredytów dla darmowych kont — wyłączone w domyślnym zero_cost.",
    privacyNote: "Kredyt miesięczny — wymaga jawnej polityki allow_credits.",
    contextChars: 32_000,
    roleModels: {
      architect: "Qwen/Qwen2.5-Coder-32B-Instruct",
      developer: "Qwen/Qwen2.5-Coder-32B-Instruct",
      debugger: "Qwen/Qwen2.5-Coder-32B-Instruct",
      reviewer: "Qwen/Qwen2.5-Coder-32B-Instruct",
    },
    rolePriority: { architect: 60, developer: 65, debugger: 62, reviewer: 60 },
  },
  modal: {
    id: "modal",
    label: "Modal Serverless GPU ($30/mies. kredyty)",
    costTier: "promo_credit",
    protocol: "openai",
    endpoint: process.env.MODAL_BRAIN_URL || "",
    envKeys: ["MODAL_BRAIN_KEY"],
    requiresKey: true,
    limitsNote: "Kredyty $30/mies. (ryzyko naliczenia po limicie + cold start >20 s) — wyłączone w zero_cost.",
    privacyNote: "Własny serverless vLLM; nigdy nie wybudzany automatycznie bez zgody.",
    contextChars: 32_000,
    roleModels: {
      architect: "Qwen/Qwen3-32B-AWQ",
      developer: "Qwen/Qwen3-32B-AWQ",
      debugger: "Qwen/Qwen3-32B-AWQ",
      reviewer: "Qwen/Qwen3-32B-AWQ",
    },
    rolePriority: { architect: 89, developer: 89, debugger: 89, reviewer: 89 },
  },
};

/** Wykryj rzeczywiste zasoby sprzętowe (CPU, RAM, GPU/VRAM) i zarekomenduj profil lokalnych modeli. */
export function detectHardwareProfile() {
  const cpuCores = os.cpus()?.length || 1;
  const totalRamGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const freeRamGb = Number((os.freemem() / (1024 ** 3)).toFixed(1));

  let gpu = null;
  try {
    const out = execFileSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2500,
    }).trim();
    if (out) {
      const [name, vramMb] = out.split(/\r?\n/)[0].split(",").map((s) => s.trim());
      gpu = { name, vramGb: Number((Number(vramMb || 0) / 1024).toFixed(1)) };
    }
  } catch { /* brak nvidia-smi / GPU */ }

  let tier = "cpu_light";
  let recommendedOllamaModels = ["qwen2.5-coder:3b", "qwen3:4b-instruct-2507-q4_K_M"];
  let localStrategy = "CPU bez GPU: używaj lokalnej Ollamy (modele non-thinking 3B–4B) do prostych/średnich poprawek i recenzji, a cięższe kodowanie kieruj do puli free_api.";

  if (gpu && gpu.vramGb >= 20) {
    tier = "gpu_pro";
    recommendedOllamaModels = ["qwen3-coder:30b", "qwen2.5-coder:32b", "qwen3:14b"];
    localStrategy = `GPU ${gpu.vramGb} GB VRAM: pełne lokalne kodowanie i debugowanie bez limitów API, darmowa chmura jako niezależny Reviewer.`;
  } else if (gpu && gpu.vramGb >= 10) {
    tier = "gpu_mid";
    recommendedOllamaModels = ["qwen2.5-coder:14b", "qwen2.5-coder:7b", "qwen3:8b"];
    localStrategy = `GPU ${gpu.vramGb} GB VRAM: lokalny Developer (7B–14B Q4) + darmowa chmura dla trudnego planowania i recenzji.`;
  } else if (gpu && gpu.vramGb >= 4) {
    tier = "gpu_entry";
    recommendedOllamaModels = ["qwen2.5-coder:3b", "qwen3:4b-instruct-2507-q4_K_M"];
    localStrategy = `GPU ${gpu.vramGb} GB VRAM: szybki lokalny Refleks (3B–4B Q4) + darmowa chmura (Gemini/Cerebras/Groq/Mistral) dla głównych zadań.`;
  } else if (totalRamGb >= 24) {
    tier = "cpu_heavy";
    recommendedOllamaModels = ["qwen2.5-coder:7b", "qwen3:4b-instruct-2507-q4_K_M"];
    localStrategy = `CPU + ${totalRamGb} GB RAM: modele 4B–7B Q4 użyteczne lokalnie do prostych zmian; do dużych refaktorów preferuj darmowe API.`;
  }

  return {
    platform: process.platform,
    arch: process.arch,
    cpuCores,
    totalRamGb,
    freeRamGb,
    gpu,
    tier,
    recommendedOllamaModels,
    localStrategy,
  };
}

/** Wybierz najlepszy zainstalowany lokalnie model Ollama dla danej roli (z obsługą eskalacji i cross-model review). */
export function pickBestLocalOllamaModel(installedModels, role, hardware, { excludeModels = [], preferDifferentModelFrom = null, preferredModel = null } = {}) {
  const list = (installedModels || []).map((m) => String(m || "")).filter(Boolean);
  if (!list.length) return null;
  if (preferredModel) {
    const exact = list.find((m) => m === preferredModel || m.startsWith(`${preferredModel}:`));
    if (exact) return exact;
  }

  const isCpuLight = Boolean(hardware && !hardware.gpu && (hardware.cpuCores || 4) <= 4);
  const excluded = new Set((excludeModels || []).map((m) => String(m || "").replace(/^ollama\//, "")));
  const useCoderPrefs = role === "developer" || role === "debugger" || (role === "architect" && isCpuLight && !preferDifferentModelFrom);
  const prefs = useCoderPrefs
    ? [/qwen3[-.]?coder/i, /qwen2\.5-coder:(?:7|14|32)b/i, /qwen3:.*instruct/i, /qwen2\.5-coder/i, /codestral/i, /deepseek-coder/i, /devstral/i, /qwen3/i, /llama3/i]
    : [/qwen3:.*instruct/i, /qwen2\.5-coder/i, /qwen3/i, /deepseek-r1/i, /phi4/i, /gemma3/i, /llama3/i];

  // Na słabszym sprzęcie (<=10GB RAM bez GPU) unikaj wielkich modeli 14B+, jeśli dostępny jest mniejszy (3B–8B)
  const avoidHuge = !hardware?.gpu && (hardware?.totalRamGb || 8) <= 10;
  const sizeFiltered = avoidHuge ? list.filter((m) => !/:(?:14b|20b|27b|30b|32b|70b|72b)\b/i.test(m)) : list;
  const basePool = sizeFiltered.length ? sizeFiltered : list;
  const notExcluded = basePool.filter((m) => !excluded.has(m));
  let pool = notExcluded.length ? notExcluded : basePool;

  // Przy recenzji lub eskalacji preferuj INNY zainstalowany model lokalny (np. qwen3:4b-instruct vs qwen2.5-coder:3b)
  if (preferDifferentModelFrom) {
    const diffName = String(preferDifferentModelFrom).replace(/^ollama\//, "");
    const others = pool.filter((m) => m !== diffName);
    if (others.length) pool = others;
  }

  const paramSizeB = (name) => {
    const m = String(name).match(/:(\d+(?:\.\d+)?)b\b/i);
    return m ? Number(m[1]) : 0;
  };
  for (const re of prefs) {
    const hits = pool.filter((m) => re.test(m));
    if (hits.length) {
      hits.sort((a, b) => paramSizeB(b) - paramSizeB(a));
      return hits[0];
    }
  }
  return pool[0];
}

/**
 * Czy dany dostawca + model są dozwolone w wybranej polityce kosztowej?
 * 3 kategorie bez wydatków z kieszeni:
 *  - A. `local_free` (`local`)
 *  - B. `api_free` (`free_api`)
 *  - C. `promo_credits` (`promo_credit`) — WYŁĄCZNIE z jawną kopertą budżetową + limitem czasu, ZERO przejścia na `paid`!
 */
export const FREE_MODEL_ALLOWLIST = ["openrouter/free"];

export function isAllowedByCostPolicy(providerSpec, modelId, costPolicy = "zero_cost", opts = {}) {
  if (!providerSpec) return { ok: false, reason: "Nieznany dostawca." };
  const tier = providerSpec.costTier;
  const knownTiers = new Set(["local", "free_api", "promo_credit", "paid", "subscription_cli"]);
  if (!knownTiers.has(String(tier || ""))) {
    return { ok: false, category: "unknown", reason: `Nieznana klasa kosztu "${tier}" dla ${providerSpec.id} — zablokowano (fail-closed).` };
  }
  const category = costCategoryOf(tier);
  if (costPolicy === "local_only") {
    return category === COST_CATEGORIES.LOCAL_FREE
      ? { ok: true, category }
      : { ok: false, category, reason: "Polityka local_only dopuszcza wyłącznie modele lokalne (kategoria A: Local Free)." };
  }
  if (costPolicy === "zero_cost") {
    if (category !== COST_CATEGORIES.LOCAL_FREE && category !== COST_CATEGORIES.API_FREE) {
      return { ok: false, category, reason: `Dostawca ${providerSpec.id} ma kategorię "${category}" — zablokowany w trybie zero_cost (tylko Local Free + API Free).` };
    }
    if (providerSpec.requireFreeSuffixInZeroCost) {
      const normModel = String(modelId || "").trim().toLowerCase();
      if (!/:free$/i.test(normModel) && normModel !== "openrouter/free") {
        return { ok: false, category, reason: `OpenRouter w trybie zero_cost dopuszcza wyłącznie modele z sufiksem ":free" lub "openrouter/free" (otrzymano "${modelId}").` };
      }
    }
    return { ok: true, category };
  }
  if (costPolicy === "subscription_only") {
    if (category === COST_CATEGORIES.LOCAL_FREE || tier === "subscription_cli") {
      return { ok: true, category };
    }
    return { ok: false, category, reason: `Polityka subscription_only blokuje "${providerSpec.id}" (wymaga local lub oficjalnej subskrypcji CLI/OAuth).` };
  }
  if (costPolicy === "allow_promo_credits" || costPolicy === "allow_credits") {
    if (category === COST_CATEGORIES.PAID) {
      return { ok: false, category, reason: `Dostawca ${providerSpec.id} należy do rozliczenia płatnego — twardo zablokowany w polityce kredytów promocyjnych.` };
    }
    if (providerSpec.requireFreeSuffixInZeroCost) {
      const normModel = String(modelId || "").trim().toLowerCase();
      if (!/:free$/i.test(normModel) && normModel !== "openrouter/free") {
        return { ok: false, category, reason: `OpenRouter bez sufiksu ":free" wymaga płatnych środków — zablokowany w polityce kredytów promocyjnych.` };
      }
    }
    if (category === COST_CATEGORIES.PROMO_CREDITS) {
      if (!opts.promoGovernor) {
        const check = validatePromoBudgetSpec(opts.promoBudget);
        if (!check.ok) {
          return { ok: false, category, reason: `Kredyty promocyjne (${providerSpec.id}) zablokowane bez jawnego budżetu i limitu czasu: ${check.reason}` };
        }
      }
    }
    return { ok: true, category };
  }
  if (costPolicy === "allow_paid") {
    return { ok: true, category };
  }
  return {
    ok: false,
    category,
    reason: `Nieznana polityka kosztowa "${costPolicy}" — zablokowano (fail-closed).`,
  };
}

function parseGoDurationMs(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2];
    if (!Number.isFinite(val)) continue;
    if (unit === "h") total += val * 3_600_000;
    else if (unit === "m") total += val * 60_000;
    else if (unit === "s") total += val * 1000;
    else if (unit === "ms") total += val;
  }
  return matched && total > 0 ? Math.round(total) : null;
}

function nextUtcMidnightMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 15);
}

function nextPacificMidnightMs(nowMs = Date.now()) {
  try {
    return computeNextZoneMidnightMs(nowMs, "America/Los_Angeles") + 15_000;
  } catch {
    return nextUtcMidnightMs(nowMs);
  }
}

/**
 * Uniwersalny parser czasu odnowienia limitu (`429`) dla OpenRouter, Groq, Gemini, NVIDIA, Cloudflare i Cohere.
 * Zwraca `{ waitMs, resetAtMs, resetAtIso, isDailyLimit, source }`.
 */
export function parseUniversalRateLimitResetMs({
  providerId = "",
  retryAfter = null,
  resetHeader = null,
  resetRequests = null,
  resetTokens = null,
  errorText = "",
  nowMs = Date.now(),
} = {}) {
  const capMs = 26 * 3600_000;
  const finish = (rawWaitMs, source, isDailyLimit = false) => {
    const waitMs = Math.max(5_000, Math.min(capMs, Math.round(rawWaitMs)));
    const resetAtMs = nowMs + waitMs;
    return {
      waitMs,
      resetAtMs,
      resetAtIso: new Date(resetAtMs).toISOString(),
      isDailyLimit,
      source,
    };
  };

  // 1. Retry-After (sekundy lub data HTTP)
  if (retryAfter !== null && retryAfter !== undefined && String(retryAfter).trim()) {
    const raStr = String(retryAfter).trim();
    const sec = Number(raStr);
    if (Number.isFinite(sec) && sec > 0) return finish(sec * 1000, "retry-after-seconds", sec >= 3600);
    const at = Date.parse(raStr);
    if (Number.isFinite(at) && at > nowMs) return finish(at - nowMs, "retry-after-date", at - nowMs >= 3600_000);
  }

  // 2. X-RateLimit-Reset / -Requests / -Tokens (epoka ms, epoka s lub czas relatywny Go jak "2m59.56s")
  for (const [srcName, rawVal] of [
    ["x-ratelimit-reset", resetHeader],
    ["x-ratelimit-reset-requests", resetRequests],
    ["x-ratelimit-reset-tokens", resetTokens],
  ]) {
    if (rawVal === null || rawVal === undefined) continue;
    const s = String(rawVal).trim();
    if (!s) continue;
    const num = Number(s);
    if (Number.isFinite(num) && num > 0) {
      if (num >= 1e12) {
        if (num > nowMs) return finish(num - nowMs, `${srcName}-epoch-ms`, num - nowMs >= 3600_000);
      } else if (num >= 1e9) {
        const ms = num * 1000;
        if (ms > nowMs) return finish(ms - nowMs, `${srcName}-epoch-s`, ms - nowMs >= 3600_000);
      } else {
        return finish(num * 1000, `${srcName}-seconds`, num >= 3600);
      }
    }
    const goMs = parseGoDurationMs(s);
    if (goMs) return finish(goMs, `${srcName}-duration`, goMs >= 3600_000);
    const isoAt = Date.parse(s);
    if (Number.isFinite(isoAt) && isoAt > nowMs) return finish(isoAt - nowMs, `${srcName}-date`, isoAt - nowMs >= 3600_000);
  }

  // 3. Treść błędu Gemini / API ("Please retry in 56.49s" / "retryDelay":"56s")
  const msg = String(errorText || "");
  if (msg) {
    const retryInMatch = msg.match(/(?:retry\s+in|try\s+again\s+in|retryDelay["']?\s*[:=]\s*["']?)\s*([0-9hms.\s]{1,24})/i);
    if (retryInMatch) {
      const token = retryInMatch[1].trim().replace(/["'.,;]+$/, "");
      const goMs = parseGoDurationMs(token);
      if (goMs) return finish(goMs, "error-body-duration", goMs >= 3600_000);
      const sec = Number(token);
      if (Number.isFinite(sec) && sec > 0) return finish(sec * 1000, "error-body-seconds", sec >= 3600);
    }
    // 4. Limit dobowy (00:00 UTC dla OpenRouter/Cloudflare, północ PT dla Gemini)
    if (/per[-_\s]?day|\brpd\b|daily\s+(?:limit|quota)|free-models-per-day|quota\s+exceeded.*day/i.test(msg)) {
      const pid = String(providerId || "").toLowerCase();
      const target = pid === "gemini" ? nextPacificMidnightMs(nowMs) : nextUtcMidnightMs(nowMs);
      return finish(target - nowMs, pid === "gemini" ? "daily-reset-pt" : "daily-reset-utc", true);
    }
  }

  return finish(60_000, "default-60s", false);
}

function escapeRawControlsInJsonStrings(input) {
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (escaped) {
      // RFC 8259 nie dopuszcza `\'` w stringu JSON (częsty błąd małych modeli generujących kod JS/Python)
      if (ch === "'") {
        out = out.slice(0, -1) + "'";
      } else {
        out += ch;
      }
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      out += ch;
    } else if (ch === '"') {
      inStr = false;
      out += ch;
    } else if (ch === "\n") {
      out += "\\n";
    } else if (ch === "\r") {
      out += "\\r";
    } else if (ch === "\t") {
      out += "\\t";
    } else {
      out += ch;
    }
  }
  return out;
}

function safeJsonParseRelaxed(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { /* retry relaxed */ }
  try {
    // Usuń końcowe przecinki przed `}` lub `]`, napraw `\'` oraz surowe znaki nowej linii wewnątrz stringów JSON
    const repaired = escapeRawControlsInJsonStrings(s).replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(repaired);
  } catch {
    return null;
  }
}

/**
 * Wyłuskaj wywołania narzędzi osadzone w treści tekstu (np. Ollama `qwen2.5-coder:3b` zwraca JSON w `content`,
 * a modele Qwen3/Hermes potrafią emitować `<tool_call>{...}</tool_call>`).
 */
export function extractInlineToolCallsFromText(text, tools = []) {
  const cleaned = stripThinkingTags(text);
  if (!cleaned) return [];
  const allowed = new Set((tools || []).map((t) => t.name).filter(Boolean));
  const out = [];

  const pushCandidate = (obj) => {
    if (!obj || typeof obj !== "object") return;
    const name = obj.name || obj.tool || obj.tool_name || obj.function?.name || (typeof obj.function === "string" ? obj.function : "");
    if (!name || (allowed.size > 0 && !allowed.has(name))) return;
    let args = obj.arguments ?? obj.args ?? obj.input ?? obj.parameters ?? obj.function?.arguments ?? {};
    if (typeof args === "string") {
      args = safeJsonParseRelaxed(args) ?? { _raw: args };
    }
    if (!args || typeof args !== "object") args = {};
    out.push({ id: `inline_${out.length + 1}_${Date.now()}`, name, arguments: args });
  };

  // 1. Bloki <tool_call>...</tool_call>
  const hermesMatches = [...cleaned.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)];
  for (const m of hermesMatches) {
    const parsed = safeJsonParseRelaxed(m[1]);
    if (parsed) pushCandidate(parsed);
  }
  if (out.length) return out;

  // 2. Bloki ```json ... ``` lub czysty obiekt JSON (po usunięciu ew. niedomkniętego <tool_call>)
  const stripped = cleaned.replace(/<\/?tool_call>/gi, "").trim();
  const fenced = [...stripped.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const candidates = fenced.length ? fenced : [stripped];
  for (const cand of candidates) {
    const parsed = safeJsonParseRelaxed(cand);
    if (parsed) {
      if (Array.isArray(parsed)) parsed.forEach(pushCandidate);
      else pushCandidate(parsed);
      if (out.length) return out;
    } else {
      // 2b. NDJSON / wiele obiektów JSON linia po linii (częste w Ollama qwen2.5-coder:3b!)
      const lines = cand.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("{") && l.endsWith("}"));
      for (const ln of lines) {
        const obj = safeJsonParseRelaxed(ln);
        if (obj) pushCandidate(obj);
      }
      if (out.length) return out;

      const start = cand.indexOf("{");
      const end = cand.lastIndexOf("}");
      if (start >= 0 && end > start) {
        const obj = safeJsonParseRelaxed(cand.slice(start, end + 1));
        if (obj) {
          pushCandidate(obj);
          if (out.length) return out;
        }
      }
    }
  }
  return out;
}

/**
 * Zdiagnozuj przyczynę braku poprawnego wywołania narzędzia w odpowiedzi tekstowej modelu:
 * - `unknown_tool`: model wywołał nieistniejące narzędzie (np. `createTaskScheduler`),
 * - `malformed_json`: niekompletny lub uszkodzony JSON wywołania narzędzia,
 * - `code_without_tool`: model wypisał gotowy kod w bloku markdown zamiast użyć `edit_file`/`write_file`.
 */
export function detectMalformedOrUnknownToolCall(text, tools = []) {
  const cleaned = stripThinkingTags(text);
  if (!cleaned) return { kind: null };
  const allowed = new Set((tools || []).map((t) => t.name).filter(Boolean));
  const stripped = cleaned.replace(/<\/?tool_call>/gi, "").trim();
  const fenced = [...stripped.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  for (const cand of fenced.length ? fenced : [stripped]) {
    const start = cand.indexOf("{");
    const end = cand.lastIndexOf("}");
    if (start >= 0 && end > start) {
      const obj = safeJsonParseRelaxed(cand.slice(start, end + 1));
      if (obj && typeof obj === "object") {
        const name = obj.name || obj.tool || obj.tool_name || obj.function?.name || (typeof obj.function === "string" ? obj.function : "");
        if (typeof name === "string" && name.trim() && allowed.size > 0 && !allowed.has(name.trim())) {
          return { kind: "unknown_tool", toolName: name.trim() };
        }
      }
    }
  }
  if (/<tool_call>|\{\s*"(?:name|tool|tool_name|function|arguments)"\s*:/i.test(cleaned)) {
    return { kind: "malformed_json" };
  }
  if (/```(?:js|mjs|cjs|ts|tsx|javascript|typescript|python|py|diff)\b[\s\S]{15,}```/i.test(cleaned)) {
    return { kind: "code_without_tool" };
  }
  return { kind: null };
}

/** Znormalizuj odpowiedź OpenAI-compatible do kontraktu Forge { content, toolCalls, usage }. */
function parseOpenAiResponse(data, tools = []) {
  const msg = data?.choices?.[0]?.message || {};
  let toolCalls = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map((tc, i) => {
        let parsedArgs = {};
        const rawArgs = tc?.function?.arguments;
        if (typeof rawArgs === "string") {
          try { parsedArgs = JSON.parse(rawArgs); } catch { parsedArgs = { _raw: rawArgs }; }
        } else if (rawArgs && typeof rawArgs === "object") {
          parsedArgs = rawArgs;
        }
        return {
          id: tc.id || `tc_${i + 1}`,
          name: tc?.function?.name || "",
          arguments: parsedArgs,
        };
      }).filter((t) => t.name)
    : [];
  let cleanContent = typeof msg.content === "string" ? stripThinkingTags(msg.content) : "";
  if (!cleanContent && !toolCalls.length && typeof msg.reasoning_content === "string" && msg.reasoning_content.trim()) {
    cleanContent = stripThinkingTags(msg.reasoning_content);
  }
  if (!toolCalls.length && cleanContent && tools.length) {
    toolCalls = extractInlineToolCallsFromText(cleanContent, tools);
  }
  return {
    content: cleanContent,
    toolCalls,
    usage: {
      inputTokens: Number(data?.usage?.prompt_tokens || 0),
      outputTokens: Number(data?.usage?.completion_tokens || 0),
    },
  };
}

/** Wywołanie protokołu OpenAI-compatible (Cerebras, Groq, Mistral, OpenRouter, NVIDIA, GitHub, SambaNova, Cohere, Cloudflare, Modal, HF). */
async function callOpenAiProtocol({ endpoint, apiKey, model, system, messages, tools, extraHeaders = {}, timeoutMs = 90_000, signal }) {
  const oaiMessages = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "tool") {
      oaiMessages.push({ role: "tool", tool_call_id: m.toolCallId || "call_1", content: String(m.content ?? "") });
    } else if (m.role === "assistant" && Array.isArray(m.toolCalls) && m.toolCalls.length) {
      oaiMessages.push({
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
        })),
      });
    } else {
      oaiMessages.push({ role: m.role, content: String(m.content ?? "") });
    }
  }

  const body = {
    model,
    messages: oaiMessages,
    temperature: 0.15,
    max_tokens: 4096,
    ...(/integrate\.api\.nvidia\.com/i.test(String(endpoint || "")) && /qwen4|nemotron-3/i.test(String(model || ""))
      ? { chat_template_kwargs: { enable_thinking: false } }
      : {}),
  };
  if (tools && tools.length) {
    body.tools = tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    body.tool_choice = "auto";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExtAbort = () => controller.abort();
  signal?.addEventListener("abort", onExtAbort, { once: true });

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        ...extraHeaders,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const errMsg = data?.error?.message || data?.message || "Błąd API";
      const err = new Error(`${errMsg} (${res.status})`);
      err.status = res.status;
      err.retryAfter = res.headers.get("retry-after") || undefined;
      err.rateLimitHeaders = {
        limitRequests: res.headers.get("x-ratelimit-limit-requests") || null,
        remainingRequests: res.headers.get("x-ratelimit-remaining-requests") || null,
        limitTokens: res.headers.get("x-ratelimit-limit-tokens") || null,
        remainingTokens: res.headers.get("x-ratelimit-remaining-tokens") || null,
        reset: res.headers.get("x-ratelimit-reset") || data?.error?.metadata?.headers?.["X-RateLimit-Reset"] || null,
        resetRequests: res.headers.get("x-ratelimit-reset-requests") || null,
        resetTokens: res.headers.get("x-ratelimit-reset-tokens") || null,
        retryAfter: err.retryAfter || null,
      };
      err.rawErrorBody = errMsg;
      throw err;
    }
    return {
      ...parseOpenAiResponse(data, tools),
      rateLimitHeaders: {
        remainingRequests: res.headers.get("x-ratelimit-remaining-requests") || null,
        limitRequests: res.headers.get("x-ratelimit-limit-requests") || null,
        remainingTokens: res.headers.get("x-ratelimit-remaining-tokens") || null,
        limitTokens: res.headers.get("x-ratelimit-limit-tokens") || null,
        resetRequests: res.headers.get("x-ratelimit-reset-requests") || null,
        resetTokens: res.headers.get("x-ratelimit-reset-tokens") || null,
        reset: res.headers.get("x-ratelimit-reset") || null,
      },
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExtAbort);
  }
}

/**
 * Colab GPU runs behind a temporary HTTPS tunnel. Retry only explicit upstream
 * 502/503/504 responses (for example during a tunnel reattach or model switch).
 * A transport timeout is ambiguous: the worker may already be generating, so
 * repeating it could consume CU twice. Keep the retry window short and bounded.
 */
async function callColabProtocolWithRetry(args) {
  const retryDelaysMs = [300, 900];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await callOpenAiProtocol(args);
    } catch (error) {
      const status = Number(error?.status || 0);
      const retryable = [502, 503, 504].includes(status);
      if (!retryable || attempt >= retryDelaysMs.length || args.signal?.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
      if (args.signal?.aborted) throw args.signal.reason || error;
    }
  }
}

/** Wywołanie natywnego API Google Gemini (AI Studio) z obsługą functionDeclarations. */
async function callGeminiProtocol({ endpoint, apiKey, model, system, messages, tools, timeoutMs = 90_000, signal }) {
  const contents = [];
  for (const m of messages) {
    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: String(m.content ?? "") }] });
    } else if (m.role === "assistant") {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      for (const tc of m.toolCalls || []) {
        parts.push({ functionCall: { name: tc.name, args: tc.arguments || {} } });
      }
      if (parts.length) contents.push({ role: "model", parts });
    } else if (m.role === "tool") {
      contents.push({
        role: "user",
        parts: [{
          functionResponse: {
            name: m.toolName || "tool",
            response: { output: String(m.content ?? "") },
          },
        }],
      });
    }
  }

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: 0.15, maxOutputTokens: 4096 },
  };
  if (tools && tools.length) {
    body.tools = [{
      functionDeclarations: tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    }];
  }

  const url = `${endpoint.replace(/\/+$/, "")}/models/${encodeURIComponent(model)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExtAbort = () => controller.abort();
  signal?.addEventListener("abort", onExtAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const errMsg = data?.error?.message || "Błąd Gemini API";
      const err = new Error(`${errMsg} (${res.status})`);
      err.status = res.status;
      err.retryAfter = res.headers.get("retry-after") || undefined;
      const details = Array.isArray(data?.error?.details) ? data.error.details : [];
      const retryDetail = details.find((d) => d && /RetryInfo/i.test(String(d["@type"] || "")));
      const quotaDetail = details.find((d) => d && /QuotaFailure/i.test(String(d["@type"] || "")));
      err.rateLimitHeaders = {
        limitRequests: res.headers.get("x-ratelimit-limit-requests") || null,
        remainingRequests: res.headers.get("x-ratelimit-remaining-requests") || null,
        limitTokens: res.headers.get("x-ratelimit-limit-tokens") || null,
        remainingTokens: res.headers.get("x-ratelimit-remaining-tokens") || null,
        resetRequests: retryDetail?.retryDelay || res.headers.get("x-ratelimit-reset-requests") || null,
        resetTokens: res.headers.get("x-ratelimit-reset-tokens") || null,
        quotaFailure: quotaDetail?.violations || null,
        retryAfter: err.retryAfter || null,
      };
      err.rawErrorBody = JSON.stringify(data?.error || errMsg).slice(0, 600);
      throw err;
    }
    const parts = data?.candidates?.[0]?.content?.parts || [];
    let content = "";
    const toolCalls = [];
    for (const part of parts) {
      if (typeof part.text === "string") content += part.text;
      if (part.functionCall?.name) {
        toolCalls.push({
          id: `gem_${toolCalls.length + 1}`,
          name: part.functionCall.name,
          arguments: part.functionCall.args || {},
        });
      }
    }
    const gemRl = {
      limitRequests: res.headers.get("x-ratelimit-limit-requests") || null,
      remainingRequests: res.headers.get("x-ratelimit-remaining-requests") || null,
      limitTokens: res.headers.get("x-ratelimit-limit-tokens") || null,
      remainingTokens: res.headers.get("x-ratelimit-remaining-tokens") || null,
      resetRequests: res.headers.get("x-ratelimit-reset-requests") || null,
      resetTokens: res.headers.get("x-ratelimit-reset-tokens") || null,
    };
    const hasGemRl = Object.values(gemRl).some(Boolean);
    return {
      content,
      toolCalls,
      usage: {
        inputTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
        outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
      },
      ...(hasGemRl ? { rateLimitHeaders: gemRl } : {}),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExtAbort);
  }
}

/** Wywołanie natywnego API Ollama (`/api/chat`) z natywnymi narzędziami i adaptacją pod CPU/GPU. */
const COMPACT_OLLAMA_TOOLS = [
  { name: "read_file", description: "Read file", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "edit_file", description: "Search/replace in file", parameters: { type: "object", properties: { path: { type: "string" }, search: { type: "string" }, replace: { type: "string" } }, required: ["path", "search", "replace"] } },
  { name: "write_file", description: "Write full file", parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "run_command", description: "Run test command", parameters: { type: "object", properties: { command: { type: "string" }, args: { type: "array", items: { type: "string" } } }, required: ["command"] } },
  { name: "finish_task", description: "Finish after tests pass", parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } },
];

async function callOllamaProtocol({ endpoint, model, system, messages, tools, hardware = null, temperature = 0.15, timeoutMs, signal }) {
  const isCpuLight = hardware ? (!hardware.gpu && hardware.cpuCores <= 4) : false;
  const effectiveTimeout = resolveOllamaTimeoutMs(hardware, timeoutMs);
  const base = String(endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const ollMessages = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "tool") {
      ollMessages.push({ role: "tool", content: String(m.content ?? "") });
    } else if (m.role === "assistant" && Array.isArray(m.toolCalls) && m.toolCalls.length) {
      ollMessages.push({
        role: "assistant",
        content: m.content || "",
        tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.arguments || {} } })),
      });
    } else {
      ollMessages.push({ role: m.role, content: String(m.content ?? "") });
    }
  }

  const isJsonOnlyRole = !tools || !tools.length;
  const body = {
    model,
    stream: false,
    keep_alive: "5m",
    ...(/^qwen3/i.test(String(model || "")) ? { think: false } : {}),
    ...(isJsonOnlyRole ? { format: "json" } : {}),
    messages: ollMessages,
    options: {
      temperature: Number.isFinite(temperature) ? temperature : 0.15,
      num_ctx: isCpuLight ? 4096 : 8192,
      ...(isJsonOnlyRole
        ? { num_predict: isCpuLight ? 320 : 640 }
        : (isCpuLight ? { num_predict: 512 } : {})),
    },
  };
  if (tools && tools.length) {
    if (isCpuLight) {
      const provided = new Set(tools.map((t) => t.name));
      const compactActive = COMPACT_OLLAMA_TOOLS.filter((t) => provided.has(t.name));
      body.tools = (compactActive.length ? compactActive : COMPACT_OLLAMA_TOOLS).map((t) => ({
        type: "function",
        function: t,
      }));
    } else {
      body.tools = tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  const onExtAbort = () => controller.abort();
  signal?.addEventListener("abort", onExtAbort, { once: true });

  try {
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const err = new Error(`${data?.error || "Błąd Ollama"} (${res.status})`);
      err.status = res.status;
      throw err;
    }
    const msg = data.message || {};
    let toolCalls = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.map((tc, i) => {
          let parsedArgs = {};
          const rawArgs = tc?.function?.arguments;
          if (typeof rawArgs === "string") {
            parsedArgs = safeJsonParseRelaxed(rawArgs) ?? { _raw: rawArgs };
          } else if (rawArgs && typeof rawArgs === "object") {
            parsedArgs = rawArgs;
          }
          return {
            id: `oll_${i + 1}`,
            name: tc?.function?.name || "",
            arguments: parsedArgs,
          };
        }).filter((t) => t.name)
      : [];
    let cleanContent = typeof msg.content === "string" ? stripThinkingTags(msg.content) : "";
  if (!cleanContent && !toolCalls.length && typeof msg.reasoning_content === "string" && msg.reasoning_content.trim()) {
    cleanContent = stripThinkingTags(msg.reasoning_content);
  }
    if (!toolCalls.length && cleanContent && tools && tools.length) {
      toolCalls = extractInlineToolCallsFromText(cleanContent, tools);
    }
    return {
      content: cleanContent,
      toolCalls,
      usage: {
        inputTokens: Number(data.prompt_eval_count || 0),
        outputTokens: Number(data.eval_count || 0),
      },
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExtAbort);
  }
}

/** Zbuduj standardowy payload OpenAI chat/completions (używany przez OpenAI-compat i Modal Bridge). */
function buildOpenAiPayload({ model, system, messages, tools, maxTokens = 2560, temperature = 0.15 }) {
  const oaiMessages = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "tool") {
      oaiMessages.push({ role: "tool", tool_call_id: m.toolCallId || "call_1", content: String(m.content ?? "") });
    } else if (m.role === "assistant" && Array.isArray(m.toolCalls) && m.toolCalls.length) {
      oaiMessages.push({
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
        })),
      });
    } else {
      oaiMessages.push({ role: m.role, content: String(m.content ?? "") });
    }
  }
  const body = {
    model,
    messages: oaiMessages,
    temperature: Number.isFinite(temperature) ? temperature : 0.15,
    max_tokens: maxTokens,
  };
  if (tools && tools.length) {
    body.tools = tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    body.tool_choice = "auto";
  }
  return body;
}

/**
 * Długowieczna sesja przekaźnika Modal (`forge/modal-bridge.py --daemon`),
 * wywołująca wdrożony `jarvis-brain` bez ujawniania `VLLM_API_KEY` lokalnej VM.
 */
function createModalBridgeSession() {
  let proc = null;
  let readyPromise = null;
  let buf = "";
  const waiters = [];

  const rejectAll = (err) => {
    while (waiters.length) {
      const w = waiters.shift();
      clearTimeout(w.timer);
      w.reject(err);
    }
  };

  const handleLine = (line) => {
    let parsed;
    try { parsed = JSON.parse(line); } catch { return; }
    const w = waiters.shift();
    if (!w) return;
    clearTimeout(w.timer);
    w.resolve(parsed);
  };

  const ensureStarted = (timeoutMs = 90_000) => {
    if (readyPromise && proc && !proc.killed) return readyPromise;
    readyPromise = new Promise((resolve, reject) => {
      proc = spawn("python3", [MODAL_BRIDGE_SCRIPT, "--daemon"], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
      let stderrBuf = "";
      const timer = setTimeout(() => {
        try { proc.kill("SIGTERM"); } catch { /* ignore */ }
        reject(new Error(`Timeout uruchomienia Modal Bridge (${Math.round(timeoutMs / 1000)}s).`));
      }, timeoutMs);

      waiters.push({
        timer,
        resolve: (msg) => {
          if (msg && msg.ready) resolve(msg);
          else reject(new Error(msg?.error || "Modal Bridge nie zgłosił gotowości."));
        },
        reject,
      });

      proc.stdout.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        let idx = buf.indexOf("\n");
        while (idx !== -1) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) handleLine(line);
          idx = buf.indexOf("\n");
        }
      });
      proc.stderr.on("data", (c) => { stderrBuf = (stderrBuf + c.toString("utf8")).slice(-2000); });
      proc.on("error", (err) => {
        readyPromise = null;
        rejectAll(err);
      });
      proc.on("close", (code) => {
        readyPromise = null;
        proc = null;
        rejectAll(new Error(`Modal Bridge zakończony (exit ${code}): ${stderrBuf.trim().slice(0, 260)}`));
      });
    });
    return readyPromise;
  };

  async function invoke({ model, system, messages, tools, temperature = 0.15, timeoutMs = 240_000, signal }) {
    if (signal?.aborted) throw new Error("Anulowano przez użytkownika.");
    await ensureStarted(Math.min(90_000, timeoutMs));
    const payload = buildOpenAiPayload({ model, system, messages, tools, maxTokens: 3072, temperature });

    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Przekroczono limit czasu wywołania Modal Bridge (${Math.round(timeoutMs / 1000)}s).`));
      }, timeoutMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error("Anulowano wywołanie Modal (AbortSignal)."));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      waiters.push({
        timer,
        resolve: (msg) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(msg);
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      });
      proc.stdin.write(JSON.stringify({ payload, timeoutSeconds: Math.round(timeoutMs / 1000) }) + "\n");
    });

    if (!response || !response.ok || !response.data) {
      const err = new Error(`Modal Brain (${response?.status || 500}): ${response?.error || "Brak danych"}`);
      err.status = Number(response?.status || 502);
      throw err;
    }
    const parsed = parseOpenAiResponse(response.data, tools);
    return {
      ...parsed,
      content: stripThinkingTags(parsed.content),
    };
  }

  function close() {
    if (proc && !proc.killed) {
      try { proc.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n"); } catch { /* ignore */ }
      setTimeout(() => {
        try { proc?.kill("SIGTERM"); } catch { /* ignore */ }
      }, 300).unref();
    }
    proc = null;
    readyPromise = null;
  }

  return { invoke, close };
}

/** Wywołanie natywnego API Anthropic (wyłącznie gdy jawnie włączono `allow_paid`). */
async function callAnthropicProtocol({ endpoint, apiKey, model, system, messages, tools, timeoutMs = 90_000, signal }) {
  const anthMessages = [];
  for (const m of messages) {
    if (m.role === "user") {
      anthMessages.push({ role: "user", content: String(m.content ?? "") });
    } else if (m.role === "assistant") {
      const blocks = [];
      if (m.content) blocks.push({ type: "text", text: String(m.content) });
      for (const tc of m.toolCalls || []) {
        blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.arguments || {} });
      }
      if (blocks.length) anthMessages.push({ role: "assistant", content: blocks });
    } else if (m.role === "tool") {
      anthMessages.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: m.toolCallId || "tc_1", content: String(m.content ?? "") }],
      });
    }
  }

  const body = {
    model,
    system,
    max_tokens: 4096,
    temperature: 0.15,
    messages: anthMessages,
  };
  if (tools && tools.length) {
    body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExtAbort = () => controller.abort();
  signal?.addEventListener("abort", onExtAbort, { once: true });

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    const readAnthropicRateHeaders = (headers) => ({
      limitRequests: headers.get("anthropic-ratelimit-requests-limit") || null,
      remainingRequests: headers.get("anthropic-ratelimit-requests-remaining") || null,
      resetRequests: headers.get("anthropic-ratelimit-requests-reset") || null,
      limitTokens: headers.get("anthropic-ratelimit-tokens-limit") || null,
      remainingTokens: headers.get("anthropic-ratelimit-tokens-remaining") || null,
      resetTokens: headers.get("anthropic-ratelimit-tokens-reset") || null,
      remainingInputTokens: headers.get("anthropic-ratelimit-input-tokens-remaining") || null,
      remainingOutputTokens: headers.get("anthropic-ratelimit-output-tokens-remaining") || null,
    });
    if (!res.ok || !data) {
      const err = new Error(`${data?.error?.message || "Błąd Anthropic API"} (${res.status})`);
      err.status = res.status;
      err.retryAfter = res.headers.get("retry-after") || undefined;
      err.rateLimitHeaders = readAnthropicRateHeaders(res.headers);
      throw err;
    }
    let content = "";
    const toolCalls = [];
    for (const b of data.content || []) {
      if (b.type === "text") content += b.text || "";
      if (b.type === "tool_use") toolCalls.push({ id: b.id, name: b.name, arguments: b.input || {} });
    }
    return {
      content,
      toolCalls,
      usage: {
        inputTokens: Number(data?.usage?.input_tokens || 0),
        outputTokens: Number(data?.usage?.output_tokens || 0),
      },
      rateLimitHeaders: readAnthropicRateHeaders(res.headers),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExtAbort);
  }
}

/**
 * Utwórz zarządzaną pulę dostawców (Provider Pool) z możliwością:
 * - wstrzykiwania kluczy per uruchomienie (z UI Jarvisa lub env) bez zapisu na dysku,
 * - wykrywania żywej lokalnej Ollamy (`/api/tags`),
 * - kontrolowanego wykorzystania kredytów promocyjnych (kategoria C: Modal Bridge pod PromoBudgetGovernor),
 * - podpinania własnych/testowych adapterów (`registerCustomProvider`),
 * - uczenia się routingu z `ExperienceMemory` oraz cooldownów `429 Retry-After`.
 */
export function createProviderPool({
  env = process.env,
  runtimeKeys = {},
  ollamaUrl,
  memory = null,
  customProviders = {},
  enableModalBridge = false,
  modalBillingVerifier = verifyModalPromoStatus,
  transientCooldownMs = 30_000,
  quotaEngine: injectedQuotaEngine = null,
  quotaDbPath = undefined,
} = {}) {
  const hardware = detectHardwareProfile();
  const registry = { ...FORGE_PROVIDERS, ...customProviders };
  const ownsQuotaEngine = !injectedQuotaEngine;
  const quotaEngine = injectedQuotaEngine || createQuotaEngine(quotaDbPath ? { dbPath: quotaDbPath } : {});
  const cooldownUntil = new Map(); // providerId -> timestamp
  const deadModelUntil = new Map(); // `${providerId}/${model}` -> timestamp (TTL 6h)
  const authBlocked = new Set();
  const billingBlocked = new Set();
  const keyCursor = new Map(); // providerId -> round-robin index
  const rateLimitState = new Map(); // providerId -> ostatnie nagłówki limitów
  const sessionUsage = new Map(); // providerId -> { calls, successes, rateLimits, tokensIn, tokensOut, lastModel, lastCallAt }
  // Odtwórz trwały stan z QuotaEngine (przeżywa restart :3220!)
  for (const pid of Object.keys(registry)) {
    const snap = quotaEngine.getProviderSnapshot(pid);
    if (snap.cooldownUntilMs > Date.now()) {
      cooldownUntil.set(pid, snap.cooldownUntilMs);
    }
    if (snap.rawHeaders) {
      rateLimitState.set(pid, {
        ...snap.rawHeaders,
        isDailyLimit: snap.isDailyCooldown,
        quotaResetAt: snap.cooldownUntilMs > Date.now() ? new Date(snap.cooldownUntilMs).toISOString() : null,
      });
    }
  }
  const bumpSessionUsage = (providerId, { ok = true, rateLimited = false, tokensIn = 0, tokensOut = 0, model = null } = {}) => {
    const cur = sessionUsage.get(providerId) || {
      calls: 0,
      successes: 0,
      rateLimits: 0,
      tokensIn: 0,
      tokensOut: 0,
      lastModel: null,
      lastCallAt: null,
    };
    cur.calls += 1;
    if (ok) cur.successes += 1;
    if (rateLimited) cur.rateLimits += 1;
    cur.tokensIn += Number(tokensIn || 0);
    cur.tokensOut += Number(tokensOut || 0);
    if (model) cur.lastModel = model;
    cur.lastCallAt = new Date().toISOString();
    sessionUsage.set(providerId, cur);
  };
  const DEAD_MODEL_TTL_MS = 6 * 3600_000;
  let openRouterFreeCache = { checkedAt: 0, models: [] };
  const modalBridge = createModalBridgeSession();
  const initialCfSnap = quotaEngine.getProviderSnapshot("cloudflare");
  let cloudflareNeurons = {
    dayUtc: new Date().toISOString().slice(0, 10),
    used: Number(initialCfSnap?.daily?.neuronsUsed || 0),
    limit: 10_000,
    softCap: 9_500,
  };
  let ollamaProbeCache = {
    checkedAt: (env !== process.env && !ollamaUrl && !env?.OLLAMA_URL) ? Date.now() : 0,
    online: false,
    models: [],
    url: ollamaUrl || env.OLLAMA_URL || "http://127.0.0.1:11434",
  };
  let modalStatusCache = { checkedAt: 0, result: null };

  function isModelDead(providerId, modelId) {
    if (quotaEngine.isModelDead(providerId, modelId)) return true;
    const k = `${providerId}/${modelId}`;
    const until = deadModelUntil.get(k);
    if (!until) return false;
    if (Date.now() >= until) {
      deadModelUntil.delete(k);
      return false;
    }
    return true;
  }

  function markModelDead(providerId, modelId, ttlMs = DEAD_MODEL_TTL_MS) {
    if (!providerId || !modelId) return;
    deadModelUntil.set(`${providerId}/${modelId}`, Date.now() + ttlMs);
    quotaEngine.markModelDead(providerId, modelId, ttlMs);
  }

  async function refreshOpenRouterFreeModels(force = false) {
    if (process.env.VITEST && !force) return openRouterFreeCache.models;
    if (!force && openRouterFreeCache.models.length > 0 && Date.now() - openRouterFreeCache.checkedAt < 30 * 60_000) {
      return openRouterFreeCache.models;
    }
    try {
      const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return openRouterFreeCache.models;
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.data) ? data.data : [];
      const freeIds = [];
      const preferredRe = /glm-5|intellect-4|gemma-4|coder|qwen|deepseek|nemotron-3|toolcall|llama/i;
      const skipRe = /lyria|tts|whisper|audio|music|image|embed/i;
      for (const m of list) {
        const id = String(m?.id || "").trim();
        if (!id || skipRe.test(id)) continue;
        const isFree = /:free$/i.test(id) || id === "openrouter/free";
        if (!isFree) continue;
        if (!freeIds.includes(id)) freeIds.push(id);
      }
      freeIds.sort((a, b) => {
        const pa = preferredRe.test(a) ? 0 : 1;
        const pb = preferredRe.test(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        if (a === "openrouter/free") return 1;
        if (b === "openrouter/free") return -1;
        return a.localeCompare(b);
      });
      if (freeIds.length > 0) {
        openRouterFreeCache = { checkedAt: Date.now(), models: freeIds };
      }
    } catch { /* zachowaj poprzedni cache */ }
    return openRouterFreeCache.models;
  }

  function getModelCandidatesForProvider(spec, preferredModel, role) {
    const out = [];
    const seen = new Set();
    const push = (m) => {
      const clean = String(m || "").trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      out.push(clean);
    };
    push(preferredModel);
    for (const fm of spec.fallbackModels || []) push(fm);
    if (spec.id === "openrouter") {
      for (const dm of openRouterFreeCache.models || []) push(dm);
      push("openrouter/free");
    }
    const roleModel = spec.roleModels?.[role] || spec.roleModels?.developer;
    push(roleModel);
    return out;
  }

  function syncCloudflareDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (cloudflareNeurons.dayUtc !== today) {
      cloudflareNeurons = { dayUtc: today, used: 0, limit: 10_000, softCap: 9_500 };
    }
    return cloudflareNeurons;
  }

  function isBlockedByRepoPrivacy(spec, repoPrivacyPolicy = "eea_safe_free", privacyAllowlist = []) {
    if (repoPrivacyPolicy !== "private_client_repo") return false;
    if (spec.costTier === "local") return false;
    const allow = Array.isArray(privacyAllowlist)
      ? privacyAllowlist.map((x) => String(x || "").trim().toLowerCase())
      : [];
    return !allow.includes(String(spec.id || "").toLowerCase());
  }

  function splitKeyPool(raw, providerId = "") {
    const seen = new Set();
    const out = [];
    for (const part of String(raw || "").split(/[\s,;]+/)) {
      const s = part.trim().replace(/^["']|["']$/g, "");
      if (!s) continue;
      // Nigdy nie akceptuj uchwytów sejfu Electrona ani sentinela zero-key jako surowego klucza API!
      if (s.startsWith("__jarvis_main_vault__:") || s === "__jarvis_zero_key__") continue;
      // Odrzuć sklejone klucze NVIDIA (powyżej 95 znaków — poprawne mają ok. 70 znaków).
      if (providerId === "nvidia" && s.length > 95) continue;
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
    return out;
  }

  function resolveKeyPool(spec, overrideKeys = {}) {
    if (!spec.requiresKey) return ["local"];
    const direct = overrideKeys?.[spec.id];
    if (typeof direct === "string" && direct.trim()) {
      const p = splitKeyPool(direct, spec.id);
      if (p.length) return p;
    }
    const init = runtimeKeys?.[spec.id];
    if (typeof init === "string" && init.trim()) {
      const p = splitKeyPool(init, spec.id);
      if (p.length) return p;
    }
    for (const envName of spec.envKeys || []) {
      const v = env?.[envName];
      if (typeof v === "string" && v.trim()) {
        const p = splitKeyPool(v, spec.id);
        if (p.length) return p;
      }
    }
    return [];
  }

  function resolveKey(spec, overrideKeys = {}) {
    const poolKeys = resolveKeyPool(spec, overrideKeys);
    if (!poolKeys.length) return "";
    if (poolKeys.length === 1) return poolKeys[0];
    const idx = (keyCursor.get(spec.id) || 0) % poolKeys.length;
    keyCursor.set(spec.id, (idx + 1) % poolKeys.length);
    return poolKeys[idx];
  }

  function sanitizeOllamaUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      const host = u.hostname.toLowerCase();
      if (host === "169.254.169.254" || host === "metadata.google.internal" || host.startsWith("169.254.")) return "";
      return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
    } catch {
      return "";
    }
  }

  function sanitizeModalUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw.trim());
      const host = u.hostname.toLowerCase();
      if (u.protocol === "https:" && (host === "modal.run" || host.endsWith(".modal.run"))) return raw.trim();
      if ((u.protocol === "http:" || u.protocol === "https:") && (host === "127.0.0.1" || host === "localhost" || host === "[::1]")) {
        return raw.trim();
      }
      return "";
    } catch {
      return "";
    }
  }

  function sanitizeColabUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw.trim());
      const host = u.hostname.toLowerCase();
      const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(host);
      const trustedTunnel = host === "trycloudflare.com" || host.endsWith(".trycloudflare.com") || host.endsWith(".ts.net");
      if ((!loopback && (!trustedTunnel || u.protocol !== "https:")) || u.username || u.password || u.search || u.hash) return "";
      if (!loopback && u.protocol !== "https:") return "";
      const pathname = u.pathname.replace(/\/+$/, "").replace(/\/v1\/chat\/completions$/i, "");
      return `${u.origin}${pathname}`.replace(/\/+$/, "");
    } catch {
      return "";
    }
  }

  function resolveEndpoint(spec, overrideKeys = {}) {
    if (spec.id === "ollama") {
      const candidate = sanitizeOllamaUrl(overrideKeys?.ollamaUrl) || sanitizeOllamaUrl(ollamaProbeCache.url) || spec.endpoint;
      return candidate.replace(/\/+$/, "");
    }
    if (spec.id === "cloudflare") {
      const acc = overrideKeys?.cloudflareAccountId
        || runtimeKeys?.cloudflareAccountId
        || (spec.accountEnvKeys || []).map((k) => env?.[k]).find((v) => typeof v === "string" && v.trim());
      if (!acc) return "";
      return spec.endpoint.replace("{accountId}", encodeURIComponent(acc.trim()));
    }
    if (spec.id === "modal") {
      return sanitizeModalUrl(overrideKeys?.modalUrl || runtimeKeys?.modalUrl || env?.MODAL_BRAIN_URL || spec.endpoint || "");
    }
    if (spec.id === "colab") {
      const base = sanitizeColabUrl(overrideKeys?.colabUrl || runtimeKeys?.colabUrl || env?.JARVIS_COLAB_URL || spec.endpoint || "");
      return base ? `${base}/v1/chat/completions` : "";
    }
    return spec.endpoint;
  }

  async function enforceColabBudget(endpoint, apiKey) {
    const maxCu = Number(env?.JARVIS_COLAB_MAX_CU);
    if (!Number.isFinite(maxCu) || maxCu <= 0) {
      const err = new Error("Colab GPU zablokowany: ustaw jawny limit JARVIS_COLAB_MAX_CU (CU) przed użyciem.");
      err.code = "COLAB_CU_BUDGET_REQUIRED";
      throw err;
    }
    const base = String(endpoint).replace(/\/v1\/chat\/completions$/i, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch(`${base}/api/limits`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ cu_limit: maxCu }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok !== true || Number(data?.cu_limit) > maxCu + 0.01) {
        const err = new Error(`Colab nie potwierdził limitu CU (HTTP ${res.status || 0}); provider pozostaje wyłączony.`);
        err.code = "COLAB_CU_BUDGET_REJECTED";
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  function probeModal(force = false) {
    if (!enableModalBridge && !env?.FORGE_MODAL_BRIDGE) {
      return { verified: false, available: false, reason: "Modal Bridge wyłączony domyślnie (wymaga jawnego budżetu kredytów promocyjnych)." };
    }
    if (!force && modalStatusCache.result && Date.now() - modalStatusCache.checkedAt < 60_000) {
      return modalStatusCache.result;
    }
    const res = modalBillingVerifier();
    modalStatusCache = { checkedAt: Date.now(), result: res };
    return res;
  }

  const explicitOllamaUrl = Boolean(ollamaUrl || env?.OLLAMA_URL);

  async function probeOllama(force = false, customUrl) {
    const hasCustom = Object.values(registry).some((s) => s.protocol === "custom");
    if (hasCustom && !explicitOllamaUrl && !customUrl) {
      ollamaProbeCache = { checkedAt: Date.now(), online: false, models: [], url: ollamaProbeCache.url };
      return ollamaProbeCache;
    }
    const safeCustom = customUrl ? sanitizeOllamaUrl(customUrl) : "";
    if (customUrl && !safeCustom) {
      return { checkedAt: Date.now(), online: false, models: [], url: "" };
    }
    const url = (safeCustom || sanitizeOllamaUrl(ollamaProbeCache.url) || "http://127.0.0.1:11434").replace(/\/+$/, "");
    if (!force && Date.now() - ollamaProbeCache.checkedAt < 20_000 && ollamaProbeCache.url === url) {
      return ollamaProbeCache;
    }
    try {
      const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json().catch(() => ({}));
      const models = Array.isArray(data?.models) ? data.models.map((m) => String(m.name || "")).filter(Boolean) : [];
      ollamaProbeCache = { checkedAt: Date.now(), online: true, models, url };
    } catch {
      ollamaProbeCache = { checkedAt: Date.now(), online: false, models: [], url };
    }
    return ollamaProbeCache;
  }

  /** Zwróć pełny, uczciwy status wszystkich dostawców (3 kategorie kosztów, bez ujawniania kluczy!). */
  async function getProviderMatrix({
    costPolicy = "zero_cost",
    repoPrivacyPolicy = "eea_safe_free",
    privacyAllowlist = [],
    overrideKeys = {},
    probeLocal = true,
    promoBudget = null,
    promoGovernor = null,
    memoryOverride = null,
  } = {}) {
    const activeMemory = memoryOverride || memory;
    const ollamaState = probeLocal ? await probeOllama(false, overrideKeys?.ollamaUrl) : ollamaProbeCache;
    const modalBridgeState = (enableModalBridge || env?.FORGE_MODAL_BRIDGE) ? probeModal(false) : null;
    const cfDay = syncCloudflareDay();

    return Object.values(registry).map((spec) => {
      const poolKeys = resolveKeyPool(spec, overrideKeys);
      const key = poolKeys[0] || "";
      const endpoint = resolveEndpoint(spec, overrideKeys);
      const defaultModel = spec.id === "ollama"
        ? (pickBestLocalOllamaModel(ollamaState.models, "developer", hardware) || spec.roleModels.developer)
        : spec.roleModels.developer;
      const policyCheck = isAllowedByCostPolicy(spec, defaultModel, costPolicy, { promoBudget, promoGovernor });
      const cooledMs = Math.max(0, (cooldownUntil.get(spec.id) || 0) - Date.now());
      const usingModalBridge = spec.id === "modal" && (!key || !endpoint) && Boolean(modalBridgeState?.available);
      const privacyBlocked = isBlockedByRepoPrivacy(spec, repoPrivacyPolicy, privacyAllowlist);

      let status = "ready";
      let statusReason = "Gotowy do pracy";
      if (spec.deprecated) {
        status = "retired";
        statusReason = spec.retiredNote || "Usługa wycofana przez dostawcę.";
      } else if (privacyBlocked) {
        status = "blocked_by_privacy";
        statusReason = "Zablokowane przez politykę private_client_repo (tylko lokalna Ollama lub allowlista).";
      } else if (spec.protocol === "custom") {
        status = policyCheck.ok ? "ready" : "blocked_by_policy";
        statusReason = policyCheck.ok ? "Adapter niestandardowy (aktywny)" : policyCheck.reason;
      } else if (spec.id === "ollama") {
        if (!ollamaState.online) { status = "offline"; statusReason = `Ollama nieosiągalna pod ${ollamaState.url}`; }
        else if (!ollamaState.models.length) { status = "untested"; statusReason = "Ollama działa, ale brak zainstalowanych modeli (ollama pull qwen2.5-coder:3b)"; }
        else { status = "ready"; statusReason = `Lokalnie dostępnych modeli: ${ollamaState.models.length}`; }
      } else if (usingModalBridge) {
        if (!policyCheck.ok) { status = "blocked_by_policy"; statusReason = policyCheck.reason; }
        else { status = "ready"; statusReason = `Modal Bridge (${modalBridgeState.profile}, Billed $0.00, kredyty promocyjne pod budżetem)`; }
      } else if (!key || !endpoint) {
        status = "not_configured";
        statusReason = !key ? `Brak klucza API (${(spec.envKeys || []).join(" / ") || "ustawienia"})` : "Brak adresu/Account ID";
      } else if (billingBlocked.has(spec.id)) {
        status = "billing_quarantine";
        statusReason = "Konto wymaga aktywacji bilingu/kredytów (HTTP 402) — pomijane w trybie 0.00 PLN";
      } else if (authBlocked.has(spec.id)) {
        status = "auth_error";
        statusReason = "Klucz odrzucony (401/403)";
      } else if (spec.id === "cloudflare" && costPolicy === "zero_cost" && cfDay.used >= cfDay.softCap) {
        status = "cooldown";
        statusReason = `Osiągnięto bezpieczny dzienny limit Cloudflare (${cfDay.used}/${cfDay.limit} Neurons)`;
      } else if (!policyCheck.ok) {
        status = "blocked_by_policy";
        statusReason = policyCheck.reason;
      } else if (cooledMs > 0) {
        status = "cooldown";
        statusReason = `Limit 429 — ponowna próba za ${Math.ceil(cooledMs / 1000)} s`;
      }

      const devScore = activeMemory ? activeMemory.getModelScore(spec.id, defaultModel, "developer") : null;
      return {
        id: spec.id,
        label: spec.label,
        deprecated: Boolean(spec.deprecated),
        costTier: spec.costTier,
        costCategory: costCategoryOf(spec.costTier),
        protocol: usingModalBridge ? "modal-bridge" : spec.protocol,
        status,
        statusReason,
        allowedInPolicy: policyCheck.ok && !spec.deprecated && !privacyBlocked,
        defaultModel,
        roleModels: spec.roleModels,
        contextChars: spec.contextChars,
        limitsNote: spec.limitsNote,
        privacyNote: spec.privacyNote,
        learnedScore: devScore,
        keyPoolSize: spec.requiresKey ? poolKeys.length : 0,
        rateLimit: rateLimitState.get(spec.id) || null,
        ...(spec.id === "cloudflare" ? { cloudflareNeurons: { ...cfDay } } : {}),
        ...(spec.id === "ollama" ? { installedModels: ollamaState.models } : {}),
      };
    });
  }

  /** Posortuj dostępnych, dozwolonych i zdrowych kandydatów dla konkretnej roli (z obsługą Adaptive Intelligence). */
  async function selectCandidatesForRole(role, {
    costPolicy = "zero_cost",
    repoPrivacyPolicy = "eea_safe_free",
    privacyAllowlist = [],
    overrideKeys = {},
    excludeProviders = [],
    excludeModels = [],
    preferDifferentFrom = null,
    preferDifferentModelFrom = null,
    preferredCategories = null,
    allowedCategories = null,
    preferredProvider = null,
    preferredModel = null,
    promoBudget = null,
    promoGovernor = null,
    memoryOverride = null,
  } = {}) {
    const activeMemory = memoryOverride || memory;
    const ollamaState = await probeOllama(false, overrideKeys?.ollamaUrl);
    const exclude = new Set(excludeProviders);
    const allowedCatSet = Array.isArray(allowedCategories) && allowedCategories.length ? new Set(allowedCategories) : null;
    const prefCatList = Array.isArray(preferredCategories) ? preferredCategories : [];
    const now = Date.now();
    const candidates = [];

    for (const spec of Object.values(registry)) {
      if (spec.deprecated) continue;
      if (!quotaEngine.isProviderEnabled(spec.id)) continue;
      if (isBlockedByRepoPrivacy(spec, repoPrivacyPolicy, privacyAllowlist)) continue;
      if (spec.id === "cloudflare" && costPolicy === "zero_cost" && syncCloudflareDay().used >= cloudflareNeurons.softCap) continue;
      if (exclude.has(spec.id)) continue;
      if (authBlocked.has(spec.id) || billingBlocked.has(spec.id)) continue;
      const persistedSnap = quotaEngine.getProviderSnapshot(spec.id, { nowMs: now });
      if ((cooldownUntil.get(spec.id) || 0) > now || persistedSnap.cooldownUntilMs > now) continue;

      const category = costCategoryOf(spec.costTier);
      if (allowedCatSet && !allowedCatSet.has(category)) continue;

      let model = spec.roleModels?.[role] || spec.roleModels?.developer || "default";
      if (spec.id === "ollama") {
        if (!ollamaState.online || !ollamaState.models.length) continue;
        model = pickBestLocalOllamaModel(ollamaState.models, role, hardware, {
          excludeModels,
          preferDifferentModelFrom: preferDifferentModelFrom && (!preferDifferentFrom || preferDifferentFrom === "ollama")
            ? preferDifferentModelFrom
            : null,
          preferredModel: (!preferredProvider || preferredProvider === "ollama") ? preferredModel : null,
        }) || model;
      } else if (preferredProvider === spec.id && preferredModel) {
        model = preferredModel;
      }

      if (excludeModels.includes(`${spec.id}/${model}`)) continue;

      const policy = isAllowedByCostPolicy(spec, model, costPolicy, { promoBudget, promoGovernor });
      if (!policy.ok) continue;

      const keyPool = resolveKeyPool(spec, overrideKeys);
      const key = resolveKey(spec, overrideKeys);
      const endpoint = resolveEndpoint(spec, overrideKeys);
      let useModalBridge = false;
      if (spec.id === "modal" && (!key || !endpoint) && (enableModalBridge || env?.FORGE_MODAL_BRIDGE)) {
        const mb = probeModal(false);
        if (mb?.verified && mb?.available) useModalBridge = true;
      }

      if (spec.protocol !== "custom" && !useModalBridge && (!key || !endpoint)) continue;

      let score = spec.rolePriority?.[role] ?? 70;
      if (quotaEngine.isProviderPinned(spec.id)) score += 90;
      if (spec.id === "ollama" && (hardware.tier === "gpu_pro" || hardware.tier === "gpu_mid")) score += 20;
      if (role === "reviewer" && preferDifferentFrom && spec.id !== preferDifferentFrom) score += 22;
      if (role === "reviewer" && preferDifferentModelFrom && model !== String(preferDifferentModelFrom).replace(/^[^/]+\//, "")) score += 10;

      // Adaptive Intelligence: priorytetyzacja kategorii kosztowej (np. simple -> local_free, medium -> api_free, hard -> promo/strongest)
      if (prefCatList.length) {
        const catIdx = prefCatList.indexOf(category);
        if (catIdx === 0) score += 60;
        else if (catIdx === 1) score += 28;
        else if (catIdx === 2) score += 8;
        else score -= 40;
      }

      if (preferredProvider && spec.id === preferredProvider) score += 120;
      if (preferredModel && model === preferredModel) score += 40;

      const learned = activeMemory ? activeMemory.getModelScore(spec.id, model, role) : null;
      if (learned !== null) score += Math.round((learned - 0.5) * 30);

      candidates.push({
        spec,
        provider: spec.id,
        model,
        costCategory: category,
        apiKey: key,
        keyPool,
        endpoint,
        useModalBridge,
        score,
        contextChars: spec.contextChars || 32_000,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  }

  /** Wywołaj najlepszego dostępnego dostawcę dla roli z failoverem, 429 Retry-After, Adaptive Intelligence i twardą kontrolą budżetu. */
  async function invokeForRole(role, {
    system,
    messages,
    tools = [],
    costPolicy = "zero_cost",
    repoPrivacyPolicy = "eea_safe_free",
    privacyAllowlist = [],
    overrideKeys = {},
    excludeProviders = [],
    excludeModels = [],
    preferDifferentFrom = null,
    preferDifferentModelFrom = null,
    preferredCategories = null,
    allowedCategories = null,
    preferredProvider = null,
    preferredModel = null,
    temperature = 0.15,
    promoBudget = null,
    promoGovernor = null,
    memoryOverride = null,
    signal,
  }) {
    const activeMemory = memoryOverride || memory;
    const activeGovernor = promoGovernor
      || (promoBudget && (costPolicy === "allow_promo_credits" || costPolicy === "allow_credits")
        ? createPromoBudgetGovernor({ budgetSpec: promoBudget, billingVerifier: modalBillingVerifier })
        : null);

    let candidates = await selectCandidatesForRole(role, {
      costPolicy,
      repoPrivacyPolicy,
      privacyAllowlist,
      overrideKeys,
      excludeProviders,
      excludeModels,
      preferDifferentFrom,
      preferDifferentModelFrom,
      preferredCategories,
      allowedCategories,
      preferredProvider,
      preferredModel,
      promoBudget,
      promoGovernor: activeGovernor,
      memoryOverride: activeMemory,
    });
    // Jeśli filtr kategorii (np. local_free dla prostego zadania) nie znalazł gotowego dostawcy (np. Ollama offline),
    // rozszerz fallback WYŁĄCZNIE do darmowych kategorii (local_free + api_free) — NIGDY nie przeskakuj cicho na promo_credits!
    if (!candidates.length && Array.isArray(allowedCategories) && allowedCategories.length && !preferredProvider) {
      const safeFallbackCats = allowedCategories.includes(COST_CATEGORIES.PROMO_CREDITS)
        ? null
        : [COST_CATEGORIES.LOCAL_FREE, COST_CATEGORIES.API_FREE];
      candidates = await selectCandidatesForRole(role, {
        costPolicy,
        repoPrivacyPolicy,
        privacyAllowlist,
        overrideKeys,
        excludeProviders,
        excludeModels,
        preferDifferentFrom,
        preferDifferentModelFrom,
        preferredCategories: preferredCategories || [COST_CATEGORIES.LOCAL_FREE, COST_CATEGORIES.API_FREE],
        allowedCategories: safeFallbackCats,
        promoBudget,
        promoGovernor: activeGovernor,
        memoryOverride: activeMemory,
      });
    }
    if (!candidates.length) {
      const err = new Error(`Brak dostępnego dostawcy AI dla roli "${role}" w polityce "${costPolicy}". Skonfiguruj darmowy klucz API (np. Gemini/Cerebras/Groq/Mistral/OpenRouter :free), uruchom lokalną Ollamę albo przekaż jawny budżet kredytów promocyjnych.`);
      err.code = "NO_PROVIDER_AVAILABLE";
      throw err;
    }

    const errors = [];
    for (const cand of candidates) {
      // Atomowa rezerwacja in-flight (chroni przed równoległym wyścigiem subagentów o ostatni request)
      const leaseRes = cand.spec.protocol === "custom"
        ? { ok: true, leaseId: null }
        : quotaEngine.acquireQuotaLease({
          providerId: cand.provider,
          modelId: cand.model,
          estimatedRequests: 1,
          estimatedTokens: cand.provider === "ollama" ? 0 : 1200,
          estimatedNeurons: cand.provider === "cloudflare" ? 80 : 0,
        });
      if (!leaseRes.ok) {
        errors.push(`${cand.provider}/${cand.model}: ${leaseRes.reason}`);
        continue;
      }
      const activeLeaseId = leaseRes.leaseId;
      const isPromo = costCategoryOf(cand.spec.costTier) === COST_CATEGORIES.PROMO_CREDITS;
      let reservedUsd = 0;
      if (isPromo) {
        if (!activeGovernor) {
          if (activeLeaseId) quotaEngine.reconcileQuotaLease(activeLeaseId, { ok: false, status: 402, modelId: cand.model });
          errors.push(`${cand.provider}/${cand.model}: brak kontrolera budżetu kredytów promocyjnych.`);
          continue;
        }
        try {
          const check = activeGovernor.assertCanSpend(15, { reserve: true });
          reservedUsd = check?.reservedUsd || 0;
        } catch (budgetErr) {
          if (activeLeaseId) quotaEngine.reconcileQuotaLease(activeLeaseId, { ok: false, status: 402, modelId: cand.model });
          errors.push(`${cand.provider}/${cand.model}: ${budgetErr instanceof Error ? budgetErr.message : String(budgetErr)}`);
          // Jeśli w puli są jeszcze darmowi kandydaci (np. lokalna Ollama), pozwól im przejąć zadanie!
          continue;
        }
      }

      const t0 = Date.now();
      const executeSingle = async (useModel, useKey) => {
        if (cand.provider === "colab") await enforceColabBudget(cand.endpoint, useKey);
        if (cand.spec.protocol === "custom" && typeof cand.spec.invoke === "function") {
          return cand.spec.invoke({ role, model: useModel, system, messages, tools, temperature, signal });
        }
        if (cand.useModalBridge) {
          return modalBridge.invoke({ model: useModel, system, messages, tools, temperature, signal });
        }
        if (cand.spec.protocol === "gemini") {
          return callGeminiProtocol({ endpoint: cand.endpoint, apiKey: useKey, model: useModel, system, messages, tools, signal });
        }
        if (cand.spec.protocol === "ollama") {
          return callOllamaProtocol({ endpoint: cand.endpoint, model: useModel, system, messages, tools, hardware, temperature, signal });
        }
        if (cand.provider === "colab") {
          const r = await callColabProtocolWithRetry({
            endpoint: cand.endpoint,
            apiKey: useKey,
            model: useModel,
            system,
            messages,
            tools,
            extraHeaders: cand.spec.extraHeaders || {},
            signal,
          });
          return { ...r, content: stripThinkingTags(r.content) };
        }
        if (cand.spec.protocol === "anthropic") {
          return callAnthropicProtocol({ endpoint: cand.endpoint, apiKey: useKey, model: useModel, system, messages, tools, signal });
        }
        const r = await callOpenAiProtocol({
          endpoint: cand.endpoint,
          apiKey: useKey,
          model: useModel,
          system,
          messages,
          tools,
          extraHeaders: cand.spec.extraHeaders || {},
          signal,
        });
        return { ...r, content: stripThinkingTags(r.content) };
      };

      try {
        let activeModel = cand.model;
        if (isModelDead(cand.provider, activeModel)) {
          const aliveAlt = getModelCandidatesForProvider(cand.spec, activeModel, role)
            .find((m) => !isModelDead(cand.provider, m) && isAllowedByCostPolicy(cand.spec, m, costPolicy, { promoBudget, promoGovernor }).ok);
          if (aliveAlt) activeModel = aliveAlt;
        }
        const triedModels = new Set([activeModel]);
        let deadRetries = 0;
        let transientModelRetryUsed = false;
        let reply;
        for (;;) {
          try {
            reply = await executeSingle(activeModel, cand.apiKey);
            break;
          } catch (firstErr) {
            const firstStatus = Number(firstErr?.status || 0);
            const firstMsg = String(firstErr?.message || "");
            const isDeadModelErr =
              firstStatus === 404 ||
              firstStatus === 410 ||
              /unavailable for free|no endpoints found|model_not_found|does not exist|not a valid model|retired/i.test(firstMsg);
            const isTransientModelErr =
              firstStatus === 502 ||
              firstStatus === 503 ||
              firstStatus === 504 ||
              /experiencing high demand|overloaded|temporarily unavailable/i.test(firstMsg);

            if (isDeadModelErr) {
              markModelDead(cand.provider, activeModel);
              if (cand.provider === "openrouter" && deadRetries === 0) {
                await refreshOpenRouterFreeModels(false).catch(() => []);
              }
              if (deadRetries < 3) {
                const nextAlt = getModelCandidatesForProvider(cand.spec, activeModel, role)
                  .find((m) => !triedModels.has(m) && !isModelDead(cand.provider, m) && isAllowedByCostPolicy(cand.spec, m, costPolicy, { promoBudget, promoGovernor }).ok);
                if (nextAlt) {
                  deadRetries += 1;
                  triedModels.add(nextAlt);
                  activeModel = nextAlt;
                  continue;
                }
              }
              throw firstErr;
            }
            if (isTransientModelErr && !transientModelRetryUsed) {
              const nextAlt = getModelCandidatesForProvider(cand.spec, activeModel, role)
                .find((m) => !triedModels.has(m) && !isModelDead(cand.provider, m) && isAllowedByCostPolicy(cand.spec, m, costPolicy, { promoBudget, promoGovernor }).ok);
              if (nextAlt) {
                transientModelRetryUsed = true;
                triedModels.add(nextAlt);
                activeModel = nextAlt;
                continue;
              }
            }
            if (firstStatus === 429 && Array.isArray(cand.keyPool) && cand.keyPool.length > 1) {
              // 429 z pulą wielu kluczy: spróbuj kolejnego klucza tego samego dostawcy przed cooldownem
              const altKey = cand.keyPool.find((k) => k !== cand.apiKey);
              if (!altKey) throw firstErr;
              reply = await executeSingle(activeModel, altKey);
              break;
            }
            throw firstErr;
          }
        }
        const latencyMs = Date.now() - t0;
        bumpSessionUsage(cand.provider, {
          ok: true,
          tokensIn: reply?.usage?.inputTokens || 0,
          tokensOut: reply?.usage?.outputTokens || 0,
          model: activeModel,
        });
        if (reply?.rateLimitHeaders) {
          rateLimitState.set(cand.provider, { ...reply.rateLimitHeaders, updatedAt: new Date().toISOString() });
        }
        if (cand.provider === "cloudflare") {
          const tokensTotal = (reply?.usage?.inputTokens || 0) + (reply?.usage?.outputTokens || 0);
          syncCloudflareDay().used += Math.max(10, Math.ceil(tokensTotal / 20));
        }
        const cfDelta = cand.provider === "cloudflare"
          ? Math.max(10, Math.ceil(((reply?.usage?.inputTokens || 0) + (reply?.usage?.outputTokens || 0)) / 20))
          : 0;
        if (activeLeaseId) {
          quotaEngine.reconcileQuotaLease(activeLeaseId, {
            ok: true,
            status: 200,
            modelId: activeModel,
            tokensIn: reply?.usage?.inputTokens || 0,
            tokensOut: reply?.usage?.outputTokens || 0,
            neuronsUsedDelta: cfDelta,
            rateLimitHeaders: reply?.rateLimitHeaders || null,
          });
        } else {
          quotaEngine.recordOutcome({
            providerId: cand.provider,
            ok: true,
            status: 200,
            modelId: activeModel,
            tokensIn: reply?.usage?.inputTokens || 0,
            tokensOut: reply?.usage?.outputTokens || 0,
            neuronsUsedDelta: cfDelta,
            rateLimitHeaders: reply?.rateLimitHeaders || null,
          });
        }
        let promoUsage = null;
        if (isPromo && activeGovernor) {
          promoUsage = activeGovernor.recordUsage({
            durationMs: latencyMs,
            tokensIn: reply?.usage?.inputTokens || 0,
            tokensOut: reply?.usage?.outputTokens || 0,
            reservedUsd,
          });
          reservedUsd = 0;
        }
        activeMemory?.recordModelOutcome({
          provider: cand.provider,
          model: activeModel,
          role,
          ok: true,
          latencyMs,
          tokensIn: reply?.usage?.inputTokens || 0,
          tokensOut: reply?.usage?.outputTokens || 0,
        });
        const effectiveContextChars = cand.provider === "ollama" && !hardware?.gpu && (hardware?.cpuCores || 4) <= 4
          ? 16_000
          : cand.contextChars;
        return {
          ...reply,
          provider: cand.provider,
          model: activeModel,
          costTier: cand.spec.costTier,
          costCategory: costCategoryOf(cand.spec.costTier),
          contextChars: effectiveContextChars,
          latencyMs,
          estimatedCostUsd: (cand.spec.costTier === "local" || cand.spec.costTier === "free_api")
            ? 0
            : (promoUsage ? promoUsage.costUsd : null),
          ...(promoUsage ? { promoBudgetSnapshot: promoUsage.snapshot } : {}),
        };
      } catch (e) {
        const latencyMs = Date.now() - t0;
        if (isPromo && activeGovernor) {
          if (latencyMs > 1000) {
            activeGovernor.recordUsage({ durationMs: latencyMs, overheadSec: 1, reservedUsd });
          } else {
            activeGovernor.releaseReservation?.(reservedUsd);
          }
          reservedUsd = 0;
        }
        const status = Number(e?.status || 0);
        const rateLimited = status === 429;
        bumpSessionUsage(cand.provider, { ok: false, rateLimited, model: cand.model || null });
        let errCooldownUntil = 0;
        let errIsDaily = false;
        let errCooldownReason = null;
        if (rateLimited) {
          const resetInfo = parseUniversalRateLimitResetMs({
            providerId: cand.provider,
            retryAfter: e?.retryAfter,
            resetHeader: e?.rateLimitHeaders?.reset,
            resetRequests: e?.rateLimitHeaders?.resetRequests,
            resetTokens: e?.rateLimitHeaders?.resetTokens,
            errorText: `${e?.rawErrorBody || ""} ${e?.message || ""}`,
          });
          errCooldownUntil = resetInfo.resetAtMs;
          errIsDaily = resetInfo.isDailyLimit;
          errCooldownReason = resetInfo.isDailyLimit ? "limit dzienny (RPD)" : "cooldown / limit RPM";
          cooldownUntil.set(cand.provider, resetInfo.resetAtMs);
          rateLimitState.set(cand.provider, {
            ...(rateLimitState.get(cand.provider) || {}),
            ...(e?.rateLimitHeaders || {}),
            quotaResetAt: resetInfo.resetAtIso,
            isDailyLimit: resetInfo.isDailyLimit,
            resetSource: resetInfo.source,
            updatedAt: new Date().toISOString(),
          });
        } else if (status === 401 || status === 403) {
          authBlocked.add(cand.provider);
        } else if (status === 402) {
          billingBlocked.add(cand.provider);
          errCooldownUntil = Date.now() + 24 * 3600_000;
          errIsDaily = true;
          errCooldownReason = "HTTP 402 — kwarantanna bilingowa";
          cooldownUntil.set(cand.provider, errCooldownUntil);
        } else if (!signal?.aborted && (status === 0 || status >= 500) && transientCooldownMs > 0) {
          const isTimeoutAbort = e?.name === "AbortError" || /aborted|timeout/i.test(String(e?.message || ""));
          if (!(isTimeoutAbort && (cand.provider === "ollama" || candidates.length === 1))) {
            // Przejściowa awaria sieci / 5xx / pad serwera: krótki cooldown, żeby kolejna tura nie uderzała znów w martwego dostawcę!
            errCooldownUntil = Date.now() + transientCooldownMs;
            errCooldownReason = `przejściowy błąd (${status || "network"})`;
            cooldownUntil.set(cand.provider, errCooldownUntil);
            if (cand.provider === "ollama") {
              ollamaProbeCache = { ...ollamaProbeCache, checkedAt: 0, online: false };
            }
          }
        }
        if (activeLeaseId) {
          quotaEngine.reconcileQuotaLease(activeLeaseId, {
            ok: false,
            status,
            modelId: cand.model || null,
            rateLimitHeaders: e?.rateLimitHeaders || null,
            cooldownUntilMs: errCooldownUntil,
            isDailyLimit: errIsDaily,
            cooldownReason: errCooldownReason,
          });
        } else {
          quotaEngine.recordOutcome({
            providerId: cand.provider,
            ok: false,
            status,
            modelId: cand.model || null,
            rateLimitHeaders: e?.rateLimitHeaders || null,
            cooldownUntilMs: errCooldownUntil,
            isDailyLimit: errIsDaily,
            cooldownReason: errCooldownReason,
          });
        }
        activeMemory?.recordModelOutcome({ provider: cand.provider, model: cand.model, role, ok: false, latencyMs, rateLimited });
        errors.push(`${cand.provider}/${cand.model}: ${e instanceof Error ? e.message : String(e)}`);
        if (signal?.aborted) throw e;
      }
    }

    const combined = new Error(`Wszyscy kandydaci dla roli "${role}" zawiedli: ${errors.join(" | ")}`);
    combined.code = "ALL_PROVIDERS_FAILED";
    throw combined;
  }

  function registerCustomProvider(id, spec) {
    registry[id] = {
      id,
      label: spec.label || id,
      costTier: spec.costTier || "local",
      protocol: "custom",
      requiresKey: false,
      contextChars: spec.contextChars || 48_000,
      roleModels: spec.roleModels || { architect: id, developer: id, debugger: id, reviewer: id },
      rolePriority: spec.rolePriority || { architect: 90, developer: 90, debugger: 90, reviewer: 90 },
      limitsNote: spec.limitsNote || "Adapter niestandardowy",
      privacyNote: spec.privacyNote || "Lokalny",
      invoke: spec.invoke,
    };
  }

  function getQuotaRenewalStatus({
    costPolicy = "zero_cost",
    repoPrivacyPolicy = "eea_safe_free",
    privacyAllowlist = [],
    overrideKeys = {},
  } = {}) {
    const now = Date.now();
    const readyProviders = [];
    const cooldownProviders = [];
    let earliestResetMs = null;

    for (const spec of Object.values(registry)) {
      if (spec.deprecated) continue;
      if (isBlockedByRepoPrivacy(spec, repoPrivacyPolicy, privacyAllowlist)) continue;
      const defaultModel = spec.roleModels?.developer || "default";
      const pol = isAllowedByCostPolicy(spec, defaultModel, costPolicy);
      if (!pol.ok) continue;
      if (spec.id === "ollama") {
        if (ollamaProbeCache.online && ollamaProbeCache.models.length > 0) readyProviders.push(spec.id);
        continue;
      }
      const keyPool = resolveKeyPool(spec, overrideKeys);
      if (!keyPool.length) continue;
      if (authBlocked.has(spec.id) || billingBlocked.has(spec.id)) continue;
      const until = cooldownUntil.get(spec.id) || 0;
      if (until > now) {
        cooldownProviders.push({
          id: spec.id,
          resetAtIso: new Date(until).toISOString(),
          remainingSec: Math.max(1, Math.ceil((until - now) / 1000)),
          reason: rateLimitState.get(spec.id)?.isDailyLimit ? "limit dzienny (RPD)" : "cooldown / limit RPM",
        });
        if (earliestResetMs === null || until < earliestResetMs) earliestResetMs = until;
      } else {
        readyProviders.push(spec.id);
      }
    }

    return {
      anyReadyNow: readyProviders.length > 0,
      readyProviders,
      earliestResetMs,
      earliestResetIso: earliestResetMs ? new Date(earliestResetMs).toISOString() : null,
      cooldownProviders: cooldownProviders.sort((a, b) => a.remainingSec - b.remainingSec),
    };
  }

  let customOllamaModels = [];

  function isValidOllamaModelTag(tag) {
    return /^[A-Za-z0-9._:/-]{2,120}$/.test(String(tag || "").trim());
  }

  function getOllamaConfig() {
    const oll = registry.ollama || {};
    return {
      endpoint: sanitizeOllamaUrl(ollamaProbeCache.url) || sanitizeOllamaUrl(oll.endpoint) || "http://127.0.0.1:11434",
      online: Boolean(ollamaProbeCache.online),
      installedModels: [...(ollamaProbeCache.models || [])],
      customModels: [...customOllamaModels],
      roleModels: {
        architect: oll.roleModels?.architect || "qwen3:8b",
        developer: oll.roleModels?.developer || "qwen2.5-coder:7b",
        debugger: oll.roleModels?.debugger || "qwen2.5-coder:7b",
        reviewer: oll.roleModels?.reviewer || "qwen3:8b",
      },
    };
  }

  function updateOllamaConfig(patch = {}) {
    if (!registry.ollama) return { ok: false, error: "Brak konfiguracji providera ollama." };
    if (patch.endpoint !== undefined && String(patch.endpoint).trim() !== "") {
      const safe = sanitizeOllamaUrl(String(patch.endpoint));
      if (!safe) {
        return { ok: false, error: "Nieprawidłowy lub zablokowany adres serwera Ollama (SSRF guard)." };
      }
      registry.ollama.endpoint = safe;
      ollamaProbeCache = { checkedAt: 0, online: false, models: [], url: safe };
    }
    if (Array.isArray(patch.customModels)) {
      const cleaned = [];
      for (const m of patch.customModels) {
        const tag = String(m || "").trim();
        if (isValidOllamaModelTag(tag) && !cleaned.includes(tag)) cleaned.push(tag);
      }
      customOllamaModels = cleaned.slice(0, 40);
    }
    if (patch.addModel) {
      const tag = String(patch.addModel).trim();
      if (!isValidOllamaModelTag(tag)) {
        return { ok: false, error: "Nieprawidłowa nazwa modelu Ollama (dozwolone: litery, cyfry, . _ : / -)." };
      }
      if (!customOllamaModels.includes(tag)) customOllamaModels = [tag, ...customOllamaModels].slice(0, 40);
    }
    if (patch.removeModel) {
      const tag = String(patch.removeModel).trim();
      customOllamaModels = customOllamaModels.filter((m) => m !== tag);
    }
    if (patch.activeModel) {
      const tag = String(patch.activeModel).trim();
      if (!isValidOllamaModelTag(tag)) {
        return { ok: false, error: "Nieprawidłowa nazwa aktywnego modelu Ollama." };
      }
      registry.ollama.roleModels = {
        ...registry.ollama.roleModels,
        developer: tag,
        debugger: tag,
      };
      if (!customOllamaModels.includes(tag)) customOllamaModels = [tag, ...customOllamaModels].slice(0, 40);
    }
    if (patch.roleModels && typeof patch.roleModels === "object") {
      const nextRoles = { ...registry.ollama.roleModels };
      for (const r of ["architect", "developer", "debugger", "reviewer"]) {
        if (patch.roleModels[r] !== undefined && String(patch.roleModels[r]).trim()) {
          const tag = String(patch.roleModels[r]).trim();
          if (!isValidOllamaModelTag(tag)) {
            return { ok: false, error: `Nieprawidłowa nazwa modelu dla roli ${r}.` };
          }
          nextRoles[r] = tag;
        }
      }
      registry.ollama.roleModels = nextRoles;
    }
    registry.ollama.fallbackModels = [...customOllamaModels];
    return { ok: true, ...getOllamaConfig() };
  }

  function setRuntimeKey(providerId, keyValue) {
    const pid = String(providerId || "").trim().toLowerCase();
    if (!pid || !registry[pid]) return { ok: false, error: "Nieznany dostawca." };
    const clean = String(keyValue || "").trim();
    if (!clean) {
      delete runtimeKeys[pid];
    } else {
      runtimeKeys[pid] = clean;
    }
    authBlocked.delete(pid);
    billingBlocked.delete(pid);
    cooldownUntil.delete(pid);
    rateLimitState.delete(pid);
    keyCursor.delete(pid);
    for (const k of [...deadModelUntil.keys()]) {
      if (k.startsWith(`${pid}/`)) deadModelUntil.delete(k);
    }
    const poolCount = splitKeyPool(clean, pid).length;
    return { ok: true, providerId: pid, keyPoolSize: poolCount };
  }

  function getResetWindowLabelPl(providerId, keyPoolSize = 1) {
    return getDstAwareResetWindowLabelPl(providerId, keyPoolSize, Date.now());
  }

  function getQuotaTelemetry({
    costPolicy = "zero_cost",
    repoPrivacyPolicy = "eea_safe_free",
    privacyAllowlist = [],
    overrideKeys = {},
  } = {}) {
    const now = Date.now();
    // Projekt Omega 2147: obejmuje WSZYSTKICH aktywnych dostawców w rejestrze (nie tylko 8 wpisanych na sztywno).
    const watchIds = Object.keys(registry).filter((id) => registry[id] && !registry[id].deprecated);
    const out = [];
    for (const id of watchIds) {
      const spec = registry[id];
      if (!spec || spec.deprecated) continue;
      if (isBlockedByRepoPrivacy(spec, repoPrivacyPolicy, privacyAllowlist)) continue;
      const defaultModel = spec.roleModels?.developer || "default";
      if (!isAllowedByCostPolicy(spec, defaultModel, costPolicy).ok) continue;
      const keyPool = spec.id === "ollama" ? [] : resolveKeyPool(spec, overrideKeys);
      const hasKey = spec.id === "ollama"
        ? (ollamaProbeCache.online && ollamaProbeCache.models.length > 0)
        : keyPool.length > 0;
      const rl = rateLimitState.get(spec.id) || {};
      const qSnap = quotaEngine.getProviderSnapshot(spec.id, { keyPoolSize: keyPool.length || 1, nowMs: now });
      const usage = sessionUsage.get(spec.id) || {
        calls: qSnap.session.calls,
        successes: qSnap.session.successes,
        rateLimits: qSnap.session.rateLimits,
        tokensIn: qSnap.session.tokensIn,
        tokensOut: qSnap.session.tokensOut,
        lastModel: qSnap.session.lastModel,
        lastCallAt: qSnap.session.lastCallAtIso,
      };
      const until = Math.max(cooldownUntil.get(spec.id) || 0, qSnap.cooldownUntilMs || 0);
      const cooldownRemainingSec = until > now ? Math.max(1, Math.ceil((until - now) / 1000)) : 0;

      let status = "not_configured";
      if (!qSnap.enabled) {
        status = "disabled";
      } else if (spec.id === "ollama") {
        status = hasKey ? "ready" : "not_configured";
      } else if (billingBlocked.has(spec.id)) {
        status = "billing_quarantine";
      } else if (authBlocked.has(spec.id)) {
        status = "auth_error";
      } else if (hasKey) {
        status = cooldownRemainingSec > 0 ? "cooldown" : "ready";
      }

      const toNumOrNull = (v) => {
        if (v === undefined || v === null || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      const cfDay = spec.id === "cloudflare" ? syncCloudflareDay() : null;
      const effectiveCfUsed = cfDay ? Math.max(cfDay.used, qSnap.daily?.neuronsUsed || 0) : 0;

      out.push({
        id: spec.id,
        label: spec.label,
        costTier: spec.costTier,
        status,
        hasKey,
        enabled: qSnap.enabled,
        pinned: qSnap.pinned,
        keyPoolSize: spec.id === "ollama" ? (ollamaProbeCache.models?.length || 0) : keyPool.length,
        remainingRequests: qSnap.momentary.rpmRemaining ?? toNumOrNull(rl.remainingRequests),
        limitRequests: qSnap.momentary.rpmLimit ?? toNumOrNull(rl.limitRequests),
        remainingTokens: qSnap.momentary.tpmRemaining ?? toNumOrNull(rl.remainingTokens),
        limitTokens: qSnap.momentary.tpmLimit ?? toNumOrNull(rl.limitTokens),
        cloudflareNeurons: cfDay ? { used: effectiveCfUsed, limit: cfDay.limit, remaining: Math.max(0, cfDay.limit - effectiveCfUsed) } : null,
        sessionCalls: Math.max(usage.calls, qSnap.session.calls),
        sessionSuccesses: Math.max(usage.successes, qSnap.session.successes),
        sessionRateLimits: Math.max(usage.rateLimits, qSnap.session.rateLimits),
        sessionTokens: Math.max(usage.tokensIn + usage.tokensOut, qSnap.session.tokensIn + qSnap.session.tokensOut),
        lastModel: usage.lastModel || qSnap.session.lastModel,
        lastCallAt: usage.lastCallAt || qSnap.session.lastCallAtIso,
        cooldownRemainingSec,
        resetAtIso: cooldownRemainingSec > 0 ? new Date(until).toISOString() : (qSnap.daily.resetAtIso || rl.quotaResetAt || null),
        isDailyLimit: Boolean(rl.isDailyLimit || qSnap.isDailyCooldown),
        resetWindowLabelPl: getResetWindowLabelPl(spec.id, keyPool.length),
        // Omega 2147: rozdzielne wymiary, uczciwy % i etykieta wiarygodności
        remainingPct: qSnap.remainingPct,
        reliability: qSnap.reliability,
        momentary: qSnap.momentary,
        daily: qSnap.daily,
        warsawReset: qSnap.daily.warsawReset,
        rawHeaders: qSnap.rawHeaders,
      });
    }
    return out;
  }

  return {
    hardware,
    quotaEngine,
    probeOllama,
    probeModal,
    refreshOpenRouterFreeModels,
    getQuotaRenewalStatus,
    getQuotaTelemetry,
    setProviderToggle: (pid, patch) => quotaEngine.setProviderToggle(pid, patch),
    estimateMissionPreFlight: (opts) => quotaEngine.estimateMissionPreFlight(opts),
    getOllamaConfig,
    updateOllamaConfig,
    setRuntimeKey,
    getProviderMatrix,
    selectCandidatesForRole,
    invokeForRole,
    registerCustomProvider,
    close: () => {
      modalBridge.close();
      if (ownsQuotaEngine) quotaEngine.close();
    },
  };
}

/**
 * Sovereign Apex Frontier Omni-Router — 4-stopniowa „Rada Flagowców” (Multi-Brain Council).
 * Wyraźnie oddzielona od domyślnego trybu `zero_cost` (0,00 PLN).
 */
export function resolveApexFrontierCascade({
  goal = "",
  difficultyScore = 65,
  intentId = "feature_build",
  mode = "ultra_codex", // "ultra_codex" | "paid_cloud" | "competitive_dual"
  sessionBudgetCapUsd = 2.0,
} = {}) {
  const isPaid = mode === "paid_cloud";
  const isCompetitive = mode === "competitive_dual";
  const safeCap = Math.max(0.25, Math.min(25, Number(sessionBudgetCapUsd) || 2.0));
  const score = Math.max(0, Math.min(100, Number(difficultyScore) || 65));

  const stages = [
    {
      step: 1,
      rolePl: "Architekt Strategiczny (Blueprint)",
      model: isPaid ? "Claude Opus / Gemini Pro Orchestrator (Paid + Ultra)" : "Claude Opus 5.5 / Gemini Pro Orchestrator (Ultra)",
      engine: score >= 70 || intentId === "architecture" ? "claude_ultra" : "antigravity",
      agyModel: score >= 70 || intentId === "architecture" ? "claude-opus-5-5-high" : "gemini-pro-orchestrator-neon",
      whyPl: "Rozpisuje minimalny plan wieloplikowy, sprawdza kontrakty typów i potencjalne ryzyka zanim dotknie kodu.",
    },
    {
      step: 2,
      rolePl: "Chirurg Kodu (Worktree Executor)",
      model: isPaid ? "Claude Sonnet 5.5 + Codestral / Cerebras 120B (2500 tok/s)" : "Claude Sonnet 5.5 / Gemini 4 Hydrogen (Ultra)",
      engine: isPaid ? "forge_free_mesh" : "claude_ultra",
      agyModel: "claude-sonnet-5-5-high",
      whyPl: "Wprowadza precyzyjne, czyste diffy w izolowanym Git Worktree i uruchamia lokalne testy Vitest/ESLint.",
    },
    {
      step: 3,
      rolePl: "Adwersarialny Kontr-Recenzent (Inny Producent)",
      model: "OpenAI Codex Review / Cohere Command-A 111B / Nemotron-3 Ultra 550B",
      engine: "codex",
      agyModel: null,
      whyPl: "Żaden model nie ocenia własnego kodu — recenzent innej rodziny szuka regresji, wycieków i błędów brzegowych.",
    },
    {
      step: 4,
      rolePl: isCompetitive ? "Turniej 2 Równoległych Worktree" : "Weryfikator Dowodowy & Auto-Commit",
      model: isCompetitive ? "2 × Flagowe Worktree (wybór najlepszego PASS)" : "ES2019 + Zero-Secret + ESLint + Vitest + Git Commit",
      engine: isCompetitive ? "forge_free_mesh" : "forge_free_mesh",
      agyModel: null,
      whyPl: isCompetitive
        ? "Dwa niezależne mózgi rozwiązują zadanie jednocześnie; wygrywa kod ze 100% zielonych testów i czystszym diffem."
        : "Zatwierdza zmianę wyłącznie po przejściu wszystkich twardych bramek jakości.",
    },
  ];

  return {
    ok: true,
    mode,
    goalPreview: String(goal || "").slice(0, 120),
    costPolicy: isPaid ? "allow_paid" : "subscription_only",
    infinityMode: isPaid ? "HYBRID" : "SUBSCRIPTION",
    outOfPocketPln: isPaid ? null : 0,
    userApprovedPaidRequired: isPaid,
    competitiveDualWorktree: isCompetitive,
    sessionBudgetCapUsd: isPaid ? safeCap : 0,
    estimatedQualityLabelPl: isCompetitive
      ? "Maksymalna (Turniej 2 Worktree + Kontr-Recenzja)"
      : isPaid
        ? `Najwyższa Chmura + Ultra (bezpiecznik sesji $${safeCap.toFixed(2)})`
        : "Flagowa z Twoich kont Ultra + Codex (0 PLN dopłat)",
    stages,
  };
}
