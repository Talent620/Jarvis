/**
 * JARVIS LIVE — Klient Full-Duplex WebSocket (PCM16 16 kHz uplink / PCM16 24 kHz downlink).
 *
 * Funkcje produkcyjne:
 * - Ciągły streaming audio z mikrofonu z wymuszonym AEC / NS / AGC (`echoCancellation`, `noiseSuppression`, `autoGainControl`).
 * - Natychmiastowy BARGE-IN: zatrzymuje wszystkie zaplanowane bufory WebAudio (`flushPlayback`) w <5 ms,
 *   odrzuca opóźnione ramki ze starego `turnId` i wysyła sygnał `barge_in` do serwera.
 * - Natychmiastowe wyciszenie (`setMuted`) bez zrywania sesji WebSocket.
 * - Auto-reconnect z wykładniczym backoffem + pełne odtworzenie historii sesji z SQLite.
 * - Pełny klient REST dla pamięci długoterminowej (przegląd, wyszukiwanie, edycja, usuwanie) i profili FAST/SMART/DEEP.
 * - ES2019 / Chrome 79 safe (bez lookbehind i bez \p{...}).
 */
import { setLevel } from "./audioLevel";
import { desktop } from "./desktop";
import { fetchTimeout } from "./http";
import { isIncognitoActive } from "./incognitoSession";
import { micAudioConstraints } from "./mic";
import { store } from "./store";
import {
  collectLocalPeerTelemetry,
  handleLocalPeerRpcRequest,
  publishDualCortexHandoff,
  publishDualCortexState,
  publishDualCortexStep,
  type DualCortexDropItem,
  type DualCortexStateSnapshot,
  type DualCortexStepEvent,
} from "./dualCortexClient";
import {
  buildBridgeAuthHeaders,
  getPreferredLiveBridgeUrl,
  isLoopbackHostUrl,
  isStandaloneMobileRuntime,
} from "./hostBridgeResolver";

export type LiveMode = "auto" | "fast" | "smart" | "deep";
export type LivePersona = "natural" | "polymath" | "engineer" | "mentor";
export type LiveConnState = "disconnected" | "connecting" | "reconnecting" | "listening" | "thinking" | "speaking" | "barge_in" | "error";

export interface LiveTranscriptItem {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  interrupted?: boolean;
  mode?: string;
  model?: string;
  at: number;
}

export interface LiveMemoryItem {
  id: string;
  category: string;
  key: string;
  content: string;
  importance: number;
  createdAt?: number;
  updatedAt?: number;
  score?: number;
}

export interface LiveConfirmationTicket {
  confirmationId: string;
  tool: string;
  args: Record<string, unknown>;
  risk: string;
  summary: string;
  expiresAt: number;
}

export interface LiveDiagnostics {
  connection: LiveConnState;
  mode: string;
  model: string;
  provider: string;
  ttsEngine: string;
  asrEngine: string;
  vadMs: number;
  asrMs: number;
  ttftMs: number;
  ttsFirstChunkMs: number;
  totalFirstAudioMs: number;
  bargeInStopMs: number | null;
  fellBack: boolean;
  fallbackReason: string | null;
  gpuName: string;
  gpuUtilPct: number | null;
  gpuVramUsedMb: number;
  gpuVramTotalMb: number;
  memoryBackend: string;
  memoriesCount: number;
  sessionsCount: number;
}

export interface JarvisLiveCallbacks {
  onState: (state: LiveConnState, detail?: string) => void;
  onTranscript: (items: LiveTranscriptItem[]) => void;
  onDiagnostics: (diag: LiveDiagnostics) => void;
  onConfirmation: (ticket: LiveConfirmationTicket | null) => void;
  onMemorySaved?: (items: LiveMemoryItem[]) => void;
  onBargeIn?: (info: { spokenPrefix: string; stopLatencyMs: number }) => void;
  onAutonomyModeChanged?: (info: { unrestricted: boolean; source?: string; hardBarriersIntact?: boolean }) => void;
  onUiAction?: (action: { type: string; moduleId?: string; [k: string]: unknown }) => void;
  onStanceChanged?: (stance: "companion_debate" | "execute_now") => void;
  onIncognitoChanged?: (enabled: boolean) => void;
}

