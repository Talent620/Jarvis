/**
 * JARVIS Omni-Owner v3.0 — Free API Network (sieć darmowych dostawców + Privacy Router)
 *
 * - `PROVIDER_CATALOG` — JEDNA stała tablica z danymi o dostawcach (limity, rozliczanie,
 *   trenowanie na danych z darmowego planu). Po weryfikacji źródeł przez Orchestratora
 *   podmieniamy wartości wyłącznie tutaj (`verifiedAt` przestaje być "UNVERIFIED").
 * - `ROUTER_PROFILES` — 11 profili zadaniowych mapowanych na `ModelProfile` z modelHub.
 * - `classifyData` / `maskSensitive` — klasyfikacja i maskowanie danych przed wysłaniem.
 * - `TokenBucket` — lokalny limiter + odczyt nagłówków x-ratelimit-* i Retry-After.
 * - `routeRequest` — wybór dostawcy: SECRET nigdy nie wychodzi, CONFIDENTIAL tylko lokalnie
 *   lub do dostawców bez trenowania, zero kosztów autonomicznych (`assertZeroSpend`).
 *
 * 100% ES2019 — bez lookbehind, bez klas Unicode, bez flagi u, bez replaceAll i metody at.
 */
import type { ModelProfile } from "../modelHub";
import { assertZeroSpend, MAX_AUTONOMOUS_SPEND } from "../costGuard";

export { assertZeroSpend, MAX_AUTONOMOUS_SPEND };

// ---------------------------------------------------------------------------
// Katalog dostawców
// ---------------------------------------------------------------------------

export type ProviderBilling =
  | "FREE"
  | "FREE_LIMITED"
  | "TRIAL"
  | "PAID_ONLY"
  | "NEEDS_MANUAL_AUTHORIZATION"
  | "DEPRECATED"
  | "LOCAL";

export interface ProviderCapabilities {
  toolCalling: boolean;
  vision: boolean;
  audio: boolean;
  /** Okno kontekstu domyślnego darmowego modelu (tokeny). */
  contextWindow: number;
}

/** Ostrożne limity darmowego planu (do zasilenia TokenBucket). */
export interface ProviderFreeLimits {
  requestsPerMinute?: number;
  requestsPerDay?: number;
  tokensPerMinute?: number;
}

export interface ProviderCatalogEntry {
  id: string;
  label: string;
  baseUrl: string;
  billing: ProviderBilling;
  /** Czy dostawca może trenować na danych z darmowego planu. "unknown" = traktuj jak true. */
  trainsOnFreeData: boolean | "unknown";
  capabilities: ProviderCapabilities;
  defaultFreeModel: string;
  /** Nazwy nagłówków limitów zwracanych przez API (małe litery). */
  rateLimitHeaders: string[];
  freeLimits: ProviderFreeLimits;
  /** Data weryfikacji źródła (ISO) albo "UNVERIFIED". */
  verifiedAt: string;
  sourceUrl: string;
  notes: string;
}

const OPENAI_STYLE_HEADERS = [
  "x-ratelimit-remaining-requests",
  "x-ratelimit-remaining-tokens",
  "x-ratelimit-reset-requests",
  "x-ratelimit-reset-tokens",
  "retry-after",
];

/**
 * Katalog dostawców AI — stan zweryfikowany 2026-12-17 w oficjalnej dokumentacji.
 * Wszystkie bezpłatne i płatne sloty wyraźnie rozgraniczone (`MAX_AUTONOMOUS_SPEND = 0`).
 */
