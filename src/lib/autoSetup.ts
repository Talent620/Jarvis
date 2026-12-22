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
import { askJarvis, hasUsableBrain, testProvider } from "./brain";
import { isTavilyKey, primaryKey } from "./keys";
import { detectProvider, hasModalEndpoint, PROVIDERS } from "./providers/registry";
import { clearOllamaEmpty, markOllamaEmpty } from "./providers/ollama";
import { isFreeProvider } from "./freeMode";
import { resetHealth } from "./autocore/health";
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
import { isCredentialVaultHydrated } from "./credentialVault";
import { getCloudGpuWakePolicy, isCloudGpuAutoWakeAllowed } from "./modalControl";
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

function hasAnyCloudKey(s = store.settings): boolean {
  const keys = s.keys || {};
  for (const k of Object.keys(keys)) {
    if (k === "modal" || k === "ollama" || k === "webllm") continue;
    if (String((keys as Record<string, string>)[k] || "").trim()) return true;
  }
  return false;
}

function hasAnyFreeBrain(s = store.settings): boolean {
  if (s.ollamaUrl?.trim() || s.webllmEnabled) return true;
  if (s.zeroKeyCloudEnabled && !s.onDeviceOnly) return true;
  const keys = s.keys || {};
  for (const k of Object.keys(keys)) {
    if (isFreeProvider(k as ProviderId) && String((keys as Record<string, string>)[k] || "").trim()) {
      return true;
    }
  }
  return false;
}

function isProviderConfiguredNow(provider: string, s = store.settings): boolean {
  if (!provider || provider === "auto") return hasUsableBrain(s);
  if (provider === "ollama") return Boolean(s.ollamaUrl?.trim());
  if (provider === "webllm") return Boolean(s.webllmEnabled);
  if (provider === "modal") return Boolean(s.keys?.modal?.trim() && hasModalEndpoint(s));
  if (provider === "openrouter" && s.zeroKeyCloudEnabled && !s.onDeviceOnly) return true;
  return Boolean(String((s.keys as Record<string, string> | undefined)?.[provider] || "").trim());
}

/**
 * Pure: oczyszcza surowy wklejony tekst konfiguracyjny (zdejmuje `export KEY=`, `Bearer `,
 * cudzysłowy, białe znaki, dokleja `http://` dla gołego `127.0.0.1:11434` / `localhost:3230`).
 */
