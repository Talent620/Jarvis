/**
 * JARVIS LIVE — Router intencji FAST / SMART / DEEP.
 *
 * Gwarantuje, że ciężki model DEEP nigdy nie blokuje zwykłej rozmowy (FAST),
 * a pytania techniczne, narzędziowe i wieloetapowe dostają właściwy budżet kontekstu.
 */

const DEEP_PATTERNS = [
  /\b(?:przeanalizuj\s+(?:całe|cale)?\s*repo|audyt|architektur|refaktor|zaprojektuj\s+system|zaprojektuj\s+plan|porównaj\s+szczegółowo|wieloetapow|plan\s+wdrożenia|root\s*cause|przyczyn[ęa]\s+źródłow|znajdź\s+błąd\s+i\s+przygotuj\s+poprawk|napraw\s+błąd\s+w\s+kodzie|dlaczego\s+się\s+grzeje|analiza\s+schematu|oblicz\s+straty\s+mocy)/i,
  /\b(?:zdiagnozuj\s+problem|czemu\s+(?:to\s+)?nie\s+dzia[łl]a|wywala\s+b[łl][ąa]d|rozwi[ąa][żz]\s+problem|dlaczego\s+si[ęe]\s+zawiesza|przeanalizuj\s+logi|zr[oó]b\s+ulepszenie\s+darmowymi\s+modelami)/i,
];

const SMART_PATTERNS = [
  /\b(?:git|commit|gałąź|branch|diff|status\s+repo|uruchom\s+testy|sprawdź\s+testy|sprawdź\s+czy\s+(?:aplikacja|projekt)\s+się\s+buduje|npm\s+run|pliki|katalog|dokumentacj|datasheet|not[aęy]\s+katalogow|zapamiętaj|przypomnij|co\s+ustaliliśmy|co\s+wiesz\s+o|co\s+pamiętasz|pamiętasz|usuń\s+plik|wyślij\s+(?:mail|wiadomość|sms)|komenda|terminal|forge)/i,
  /\b(?:stm32|steme32|esp32|espe32|atmega|i2c|spi|uart|can|pwm|adc|dac|mosfet|rezystor|kondensator|dioda|cewka|oscyloskop|napięci|prąd|mikrokontroler|gpio|kΩ|µf|nf|pf|khz|mhz|typescript|javascript|python|sqlite|chromadb|docker|api|websocket|błąd|wyjątek|bug)/i,
  /\b(?:co\s+nie\s+dzia[łl]a|sprawd[źz]\s+us[łl]ugi|sprawd[źz]\s+system|otw[oó]rz\s+w\s+osobnym\s+oknie|mened[żz]er\s+okien|pe[łl]ne\s+uprawnienia|pe[łl]na\s+autonomia|tryb\s+bezpieczny|darmowe\s+limity|codzienne\s+ulepszenia|ulepsz\s+jarvisa)/i,
];

const FAST_GREETING_OR_SHORT = /^(?:cześć|hej|siema|witaj|dzień dobry|dobry wieczór|dzięki|dziękuję|ok|super|jasne|rozumiem|która godzina|jak się masz|co słychać|zaczynamy|jesteś tam|halo)[!?. ]*$/i;

export function normalizeMode(raw) {
  const m = String(raw || "auto").trim().toUpperCase();
  if (m === "FAST" || m === "SMART" || m === "DEEP") return m;
  return "AUTO";
}

export function isShortGreetingOrAck(text) {
  const clean = String(text || "").trim();
  return Boolean(clean && FAST_GREETING_OR_SHORT.test(clean));
}

function inferCostTier(profile) {
  const provider = String(profile?.provider || "ollama").toLowerCase();
  const endpoint = String(profile?.endpoint || "").toLowerCase();
  if (provider === "ollama" || endpoint.includes("127.0.0.1") || endpoint.includes("localhost")) {
    return "local-free";
  }
  if (provider.includes("colab") || endpoint.includes("trycloudflare") || endpoint.includes("ngrok")) {
    return "remote-free";
  }
  if (provider.includes("modal") || endpoint.includes(".modal.run")) {
    return "remote-gpu-paid";
  }
  return "paid-api";
}

