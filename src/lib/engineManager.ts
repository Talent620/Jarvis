/**
 * JARVIS Engine Manager — jeden centralny rejestr i kontroler cyklu życia wszystkich silników:
 *  1. colab        — Google Colab GPU
 *  2. modal        — Modal Serverless GPU
 *  3. gemini-live  — Gemini Live Native Audio (WebSocket)
 *  4. ollama       — Ollama Local (:11434)
 *  5. jarvis-live  — JARVIS Live Voice (:3230)
 *  6. whisper-stt  — Whisper STT (Colab GPU / :3230 / Groq / WebSpeech)
 *  7. tts          — TTS (Colab Neural / Modal Voice / ElevenLabs / Gemini / System PL)
 *  8. forge        — JARVIS Forge (:3220)
 *  9. antigravity  — Antigravity K53 (QEMU + jarvis-laptop MCP)
 *
 * Własności:
 *  - Blokada jednoinstancyjna (single-flight mutex per engine): nigdy nie uruchamia duplikatu usługi.
 *  - Automatyczny fallback przy błędzie startu/pracy.
 *  - Ścisłe rozdzielenie silnika rozmowy audio od silnika rozumowania, STT i TTS.
 *  - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez Unicode property escapes.
 */
import { store } from "./store";
import { desktop } from "./desktop";
import { fetchTimeout } from "./http";
import { primaryKey } from "./keys";
import { resolveProvider, isColabModalEndpoint } from "./brain";
import {
  checkActiveColabHealth,
  getColabStatus,
  isColabConfigured,
} from "./colabConnect";
import {
  getLastWorkingColabConfig,
  hasColabApiCredentials,
  startAndConnectColabAuto,
  stopActiveColabRuntime,
} from "./colabAutoLauncher";
import {
  isModalServerlessUrl,
  wakeModalGpu,
} from "./modalControl";
import { normalizeModalVoiceUrl } from "./modalVoice";
import { isColabVoiceAsrReady, isColabVoiceTtsReady } from "./colabVoice";
import {
  probeJarvisLiveHealth,
} from "./jarvisLiveClient";
import { detectOllama } from "./privateMode";
import { activeVoiceLabel, resolveVoiceMode, stopSpeaking } from "./voice";
import { FORGE_DEFAULT_URL } from "./forgeClient";
import {
  getPreferredLiveBridgeUrl,
  isLoopbackHostUrl,
  isStandaloneMobileRuntime,
} from "./hostBridgeResolver";

export type ManagedEngineId =
  | "colab"
  | "modal"
  | "gemini-live"
  | "ollama"
  | "jarvis-live"
  | "whisper-stt"
  | "tts"
  | "forge"
  | "antigravity";

export type ManagedEngineStatus = "OFF" | "STARTING" | "READY" | "BUSY" | "ERROR";
export type ManagedEngineCategory = "brain" | "audio" | "stt" | "tts" | "agent";

export interface ManagedEngineState {
  id: ManagedEngineId;
  label: string;
  category: ManagedEngineCategory;
  status: ManagedEngineStatus;
  model: string;
  gpu: string | null;
  vramUsedGb: number | null;
  vramTotalGb: number | null;
  startedAt: number | null;
  uptimeSec: number;
  latencyMs: number | null;
  errorCount: number;
  lastError: string | null;
  fallbackId: ManagedEngineId | null;
  canStart: boolean;
  canStop: boolean;
  canRestart: boolean;
}

export interface EngineOpResult {
  ok: boolean;
  engineId: ManagedEngineId;
  status: ManagedEngineStatus;
  alreadyRunning?: boolean;
  fallbackUsed?: ManagedEngineId | null;
  message: string;
  error?: string;
}

export interface LiveConversationTopology {
  liveEngineMode: "gemini" | "jarvis-live" | "loop";
  audioEngineId: ManagedEngineId | "loop";
  audioEngineLabel: string;
  brainEngineId: ManagedEngineId | "cloud";
  brainLabel: string;
  brainModel: string;
  sttEngineId: ManagedEngineId;
  sttModel: string;
  ttsEngineId: ManagedEngineId;
  ttsModel: string;
  gpuLabel: string | null;
  vramUsedGb: number | null;
  vramTotalGb: number | null;
  isColabHandlingBrain: boolean;
}

export const ALL_MANAGED_ENGINE_IDS: readonly ManagedEngineId[] = [
  "colab",
  "modal",
  "gemini-live",
  "ollama",
  "jarvis-live",
  "whisper-stt",
  "tts",
  "forge",
  "antigravity",
];

