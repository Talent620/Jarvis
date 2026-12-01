/**
 * JARVIS Autonomous Zero-Friction Setup & Readiness Inspector
 *
 * Cel: żaden użytkownik (Android APK, Ubuntu Desktop, przeglądarka) nigdy nie utknie
 * w gąszczu ustawień. Jeden uniwersalny punkt wejścia:
 *  - `inspectJarvisReadiness()` — 4 czytelne filary gotowości (Mózg, Słuch, Głos, Autonomia),
 *    każdy z gotową akcją naprawczą 1-klik.
 *  - `connectAnything(rawInput)` — jedno pole, które samo rozpoznaje klucz API (Gemini/Groq/
 *    Claude/OpenAI/OpenRouter/DeepSeek/xAI/Mistral/Nvidia/Cerebras), kod Google Colab
 *    (`jarvis-colab://...`), adres lokalnej Ollamy (`http://127.0.0.1:11434`) albo kod
 *    parowania JARVIS Live (`http://...:3230#token=...`).
 *  - `runAutonomousZeroFrictionSetup()` — 1-klik pełna autokonfiguracja (wykrywa lokalną Ollamę,
 *    JARVIS Live, sprawdza zdrowie Colaba, odblokowuje mowę lokalnym Whisperem i naprawia głos).
 *  - `runSilentBootAutoHeal()` — bezpieczny, bezszelestny przegląd przy starcie aplikacji.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { hasUsableBrain, testProvider } from "./brain";
import { primaryKey } from "./keys";
import { detectProvider, PROVIDERS } from "./providers/registry";
import { activeVoiceLabel, resolveVoiceMode, usesRecordedStt, isSpeechSupported } from "./voice";
import {
  checkActiveColabHealth,
  connectColabFromClipboard,
  connectColabFromInput,
  getColabStatus,
  isActiveBrainColab,
  isColabConfigured,
  shortModelLabel,
} from "./colabConnect";
import { extractColabPairingUrl } from "./intents";
import { parseLivePairingInput, probeJarvisLiveHealth } from "./jarvisLiveClient";
import { detectOllama, normalizeOllamaUrl, pickLocalModel } from "./privateMode";
import { desktop, isDesktop } from "./desktop";
import { runAutonomousSelfRepair } from "./selfRepairAgent";
import { ensureMicPermission } from "./mic";
import type { ProviderId } from "./providers/types";
import type { Settings } from "../types";

export type ReadinessLevel = "ok" | "warn" | "missing";

export type ReadinessFixId =
  | "auto_setup"
  | "connect_colab"
  | "enable_local_stt"
  | "request_mic"
  | "fix_voice"
  | "enable_webllm"
  | "self_repair"
  | "open_keys";

export interface ReadinessPillar {
  id: "brain" | "speech" | "voice" | "autonomy";
  icon: string;
  label: string;
  status: ReadinessLevel;
  summary: string;
  hint?: string;
  fixId?: ReadinessFixId;
  fixLabel?: string;
}

export interface ReadinessSnapshot {
  overall: "ready" | "partial" | "needs_setup";
  readyCount: number;
  totalCount: number;
  headline: string;
  pillars: ReadinessPillar[];
}

function isLocalhostPage(): boolean {
  if (typeof window === "undefined") return false;
  const h = window.location?.hostname || "";
  return h === "127.0.0.1" || h === "localhost" || window.location?.protocol === "file:";
}

function safeUsesRecordedStt(): boolean {
  if (typeof window === "undefined") return false;
  try { return usesRecordedStt(); } catch { return false; }
}

function safeIsSpeechSupported(): boolean {
  if (typeof window === "undefined") return false;
  try { return isSpeechSupported(); } catch { return false; }
}

function hasAnyCloudKey(): boolean {
  const keys = store.settings.keys || {};
  for (const k of Object.keys(keys)) {
    if (k === "modal" || k === "ollama" || k === "webllm") continue;
    if (String((keys as Record<string, string>)[k] || "").trim()) return true;
  }
  return false;
}

function isMissingPremiumVoiceKey(s: Settings): boolean {
  const vMode = resolveVoiceMode(s);
  return (
    (vMode === "eleven" && !s.elevenLabsApiKey?.trim()) ||
    (vMode === "fish" && !s.fishAudioApiKey?.trim()) ||
    (vMode === "gemini" && !primaryKey("gemini")) ||
    (vMode === "openai" && !s.openaiTtsApiKey?.trim())
  );
}

/**
 * Zwróć jasną, natychmiastową ocenę 4 podstawowych filarów działania JARVIS-a —
 * po ludzku, bez technicznego żargonu, z 1-klik akcją naprawczą dla każdego braku.
 */
