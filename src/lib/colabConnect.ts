/**
 * Autonomiczne łączenie Google Colab GPU (1 klik — deep-link jarvis-colab://, schowek, panel statusu)
 * oraz jedno źródło prawdy o aktywnym mózgu i żywotności połączenia dla nagłówka, LiveOverlay i Ustawień.
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { hasUsableBrain, isColabModalEndpoint, resolveProvider } from "./brain";
import { isUncensored, PROVIDERS } from "./providers/registry";
import { primaryKey } from "./keys";
import {
  connectLiveServerToColab,
  disconnectLiveServerFromColab,
  fetchLiveServerColabPairing,
  parseColabPairingInput,
  probeColabHealth,
  shutdownColabRemote,
} from "./jarvisLiveClient";
import { extractColabPairingUrl } from "./intents";
import { getColabUsageSummary, recordColabHealthSample, setColabLiveSnapshot } from "./colabTelemetry";
import { setReportedColabConnState } from "./providerNames";
import { getModalStatus, isModalServerlessUrl } from "./modalControl";
import {
  clearModalServerlessBackup,
  readModalServerlessBackup,
  saveModalServerlessBackup,
} from "./modalVoice";
import type { Settings } from "../types";

export { readModalServerlessBackup };

export type ColabConnState = "disconnected" | "checking" | "online" | "offline";

export interface ColabRuntimeStatus {
  configured: boolean;
  state: ColabConnState;
  gpu?: string;
  vramGb?: number;
  vramUsedGb?: number;
  vramFreeGb?: number;
  model?: string;
  engine?: string;
  turboActive?: boolean;
  driveCache?: boolean;
  uncensored?: boolean;
  visionReady?: boolean;
  imageGenReady?: boolean;
  imageGenModel?: string;
  sessionId?: string;
  uptimeSec?: number;
  idleMin?: number;
  idleStopMin?: number;
  cuSpent?: number;
  cuMeasurement?: "measured" | "estimated" | "unknown";
  cuLimit?: number;
  cuRatePerHour?: number;
  requestsCount?: number;
  tokensGenerated?: number;
  tokensPerSec?: number;
  expiresInMin?: number;
  latencyMs?: number;
  checkedAt?: number;
  error?: string;
  endpoint?: string;
  voiceTts?: boolean;
  voiceAsr?: boolean;
  ttsVoice?: string;
}

export interface ColabConnectOutcome {
  ok: boolean;
  status: ColabRuntimeStatus;
  liveAttached: boolean;
  message: string;
}

export interface ActiveBrainSummary {
  dot: "ok" | "warn" | "off" | "checking";
  /** Krótka etykieta do paska górnego (np. "Colab L4 · Dolphin-24B"). */
  shortText: string;
  /** Czytelny opis stanu do tooltipa / popowera. */
  statusLabel: string;
  /** Nazwa dostawcy / silnika. */
  providerBadge: string;
  /** Pełna nazwa aktywnego modelu. */
  modelFull: string;
  /** Skrócona nazwa aktywnego modelu. */
  modelShort: string;
  /** Czy aktywny model działa bez cenzury (abliterated / uncensored). */
  uncensored: boolean;
  isColab: boolean;
  ready: boolean;
}

const listeners = new Set<(status: ColabRuntimeStatus) => void>();
let inFlightCheck: Promise<ColabRuntimeStatus> | null = null;
let lastDismissedClipCode = "";
let lastAutoAttemptedCode = "";
let consecutiveSilentHealthFails = 0;

let runtimeStatus: ColabRuntimeStatus = {
  configured: false,
  state: "disconnected",
};

function notify(): void {
  const snap = getColabStatus();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* nie blokuj innych subskrybentów */
    }
  }
}

function setRuntimeStatus(next: ColabRuntimeStatus): ColabRuntimeStatus {
  runtimeStatus = next;
  setReportedColabConnState(next.state);
  setColabLiveSnapshot({
    configured: next.configured,
    state: next.state,
    tokensPerSec: next.tokensPerSec,
  });
  notify();
  return getColabStatus();
}