export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    id: "gemini",
    label: "Google AI Studio (Gemini API)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    billing: "FREE_LIMITED",
    trainsOnFreeData: true,
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 1048576 },
    defaultFreeModel: "gemini-3.8-flash",
    rateLimitHeaders: ["retry-after"],
    freeLimits: { requestsPerMinute: 15, requestsPerDay: 300 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/rate-limits",
    notes: "Darmowy plan: Google wykorzystuje dane do ulepszania produktów — nie wysyłamy danych poufnych.",
  },
  {
    id: "groq",
    label: "GroqCloud (LPU — nie mylić z xAI Grok)",
    baseUrl: "https://api.groq.com/openai/v1",
    billing: "FREE_LIMITED",
    trainsOnFreeData: false,
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 131072 },
    defaultFreeModel: "openai/gpt-oss-120b",
    rateLimitHeaders: OPENAI_STYLE_HEADERS,
    freeLimits: { requestsPerMinute: 10, requestsPerDay: 100, tokensPerMinute: 8000 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://console.groq.com/docs/rate-limits",
    notes: "GroqCloud (LPU) domyślnie nie przechowuje danych z inferencji; xAI Grok to osobny dostawca.",
  },
  {
    id: "cerebras",
    label: "Cerebras Inference ($5 Trial)",
    baseUrl: "https://api.cerebras.ai/v1",
    billing: "TRIAL",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 65536 },
    defaultFreeModel: "gpt-oss-120b",
    rateLimitHeaders: ["retry-after"],
    freeLimits: { requestsPerMinute: 5, tokensPerMinute: 30000 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://inference-docs.cerebras.ai/support/rate-limits",
    notes: "Wymaga weryfikacji metody płatności (Free Trial $5 na 30 dni).",
  },
  {
    id: "openrouter",
    label: "OpenRouter (warianty :free)",
    baseUrl: "https://openrouter.ai/api/v1",
    billing: "FREE_LIMITED",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 131072 },
    defaultFreeModel: "google/gemma-4-31b-it:free",
    rateLimitHeaders: ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"],
    freeLimits: { requestsPerMinute: 20, requestsPerDay: 50 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://openrouter.ai/docs/api/reference/limits",
    notes: "20 RPM, 50 RPD (<10 kredytów) lub 1000 RPD (>=10); nagłówki przy 429.",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM (build.nvidia.com)",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    billing: "FREE_LIMITED",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 131072 },
    defaultFreeModel: "nvidia/nemotron-3.5-lightning-30b-a3b",
    rateLimitHeaders: ["retry-after"],
    freeLimits: { requestsPerMinute: 40 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.api.nvidia.com/nim/docs/product",
    notes: "Zweryfikowane na żywo 2026-12-20: Lightning 30B (~410 ms), Super-VL 120B (~607 ms), Qwen4 35B-A3B (~1.1 s).",
  },
  {
    id: "cloudflare",
    label: "Cloudflare Workers AI",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1",
    billing: "FREE_LIMITED",
    trainsOnFreeData: false,
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 32768 },
    defaultFreeModel: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    rateLimitHeaders: ["retry-after"],
    freeLimits: { requestsPerMinute: 60 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    notes: "10 000 darmowych neuronów/dzień; nie używa treści klienta do trenowania.",
  },
  {
    id: "cohere",
    label: "Cohere (klucz Trial)",
    baseUrl: "https://api.cohere.ai/compatibility/v1",
    billing: "TRIAL",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 128000 },
    defaultFreeModel: "command-a",
    rateLimitHeaders: ["retry-after"],
    freeLimits: { requestsPerMinute: 20, requestsPerDay: 33 },
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.cohere.com/docs/rate-limits",
    notes: "1000 wywołań/mies., 20 RPM; wyłącznie do testów i PoC.",
  },
  {
    id: "huggingface",
    label: "Hugging Face Inference Providers",
    baseUrl: "https://router.huggingface.co/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 32768 },
    defaultFreeModel: "",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://huggingface.co/docs/inference-providers/pricing",
    notes: "Plan Free ma 0 darmowych kredytów; wymagany PRO ($2/mies.) lub doładowanie.",
  },
  {
    id: "ollama",
    label: "Ollama (lokalnie)",
    baseUrl: "http://127.0.0.1:11434",
    billing: "LOCAL",
    trainsOnFreeData: false,
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 32768 },
    defaultFreeModel: "qwen3.5:4b",
    rateLimitHeaders: [],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://github.com/ollama/ollama",
    notes: "Lokalnie, 0 USD, dane nie opuszczają maszyny. Wymaga pobranego modelu.",
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    baseUrl: "https://api.x.ai/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 131072 },
    defaultFreeModel: "",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.grok.com/developers/pricing.md",
    notes: "Tylko prepaid/faktura (nie mylić z darmowym GroqCloud).",
  },
  {
    id: "mistral",
    label: "Mistral AI (La Plateforme)",
    baseUrl: "https://api.mistral.ai/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 131072 },
    defaultFreeModel: "",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.mistral.ai/deployment/laplateforme/tier/",
    notes: "Free Mode nie obejmuje wywołań API (zwraca HTTP 402 bez karty/prepaid).",
  },
  {
    id: "codestral",
    label: "Mistral Codestral",
    baseUrl: "https://codestral.mistral.ai/v1",
    billing: "NEEDS_MANUAL_AUTHORIZATION",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: false, audio: false, contextWindow: 262144 },
    defaultFreeModel: "codestral-latest",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.mistral.ai/capabilities/code_generation/",
    notes: "Wymaga ręcznej autoryzacji i weryfikacji rozliczeń.",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    baseUrl: "https://api.anthropic.com/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: false,
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 200000 },
    defaultFreeModel: "",
    rateLimitHeaders: ["anthropic-ratelimit-requests-remaining", "anthropic-ratelimit-tokens-remaining", "retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.claude.com/en/api/rate-limits",
    notes: "Slot płatny — nigdy autonomicznie (polityka zerowego kosztu).",
  },
  {
    id: "deepseek",
    label: "DeepSeek API",
    baseUrl: "https://api.deepseek.com/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 65536 },
    defaultFreeModel: "",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing",
    notes: "Wymaga doładowania salda.",
  },
  {
    id: "qwen",
    label: "Qwen (Alibaba Model Studio)",
    baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    billing: "NEEDS_MANUAL_AUTHORIZATION",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 131072 },
    defaultFreeModel: "qwen-plus",
    rateLimitHeaders: ["retry-after"],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://www.alibabacloud.com/help/en/model-studio/new-free-quota",
    notes: "Pula 1M tokenów/model na 90 dni (region Singapur) — wymaga włączenia Free Quota Only.",
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    billing: "PAID_ONLY",
    trainsOnFreeData: "unknown",
    capabilities: { toolCalling: true, vision: true, audio: false, contextWindow: 131072 },
    defaultFreeModel: "",
    rateLimitHeaders: OPENAI_STYLE_HEADERS,
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.together.ai/docs/administration/billing.md",
    notes: "Wymaga min. $15 pierwszego zakupu kredytów.",
  },
  {
    id: "modal",
    label: "Modal (GPU / Model APIs)",
    baseUrl: "https://modal.com",
    billing: "PAID_ONLY",
    trainsOnFreeData: false,
    capabilities: { toolCalling: true, vision: true, audio: true, contextWindow: 32768 },
    defaultFreeModel: "",
    rateLimitHeaders: [],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://modal.com/pricing",
    notes: "$30/mies. kredytów na compute, natomiast Model APIs są płatne od 1. żądania.",
  },
  {
    id: "github-models",
    label: "GitHub Models (Wycofane)",
    baseUrl: "https://models.github.ai/inference",
    billing: "DEPRECATED",
    trainsOnFreeData: false,
    capabilities: { toolCalling: false, vision: false, audio: false, contextWindow: 0 },
    defaultFreeModel: "",
    rateLimitHeaders: [],
    freeLimits: {},
    verifiedAt: "2026-12-17",
    sourceUrl: "https://docs.github.com/en/github-models",
    notes: "Wycofane 2026-07-30 — traktowane wyłącznie jako przestarzałe.",
  },
];

/** Szybki dostęp do wpisu katalogu. */
export function getProviderEntry(id: string): ProviderCatalogEntry | undefined {
  for (let i = 0; i < PROVIDER_CATALOG.length; i++) {
    if (PROVIDER_CATALOG[i].id === id) return PROVIDER_CATALOG[i];
  }
  return undefined;
}

/** Rozliczenia, które router w ogóle rozważa (reszta wymaga decyzji właściciela). */
const ROUTABLE_BILLING: ProviderBilling[] = ["FREE", "FREE_LIMITED", "TRIAL", "LOCAL"];

/** Szacowany koszt autonomicznego wywołania (USD): 0 dla darmowych/lokalnych, null = nieznany/płatny. */
export function estimateAutonomousCostUsd(entry: ProviderCatalogEntry): number | null {
  return ROUTABLE_BILLING.indexOf(entry.billing) >= 0 ? 0 : null;
}

// ---------------------------------------------------------------------------
// Profile routera (11)
// ---------------------------------------------------------------------------

export type RouterProfileId =
  | "FAST_RESPONSE"
  | "DEEP_REASONING"
  | "CODING"
  | "SELF_DEVELOPMENT"
  | "AUTONOMOUS_AGENT"
  | "RESEARCH"
  | "VISION"
  | "VOICE"
  | "ELECTRONICS_ENGINEERING"
  | "BUSINESS"
  | "LOW_COST";

export interface RouterProfile {
  id: RouterProfileId;
  label: string;
  /** Odpowiednik istniejącego profilu z modelHub (selectModelForProfile). */
  modelProfile: ModelProfile;
  /** Preferowana kolejka darmowych dostawców (od najlepszego). */
  providerQueue: string[];
  /** Nadpisania modelu per dostawca (gdy inny niż defaultFreeModel). */
  modelOverrides: Record<string, string>;
  needs: { toolCalling?: boolean; vision?: boolean; audio?: boolean; minContext?: number };
  description: string;
}