export function extractCleanConnectInput(raw: string): string {
  let s = String(raw || "").trim();
  if (!s) return "";
  // Link parowania ma priorytet (nawet jeśli otoczony tekstem)
  const colab = extractColabPairingUrl(s);
  if (colab) return colab;
  const ubMatch = s.match(/(jarvis-ubuntu:\/\/[^\s"'<>]+)/i);
  if (ubMatch) return ubMatch[1].trim();
  const liveMatch = s.match(/(jarvis-live:\/\/[^\s"'<>]+)/i);
  if (liveMatch) return liveMatch[1].trim();
  // Zdejmij prefiksy zmiennych środowiskowych / nagłówków Authorization
  s = s.replace(/^(?:export\s+)?[A-Z0-9_]{3,40}\s*=\s*/i, "");
  s = s.replace(/^(?:authorization\s*:\s*)?bearer\s+/i, "");
  s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
  // Goły host:port dla Ollamy lub JARVIS Live (np. 127.0.0.1:11434 lub localhost:3230)
  if (/^(?:127\.0\.0\.1|localhost|(?:\d{1,3}\.){3}\d{1,3}):(?:11434|3230)\b/i.test(s)) {
    return `http://${s}`;
  }
  return s;
}

/**
 * Pure: szybki detektor do pola czatu — sprawdza, czy użytkownik wkleił klucz API, link Colab/Ubuntu
 * lub adres lokalnej Ollamy zamiast zwykłego pytania (by połączyć bez wysyłania klucza do LLM!).
 */
export function looksLikeConnectInput(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 4000) return false;
  if (trimmed.startsWith("{") && trimmed.endsWith("}") && /"refresh_token"|"client_id"|"quota_project_id"/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith("{") && trimmed.endsWith("}") && /"username"\s*:/i.test(trimmed) && /"key"\s*:/i.test(trimmed)) {
    return true;
  }
  if (
    /^(?:export\s+)?(?:GEMINI_API_KEYS?|OPENROUTER_API_KEY|JARVIS_OPENROUTER_KEY|GROQ_API_KEY|CEREBRAS_API_KEY|MISTRAL_API_KEY|ANTHROPIC_API_KEY|XAI_API_KEY|NVIDIA_API_KEY|KAGGLE_API_TOKEN|KAGGLE_KEY|KAGGLE_USERNAME|JARVIS_MODAL_URL|MODAL_API_KEY|OLLAMA_URL)\s*=\s*\S+/im.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (trimmed.length > 600) return false;
  if (extractColabPairingUrl(trimmed)) return true;
  if (/^jarvis-(?:ubuntu|live|modal):\/\//i.test(trimmed)) return true;
  if (/^https?:\/\/[^\s]*\.modal\.run(?:\/|\?|$)/i.test(trimmed)) return true;
  if (/^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost|(?:\d{1,3}\.){3}\d{1,3}):(?:11434|3230)(?:\/|\?|#|$)/i.test(trimmed)) {
    return true;
  }
  // Pojedynczy token bez spacji (lub z prefiksem KEY= / Bearer) pasujący do wzorca klucza API, Google ya29., Kaggle KGAT_ lub Modal jvllm_
  const cleaned = extractCleanConnectInput(trimmed);
  if (/\s/.test(cleaned)) return false;
  if (/^(?:jvllm_|KGAT_|ya29\.)[A-Za-z0-9_.-]{8,}$/i.test(cleaned)) return true;
  return Boolean(detectProvider(cleaned));
}

/**
 * Automatycznie usuwa pułapki konfiguracyjne blokujące odpowiedzi modeli:
 * - przypięty dostawca bez klucza / z wygasłym endpointem, gdy istnieje inny gotowy mózg → Auto,
 * - włączone `freeMode` blokujące JEDYNY skonfigurowany klucz płatny/Colab → wyłącza blokadę,
 * - opcjonalnie zdejmuje `onDeviceOnly`, jeśli użytkownik jawnie prosi o pełną autonomię i ma klucze chmury,
 * - resetuje przeterminowane cooldowny / bezpieczniki zdrowia AutoCore.
 */
export function unblockConfigurationTraps(opts: { respectOnDevicePrivacy?: boolean } = {}): string[] {
  const fixes: string[] = [];
  const s = store.settings;
  const hasBuiltIn = Boolean(s.zeroKeyCloudEnabled && !s.onDeviceOnly);

  // 1) Przypięty dostawca bez klucza/endpointu (np. rozłączony Colab lub kliknięty pusty dostawca)
  // Na Desktopie poczekaj na zakończenie asynchronicznej hydratacji `.env`, aby nie zbić `nvidia` -> `auto` w wyścigu startowym!
  const waitForVault = isDesktop() && !isCredentialVaultHydrated();
  if (!waitForVault && s.provider !== "auto" && !isProviderConfiguredNow(s.provider, s) && (hasAnyCloudKey(s) || hasBuiltIn || s.ollamaUrl?.trim() || s.webllmEnabled || isColabConfigured(s))) {
    store.setSettings({ provider: "auto", model: "auto" });
    fixes.push(`Odblokowano brakujący dostawca (${s.provider}) → tryb Auto`);
  }

  // 2) Tryb darmowy (freeMode) blokujący JEDYNY dostępny mózg użytkownika (np. tylko Claude/Colab)
  const after1 = store.settings;
  if (after1.freeMode && !hasAnyFreeBrain(after1) && (hasAnyCloudKey(after1) || isColabConfigured(after1))) {
    store.setSettings({ freeMode: false });
    fixes.push("Wyłączono blokadę trybu darmowego (kolidowała z Twoim jedynym kluczem/Colabem)");
  }

  // 3) Pułapka onDeviceOnly bez żadnego lokalnego modelu, gdy użytkownik ma klucze chmury (tylko przy jawnej naprawie!)
  const after2 = store.settings;
  if (!opts.respectOnDevicePrivacy && after2.onDeviceOnly && !after2.ollamaUrl?.trim() && !after2.webllmEnabled && (hasAnyCloudKey(after2) || Boolean(after2.zeroKeyCloudEnabled) || isColabConfigured(after2))) {
    store.setSettings({ onDeviceOnly: false });
    fixes.push("Zdjęto blokadę On-Device (brak modelu lokalnego, a masz aktywną chmurę/Colab)");
  }

  // 4) Reset zablokowanych bezpieczników / cooldownów AutoCore
  try {
    resetHealth();
  } catch {
    /* ignore */
  }

  return fixes;
}

export interface LiveBrainPingResult {
  ok: boolean;
  latencyMs: number;
  provider?: string;
  model?: string;
  fellBack?: boolean;
  message: string;
}

/**
 * 1-klik test żywej odpowiedzi aktywnego mózgu (przez pełny pipeline askJarvis z failoverem).
 * Daje użytkownikowi 100% dowodu, że model odpowiada i w jakim czasie.
 */
export async function pingActiveBrain(timeoutMs = 15_000): Promise<LiveBrainPingResult> {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const reply = await askJarvis(
      [{ role: "user", content: "Odpowiedz wyłącznie jednym słowem: OK." }],
      undefined,
      undefined,
      "Odpowiedz jednym słowem: OK.",
      undefined,
      { signal: ctrl.signal },
    );
    const latencyMs = Math.max(1, Date.now() - t0);
    const provLabel = reply.via ? (PROVIDERS[reply.via]?.label || reply.via) : "AI";
    const modLabel = shortModelLabel(reply.model);
    return {
      ok: Boolean(reply.text?.trim()),
      latencyMs,
      provider: reply.via,
      model: reply.model,
      fellBack: Boolean(reply.fellBack),
      message: `✅ Model odpowiedział w ${latencyMs} ms (${provLabel} · ${modLabel}${reply.fellBack ? " · zapas" : ""}).`,
    };
  } catch (e) {
    const latencyMs = Math.max(1, Date.now() - t0);
    return {
      ok: false,
      latencyMs,
      message: `⚠ Brak odpowiedzi (${latencyMs} ms): ${e instanceof Error ? e.message : String(e)}`,
    };
  } finally {
    clearTimeout(timer);
  }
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
    } else if (!hasAnyCloudKey(s) && s.zeroKeyCloudEnabled && !s.onDeviceOnly) {
      label = "⚡ Wbudowane AI JARVIS (bez kluczy)";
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
      summary: "Silnik AI nie jest jeszcze włączony.",
      hint: "Włącz wbudowane AI JARVIS jednym kliknięciem (bez kluczy) albo sparuj serwer GPU.",
      fixId: "auto_setup",
      fixLabel: "⚡ Włącz wbudowane AI (1 klik)",
    });
  }

  // 2) ROZMOWA I SŁUCH (STT / Mikrofon)
  const needsRecorded = safeUsesRecordedStt();
  const speechSupported = safeIsSpeechSupported();
  const hasGroq = Boolean(primaryKey("groq"));
  const hasGemini = Boolean(primaryKey("gemini"));
  const hasLocalStt = Boolean(s.localStt);
  const hasLiveServer = Boolean(s.liveVoiceUrl?.trim());
  const hasColabAsr = isColabConfigured(s) && colab.state !== "offline" && colab.voiceAsr !== false;
  if (hasLiveServer || hasColabAsr || hasGroq || hasGemini || hasLocalStt || (!needsRecorded && speechSupported)) {
    const modeDesc = hasLiveServer
      ? "JARVIS Live (:3230)"
      : hasColabAsr
        ? "Colab GPU Whisper PL (0 zł)"
        : hasGroq
          ? "Groq Whisper (szybki)"
          : hasGemini
            ? "Gemini Audio / Live PL (0 zł)"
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
  kind: "colab" | "modal" | "ubuntu" | "kaggle" | "api_key" | "ollama" | "live_voice" | "unknown";
  message: string;
}

/**
 * Jedno uniwersalne pole wejściowe: użytkownik może wkleić DOWOLNĄ rzecz
 * (klucz API dowolnego dostawcy, blok `.env`, token Google `token.json`/`ya29.`, Kaggle `KGAT_`/`kaggle.json`,
 * link `jarvis-colab://...`, link/URL Modal `jarvis-modal://` / `*.modal.run`,
 * link QR `jarvis-ubuntu://...`, adres Ollamy lub kod JARVIS Live), a JARVIS sam rozpozna format, przetestuje i podłączy.
 */
export async function connectAnything(rawInput: string): Promise<ConnectAnythingResult> {
  const rawTrim = String(rawInput || "").trim();

  // -1) Wklejony blok .env (wiele linii KEY=VAL z ~/.config/jarvis/.env)
  if (
    rawTrim &&
    /\r?\n/.test(rawTrim) &&
    /^(?:export\s+)?(?:GEMINI_API_KEYS?|OPENROUTER_API_KEY|JARVIS_OPENROUTER_KEY|GROQ_API_KEY|CEREBRAS_API_KEY|MISTRAL_API_KEY|ANTHROPIC_API_KEY|XAI_API_KEY|NVIDIA_API_KEY|KAGGLE_API_TOKEN|KAGGLE_KEY|KAGGLE_USERNAME|JARVIS_MODAL_URL|MODAL_API_KEY|OLLAMA_URL)\s*=\s*\S+/im.test(
      rawTrim,
    )
  ) {
    const envParsed: Record<string, string> = {};
    for (const line of rawTrim.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const m = t.match(/^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.+)$/);
      if (!m) continue;
      const k = m[1];
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1).trim();
      }
      if (v && !/^your[-_]|placeholder|changeme/i.test(v)) {
        envParsed[k] = v;
      }
    }
    const cur = store.settings;
    const nextKeys = { ...(cur.keys || {}) } as Record<string, string>;
    const importedLabels: string[] = [];
    const mapKey = (envNames: string[], keyField: string, label: string) => {
      for (const name of envNames) {
        if (envParsed[name]) {
          nextKeys[keyField] = envParsed[name];
          importedLabels.push(label);
          return;
        }
      }
    };
    mapKey(["GEMINI_API_KEYS", "GEMINI_API_KEY", "VITE_GEMINI_API_KEY"], "gemini", "Gemini");
    mapKey(["JARVIS_OPENROUTER_KEY", "OPENROUTER_API_KEY", "VITE_OPENROUTER_API_KEY"], "openrouter", "OpenRouter");
    mapKey(["GROQ_API_KEY", "VITE_GROQ_API_KEY"], "groq", "Groq");
    mapKey(["CEREBRAS_API_KEY", "VITE_CEREBRAS_API_KEY"], "cerebras", "Cerebras");
    mapKey(["MISTRAL_API_KEY", "VITE_MISTRAL_API_KEY"], "mistral", "Mistral");
    mapKey(["ANTHROPIC_API_KEY", "CLAUDE_API_KEY"], "anthropic", "Claude");
    mapKey(["XAI_API_KEY", "GROK_API_KEY"], "xai", "xAI");
    mapKey(["NVIDIA_API_KEY", "NGC_API_KEY"], "nvidia", "Nvidia");
    mapKey(["MODAL_API_KEY", "VLLM_API_KEY"], "modal", "Modal Key");

    const envPatch: Record<string, unknown> = {
      keys: nextKeys as typeof cur.keys,
      zeroKeyCloudEnabled: true,
    };
    if (envParsed.JARVIS_MODAL_URL || envParsed.MODAL_URL) {
      envPatch.modalUrl = envParsed.JARVIS_MODAL_URL || envParsed.MODAL_URL;
      importedLabels.push("Modal URL");
    }
    if (envParsed.OLLAMA_URL) {
      envPatch.ollamaUrl = normalizeOllamaUrl(envParsed.OLLAMA_URL);
      importedLabels.push("Ollama");
    }
    if (envParsed.KAGGLE_USERNAME) {
      envPatch.kaggleUsername = envParsed.KAGGLE_USERNAME;
    }
    if (importedLabels.length > 0 || envParsed.KAGGLE_API_TOKEN || envParsed.KAGGLE_KEY) {
      store.setSettings(envPatch as Partial<Settings>);
      if (envParsed.KAGGLE_API_TOKEN || envParsed.KAGGLE_KEY) {
        const kagTok = envParsed.KAGGLE_API_TOKEN || envParsed.KAGGLE_KEY;
        const { configureKaggleCredentials } = await import("./kaggleProvider");
        const kag = await configureKaggleCredentials(kagTok, {
          username: envParsed.KAGGLE_USERNAME || cur.kaggleUsername || "",
        });
        if (kag.ok) importedLabels.push("Kaggle T4×2");
      }
      unblockConfigurationTraps({ respectOnDevicePrivacy: false });
      return {
        ok: importedLabels.length > 0,
        kind: "api_key",
        message: `✅ Zaimportowano ${importedLabels.length} konfiguracje z .env: ${importedLabels.join(", ")}.`,
      };
    }
  }

  const input = extractCleanConnectInput(rawInput);
  if (!input) {
    return { ok: false, kind: "unknown", message: "Wklej klucz API, Kaggle (KGAT_.../kaggle.json), token Google, link z Google Colab (jarvis-colab://), Modal (*.modal.run), kod Ubuntu QR (jarvis-ubuntu://) lub blok .env." };
  }

  // 0) Link parowania Ubuntu QR (jarvis-ubuntu://pair?...)
  if (/jarvis-ubuntu:\/\//i.test(input)) {
    const { applyUbuntuPairUri } = await import("./ubuntuQrPair");
    const res = await applyUbuntuPairUri(input);
    return { ok: res.ok, kind: "ubuntu", message: res.message };
  }

  // 0.5) Wklejony token.json / application_default_credentials.json lub token Google ya29. dla Google Colab Auto-Start
  if (rawTrim.startsWith("{") && rawTrim.endsWith("}") && /"refresh_token"|"client_id"|"quota_project_id"/i.test(rawTrim)) {
    const { importGoogleTokenJsonToSettings, syncKeysFromGoogleAccount } = await import("./colabAutoLauncher");
    const imp = importGoogleTokenJsonToSettings(rawTrim);
    if (imp.ok) {
      store.setSettings({ zeroKeyCloudEnabled: true });
      unblockConfigurationTraps({ respectOnDevicePrivacy: false });
      void syncKeysFromGoogleAccount({ silent: true }).catch(() => null);
    }
    return { ok: imp.ok, kind: "colab", message: imp.message };
  }
  if (/^ya29\.[A-Za-z0-9_.-]{16,}$/.test(input)) {
    const { syncKeysFromGoogleAccount } = await import("./colabAutoLauncher");
    store.setSettings({
      colabOAuthAccessToken: input,
      colabAutoStart: true,
      zeroKeyCloudEnabled: true,
    });
    unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    void syncKeysFromGoogleAccount({ silent: true }).catch(() => null);
    return {
      ok: true,
      kind: "colab",
      message: "✅ Zapisano sesję Google (ya29.) i uruchomiono synchronizację Colab / Drive / darmowych modeli SOTA.",
    };
  }

  // 0.75) Kaggle API Token (KGAT_...) lub kaggle.json ({"username":"...","key":"..."})
  if (
    /^KGAT_[A-Za-z0-9_.-]{8,}$/i.test(input) ||
    (rawTrim.startsWith("{") && rawTrim.endsWith("}") && /"username"\s*:/i.test(rawTrim) && /"key"\s*:/i.test(rawTrim))
  ) {
    const { configureKaggleCredentials } = await import("./kaggleProvider");
    const payload = rawTrim.startsWith("{") ? rawTrim : input;
    const res = await configureKaggleCredentials(payload);
    if (res.ok) {
      store.setSettings({ zeroKeyCloudEnabled: true });
      unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    }
    return { ok: res.ok, kind: "kaggle", message: res.message };
  }

  // 1) Link parowania Google Colab GPU (jarvis-colab://... lub jarvis://colab?...)
  const colabUrl = extractColabPairingUrl(input);
  if (colabUrl) {
    const res = await connectColabFromInput(colabUrl);
    if (res.ok) unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    return { ok: res.ok, kind: "colab", message: res.message };
  }

  // 1.5) Link parowania lub stały adres Modal Serverless GPU (jarvis-modal://... lub https://...modal.run)
  if (/jarvis-modal:\/\//i.test(input) || /\.modal\.run\b/i.test(input)) {
    const { connectModalFromInput } = await import("./modalControl");
    const res = await connectModalFromInput(input);
    if (res.ok) unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    return { ok: res.ok, kind: "modal", message: res.message };
  }

  // 1.6) Sam klucz Modal (jvllm_...) — wklejony gdziekolwiek (czat, onboarding, popower, Ustawienia) automatycznie podpina wdrożony Modal 72B + Voice PL!
  if (/^jvllm_[A-Za-z0-9_.-]{8,}$/i.test(input)) {
    const { connectModalFromInput } = await import("./modalControl");
    const brainUrl =
      store.settings.modalUrl && /\.modal\.run/i.test(store.settings.modalUrl)
        ? store.settings.modalUrl
        : "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1";
    const voiceUrl =
      store.settings.modalVoiceUrl && /\.modal\.run/i.test(store.settings.modalVoiceUrl)
        ? store.settings.modalVoiceUrl
        : "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run";
    const uri = `jarvis-modal://pair?url=${encodeURIComponent(brainUrl)}&voice=${encodeURIComponent(voiceUrl)}&token=${encodeURIComponent(input)}&preset=qwen2.5-72b-awq`;
    const res = await connectModalFromInput(uri);
    if (res.ok) unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    return { ok: res.ok, kind: "modal", message: res.message };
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
      try { resetHealth(); } catch { /* ignore */ }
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

  // 3.5) Klucz Tavily (research w sieci: tvly-...)
  if (isTavilyKey(input)) {
    store.setSettings({ tavilyApiKey: input, webSearch: true });
    return {
      ok: true,
      kind: "api_key",
      message: "✅ Rozpoznano klucz Tavily — zapisano i włączono wyszukiwanie w sieci.",
    };
  }

  // 4) Dowolny klucz API (Gemini, Groq, Claude, OpenAI, OpenRouter, DeepSeek, Mistral, xAI, Nvidia, Cerebras)
  try {
    const { connectService, mergeProviderKey } = await import("./autocore/discovery");
    const conn = await connectService(input);
    if (conn.ok && conn.provider) {
      // Zdejmij ewentualne pułapki (onDeviceOnly / freeMode dla płatnego klucza / martwy dostawca), by klucz zadziałał OD RAZU!
      const unblockPatch: Partial<Settings> = {};
      if (store.settings.onDeviceOnly) unblockPatch.onDeviceOnly = false;
      if (store.settings.freeMode && !isFreeProvider(conn.provider)) unblockPatch.freeMode = false;
      if (store.settings.provider !== "auto" && !isProviderConfiguredNow(store.settings.provider)) {
        unblockPatch.provider = "auto";
        unblockPatch.model = "auto";
      }
      if (Object.keys(unblockPatch).length) store.setSettings(unblockPatch);
      try { resetHealth(); } catch { /* ignore */ }

      const testRes = await testProvider(conn.provider, input);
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
      const nextPatch: Partial<Settings> = {
        keys: { ...store.settings.keys, [prov]: merged },
      };
      if (store.settings.onDeviceOnly) nextPatch.onDeviceOnly = false;
      if (store.settings.freeMode && !isFreeProvider(prov)) nextPatch.freeMode = false;
      if (!hasUsableBrain() || (store.settings.provider !== "auto" && !isProviderConfiguredNow(store.settings.provider))) {
        nextPatch.provider = "auto";
        nextPatch.model = "auto";
      }
      store.setSettings(nextPatch);
      try { resetHealth(); } catch { /* ignore */ }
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
 * zdejmuje pułapki konfiguracyjne (martwy dostawca, blokada freeMode/onDeviceOnly, cooldowny),
 * sprawdza lokalną Ollamę, JARVIS Live, zdrowie Colaba, włącza niezawodny głos PL i lokalny Whisper
 * i doprowadza aplikację do stanu, w którym model ZAWSZE odpowiada.
 */
export async function runAutonomousZeroFrictionSetup(opts: {
  allowWebllmFallback?: boolean;
  tryClipboardColab?: boolean;
} = {}): Promise<AutoSetupResult> {
  const actions: string[] = [];
  const s = store.settings;
  const bridge = desktop();

  // 0) Natychmiast usuń pułapki blokujące odpowiedzi (martwy przypięty dostawca, kolidujący freeMode/onDeviceOnly, cooldowny)
  const trapFixes = unblockConfigurationTraps({ respectOnDevicePrivacy: false });
  for (const tf of trapFixes) actions.push(`🔓 ${tf}`);

  // 1) Sprawdź aktywny Google Colab — jeśli wygasł, nie blokuj użytkownika (przełącz miękko na Auto, jeśli ma inny mózg)
  if (isColabConfigured(store.settings)) {
    const colabSt = await checkActiveColabHealth(3500);
    if (colabSt.state === "online") {
      actions.push(`🟢 Google Colab GPU aktywny (${colabSt.gpu || "GPU"} · ${shortModelLabel(colabSt.model)})`);
    } else if (hasAnyCloudKey() || store.settings.ollamaUrl?.trim()) {
      store.setSettings({ provider: "auto", model: "auto" });
      actions.push("🔄 Wygasła sesja Colab — przełączono automatycznie na działający tryb Auto");
    }
  } else if (opts.tryClipboardColab) {
    const clip = await connectColabFromClipboard().catch(() => ({ ok: false, message: "" }));
    if (clip.ok) actions.push(`🚀 ${clip.message}`);
  }

  // 2) Na Ubuntu / Desktop / localhost: wykryj lokalną Ollamę — ale NIGDY nie podpinaj pustej Ollamy (0 modeli),
  // a jeśli była wcześniej zapisana pusta Ollama obok działającej chmury, odłącz ją automatycznie!
  if (store.settings.ollamaUrl?.trim() && !store.settings.onDeviceOnly && store.settings.provider !== "ollama" && (hasAnyCloudKey() || Boolean(store.settings.zeroKeyCloudEnabled))) {
    try {
      const existingDet = await detectOllama(store.settings.ollamaUrl);
      if (existingDet.ok && existingDet.models.length === 0) {
        markOllamaEmpty(existingDet.url);
        store.setSettings({ ollamaUrl: "", localFirstSimple: false });
        actions.push("🦙 Lokalna Ollama ma 0 pobranych modeli — odłączono pustą Ollamę i włączono bezpośrednią chmurę");
      } else if (existingDet.ok && existingDet.models.length > 0) {
        clearOllamaEmpty(existingDet.url);
      }
    } catch {
      /* opcjonalne */
    }
  } else if (!store.settings.ollamaUrl?.trim() && (isDesktop() || isLocalhostPage())) {
    try {
      if (bridge?.ensureLocalOllama) {
        const res = await bridge.ensureLocalOllama("http://127.0.0.1:11434");
        if (res.ok) {
          const det = await detectOllama("http://127.0.0.1:11434");
          if (det.ok && det.models.length > 0) {
            clearOllamaEmpty(det.url);
            const best = pickLocalModel(det.models);
            store.setSettings({
              ollamaUrl: det.url,
              ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
            });
            actions.push(`🦙 Wykryto lokalną Ollamę (${det.models.length} modeli${best ? `, wybrano ${best}` : ""})`);
          } else if (det.ok) {
            markOllamaEmpty(det.url);
          }
        }
      } else {
        const det = await detectOllama("http://127.0.0.1:11434");
        if (det.ok && det.models.length > 0) {
          clearOllamaEmpty(det.url);
          const best = pickLocalModel(det.models);
          store.setSettings({
            ollamaUrl: det.url,
            ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
          });
          actions.push(`🦙 Wykryto lokalną Ollamę (${det.models.length} modeli${best ? `, wybrano ${best}` : ""})`);
        } else if (det.ok) {
          markOllamaEmpty(det.url);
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

  // 6) Opcjonalny start 0 zł całkowicie offline (WebLLM), gdy jawnie zażądano przed samonaprawą
  if (!hasUsableBrain() && opts.allowWebllmFallback) {
    store.setSettings({ webllmEnabled: true, provider: "webllm", model: store.settings.webllmModel || "auto" });
    actions.push("📱 Włączono lokalny model WebLLM (0 zł, bez klucza i bez internetu)");
  }

  // 7) Szybka samonaprawa (czyści martwe obwody, błędne ID modeli i włącza Wbudowane AI gdy online)
  const repair = await runAutonomousSelfRepair({ level: "quick" }).catch(() => null);
  if (repair && repair.steps.length > 0) {
    actions.push(`🩹 Samonaprawa: ${repair.steps[0]}`);
  }

  if (!hasUsableBrain() && !store.settings.onDeviceOnly && (typeof navigator === "undefined" || navigator.onLine !== false)) {
    store.setSettings({ provider: "auto", model: "auto", zeroKeyCloudEnabled: true });
    actions.push("⚡ Włączono wbudowane AI JARVIS (bez kluczy · 0 zł)");
  }

  void s;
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
 * - naprawia wyraźnie zepsuty tryb TTS bez klucza,
 * - zdejmuje pułapkę martwego przypiętego dostawcy / kolidującego freeMode (zachowując prywatność onDeviceOnly),
 * - sprawdza zdrowie zapisanego Colaba i jeśli wygasł, automatycznie przełącza na zapasowy tryb Auto,
 * - na Desktopie wykrywa uruchomioną lokalną Ollamę (jeśli nieustawiona).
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

    // 2) Odblokuj martwego przypiętego dostawcę lub freeMode kolidujący z jedynym kluczem (Z POSZANOWANIEM onDeviceOnly!)
    unblockConfigurationTraps({ respectOnDevicePrivacy: true });

    // 3) Jeśli Colab jest skonfigurowany — zweryfikuj go cicho w tle (2 próby z krótkim odstępem,
    // żeby wybudzający się telefon/tunel Cloudflare nie porzucał aktywnej sesji GPU!).
    if (isColabConfigured(store.settings)) {
      let st = await checkActiveColabHealth(5500, { silent: true }).catch(() => null);
      if (st && st.state === "offline") {
        await new Promise((r) => setTimeout(r, 600));
        st = await checkActiveColabHealth(5500).catch(() => null);
      }
      if (
        st &&
        st.state === "offline" &&
        store.settings.provider === "modal" &&
        !store.settings.onDeviceOnly &&
        (hasAnyCloudKey() || store.settings.ollamaUrl?.trim())
      ) {
        store.setSettings({ provider: "auto", model: "auto" });
      }
    }

    // 4) Wyłącznie na natywnym Desktopie (Electron Ubuntu/Windows) — ciche autowykrywanie lokalnej Ollamy
    // (wyłącznie gdy ma realnie pobrane modele!) oraz czyszczenie wcześniej podpiętej pustej Ollamy.
    if (isDesktop()) {
      if (store.settings.ollamaUrl?.trim() && !store.settings.onDeviceOnly && store.settings.provider !== "ollama" && (hasAnyCloudKey() || Boolean(store.settings.zeroKeyCloudEnabled))) {
        const det = await detectOllama(store.settings.ollamaUrl).catch(() => null);
        if (det?.ok && det.models.length === 0) {
          markOllamaEmpty(det.url);
          store.setSettings({ ollamaUrl: "", localFirstSimple: false });
        } else if (det?.ok && det.models.length > 0) {
          clearOllamaEmpty(det.url);
        }
      } else if (!store.settings.ollamaUrl?.trim()) {
        const det = await detectOllama("http://127.0.0.1:11434").catch(() => null);
        if (det?.ok && det.models.length > 0) {
          clearOllamaEmpty(det.url);
          const best = pickLocalModel(det.models);
          store.setSettings({
            ollamaUrl: det.url,
            ...(best ? { ollamaModelSimple: best, ollamaModelComplex: best } : {}),
          });
        } else if (det?.ok) {
          markOllamaEmpty(det.url);
        }
      }
    }
  } catch {
    /* cichy boot nigdy nie rzuca wyjątków */
  }
}

export interface OneClickModelSelectionResult {
  ok: boolean;
  chosenLabel: string;
  chosenProvider: "auto" | ProviderId;
  chosenModel: string;
  workingCount: number;
  brokenCount: number;
  summary: string;
}

/**
 * 1-KLIK AUTONOMICZNE USTAWIENIE NAJLEPSZEGO DZIAŁAJĄCEGO MODELU + SPRAWDZENIE STANU:
 * - naprawia zablokowane ustawienia (głos, mikrofon/Whisper, onDeviceOnly),
 * - na żywo sprawdza WSZYSTKIE podłączone serwery i klucze (Modal GPU, Colab, Gemini, Groq, OpenRouter, Claude, Ollama),
 * - wybiera i ustawia najmocniejszy REALNIE DZIAŁAJĄCY mózg (z pominięciem zepsutych kluczy!).
 */
export async function selectBestWorkingBrainOneClick(): Promise<OneClickModelSelectionResult> {
  // 1) Odblokuj głos i oczywiste pułapki konfiguracyjne
  if (!store.settings.speak || isMissingPremiumVoiceKey(store.settings)) {
    store.setSettings({ speak: true, voiceMode: "system", voiceFallbackPolicy: "system" });
  }
  if (store.settings.onDeviceOnly && !store.settings.ollamaUrl?.trim() && !store.settings.webllmEnabled) {
    store.setSettings({ onDeviceOnly: false });
  }
  try {
    resetHealth();
  } catch {
    /* ignore */
  }

  // 2) Pełna żywa sonda wszystkich skonfigurowanych silników (w tym realny test kluczy chmurowych!)
  const { probeAllConfiguredModelsLive } = await import("./liveModelStatus");
  const snap = await probeAllConfiguredModelsLive(4500, { deepCloudCheck: true });

  const items = snap.items.filter((x) => x.kind !== "live");
  const working = items.filter((x) => x.state === "online" || x.state === "sleeping");
  const broken = items.filter((x) => x.state === "error" || x.state === "offline");

  // Priorytet wyboru najlepszego działającego mózgu:
  // 1) Modal GPU (online lub śpiący na $0 z poprawnym kluczem)
  // 2) Google Colab GPU (online)
  // 3) Zweryfikowany klucz chmurowy wg rangi jakości
  // 4) Lokalna Ollama (online)
  // 5) WebLLM (ready)
  const modalItem = working.find((x) => x.kind === "modal");
  const colabItem = working.find((x) => x.kind === "colab" && x.state === "online");
  const CLOUD_ORDER: ProviderId[] = [
    "anthropic",
    "gemini",
    "groq",
    "cerebras",
    "openrouter",
    "mistral",
    "nvidia",
    "together",
    "cohere",
    "github",
  ];
  const cloudWinner = CLOUD_ORDER
    .map((pid) => working.find((x) => x.kind === "cloud" && x.id !== "builtin:zero-key" && x.provider === pid))
    .find(Boolean);
  const builtInItem = working.find((x) => x.id === "builtin:zero-key");
  const ollamaItem = working.find((x) => x.kind === "ollama" && x.state === "online");
  const webllmItem = items.find((x) => x.kind === "webllm");

  const gpuPolicy = getCloudGpuWakePolicy(store.settings);
  const preferRunningOrCloudOverSleepingGpu = gpuPolicy !== "auto";
  const onlineModalItem = modalItem && modalItem.state === "online" ? modalItem : undefined;
  const sleepingModalItem = modalItem && modalItem.state === "sleeping" ? modalItem : undefined;

  if (onlineModalItem || (!preferRunningOrCloudOverSleepingGpu && sleepingModalItem)) {
    const chosenModal = onlineModalItem || sleepingModalItem!;
    const modelId =
      chosenModal.modelId ||
      (store.settings.provider === "modal" && store.settings.model && store.settings.model !== "auto"
        ? store.settings.model
        : "Qwen/Qwen2.5-72B-Instruct-AWQ");
    store.setSettings({ provider: "modal", model: modelId, freeMode: false, onDeviceOnly: false });
    if (chosenModal.state === "sleeping" && isCloudGpuAutoWakeAllowed("readiness", store.settings)) {
      const { startModalWakeInBackground } = await import("./modalControl");
      void startModalWakeInBackground();
    }
    return {
      ok: true,
      chosenLabel: `⚡ Modal GPU (${shortModelLabel(modelId)})`,
      chosenProvider: "modal",
      chosenModel: modelId,
      workingCount: working.length,
      brokenCount: broken.length,
      summary: `✅ Aktywowano najmocniejszy mózg: ⚡ Modal GPU (${shortModelLabel(modelId)})${chosenModal.state === "sleeping" ? " — budzę serwer w tle (możesz wyjść z ustawień)" : ` · ${chosenModal.latencyMs} ms`}. Działa: ${working.length}/${items.length}.`,
    };
  }

  if (colabItem) {
    const colabSt = getColabStatus();
    const modelId =
      colabItem.modelId ||
      colabSt.model ||
      (store.settings.provider === "modal" && store.settings.model && store.settings.model !== "auto"
        ? store.settings.model
        : "auto");
    store.setSettings({ provider: "modal", model: modelId, freeMode: false, onDeviceOnly: false });
    return {
      ok: true,
      chosenLabel: `🚀 ${colabItem.label} (${shortModelLabel(modelId)})`,
      chosenProvider: "modal",
      chosenModel: modelId,
      workingCount: working.length,
      brokenCount: broken.length,
      summary: `✅ Aktywowano działający mózg: 🚀 ${colabItem.label} (${shortModelLabel(modelId)}). Działa: ${working.length}/${items.length}.`,
    };
  }

  if (cloudWinner && cloudWinner.provider) {
    const meta = PROVIDERS[cloudWinner.provider];
    const modelId = meta?.defaultModel || "auto";
    store.setSettings({
      provider: cloudWinner.provider,
      model: modelId,
      onDeviceOnly: false,
      ...(isFreeProvider(cloudWinner.provider) ? {} : { freeMode: false }),
    });
    const brokenHint = broken.length
      ? ` (pominięto niedziałające: ${broken.map((b) => b.label).join(", ")})`
      : "";
    return {
      ok: true,
      chosenLabel: `☁ ${cloudWinner.label} (${shortModelLabel(modelId)})`,
      chosenProvider: cloudWinner.provider,
      chosenModel: modelId,
      workingCount: working.length,
      brokenCount: broken.length,
      summary: `✅ Aktywowano działający mózg: ${cloudWinner.label} (${shortModelLabel(modelId)})${cloudWinner.latencyMs ? ` · ${cloudWinner.latencyMs} ms` : ""}${brokenHint}.`,
    };
  }

  if (ollamaItem) {
    const modelId = store.settings.ollamaModelComplex || store.settings.ollamaModelSimple || "auto";
    store.setSettings({ provider: "ollama", model: modelId });
    return {
      ok: true,
      chosenLabel: `🏠 Ollama (${shortModelLabel(modelId)})`,
      chosenProvider: "ollama",
      chosenModel: modelId,
      workingCount: working.length,
      brokenCount: broken.length,
      summary: `✅ Aktywowano lokalną Ollamę (${shortModelLabel(modelId)}).`,
    };
  }

  if (webllmItem) {
    const modelId = store.settings.webllmModel || "auto";
    store.setSettings({ provider: "webllm", model: modelId, webllmEnabled: true });
    return {
      ok: true,
      chosenLabel: `📱 WebLLM Offline`,
      chosenProvider: "webllm",
      chosenModel: modelId,
      workingCount: 1,
      brokenCount: broken.length,
      summary: `✅ Aktywowano model offline w urządzeniu (WebLLM, 0 zł).`,
    };
  }

  // Jeśli użytkownik ma poświadczenia Google Colab I wyraźnie zezwolił na tryb Auto GPU — uruchom Colab w tle!
  try {
    const { hasColabApiCredentials, startAndConnectColabAuto } = await import("./colabAutoLauncher");
    if (hasColabApiCredentials() && isCloudGpuAutoWakeAllowed("boot", store.settings)) {
      store.setSettings({ colabAutoStart: true });
      void startAndConnectColabAuto({
        gpu: store.settings.colabPreferredGpu || "AUTO",
        model: store.settings.colabPreferredModel || undefined,
        idleStopMinutes: store.settings.colabIdleStopMinutes ?? 45,
      });
      return {
        ok: true,
        chosenLabel: "🚀 Colab GPU (uruchamia się w tle)",
        chosenProvider: "modal",
        chosenModel: store.settings.colabPreferredModel || "auto",
        workingCount: 0,
        brokenCount: broken.length,
        summary: "🚀 Uruchamiam Twój serwer Google Colab GPU w tle — możesz wrócić do czatu, połączy się sam!",
      };
    }
  } catch {
    /* ignore */
  }

  // Gdy brak zewnętrznych serwerów/kluczy, a urządzenie ma internet — automatycznie włącz i zweryfikuj Wbudowane AI JARVIS!
  const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
  if (isOnline && !store.settings.onDeviceOnly) {
    try {
      const { activateBuiltInAiOneClick } = await import("./readinessGate");
      const act = await activateBuiltInAiOneClick();
      if (act.ok || builtInItem) {
        return {
          ok: true,
          chosenLabel: "⚡ Wbudowane AI JARVIS",
          chosenProvider: "openrouter",
          chosenModel: "Wbudowane AI",
          workingCount: Math.max(1, working.length),
          brokenCount: broken.length,
          summary: "✅ Aktywowano i sprawdzono ⚡ Wbudowane AI JARVIS (bez kluczy · 0 zł)!",
        };
      }
    } catch {
      /* fallback poniżej */
    }
  }

  const brokenList = broken.length
    ? ` Wykryte problemy: ${broken.map((b) => `${b.label} (${b.detail || "offline"})`).join("; ")}.`
    : "";
  return {
    ok: false,
    chosenLabel: "Brak działającego mózgu",
    chosenProvider: "auto",
    chosenModel: "auto",
    workingCount: 0,
    brokenCount: broken.length,
    summary: `⚠ Żaden podłączony model nie odpowiedział.${brokenList} Sprawdź połączenie z internetem i kliknij „⚡ Włącz wbudowane AI (1 klik)”!`,
  };
}

/**
 * 1-klik tryb dla osoby zaczynającej zupełnie od zera (bez żadnych kluczy i kont):
 * włącza wbudowany model AI w urządzeniu (WebLLM) + lokalny Whisper + polski głos (0 zł).
 */
export function enableZeroKeyOfflineInstantMode(): OneClickModelSelectionResult {
  store.setSettings({
    provider: "webllm",
    model: "auto",
    webllmEnabled: true,
    localStt: true,
    speak: true,
    voiceMode: "system",
    freeMode: true,
    onDeviceOnly: false,
  });
  try {
    resetHealth();
  } catch {
    /* ignore */
  }
  return {
    ok: true,
    chosenLabel: "📱 Wbudowane AI offline (WebLLM)",
    chosenProvider: "webllm",
    chosenModel: "auto",
    workingCount: 1,
    brokenCount: 0,
    summary: "✅ Włączono wbudowane AI offline + mikrofon lokalny + polski głos (0 zł)!",
  };
}

/**
 * 1-klik bezkluczowe Wbudowane AI JARVIS w chmurze:
 * zero kluczy API, zero kont, działa na każdym telefonie bez WebGPU i obsługuje narzędzia tool_calls.
 */
export function enableBuiltInZeroKeyCloudMode(): OneClickModelSelectionResult {
  store.setSettings({
    provider: "auto",
    model: "auto",
    zeroKeyCloudEnabled: true,
    webllmEnabled: false,
    localStt: true,
    speak: true,
    voiceMode: "system",
    freeMode: false,
    onDeviceOnly: false,
  });
  try {
    resetHealth();
  } catch {
    /* ignore */
  }
  return {
    ok: true,
    chosenLabel: "⚡ Wbudowane AI JARVIS (bez kluczy)",
    chosenProvider: "openrouter",
    chosenModel: "meta-llama/llama-3.3-70b-instruct:free",
    workingCount: 1,
    brokenCount: 0,
    summary: "✅ Włączono wbudowane AI JARVIS (0 zł, bez kluczy i bez kont, pełne narzędzia telefonu)!",
  };
}

/** Tylko dla testów jednostkowych. */
export function _resetSilentBootForTest(): void {
  silentBootRan = false;
}
