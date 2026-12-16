/**
 * JARVIS Modal Control — pełne uruchamianie, wybudzanie, zmiana flagowych modeli i 1-klik
 * parowanie Modal Serverless GPU (deploy/modal_brain.py + deploy/modal_voice.py)
 * BEZ WYCHODZENIA Z APLIKACJI JARVIS (Android APK + Ubuntu Desktop).
 *
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 * - Zero sekretów w kodzie i logach (tokeny tylko z lokalnych ustawień użytkownika).
 */
import { store } from "./store";
import { primaryKey } from "./keys";
import { normalizeModalEndpoint, isUncensored } from "./providers/registry";
import { normalizeModalVoiceUrl, readModalServerlessBackup } from "./modalVoice";
import { isModalServerlessUrl } from "./providerNames";
import { resetHealth } from "./autocore/health";

export { isModalServerlessUrl };

export type ModalGpuChoice = "auto" | "L4" | "L40S" | "A100-40GB" | "A100-80GB";
export type ModalTtsEngineChoice = "auto" | "chatterbox" | "edge";
export type ModalRuntimeConnState = "unconfigured" | "sleeping" | "waking" | "online" | "error";
export type CloudGpuWakePolicy = "manual" | "heavy_only" | "auto";
export type CloudGpuWakeTrigger = "boot" | "readiness" | "voice" | "heavy" | "manual";

/**
 * Zwróć aktywną politykę budzenia GPU w chmurze (Colab / Modal).
 * Gdy `cloudGpuWakePolicy` nie jest jeszcze ustawione (`undefined`), zachowuje tryb legacy `"auto"`
 * dla zgodności wstecznej testów; desktopowa migracja właściciela ustawia `"manual"`.
 */
export function getCloudGpuWakePolicy(
  s: { cloudGpuWakePolicy?: CloudGpuWakePolicy } = store.settings,
): CloudGpuWakePolicy {
  const raw = s?.cloudGpuWakePolicy;
  if (raw === "manual" || raw === "heavy_only" || raw === "auto") return raw;
  return "auto";
}

/**
 * Czy w danej sytuacji wolno automatycznie wybudzić Modal / odpalić Google Colab GPU?
 * Trigger `"manual"` (świadome kliknięcie użytkownika) zawsze jest dozwolony.
 */
export function isCloudGpuAutoWakeAllowed(
  trigger: CloudGpuWakeTrigger,
  s: { cloudGpuWakePolicy?: CloudGpuWakePolicy } = store.settings,
): boolean {
  if (trigger === "manual") return true;
  const policy = getCloudGpuWakePolicy(s);
  if (policy === "manual") return false;
  if (policy === "heavy_only") return trigger === "heavy";
  return true;
}

/** Ustaw politykę budzenia Colab / Modal GPU (przy trybie Ręcznie wyłącza też colabAutoStart). */
export function setCloudGpuWakePolicy(policy: CloudGpuWakePolicy): void {
  store.setSettings({
    cloudGpuWakePolicy: policy,
    colabAutoStart: policy === "auto",
  });
}

export interface ModalBrainPresetMeta {
  id: string;
  model: string;
  label: string;
  badge: string;
  gpu: Exclude<ModalGpuChoice, "auto">;
  uncensored: boolean;
  estHourlyUsd: number;
  estFreeHoursPerMonth: number;
  tagline: string;
  verifiedOnHardware?: boolean;
}

/** Kuratorowana lista najmocniejszych modeli na Modal Serverless (scale-to-zero po 60 s = $0 na postoju). */
export const MODAL_BRAIN_PRESET_CATALOG: ModalBrainPresetMeta[] = [
  {
    id: "qwen2.5-72b-awq",
    model: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    label: "Qwen2.5 72B AWQ (Najlepszy do wszystkiego)",
    badge: "🏛",
    gpu: "A100-80GB",
    uncensored: false,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Domyślny gigant 72B (32K ctx + narzędzia + polski + kod + głos) na A100-80GB",
  },
  {
    id: "qwen3-32b-awq",
    model: "Qwen/Qwen3-32B-AWQ",
    label: "Qwen3 32B AWQ (Szybki + Oszczędny L4)",
    badge: "🧠",
    gpu: "L4",
    uncensored: false,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Najmocniejszy agent z pełnym tool-callingiem na L4 (~37h/mies. w $30)",
  },
  {
    id: "dolphin-24b-uncensored",
    model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    label: "Dolphin 24B Venice",
    badge: "🐬",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Król naturalnych rozmów 0 cenzury — mieści się w darmowych $30/mies. (L4)",
  },
  {
    id: "cydonia-24b-uncensored",
    model: "TheDrummer/Cydonia-24B-v4.3",
    label: "Cydonia 24B v4.3",
    badge: "🔥",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Kreatywny 18+ i roleplay 0 odmów — świetny stosunek mocy do ceny (L4)",
  },
  {
    id: "mistral-small-3.2-24b-uncensored",
    model: "huihui-ai/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated",
    label: "Mistral Small 3.2 24B",
    badge: "⚡",
    gpu: "L4",
    uncensored: true,
    estHourlyUsd: 0.8,
    estFreeHoursPerMonth: 37,
    tagline: "Świeży Mistral 3.2 24B abliterated — szybki, błyskotliwy po polsku (L4)",
  },
  {
    id: "qwen3.6-35b-moe-uncensored",
    model: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
    label: "Qwen3.6 35B MoE",
    badge: "🚀",
    gpu: "A100-40GB",
    uncensored: true,
    estHourlyUsd: 2.1,
    estFreeHoursPerMonth: 14,
    tagline: "Rakieta głosowa 80–120 tok/s (wiedza 35B, prędkość 3B), 0 cenzury (A100-40GB)",
  },
  {
    id: "qwen3-32b-uncensored",
    model: "huihui-ai/Qwen3-32B-abliterated",
    label: "Qwen3 32B Uncensored",
    badge: "🛡",
    gpu: "A100-40GB",
    uncensored: true,
    estHourlyUsd: 2.1,
    estFreeHoursPerMonth: 14,
    tagline: "Głęboka logika, kod i wiedza 32B totalnie bez cenzury (A100-40GB)",
  },
  {
    id: "euryale-70b-uncensored",
    model: "Sao10K/L3.3-70B-Euryale-v2.3",
    label: "Euryale 70B v2.3",
    badge: "👑",
    gpu: "A100-80GB",
    uncensored: true,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Flagowy gigant 70B — najbardziej ludzkie rozmowy i fikcja 18+ (A100-80GB)",
  },
  {
    id: "llama3.3-70b-uncensored",
    model: "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
    label: "Llama 3.3 70B",
    badge: "🐉",
    gpu: "A100-80GB",
    uncensored: true,
    estHourlyUsd: 2.5,
    estFreeHoursPerMonth: 12,
    tagline: "Wszechstronny kolos 70B bez cenzury (A100-80GB)",
  },
  {
    id: "qwen3.8-27b-mxfp4-normal",
    model: "RedHatAI/Qwen3.8-27B-MXFP4",
    label: "Qwen3.8 27B MXFP4 (UNVERIFIED_NEEDS_LIVE_GPU)",
    badge: "🧬",
    gpu: "A100-40GB",
    uncensored: false,
    estHourlyUsd: 2.189,
    estFreeHoursPerMonth: 13,
    tagline: "Cortex B (vLLM >=0.17.0, tool-parser qwen3_coder, reasoning-parser qwen3) — wymaga weryfikacji sprzętowej",
    verifiedOnHardware: false,
  },
  {
    id: "qwen3.8-27b-fp8-deep",
    model: "Qwen/Qwen3.8-27B-FP8",
    label: "Qwen3.8 27B FP8 Deep (UNVERIFIED_NEEDS_LIVE_GPU)",
    badge: "👑",
    gpu: "A100-80GB",
    uncensored: false,
    estHourlyUsd: 2.689,
    estFreeHoursPerMonth: 11,
    tagline: "Oficjalny FP8 Deep Mode na A100 80 GB — wymaga weryfikacji sprzętowej",
    verifiedOnHardware: false,
  },
];