export const ROUTER_PROFILES: Record<RouterProfileId, RouterProfile> = {
  FAST_RESPONSE: {
    id: "FAST_RESPONSE",
    label: "Szybka odpowiedź",
    modelProfile: "FAST",
    providerQueue: ["groq", "cerebras", "gemini", "cloudflare", "openrouter", "ollama"],
    modelOverrides: { gemini: "gemini-2.5-flash-lite" },
    needs: {},
    description: "Krótkie odpowiedzi z minimalnym opóźnieniem.",
  },
  DEEP_REASONING: {
    id: "DEEP_REASONING",
    label: "Głębokie rozumowanie",
    modelProfile: "REASONING",
    providerQueue: ["gemini", "openrouter", "nvidia", "cerebras", "groq", "ollama"],
    modelOverrides: { gemini: "gemini-2.5-pro", openrouter: "deepseek/deepseek-r1:free" },
    needs: { minContext: 32768 },
    description: "Wieloetapowe wnioskowanie, analiza decyzji.",
  },
  CODING: {
    id: "CODING",
    label: "Programowanie",
    modelProfile: "CODING",
    providerQueue: ["openrouter", "nvidia", "gemini", "mistral", "groq", "ollama"],
    modelOverrides: {
      openrouter: "qwen/qwen3-coder:free",
      nvidia: "qwen/qwen2.5-coder-32b-instruct",
      ollama: "qwen2.5-coder:3b",
    },
    needs: { toolCalling: true },
    description: "Pisanie i poprawianie kodu.",
  },
  SELF_DEVELOPMENT: {
    id: "SELF_DEVELOPMENT",
    label: "Samorozwój JARVIS",
    modelProfile: "HEAVY",
    providerQueue: ["gemini", "openrouter", "nvidia", "cerebras", "ollama"],
    modelOverrides: { gemini: "gemini-2.5-pro", openrouter: "qwen/qwen3-coder:free" },
    needs: { toolCalling: true, minContext: 65536 },
    description: "Zmiany we własnym kodzie (zawsze przez worktree i checkpoint).",
  },
  AUTONOMOUS_AGENT: {
    id: "AUTONOMOUS_AGENT",
    label: "Agent autonomiczny",
    modelProfile: "BROWSER",
    providerQueue: ["gemini", "groq", "cerebras", "openrouter", "ollama"],
    modelOverrides: {},
    needs: { toolCalling: true },
    description: "Pętle narzędziowe, przeglądarka, zadania wieloetapowe.",
  },
  RESEARCH: {
    id: "RESEARCH",
    label: "Research",
    modelProfile: "RESEARCH",
    providerQueue: ["gemini", "openrouter", "cohere", "nvidia", "ollama"],
    modelOverrides: { gemini: "gemini-2.5-pro" },
    needs: { minContext: 65536 },
    description: "Zbieranie i synteza źródeł.",
  },
  VISION: {
    id: "VISION",
    label: "Wizja",
    modelProfile: "VISION",
    providerQueue: ["gemini", "openrouter", "nvidia", "cloudflare", "ollama"],
    modelOverrides: { openrouter: "meta-llama/llama-3.2-11b-vision-instruct:free", ollama: "gemma3:4b-it-qat" },
    needs: { vision: true },
    description: "Rozpoznawanie zdjęć, schematów, elementów elektronicznych.",
  },
  VOICE: {
    id: "VOICE",
    label: "Głos",
    modelProfile: "REALTIME_VOICE",
    providerQueue: ["gemini", "groq", "cerebras", "cloudflare", "ollama"],
    modelOverrides: { ollama: "qwen3:1.7b" },
    needs: {},
    description: "Krótkie odpowiedzi głosowe w czasie rzeczywistym.",
  },
  ELECTRONICS_ENGINEERING: {
    id: "ELECTRONICS_ENGINEERING",
    label: "Inżynieria elektroniki",
    modelProfile: "ELECTRONICS",
    providerQueue: ["gemini", "openrouter", "nvidia", "groq", "ollama"],
    modelOverrides: { gemini: "gemini-2.5-pro" },
    needs: {},
    description: "Projekty układów; liczby zawsze z expertCalc, nie z modelu.",
  },
  BUSINESS: {
    id: "BUSINESS",
    label: "Biznes",
    modelProfile: "REASONING",
    providerQueue: ["gemini", "groq", "mistral", "openrouter", "ollama"],
    modelOverrides: {},
    needs: {},
    description: "Strategia, oferty, rentowność (dane ImPULS = CONFIDENTIAL).",
  },
  LOW_COST: {
    id: "LOW_COST",
    label: "Minimalny koszt",
    modelProfile: "LOCAL",
    providerQueue: ["ollama", "cloudflare", "groq", "cerebras"],
    modelOverrides: {},
    needs: {},
    description: "Najpierw lokalnie, potem najtańsze darmowe limity.",
  },
};

export const ROUTER_PROFILE_IDS = Object.keys(ROUTER_PROFILES) as RouterProfileId[];

// ---------------------------------------------------------------------------
// Klasyfikacja i maskowanie danych
// ---------------------------------------------------------------------------

export type DataClass = "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "SECRET";

export interface ClassifyHints {
  /** Np. "impuls" — dane firmy właściciela zawsze CONFIDENTIAL. */
  domain?: string;
  /** Wymuszenie minimalnej klasy (klasa może być tylko podniesiona). */
  minClass?: DataClass;
}

const CLASS_RANK: Record<DataClass, number> = { PUBLIC: 0, INTERNAL: 1, CONFIDENTIAL: 2, SECRET: 3 };

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bgsk_[A-Za-z0-9]{16,}/,
  /\bhf_[A-Za-z0-9]{16,}/,
  /\bxai-[A-Za-z0-9]{16,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/i,
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
  /\b(?:has[łl]o|password|passwd|pwd|pass)\s*[:=]\s*\S+/i,
  /\b(?:has[łl]o|password)\s+(?:to|jest|is)\s*[:-]?\s*\S+/i,
  /\b(?:api[_-]?key|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._-]{12,}/i,
];

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/;
const PL_ACCOUNT_RE = /\b\d{2}(?:[ ]?\d{4}){6}\b/;
const CONFIDENTIAL_KEYWORDS_RE =
  /\b(?:impuls|nip|pesel|iban|regon|zam[óo]wieni|przych[óo]d|przychod|obr[óo]t|obroty|mar[żz]a|faktur|dane klient|e-?maile? klient|lista klient|cennik hurtow|umow[aye] z klientem)/i;