/**
 * Pure: wybierz tryb FAST / SMART / DEEP na podstawie treści wypowiedzi oraz preferencji użytkownika.
 */
export function routeVoiceIntent(text, { requestedMode = "auto", hasImage = false, profilesConfig = null } = {}) {
  const clean = String(text || "").trim();
  const normReq = normalizeMode(requestedMode);

  let mode = "FAST";
  let reason = "krótka wypowiedź konwersacyjna — minimalne opóźnienie";

  if (normReq !== "AUTO") {
    mode = normReq;
    reason = `ręcznie wybrany tryb ${mode}`;
  } else if (hasImage) {
    mode = "SMART";
    reason = "zapytanie multimodalne z obrazem";
  } else if (!clean || isShortGreetingOrAck(clean)) {
    mode = "FAST";
    reason = "szybkie powitanie / krótka reakcja";
  } else if (DEEP_PATTERNS.some((re) => re.test(clean)) || clean.length >= 260) {
    mode = "DEEP";
    reason = "złożone rozumowanie, analiza kodu/repo lub zadanie wieloetapowe";
  } else if (SMART_PATTERNS.some((re) => re.test(clean)) || clean.length >= 95) {
    mode = "SMART";
    reason = "kontekst techniczny, pamięć lub wywołanie narzędzi Jarvisa";
  }

  const profiles = profilesConfig?.profiles || {};
  const selected = profiles[mode] || profiles.FAST || {
    provider: "ollama",
    endpoint: "http://127.0.0.1:11434",
    model: "qwen3:4b-instruct-2507-q4_K_M",
    fallback_provider: "ollama",
    fallback_model: "qwen2.5-coder:3b",
    num_ctx: 4096,
    num_predict: 220,
    temperature: 0.4,
    think: false,
    tools_enabled: mode !== "FAST",
    memory_rag_top_k: mode === "FAST" ? 3 : mode === "SMART" ? 6 : 8,
  };

  const manualOverride = profilesConfig?.manual_model_override;
  const effectiveProfile = manualOverride?.model
    ? {
        ...selected,
        provider: manualOverride.provider || selected.provider,
        endpoint: manualOverride.endpoint || selected.endpoint,
        model: manualOverride.model,
        ...(manualOverride.apiKey ? { apiKey: manualOverride.apiKey } : {}),
        ...(manualOverride.unfiltered ? { unfiltered: true } : {}),
        ...(Number(manualOverride.timeout_ms) > 0 ? { timeout_ms: Number(manualOverride.timeout_ms) } : {}),
      }
    : selected;

  const defaultTimeouts = { FAST: 10000, SMART: 18000, DEEP: 28000 };
  const defaultTokens = { FAST: 140, SMART: 280, DEEP: 512 };
  const timeoutBudgetMs = Number(effectiveProfile.timeout_ms) > 0
    ? Number(effectiveProfile.timeout_ms)
    : (defaultTimeouts[mode] || 15000);
  const tokenBudget = Number(effectiveProfile.num_predict) > 0
    ? Number(effectiveProfile.num_predict)
    : (defaultTokens[mode] || 220);
  const concurrencyCap = Number(effectiveProfile.concurrency_cap) > 0
    ? Number(effectiveProfile.concurrency_cap)
    : (mode === "FAST" ? 2 : 1);

  return {
    mode,
    tier: mode,
    requestedMode: normReq,
    reason,
    fallbackUsed: false,
    estimatedCostTier: inferCostTier(effectiveProfile),
    timeoutBudgetMs,
    tokenBudget,
    concurrencyCap,
    profile: effectiveProfile,
  };
}