/** Skrócona, czytelna etykieta modelu (np. "dphn/Dolphin-Mistral-24B-Venice-Edition" → "Dolphin-24B"). */
export function shortModelLabel(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s || s === "auto") return "Auto";
  const tail = s.split("/").pop() || s;
  if (/dolphin.*24b/i.test(tail)) return "Dolphin-24B";
  if (/cydonia.*24b/i.test(tail)) return "Cydonia-24B";
  if (/rocinante.*12b/i.test(tail)) return "Rocinante-12B";
  if (/euryale.*70b/i.test(tail)) return "Euryale-70B";
  if (/lumimaid.*70b/i.test(tail)) return "Lumimaid-70B";
  if (/valkyrie.*49b/i.test(tail)) return "Valkyrie-49B";
  if (/skyfall.*36b/i.test(tail)) return "Skyfall-36B";
  if (/qwen3\.6.*35b/i.test(tail)) return "Qwen3.6-35B";
  if (/qwen3-vl.*32b/i.test(tail)) return "Qwen3-VL-32B";
  if (/deepseek-r1.*32b/i.test(tail)) return "DeepSeek-R1-32B";
  if (/deepseek-r1.*14b/i.test(tail)) return "DeepSeek-R1-14B";
  if (/qwen3.*32b/i.test(tail)) return "Qwen3-32B";
  if (/qwen3.*14b/i.test(tail)) return "Qwen3-14B";
  if (/qwen3.*8b/i.test(tail)) return "Qwen3-8B";
  if (/bielik.*11b/i.test(tail)) return "Bielik-11B";
  if (/hermes.*405b/i.test(tail)) return "Hermes3-405B";
  if (/hermes.*36b/i.test(tail)) return "Hermes-36B";
  if (/hermes.*14b/i.test(tail)) return "Hermes-14B";
  if (/gemma.*27b/i.test(tail)) return "Gemma3-27B";
  if (/gemma.*12b/i.test(tail)) return "Gemma3-12B";
  if (/gemini-2\.5-flash/i.test(tail)) return "Gemini 2.5 Flash";
  if (/gemini-2\.5-pro/i.test(tail)) return "Gemini 2.5 Pro";
  if (/llama-4-scout/i.test(tail)) return "Llama 4 Scout";
  if (/llama-3\.3-70b/i.test(tail)) return "Llama 3.3 70B";
  if (/claude-sonnet-4/i.test(tail)) return "Claude Sonnet 4";
  if (/claude-haiku/i.test(tail)) return "Claude Haiku";
  return tail.length > 24 ? `${tail.slice(0, 22)}…` : tail;
}

/** Skrócona etykieta GPU (np. "NVIDIA A100-SXM4-40GB" → "A100", "NVIDIA L4" → "L4"). */
export function shortGpuLabel(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s) return "GPU";
  const m = s.match(/\b(H200|H100|A100|L40S?|L4|T4|V100|RTX\s*\d{4})\b/i);
  if (m) return m[1].replace(/\s+/g, " ").toUpperCase();
  return s.replace(/^NVIDIA\s+/i, "").slice(0, 14);
}