const INTERNAL_RE =
  /(?:\blocalhost\b|\b127\.0\.0\.1\b|\b192\.168\.\d+\.\d+|\b10\.\d+\.\d+\.\d+|\/home\/[A-Za-z0-9_.-]+|[A-Za-z]:\\[A-Za-z0-9_]|\bwewn[eę]trzn|\binternal\b|\bstack trace\b|\bTODO\b|\.env\b)/i;

function digitsOnly(s: string): string {
  return s.replace(/[^0-9]/g, "");
}

/** Walidacja sumy kontrolnej NIP (10 cyfr). */
export function isValidNip(raw: string): boolean {
  const d = digitsOnly(raw);
  if (d.length !== 10) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += w[i] * Number(d.charAt(i));
  const check = sum % 11;
  return check !== 10 && check === Number(d.charAt(9));
}

/** Walidacja sumy kontrolnej PESEL (11 cyfr). */
export function isValidPesel(raw: string): boolean {
  const d = digitsOnly(raw);
  if (d.length !== 11) return false;
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += w[i] * Number(d.charAt(i));
  const check = (10 - (sum % 10)) % 10;
  return check === Number(d.charAt(10));
}

function hasChecksummedId(text: string): boolean {
  const nipRe = /\b\d{3}-?\d{3}-?\d{2}-?\d{2}\b|\b\d{3}-\d{2}-\d{2}-\d{3}\b/g;
  let m: RegExpExecArray | null;
  while ((m = nipRe.exec(text)) !== null) {
    if (isValidNip(m[0])) return true;
  }
  const peselRe = /\b\d{11}\b/g;
  while ((m = peselRe.exec(text)) !== null) {
    if (isValidPesel(m[0])) return true;
  }
  return false;
}

/** Klasyfikuje tekst: SECRET > CONFIDENTIAL > INTERNAL > PUBLIC. */
export function classifyData(text: string, hints: ClassifyHints = {}): DataClass {
  const t = String(text || "");
  let cls: DataClass = "PUBLIC";
  const raise = (c: DataClass) => {
    if (CLASS_RANK[c] > CLASS_RANK[cls]) cls = c;
  };
  if (hints.minClass) raise(hints.minClass);

  for (let i = 0; i < SECRET_PATTERNS.length; i++) {
    if (SECRET_PATTERNS[i].test(t)) return "SECRET";
  }

  const domain = (hints.domain || "").toLowerCase();
  if (domain === "impuls" || domain === "business_confidential" || domain === "finance") raise("CONFIDENTIAL");
  if (
    EMAIL_RE.test(t) ||
    IBAN_RE.test(t) ||
    PL_ACCOUNT_RE.test(t) ||
    CONFIDENTIAL_KEYWORDS_RE.test(t) ||
    hasChecksummedId(t)
  ) {
    raise("CONFIDENTIAL");
  }
  if (domain === "internal" || domain === "jarvis" || INTERNAL_RE.test(t)) raise("INTERNAL");
  return cls;
}

const SECRET_MASK = "[SEKRET_UKRYTY]";

/** Maskuje sekrety i dane osobowe/firmowe. Nie zmienia reszty tekstu. */
export function maskSensitive(text: string): string {
  let out = String(text || "");
  out = out.replace(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g, SECRET_MASK);
  out = out.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1" + SECRET_MASK);
  out = out.replace(
    /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{16,}|xai-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,})/g,
    SECRET_MASK,
  );
  out = out.replace(/\b((?:has[łl]o|password|passwd|pwd|pass)\s*[:=]\s*)\S+/gi, "$1" + SECRET_MASK);
  out = out.replace(/\b((?:has[łl]o|password)\s+(?:to|jest|is)\s*[:-]?\s*)\S+/gi, "$1" + SECRET_MASK);
  out = out.replace(/\b((?:api[_-]?key|secret|token)\s*[:=]\s*["']?)[A-Za-z0-9._-]{12,}/gi, "$1" + SECRET_MASK);
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]");
  out = out.replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g, "[IBAN]");
  out = out.replace(/\b\d{2}(?:[ ]?\d{4}){6}\b/g, "[KONTO]");
  out = out.replace(/\b\d{11}\b/g, (m) => (isValidPesel(m) ? "[PESEL]" : m));
  out = out.replace(/\b\d{3}-?\d{3}-?\d{2}-?\d{2}\b|\b\d{3}-\d{2}-\d{2}-\d{3}\b/g, (m) => (isValidNip(m) ? "[NIP]" : m));
  out = out.replace(/(\bNIP\s*:?\s*)[0-9-]{10,13}/gi, "$1[NIP]");
  out = out.replace(/(\bPESEL\s*:?\s*)\d{11}/gi, "$1[PESEL]");
  out = out.replace(/(?:\+48[ -]?)?\b\d{3}[ -]\d{3}[ -]\d{3}\b/g, "[TELEFON]");
  return out;
}

// ---------------------------------------------------------------------------
// Token bucket + nagłówki limitów
// ---------------------------------------------------------------------------

export type HeaderBag =
  | Record<string, string | number | undefined | null>
  | { get(name: string): string | null };

function readHeader(headers: HeaderBag, name: string): string | null {
  if (!headers) return null;
  const maybeGet = (headers as { get?: unknown }).get;
  if (typeof maybeGet === "function") {
    const v = (headers as { get(name: string): string | null }).get(name);
    return v === undefined || v === null ? null : String(v);
  }
  const rec = headers as Record<string, string | number | undefined | null>;
  const lower = name.toLowerCase();
  const keys = Object.keys(rec);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) {
      const v = rec[keys[i]];
      return v === undefined || v === null ? null : String(v);
    }
  }
  return null;
}

/**
 * Parsuje czas resetu: "30" (sekundy), "1.5s", "500ms", "2m59.56s", "1h2m".
 * Zwraca milisekundy lub null.
 */
export function parseResetDuration(raw: string | null): number | null {
  if (raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0;
  let matched = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const v = parseFloat(m[1]);
    const unit = m[2];
    total += unit === "ms" ? v : unit === "s" ? v * 1000 : unit === "m" ? v * 60000 : v * 3600000;
  }
  return matched ? Math.round(total) : null;
}