export function inspectJarvisReadiness(): ReadinessSnapshot {
  const s = store.settings;
  const colab = getColabStatus();
  const pillars: ReadinessPillar[] = [];

  // 1) MÓZG AI
  const usable = hasUsableBrain();
  const colabActive = isActiveBrainColab(s);
  if (colabActive && colab.state === "offline") {
    pillars.push({
      id: "brain",
      icon: "🧠",
      label: "Mózg AI",
      status: "warn",
      summary: "Sesja Google Colab wygasła — przełączę na zapas albo połączę nową.",
      hint: "W Google Colab kliknij ▶ i przycisk 🚀 POŁĄCZ W JARVIS, albo użyj autokonfiguracji.",
      fixId: hasAnyCloudKey() || s.ollamaUrl?.trim() ? "auto_setup" : "connect_colab",
      fixLabel: hasAnyCloudKey() || s.ollamaUrl?.trim() ? "Przełącz na zapas" : "Połącz Colab (1 klik)",
    });
  } else if (usable) {
    let label = "Tryb Auto (gotowy)";
    if (colabActive) {
      label = `Colab GPU: ${shortModelLabel(colab.model || s.model)}`;
    } else if (s.provider === "ollama" && s.ollamaUrl?.trim()) {
      label = `Ollama: ${shortModelLabel(s.ollamaModelComplex || s.ollamaModelSimple || "auto")}`;
    } else if (s.provider === "webllm" && s.webllmEnabled) {
      label = `Offline WebLLM (${shortModelLabel(s.webllmModel || "auto")})`;
    } else if (s.provider !== "auto") {
      const pMeta = PROVIDERS[s.provider as ProviderId];
      label = `${pMeta?.label || s.provider} · ${shortModelLabel(s.model)}`;
    }
    pillars.push({
      id: "brain",
      icon: "🧠",
      label: "Mózg AI",
      status: "ok",
      summary: label,
    });
  } else {
    pillars.push({
      id: "brain",
      icon: "🧠",
      label: "Mózg AI",
      status: "missing",
      summary: "Brak aktywnego mózgu AI (klucz, Colab lub lokalna Ollama).",
      hint: "Wklej darmowy klucz Gemini/Groq, połącz Colab albo włącz tryb offline za 0 zł.",
      fixId: "auto_setup",
      fixLabel: "Skonfiguruj automatycznie",
    });
  }

  // 2) ROZMOWA I SŁUCH (STT / Mikrofon)
  const needsRecorded = safeUsesRecordedStt();
  const speechSupported = safeIsSpeechSupported();
  const hasGroq = Boolean(primaryKey("groq"));
  const hasLocalStt = Boolean(s.localStt);
  const hasLiveServer = Boolean(s.liveVoiceUrl?.trim());
  const hasColabAsr = colab.state === "online" && colab.voiceAsr === true;
  if (hasLiveServer || hasColabAsr || hasGroq || hasLocalStt || (!needsRecorded && speechSupported)) {
    const modeDesc = hasLiveServer
      ? "JARVIS Live (:3230)"
      : hasColabAsr
        ? "Colab GPU Whisper PL (0 zł)"
        : hasGroq
          ? "Groq Whisper (szybki)"
          : hasLocalStt
            ? "Lokalny Whisper w urządzeniu (0 zł)"
            : "Wbudowane rozpoznawanie mowy";
    pillars.push({
      id: "speech",
      icon: "🎙",
      label: "Rozmowa i słuch",
      status: "ok",
      summary: modeDesc,
    });
  } else {
    pillars.push({
      id: "speech",
      icon: "🎙",
      label: "Rozmowa i słuch",
      status: "warn",
      summary: "Brak silnika rozpoznawania mowy (brak klucza Groq i wyłączony lokalny Whisper).",
      hint: "Włącz darmowy Whisper na urządzeniu jednym kliknięciem — działa offline i bez klucza.",
      fixId: "enable_local_stt",
      fixLabel: "Włącz darmowy Whisper (0 zł)",
    });
  }

  // 3) GŁOS JARVIS-A (TTS)
  const missingPremiumKey = isMissingPremiumVoiceKey(s);

  if (!s.speak) {
    pillars.push({
      id: "voice",
      icon: "🔊",
      label: "Głos JARVIS-a",
      status: "warn",
      summary: "Czytanie odpowiedzi na głos jest wyłączone.",
      fixId: "fix_voice",
      fixLabel: "Włącz polski głos",
    });
  } else if (missingPremiumKey) {
    pillars.push({
      id: "voice",
      icon: "🔊",
      label: "Głos JARVIS-a",
      status: "warn",
      summary: `Wybrano głos ${activeVoiceLabel(s)}, ale brak jego klucza API.`,
      hint: "Przełącz jednym kliknięciem na niezawodny polski głos systemowy.",
      fixId: "fix_voice",
      fixLabel: "Napraw głos (polski)",
    });
  } else {
    pillars.push({
      id: "voice",
      icon: "🔊",
      label: "Głos JARVIS-a",
      status: "ok",
      summary: activeVoiceLabel(s),
    });
  }

  // 4) AUTONOMIA I STAN SYSTEMU
  const trappedOnDevice = Boolean(s.onDeviceOnly && !s.ollamaUrl?.trim() && !s.webllmEnabled);
  if (trappedOnDevice) {
    pillars.push({
      id: "autonomy",
      icon: "🛡",
      label: "Autonomia i stan",
      status: "warn",
      summary: "Włączono blokadę On-Device (tylko lokalnie), ale brak lokalnego modelu.",
      hint: "Włącz WebLLM offline albo uruchom naprawę ustawień.",
      fixId: "enable_webllm",
      fixLabel: "Włącz model offline (0 zł)",
    });
  } else {
    pillars.push({
      id: "autonomy",
      icon: "🛡",
      label: "Autonomia i stan",
      status: "ok",
      summary: s.onDeviceOnly ? "Tryb 100% prywatny (offline)" : "Auto-Failover i samonaprawa aktywne",
    });
  }

  const readyCount = pillars.filter((p) => p.status === "ok").length;
  const totalCount = pillars.length;
  const overall: ReadinessSnapshot["overall"] =
    pillars[0].status === "missing"
      ? "needs_setup"
      : readyCount === totalCount
        ? "ready"
        : "partial";

  const headline =
    overall === "ready"
      ? "Wszystko gotowe — możesz rozmawiać i pisać bez przeszkód."
      : overall === "needs_setup"
        ? "Podłącz jeden mózg AI poniżej (albo kliknij Autokonfigurację) — zajmie to 5 sekund."
        : `Gotowe ${readyCount}/${totalCount} filarów — resztę możesz naprawić jednym kliknięciem.`;

  return { overall, readyCount, totalCount, headline, pillars };
}

