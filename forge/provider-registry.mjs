/**
 * JARVIS FORGE — Project Omega 2147: Single Source of Truth dla dostawców AI, klas kosztów i polityk Infinity Modes.
 *
 * Uwaga: wartości limitów pochodzą z oficjalnej dokumentacji / nagłówków (stan weryfikacji 2026-12-25).
 * Brak potwierdzonego limitu jest oznaczany jawnie jako `null` — NIGDY nie zgadujemy procentów.
 */

export const INFINITY_MODES = Object.freeze(["FREE_LOCK", "LOCAL_ONLY", "SUBSCRIPTION", "HYBRID"]);

export const INFINITY_MODE_META = Object.freeze({
  FREE_LOCK: {
    id: "FREE_LOCK",
    labelPl: "FREE LOCK (0,00 PLN)",
    shortLabelPl: "FREE LOCK",
    legacyCostPolicy: "zero_cost",
    descriptionPl: "Twarda blokada kosztów: wyłącznie lokalne modele oraz zweryfikowane darmowe API (OpenRouter tylko :free).",
    allowsExternalCloud: true,
    allowsPaid: false,
    allowsSubscriptionCli: false,
  },
  LOCAL_ONLY: {
    id: "LOCAL_ONLY",
    labelPl: "LOCAL ONLY (Offline)",
    shortLabelPl: "LOCAL ONLY",
    legacyCostPolicy: "local_only",
    descriptionPl: "0 bajtów na zewnątrz: wyłącznie lokalna Ollama / LAN oraz offline narzędzia bez sieci.",
    allowsExternalCloud: false,
    allowsPaid: false,
    allowsSubscriptionCli: false,
  },
  SUBSCRIPTION: {
    id: "SUBSCRIPTION",
    labelPl: "SUBSCRIPTION (CLI/OAuth)",
    shortLabelPl: "SUBSCRIPTION",
    legacyCostPolicy: "subscription_only",
    descriptionPl: "Oficjalne integracje posiadanych subskrypcji CLI/OAuth + lokalna Ollama; zero płatnych wywołań per-token API.",
    allowsExternalCloud: true,
    allowsPaid: false,
    allowsSubscriptionCli: true,
  },
  HYBRID: {
    id: "HYBRID",
    labelPl: "HYBRID (Budżet)",
    shortLabelPl: "HYBRID",
    legacyCostPolicy: "allow_paid",
    descriptionPl: "Darmowe i lokalne jako baza + kontrolowana eskalacja do kredytów/płatnych API wyłącznie w zatwierdzonym limicie sesji.",
    allowsExternalCloud: true,
    allowsPaid: true,
    allowsSubscriptionCli: true,
  },
});

/** Zmapuj legacy `costPolicy` na jeden z 4 twardych trybów `INFINITY_MODES`. */
export function costPolicyToInfinityMode(costPolicy = "zero_cost") {
  const norm = String(costPolicy || "zero_cost").trim().toLowerCase();
  if (norm === "local_only") return "LOCAL_ONLY";
  if (norm === "zero_cost" || norm === "free_lock") return "FREE_LOCK";
  if (norm === "subscription_only" || norm === "subscription") return "SUBSCRIPTION";
  if (norm === "allow_paid" || norm === "allow_promo_credits" || norm === "allow_credits" || norm === "hybrid") return "HYBRID";
  return null; // fail-closed dla nieznanych wartości
}

/** Zmapuj tryb `INFINITY_MODES` na kompatybilną wartość `costPolicy`. */
export function infinityModeToCostPolicy(mode = "FREE_LOCK") {
  const norm = String(mode || "").trim().toUpperCase();
  const meta = INFINITY_MODE_META[norm];
  return meta ? meta.legacyCostPolicy : null;
}

/**
 * Zweryfikowany rejestr metadanych ekonomii, prywatności i okien resetu.
 * `verifiedAsOf`: "2026-12-25".
 */