function createDefaultEngineMap(): Record<ManagedEngineId, ManagedEngineState> {
  return {
    colab: {
      id: "colab",
      label: "Google Colab GPU",
      category: "brain",
      status: "OFF",
      model: "Qwen / Dolphin (auto)",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "modal",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    modal: {
      id: "modal",
      label: "Modal Serverless GPU",
      category: "brain",
      status: "OFF",
      model: "Qwen2.5 72B / L4",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "ollama",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    "gemini-live": {
      id: "gemini-live",
      label: "Gemini Live",
      category: "audio",
      status: "OFF",
      model: "gemini-2.5-flash-native-audio",
      gpu: "Google Cloud TPU",
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "jarvis-live",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    ollama: {
      id: "ollama",
      label: "Ollama (Lokalny)",
      category: "brain",
      status: "OFF",
      model: "qwen2.5:14b",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "gemini-live",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    "jarvis-live": {
      id: "jarvis-live",
      label: "JARVIS Live Voice :3230",
      category: "audio",
      status: "OFF",
      model: "Full-Duplex Pipeline",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "gemini-live",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    "whisper-stt": {
      id: "whisper-stt",
      label: "Whisper STT",
      category: "stt",
      status: "OFF",
      model: "Systran faster-whisper",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "gemini-live",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    tts: {
      id: "tts",
      label: "Silnik TTS",
      category: "tts",
      status: "OFF",
      model: "Polski Neural / System PL",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: null,
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    forge: {
      id: "forge",
      label: "JARVIS Forge :3220",
      category: "agent",
      status: "OFF",
      model: "Autopilot Orchestrator",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: null,
      canStart: true,
      canStop: true,
      canRestart: true,
    },
    antigravity: {
      id: "antigravity",
      label: "Antigravity K53",
      category: "agent",
      status: "OFF",
      model: "agy + jarvis-laptop MCP",
      gpu: null,
      vramUsedGb: null,
      vramTotalGb: null,
      startedAt: null,
      uptimeSec: 0,
      latencyMs: null,
      errorCount: 0,
      lastError: null,
      fallbackId: "forge",
      canStart: true,
      canStop: true,
      canRestart: true,
    },
  };
}

let engines: Record<ManagedEngineId, ManagedEngineState> = createDefaultEngineMap();
const listeners = new Set<(snap: ManagedEngineState[]) => void>();
const inFlightOps = new Map<ManagedEngineId, Promise<EngineOpResult>>();
const manualStopped = new Set<ManagedEngineId>();
let liveServerColabInfo: { connected: boolean; model?: string; gpu?: string; asr?: boolean; tts?: boolean } | null = null;
let liveServerRoutingModel = "";

function emit(): void {
  const snap = getEnginesSnapshot();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* ignore */
    }
  }
}

function setEnginePatch(id: ManagedEngineId, patch: Partial<ManagedEngineState>): ManagedEngineState {
  const cur = engines[id];
  const nextStatus = patch.status ?? cur.status;
  let startedAt = patch.startedAt !== undefined ? patch.startedAt : cur.startedAt;
  if ((nextStatus === "READY" || nextStatus === "BUSY") && !startedAt) {
    startedAt = Date.now();
  }
  if (nextStatus === "OFF") {
    startedAt = null;
  }
  const uptimeSec = startedAt && (nextStatus === "READY" || nextStatus === "BUSY")
    ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
    : 0;
  engines[id] = {
    ...cur,
    ...patch,
    startedAt,
    uptimeSec,
  };
  emit();
  return { ...engines[id] };
}

export function getEnginesSnapshot(): ManagedEngineState[] {
  const now = Date.now();
  return ALL_MANAGED_ENGINE_IDS.map((id) => {
    const e = engines[id];
    const uptimeSec =
      e.startedAt && (e.status === "READY" || e.status === "BUSY")
        ? Math.max(0, Math.floor((now - e.startedAt) / 1000))
        : 0;
    return { ...e, uptimeSec };
  });
}

export function getManagedEngine(id: ManagedEngineId): ManagedEngineState {
  const now = Date.now();
  const e = engines[id];
  const uptimeSec =
    e.startedAt && (e.status === "READY" || e.status === "BUSY")
      ? Math.max(0, Math.floor((now - e.startedAt) / 1000))
      : 0;
  return { ...e, uptimeSec };
}

export function subscribeEngineManager(fn: (snap: ManagedEngineState[]) => void): () => void {
  listeners.add(fn);
  fn(getEnginesSnapshot());
  return () => {
    listeners.delete(fn);
  };
}

export function __resetEngineManagerForTests(): void {
  engines = createDefaultEngineMap();
  inFlightOps.clear();
  manualStopped.clear();
  liveServerColabInfo = null;
  liveServerRoutingModel = "";
  emit();
}

export function markEngineBusy(id: ManagedEngineId, busy: boolean): void {
  const cur = engines[id];
  if (cur.status === "OFF" || cur.status === "ERROR") return;
  setEnginePatch(id, { status: busy ? "BUSY" : "READY" });
}

export function recordEngineError(
  id: ManagedEngineId,
  errorMsg: string,
  opts: { allowFallback?: boolean } = {},
): ManagedEngineId | null {
  const cur = engines[id];
  setEnginePatch(id, {
    status: "ERROR",
    errorCount: cur.errorCount + 1,
    lastError: String(errorMsg || "Nieznany błąd silnika.").slice(0, 260),
  });
  if (opts.allowFallback !== false && cur.fallbackId) {
    return cur.fallbackId;
  }
  return null;
}

export function resolveSttDescription(): { engineId: ManagedEngineId; label: string; model: string; status: ManagedEngineStatus } {
  const s = store.settings;
  if (isColabVoiceAsrReady()) {
    return {
      engineId: "whisper-stt",
      label: "Colab Whisper GPU",
      model: "Whisper large-v3-turbo (Colab)",
      status: "READY",
    };
  }
  if (engines["jarvis-live"].status === "READY" || engines["jarvis-live"].status === "BUSY") {
    if (liveServerColabInfo?.connected && liveServerColabInfo.asr !== false) {
      return {
        engineId: "whisper-stt",
        label: "Colab Whisper via :3230",
        model: "Whisper GPU (Colab / :3230)",
        status: "READY",
      };
    }
    return {
      engineId: "whisper-stt",
      label: "JARVIS Live ASR (:3230)",
      model: primaryKey("groq") ? "Groq Whisper v3 / faster-whisper" : "faster-whisper lokalny",
      status: "READY",
    };
  }
  if (isModalServerlessUrl(s.modalVoiceUrl)) {
    return {
      engineId: "whisper-stt",
      label: "Modal Voice Whisper",
      model: "Whisper large-v3 (Modal)",
      status: "READY",
    };
  }
  if (primaryKey("groq")) {
    return {
      engineId: "whisper-stt",
      label: "Groq Whisper",
      model: "whisper-large-v3-turbo",
      status: "READY",
    };
  }
  if (s.openaiTtsApiKey?.trim()) {
    return {
      engineId: "whisper-stt",
      label: "OpenAI Whisper",
      model: "whisper-1 / gpt-4o-mini-transcribe",
      status: "READY",
    };
  }
  return {
    engineId: "whisper-stt",
    label: "Lokalny WebSpeech / NativeSTT",
    model: "System STT (offline/urządzenie)",
    status: manualStopped.has("whisper-stt") ? "OFF" : "READY",
  };
}

export function resolveTtsDescription(): { engineId: ManagedEngineId; label: string; model: string; status: ManagedEngineStatus } {
  const s = store.settings;
  const mode = resolveVoiceMode(s);
  if (!s.speak || manualStopped.has("tts")) {
    return {
      engineId: "tts",
      label: "TTS wyciszony",
      model: activeVoiceLabel(s) || "Wyłączony",
      status: "OFF",
    };
  }
  if (isColabVoiceTtsReady()) {
    return {
      engineId: "tts",
      label: "Colab Neural PL",
      model: s.colabTtsVoice || "pl-PL-MarekNeural (Colab)",
      status: "READY",
    };
  }
  if (mode === "modal" && normalizeModalVoiceUrl(s.modalVoiceUrl || "")) {
    return {
      engineId: "tts",
      label: "Modal Voice PL",
      model: "Chatterbox / Edge PL (Modal)",
      status: "READY",
    };
  }
  if (mode === "eleven" && Boolean(s.elevenLabsApiKey?.trim())) {
    return {
      engineId: "tts",
      label: "ElevenLabs",
      model: s.elevenLabsModel || "eleven_flash_v2_5",
      status: "READY",
    };
  }
  if (mode === "gemini" && primaryKey("gemini")) {
    return {
      engineId: "tts",
      label: "Gemini TTS",
      model: s.geminiVoice || "Charon (Gemini)",
      status: "READY",
    };
  }
  if (mode === "openai" && Boolean(s.openaiTtsApiKey?.trim())) {
    return {
      engineId: "tts",
      label: "OpenAI TTS",
      model: `${s.openaiTtsModel || "gpt-4o-mini-tts"} (${s.openaiTtsVoice || "onyx"})`,
      status: "READY",
    };
  }
  return {
    engineId: "tts",
    label: "System / Edge PL",
    model: activeVoiceLabel(s) || s.voiceName || "Polski głos systemowy",
    status: "READY",
  };
}

/**
 * Ścisłe rozdzielenie ról rozmowy na żywo:
 * Oddziela silnik audio od mózgu rozumowania, STT oraz TTS — nigdy nie przypisuje
 * odpowiedzi Gemini Live do Google Colab tylko dlatego, że w ustawieniach jest zapisany URL Colab.
 */
export function getLiveConversationTopology(
  requestedLiveMode?: "auto" | "gemini" | "jarvis-live" | "loop",
): LiveConversationTopology {
  const s = store.settings;
  const rawMode = requestedLiveMode || s.liveVoiceEngine || "auto";
  const hasGemKey = Boolean(primaryKey("gemini"));
  const resolvedMode: "gemini" | "jarvis-live" | "loop" =
    rawMode === "gemini"
      ? "gemini"
      : rawMode === "jarvis-live"
        ? "jarvis-live"
        : rawMode === "loop"
          ? "loop"
          : hasGemKey
            ? "gemini"
            : getPreferredLiveBridgeUrl()
              ? "jarvis-live"
              : "loop";

  const stt = resolveSttDescription();
  const tts = resolveTtsDescription();

  if (resolvedMode === "gemini") {
    const geminiState = engines["gemini-live"];
    return {
      liveEngineMode: "gemini",
      audioEngineId: "gemini-live",
      audioEngineLabel: "Gemini Live Native Audio (WebSocket)",
      brainEngineId: "gemini-live",
      brainLabel: "Gemini Live",
      brainModel: geminiState.model || "gemini-2.5-flash-native-audio",
      sttEngineId: "gemini-live",
      sttModel: "Gemini Native Audio STT (wbudowany)",
      ttsEngineId: "gemini-live",
      ttsModel: `Gemini Native Audio (${s.geminiVoice || "24 kHz"})`,
      gpuLabel: geminiState.gpu || "Google Cloud TPU",
      vramUsedGb: null,
      vramTotalGb: null,
      isColabHandlingBrain: false,
    };
  }

  if (resolvedMode === "jarvis-live") {
    const colabOnLive = Boolean(liveServerColabInfo?.connected);
    const colabSnap = getColabStatus();
    const colabEngine = engines.colab;
    return {
      liveEngineMode: "jarvis-live",
      audioEngineId: "jarvis-live",
      audioEngineLabel: "JARVIS Live Voice (:3230)",
      brainEngineId: colabOnLive ? "colab" : liveServerRoutingModel.toLowerCase().includes("ollama") ? "ollama" : "cloud",
      brainLabel: colabOnLive ? "Google Colab GPU" : "JARVIS Live Router (:3230)",
      brainModel: colabOnLive
        ? (liveServerColabInfo?.model || colabSnap.model || colabEngine.model)
        : (liveServerRoutingModel || s.liveVoiceMode || "auto (:3230)"),
      sttEngineId: "whisper-stt",
      sttModel: colabOnLive && liveServerColabInfo?.asr !== false ? "Colab Whisper GPU" : stt.model,
      ttsEngineId: "tts",
      ttsModel: colabOnLive && liveServerColabInfo?.tts !== false ? (s.colabTtsVoice || "Colab Neural PL") : tts.model,
      gpuLabel: colabOnLive ? (liveServerColabInfo?.gpu || colabSnap.gpu || colabEngine.gpu || "Colab GPU") : engines.ollama.gpu,
      vramUsedGb: colabOnLive ? colabEngine.vramUsedGb : null,
      vramTotalGb: colabOnLive ? (colabSnap.vramGb ?? colabEngine.vramTotalGb) : null,
      isColabHandlingBrain: colabOnLive,
    };
  }

  // Tryb Pętla Głosowa (ConversationLoop: STT -> brain -> TTS)
  const resolved = resolveProvider();
  const isColabActive = isColabConfigured() && resolved?.provider === "modal" && isColabModalEndpoint(s.modalUrl);
  const isModalActive = resolved?.provider === "modal" && isModalServerlessUrl(s.modalUrl);
  const isOllamaActive = resolved?.provider === "ollama" || engines.ollama.status === "READY";
  const colabSnap = getColabStatus();

  if (isColabActive) {
    return {
      liveEngineMode: "loop",
      audioEngineId: "loop",
      audioEngineLabel: "Pętla Głosowa (STT → Mózg → TTS)",
      brainEngineId: "colab",
      brainLabel: "Google Colab GPU",
      brainModel: colabSnap.model || resolved?.model || engines.colab.model,
      sttEngineId: stt.engineId,
      sttModel: stt.model,
      ttsEngineId: tts.engineId,
      ttsModel: tts.model,
      gpuLabel: colabSnap.gpu || engines.colab.gpu || "Google Colab GPU",
      vramUsedGb: engines.colab.vramUsedGb,
      vramTotalGb: colabSnap.vramGb ?? engines.colab.vramTotalGb ?? null,
      isColabHandlingBrain: true,
    };
  }

  if (isModalActive) {
    return {
      liveEngineMode: "loop",
      audioEngineId: "loop",
      audioEngineLabel: "Pętla Głosowa (STT → Mózg → TTS)",
      brainEngineId: "modal",
      brainLabel: "Modal Serverless GPU",
      brainModel: resolved?.model || engines.modal.model,
      sttEngineId: stt.engineId,
      sttModel: stt.model,
      ttsEngineId: tts.engineId,
      ttsModel: tts.model,
      gpuLabel: engines.modal.gpu || "Modal A100/L4",
      vramUsedGb: engines.modal.vramUsedGb,
      vramTotalGb: engines.modal.vramTotalGb,
      isColabHandlingBrain: false,
    };
  }

  if (resolved?.provider === "ollama" || (!resolved && isOllamaActive)) {
    return {
      liveEngineMode: "loop",
      audioEngineId: "loop",
      audioEngineLabel: "Pętla Głosowa (STT → Mózg → TTS)",
      brainEngineId: "ollama",
      brainLabel: "Ollama (Lokalny)",
      brainModel:
        resolved?.model ||
        s.ollamaModelComplex ||
        s.ollamaModelSimple ||
        engines.ollama.model,
      sttEngineId: stt.engineId,
      sttModel: stt.model,
      ttsEngineId: tts.engineId,
      ttsModel: tts.model,
      gpuLabel: engines.ollama.gpu || "CPU/GPU lokalne",
      vramUsedGb: null,
      vramTotalGb: null,
      isColabHandlingBrain: false,
    };
  }

  return {
    liveEngineMode: "loop",
    audioEngineId: "loop",
    audioEngineLabel: "Pętla Głosowa (STT → Mózg → TTS)",
    brainEngineId: "cloud",
    brainLabel: resolved ? `Chmura (${resolved.provider})` : "Brak skonfigurowanego mózgu",
    brainModel: resolved?.model || "Nieustawiony",
    sttEngineId: stt.engineId,
    sttModel: stt.model,
    ttsEngineId: tts.engineId,
    ttsModel: tts.model,
    gpuLabel: null,
    vramUsedGb: null,
    vramTotalGb: null,
    isColabHandlingBrain: false,
  };
}

/** Odśwież rzeczywisty stan wszystkich 9 silników na podstawie sond lokalnych i konfiguracji. */
export async function refreshAllEnginesStatus(timeoutMs = 2400): Promise<ManagedEngineState[]> {
  const s = store.settings;
  const d = desktop();
  const lastColab = getLastWorkingColabConfig();

  const localStatusPromise = d?.localEnginesStatus
    ? d.localEnginesStatus().catch(() => null)
    : Promise.resolve(null);

  const standalone = isStandaloneMobileRuntime();
  const liveBase = getPreferredLiveBridgeUrl();
  const forgeBase = FORGE_DEFAULT_URL.replace(/\/+$/, "");

  const probeForge = async (): Promise<{ ok: boolean; latencyMs: number | null }> => {
    if (standalone && isLoopbackHostUrl(forgeBase)) {
      return { ok: false, latencyMs: null };
    }
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${forgeBase}/api/health`, { signal: ctrl.signal });
      return { ok: res.ok, latencyMs: Math.max(1, Date.now() - t0) };
    } catch {
      return { ok: false, latencyMs: null };
    } finally {
      clearTimeout(timer);
    }
  };

  const probeLiveDetailed = async (): Promise<{ ok: boolean; latencyMs: number | null; data?: any }> => {
    if (!liveBase) {
      return { ok: false, latencyMs: null };
    }
    const t0 = Date.now();
    const res = await probeJarvisLiveHealth(liveBase, timeoutMs, s.liveVoiceToken);
    if (res.ok) {
      const colabStatus = res.data?.colab || null;
      if (colabStatus && typeof colabStatus === "object") {
        liveServerColabInfo = {
          connected: Boolean(colabStatus.connected),
          model: colabStatus.model ? String(colabStatus.model) : undefined,
          gpu: colabStatus.gpu ? String(colabStatus.gpu) : undefined,
          asr: colabStatus.voiceAsr !== false,
          tts: colabStatus.voiceTts !== false,
        };
      }
      if (res.data?.activeModel) {
        liveServerRoutingModel = String(res.data.activeModel);
      }
    }
    return {
      ok: res.ok,
      latencyMs: res.ok ? Math.max(1, Date.now() - t0) : null,
      data: res.data,
    };
  };

  const probeModal = async (): Promise<{ status: ManagedEngineStatus; latencyMs: number | null; model: string; gpu: string | null }> => {
    if (!isModalServerlessUrl(s.modalUrl)) {
      return { status: "OFF", latencyMs: null, model: s.model && s.model !== "auto" ? s.model : "Qwen/Qwen2.5-72B-Instruct-AWQ", gpu: null };
    }
    if (manualStopped.has("modal")) {
      return { status: "OFF", latencyMs: null, model: s.model || "Modal Serverless", gpu: null };
    }
    const base = String(s.modalUrl || "").trim().replace(/\/+$/, "").replace(/\/v1\/chat\/completions$/i, "").replace(/\/v1$/i, "");
    const tok = primaryKey("modal") || "";
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}/v1/models`, {
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        signal: ctrl.signal,
      });
      const latencyMs = Math.max(1, Date.now() - t0);
      if (res.ok) {
        const j = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
        return {
          status: "READY",
          latencyMs,
          model: j?.data?.[0]?.id || (s.provider === "modal" && s.model !== "auto" ? s.model : "Qwen/Qwen2.5-72B-Instruct-AWQ"),
          gpu: "Modal A100/L4",
        };
      }
      if (res.status === 401 || res.status === 403) {
        return { status: "ERROR", latencyMs, model: s.model || "Modal", gpu: null };
      }
      return { status: "OFF", latencyMs, model: s.model || "Modal (uśpiony $0/h)", gpu: "Modal Serverless" };
    } catch {
      return { status: "OFF", latencyMs: null, model: s.model || "Modal (uśpiony $0/h)", gpu: "Modal Serverless" };
    } finally {
      clearTimeout(timer);
    }
  };

  const shouldProbeOllama =
    Boolean(d?.localEnginesStatus) ||
    (Boolean(s.ollamaUrl?.trim()) && (!standalone || !isLoopbackHostUrl(s.ollamaUrl)));

  const [localSt, colabHealth, modalSt, ollamaSt, liveSt, forgeSt, agySt] = await Promise.all([
    localStatusPromise,
    isColabConfigured() ? checkActiveColabHealth(timeoutMs, { silent: true }).catch(() => null) : Promise.resolve(null),
    probeModal(),
    shouldProbeOllama ? detectOllama(s.ollamaUrl || "http://127.0.0.1:11434").catch(() => null) : Promise.resolve(null),
    probeLiveDetailed(),
    probeForge(),
    d?.agyStatus ? d.agyStatus().catch(() => null) : Promise.resolve(null),
  ]);

  // 1) Colab
  const cSnap = getColabStatus();
  if (colabHealth?.state === "online") {
    setEnginePatch("colab", {
      status: engines.colab.status === "BUSY" ? "BUSY" : "READY",
      model: colabHealth.model || cSnap.model || lastColab?.model || engines.colab.model,
      gpu: colabHealth.gpu || cSnap.gpu || lastColab?.gpu || "Google Colab GPU",
      vramUsedGb: (colabHealth as unknown as { vramUsedGb?: number }).vramUsedGb ?? engines.colab.vramUsedGb,
      vramTotalGb: colabHealth.vramGb ?? cSnap.vramGb ?? engines.colab.vramTotalGb,
      latencyMs: colabHealth.latencyMs ?? engines.colab.latencyMs,
      lastError: null,
    });
  } else if (isColabConfigured() && cSnap.state === "offline" && cSnap.error) {
    setEnginePatch("colab", {
      status: "ERROR",
      lastError: cSnap.error,
      model: cSnap.model || lastColab?.model || engines.colab.model,
      gpu: cSnap.gpu || lastColab?.gpu || engines.colab.gpu,
    });
  } else {
    setEnginePatch("colab", {
      status: engines.colab.status === "STARTING" ? "STARTING" : "OFF",
      model: s.colabPreferredModel || lastColab?.model || engines.colab.model,
      gpu: s.colabPreferredGpu && s.colabPreferredGpu !== "AUTO" ? s.colabPreferredGpu : (lastColab?.gpu || null),
    });
  }

  // 2) Modal
  setEnginePatch("modal", {
    status: engines.modal.status === "STARTING" ? "STARTING" : modalSt.status,
    model: modalSt.model,
    gpu: modalSt.gpu,
    latencyMs: modalSt.latencyMs,
  });

  // 3) Gemini Live
  const hasGemini = Boolean(primaryKey("gemini"));
  setEnginePatch("gemini-live", {
    status: manualStopped.has("gemini-live")
      ? "OFF"
      : hasGemini
        ? (engines["gemini-live"].status === "BUSY" ? "BUSY" : "READY")
        : "OFF",
    model: "gemini-2.5-flash-native-audio",
    lastError: hasGemini ? null : engines["gemini-live"].lastError,
  });

  // 4) Ollama
  const ollamaReady = Boolean(ollamaSt?.ok || localSt?.ollama?.healthy);
  setEnginePatch("ollama", {
    status: engines.ollama.status === "STARTING" ? "STARTING" : ollamaReady ? "READY" : "OFF",
    model: s.ollamaModelComplex || s.ollamaModelSimple || ollamaSt?.models?.[0] || engines.ollama.model,
    gpu: ollamaReady ? "CPU/GPU lokalne" : null,
    lastError: ollamaReady ? null : engines.ollama.lastError,
  });

  // 5) JARVIS Live Voice :3230
  const liveReady = Boolean(liveSt.ok || localSt?.live?.healthy);
  setEnginePatch("jarvis-live", {
    status: engines["jarvis-live"].status === "STARTING" ? "STARTING" : liveReady ? (engines["jarvis-live"].status === "BUSY" ? "BUSY" : "READY") : "OFF",
    model: liveServerColabInfo?.connected
      ? `Live :3230 + ${liveServerColabInfo.model || "Colab"}`
      : (liveServerRoutingModel || "Full-Duplex (:3230)"),
    latencyMs: liveSt.latencyMs,
    lastError: liveReady ? null : engines["jarvis-live"].lastError,
  });

  // 6) Whisper STT
  const stt = resolveSttDescription();
  setEnginePatch("whisper-stt", {
    status: manualStopped.has("whisper-stt") ? "OFF" : stt.status,
    model: stt.model,
    gpu: isColabVoiceAsrReady() ? (cSnap.gpu || "Colab GPU") : null,
  });

  // 7) TTS
  const tts = resolveTtsDescription();
  setEnginePatch("tts", {
    status: tts.status,
    model: tts.model,
    gpu: isColabVoiceTtsReady() ? (cSnap.gpu || "Colab GPU") : null,
  });

  // 8) Forge :3220
  const forgeReady = Boolean(forgeSt.ok || localSt?.forge?.healthy);
  setEnginePatch("forge", {
    status: engines.forge.status === "STARTING" ? "STARTING" : forgeReady ? "READY" : "OFF",
    latencyMs: forgeSt.latencyMs,
  });

  // 9) Antigravity K53
  const agyReady = Boolean(agySt?.ok && (agySt.k53Ready || agySt.available));
  setEnginePatch("antigravity", {
    status: manualStopped.has("antigravity") ? "OFF" : agyReady ? "READY" : "OFF",
    lastError: agySt && agySt.ok === false && agySt.error ? String(agySt.error) : engines.antigravity.lastError,
  });

  return getEnginesSnapshot();
}

async function performStartEngine(id: ManagedEngineId, allowFallback: boolean): Promise<EngineOpResult> {
  manualStopped.delete(id);
  const cur = engines[id];
  if (cur.status === "READY" || cur.status === "BUSY") {
    return {
      ok: true,
      engineId: id,
      status: cur.status,
      alreadyRunning: true,
      message: `${cur.label} już działa.`,
    };
  }

  setEnginePatch(id, { status: "STARTING", lastError: null });
  const d = desktop();
  const s = store.settings;
  const t0 = Date.now();

  try {
    if (id === "colab") {
      if (!hasColabApiCredentials() && !d?.colabCliStatus && !isColabConfigured()) {
        throw new Error("Brak poświadczeń Google OAuth lub Colab CLI.");
      }
      const res = await startAndConnectColabAuto({
        gpu: s.colabPreferredGpu || "AUTO",
        model: s.colabPreferredModel || undefined,
        idleStopMinutes: s.colabIdleStopMinutes ?? 45,
      });
      if (!res.ok) throw new Error(res.message || "Nie udało się uruchomić Google Colab.");
      setEnginePatch("colab", {
        status: "READY",
        model: res.model || engines.colab.model,
        gpu: res.gpu || "Google Colab GPU",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: res.message };
    }

    if (id === "modal") {
      if (!isModalServerlessUrl(s.modalUrl)) {
        throw new Error("Brak skonfigurowanego adresu Modal Serverless (*.modal.run).");
      }
      const res = await wakeModalGpu();
      if (res.state !== "online" && res.state !== "sleeping") {
        throw new Error(res.message || "Nie udało się wybudzić Modal Serverless.");
      }
      setEnginePatch("modal", {
        status: "READY",
        gpu: "Modal A100/L4",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: res.message || "Modal Serverless gotowy." };
    }

    if (id === "gemini-live") {
      if (!primaryKey("gemini")) {
        throw new Error("Brak klucza Gemini AI Studio API.");
      }
      setEnginePatch("gemini-live", {
        status: "READY",
        startedAt: Date.now(),
        latencyMs: 1,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: "Gemini Live Native Audio gotowy." };
    }

    if (id === "ollama") {
      const targetUrl = s.ollamaUrl?.trim() || "http://127.0.0.1:11434";
      if (!d && isStandaloneMobileRuntime() && isLoopbackHostUrl(targetUrl)) {
        throw new Error("Brak sparowanego adresu Ollamy z hosta PC w trybie Standalone Mobile.");
      }
      if (d?.ensureLocalOllama) {
        const res = await d.ensureLocalOllama(targetUrl);
        if (!res.ok) throw new Error(res.error || "Nie udało się uruchomić lokalnej Ollamy.");
      } else {
        const st = await detectOllama(targetUrl);
        if (!st.ok) throw new Error(st.error || "Ollama jest niedostępna pod adresem " + targetUrl);
      }
      setEnginePatch("ollama", {
        status: "READY",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: "Ollama (:11434) uruchomiona." };
    }

    if (id === "jarvis-live") {
      const targetUrl = getPreferredLiveBridgeUrl();
      if (!targetUrl) {
        throw new Error("Telefon APK działa w trybie Standalone — sparuj host PC lub użyj Colab/Modal/Gemini Live.");
      }
      if (d?.ensureLocalLive) {
        const res = await d.ensureLocalLive(targetUrl);
        if (!res.ok) throw new Error(res.error || "Nie udało się uruchomić JARVIS Live Voice :3230.");
        if (res.token && !s.liveVoiceToken) {
          store.setSettings({ liveVoiceToken: res.token, liveVoiceUrl: res.url || targetUrl });
        }
      } else {
        const pr = await probeJarvisLiveHealth(targetUrl, 2500, s.liveVoiceToken);
        if (!pr.ok) throw new Error("Serwer JARVIS Live Voice (:3230) nie odpowiada.");
      }
      setEnginePatch("jarvis-live", {
        status: "READY",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: "JARVIS Live Voice (:3230) gotowy." };
    }

    if (id === "forge") {
      const targetUrl = FORGE_DEFAULT_URL.replace(/\/+$/, "");
      if (!d && isStandaloneMobileRuntime() && isLoopbackHostUrl(targetUrl)) {
        throw new Error("JARVIS Forge (:3220) wymaga sparowanego hosta desktopowego.");
      }
      if (d?.ensureLocalForge) {
        const res = await d.ensureLocalForge(targetUrl);
        if (!res.ok) throw new Error(res.error || "Nie udało się uruchomić JARVIS Forge :3220.");
      } else {
        const r = await fetchTimeout(`${targetUrl}/api/health`, {}, 3000).catch(() => null);
        if (!r || !r.ok) throw new Error("Serwer JARVIS Forge :3220 nie odpowiada.");
      }
      setEnginePatch("forge", {
        status: "READY",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: "JARVIS Forge (:3220) gotowy." };
    }

    if (id === "antigravity") {
      if (!d?.agyStatus) throw new Error("Antigravity K53 wymaga aplikacji desktopowej Linux/Ubuntu.");
      const st = await d.agyStatus();
      if (!st.ok) throw new Error(st.error || "Antigravity K53 wymaga konfiguracji.");
      setEnginePatch("antigravity", {
        status: "READY",
        startedAt: Date.now(),
        latencyMs: Date.now() - t0,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: "Antigravity K53 gotowy." };
    }

    if (id === "whisper-stt") {
      const stt = resolveSttDescription();
      setEnginePatch("whisper-stt", {
        status: "READY",
        model: stt.model,
        startedAt: Date.now(),
        latencyMs: 1,
        lastError: null,
      });
      return { ok: true, engineId: id, status: "READY", message: `Whisper STT aktywny (${stt.model}).` };
    }

    // tts
    if (!store.settings.speak) {
      store.setSettings({ speak: true });
    }
    const tts = resolveTtsDescription();
    setEnginePatch("tts", {
      status: "READY",
      model: tts.model,
      startedAt: Date.now(),
      latencyMs: 1,
      lastError: null,
    });
    return { ok: true, engineId: id, status: "READY", message: `Silnik TTS aktywny (${tts.model}).` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const fb = recordEngineError(id, msg, { allowFallback });
    let fallbackUsed: ManagedEngineId | null = null;
    if (allowFallback && fb && fb !== id) {
      const fbRes = await performStartEngine(fb, false);
      if (fbRes.ok) fallbackUsed = fb;
    }
    return {
      ok: false,
      engineId: id,
      status: "ERROR",
      fallbackUsed,
      message: fallbackUsed ? `${msg} → Przełączono na fallback (${engines[fallbackUsed].label}).` : msg,
      error: msg,
    };
  }
}

/** Uruchom wybrany silnik jednoinstancyjnie (z ochroną przed podwójnym uruchomieniem). */
export function startManagedEngine(
  id: ManagedEngineId,
  opts: { allowFallback?: boolean } = {},
): Promise<EngineOpResult> {
  const existing = inFlightOps.get(id);
  if (existing) return existing;
  const p = performStartEngine(id, opts.allowFallback !== false).finally(() => {
    inFlightOps.delete(id);
  });
  inFlightOps.set(id, p);
  return p;
}

/** Zatrzymaj wybrany silnik w sposób bezpieczny i odtwarzalny. */
export async function stopManagedEngine(id: ManagedEngineId): Promise<EngineOpResult> {
  const d = desktop();
  manualStopped.add(id);
  try {
    if (id === "colab") {
      await stopActiveColabRuntime().catch(() => {});
      setEnginePatch("colab", { status: "OFF", gpu: null, vramUsedGb: null, vramTotalGb: null });
      return { ok: true, engineId: id, status: "OFF", message: "Google Colab GPU zatrzymany (0 CU)." };
    }
    if (id === "modal") {
      setEnginePatch("modal", { status: "OFF", gpu: null });
      return { ok: true, engineId: id, status: "OFF", message: "Modal Serverless GPU rozłączony (uśpi się po bezczynności do $0/h)." };
    }
    if (id === "gemini-live") {
      setEnginePatch("gemini-live", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "Gemini Live zatrzymany." };
    }
    if (id === "ollama") {
      if (d?.stopLocalOllama) {
        const res = await d.stopLocalOllama();
        if (!res.ok && res.externalProcess) {
          return {
            ok: false,
            engineId: id,
            status: engines.ollama.status,
            message: res.error || "Ollama działa jako zewnętrzny proces systemowy.",
            error: res.error,
          };
        }
      }
      setEnginePatch("ollama", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "Ollama zatrzymana." };
    }
    if (id === "jarvis-live") {
      if (d?.stopLocalLive) {
        const res = await d.stopLocalLive();
        if (!res.ok && res.externalProcess) {
          return {
            ok: false,
            engineId: id,
            status: engines["jarvis-live"].status,
            message: res.error || "JARVIS Live (:3230) działa poza Electronem.",
            error: res.error,
          };
        }
      }
      liveServerColabInfo = null;
      setEnginePatch("jarvis-live", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "JARVIS Live Voice (:3230) zatrzymany." };
    }
    if (id === "forge") {
      if (d?.stopLocalForge) {
        const res = await d.stopLocalForge();
        if (!res.ok && res.externalProcess) {
          return {
            ok: false,
            engineId: id,
            status: engines.forge.status,
            message: res.error || "JARVIS Forge (:3220) działa poza Electronem.",
            error: res.error,
          };
        }
      }
      setEnginePatch("forge", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "JARVIS Forge (:3220) zatrzymany." };
    }
    if (id === "antigravity") {
      if (d?.agyStop) await d.agyStop().catch(() => {});
      setEnginePatch("antigravity", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "Zadania Antigravity K53 zatrzymane." };
    }
    if (id === "tts") {
      stopSpeaking();
      setEnginePatch("tts", { status: "OFF" });
      return { ok: true, engineId: id, status: "OFF", message: "Silnik TTS zatrzymany i wyciszony." };
    }
    // whisper-stt
    setEnginePatch("whisper-stt", { status: "OFF" });
    return { ok: true, engineId: id, status: "OFF", message: "Whisper STT wstrzymany." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, engineId: id, status: engines[id].status, message: msg, error: msg };
  }
}

export async function restartManagedEngine(id: ManagedEngineId): Promise<EngineOpResult> {
  await stopManagedEngine(id);
  return startManagedEngine(id, { allowFallback: true });
}

export async function stopAllManagedEngines(): Promise<EngineOpResult[]> {
  stopSpeaking();
  const order: ManagedEngineId[] = [
    "tts",
    "whisper-stt",
    "jarvis-live",
    "gemini-live",
    "colab",
    "modal",
    "ollama",
    "forge",
    "antigravity",
  ];
  const results = await Promise.all(order.map((id) => stopManagedEngine(id)));
  return results;
}