export interface ConnectAnythingResult {
  ok: boolean;
  kind: "colab" | "ubuntu" | "api_key" | "ollama" | "live_voice" | "unknown";
  message: string;
}

/**
 * Jedno uniwersalne pole wejściowe: użytkownik może wkleić DOWOLNĄ rzecz
 * (klucz API dowolnego dostawcy, link `jarvis-colab://...`, link QR `jarvis-ubuntu://...`,
 * adres Ollamy lub kod JARVIS Live), a JARVIS sam rozpozna format, przetestuje i podłączy.
 */
export async function connectAnything(rawInput: string): Promise<ConnectAnythingResult> {
  const input = String(rawInput || "").trim();
  if (!input) {
    return { ok: false, kind: "unknown", message: "Wklej klucz API, link z Google Colab (jarvis-colab://), kod Ubuntu QR (jarvis-ubuntu://) lub adres Ollamy." };
  }

  // 0) Link parowania Ubuntu QR (jarvis-ubuntu://pair?...)
  if (/jarvis-ubuntu:\/\//i.test(input)) {
    const { applyUbuntuPairUri } = await import("./ubuntuQrPair");
    const res = await applyUbuntuPairUri(input);
    return { ok: res.ok, kind: "ubuntu", message: res.message };
  }

  // 1) Link parowania Google Colab GPU (jarvis-colab://... lub jarvis://colab?...)
  const colabUrl = extractColabPairingUrl(input);
  if (colabUrl) {
    const res = await connectColabFromInput(colabUrl);
    return { ok: res.ok, kind: "colab", message: res.message };
  }

  // 2) Kod parowania JARVIS Live Voice (:3230#token=... lub jarvis-live://)
  if ((/:3230\b|#token=/i.test(input) && /^https?:\/\//i.test(input)) || /^jarvis-live:\/\//i.test(input)) {
    const parsed = parseLivePairingInput(input);
    if (parsed.url) {
      store.setSettings({
        liveVoiceUrl: parsed.url,
        ...(parsed.token ? { liveVoiceToken: parsed.token } : {}),
      });
      const probe = await probeJarvisLiveHealth(parsed.url, 2500, parsed.token || store.settings.liveVoiceToken || "");
      return {
        ok: probe.ok,
        kind: "live_voice",
        message: probe.ok
          ? `✅ Połączono z serwerem JARVIS Live (${parsed.url}).`
          : `⚠ Zapisano adres JARVIS Live (${parsed.url}), ale serwer jeszcze nie odpowiada.`,
      };
    }
  }

  // 3) Lokalny serwer Ollama (http://...:11434 lub tekst zaczynający się od http://)
  if (/^https?:\/\//i.test(input) && (/:11434\b/i.test(input) || /ollama/i.test(input))) {
    const normalized = normalizeOllamaUrl(input);
    const det = await detectOllama(normalized);
    if (det.ok) {
      const best = pickLocalModel(det.models);
      store.setSettings({
        ollamaUrl: det.url,
        provider: "ollama",
        ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best, model: best } : {}),
      });
      return {
        ok: true,
        kind: "ollama",
        message: `✅ Połączono z lokalną Ollamą (${det.models.length} modeli${best ? `, aktywny: ${best}` : ""}).`,
      };
    }
    return {
      ok: false,
      kind: "ollama",
      message: `Nie udało się połączyć z Ollamą pod ${normalized} — upewnij się, że działa "ollama serve".`,
    };
  }

  // 4) Dowolny klucz API (Gemini, Groq, Claude, OpenAI, OpenRouter, DeepSeek, Mistral, xAI, Nvidia, Cerebras)
  try {
    const { connectService, mergeProviderKey } = await import("./autocore/discovery");
    const conn = await connectService(input);
    if (conn.ok && conn.provider) {
      const testRes = await testProvider(conn.provider, input);
      if (store.settings.provider === "modal" && !isColabConfigured()) {
        store.setSettings({ provider: "auto", model: "auto" });
      }
      return {
        ok: testRes.startsWith("✅") || conn.ok,
        kind: "api_key",
        message: testRes.startsWith("✅")
          ? `${testRes} (${PROVIDERS[conn.provider].label} gotowy!)`
          : conn.message || testRes,
      };
    }
    const prov = detectProvider(input);
    if (prov) {
      const { merged } = mergeProviderKey(store.settings.keys[prov] || "", input);
      store.setSettings({
        keys: { ...store.settings.keys, [prov]: merged },
        ...(hasUsableBrain() ? {} : { provider: "auto", model: "auto" }),
      });
      const testRes = await testProvider(prov, input);
      return {
        ok: testRes.startsWith("✅"),
        kind: "api_key",
        message: testRes,
      };
    }
  } catch {
    /* fallback poniżej */
  }

  return {
    ok: false,
    kind: "unknown",
    message:
      "Nie rozpoznaję tego tekstu — wklej pełny klucz API (np. AIza…, gsk_…, sk-…), link jarvis-colab://… albo adres Ollamy http://127.0.0.1:11434.",
  };
}