export const PROVIDER_ECONOMY_REGISTRY = Object.freeze({
  ollama: {
    id: "ollama",
    costClass: "local",
    resetStrategy: "none",
    resetTimeZone: null,
    requiresCard: false,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "100% lokalne — 0 bajtów poza urządzenie.",
  },
  gemini: {
    id: "gemini",
    costClass: "free_api",
    resetStrategy: "pt_midnight",
    resetTimeZone: "America/Los_Angeles",
    requiresCard: false,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: 15,
    knownRpd: null, // zależy od konkretnego modelu Flash / Flash-Lite — nie zgadujemy
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "EOG/Polska: ochrona bez trenowania na darmowej kwocie AI Studio.",
  },
  groq: {
    id: "groq",
    costClass: "free_api",
    resetStrategy: "utc_midnight",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: 30,
    knownRpd: 1000,
    knownTpm: 8000,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "API chmurowe (nagłówki x-ratelimit-* zwracane na bieżąco).",
  },
  openrouter: {
    id: "openrouter",
    costClass: "free_api",
    resetStrategy: "utc_midnight",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: 20,
    knownRpd: 50,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    requireFreeSuffix: true,
    privacySummaryPl: "Zależy od upstream dostawcy modelu :free.",
  },
  nvidia: {
    id: "nvidia",
    costClass: "free_api",
    resetStrategy: "rolling_60s",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: false,
    supportsTools: true,
    knownRpm: 40, // na klucz
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Developer Program Free (~40 RPM na klucz).",
  },
  cerebras: {
    id: "cerebras",
    costClass: "free_api",
    quotaSubType: "trial_or_free_api",
    resetStrategy: "utc_midnight",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "API chmurowe (nagłówki limitów gdy dostępne).",
  },
  mistral: {
    id: "mistral",
    costClass: "free_api",
    resetStrategy: "rolling_60s",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: true, // plan Experiment może używać danych do ulepszania
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: 60,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "UE; uwaga: plan Experiment może ulepszać modele na danych.",
  },
  sambanova: {
    id: "sambanova",
    costClass: "free_api",
    resetStrategy: "utc_midnight",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "API chmurowe OpenAI-compat.",
  },
  siliconflow: {
    id: "siliconflow",
    costClass: "free_api",
    resetStrategy: "rolling_60s",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Darmowe warianty open-weight; nie wysyłać sekretów.",
  },
  cloudflare: {
    id: "cloudflare",
    costClass: "free_api",
    resetStrategy: "utc_midnight",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: 10_000,
    knownMonthlyCalls: null,
    privacySummaryPl: "Workers AI Free: 10 000 Neurons/dzień (reset 00:00 UTC).",
  },
  cohere: {
    id: "cohere",
    costClass: "free_api",
    quotaSubType: "monthly_trial",
    resetStrategy: "monthly_utc",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: true,
    commercialAllowed: false,
    supportsTools: true,
    knownRpm: 20,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: 1000,
    privacySummaryPl: "Klucz Trial: ok. 1000 wywołań/mies., niekomercyjny.",
  },
  huggingface: {
    id: "huggingface",
    costClass: "trial_credit",
    resetStrategy: "monthly_utc",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Kredyt miesięczny $0.10 — wyłączone w FREE_LOCK.",
  },
  modal: {
    id: "modal",
    costClass: "trial_credit",
    resetStrategy: "monthly_utc",
    resetTimeZone: "UTC",
    requiresCard: true,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Kredyt GPU $30/mies. — wymaga PromoBudgetGovernor.",
  },
  anthropic: {
    id: "anthropic",
    costClass: "paid",
    resetStrategy: "rolling_60s",
    resetTimeZone: "UTC",
    requiresCard: true,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Płatne API za token — twardo zablokowane poza HYBRID.",
  },
  colab: {
    id: "colab",
    costClass: "paid",
    resetStrategy: "none",
    resetTimeZone: "UTC",
    requiresCard: true,
    eeaNoTrain: true,
    trainsOnFreeTier: false,
    commercialAllowed: true,
    supportsTools: true,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Google Colab Pro+ (limit CU) — wymaga jawnej zgody.",
  },
  github: {
    id: "github",
    costClass: "paid",
    deprecated: true,
    resetStrategy: "none",
    resetTimeZone: "UTC",
    requiresCard: false,
    eeaNoTrain: false,
    trainsOnFreeTier: false,
    commercialAllowed: false,
    supportsTools: false,
    knownRpm: null,
    knownRpd: null,
    knownTpm: null,
    knownNeuronsDaily: null,
    knownMonthlyCalls: null,
    privacySummaryPl: "Wycofane 30.07.2026 — wykluczone z routingu.",
  },
});