export interface ModalRuntimeStatus {
  state: ModalRuntimeConnState;
  brainUrl: string;
  voiceUrl: string;
  brainOnline: boolean;
  voiceOnline: boolean;
  activeModel?: string;
  latencyMs?: number;
  checkedAt?: number;
  pct?: number;
  elapsedSec?: number;
  authError?: boolean;
  message?: string;
}

export interface ModalPairingPayload {
  brainUrl?: string;
  voiceUrl?: string;
  token?: string;
  model?: string;
  preset?: string;
}

export interface ModalDeployResult {
  ok: boolean;
  message: string;
  runUrl?: string;
  runId?: number;
  status?: string;
  conclusion?: string | null;
}

const DEFAULT_MODAL_REPO = "Talent620/Jarvis";
const DEFAULT_MODAL_REF = "main";
const DEFAULT_WORKFLOW_FILE = "deploy-modal.yml";
const MODAL_WAKE_PENDING_KEY = "jarvis.modal.wakePendingUntil";
const MODAL_WAKE_TTL_MS = 180_000;

const statusListeners = new Set<(st: ModalRuntimeStatus) => void>();
let modalStatus: ModalRuntimeStatus = {
  state: "unconfigured",
  brainUrl: "",
  voiceUrl: "",
  brainOnline: false,
  voiceOnline: false,
};
let inFlightWake: Promise<ModalRuntimeStatus> | null = null;

function setWakePending(ttlMs = MODAL_WAKE_TTL_MS): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(MODAL_WAKE_PENDING_KEY, String(Date.now() + ttlMs));
    }
  } catch {
    /* ignore */
  }
}