export interface AutoSetupResult {
  ok: boolean;
  actions: string[];
  summary: string;
  readiness: ReadinessSnapshot;
}

/**
 * 1-klik pełna autokonfiguracja „Zero Utknąć”:
 * sprawdza lokalną Ollamę, JARVIS Live, zdrowie Colaba, włącza niezawodny głos PL i lokalny Whisper,
 * czyści martwe ścieżki i doprowadza aplikację do stanu gotowego do pracy.
 */
export async function runAutonomousZeroFrictionSetup(opts: {
  allowWebllmFallback?: boolean;
  tryClipboardColab?: boolean;
} = {}): Promise<AutoSetupResult> {
  const actions: string[] = [];
  const s = store.settings;
  const bridge = desktop();

  // 1) Sprawdź aktywny Google Colab — jeśli wygasł, nie blokuj użytkownika (przełącz miękko na Auto, jeśli ma inny mózg)
  if (isColabConfigured(s)) {
    const colabSt = await checkActiveColabHealth(3500);
    if (colabSt.state === "online") {
      actions.push(`🟢 Google Colab GPU aktywny (${colabSt.gpu || "GPU"} · ${shortModelLabel(colabSt.model)})`);
    } else if (hasAnyCloudKey() || s.ollamaUrl?.trim()) {
      store.setSettings({ provider: "auto", model: "auto" });
      actions.push("🔄 Wygasła sesja Colab — przełączono tymczasowo na działający tryb Auto (bez utraty ustawień)");
    }
  } else if (opts.tryClipboardColab) {
    const clip = await connectColabFromClipboard().catch(() => ({ ok: false, message: "" }));
    if (clip.ok) actions.push(`🚀 ${clip.message}`);
  }

  // 2) Na Ubuntu / Desktop / localhost: wykryj i (na Electronie) uruchom lokalną Ollamę jeśli brak
  if (!store.settings.ollamaUrl?.trim() && (isDesktop() || isLocalhostPage())) {
    try {
      if (bridge?.ensureLocalOllama) {
        const res = await bridge.ensureLocalOllama("http://127.0.0.1:11434");
        if (res.ok) {
          const det = await detectOllama("http://127.0.0.1:11434");
          if (det.ok) {
            const best = pickLocalModel(det.models);
            store.setSettings({
              ollamaUrl: det.url,
              ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
            });
            actions.push(`🦙 Wykryto lokalną Ollamę (${det.models.length} modeli${best ? `, wybrano ${best}` : ""})`);
          }
        }
      } else {
        const det = await detectOllama("http://127.0.0.1:11434");
        if (det.ok) {
          const best = pickLocalModel(det.models);
          store.setSettings({
            ollamaUrl: det.url,
            ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
          });
          actions.push(`🦙 Wykryto lokalną Ollamę (${det.models.length} modeli${best ? `, wybrano ${best}` : ""})`);
        }
      }
    } catch {
      /* brak lokalnej Ollamy — nic złego */
    }
  }

  // 3) Na Desktop / localhost: wykryj lub uruchom lokalny JARVIS Live Voice (:3230)
  if (!store.settings.liveVoiceUrl?.trim() && (isDesktop() || isLocalhostPage())) {
    try {
      if (bridge?.ensureLocalLive) {
        const liveRes = await bridge.ensureLocalLive("http://127.0.0.1:3230");
        if (liveRes.ok && liveRes.url) {
          store.setSettings({
            liveVoiceUrl: liveRes.url,
            ...(liveRes.token ? { liveVoiceToken: liveRes.token } : {}),
          });
          actions.push("⚡ Uruchomiono lokalny silnik JARVIS Live Voice (:3230)");
        }
      } else {
        const probe = await probeJarvisLiveHealth("http://127.0.0.1:3230", 1200, store.settings.liveVoiceToken || "");
        if (probe.ok) {
          store.setSettings({ liveVoiceUrl: "http://127.0.0.1:3230" });
          actions.push("⚡ Wykryto działający serwer JARVIS Live Voice (:3230)");
        }
      }
    } catch {
      /* opcjonalne */
    }
  }

  // 4) Napraw głos TTS, jeśli wskazuje na silnik premium bez klucza lub był wyłączony
  const curAfter = store.settings;
  if (isMissingPremiumVoiceKey(curAfter)) {
    store.setSettings({ voiceMode: "system", voiceFallbackPolicy: "system", speak: true });
    actions.push("🔊 Przełączono głos na niezawodny polski głos systemowy");
  } else if (!curAfter.speak) {
    store.setSettings({ speak: true });
    actions.push("🔊 Włączono czytanie odpowiedzi na głos");
  }

  // 5) Zapewnij działające rozpoznawanie mowy (STT): gdy brak Groq i brak Web Speech / jesteśmy w APK/Desktop → włącz darmowy lokalny Whisper
  const needsRecorded = safeUsesRecordedStt();
  if (!primaryKey("groq") && !store.settings.localStt && (needsRecorded || !safeIsSpeechSupported())) {
    store.setSettings({ localStt: true });
    actions.push("🎙 Włączono darmowe rozpoznawanie mowy w urządzeniu (Whisper offline)");
  }

  // 6) Szybka samonaprawa (czyści martwe obwody i błędne ID modeli)
  const repair = await runAutonomousSelfRepair({ level: "quick" }).catch(() => null);
  if (repair && repair.steps.length > 0) {
    actions.push(`🩹 Samonaprawa: ${repair.steps[0]}`);
  }

  // 7) Opcjonalny start 0 zł całkowicie offline (WebLLM) jeśli nadal brak żadnego mózgu
  if (!hasUsableBrain() && opts.allowWebllmFallback) {
    store.setSettings({ webllmEnabled: true, provider: "webllm", model: store.settings.webllmModel || "auto" });
    actions.push("📱 Włączono lokalny model WebLLM (0 zł, bez klucza i bez internetu)");
  }

  const readiness = inspectJarvisReadiness();
  const summary =
    actions.length > 0
      ? `✅ Autokonfiguracja gotowa (${readiness.readyCount}/${readiness.totalCount}): ${actions.join(" · ")}`
      : readiness.overall === "ready"
        ? "✅ Wszystko jest już optymalnie skonfigurowane!"
        : `ℹ ${readiness.headline}`;

  return {
    ok: readiness.overall !== "needs_setup",
    actions,
    summary,
    readiness,
  };
}