export const CLI_SUBSCRIPTION_HARNESS_IDS = new Set([
  "antigravity",
  "claude_ultra",
  "codex",
  "gemini_cli",
  "claude_code",
]);

export function getProviderEconomyMeta(providerId) {
  return PROVIDER_ECONOMY_REGISTRY[String(providerId || "").toLowerCase()] || null;
}

/** Twarda walidacja czy `infinityMode` dopuszcza wybranego dostawcę/CLI (fail-closed). */
export function isAllowedInInfinityMode({
  mode = "FREE_LOCK",
  providerId = null,
  costTier = null,
  modelId = null,
  harnessId = null,
  userApprovedPaid = false,
} = {}) {
  const normMode = String(mode || "").trim().toUpperCase();
  if (!INFINITY_MODE_META[normMode]) {
    return { ok: false, reason: `Nieznany tryb Infinity Mode "${mode}" — zablokowano (fail-closed).` };
  }

  if (harnessId) {
    const hid = String(harnessId).trim().toLowerCase();
    if (normMode === "LOCAL_ONLY") {
      return { ok: false, reason: `Silnik CLI "${hid}" jest zablokowany w trybie LOCAL_ONLY.` };
    }
    if (CLI_SUBSCRIPTION_HARNESS_IDS.has(hid)) {
      if (normMode === "SUBSCRIPTION" || normMode === "HYBRID") return { ok: true };
      return { ok: false, reason: `Silnik subskrypcyjny "${hid}" wymaga trybu SUBSCRIPTION lub HYBRID.` };
    }
  }

  const meta = getProviderEconomyMeta(providerId);
  if (meta?.deprecated) {
    return { ok: false, reason: `Dostawca "${providerId}" został wycofany.` };
  }

  const effClass = meta?.costClass || (
    costTier === "local" ? "local"
      : costTier === "free_api" ? "free_api"
        : costTier === "promo_credit" ? "trial_credit"
          : costTier === "paid" ? "paid"
            : null
  );
  if (!effClass) {
    return { ok: false, reason: `Nieznana klasa kosztu dla "${providerId || "unknown"}" — zablokowano (fail-closed).` };
  }

  if (normMode === "LOCAL_ONLY") {
    return effClass === "local"
      ? { ok: true }
      : { ok: false, reason: `Tryb LOCAL_ONLY blokuje "${providerId}" (klasa: ${effClass}).` };
  }

  if (normMode === "FREE_LOCK") {
    if (effClass !== "local" && effClass !== "free_api") {
      return { ok: false, reason: `Tryb FREE_LOCK blokuje "${providerId}" (klasa: ${effClass}).` };
    }
    if (meta?.requireFreeSuffix) {
      const m = String(modelId || "").trim().toLowerCase();
      if (!/:free$/.test(m) && m !== "openrouter/free") {
        return { ok: false, reason: `OpenRouter w FREE_LOCK wymaga modelu ":free" lub "openrouter/free".` };
      }
    }
    return { ok: true };
  }

  if (normMode === "SUBSCRIPTION") {
    if (effClass === "local" || effClass === "subscription_cli") return { ok: true };
    return { ok: false, reason: `Tryb SUBSCRIPTION blokuje API pay-per-token / free_api "${providerId}" (klasa: ${effClass}).` };
  }

  // HYBRID
  if (effClass === "paid" && !userApprovedPaid) {
    return { ok: false, reason: `Płatny dostawca "${providerId}" w trybie HYBRID wymaga jawnego zatwierdzenia budżetu (userApprovedPaid).` };
  }
  return { ok: true };
}