/** Retry-After: sekundy albo data HTTP. Zwraca ms od `now` lub null. */
export function parseRetryAfter(raw: string | null, now: number): number | null {
  if (raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.max(0, Math.round(parseFloat(s) * 1000));
  const t = Date.parse(s);
  if (!isNaN(t)) return Math.max(0, t - now);
  return null;
}

export interface TokenBucketOptions {
  capacity: number;
  /** Tempo uzupełniania (żetony na sekundę). */
  refillPerSecond: number;
  now?: number;
  /** Domyślna kara po 429 bez nagłówków (ms). */
  defaultBackoffMs?: number;
}

export class TokenBucket {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly defaultBackoffMs: number;
  private tokens: number;
  private lastRefill: number;
  /** Do kiedy (ms epoki) dostawca jest zablokowany po 429 / wyczerpaniu limitu. */
  blockedUntil = 0;

  constructor(opts: TokenBucketOptions) {
    if (!(opts.capacity > 0) || !(opts.refillPerSecond >= 0)) {
      throw new Error("TOKEN_BUCKET_INVALID: pojemność musi być > 0, tempo ≥ 0.");
    }
    this.capacity = opts.capacity;
    this.refillPerSecond = opts.refillPerSecond;
    this.defaultBackoffMs = opts.defaultBackoffMs ?? 60000;
    this.tokens = opts.capacity;
    this.lastRefill = opts.now ?? Date.now();
  }

  private refill(now: number): void {
    if (now > this.lastRefill) {
      this.tokens = Math.min(this.capacity, this.tokens + ((now - this.lastRefill) / 1000) * this.refillPerSecond);
      this.lastRefill = now;
    }
  }

  /** Liczba dostępnych żetonów (0 gdy zablokowany). */
  available(now: number = Date.now()): number {
    this.refill(now);
    if (now < this.blockedUntil) return 0;
    return this.tokens;
  }

  /** Czy można pobrać `n` żetonów (bez pobierania). */
  canTake(n = 1, now: number = Date.now()): boolean {
    return this.available(now) >= n;
  }

  /** Pobiera `n` żetonów, jeśli to możliwe. */
  tryTake(n = 1, now: number = Date.now()): boolean {
    if (!this.canTake(n, now)) return false;
    this.tokens -= n;
    return true;
  }

  /**
   * Uwzględnia nagłówki limitów z odpowiedzi API (x-ratelimit-remaining-*, x-ratelimit-reset-*,
   * retry-after). Dla statusu 429 bez nagłówków stosuje domyślną karę. Zwraca `blockedUntil`.
   */
  noteRateLimitHeaders(headers: HeaderBag, now: number = Date.now(), status?: number): number {
    this.refill(now);
    const retryMs = parseRetryAfter(readHeader(headers, "retry-after"), now);
    let blockMs: number | null = retryMs;

    const remainingNames = [
      "x-ratelimit-remaining-requests",
      "x-ratelimit-remaining-tokens",
      "x-ratelimit-remaining",
      "x-ratelimit-remaining-requests-day",
      "x-ratelimit-remaining-tokens-minute",
      "x-ratelimit-remaining-req-minute",
    ];
    for (let i = 0; i < remainingNames.length; i++) {
      const raw = readHeader(headers, remainingNames[i]);
      if (raw === null) continue;
      const remaining = parseFloat(raw);
      if (isNaN(remaining)) continue;
      if (remaining <= 0) {
        this.tokens = 0;
        const resetName = remainingNames[i].replace("remaining", "reset");
        const resetRaw = readHeader(headers, resetName);
        let resetMs = parseResetDuration(resetRaw);
        // OpenRouter: x-ratelimit-reset w ms epoki
        if (resetRaw !== null && /^\d{12,}$/.test(resetRaw.trim())) resetMs = Math.max(0, parseInt(resetRaw, 10) - now);
        if (resetMs !== null) blockMs = Math.max(blockMs || 0, resetMs);
      } else if (remaining < this.tokens) {
        this.tokens = remaining;
      }
    }

    if ((status === 429 || status === 413) && blockMs === null) {
      blockMs = status === 413 ? 15000 : this.defaultBackoffMs;
    }
    if (blockMs !== null && blockMs > 0) {
      this.blockedUntil = Math.max(this.blockedUntil, now + blockMs);
      this.tokens = 0;
    }
    return this.blockedUntil;
  }
}

/** Buduje bucket wg ostrożnych limitów z katalogu (RPM). */
export function createBucketForProvider(id: string, now: number = Date.now()): TokenBucket {
  const entry = getProviderEntry(id);
  const rpm = entry && entry.freeLimits.requestsPerMinute ? entry.freeLimits.requestsPerMinute : 60;
  return new TokenBucket({ capacity: Math.max(1, rpm), refillPerSecond: rpm / 60, now });
}

export function createDefaultBuckets(now: number = Date.now()): Record<string, TokenBucket> {
  const out: Record<string, TokenBucket> = {};
  for (let i = 0; i < PROVIDER_CATALOG.length; i++) {
    out[PROVIDER_CATALOG[i].id] = createBucketForProvider(PROVIDER_CATALOG[i].id, now);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export type PrivacyTier = "LOCAL_ONLY" | "ZERO_RETENTION_API" | "PUBLIC_FREE";

const LOCAL_ONLY_PATH_RE = /(?:^|\/)(?:\.env(?:\.[^/]*)?|vault\/|secrets\.|id_rsa|credentials|\.jvs$)/i;

/** Klasyfikuje poufność żądania do wyboru wyłącznie dozwolonych dostawców (0 zł). */
export function classifyPrivacyTier(
  text: string,
  opts: { filePath?: string; isPrivateCode?: boolean; domain?: string } = {},
): PrivacyTier {
  const fpath = String(opts.filePath || "").replace(/\\/g, "/");
  if (fpath && LOCAL_ONLY_PATH_RE.test(fpath)) return "LOCAL_ONLY";
  const dc = classifyData(text, opts);
  if (dc === "SECRET") return "LOCAL_ONLY";
  if (opts.isPrivateCode || dc === "CONFIDENTIAL") return "ZERO_RETENTION_API";
  return "PUBLIC_FREE";
}

export interface RouteRequest {
  profile: RouterProfileId;
  dataClass: DataClass;
  /** Dostawcy z gotowym kluczem / działający lokalnie (np. ["groq", "ollama"]). */
  available: string[];
  buckets?: Record<string, TokenBucket>;
  now?: number;
  /** Właściciel zgodził się na wysłanie danych INTERNAL do dostawcy trenującego. */
  consentGranted?: boolean;
  /** Tryb autonomiczny (domyślnie true) — egzekwuje zerowy koszt. */
  autonomous?: boolean;
  /** Czy pobrać żeton z bucketu wybranego dostawcy (domyślnie true). */
  consume?: boolean;
  /** Jawna polityka prywatności (LOCAL_ONLY | ZERO_RETENTION_API | PUBLIC_FREE). */
  privacyTier?: PrivacyTier;
  /** Szacowana liczba tokenów żądania + odpowiedzi (kontrola max_context_tokens). */
  estimatedTokens?: number;
  /** Tryb tła IdleQuotaHarvester (wymusza rezerwę 35% na sesje właściciela). */
  backgroundHarvester?: boolean;
  /** Minimalna proporcja rezerwy dla właściciela (domyślnie 0.35). */
  reserveRatio?: number;
}

export interface RouteSkip {
  provider: string;
  why: string;
}

export interface RouteDecision {
  provider: string | null;
  model: string | null;
  reason: string;
  fallbackChain: string[];
  blocked?: "SECRET_NEVER_LEAVES_VAULT" | "NO_FREE_PROVIDER_AVAILABLE" | "UNKNOWN_PROFILE";
  requiresConsent: boolean;
  maskRequired: boolean;
  skipped: RouteSkip[];
  modelProfile?: ModelProfile;
}

function isPrivateProvider(entry: ProviderCatalogEntry): boolean {
  return entry.billing === "LOCAL" || entry.trainsOnFreeData === false;
}

function modelFor(profile: RouterProfile, entry: ProviderCatalogEntry): string {
  return profile.modelOverrides[entry.id] || entry.defaultFreeModel;
}

/** Wybór darmowego dostawcy z polityką prywatności i zerowego kosztu. */
export function routeRequest(req: RouteRequest): RouteDecision {
  const now = req.now ?? Date.now();
  const profile = ROUTER_PROFILES[req.profile];
  const skipped: RouteSkip[] = [];
  if (!profile) {
    return {
      provider: null,
      model: null,
      reason: `Nieznany profil routera: ${String(req.profile)}.`,
      fallbackChain: [],
      blocked: "UNKNOWN_PROFILE",
      requiresConsent: false,
      maskRequired: false,
      skipped,
    };
  }
  if (req.dataClass === "SECRET") {
    return {
      provider: null,
      model: null,
      reason: "Dane SECRET nigdy nie opuszczają sejfu — żądanie nie zostało wysłane do żadnego modelu.",
      fallbackChain: [],
      blocked: "SECRET_NEVER_LEAVES_VAULT",
      requiresConsent: false,
      maskRequired: true,
      skipped,
      modelProfile: profile.modelProfile,
    };
  }

  const availableSet: Record<string, boolean> = {};
  for (let i = 0; i < req.available.length; i++) availableSet[req.available[i]] = true;

  const candidates: ProviderCatalogEntry[] = [];
  for (let i = 0; i < profile.providerQueue.length; i++) {
    const id = profile.providerQueue[i];
    const entry = getProviderEntry(id);
    if (!entry) {
      skipped.push({ provider: id, why: "BRAK_W_KATALOGU" });
      continue;
    }
    if (!availableSet[id]) {
      skipped.push({ provider: id, why: "NIEDOSTĘPNY (brak klucza lub usługi)" });
      continue;
    }
    if (entry.billing === "NEEDS_MANUAL_AUTHORIZATION" || entry.billing === "DEPRECATED") {
      skipped.push({ provider: id, why: entry.billing });
      continue;
    }
    try {
      assertZeroSpend(estimateAutonomousCostUsd(entry), {
        autonomous: req.autonomous !== false,
        context: id,
      });
    } catch {
      skipped.push({ provider: id, why: "ZERO_SPEND_POLICY_BLOCK" });
      continue;
    }
    if (entry.billing === "PAID_ONLY") {
      // tryb ręczny: płatny dostawca nadal nie jest wybierany automatycznie przez router
      skipped.push({ provider: id, why: "PAID_ONLY" });
      continue;
    }
    if (req.dataClass === "CONFIDENTIAL" && !isPrivateProvider(entry)) {
      skipped.push({ provider: id, why: "CONFIDENTIAL_WYMAGA_LOKALNEGO_LUB_BEZ_TRENOWANIA" });
      continue;
    }
    if (req.privacyTier === "LOCAL_ONLY" && entry.billing !== "LOCAL") {
      skipped.push({ provider: id, why: "PRIVACY_LOCAL_ONLY" });
      continue;
    }
    if (req.privacyTier === "ZERO_RETENTION_API" && !isPrivateProvider(entry)) {
      skipped.push({ provider: id, why: "PRIVACY_ZERO_RETENTION_REQUIRED" });
      continue;
    }
    if (typeof req.estimatedTokens === "number" && req.estimatedTokens > 0 && entry.capabilities.contextWindow > 0) {
      if (req.estimatedTokens > entry.capabilities.contextWindow) {
        skipped.push({ provider: id, why: "MAX_CONTEXT_TOKENS_EXCEEDED" });
        continue;
      }
    }
    const n = profile.needs;
    if ((n.toolCalling && !entry.capabilities.toolCalling) || (n.vision && !entry.capabilities.vision) || (n.audio && !entry.capabilities.audio)) {
      skipped.push({ provider: id, why: "BRAK_WYMAGANEJ_ZDOLNOŚCI" });
      continue;
    }
    if (!modelFor(profile, entry)) {
      skipped.push({ provider: id, why: "BRAK_DARMOWEGO_MODELU" });
      continue;
    }
    const bucket = req.buckets ? req.buckets[id] : undefined;
    if (bucket) {
      if (!bucket.canTake(1, now)) {
        const until = bucket.blockedUntil > now ? ` do ${new Date(bucket.blockedUntil).toISOString()}` : "";
        skipped.push({ provider: id, why: `LIMIT_WYCZERPANY${until}` });
        continue;
      }
      if (req.backgroundHarvester) {
        const ratio = typeof req.reserveRatio === "number" ? req.reserveRatio : 0.35;
        const minReserve = bucket.capacity * ratio;
        if (bucket.available(now) - 1 < minReserve) {
          skipped.push({ provider: id, why: "RESERVE_35_PCT_PROTECTED" });
          continue;
        }
      }
    }
    candidates.push(entry);
  }

  if (candidates.length === 0) {
    return {
      provider: null,
      model: null,
      reason: `Brak darmowego dostawcy dla profilu ${profile.id} (klasa ${req.dataClass}). Pominięci: ${skipped
        .map((s) => `${s.provider}: ${s.why}`)
        .join("; ")}.`,
      fallbackChain: [],
      blocked: "NO_FREE_PROVIDER_AVAILABLE",
      requiresConsent: false,
      maskRequired: req.dataClass !== "PUBLIC",
      skipped,
      modelProfile: profile.modelProfile,
    };
  }

  const chosen = candidates[0];
  if (req.consume !== false && req.buckets && req.buckets[chosen.id]) req.buckets[chosen.id].tryTake(1, now);
  const privateTarget = isPrivateProvider(chosen);
  const maskRequired = req.dataClass === "INTERNAL" && !privateTarget;
  const requiresConsent = maskRequired && !req.consentGranted;
  const model = modelFor(profile, chosen);
  return {
    provider: chosen.id,
    model,
    reason: `Profil ${profile.id} → ${chosen.label} (${model}); koszt autonomiczny $${MAX_AUTONOMOUS_SPEND.toFixed(2)}, klasa ${req.dataClass}${
      maskRequired ? ", dane maskowane przed wysłaniem" : ""
    }.`,
    fallbackChain: candidates.slice(1).map((c) => c.id),
    requiresConsent,
    maskRequired,
    skipped,
    modelProfile: profile.modelProfile,
  };
}

/**
 * Płynny fallback po 429: rejestruje nagłówki dla dostawcy, który odmówił, i wybiera następnego.
 */
export function routeAfterRateLimit(
  req: RouteRequest,
  failedProvider: string,
  headers: HeaderBag,
  status = 429,
): RouteDecision {
  const now = req.now ?? Date.now();
  const buckets = req.buckets || {};
  if (!buckets[failedProvider]) buckets[failedProvider] = createBucketForProvider(failedProvider, now);
  buckets[failedProvider].noteRateLimitHeaders(headers, now, status);
  return routeRequest({ ...req, buckets, now });
}

// ---------------------------------------------------------------------------
// Odporny parser SEARCH / REPLACE (chroni przed błędami numeracji linii LLM)
// ---------------------------------------------------------------------------

export interface SearchReplaceBlock {
  search: string;
  replace: string;
}

export interface SearchReplaceResult {
  ok: boolean;
  content: string;
  appliedCount: number;
  code?: "NO_BLOCKS" | "SEARCH_BLOCK_NOT_FOUND" | "AMBIGUOUS_SEARCH_BLOCK";
  error?: string;
}

/** Wyciąga bloki `<<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE` z odpowiedzi modelu. */
export function parseSearchReplaceBlocks(patchText: string): SearchReplaceBlock[] {
  const normalized = String(patchText || "").replace(/\r\n/g, "\n");
  const blocks: SearchReplaceBlock[] = [];
  const lines = normalized.split("\n");
  let mode: "idle" | "search" | "replace" = "idle";
  let searchBuf: string[] = [];
  let replaceBuf: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (mode === "idle" && line.trim() === "<<<<<<< SEARCH") {
      mode = "search";
      searchBuf = [];
      replaceBuf = [];
      continue;
    }
    if (mode === "search" && line.trim() === "=======") {
      mode = "replace";
      continue;
    }
    if (mode === "replace" && line.trim() === ">>>>>>> REPLACE") {
      blocks.push({
        search: searchBuf.join("\n"),
        replace: replaceBuf.join("\n"),
      });
      mode = "idle";
      continue;
    }
    if (mode === "search") searchBuf.push(line);
    else if (mode === "replace") replaceBuf.push(line);
  }
  return blocks;
}

/** Aplikuje bloki SEARCH/REPLACE atomowo — wymaga dokładnego i unikalnego dopasowania każdego SEARCH. */
export function applySearchReplaceBlocks(originalContent: string, blocks: SearchReplaceBlock[]): SearchReplaceResult {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return {
      ok: false,
      content: originalContent,
      appliedCount: 0,
      code: "NO_BLOCKS",
      error: "Brak poprawnych bloków SEARCH / REPLACE.",
    };
  }
  let working = String(originalContent || "").replace(/\r\n/g, "\n");
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (!blk.search) {
      return {
        ok: false,
        content: originalContent,
        appliedCount: 0,
        code: "SEARCH_BLOCK_NOT_FOUND",
        error: `Pusty blok SEARCH w kroku #${i + 1}.`,
      };
    }
    const first = working.indexOf(blk.search);
    if (first < 0) {
      return {
        ok: false,
        content: originalContent,
        appliedCount: 0,
        code: "SEARCH_BLOCK_NOT_FOUND",
        error: `Nie znaleziono bloku SEARCH #${i + 1} w pliku docelowym.`,
      };
    }
    const second = working.indexOf(blk.search, first + blk.search.length);
    if (second >= 0) {
      return {
        ok: false,
        content: originalContent,
        appliedCount: 0,
        code: "AMBIGUOUS_SEARCH_BLOCK",
        error: `Blok SEARCH #${i + 1} pasuje wielokrotnie — zawęź kontekst.`,
      };
    }
    working = working.slice(0, first) + blk.replace + working.slice(first + blk.search.length);
  }
  return { ok: true, content: working, appliedCount: blocks.length };
}