function modalTokenOf(settings: Settings): string {
  const direct = String(settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || (settings === store.settings ? primaryKey("modal") : "");
}

/** Czy Google Colab GPU jest obecnie skonfigurowanym endpointem modalUrl + tokenem. */
export function isColabConfigured(settings: Settings = store.settings): boolean {
  const url = String(settings.modalUrl || "").trim();
  const tok = modalTokenOf(settings);
  return Boolean(url && tok && isColabModalEndpoint(url));
}

/** Czy Google Colab GPU jest aktywnym wybranym mózgiem rozmowy. */
export function isActiveBrainColab(settings: Settings = store.settings): boolean {
  if (!isColabConfigured(settings)) return false;
  if (settings.provider === "modal") return true;
  if (settings.provider === "auto") {
    const resolved = resolveProvider();
    return resolved?.provider === "modal";
  }
  return false;
}

export function getColabBaseUrl(settings: Settings = store.settings): string {
  return String(settings.modalUrl || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1(?:\/chat\/completions)?$/i, "");
}

export function getColabStatus(): ColabRuntimeStatus {
  const configured = isColabConfigured();
  if (!configured && runtimeStatus.configured && runtimeStatus.state !== "checking") {
    runtimeStatus = { configured: false, state: "disconnected" };
    setReportedColabConnState("disconnected");
  }
  return {
    ...runtimeStatus,
    configured: configured || runtimeStatus.state === "checking",
    model: runtimeStatus.model || (configured ? store.settings.model : undefined),
    endpoint: runtimeStatus.endpoint || (configured ? getColabBaseUrl() : undefined),
  };
}

export function subscribeColabStatus(fn: (status: ColabRuntimeStatus) => void): () => void {
  listeners.add(fn);
  fn(getColabStatus());
  return () => {
    listeners.delete(fn);
  };
}

/** Sprawdź realny stan aktywnego serwera Google Colab GPU (/health) bez blokowania UI. */
export async function checkActiveColabHealth(
  timeoutMs = 5000,
  opts: { silent?: boolean } = {},
): Promise<ColabRuntimeStatus> {
  const s = store.settings;
  if (!isColabConfigured(s)) {
    return setRuntimeStatus({ configured: false, state: "disconnected" });
  }
  if (inFlightCheck) return inFlightCheck;

  const baseUrl = getColabBaseUrl(s);
  const token = modalTokenOf(s);
  // Podczas cichego odświeżania w tle (heartbeat co ~15 s) nie migaj stanem „sprawdzam…” w pasku górnym
  if (!opts.silent || runtimeStatus.state !== "online") {
    setRuntimeStatus({
      ...runtimeStatus,
      configured: true,
      state: "checking",
      endpoint: baseUrl,
      model: runtimeStatus.model || s.model,
    });
  }

  inFlightCheck = (async () => {
    const t0 = Date.now();
    try {
      const probe = await probeColabHealth(baseUrl, token, timeoutMs);
      const latencyMs = Math.max(1, Date.now() - t0);
      if (probe.ok) {
        consecutiveSilentHealthFails = 0;
        const resolvedModel = probe.model || s.model;
        recordColabHealthSample({
          endpoint: baseUrl,
          gpu: probe.gpu || "Google Colab GPU",
          vramGb: probe.vramGb,
          model: resolvedModel,
          cuSpent: probe.cuSpent,
          cuMeasurement: probe.cuMeasurement,
          cuLimit: probe.cuLimit,
          cuRatePerHour: probe.cuRatePerHour,
          latencyMs,
        });
        const usage = getColabUsageSummary(baseUrl);
        if (usage.limits.exceeded && usage.config.autoDisconnectOnLimit) {
          await disconnectColab();
          return setRuntimeStatus({
            configured: false,
            state: "disconnected",
            error: usage.limits.reason || "Osiągnięto ustawiony limit CU Google Colab — automatycznie odłączono.",
            checkedAt: Date.now(),
          });
        }
        return setRuntimeStatus({
          configured: true,
          state: "online",
          gpu: probe.gpu || "Google Colab GPU",
          vramGb: probe.vramGb,
          vramUsedGb: probe.vramUsedGb,
          vramFreeGb: probe.vramFreeGb,
          model: resolvedModel,
          engine: probe.engine,
          turboActive: probe.turboActive,
          driveCache: probe.driveCache,
          uncensored: probe.uncensored ?? isUncensored(resolvedModel),
          visionReady: probe.visionReady,
          imageGenReady: probe.imageGenReady,
          imageGenModel: probe.imageGenModel,
          sessionId: probe.sessionId,
          uptimeSec: probe.uptimeSec,
          idleMin: probe.idleMin,
          idleStopMin: probe.idleStopMin,
          cuSpent: probe.cuSpent,
          cuMeasurement: probe.cuMeasurement,
          cuLimit: probe.cuLimit,
          cuRatePerHour: probe.cuRatePerHour,
          requestsCount: probe.requestsCount,
          tokensGenerated: probe.tokensGenerated,
          tokensPerSec: probe.tokensPerSec,
          expiresInMin: probe.expiresInMin,
          latencyMs,
          checkedAt: Date.now(),
          endpoint: baseUrl,
          voiceTts: probe.voiceTts,
          voiceAsr: probe.voiceAsr,
          ttsVoice: probe.ttsVoice,
        });
      }
      // Podczas cichego heartbeatu (gdy GPU może być chwilowo zajęte generowaniem albo sieć komórkowa miała 1-2s laga),
      // NIE zrzucaj działającego Colaba na "offline" po pierwszym pojedynczym timoucie — dopiero po 3 kolejnych porażkach.
      if (opts.silent && runtimeStatus.state === "online") {
        consecutiveSilentHealthFails += 1;
        if (consecutiveSilentHealthFails < 3) {
          return setRuntimeStatus({
            ...runtimeStatus,
            configured: true,
            state: "online",
            checkedAt: Date.now(),
          });
        }
      }
      return setRuntimeStatus({
        configured: true,
        state: "offline",
        gpu: runtimeStatus.gpu,
        vramGb: runtimeStatus.vramGb,
        model: runtimeStatus.model || s.model,
        uncensored: runtimeStatus.uncensored ?? isUncensored(runtimeStatus.model || s.model),
        latencyMs,
        checkedAt: Date.now(),
        error: probe.error || "Tunel Google Colab nie odpowiada (sesja mogła wygasnąć).",
        endpoint: baseUrl,
      });
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

/**
 * Autonomiczne połączenie 1-kliknięciem z kodu parowania (`jarvis-colab://...`, `jarvis://colab?...`).
 * Weryfikuje `/health` (z 1 szybką ponowną próbą dla świeżo wstającego tunelu Cloudflare),
 * przełącza JARVIS-a na GPU Colab oraz opcjonalnie podpina też serwer PC `:3230`.
 */
export async function connectColabFromInput(rawInput: string): Promise<ColabConnectOutcome> {
  const parsed = parseColabPairingInput(rawInput);
  if (!parsed.ok) {
    const msg = parsed.error || "Niepoprawny kod parowania Google Colab.";
    return { ok: false, status: getColabStatus(), liveAttached: false, message: msg };
  }

  setRuntimeStatus({
    configured: true,
    state: "checking",
    model: parsed.model || store.settings.model,
    endpoint: parsed.url,
  });

  const t0 = Date.now();
  let probe = await probeColabHealth(parsed.url, parsed.token, 6500);
  if (!probe.ok) {
    // Tunel trycloudflare potrafi propagować DNS przez 1–2 s tuż po starcie komórki — spróbuj raz jeszcze.
    await new Promise((r) => setTimeout(r, 900));
    probe = await probeColabHealth(parsed.url, parsed.token, 6500);
  }
  const latencyMs = Math.max(1, Date.now() - t0);

  if (!probe.ok) {
    const failed = setRuntimeStatus({
      configured: isColabConfigured(),
      state: isColabConfigured() ? "offline" : "disconnected",
      error: probe.error || "Serwer Google Colab nie odpowiada. Upewnij się, że komórka w Colab nadal działa.",
      checkedAt: Date.now(),
    });
    return {
      ok: false,
      status: failed,
      liveAttached: false,
      message: failed.error || "Brak odpowiedzi z serwera Google Colab GPU.",
    };
  }

  consecutiveSilentHealthFails = 0;
  const resolvedModel = probe.model || parsed.model || "dphn/Dolphin-Mistral-24B-Venice-Edition";
  const resolvedRoleplayUncensored = /dolphin|cydonia|euryale|lumimaid/i.test(resolvedModel);
  const cur = store.settings;
  const keyParts = String(cur.keys?.modal || "")
    .split(/[\r\n,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const preservedJvllm = keyParts.find((p) => /^jvllm_/i.test(p));
  const fallbackServerlessKey =
    preservedJvllm || keyParts.find((p) => !/^jcolab_/i.test(p) && !/^jvs_/i.test(p) && !/^tok_/i.test(p));
  if (isModalServerlessUrl(cur.modalUrl) && fallbackServerlessKey) {
    saveModalServerlessBackup({
      modalUrl: cur.modalUrl,
      modalKey: fallbackServerlessKey,
      model: cur.provider === "modal" && cur.model && cur.model !== "auto" ? cur.model : "Qwen/Qwen2.5-72B-Instruct-AWQ",
    });
  }
  store.setSettings({
    provider: "modal",
    model: resolvedModel,
    modalUrl: `${parsed.url}/v1`,
    onDeviceOnly: false,
    freeMode: false,
    ...(resolvedRoleplayUncensored ? { unfilteredLocal: true } : {}),
    keys: { ...cur.keys, modal: preservedJvllm ? `${parsed.token}\n${preservedJvllm}` : parsed.token },
  });

  recordColabHealthSample({
    endpoint: parsed.url,
    gpu: probe.gpu || "Google Colab GPU",
    vramGb: probe.vramGb,
    model: resolvedModel,
    cuSpent: probe.cuSpent,
    cuMeasurement: probe.cuMeasurement,
    cuLimit: probe.cuLimit,
    cuRatePerHour: probe.cuRatePerHour,
    latencyMs,
  });

  // Opcjonalnie podepnij też lokalny serwer PC JARVIS Live (:3230), z krótkim limitem czasu i bez strzelania w 127.0.0.1 na telefonie bez hosta.
  let liveAttached = false;
  try {
    const { desktop } = await import("./desktop");
    const { isStandaloneMobileRuntime, isLoopbackHostUrl } = await import("./hostBridgeResolver");
    const liveUrl = String(cur.liveVoiceUrl || "").trim();
    const canAttachLive = Boolean(desktop()) || (Boolean(liveUrl) && (!isStandaloneMobileRuntime() || !isLoopbackHostUrl(liveUrl)));
    if (canAttachLive) {
      const targetUrl = liveUrl || "http://127.0.0.1:3230";
      const canonicalPairing = `jarvis-colab://${parsed.url.replace(/^https?:\/\//i, "")}?token=${encodeURIComponent(parsed.token)}&model=${encodeURIComponent(resolvedModel)}`;
      const attach = await Promise.race([
        connectLiveServerToColab(targetUrl, cur.liveVoiceToken || "", canonicalPairing),
        new Promise<{ ok: boolean }>((r) => setTimeout(() => r({ ok: false }), 1500)),
      ]);
      liveAttached = Boolean(attach?.ok);
    }
  } catch {
    liveAttached = false;
  }

  const onlineStatus = setRuntimeStatus({
    configured: true,
    state: "online",
    gpu: probe.gpu || "Google Colab GPU",
    vramGb: probe.vramGb,
    vramUsedGb: probe.vramUsedGb,
    vramFreeGb: probe.vramFreeGb,
    model: resolvedModel,
    engine: probe.engine,
    turboActive: probe.turboActive,
    driveCache: probe.driveCache,
    uncensored: probe.uncensored ?? isUncensored(resolvedModel),
    visionReady: probe.visionReady,
    imageGenReady: probe.imageGenReady,
    imageGenModel: probe.imageGenModel,
    sessionId: probe.sessionId,
    uptimeSec: probe.uptimeSec,
    idleMin: probe.idleMin,
    idleStopMin: probe.idleStopMin,
    cuSpent: probe.cuSpent,
    cuMeasurement: probe.cuMeasurement,
    cuLimit: probe.cuLimit,
    cuRatePerHour: probe.cuRatePerHour,
    requestsCount: probe.requestsCount,
    tokensGenerated: probe.tokensGenerated,
    tokensPerSec: probe.tokensPerSec,
    expiresInMin: probe.expiresInMin,
    latencyMs,
    checkedAt: Date.now(),
    endpoint: parsed.url,
    voiceTts: probe.voiceTts,
    voiceAsr: probe.voiceAsr,
    ttsVoice: probe.ttsVoice,
  });

  const cuPart = probe.cuSpent != null && probe.cuLimit != null ? ` · ${probe.cuSpent}/${probe.cuLimit} CU` : "";
  const caps: string[] = [];
  if (probe.voiceTts) caps.push("Głos Neural PL");
  if (probe.voiceAsr) caps.push("Whisper ASR");
  if (probe.visionReady) caps.push("Wizja");
  if (probe.imageGenReady) caps.push("Obrazy bez cenzury");
  const audioPart = caps.length ? ` · 🎙 ${caps.join(" + ")}` : "";
  const scopePart = liveAttached
    ? "Podpięto do telefonu/czatu ORAZ serwera PC (:3230)."
    : "Podpięto bezpośrednio do JARVIS-a (działa bez PC!).";

  return {
    ok: true,
    status: onlineStatus,
    liveAttached,
    message: `Połączono Google Colab GPU: ${probe.gpu || "GPU"} · ${shortModelLabel(resolvedModel)}${cuPart}${audioPart}. ${scopePart}`,
  };
}

/** 1 klik: odczytaj schowek systemowy i jeśli zawiera kod Google Colab, połącz od razu. */
export async function connectColabFromClipboard(): Promise<ColabConnectOutcome> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
    return {
      ok: false,
      status: getColabStatus(),
      liveAttached: false,
      message: "Brak automatycznego dostępu do schowka — wklej kod w Ustawienia → Głos → Google Colab.",
    };
  }
  try {
    const raw = (await navigator.clipboard.readText()).trim();
    const extracted = extractColabPairingUrl(raw);
    if (!extracted) {
      return {
        ok: false,
        status: getColabStatus(),
        liveAttached: false,
        message: "W schowku nie ma kodu jarvis-colab://. W Colab kliknij najpierw zielony przycisk KOPIUJ (albo 1-KLIK POŁĄCZ).",
      };
    }
    return await connectColabFromInput(extracted);
  } catch {
    return {
      ok: false,
      status: getColabStatus(),
      liveAttached: false,
      message: "System zablokował odczyt schowka — kliknij link „POŁĄCZ W JARVIS APK” w Colab albo wklej ręcznie w Ustawieniach.",
    };
  }
}

/** Ciche sprawdzenie schowka po powrocie z przeglądarki/Colaba: zwraca nowy, jeszcze niepodłączony kod parowania. */
export async function peekClipboardForColabPairing(): Promise<string | null> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return null;
  try {
    const raw = (await navigator.clipboard.readText()).trim();
    const extracted = extractColabPairingUrl(raw);
    if (!extracted || extracted === lastDismissedClipCode) return null;
    const parsed = parseColabPairingInput(extracted);
    if (!parsed.ok) return null;
    // Nie sugeruj ponownie dokładnie tego samego działającego tunelu, z którym już jesteśmy połączeni.
    const curBase = getColabBaseUrl();
    const curTok = primaryKey("modal");
    if (curBase && curBase === parsed.url && curTok === parsed.token && runtimeStatus.state === "online") {
      return null;
    }
    return extracted;
  } catch {
    return null;
  }
}

export function dismissClipboardColabSuggestion(code: string): void {
  lastDismissedClipCode = String(code || "").trim();
  lastAutoAttemptedCode = lastDismissedClipCode;
}

export function resetAutonomousColabDiscoveryState(): void {
  lastDismissedClipCode = "";
  lastAutoAttemptedCode = "";
  consecutiveSilentHealthFails = 0;
}

export interface AutonomousColabDiscoveryResult {
  connected: boolean;
  source?: "clipboard" | "live_server";
  outcome?: ColabConnectOutcome;
  /** Kod ze schowka, który nie przeszedł jeszcze /health — można pokazać jako ręczny baner awaryjny. */
  fallbackClipCode?: string;
}

/**
 * Pełne autonomiczne auto-dodawanie Google Colab GPU (zero klików po powrocie do aplikacji):
 *  1) Sprawdza schowek — jeśli jest NOWY link `jarvis-colab://...`, od razu weryfikuje `/health` i łączy sam!
 *  2) Sprawdza sparowany serwer Ubuntu JARVIS Live (`:3230/api/colab/pairing`) — jeśli Colab został
 *     podpięty na Ubuntu (lub z terminala), automatycznie importuje go na bieżące urządzenie (Electron / Android APK).
 * Chronione deduplikacją `lastAutoAttemptedCode`, żeby nigdy nie zapętlać prób na martwym tunelu.
 */
export async function tryAutonomousColabDiscovery(): Promise<AutonomousColabDiscoveryResult> {
  // 1) Autonomiczny schowek (np. użytkownik kliknął w Colab przycisk 1-KLIK / KOPIUJ i wrócił do JARVIS-a)
  const clipCode = await peekClipboardForColabPairing();
  if (clipCode && clipCode !== lastAutoAttemptedCode) {
    lastAutoAttemptedCode = clipCode;
    const outcome = await connectColabFromInput(clipCode);
    if (outcome.ok) {
      return { connected: true, source: "clipboard", outcome };
    }
    return { connected: false, fallbackClipCode: clipCode };
  }

  // 2) Autonomiczny sync z zaufanego serwera Ubuntu JARVIS Live (:3230) — pomiń loopback na standalone APK
  const s = store.settings;
  const { desktop } = await import("./desktop");
  const { getPreferredLiveBridgeUrl, isStandaloneMobileRuntime, isLoopbackHostUrl } = await import("./hostBridgeResolver");
  const preferredLive = getPreferredLiveBridgeUrl();
  const hasLiveTarget = Boolean(desktop()) || (Boolean(preferredLive) && (!isStandaloneMobileRuntime() || !isLoopbackHostUrl(preferredLive)));
  if (hasLiveTarget) {
    const liveUrl = preferredLive || "http://127.0.0.1:3230";
    const remote = await fetchLiveServerColabPairing(liveUrl, s.liveVoiceToken || "", 1800).catch(() => ({
      ok: false,
      connected: false,
      pairing: "",
    }));
    if (remote.ok && remote.connected && remote.pairing && remote.pairing !== lastAutoAttemptedCode) {
      const parsed = parseColabPairingInput(remote.pairing);
      const curBase = getColabBaseUrl();
      const curTok = primaryKey("modal");
      const alreadySame = parsed.ok && curBase === parsed.url && curTok === parsed.token && runtimeStatus.state === "online";
      if (parsed.ok && !alreadySame) {
        lastAutoAttemptedCode = remote.pairing;
        const outcome = await connectColabFromInput(remote.pairing);
        if (outcome.ok) {
          return { connected: true, source: "live_server", outcome };
        }
      }
    }
  }

  return { connected: false };
}

/** Odłącz Google Colab GPU i przywróć automatyczny wybór mózgu. */
export async function disconnectColab(): Promise<ColabRuntimeStatus> {
  consecutiveSilentHealthFails = 0;
  const cur = store.settings;
  try {
    const { desktop } = await import("./desktop");
    const { getPreferredLiveBridgeUrl, isStandaloneMobileRuntime, isLoopbackHostUrl } = await import("./hostBridgeResolver");
    const preferredLive = getPreferredLiveBridgeUrl();
    if (Boolean(desktop()) || (Boolean(preferredLive) && (!isStandaloneMobileRuntime() || !isLoopbackHostUrl(preferredLive)))) {
      await Promise.race([
        disconnectLiveServerFromColab(preferredLive || "http://127.0.0.1:3230", cur.liveVoiceToken || ""),
        new Promise<void>((r) => setTimeout(r, 1200)),
      ]);
    }
  } catch {
    /* best-effort */
  }
  if (isColabModalEndpoint(cur.modalUrl)) {
    const savedModal = readModalServerlessBackup();
    if (savedModal) {
      clearModalServerlessBackup();
      store.setSettings({
        provider: "modal",
        model: savedModal.model || "Qwen/Qwen2.5-72B-Instruct-AWQ",
        modalUrl: savedModal.modalUrl,
        keys: { ...cur.keys, modal: savedModal.modalKey },
      });
    } else {
      store.setSettings({
        provider: "auto",
        model: "auto",
        modalUrl: "",
        keys: { ...cur.keys, modal: "" },
      });
    }
  } else if (cur.provider === "modal") {
    store.setSettings({ provider: "auto", model: "auto" });
  }
  return setRuntimeStatus({ configured: false, state: "disconnected" });
}

export function isColabVisionReady(): boolean {
  return runtimeStatus.state === "online" && Boolean(runtimeStatus.visionReady);
}

export function isColabImageGenReady(): boolean {
  return runtimeStatus.state === "online" && Boolean(runtimeStatus.imageGenReady);
}

export interface ColabRemoteShutdownOutcome {
  ok: boolean;
  remoteStopped: boolean;
  cuSpent?: number;
  cuMeasurement?: "estimated";
  message: string;
}

/**
 * Zdalnie zatrzymuje serwer Google Colab (`POST /api/shutdown`), zwalnia GPU i odłącza w JARVIS,
 * dzięki czemu kredyty CU przestają się zużywać natychmiast bez otwierania karty Colab.
 */
export async function shutdownColabServerNow(timeoutMs = 5000): Promise<ColabRemoteShutdownOutcome> {
  const base = getColabBaseUrl();
  const tok = primaryKey("modal");
  if (!base) {
    await disconnectColab();
    return {
      ok: true,
      remoteStopped: false,
      message: "Colab nie był podłączony.",
    };
  }
  const prevGpu = runtimeStatus.gpu;
  const prevVram = runtimeStatus.vramGb;
  const prevModel = runtimeStatus.model;
  const res = await shutdownColabRemote(base, tok, timeoutMs);
  if (res.ok && res.cuSpent != null) {
    recordColabHealthSample({
      endpoint: base,
      gpu: prevGpu,
      vramGb: prevVram,
      model: prevModel,
      cuSpent: res.cuSpent,
      cuMeasurement: res.cuMeasurement,
    });
  }
  await disconnectColab();
  if (res.ok) {
    return {
      ok: true,
      remoteStopped: true,
      cuSpent: res.cuSpent,
      cuMeasurement: res.cuMeasurement,
      message:
        res.cuSpent != null
          ? `⏹ Zatrzymano serwer Google Colab (sesja: ${res.cuMeasurement === "estimated" ? "~" : ""}${res.cuSpent} CU${res.cuMeasurement === "estimated" ? " szac." : ""}) — nie pali już kredytów!`
          : "⏹ Zatrzymano serwer Google Colab — nie pali już kredytów!",
    };
  }
  return {
    ok: true,
    remoteStopped: false,
    message: `🔌 Odłączono w JARVIS (serwer Colab nie odpowiedział na zdalny stop: ${res.error || "offline"} — sprawdź kartę Colab).`,
  };
}

/**
 * Jedno spójne podsumowanie aktywnego mózgu (dla paska górnego, popowera i LiveOverlay):
 * zawsze w 1 sekundę widać CZY działa, KTO działa (Colab GPU vs chmura vs lokalny) i JAKI model.
 */
export function describeActiveBrain(
  online: boolean,
  colab: ColabRuntimeStatus = getColabStatus(),
  settings: Settings = store.settings,
): ActiveBrainSummary {
  const colabActive = isActiveBrainColab(settings);
  if (colabActive) {
    const fullModel = colab.model || settings.model || "Google Colab GPU";
    const mShort = shortModelLabel(fullModel);
    const gShort = shortGpuLabel(colab.gpu);
    const uncensored = colab.uncensored ?? isUncensored(fullModel);
    if (!online) {
      return {
        dot: "off",
        shortText: `Colab · Offline`,
        statusLabel: "Brak internetu — nie można połączyć z Google Colab GPU",
        providerBadge: "Google Colab GPU",
        modelFull: fullModel,
        modelShort: mShort,
        uncensored,
        isColab: true,
        ready: false,
      };
    }
    if (colab.state === "checking") {
      return {
        dot: "checking",
        shortText: `Colab · sprawdzam ${mShort}…`,
        statusLabel: "Sprawdzam połączenie z serwerem Google Colab GPU…",
        providerBadge: "Google Colab GPU",
        modelFull: fullModel,
        modelShort: mShort,
        uncensored,
        isColab: true,
        ready: true,
      };
    }
    if (colab.state === "offline") {
      return {
        dot: "off",
        shortText: `Colab rozłączony · kliknij`,
        statusLabel: colab.error || "Sesja Google Colab wygasła lub została zatrzymana",
        providerBadge: "Google Colab GPU (wyłączony)",
        modelFull: fullModel,
        modelShort: mShort,
        uncensored,
        isColab: true,
        ready: false,
      };
    }
    return {
      dot: "ok",
      shortText: `Colab ${gShort} · ${mShort}`,
      statusLabel:
        colab.state === "online"
          ? `Aktywny serwer Google Colab GPU (${colab.gpu || "GPU"}${colab.vramGb ? ` · ${colab.vramGb} GB` : ""})`
          : "Google Colab GPU skonfigurowany — kliknij, aby sprawdzić status",
      providerBadge: colab.gpu ? `Google Colab · ${colab.gpu}` : "Google Colab GPU",
      modelFull: fullModel,
      modelShort: mShort,
      uncensored,
      isColab: true,
      ready: true,
    };
  }

  const ready = hasUsableBrain();
  if (!ready) {
    return {
      dot: "warn",
      shortText: "🔒 Uruchom AI · 1 klik",
      statusLabel: "Mózg AI nie jest jeszcze włączony — kliknij raz, aby uruchomić i sprawdzić gotowość",
      providerBadge: "Oczekuje na start",
      modelFull: "Brak aktywnego silnika AI",
      modelShort: "Zablokowany",
      uncensored: false,
      isColab: false,
      ready: false,
    };
  }

  const resolved = resolveProvider();
  if (resolved) {
    if (resolved.provider === "modal" && isModalServerlessUrl(settings.modalUrl)) {
      const mSt = getModalStatus();
      const fullM = mSt.activeModel || (resolved.model && resolved.model !== "auto" ? resolved.model : "Qwen/Qwen2.5-72B-Instruct-AWQ");
      const mShort = shortModelLabel(fullM);
      if (!online) {
        return {
          dot: "off",
          shortText: `Modal · Offline`,
          statusLabel: "Brak internetu — Modal GPU wymaga połączenia z siecią",
          providerBadge: "Modal GPU",
          modelFull: fullM,
          modelShort: mShort,
          uncensored: isUncensored(fullM),
          isColab: false,
          ready: false,
        };
      }
      if (mSt.state === "waking") {
        return {
          dot: "checking",
          shortText: `⚡ Modal · budzi się (${mSt.pct || 20}%)`,
          statusLabel: mSt.message || "Modal 72B budzi się w tle — możesz normalnie korzystać z aplikacji",
          providerBadge: "Modal GPU (budzi się)",
          modelFull: fullM,
          modelShort: mShort,
          uncensored: isUncensored(fullM),
          isColab: false,
          ready: true,
        };
      }
      if (mSt.state === "error") {
        return {
          dot: "off",
          shortText: `Modal · błąd klucza`,
          statusLabel: mSt.message || "Sprawdź klucz dostępu Modal (VLLM_API_KEY)",
          providerBadge: "Modal GPU (błąd)",
          modelFull: fullM,
          modelShort: mShort,
          uncensored: isUncensored(fullM),
          isColab: false,
          ready: false,
        };
      }
      return {
        dot: "ok",
        shortText: mSt.state === "online" ? `⚡ Modal · ${mShort}` : `⚡ Modal · ${mShort} (gotowy)`,
        statusLabel:
          mSt.state === "online"
            ? `Modal GPU aktywny (${fullM})${mSt.voiceOnline ? " + Polski głos" : ""}`
            : `Modal GPU gotowy (${fullM}) — włączy się sam przy 1. wiadomości`,
        providerBadge: "Modal GPU",
        modelFull: fullM,
        modelShort: mShort,
        uncensored: isUncensored(fullM),
        isColab: false,
        ready: true,
      };
    }
    if (resolved.provider === "openrouter" && resolved.apiKey === "__jarvis_zero_key__") {
      return {
        dot: online ? "ok" : "off",
        shortText: online ? "⚡ Wbudowane AI · Gotowy" : "⚡ Wbudowane AI · Offline",
        statusLabel: online
          ? "Wbudowane AI JARVIS aktywne (0 zł, bez kluczy API, pełna obsługa narzędzi)"
          : "Brak internetu — włącz Wi-Fi lub dane komórkowe",
        providerBadge: "Wbudowane AI",
        modelFull: "Wbudowany model chmurowy JARVIS",
        modelShort: "Wbudowane AI",
        uncensored: false,
        isColab: false,
        ready: online,
      };
    }
    const provLabel = PROVIDERS[resolved.provider]?.label || resolved.provider;
    const mShort = shortModelLabel(resolved.model);
    return {
      dot: online ? "ok" : "off",
      shortText: `${provLabel} · ${mShort}${online ? "" : " (Offline)"}`,
      statusLabel: online
        ? `Aktywny mózg: ${provLabel} (${resolved.model})`
        : `Brak sieci — wybrany dostawca ${provLabel} wymaga internetu`,
      providerBadge: provLabel,
      modelFull: resolved.model,
      modelShort: mShort,
      uncensored: isUncensored(resolved.model),
      isColab: false,
      ready: online,
    };
  }

  if (settings.ollamaUrl?.trim()) {
    const m = settings.ollamaModelComplex || settings.ollamaModelSimple || "Ollama";
    return {
      dot: "ok",
      shortText: `Ollama · ${shortModelLabel(m)}`,
      statusLabel: `Lokalny serwer Ollama (${settings.ollamaUrl})`,
      providerBadge: "Ollama (lokalny)",
      modelFull: m,
      modelShort: shortModelLabel(m),
      uncensored: isUncensored(m),
      isColab: false,
      ready: true,
    };
  }

  return {
    dot: "ok",
    shortText: "WebLLM · Lokalny",
    statusLabel: "Lokalny model w przeglądarce (offline)",
    providerBadge: "WebLLM (on-device)",
    modelFull: settings.webllmModel || "WebLLM",
    modelShort: "WebLLM",
    uncensored: isUncensored(settings.webllmModel || ""),
    isColab: false,
    ready: true,
  };
}