export function downsampleFloatToPcm16(input: Float32Array, inRate: number, outRate = 16000): Int16Array {
  if (inRate <= outRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }
  const ratio = inRate / outRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count += 1;
    }
    const s = Math.max(-1, Math.min(1, count > 0 ? sum / count : 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function parsePcmAudioPacket(buf: ArrayBuffer): { turnId: number; sampleRate: number; pcm16: Int16Array } | null {
  if (!buf || buf.byteLength <= 8) return null;
  const view = new DataView(buf);
  const turnId = view.getUint32(0, true);
  const sampleRate = view.getUint32(4, true) || 24000;
  const pcmBytesLen = buf.byteLength - 8 - ((buf.byteLength - 8) % 2);
  if (pcmBytesLen <= 0) return null;
  return {
    turnId,
    sampleRate,
    pcm16: new Int16Array(buf, 8, pcmBytesLen / 2),
  };
}

export function normalizeLiveBaseUrl(raw?: string): string {
  return getPreferredLiveBridgeUrl(raw);
}

/**
 * Rozpoznaj 1-linijkowy kod parowania z komputera (np. `http://192.168.1.20:3230#token=...`
 * albo `jarvis-live://192.168.1.20:3230?token=...`) i rozdziel na czysty URL + token.
 */
export function parseLivePairingInput(raw: string): { url: string; token?: string } {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { url: getPreferredLiveBridgeUrl() || "http://127.0.0.1:3230" };
  const normalizedScheme = trimmed.replace(/^jarvis-live:\/\//i, "http://");
  try {
    const u = new URL(normalizedScheme.includes("://") ? normalizedScheme : `http://${normalizedScheme}`);
    let token = u.searchParams.get("token") || u.searchParams.get("lt") || "";
    if (!token && u.hash) {
      const hashStr = u.hash.replace(/^#/, "");
      const params = new URLSearchParams(hashStr);
      token = params.get("token") || params.get("lt") || "";
    }
    const cleanUrl = `${u.protocol}//${u.host}`;
    return token ? { url: cleanUrl, token: token.trim() } : { url: cleanUrl };
  } catch {
    return { url: normalizeLiveBaseUrl(trimmed) };
  }
}

/** Szybka sonda (bez spamu błędami), czy silnik Jarvis Live (:3230) działa (PC lokalnie lub LAN/APK). */
export async function probeJarvisLiveHealth(baseUrl?: string, timeoutMs = 800, token?: string): Promise<{ ok: boolean; data?: any }> {
  const base = normalizeLiveBaseUrl(baseUrl);
  if (!base) return { ok: false };
  if (isStandaloneMobileRuntime() && isLoopbackHostUrl(base)) {
    return { ok: false };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = buildBridgeAuthHeaders(token, true);
    const res = await fetch(`${base}/api/health`, { signal: ctrl.signal, headers });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => null);
    return { ok: Boolean(data?.ok && data?.name === "JARVIS Live Voice"), data };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

let sharedUnlockedAudioCtx: AudioContext | null = null;

/**
 * Odblokowuje kontekst WebAudio podczas pierwszego dotyku użytkownika w Android WebView / Chrome 79,
 * zapobiegając cichym błędom odtwarzania PCM TTS po starcie bez dodatkowego kliknięcia.
 */
export async function unlockLiveAudioOnGesture(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const AudioCtx =
      typeof AudioContext !== "undefined"
        ? AudioContext
        : (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    if (!sharedUnlockedAudioCtx || sharedUnlockedAudioCtx.state === "closed") {
      sharedUnlockedAudioCtx = new AudioCtx();
    }
    if (sharedUnlockedAudioCtx.state === "suspended" && typeof sharedUnlockedAudioCtx.resume === "function") {
      await sharedUnlockedAudioCtx.resume();
    }
    if (typeof sharedUnlockedAudioCtx.createBuffer === "function" && typeof sharedUnlockedAudioCtx.createBufferSource === "function") {
      const buf = sharedUnlockedAudioCtx.createBuffer(1, 1, 22050);
      const src = sharedUnlockedAudioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(sharedUnlockedAudioCtx.destination);
      if (typeof src.start === "function") src.start(0);
    }
    return true;
  } catch {
    return false;
  }
}

export interface LiveWakeLockHandle {
  ok: boolean;
  release: () => Promise<void>;
}

/** Zapobiega uśpieniu ekranu Androida podczas aktywnej rozmowy Live. */
export async function acquireLiveWakeLock(): Promise<LiveWakeLockHandle> {
  try {
    const nav = typeof navigator !== "undefined"
      ? (navigator as unknown as { wakeLock?: { request?: (type: "screen") => Promise<{ release?: () => Promise<void> }> } })
      : null;
    if (!nav?.wakeLock?.request) {
      return { ok: false, release: async () => {} };
    }
    const sentinel = await nav.wakeLock.request("screen");
    return {
      ok: true,
      release: async () => {
        try {
          if (sentinel?.release) await sentinel.release();
        } catch {
          /* ignore */
        }
      },
    };
  } catch {
    return { ok: false, release: async () => {} };
  }
}

export const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/Talent620/Jarvis/blob/main/JARVIS_COLAB_LIVE_PHONE.ipynb";

export interface ColabPairingParsed {
  ok: boolean;
  url: string;
  token: string;
  model: string;
  error?: string;
}

/**
 * Rozpoznaje 1-linijkowy kod parowania z Google Colab (`jarvis-colab://<host>?token=...&model=...`,
 * `jarvis://colab?url=...&token=...` lub `https://<host>#token=...&model=...`). Bezpieczny dla ES2019 / Chrome 79.
 */
export function parseColabPairingInput(raw: string): ColabPairingParsed {
  let trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { ok: false, url: "", token: "", model: "", error: "Wklej kod parowania jarvis-colab://… z komórki Google Colab." };
  }
  // Wyłuskaj czysty link parowania, nawet jeśli skopiowano wokół niego tekst/cudzysłowy
  const embedded = trimmed.match(/(jarvis-colab(?:-http)?:\/\/[^\s"'<>]+|jarvis:\/\/colab\?[^\s"'<>]+)/i);
  if (embedded) trimmed = embedded[1].trim();
  // Obsługa alternatywnego deep-linka `jarvis://colab?pairing=...` lub `jarvis://colab?url=...&token=...`
  if (/^jarvis:\/\/colab(?:\?|$)/i.test(trimmed)) {
    try {
      const ju = new URL(trimmed);
      const inner = (ju.searchParams.get("pairing") || "").trim();
      if (inner) return parseColabPairingInput(inner);
      const rawUrl = (ju.searchParams.get("url") || "").trim();
      const rawToken = (ju.searchParams.get("token") || "").trim();
      const rawModel = (ju.searchParams.get("model") || "").trim();
      if (rawUrl) {
        const cleanBase = rawUrl.replace(/\/+$/, "").replace(/\/v1(?:\/chat\/completions)?$/i, "");
        if (!rawToken) {
          return { ok: false, url: cleanBase, token: "", model: rawModel, error: "Kod parowania nie zawiera tokenu sesji (?token=…)." };
        }
        return { ok: true, url: cleanBase, token: rawToken, model: rawModel };
      }
    } catch {
      /* spadnij do standardowego parsera */
    }
  }
  const normalized = trimmed
    .replace(/^jarvis-colab-http:\/\//i, "http://")
    .replace(/^jarvis-colab:\/\//i, "https://");
  try {
    const u = new URL(normalized.includes("://") ? normalized : `https://${normalized}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") {
      return { ok: false, url: "", token: "", model: "", error: "Nieprawidłowy protokół adresu Google Colab." };
    }
    let token = (u.searchParams.get("token") || "").trim();
    let model = (u.searchParams.get("model") || "").trim();
    if (u.hash) {
      const hp = new URLSearchParams(u.hash.replace(/^#/, ""));
      if (!token) token = (hp.get("token") || "").trim();
      if (!model) model = (hp.get("model") || "").trim();
    }
    const cleanPath = u.pathname.replace(/\/+$/, "").replace(/\/v1(?:\/chat\/completions)?$/i, "");
    const url = `${u.protocol}//${u.host}${cleanPath}`;
    if (!token) {
      return { ok: false, url, token: "", model, error: "Kod parowania nie zawiera tokenu sesji (?token=…)." };
    }
    return { ok: true, url, token, model };
  } catch {
    return { ok: false, url: "", token: "", model: "", error: "Niepoprawny format kodu parowania Google Colab." };
  }
}

export interface ColabHealthResult {
  ok: boolean;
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
  voiceTts?: boolean;
  voiceAsr?: boolean;
  ttsVoice?: string;
  error?: string;
}

export async function probeColabHealth(url: string, token: string, timeoutMs = 4500): Promise<ColabHealthResult> {
  const base = String(url || "").trim().replace(/\/+$/, "");
  const tok = String(token || "").trim();
  if (!base || !tok) return { ok: false, error: "Brak adresu lub tokenu sesji Colab." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/health`, {
      headers: {
        Authorization: `Bearer ${tok}`,
        "X-Colab-Token": tok,
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Serwer Colab odrzucił połączenie (HTTP ${res.status}). Sprawdź, czy komórka nadal działa.` };
    }
    const data = await res.json().catch(() => null);
    if (!data?.ok) return { ok: false, error: "Nieprawidłowa odpowiedź /health z Google Colab." };
    return {
      ok: true,
      gpu: data.gpu || "Google Colab GPU",
      vramGb: typeof data.vram_gb === "number" ? data.vram_gb : undefined,
      vramUsedGb: typeof data.vram_used_gb === "number" ? data.vram_used_gb : undefined,
      vramFreeGb: typeof data.vram_free_gb === "number" ? data.vram_free_gb : undefined,
      model: data.model || undefined,
      engine: typeof data.engine === "string" ? data.engine : undefined,
      turboActive: typeof data.turbo_active === "boolean" ? data.turbo_active : undefined,
      driveCache: typeof data.drive_cache === "boolean" ? data.drive_cache : undefined,
      uncensored: typeof data.uncensored === "boolean" ? data.uncensored : undefined,
      visionReady: typeof data.vision_ready === "boolean" ? data.vision_ready : undefined,
      imageGenReady: typeof data.image_gen_ready === "boolean" ? data.image_gen_ready : undefined,
      imageGenModel: typeof data.image_gen_model === "string" ? data.image_gen_model : undefined,
      sessionId: typeof data.session_id === "string" ? data.session_id : undefined,
      uptimeSec: typeof data.uptime_sec === "number" ? data.uptime_sec : undefined,
      idleMin: typeof data.idle_min === "number" ? data.idle_min : undefined,
      idleStopMin: typeof data.idle_stop_min === "number" ? data.idle_stop_min : undefined,
      cuSpent: (String(data.cu_measurement || "").startsWith("estimated") && typeof data.cu_spent_estimated === "number")
          ? data.cu_spent_estimated
          : (data.cu_measurement == null && typeof data.cu_spent === "number")
            ? data.cu_spent
            : undefined,
      cuMeasurement: String(data.cu_measurement || "").startsWith("estimated") || (data.cu_measurement == null && typeof data.cu_spent === "number")
          ? "estimated" : "unknown",
      cuLimit: typeof data.cu_limit === "number" ? data.cu_limit : undefined,
      cuRatePerHour: typeof data.cu_rate_per_hour_estimated === "number" ? data.cu_rate_per_hour_estimated : undefined,
      requestsCount: typeof data.requests_count === "number" ? data.requests_count : undefined,
      tokensGenerated: typeof data.tokens_generated === "number" ? data.tokens_generated : undefined,
      tokensPerSec: typeof data.tokens_per_sec === "number" ? data.tokens_per_sec : undefined,
      expiresInMin: typeof data.expires_in_min === "number" ? data.expires_in_min : undefined,
      voiceTts: typeof data.voice_tts === "boolean" ? data.voice_tts : undefined,
      voiceAsr: typeof data.voice_asr === "boolean" ? data.voice_asr : undefined,
      ttsVoice: typeof data.tts_voice === "string" ? data.tts_voice : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Brak połączenia z adresem Colab." };
  } finally {
    clearTimeout(timer);
  }
}

/** Zdalnie zatrzymaj aktywny serwer Google Colab GPU (POST /api/shutdown), aby natychmiast przestać spalać CU. */
export async function shutdownColabRemote(
  url: string,
  token: string,
  timeoutMs = 5000,
): Promise<{ ok: boolean; cuSpent?: number; cuMeasurement?: "estimated"; error?: string }> {
  const base = String(url || "").trim().replace(/\/+$/, "");
  const tok = String(token || "").trim();
  if (!base || !tok) return { ok: false, error: "Brak aktywnego połączenia z Google Colab." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/shutdown`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tok}`,
        "X-Colab-Token": tok,
      },
      body: "{}",
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; cu_spent?: number; cu_spent_measured?: number; cu_spent_estimated?: number; cu_measurement?: string } | null;
    const estimated = typeof data?.cu_spent_estimated === "number"
      ? data.cu_spent_estimated
      : (data?.cu_measurement == null && typeof data?.cu_spent === "number") ? data.cu_spent : undefined;
    return {
      ok: Boolean(data?.ok ?? true),
      cuSpent: estimated,
      ...(estimated !== undefined ? { cuMeasurement: "estimated" as const } : {}),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Błąd sieci przy zatrzymywaniu Colab." };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLiveTokenForRest(baseUrl: string, explicitToken?: string): Promise<string> {
  const tok = String(explicitToken || "").trim();
  if (tok) return tok;
  const base = normalizeLiveBaseUrl(baseUrl);
  if (!base || isStandaloneMobileRuntime() || !isLoopbackHostUrl(base)) return "";
  try {
    const r = await fetchTimeout(`${base}/api/session`, { headers: { "X-Live-Client": "jarvis-ui" } }, 3000);
    if (!r.ok) return "";
    const d = (await r.json()) as { token?: string };
    return String(d?.token || "").trim();
  } catch {
    return "";
  }
}

export async function connectLiveServerToColab(
  liveBaseUrl: string,
  liveToken: string,
  pairing: string,
): Promise<{ ok: boolean; colab?: any; error?: string }> {
  const base = normalizeLiveBaseUrl(liveBaseUrl);
  if (!base) return { ok: false, error: "Tryb Standalone Mobile — brak sparowanego hosta :3230." };
  const tok = await resolveLiveTokenForRest(base, liveToken);
  if (!tok) return { ok: false, error: "Serwer JARVIS Live nie odpowiada lokalnie ani z tokenem parowania." };
  try {
    const res = await fetchTimeout(`${base}/api/colab/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildBridgeAuthHeaders(tok, false) },
      body: JSON.stringify({ pairing }),
    }, 25_000);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { ok: false, error: data?.error || `HTTP ${res.status}` };
    return { ok: true, colab: data.colab };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Błąd sieci JARVIS Live" };
  }
}

export async function disconnectLiveServerFromColab(
  liveBaseUrl: string,
  liveToken: string,
): Promise<{ ok: boolean; error?: string }> {
  const base = normalizeLiveBaseUrl(liveBaseUrl);
  if (!base) return { ok: false };
  const tok = await resolveLiveTokenForRest(base, liveToken);
  if (!tok) return { ok: false };
  try {
    const res = await fetchTimeout(`${base}/api/colab/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildBridgeAuthHeaders(tok, false) },
      body: "{}",
    }, 5000);
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

/** Pobierz aktywny link parowania Google Colab z zaufanego serwera JARVIS Live (:3230) — do autonomicznego auto-dodawania między Ubuntu i Androidem. */
export async function fetchLiveServerColabPairing(
  liveBaseUrl: string,
  liveToken: string,
  timeoutMs = 2000,
): Promise<{ ok: boolean; connected: boolean; pairing: string }> {
  const base = normalizeLiveBaseUrl(liveBaseUrl);
  if (!base) return { ok: false, connected: false, pairing: "" };
  const tok = await resolveLiveTokenForRest(base, liveToken);
  if (!tok) return { ok: false, connected: false, pairing: "" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/colab/pairing`, {
      headers: buildBridgeAuthHeaders(tok, false),
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, connected: false, pairing: "" };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; connected?: boolean; pairing?: string } | null;
    return {
      ok: Boolean(data?.ok),
      connected: Boolean(data?.connected && data?.pairing),
      pairing: String(data?.pairing || "").trim(),
    };
  } catch {
    return { ok: false, connected: false, pairing: "" };
  } finally {
    clearTimeout(timer);
  }
}

export class JarvisLiveClient {
  private baseUrl: string;
  private token = "";
  private sessionId: string;
  private ws: WebSocket | null = null;
  private inCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private playHead = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private activeTurnId = 0;
  private ttsEndedForTurn = false;
  private pendingPlaybackTurnId = 0;
  private muted = false;
  private closed = false;
  private captureInFlight = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private peerSyncTimer: ReturnType<typeof setInterval> | null = null;
  private mode: LiveMode = "auto";
  private persona: LivePersona = "natural";
  private transcript: LiveTranscriptItem[] = [];
  private streamingAssistantId: string | null = null;
  private diagnostics: LiveDiagnostics;

  constructor(
    private callbacks: JarvisLiveCallbacks,
    opts: { baseUrl?: string; token?: string; sessionId?: string; mode?: LiveMode; persona?: LivePersona } = {},
  ) {
    this.baseUrl = normalizeLiveBaseUrl(opts.baseUrl);
    this.token = (opts.token || "").trim();
    this.mode = opts.mode || "auto";
    this.persona = opts.persona || "natural";
    this.sessionId = opts.sessionId || this.loadOrCreateSessionId();
    this.diagnostics = {
      connection: "disconnected",
      mode: this.mode.toUpperCase(),
      model: "—",
      provider: "ollama",
      ttsEngine: "auto",
      asrEngine: "auto",
      vadMs: 0,
      asrMs: 0,
      ttftMs: 0,
      ttsFirstChunkMs: 0,
      totalFirstAudioMs: 0,
      bargeInStopMs: null,
      fellBack: false,
      fallbackReason: null,
      gpuName: "CPU-only",
      gpuUtilPct: null,
      gpuVramUsedMb: 0,
      gpuVramTotalMb: 0,
      memoryBackend: "sqlite",
      memoriesCount: 0,
      sessionsCount: 0,
    };
  }

  private loadOrCreateSessionId(): string {
    try {
      const existing = sessionStorage.getItem("jarvis.live.sessionId");
      if (existing) return existing;
      const fresh = `live_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      sessionStorage.setItem("jarvis.live.sessionId", fresh);
      return fresh;
    } catch {
      return `live_${Date.now()}`;
    }
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getDiagnostics(): LiveDiagnostics {
    return { ...this.diagnostics };
  }

  private updateDiag(patch: Partial<LiveDiagnostics>): void {
    this.diagnostics = { ...this.diagnostics, ...patch };
    this.callbacks.onDiagnostics(this.getDiagnostics());
  }

  setBaseUrlAndToken(baseUrl: string, token?: string): void {
    const nextUrl = normalizeLiveBaseUrl(baseUrl);
    if (nextUrl) this.baseUrl = nextUrl;
    if (token !== undefined && token.trim()) {
      this.token = token.trim();
    }
  }

  sendSessionResume(lastTurnId = 0): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "session_resume", sessionId: this.sessionId, lastTurnId }));
      } catch {
        /* ignore */
      }
    }
  }

  private async ensureAuthToken(): Promise<string> {
    if (this.token) return this.token;
    if (!this.baseUrl) {
      throw new Error("Brak sparowanego hosta JARVIS Live (:3230). Tryb Standalone używa bezpośrednio Colab/Modal/Chmury.");
    }
    const d = desktop();
    if (d?.ensureLocalLive && isLoopbackHostUrl(this.baseUrl) && !isStandaloneMobileRuntime()) {
      const res = await d.ensureLocalLive(this.baseUrl).catch(() => null);
      if (res?.ok && res.token) {
        this.token = res.token;
        return this.token;
      }
    }
    if (isStandaloneMobileRuntime() || !isLoopbackHostUrl(this.baseUrl)) {
      throw new Error("Wymagany token mostka hosta (:3230) — sparuj telefon Magic Linkiem lub kodem QR.");
    }
    const r = await fetchTimeout(`${this.baseUrl}/api/session`, {
      headers: { "X-Live-Client": "jarvis-ui" },
    }, 3000);
    if (!r.ok) throw new Error(`Brak dostępu do sesji Jarvis Live (HTTP ${r.status}). Na telefonie APK wklej kod parowania z komputera w Ustawienia → Głos.`);
    const data = (await r.json()) as { token?: string };
    if (!data?.token) throw new Error("Serwer Jarvis Live nie zwrócił tokenu sesji.");
    this.token = data.token;
    return this.token;
  }

  async connect(): Promise<void> {
    this.closed = false;
    this.updateDiag({ connection: this.reconnectAttempts > 0 ? "reconnecting" : "connecting" });
    this.callbacks.onState(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");

    const tok = await this.ensureAuthToken();
    if (this.closed) return;
    if (!this.baseUrl) {
      throw new Error("Brak aktywnego adresu JARVIS Live (:3230).");
    }
    const wsBase = this.baseUrl.replace(/^http/i, "ws");
    const effectiveAutonomy = store.settings.requireConsentAlways === true ? "STANDARD" : (store.settings.autonomyProfile || "STANDARD");
    // Bezpieczeństwo: brak tokenu w URL WebSocket — autoryzacja leci natychmiast po otwarciu gniazda ramką `{ type: "auth", token }`.
    const wsUrl = `${wsBase}/ws/live?sessionId=${encodeURIComponent(this.sessionId)}&persona=${encodeURIComponent(this.persona)}&autonomy=${encodeURIComponent(effectiveAutonomy)}`;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      this.ws = ws;
      let handshakeTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
        handshakeTimer = undefined;
        if (!settled) {
          settled = true;
          try { ws.close(); } catch { /* ignore */ }
          reject(new Error("Przekroczono czas połączenia WebSocket z JARVIS Live (timeout 5s)."));
        }
      }, 5000);
      const clearHandshake = () => {
        if (handshakeTimer !== undefined) {
          clearTimeout(handshakeTimer);
          handshakeTimer = undefined;
        }
      };

      ws.onopen = () => {
        clearHandshake();
        this.reconnectAttempts = 0;
        const currentAutonomy = store.settings.requireConsentAlways === true ? "STANDARD" : (store.settings.autonomyProfile || "STANDARD");
        ws.send(JSON.stringify({ type: "auth", token: tok, client: "jarvis-ui" }));
        ws.send(JSON.stringify({ type: "config", mode: this.mode, persona: this.persona, muted: this.muted }));
        ws.send(JSON.stringify({ type: "set_autonomy", autonomyProfile: currentAutonomy }));
        void collectLocalPeerTelemetry().then((tele) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "peer_hello", peerId: `${tele.role}_${this.sessionId}`, ...tele }));
          }
        }).catch(() => {});
        if (this.peerSyncTimer) clearInterval(this.peerSyncTimer);
        if (isIncognitoActive() && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "set_incognito", enabled: true }));
        }
        this.peerSyncTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          void collectLocalPeerTelemetry().then((tele) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "peer_state_sync", ...tele }));
            }
          }).catch(() => {});
        }, 15_000);
        void this.startAudioCapture().catch((err) => {
          this.callbacks.onState("listening", `Mikrofon niedostępny (${err instanceof Error ? err.message : "brak uprawnień"}) — możesz wpisywać polecenia na dole.`);
        });
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (ev) => this.handleMessage(ev);

      ws.onerror = () => {
        clearHandshake();
        if (!settled) {
          settled = true;
          reject(new Error("Nie udało się połączyć z serwerem JARVIS Live (:3230)."));
        }
      };

      ws.onclose = (ev) => {
        clearHandshake();
        if (this.peerSyncTimer) {
          clearInterval(this.peerSyncTimer);
          this.peerSyncTimer = null;
        }
        this.flushPlayback();
        if (this.closed) {
          this.updateDiag({ connection: "disconnected" });
          return;
        }
        if (ev && ev.code === 4401) {
          this.updateDiag({ connection: "error" });
          this.callbacks.onState("error", "Odrzucono autoryzację mostka JARVIS Live (4401) — odśwież kod parowania.");
          if (!settled) {
            settled = true;
            reject(new Error("Niepoprawny token autoryzacji mostka (4401)."));
          }
          return;
        }
        if (isLoopbackHostUrl(this.baseUrl) && !isStandaloneMobileRuntime()) {
          this.token = "";
        }
        this.scheduleReconnect();
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    if (this.reconnectAttempts >= 5) {
      this.updateDiag({ connection: "error" });
      this.callbacks.onState("error", "Utracono połączenie z JARVIS Live (:3230) po 5 próbach ponowienia.");
      return;
    }
    this.reconnectAttempts += 1;
    const delayMs = Math.min(8000, 1000 * Math.pow(2, this.reconnectAttempts - 1));
    this.updateDiag({ connection: "reconnecting" });
    this.callbacks.onState("reconnecting", `Ponawiam połączenie (#${this.reconnectAttempts}) za ${Math.round(delayMs / 1000)} s…`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed) void this.connect().catch(() => this.scheduleReconnect());
    }, delayMs);
  }

  private sendPlaybackDone(turnId: number): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "playback_done", turnId }));
      } catch {
        /* ignore */
      }
    }
  }

  private handleMessage(ev: MessageEvent): void {
    if (ev.data instanceof ArrayBuffer) {
      this.handleBinaryAudio(ev.data);
      return;
    }
    let msg: any;
    try {
      msg = JSON.parse(String(ev.data || "{}"));
    } catch {
      return;
    }

    switch (msg.type) {
      case "session_ready": {
        this.activeTurnId = 0;
        this.ttsEndedForTurn = false;
        this.pendingPlaybackTurnId = 0;
        const restored = Array.isArray(msg.restoredTurns) ? msg.restoredTurns : [];
        this.transcript = restored.map((t: any, i: number) => ({
          id: `restored_${t.id ?? i}`,
          role: t.role === "assistant" ? "assistant" : "user",
          text: String(t.spokenText || t.content || ""),
          interrupted: Boolean(t.interrupted),
          mode: t.mode,
          model: t.model,
          at: Number(t.createdAt || Date.now()),
        }));
        this.callbacks.onTranscript([...this.transcript]);
        const hw = msg.hardware || {};
        const mem = msg.memory || {};
        this.updateDiag({
          connection: "listening",
          mode: String(msg.activeMode || this.mode).toUpperCase(),
          gpuName: hw.gpu?.name || "CPU-only",
          gpuUtilPct: hw.gpu?.utilizationPct ?? null,
          gpuVramUsedMb: hw.gpu?.vramUsedMb || 0,
          gpuVramTotalMb: hw.gpu?.vramTotalMb || 0,
          memoryBackend: mem.backend || "sqlite",
          memoriesCount: mem.memoriesCount || 0,
          sessionsCount: mem.sessionsCount || 0,
        });
        this.callbacks.onState("listening");
        break;
      }

      case "vad_state":
        if (msg.state === "barge_in") {
          this.flushPlayback();
          this.callbacks.onState("barge_in", "Przerwano — słucham…");
        } else if (msg.state === "speech_start") {
          this.callbacks.onState("listening", "Wykryto mowę…");
        } else if (msg.state === "speech_end") {
          this.callbacks.onState("thinking", "Rozpoznaję mowę…");
        }
        break;

      case "asr_final": {
        const turnId = Number(msg.turnId || 0);
        if (turnId > 0 && turnId < this.activeTurnId) return;
        if (turnId > this.activeTurnId) this.activeTurnId = turnId;
        this.streamingAssistantId = null;
        this.transcript.push({
          id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          text: String(msg.text || ""),
          at: Date.now(),
        });
        if (this.transcript.length > 60) this.transcript = this.transcript.slice(-60);
        this.callbacks.onTranscript([...this.transcript]);
        this.updateDiag({ asrMs: Number(msg.asrMs || 0), asrEngine: String(msg.engine || "auto"), connection: "thinking" });
        this.callbacks.onState("thinking");
        break;
      }

      case "route_decision":
        this.updateDiag({
          mode: String(msg.mode || "FAST"),
          model: String(msg.model || "—"),
          provider: String(msg.provider || "ollama"),
        });
        break;

      case "llm_token": {
        const turnId = Number(msg.turnId || 0);
        if (turnId < this.activeTurnId) return;
        if (!this.streamingAssistantId) {
          this.streamingAssistantId = `a_${turnId}`;
          this.transcript.push({
            id: this.streamingAssistantId,
            role: "assistant",
            text: String(msg.full || msg.delta || ""),
            mode: this.diagnostics.mode,
            model: this.diagnostics.model,
            at: Date.now(),
          });
        } else {
          const last = this.transcript.find((item) => item.id === this.streamingAssistantId);
          if (last) last.text = String(msg.full || (last.text + String(msg.delta || "")));
        }
        this.callbacks.onTranscript([...this.transcript]);
        break;
      }

      case "tts_start": {
        const turnId = Number(msg.turnId || 0);
        if (turnId > 0 && turnId < this.activeTurnId) return;
        if (turnId > this.activeTurnId) this.activeTurnId = turnId;
        this.ttsEndedForTurn = false;
        this.pendingPlaybackTurnId = this.activeTurnId;
        this.updateDiag({ connection: "speaking" });
        this.callbacks.onState("speaking");
        break;
      }

      case "tts_end": {
        const turnId = Number(msg.turnId || 0);
        if (turnId > 0 && turnId < this.activeTurnId) return;
        this.streamingAssistantId = null;
        this.ttsEndedForTurn = true;
        const doneTurn = turnId > 0 ? turnId : this.pendingPlaybackTurnId;
        this.pendingPlaybackTurnId = doneTurn;
        if (this.activeSources.length === 0) {
          this.ttsEndedForTurn = false;
          this.sendPlaybackDone(doneTurn);
          this.updateDiag({ connection: "listening" });
          this.callbacks.onState("listening");
        }
        break;
      }

      case "barge_in_ack": {
        const nextTurn = Number(msg.newTurnId || this.activeTurnId + 1);
        if (nextTurn >= this.activeTurnId) this.activeTurnId = nextTurn;
        this.flushPlayback();
        if (this.streamingAssistantId) {
          const last = this.transcript.find((item) => item.id === this.streamingAssistantId);
          if (last) {
            if (msg.spokenPrefix) last.text = String(msg.spokenPrefix);
            last.interrupted = true;
          }
          this.streamingAssistantId = null;
          this.callbacks.onTranscript([...this.transcript]);
        }
        this.updateDiag({
          bargeInStopMs: typeof msg.stopLatencyMs === "number" ? msg.stopLatencyMs : 0,
          connection: "barge_in",
        });
        this.callbacks.onBargeIn?.({
          spokenPrefix: String(msg.spokenPrefix || ""),
          stopLatencyMs: Number(msg.stopLatencyMs || 0),
        });
        this.callbacks.onState("barge_in", "✋ Przerwano — słucham…");
        break;
      }

      case "tool_confirmation_required":
        this.callbacks.onConfirmation({
          confirmationId: String(msg.confirmationId || ""),
          tool: String(msg.tool || ""),
          args: (msg.args && typeof msg.args === "object") ? msg.args : {},
          risk: String(msg.risk || "high"),
          summary: String(msg.summary || ""),
          expiresAt: Number(msg.expiresAt || Date.now() + 60_000),
        });
        break;

      case "tool_result":
        if (msg.confirmationId) this.callbacks.onConfirmation(null);
        break;

      case "autonomy_mode_changed":
        this.callbacks.onAutonomyModeChanged?.({
          unrestricted: Boolean(msg.unrestricted),
          source: msg.source ? String(msg.source) : undefined,
          hardBarriersIntact: msg.hardBarriersIntact !== false,
        });
        break;

      case "ui_action":
        if (msg.action && typeof msg.action === "object") {
          this.callbacks.onUiAction?.(msg.action as { type: string; moduleId?: string; [k: string]: unknown });
        }
        break;

      case "stance_changed":
        if (msg.stance === "execute_now" || msg.stance === "companion_debate") {
          this.callbacks.onStanceChanged?.(msg.stance);
        }
        break;

      case "incognito_changed":
        this.callbacks.onIncognitoChanged?.(Boolean(msg.enabled));
        break;

      case "memory_saved":
        if (Array.isArray(msg.items)) {
          this.callbacks.onMemorySaved?.(msg.items);
          this.updateDiag({ memoriesCount: this.diagnostics.memoriesCount + msg.items.length });
        }
        break;

      case "metrics": {
        const hw = msg.hardware || {};
        const mem = msg.memory || {};
        this.updateDiag({
          vadMs: Number(msg.vadMs || 0),
          asrMs: Number(msg.asrMs || 0),
          ttftMs: Number(msg.ttftMs || 0),
          ttsFirstChunkMs: Number(msg.ttsFirstChunkMs || 0),
          totalFirstAudioMs: Number(msg.totalFirstAudioMs || 0),
          bargeInStopMs: msg.bargeInStopMs ?? this.diagnostics.bargeInStopMs,
          mode: String(msg.activeMode || this.diagnostics.mode),
          model: String(msg.activeModel || this.diagnostics.model),
          provider: String(msg.activeProvider || this.diagnostics.provider),
          ttsEngine: String(msg.ttsEngine || this.diagnostics.ttsEngine),
          asrEngine: String(msg.asrEngine || this.diagnostics.asrEngine),
          fellBack: Boolean(msg.fellBack),
          fallbackReason: msg.fallbackReason ? String(msg.fallbackReason) : null,
          gpuName: hw.gpu?.name || this.diagnostics.gpuName,
          gpuUtilPct: hw.gpu?.utilizationPct ?? this.diagnostics.gpuUtilPct,
          gpuVramUsedMb: hw.gpu?.vramUsedMb ?? this.diagnostics.gpuVramUsedMb,
          gpuVramTotalMb: hw.gpu?.vramTotalMb ?? this.diagnostics.gpuVramTotalMb,
          memoryBackend: mem.backend || this.diagnostics.memoryBackend,
          memoriesCount: mem.memoriesCount ?? this.diagnostics.memoriesCount,
          sessionsCount: mem.sessionsCount ?? this.diagnostics.sessionsCount,
        });
        break;
      }

      case "cortex_state":
        if (msg.state) publishDualCortexState(msg.state as DualCortexStateSnapshot);
        break;

      case "cortex_step":
        publishDualCortexStep({
          phase: String(msg.phase || "step"),
          kind: String(msg.kind || ""),
          detail: String(msg.detail || ""),
          ok: msg.ok !== false,
          at: Number(msg.at || Date.now()),
        } satisfies DualCortexStepEvent);
        break;

      case "cortex_handoff_received":
        if (msg.item) publishDualCortexHandoff(msg.item as DualCortexDropItem);
        break;

      case "peer_rpc_request": {
        const reqId = String(msg.requestId || "");
        const action = String(msg.action || "");
        const args = (msg.args && typeof msg.args === "object") ? (msg.args as Record<string, unknown>) : {};
        void handleLocalPeerRpcRequest(action, args).then((result) => {
          if (this.ws?.readyState === WebSocket.OPEN && reqId) {
            this.ws.send(JSON.stringify({ type: "peer_rpc_result", requestId: reqId, result }));
          }
        });
        break;
      }

      case "error":
        this.callbacks.onState("error", String(msg.message || "Błąd silnika JARVIS Live."));
        break;
    }
  }

  private handleBinaryAudio(buf: ArrayBuffer): void {
    const packet = parsePcmAudioPacket(buf);
    if (!packet) return;
    // Odrzuć w 0 ms przestarzałe ramki z przerwanego turnId (barge-in!)
    if (packet.turnId < this.activeTurnId) return;
    this.enqueuePcmPlayback(packet.pcm16, packet.sampleRate);
  }

  private enqueuePcmPlayback(pcm: Int16Array, sampleRate = 24000): void {
    const AudioCtx =
      typeof AudioContext !== "undefined"
        ? AudioContext
        : typeof window !== "undefined"
          ? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
    if (!this.outCtx && AudioCtx) {
      try {
        this.outCtx = new AudioCtx();
        this.playHead = this.outCtx.currentTime;
      } catch {
        return;
      }
    }
    if (!this.outCtx) return;
    if (this.outCtx.state === "suspended") {
      void this.outCtx.resume().catch(() => {});
    }
    const f32 = new Float32Array(pcm.length);
    let sumSq = 0;
    for (let i = 0; i < pcm.length; i++) {
      f32[i] = pcm[i] / 32768;
      sumSq += f32[i] * f32[i];
    }
    setLevel(Math.min(1, Math.sqrt(sumSq / Math.max(1, f32.length)) * 3));
    const audioBuf = this.outCtx.createBuffer(1, f32.length, sampleRate);
    audioBuf.copyToChannel(f32, 0);
    const src = this.outCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(this.outCtx.destination);
    const now = this.outCtx.currentTime;
    if (this.playHead < now) this.playHead = now;
    src.start(this.playHead);
    this.playHead += audioBuf.duration;
    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
      if (this.activeSources.length === 0) {
        setLevel(0);
        if (this.ttsEndedForTurn) {
          this.ttsEndedForTurn = false;
          this.sendPlaybackDone(this.pendingPlaybackTurnId);
          if (!this.closed) {
            this.updateDiag({ connection: "listening" });
            this.callbacks.onState("listening");
          }
        }
      }
    };
    this.activeSources.push(src);
  }

  flushPlayback(): void {
    this.ttsEndedForTurn = false;
    for (const s of this.activeSources) {
      s.onended = null;
      try { s.stop(); } catch { /* ignore */ }
    }
    this.activeSources = [];
    if (this.outCtx) this.playHead = this.outCtx.currentTime;
    setLevel(0);
  }

  private async startAudioCapture(): Promise<void> {
    if (this.captureInFlight || this.stream || this.closed || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    this.captureInFlight = true;
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: micAudioConstraints({
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }),
      });
      if (this.closed) {
        for (const track of acquired.getTracks()) {
          try { track.stop(); } catch { /* ignore */ }
        }
        return;
      }
      this.stream = acquired;
      const AudioCtx =
        typeof AudioContext !== "undefined"
          ? AudioContext
          : typeof window !== "undefined"
            ? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            : undefined;
      if (!AudioCtx) return;
      this.inCtx = new AudioCtx();
      if (this.inCtx.state === "suspended") {
        void this.inCtx.resume().catch(() => {});
      }
      this.source = this.inCtx.createMediaStreamSource(this.stream);
      // 1024 próbki @ 48kHz ≈ 21 ms, strumieniowane ciągle binarnie jako PCM16 16 kHz (zero czekania na koniec zdania!)
      this.processor = this.inCtx.createScriptProcessor(1024, 1, 1);
      const inRate = this.inCtx.sampleRate;
      this.processor.onaudioprocess = (ev) => {
        if (this.muted || this.ws?.readyState !== WebSocket.OPEN) return;
        const input = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / Math.max(1, input.length));
        if (this.activeSources.length === 0) setLevel(Math.min(1, rms * 4));
        const pcm = downsampleFloatToPcm16(input, inRate, 16000);
        this.ws.send(pcm.buffer);
      };
      this.source.connect(this.processor);
      this.processor.connect(this.inCtx.destination);
    } finally {
      this.captureInFlight = false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) setLevel(0);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "config", muted }));
    }
  }

  setMode(mode: LiveMode): void {
    this.mode = mode;
    this.updateDiag({ mode: mode.toUpperCase() });
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "config", mode }));
    }
  }

  setPersona(persona: LivePersona): void {
    this.persona = persona;
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "config", persona }));
    }
  }

  setStance(stance: "companion_debate" | "execute_now"): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "set_stance", stance }));
    }
  }

  setIncognito(enabled: boolean): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "set_incognito", enabled: Boolean(enabled) }));
    }
  }

  syncAutonomyProfile(profile: string): void {
    const clean = store.settings.requireConsentAlways === true ? "STANDARD" : String(profile || "STANDARD").trim().toUpperCase();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "set_autonomy", autonomyProfile: clean }));
    }
  }

  sendBargeIn(): void {
    this.flushPlayback();
    this.activeTurnId += 1;
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "barge_in" }));
    }
  }

  sendTextTurn(text: string): void {
    const clean = text.trim();
    if (!clean || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "text_turn", text: clean, mode: this.mode }));
  }

  confirmTool(confirmationId: string, approved: boolean): void {
    this.callbacks.onConfirmation(null);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "confirm_tool", confirmationId, approved }));
    }
  }

  // === REST API pamięci długoterminowej (podgląd / edycja / usuwanie z UI Live) ===
  async listMemories(query = ""): Promise<LiveMemoryItem[]> {
    const tok = await this.ensureAuthToken();
    const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
    const res = await fetchTimeout(`${this.baseUrl}/api/memory${qs}`, {
      headers: buildBridgeAuthHeaders(tok, false),
    }, 6000);
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: LiveMemoryItem[] };
    return Array.isArray(data.items) ? data.items : [];
  }

  async updateMemory(id: string, content: string): Promise<LiveMemoryItem | null> {
    const tok = await this.ensureAuthToken();
    const res = await fetchTimeout(`${this.baseUrl}/api/memory/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...buildBridgeAuthHeaders(tok, false) },
      body: JSON.stringify({ content }),
    }, 6000);
    if (!res.ok) return null;
    const data = (await res.json()) as { item?: LiveMemoryItem };
    return data.item || null;
  }

  async deleteMemory(id: string): Promise<boolean> {
    const tok = await this.ensureAuthToken();
    const res = await fetchTimeout(`${this.baseUrl}/api/memory/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: buildBridgeAuthHeaders(tok, false),
    }, 6000);
    return res.ok;
  }

  disconnect(): void {
    this.closed = true;
    if (this.peerSyncTimer) {
      clearInterval(this.peerSyncTimer);
      this.peerSyncTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.flushPlayback();
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      void this.inCtx?.close();
      void this.outCtx?.close();
      this.ws?.close(1000, "Client closed");
    } catch {
      /* ignore */
    }
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.inCtx = null;
    this.outCtx = null;
    this.ws = null;
  }
}