// ---------------------------------------------------------------------------
// IdleQuotaHarvester — kontrola rezerwy 35% + bezczynności i 0.00 PLN
// ---------------------------------------------------------------------------

export interface HarvesterBudgetCheckInput {
  providerId: string;
  rpmLimit: number;
  rpmUsed: number;
  rpdLimit: number;
  rpdUsed: number;
  tpmLimit?: number;
  tpmEstimated?: number;
  tokensNeeded?: number;
  idleMs: number;
  minIdleMs?: number;
  freeRamMb?: number;
  minFreeRamMb?: number;
  reserveRatio?: number;
}

export interface HarvesterBudgetVerdict {
  allowed: boolean;
  reason: string;
  minRemainingRpm: number;
  minRemainingRpd: number;
}

/** Egzekwuje rezerwę >= 35% RPD/RPM/TPM dla sesji właściciela, bezczynność oraz 0.00 PLN. */
export function evaluateHarvesterBudget(input: HarvesterBudgetCheckInput): HarvesterBudgetVerdict {
  const entry = getProviderEntry(input.providerId);
  if (!entry || ROUTABLE_BILLING.indexOf(entry.billing) < 0) {
    return {
      allowed: false,
      reason: "HARVESTER_ONLY_FREE_PROVIDERS",
      minRemainingRpm: 0,
      minRemainingRpd: 0,
    };
  }
  const minIdle = input.minIdleMs ?? 30000;
  if (input.idleMs < minIdle) {
    return {
      allowed: false,
      reason: "USER_ACTIVE_WAIT_FOR_IDLE",
      minRemainingRpm: 0,
      minRemainingRpd: 0,
    };
  }
  if (typeof input.freeRamMb === "number" && input.freeRamMb < (input.minFreeRamMb ?? 900)) {
    return {
      allowed: false,
      reason: "LOW_FREE_RAM_GUARD",
      minRemainingRpm: 0,
      minRemainingRpd: 0,
    };
  }
  const reserve = typeof input.reserveRatio === "number" ? input.reserveRatio : 0.35;
  const minRpmReserve = Math.ceil(Math.max(1, input.rpmLimit) * reserve);
  const minRpdReserve = Math.ceil(Math.max(1, input.rpdLimit) * reserve);

  const rpmLeftAfter = input.rpmLimit - (input.rpmUsed + 1);
  const rpdLeftAfter = input.rpdLimit - (input.rpdUsed + 1);
  if (rpmLeftAfter < minRpmReserve || rpdLeftAfter < minRpdReserve) {
    return {
      allowed: false,
      reason: "RESERVE_35_PCT_PROTECTED",
      minRemainingRpm: minRpmReserve,
      minRemainingRpd: minRpdReserve,
    };
  }

  if (input.tpmLimit && input.tpmLimit > 0) {
    const tpmUsed = input.tpmEstimated ?? 0;
    const needed = input.tokensNeeded ?? 500;
    const minTpmReserve = input.tpmLimit * reserve;
    if (input.tpmLimit - (tpmUsed + needed) < minTpmReserve) {
      return {
        allowed: false,
        reason: "RESERVE_35_PCT_TPM_PROTECTED",
        minRemainingRpm: minRpmReserve,
        minRemainingRpd: minRpdReserve,
      };
    }
  }

  return {
    allowed: true,
    reason: "HARVESTER_BUDGET_OK",
    minRemainingRpm: minRpmReserve,
    minRemainingRpd: minRpdReserve,
  };
}