/** Wykonaj konkretną 1-klik akcję naprawczą z paska gotowości. */
export async function executeReadinessFix(fixId: ReadinessFixId): Promise<{ ok: boolean; message: string }> {
  switch (fixId) {
    case "auto_setup": {
      const r = await runAutonomousZeroFrictionSetup({ tryClipboardColab: false });
      return { ok: r.ok, message: r.summary };
    }
    case "connect_colab": {
      const r = await connectColabFromClipboard();
      return { ok: r.ok, message: r.ok ? `🚀 ${r.message}` : r.message };
    }
    case "enable_local_stt": {
      store.setSettings({ localStt: true });
      return { ok: true, message: "🎙 Włączono darmowy lokalny Whisper w urządzeniu — możesz już mówić!" };
    }
    case "request_mic": {
      const granted = await ensureMicPermission();
      return {
        ok: granted,
        message: granted
          ? "🎙 Mikrofon odblokowany i gotowy."
          : "⚠ Brak zgody na mikrofon — zezwól w ustawieniach przeglądarki lub Androida.",
      };
    }
    case "fix_voice": {
      store.setSettings({ voiceMode: "system", voiceFallbackPolicy: "system", speak: true });
      return { ok: true, message: "🔊 Włączono niezawodny polski głos systemowy." };
    }
    case "enable_webllm": {
      store.setSettings({ webllmEnabled: true, provider: "webllm", model: store.settings.webllmModel || "auto" });
      return { ok: true, message: "📱 Włączono lokalny tryb WebLLM (0 zł, bez klucza API)." };
    }
    case "self_repair": {
      const rep = await runAutonomousSelfRepair({ level: "full" });
      return { ok: rep.ok, message: rep.summary };
    }
    case "open_keys":
      return { ok: true, message: "Wklej dowolny klucz API lub link Google Colab w polu Szybkiego Połączenia." };
  }
}