function clearWakePending(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(MODAL_WAKE_PENDING_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function hasPendingModalWake(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    const until = Number(localStorage.getItem(MODAL_WAKE_PENDING_KEY) || 0);
    return until > Date.now();
  } catch {
    return false;
  }
}

function emitStatus(next: ModalRuntimeStatus): ModalRuntimeStatus {
  modalStatus = next;
  for (const fn of statusListeners) {
    try {
      fn(getModalStatus());
    } catch {
      /* ignore */
    }
  }
  return getModalStatus();
}

const MODAL_KNOWN_VOICE_URL = "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run";
const MODAL_DEFAULT_BRAIN_MODEL = "Qwen/Qwen2.5-72B-Instruct-AWQ";

export interface EffectiveModalServerlessConfig {
  brainUrl: string;
  voiceUrl: string;
  token: string;
  model: string;
  fromBackup: boolean;
}

/** Pure/stateful: zwraca efektywną konfigurację Modal Serverless nawet jeśli `modalUrl` wskazuje tymczasowo na tunel Colab. */
export function resolveEffectiveModalServerlessConfig(s = store.settings): EffectiveModalServerlessConfig {
  const directBrainRaw = String(s.modalUrl || "").trim();
  const directVoiceRaw = String(s.modalVoiceUrl || "").trim();
  const directVoice = isModalServerlessUrl(directVoiceRaw) ? normalizeModalVoiceUrl(directVoiceRaw) : "";
  const directToken =
    String(s.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || primaryKey("modal") || "";

  if (isModalServerlessUrl(directBrainRaw)) {
    return {
      brainUrl: directBrainRaw.replace(/\/+$/, ""),
      voiceUrl: directVoice,
      token: directToken,
      model:
        s.provider === "modal" && s.model && s.model !== "auto"
          ? s.model
          : MODAL_DEFAULT_BRAIN_MODEL,
      fromBackup: false,
    };
  }

  const backup = readModalServerlessBackup();
  if (backup && isModalServerlessUrl(backup.modalUrl)) {
    return {
      brainUrl: String(backup.modalUrl || "").trim().replace(/\/+$/, ""),
      voiceUrl: directVoice || MODAL_KNOWN_VOICE_URL,
      token: String(backup.modalKey || "").trim() || directToken,
      model: String(backup.model || "").trim() || MODAL_DEFAULT_BRAIN_MODEL,
      fromBackup: true,
    };
  }

  return {
    brainUrl: "",
    voiceUrl: directVoice,
    token: directToken,
    model: MODAL_DEFAULT_BRAIN_MODEL,
    fromBackup: false,
  };
}

export function hasConfiguredModalServerless(s = store.settings): boolean {
  const cfg = resolveEffectiveModalServerlessConfig(s);
  return Boolean(cfg.brainUrl && cfg.token);
}

/** Przywraca zapisany stały Modal 72B + Voice PL jako aktywny mózg rozmowy i budzi go w tle. */
export function activateModalServerlessForLive(): {
  ok: boolean;
  brainUrl: string;
  voiceUrl: string;
  model: string;
  fromBackup: boolean;
} {
  const cfg = resolveEffectiveModalServerlessConfig();
  if (!cfg.brainUrl || !cfg.token) {
    return { ok: false, brainUrl: "", voiceUrl: "", model: "", fromBackup: false };
  }
  const normalizedBrain = /\/v1$/i.test(cfg.brainUrl) ? cfg.brainUrl : `${cfg.brainUrl}/v1`;
  const targetVoice = cfg.voiceUrl || MODAL_KNOWN_VOICE_URL;
  const targetModel = cfg.model || MODAL_DEFAULT_BRAIN_MODEL;
  store.setSettings({
    provider: "modal",
    model: targetModel,
    modalUrl: normalizedBrain,
    modalVoiceUrl: targetVoice,
    freeMode: false,
    onDeviceOnly: false,
    keys: { ...store.settings.keys, modal: cfg.token },
  });
  void startModalWakeInBackground({
    brainUrl: normalizedBrain,
    voiceUrl: targetVoice,
    token: cfg.token,
  });
  return {
    ok: true,
    brainUrl: normalizedBrain,
    voiceUrl: targetVoice,
    model: targetModel,
    fromBackup: cfg.fromBackup,
  };
}

/** Pobierz aktualny stan połączenia z Modal Serverless GPU. */
export function getModalStatus(): ModalRuntimeStatus {
  const cfg = resolveEffectiveModalServerlessConfig();
  if (!isModalServerlessUrl(cfg.brainUrl) && !isModalServerlessUrl(cfg.voiceUrl)) {
    return {
      state: "unconfigured",
      brainUrl: "",
      voiceUrl: "",
      brainOnline: false,
      voiceOnline: false,
    };
  }
  const baseState = modalStatus.state === "unconfigured" ? "sleeping" : modalStatus.state;
  return {
    ...modalStatus,
    state: baseState,
    brainUrl: isModalServerlessUrl(cfg.brainUrl) ? cfg.brainUrl : modalStatus.brainUrl,
    voiceUrl: isModalServerlessUrl(cfg.voiceUrl) ? cfg.voiceUrl : modalStatus.voiceUrl,
    activeModel: modalStatus.activeModel || cfg.model,
  };
}

export function subscribeModalStatus(fn: (st: ModalRuntimeStatus) => void): () => void {
  statusListeners.add(fn);
  fn(getModalStatus());
  return () => {
    statusListeners.delete(fn);
  };
}

/** Tylko dla testów jednostkowych. */
export function _resetModalControlForTest(): void {
  inFlightWake = null;
  clearWakePending();
  modalStatus = {
    state: "unconfigured",
    brainUrl: "",
    voiceUrl: "",
    brainOnline: false,
    voiceOnline: false,
  };
}

function getModalToken(): string {
  const direct = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || primaryKey("modal") || "";
}

function getGitHubToken(): string {
  const direct = String(store.settings.keys?.github || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || primaryKey("github") || "";
}

/**
 * Pure: rozparsuj link parowania Modala (`jarvis-modal://pair?url=...&voice=...&token=...&model=...`),
 * blok JSON lub surowy adres `https://...modal.run`.
 */
export function parseModalPairingInput(raw: string): ModalPairingPayload | null {
  const text = String(raw || "").trim();
  if (!text) return null;

  // 1) Deep-link jarvis-modal://pair?url=...&voice=...&token=...&model=...&preset=...
  const deepMatch = text.match(/jarvis-modal:\/\/[^\s"'<>]+/i);
  if (deepMatch) {
    try {
      const normalized = deepMatch[0].replace(/^jarvis-modal:\/\//i, "https://jarvis-modal.local/");
      const u = new URL(normalized);
      const brainRaw = u.searchParams.get("url") || u.searchParams.get("brain") || "";
      const voiceRaw = u.searchParams.get("voice") || u.searchParams.get("voiceUrl") || "";
      const token = (u.searchParams.get("token") || u.searchParams.get("key") || "").trim();
      const preset = (u.searchParams.get("preset") || "").trim();
      const presetMeta = MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === preset);
      const model = (u.searchParams.get("model") || presetMeta?.model || "").trim();
      const validBrain = isModalServerlessUrl(brainRaw) ? brainRaw.trim() : "";
      const validVoice = isModalServerlessUrl(voiceRaw) ? voiceRaw.trim() : "";
      if (validBrain || validVoice) {
        return {
          ...(validBrain ? { brainUrl: validBrain } : {}),
          ...(validVoice ? { voiceUrl: validVoice } : {}),
          ...(token ? { token } : {}),
          ...(model ? { model } : {}),
          ...(preset ? { preset } : {}),
        };
      }
    } catch {
      /* spróbuj innych formatów poniżej */
    }
  }

  // 2) Blok JSON z modalUrl / modalVoiceUrl / token
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const brainRaw = String(obj.modalUrl || obj.brainUrl || obj.url || "").trim();
      const voiceRaw = String(obj.modalVoiceUrl || obj.voiceUrl || "").trim();
      const token = String(obj.token || obj.apiKey || obj.key || "").trim();
      const model = String(obj.model || "").trim();
      if (isModalServerlessUrl(brainRaw) || isModalServerlessUrl(voiceRaw)) {
        return {
          ...(isModalServerlessUrl(brainRaw) ? { brainUrl: brainRaw } : {}),
          ...(isModalServerlessUrl(voiceRaw) ? { voiceUrl: voiceRaw } : {}),
          ...(token ? { token } : {}),
          ...(model ? { model } : {}),
        };
      }
    } catch {
      /* ignore */
    }
  }

  // 3) Jeden lub dwa surowe adresy https://...modal.run w tekście (odróżnia brain vs voice)
  const urls = text.match(/https?:\/\/[^\s"'<>]*\.modal\.run[^\s"'<>]*/gi) || [];
  if (urls.length > 0) {
    let brainUrl = "";
    let voiceUrl = "";
    for (const u of urls) {
      const clean = u.replace(/[),.;]+$/, "");
      if (/voice/i.test(clean) && !voiceUrl) {
        voiceUrl = clean;
      } else if (!brainUrl) {
        brainUrl = clean;
      } else if (!voiceUrl) {
        voiceUrl = clean;
      }
    }
    // Opcjonalny token obok adresu (np. "token=jvllm_..." lub "jvllm_...")
    const tokMatch = text.match(/(?:token|key)\s*[:=]\s*([A-Za-z0-9_.-]{8,})/i) || text.match(/\b(jvllm_[A-Za-z0-9_.-]{8,})\b/);
    return {
      ...(brainUrl ? { brainUrl } : {}),
      ...(voiceUrl ? { voiceUrl } : {}),
      ...(tokMatch?.[1] ? { token: tokMatch[1].trim() } : {}),
    };
  }

  return null;
}

interface SingleModalProbe {
  brainOnline: boolean;
  voiceOnline: boolean;
  authError: boolean;
  activeModel?: string;
  latencyMs: number;
}

async function probeModalOnce(params: {
  rawBrain: string;
  rawVoice: string;
  token: string;
  timeoutMs: number;
  doFetch: typeof fetch;
}): Promise<SingleModalProbe> {
  const { rawBrain, rawVoice, token, timeoutMs, doFetch } = params;
  const hasBrain = isModalServerlessUrl(rawBrain);
  const hasVoice = isModalServerlessUrl(rawVoice);
  const t0 = Date.now();

  const fetchWithLimit = async (url: string, headers: Record<string, string>) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(url, { method: "GET", headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  let brainOnline = false;
  let voiceOnline = false;
  let authError = false;
  let activeModel: string | undefined;

  const brainCheck = async () => {
    if (!hasBrain) return;
    const base = normalizeModalEndpoint(rawBrain).replace(/\/v1\/chat\/completions$/i, "");
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    try {
      const res = await fetchWithLimit(`${base}/v1/models`, headers);
      if (res.ok) {
        brainOnline = true;
        const data = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
        const firstId = data?.data?.[0]?.id;
        if (firstId) activeModel = firstId;
        return;
      }
      if (res.status === 401 || res.status === 403) {
        authError = true;
        return;
      }
    } catch {
      /* serwer jeszcze się budzi albo sieć na chwilę mrugnęła */
    }
    if (authError) return;
    try {
      const hRes = await fetchWithLimit(`${base}/health`, headers);
      if (hRes.ok) {
        // /health w vLLM nie sprawdza klucza — zweryfikuj /v1/models tylko jeśli token podany
        if (!token) {
          authError = true;
        } else {
          brainOnline = true;
        }
      }
    } catch {
      /* nadal śpi lub się budzi */
    }
  };

  const voiceCheck = async () => {
    if (!hasVoice) return;
    const vBase = normalizeModalVoiceUrl(rawVoice);
    try {
      const res = await fetchWithLimit(`${vBase}/health`, {});
      if (res.ok) voiceOnline = true;
    } catch {
      /* ignore */
    }
  };

  await Promise.all([brainCheck(), voiceCheck()]);
  return {
    brainOnline,
    voiceOnline,
    authError,
    activeModel,
    latencyMs: Math.max(1, Date.now() - t0),
  };
}

function formatElapsedMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

/**
 * Pojedyncze sprawdzenie / wybudzenie Modal Serverless GPU (Brain + Voice).
 * Zwraca uczciwy błąd przy 401/403 (zły klucz VLLM_API_KEY) zamiast fałszywego „Online”.
 */
export async function wakeModalGpu(opts: {
  brainUrl?: string;
  voiceUrl?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<ModalRuntimeStatus> {
  const doFetch = opts.fetchImpl || fetch;
  const eff = resolveEffectiveModalServerlessConfig();
  const rawBrain = String(opts.brainUrl !== undefined ? opts.brainUrl : eff.brainUrl).trim();
  const rawVoice = String(opts.voiceUrl !== undefined ? opts.voiceUrl : eff.voiceUrl).trim();
  const token = String(opts.token !== undefined ? opts.token : eff.token).trim();
  const hasBrain = isModalServerlessUrl(rawBrain);
  const hasVoice = isModalServerlessUrl(rawVoice);

  if (!hasBrain && !hasVoice) {
    clearWakePending();
    return emitStatus({
      state: "unconfigured",
      brainUrl: "",
      voiceUrl: "",
      brainOnline: false,
      voiceOnline: false,
      message: "Modal nie jest jeszcze podłączony. Wklej swój klucz dostępu i kliknij „⚡ Włącz Modal 72B”.",
    });
  }

  const timeoutMs = opts.timeoutMs ?? 25_000;
  emitStatus({
    ...modalStatus,
    state: "waking",
    brainUrl: hasBrain ? rawBrain : "",
    voiceUrl: hasVoice ? rawVoice : "",
    pct: Math.max(15, modalStatus.pct || 15),
    authError: false,
    message: "⚡ Budzę Modal GPU (możesz spokojnie wyjść z ustawień)…",
  });

  const probe = await probeModalOnce({ rawBrain, rawVoice, token, timeoutMs, doFetch });

  if (probe.authError) {
    clearWakePending();
    return emitStatus({
      state: "error",
      brainUrl: hasBrain ? rawBrain : "",
      voiceUrl: hasVoice ? rawVoice : "",
      brainOnline: false,
      voiceOnline: probe.voiceOnline,
      authError: true,
      latencyMs: probe.latencyMs,
      checkedAt: Date.now(),
      pct: 0,
      message: "🔑 Klucz dostępu do Modal nie pasuje — wklej poprawny klucz VLLM_API_KEY.",
    });
  }

  const readyNow = hasBrain ? probe.brainOnline : probe.voiceOnline;
  if (readyNow) {
    clearWakePending();
    if (probe.activeModel && store.settings.provider === "modal" && isModalServerlessUrl(store.settings.modalUrl)) {
      store.setSettings({ model: probe.activeModel });
    }
    const shortName = probe.activeModel ? probe.activeModel.split("/").pop() : undefined;
    return emitStatus({
      state: "online",
      brainUrl: hasBrain ? rawBrain : "",
      voiceUrl: hasVoice ? rawVoice : "",
      brainOnline: probe.brainOnline,
      voiceOnline: probe.voiceOnline,
      activeModel: probe.activeModel || (store.settings.provider === "modal" && isModalServerlessUrl(store.settings.modalUrl) ? store.settings.model : eff.model),
      latencyMs: probe.latencyMs,
      checkedAt: Date.now(),
      pct: 100,
      authError: false,
      message: `🟢 Modal GPU gotowy (${probe.latencyMs} ms)${shortName ? ` · ${shortName}` : ""}${probe.voiceOnline ? " · Głos PL ON" : ""}`,
    });
  }

  return emitStatus({
    state: "sleeping",
    brainUrl: hasBrain ? rawBrain : "",
    voiceUrl: hasVoice ? rawVoice : "",
    brainOnline: false,
    voiceOnline: probe.voiceOnline,
    latencyMs: probe.latencyMs,
    checkedAt: Date.now(),
    pct: probe.voiceOnline ? 45 : 20,
    authError: false,
    message: probe.voiceOnline
      ? "⏳ Głos PL już działa, mózg 72B jeszcze się uruchamia…"
      : "💤 Modal GPU śpi ($0/h) lub dopiero się budzi.",
  });
}

/**
 * Odporne na wyjście z Ustawień i przełączenie aplikacji wybudzanie Modal Serverless GPU w tle.
 * - Zapisuje intencję w localStorage (TTL 3 min) — po powrocie z innej aplikacji automatycznie wznawia.
 * - Ponawia krótkie sondy przez maxWaitMs (domyślnie 150 s), więc chłodny start A100-80GB (45–90 s)
 *   nigdy nie urywa się po 12–25 s ani przy chwilowym zawieszeniu WebView Androida.
 */
export function startModalWakeInBackground(opts: {
  brainUrl?: string;
  voiceUrl?: string;
  token?: string;
  maxWaitMs?: number;
  roundTimeoutMs?: number;
  pauseMs?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<ModalRuntimeStatus> {
  if (inFlightWake) return inFlightWake;

  const doFetch = opts.fetchImpl || fetch;
  const eff = resolveEffectiveModalServerlessConfig();
  const rawBrain = String(opts.brainUrl !== undefined ? opts.brainUrl : eff.brainUrl).trim();
  const rawVoice = String(opts.voiceUrl !== undefined ? opts.voiceUrl : eff.voiceUrl).trim();
  const token = String(opts.token !== undefined ? opts.token : eff.token).trim();
  const hasBrain = isModalServerlessUrl(rawBrain);
  const hasVoice = isModalServerlessUrl(rawVoice);

  if (!hasBrain && !hasVoice) {
    clearWakePending();
    return Promise.resolve(getModalStatus());
  }

  const maxWaitMs = opts.maxWaitMs ?? 150_000;
  const roundTimeoutMs = opts.roundTimeoutMs ?? 12_000;
  const pauseMs = opts.pauseMs ?? 2_000;

  setWakePending(Math.max(maxWaitMs + 30_000, MODAL_WAKE_TTL_MS));
  const startedAt = Date.now();

  const run = (async (): Promise<ModalRuntimeStatus> => {
    let round = 0;
    let lastVoiceOnline = false;

    while (Date.now() - startedAt < maxWaitMs) {
      round++;
      const elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
      const pct = Math.min(92, Math.max(14, Math.round(14 + (elapsedSec / 95) * 78) + (lastVoiceOnline ? 8 : 0)));

      emitStatus({
        ...modalStatus,
        state: "waking",
        brainUrl: hasBrain ? rawBrain : "",
        voiceUrl: hasVoice ? rawVoice : "",
        brainOnline: false,
        voiceOnline: lastVoiceOnline,
        pct: Math.min(94, pct),
        elapsedSec,
        authError: false,
        message: lastVoiceOnline
          ? `⚡ Głos PL gotowy · budzę mózg 72B (${formatElapsedMmSs(elapsedSec)}) — możesz korzystać z apki`
          : `⚡ Budzę Modal 72B (${formatElapsedMmSs(elapsedSec)}) — możesz wyjść z ustawień lub apki`,
      });

      const probe = await probeModalOnce({
        rawBrain,
        rawVoice,
        token,
        timeoutMs: roundTimeoutMs,
        doFetch,
      });

      if (probe.voiceOnline) lastVoiceOnline = true;

      if (probe.authError) {
        clearWakePending();
        return emitStatus({
          state: "error",
          brainUrl: hasBrain ? rawBrain : "",
          voiceUrl: hasVoice ? rawVoice : "",
          brainOnline: false,
          voiceOnline: probe.voiceOnline,
          authError: true,
          latencyMs: probe.latencyMs,
          checkedAt: Date.now(),
          pct: 0,
          message: "🔑 Nieprawidłowy klucz dostępu do Modal — wklej poprawny VLLM_API_KEY.",
        });
      }

      const readyNow = hasBrain ? probe.brainOnline : probe.voiceOnline;
      if (readyNow) {
        clearWakePending();
        if (probe.activeModel && store.settings.provider === "modal" && isModalServerlessUrl(store.settings.modalUrl)) {
          store.setSettings({ model: probe.activeModel });
        }
        try {
          resetHealth();
        } catch {
          /* ignore */
        }
        const shortName = probe.activeModel ? probe.activeModel.split("/").pop() : "Qwen2.5-72B";
        return emitStatus({
          state: "online",
          brainUrl: hasBrain ? rawBrain : "",
          voiceUrl: hasVoice ? rawVoice : "",
          brainOnline: probe.brainOnline,
          voiceOnline: probe.voiceOnline,
          activeModel: probe.activeModel || (store.settings.provider === "modal" && isModalServerlessUrl(store.settings.modalUrl) ? store.settings.model : eff.model),
          latencyMs: probe.latencyMs,
          checkedAt: Date.now(),
          pct: 100,
          elapsedSec: Math.floor((Date.now() - startedAt) / 1000),
          authError: false,
          message: `🟢 Modal gotowy (${shortName})${probe.voiceOnline ? " + Polski głos ON" : ""}!`,
        });
      }

      if (Date.now() - startedAt >= maxWaitMs) break;
      await new Promise((r) => setTimeout(r, round === 1 ? Math.min(1200, pauseMs) : pauseMs));
    }

    clearWakePending();
    return emitStatus({
      state: "sleeping",
      brainUrl: hasBrain ? rawBrain : "",
      voiceUrl: hasVoice ? rawVoice : "",
      brainOnline: false,
      voiceOnline: lastVoiceOnline,
      checkedAt: Date.now(),
      pct: 0,
      authError: false,
      message: "💤 Modal nadal się uruchamia w chmurze — możesz już napisać wiadomość, odpowie gdy wstanie.",
    });
  })();

  inFlightWake = run;
  run.finally(() => {
    if (inFlightWake === run) inFlightWake = null;
  });
  return run;
}

/**
 * Jeśli użytkownik rozpoczął budzenie Modala, wyszedł z aplikacji Androida i wrócił —
 * wznów budzenie automatycznie bez klikania (zero ręcznej obsługi).
 */
export function resumeModalWakeIfNeeded(): Promise<ModalRuntimeStatus> | null {
  if (inFlightWake) return inFlightWake;
  if (!hasPendingModalWake()) return null;
  const eff = resolveEffectiveModalServerlessConfig();
  if (!isModalServerlessUrl(eff.brainUrl) && !isModalServerlessUrl(eff.voiceUrl)) {
    clearWakePending();
    return null;
  }
  return startModalWakeInBackground();
}

/**
 * Delikatny ping podtrzymujący ciepły kontener Modal WYŁĄCZNIE podczas aktywnej rozmowy głosowej
 * (LiveOverlay). Po zamknięciu LiveOverlay pingi ustają → Modal usypia po 60 s za $0.
 */
export async function keepModalWarmOnce(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const eff = resolveEffectiveModalServerlessConfig();
  const hasBrain = isModalServerlessUrl(eff.brainUrl);
  const hasVoice = isModalServerlessUrl(eff.voiceUrl);
  if (!hasBrain && !hasVoice) return false;
  const probe = await probeModalOnce({
    rawBrain: eff.brainUrl,
    rawVoice: eff.voiceUrl,
    token: eff.token,
    timeoutMs: 8_000,
    doFetch: fetchImpl,
  });
  return probe.brainOnline || probe.voiceOnline;
}

/** 1-klik podłączenie Modala z linku `jarvis-modal://`, JSON albo surowego URL `*.modal.run`. */
export async function connectModalFromInput(
  raw: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; backgroundWake?: boolean } = {},
): Promise<{ ok: boolean; status: ModalRuntimeStatus; message: string }> {
  const parsed = parseModalPairingInput(raw);
  if (!parsed || (!parsed.brainUrl && !parsed.voiceUrl)) {
    return {
      ok: false,
      status: getModalStatus(),
      message: "Nie rozpoznano adresu Modal. Wklej swój klucz dostępu w pole obok lub link jarvis-modal://…",
    };
  }

  const sameHost = (a?: string, b?: string): boolean => {
    if (!a || !b) return false;
    try {
      return new URL(a).hostname.toLowerCase() === new URL(b).hostname.toLowerCase();
    } catch {
      return false;
    }
  };
  const brainChanged = Boolean(parsed.brainUrl && !sameHost(parsed.brainUrl, store.settings.modalUrl));
  const voiceChanged = Boolean(parsed.voiceUrl && !sameHost(parsed.voiceUrl, store.settings.modalVoiceUrl));
  const hostChanged = brainChanged || voiceChanged;

  const nextKeys = { ...store.settings.keys };
  if (parsed.token) nextKeys.modal = parsed.token;
  else if (hostChanged) delete nextKeys.modal;

  const patch: Record<string, unknown> = {
    keys: nextKeys,
    freeMode: false,
    onDeviceOnly: false,
  };
  if (parsed.brainUrl) {
    const cleanBrain = parsed.brainUrl.replace(/\/+$/, "");
    patch.modalUrl = /\/v1$/i.test(cleanBrain) ? cleanBrain : `${cleanBrain}/v1`;
    patch.provider = "modal";
  }
  if (parsed.voiceUrl) {
    patch.modalVoiceUrl = normalizeModalVoiceUrl(parsed.voiceUrl);
  }
  if (parsed.model) {
    patch.model = parsed.model;
    if (isUncensored(parsed.model)) patch.unfilteredLocal = true;
  }

  store.setSettings(patch as Partial<typeof store.settings>);
  try {
    resetHealth();
  } catch {
    /* ignore */
  }

  const targetBrain = typeof patch.modalUrl === "string" ? patch.modalUrl : store.settings.modalUrl;
  const targetVoice = typeof patch.modalVoiceUrl === "string" ? patch.modalVoiceUrl : store.settings.modalVoiceUrl;
  const targetToken = parsed.token || (hostChanged ? "" : getModalToken());

  const st = await wakeModalGpu({
    brainUrl: targetBrain,
    voiceUrl: targetVoice,
    token: targetToken,
    timeoutMs: opts.timeoutMs ?? 8_000,
    fetchImpl: opts.fetchImpl,
  });

  if (st.authError) {
    return {
      ok: false,
      status: st,
      message: "🔑 Klucz dostępu nie pasuje (HTTP 401). Sprawdź swój klucz VLLM_API_KEY i spróbuj ponownie.",
    };
  }

  if (st.state === "online") {
    return {
      ok: true,
      status: st,
      message: `🟢 Połączono z Modal 72B${st.activeModel ? ` (${st.activeModel.split("/").pop()})` : ""}${st.voiceOnline ? " + Polski głos" : ""}!`,
    };
  }

  // Serwer śpi na $0 — odpal pełne, odporne budzenie w tle (do 150 s), które przeżyje wyjście z ustawień/apki!
  if (opts.backgroundWake !== false && !opts.fetchImpl) {
    void startModalWakeInBackground({
      brainUrl: targetBrain,
      voiceUrl: targetVoice,
      token: targetToken,
    });
  }

  return {
    ok: true,
    status: getModalStatus(),
    message: "⚡ Modal zapisany i budzi się teraz w tle (ok. 30–75 s za 1. razem) — możesz już wyjść z ustawień!",
  };
}

/**
 * Odpal lub zmień model na Modal Serverless BEZ WYCHODZENIA Z JARVIS-a!
 * Wywołuje GitHub Actions workflow `deploy-modal.yml` przez REST API przy użyciu tokena GitHub
 * zapisanego w `⚙ → Klucze API → GitHub`.
 */
export async function dispatchModalDeployFromApp(opts: {
  preset: string;
  gpu?: ModalGpuChoice;
  ttsEngine?: ModalTtsEngineChoice;
  deployVoice?: boolean;
  deploySleep?: boolean;
  repo?: string;
  ref?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<ModalDeployResult> {
  const token = String(opts.githubToken ?? getGitHubToken()).trim();
  if (!token) {
    return {
      ok: false,
      message: "Brak tokena GitHub — wklej swój GitHub PAT (z uprawnieniem Actions: Read & Write) w ⚙ → Klucze API → GitHub, aby odpalać Modal 1 klikiem z JARVIS-a.",
    };
  }

  const presetMeta = MODAL_BRAIN_PRESET_CATALOG.find((p) => p.id === opts.preset) || MODAL_BRAIN_PRESET_CATALOG[0];
  const repo = (opts.repo || DEFAULT_MODAL_REPO).trim();
  const ref = (opts.ref || DEFAULT_MODAL_REF).trim();
  const doFetch = opts.fetchImpl || fetch;

  const url = `https://api.github.com/repos/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}/dispatches`;
  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify({
        ref,
        inputs: {
          brain_preset: presetMeta.id,
          gpu_override: opts.gpu || "auto",
          tts_engine: opts.ttsEngine || "auto",
          deploy_voice: opts.deployVoice !== false,
          deploy_sleep: opts.deploySleep !== false,
        },
      }),
    });

    if (res.status === 204 || res.ok) {
      // Od razu ustaw docelowy model w ustawieniach, by po wdrożeniu JARVIS był zgrany z presetem
      store.setSettings({
        model: presetMeta.model,
        ...(presetMeta.uncensored ? { unfilteredLocal: true } : {}),
      });
      return {
        ok: true,
        status: "queued",
        runUrl: `https://github.com/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}`,
        message: `🚀 Uruchomiono wdrożenie Modal: ${presetMeta.badge} ${presetMeta.label} (${opts.gpu && opts.gpu !== "auto" ? opts.gpu : presetMeta.gpu}). Potrwa ok. 1–2 min — kliknij „Sprawdź status”, aby śledzić postęp.`,
      };
    }

    const errData = (await res.json().catch(() => null)) as { message?: string } | null;
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        message: `Brak uprawnień tokena GitHub (HTTP ${res.status}): upewnij się, że PAT ma zakres „workflow” / Actions: Write.`,
      };
    }
    return {
      ok: false,
      message: `Nie udało się uruchomić wdrożenia Modal (HTTP ${res.status}${errData?.message ? `: ${errData.message}` : ""}).`,
    };
  } catch (e) {
    return {
      ok: false,
      message: `Błąd połączenia z GitHub Actions: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/** Sprawdź na żywo status najnowszego uruchomienia `deploy-modal.yml` bez wychodzenia z JARVIS-a. */
export async function pollLatestModalDeployRun(opts: {
  repo?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<ModalDeployResult> {
  const token = String(opts.githubToken ?? getGitHubToken()).trim();
  const repo = (opts.repo || DEFAULT_MODAL_REPO).trim();
  const doFetch = opts.fetchImpl || fetch;

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (token) headers.authorization = `Bearer ${token}`;

  try {
    const res = await doFetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${DEFAULT_WORKFLOW_FILE}/runs?per_page=1`,
      { method: "GET", headers },
    );
    if (!res.ok) {
      return { ok: false, message: `Nie udało się pobrać statusu wdrożenia Modal (HTTP ${res.status}).` };
    }
    const data = (await res.json().catch(() => null)) as {
      workflow_runs?: Array<{
        id?: number;
        status?: string;
        conclusion?: string | null;
        html_url?: string;
        created_at?: string;
      }>;
    } | null;
    const run = data?.workflow_runs?.[0];
    if (!run) {
      return { ok: false, message: "Brak wcześniejszych uruchomień workflow Deploy JARVIS on Modal." };
    }
    const st = run.status || "unknown";
    const conc = run.conclusion ?? null;
    const label =
      st === "completed"
        ? conc === "success"
          ? "✅ Modal wdrożony pomyślnie! Możesz kliknąć „⚡ Wybudź Modal GPU” i rozmawiać."
          : `⚠ Ostatnie wdrożenie zakończyło się statusem: ${conc || "failure"} (sprawdź sekrety MODAL_TOKEN_ID / MODAL_TOKEN_SECRET / VLLM_API_KEY w GitHub).`
        : st === "in_progress"
          ? "⏳ Trwa wdrażanie Modal Brain + Voice w chmurze (~1–2 min)…"
          : "🕒 Wdrożenie Modal w kolejce GitHub Actions…";

    return {
      ok: st !== "completed" || conc === "success",
      runId: run.id,
      runUrl: run.html_url,
      status: st,
      conclusion: conc,
      message: label,
    };
  } catch (e) {
    return {
      ok: false,
      message: `Błąd odczytu statusu wdrożenia: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

export const MODAL_PRICING_VERSION = "2026-12" as const;
export const MODAL_GPU_HOURLY_USD = {
  T4: 0.54,
  L4: 0.742,
  L40S: 1.95,
  "A100-40GB": 2.189,
  "A100-80GB": 2.689,
  H100: 4.291,
} as const;
export type ModalPricedGpuKey = keyof typeof MODAL_GPU_HOURLY_USD;

export type ModalTurnTier = "FAST" | "SMART" | "DEEP";

export interface ModalTurnRoutingDecision {
  tier: ModalTurnTier;
  requiresToolCalling: boolean;
  recommendedPresetId: string;
  preferToolCapableModel: boolean;
  reason: string;
}

/**
 * Pure: inteligentny routing tury dla Modal (`FAST` / `SMART` / `DEEP`) oraz wykrywanie potrzeby
 * narzędzi (Computer Use, pliki, poczta, kod, elektronika). Gdy bieżący model nie ma natywnego parsera
 * narzędzi (np. Dolphin-24B), oznacza `preferToolCapableModel: true` (lub uruchamia rescue JSON).
 */
export function selectModalTurnTier(
  query: string,
  opts: { activeModel?: string; hasImage?: boolean; mode?: "auto" | "fast" | "smart" | "deep" } = {},
): ModalTurnRoutingDecision {
  const q = String(query || "").trim();
  const low = q.toLowerCase();
  const active = String(opts.activeModel || "").toLowerCase();
  const requiresToolCalling =
    /\b(otw[oó]rz|kliknij|przesu[ńn]|wpisz|uruchom|wy[śs]lij|sprawd[źz]\s+(?:mail|kalendarz|sms|dysk|okna)|zapisz\s+(?:plik|zadanie)|zrób\s+zrzut|zdiagnozuj|pobierz|przelicz|kontynuuj(?:my|emy)?\s+wczorajsz)\b/.test(
      low,
    );
  const deepSignal =
    Boolean(opts.hasImage) ||
    q.length > 260 ||
    /\b(architektur|debug|stm32|esp32|pcb|i2c|spi|uart|mosfet|algorytm|refaktor|dlaczego|przeanalizuj|por[oó]wnaj|bezpiecze[ńn]stw)\b/.test(
      low,
    );
  const tier: ModalTurnTier =
    opts.mode === "fast"
      ? "FAST"
      : opts.mode === "deep"
        ? "DEEP"
        : opts.mode === "smart"
          ? "SMART"
          : deepSignal
            ? "DEEP"
            : requiresToolCalling || q.length > 75
              ? "SMART"
              : "FAST";
  const modelLacksNativeToolParser = /dolphin|cydonia|euryale/i.test(active);
  const recommendedPresetId =
    tier === "DEEP"
      ? "qwen2.5-72b-awq"
      : tier === "SMART"
        ? "qwen3-32b-awq"
        : requiresToolCalling
          ? "qwen3-32b-awq"
          : "dolphin-24b-uncensored";
  return {
    tier,
    requiresToolCalling,
    recommendedPresetId,
    preferToolCapableModel: requiresToolCalling && modelLacksNativeToolParser,
    reason:
      tier === "DEEP"
        ? "Złożone rozumowanie/inżynieria/wizja — eskalacja do tieru DEEP."
        : requiresToolCalling
          ? "Wykryto intencję narzędziową/Computer Use — wymagane niezawodne wywołania funkcji."
          : tier === "SMART"
            ? "Standardowy dialog i analiza (SMART)."
            : "Szybka odpowiedź konwersacyjna (FAST).",
  };
}

/**
 * Rzeczywista weryfikacja inferencji Modal (nie tylko `/health`, lecz opcjonalna lekka sonda `/v1/models`
 * + test `/v1/chat/completions` z `max_tokens: 4` przy sprawdzeniu gotowości).
 */
export async function verifyModalInferenceProbe(opts: {
  brainUrl?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
} = {}): Promise<{ ok: boolean; model?: string; latencyMs: number; error?: string }> {
  const doFetch = opts.fetchImpl || fetch;
  const rawBrain = String(opts.brainUrl ?? store.settings.modalUrl ?? "").trim();
  if (!isModalServerlessUrl(rawBrain)) {
    return { ok: false, latencyMs: 0, error: "Brak poprawnego URL Modal Brain (*.modal.run)." };
  }
  const base = normalizeModalEndpoint(rawBrain).replace(/\/v1\/chat\/completions$/i, "");
  const token = String(opts.token ?? getModalToken()).trim();
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12_000);
  try {
    const modelsRes = await doFetch(`${base}/v1/models`, { method: "GET", headers, signal: ctrl.signal });
    if (modelsRes.status === 401 || modelsRes.status === 403) {
      return { ok: false, latencyMs: Math.max(1, Date.now() - t0), error: "HTTP 401/403 — nieprawidłowy token Modal." };
    }
    if (!modelsRes.ok) {
      return { ok: false, latencyMs: Math.max(1, Date.now() - t0), error: `HTTP ${modelsRes.status} z /v1/models.` };
    }
    const modelsJson = (await modelsRes.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
    const activeModel = modelsJson?.data?.[0]?.id || store.settings.model || "Qwen/Qwen2.5-72B-Instruct-AWQ";
    const inferRes = await doFetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers,
      signal: ctrl.signal,
      body: JSON.stringify({
        model: activeModel,
        messages: [{ role: "user", content: "OK" }],
        max_tokens: 4,
        temperature: 0,
      }),
    });
    if (!inferRes.ok) {
      return {
        ok: false,
        model: activeModel,
        latencyMs: Math.max(1, Date.now() - t0),
        error: `Inferencja nie przeszła (HTTP ${inferRes.status}).`,
      };
    }
    return {
      ok: true,
      model: activeModel,
      latencyMs: Math.max(1, Date.now() - t0),
    };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Math.max(1, Date.now() - t0),
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    clearTimeout(timer);
  }
}