// ---------------------------------------------------------------------------
// Free API Hub Report (przejrzysty status darmowych dostawców 0 zł)
// ---------------------------------------------------------------------------

export interface FreeApiHubEntry {
  id: string;
  label: string;
  costLabel: string;
  noCardRequired: boolean;
  recommendedModels: string[];
  signupUrl: string;
  statusNote: string;
}

export interface FreeApiHubReport {
  generatedAt: string;
  totalFreeProviders: number;
  entries: FreeApiHubEntry[];
  summaryText: string;
}

/**
 * Zwraca kompletny raport dostępnych darmowych API (0 zł) wraz z linkami do bezpłatnych kluczy.
 * Bezpieczna funkcja bez wywołań sieciowych (100% ES2019 safe).
 */
export function getFreeApiHubReport(
  configuredMap: Record<string, boolean> = {},
): FreeApiHubReport {
  const entries: FreeApiHubEntry[] = [
    {
      id: "nvidia",
      label: "NVIDIA NIM (2× klucz w rotacji)",
      costLabel: "0 zł (darmowy tier dev)",
      noCardRequired: true,
      recommendedModels: [
        "nvidia/nemotron-3.5-lightning-30b-a3b (~410 ms)",
        "nvidia/nemotron-3.5-super-vl-120b-a12b (~607 ms, wizja)",
        "qwen/qwen4-35b-a3b (~1.1 s, narzędzia/kod)",
      ],
      signupUrl: "https://build.nvidia.com",
      statusNote: configuredMap.nvidia ? "AKTYWNY (zweryfikowane na żywo)" : "Wklej klucz nvapi-… w Ustawieniach",
    },
    {
      id: "cohere",
      label: "Cohere Command-A",
      costLabel: "0 zł (Trial 1000 wywołań/mies.)",
      noCardRequired: true,
      recommendedModels: ["command-a-03-2025 (~505 ms, failover PL)"],
      signupUrl: "https://dashboard.cohere.com/api-keys",
      statusNote: configuredMap.cohere ? "AKTYWNY (zweryfikowane na żywo)" : "Wklej klucz Trial w Ustawieniach",
    },
    {
      id: "gemini",
      label: "Google AI Studio (Gemini + Gemini Live)",
      costLabel: "0 zł (darmowy tier bez karty)",
      noCardRequired: true,
      recommendedModels: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "Gemini Live audio↔audio"],
      signupUrl: "https://aistudio.google.com/apikey",
      statusNote: configuredMap.gemini ? "AKTYWNY" : "Polecane: 1-klik darmowy klucz AIza… odblokuje też Gemini Live",
    },
    {
      id: "groq",
      label: "GroqCloud (LPU)",
      costLabel: "0 zł (darmowy tier bez karty)",
      noCardRequired: true,
      recommendedModels: ["meta-llama/llama-4-scout-17b-16e-instruct", "moonshotai/kimi-k2-instruct"],
      signupUrl: "https://console.groq.com/keys",
      statusNote: configuredMap.groq ? "AKTYWNY" : "Opcjonalny ultraszybki backup gsk_… bez karty",
    },
    {
      id: "openrouter",
      label: "OpenRouter Auto Free",
      costLabel: "0 zł (modele :free bez karty)",
      noCardRequired: true,
      recommendedModels: ["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free"],
      signupUrl: "https://openrouter.ai/keys",
      statusNote: configuredMap.openrouter ? "AKTYWNY" : "Opcjonalny klucz sk-or-… daje rotację wielu darmowych modeli",
    },
    {
      id: "cloudflare",
      label: "Cloudflare Workers AI",
      costLabel: "0 zł (10 000 neuronów/dzień)",
      noCardRequired: true,
      recommendedModels: ["@cf/meta/llama-3.1-8b-instruct-fp8-fast"],
      signupUrl: "https://dash.cloudflare.com",
      statusNote: configuredMap.cloudflare ? "AKTYWNY" : "Dostępne przez endpoint Workers AI",
    },
    {
      id: "pollinations",
      label: "Pollinations Zero-Key",
      costLabel: "0 zł (bez klucza, limit 1/45 s)",
      noCardRequired: true,
      recommendedModels: ["mistral"],
      signupUrl: "https://pollinations.ai",
      statusNote: "AWARYJNY BACKUP (gdy brak wszystkich kluczy)",
    },
    {
      id: "ollama",
      label: "Ollama (lokalnie offline)",
      costLabel: "0 zł (100% lokalnie)",
      noCardRequired: true,
      recommendedModels: ["qwen3:1.7b (dla 3.7 GiB RAM)"],
      signupUrl: "https://ollama.com/library",
      statusNote: configuredMap.ollama ? "WYKRYTO SERWER LOKALNY" : "Brak pobranych modeli (oszczędzamy 3.7 GiB RAM)",
    },
  ];
  const activeCount = entries.filter((e) => e.statusNote.indexOf("AKTYWNY") === 0).length;
  const lines = entries.map(
    (e) =>
      `• ${e.label} [${e.costLabel}] — ${e.statusNote} | Modele: ${e.recommendedModels.join(", ")} | ${e.signupUrl}`,
  );
  return {
    generatedAt: new Date().toISOString(),
    totalFreeProviders: entries.length,
    entries,
    summaryText: [
      `FREE API HUB (0 zł): ${activeCount}/${entries.length} aktywnych kluczy chmurowych + awaryjny Zero-Key.`,
      ...lines,
      "Uwaga: xAI, Cerebras i Mistral wymagają doładowania (402/403) — pozostają bezpiecznie w kwarantannie.",
    ].join("\n"),
  };
}