let silentBootRan = false;

/**
 * Cichy, nieinwazyjny przegląd przy starcie aplikacji (raz na sesję):
 * - na Desktopie/localhost wykrywa uruchomioną lokalną Ollamę (jeśli nieustawiona),
 * - sprawdza zdrowie zapisanego Colaba (żeby pigułka od razu pokazywała prawdę),
 * - naprawia wyraźnie zepsuty tryb TTS bez klucza.
 * Nigdy nie otwiera okienek ani nie przerywa pracy użytkownika.
 */
export async function runSilentBootAutoHeal(): Promise<void> {
  if (silentBootRan) return;
  silentBootRan = true;

  try {
    const s = store.settings;

    // 1) Napraw martwy głos TTS (wybrany silnik premium bez klucza → systemowy polski)
    if (isMissingPremiumVoiceKey(s)) {
      store.setSettings({ voiceMode: "system", voiceFallbackPolicy: "system" });
    }

    // 2) Jeśli Colab jest skonfigurowany — zweryfikuj go cicho w tle
    if (isColabConfigured(s)) {
      await checkActiveColabHealth(3500).catch(() => {});
    }

    // 3) Wyłącznie na natywnym Desktopie (Electron Ubuntu/Windows) — ciche autowykrywanie lokalnej Ollamy,
    // bez strzelania po 127.0.0.1 na zdalnych stronach HTTPS (zero błędów CORS/mixed-content).
    if (isDesktop() && !store.settings.ollamaUrl?.trim()) {
      const det = await detectOllama("http://127.0.0.1:11434").catch(() => null);
      if (det?.ok) {
        const best = pickLocalModel(det.models);
        store.setSettings({
          ollamaUrl: det.url,
          ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
        });
      }
    }
  } catch {
    /* cichy boot nigdy nie rzuca wyjątków */
  }
}

/** Tylko dla testów jednostkowych. */
export function _resetSilentBootForTest(): void {
  silentBootRan = false;
}
