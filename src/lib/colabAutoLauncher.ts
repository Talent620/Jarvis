/**
 * JARVIS Colab Auto-Launcher — autonomiczne uruchamianie, parowanie, wznawianie i zatrzymywanie
 * Google Colab GPU BEZPOŚREDNIO Z WNĘTRZA JARVIS-A (Android APK + Ubuntu Desktop).
 *
 * Wykorzystuje oficjalne mechanizmy Google z 2026 roku:
 *  1. Oficjalny Google Colab Hosted MCP / REST API (`https://colaboratory.googleapis.com/mcp`)
 *     — działa bezpośrednio na Android APK (przez CapacitorHttp bez CORS) oraz na Ubuntu Desktop!
 *  2. Oficjalny Google Colab CLI (`google-colab-cli`) przez Electron IPC na Ubuntu Desktop
 *     — zero ręcznej konfiguracji Google Cloud Console na PC!
 *
 * Bezpieczeństwo & kompatybilność:
 *  - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez Unicode property escapes.
 *  - Zero sekretów w kodzie i logach; wszystkie tokeny przechowywane lokalnie i szyfrowane przez secretsVault.
 */
import { Capacitor } from "@capacitor/core";
import { store } from "./store";
import { fetchTimeout } from "./http";
import { resetHealth } from "./autocore/health";
import { parseKeys } from "./keys";
import {
  checkActiveColabHealth,
  connectColabFromInput,
  disconnectColab,
  isColabConfigured,
  shutdownColabServerNow,
} from "./colabConnect";
import {
  evaluateColabStartGate,
  normalizeColabGpuKey,
  registerColabLowBalanceStopHandler,
  syncColabBalanceFromCli,
} from "./colabTelemetry";
import { evaluateProviderCostAllowance } from "./globalCostLedger";
import {
  buildBridgeAuthHeaders,
  getHostBridgeConfig,
  getPreferredLiveBridgeUrl,
  isLoopbackHostUrl,
  isStandaloneMobileRuntime,
} from "./hostBridgeResolver";

export const COLAB_MCP_ENDPOINT = "https://colaboratory.googleapis.com/mcp";
export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const MODAL_GOOGLE_SYNC_URL = "https://ajozefczak59--jarvis-sleep-sync-web.us-east.modal.run/v1/google-sync";
export const DEFAULT_COLAB_QUOTA_PROJECT = "quantum-flow-497601-p7";
export const COLAB_OAUTH_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/colaboratory",
  "https://www.googleapis.com/auth/drive.readonly",
];
export const COLAB_NOTEBOOK_RAW_URL =
  "https://raw.githubusercontent.com/Talent620/Jarvis/main/JARVIS_COLAB_LIVE_PHONE.ipynb";
export const COLAB_NOTEBOOK_RAW_FALLBACK_URL =
  "https://raw.githubusercontent.com/Talent620/Jarvis/main/JARVIS_COLAB_LIVE_PHONE.ipynb";

export interface GoogleKeySyncOutcome {
  ok: boolean;
  modalConfigured: boolean;
  geminiCount: number;
  quotaProject?: string;
  syncedKeys: string[];
  message: string;
}

export type ColabGpuTarget = "AUTO" | "L4" | "A100" | "T4" | "H100";

export type ColabLaunchStepId =
  | "auth"
  | "check_runtimes"
  | "reuse_runtime"
  | "allocate_runtime"
  | "open_notebook"
  | "wait_gpu"
  | "start_server_tunnel"
  | "receive_pairing"
  | "wire_pipeline"
  | "verify_response"
  | "ready";

export interface LastWorkingColabConfig {
  gpu?: string;
  model?: string;
  endpoint?: string;
  warmupDurationMs?: number;
  updatedAt: number;
}

export interface ColabModelPreset {
  id: string;
  label: string;
  badge: string;
  recommendedGpu: Exclude<ColabGpuTarget, "AUTO">;
  uncensored: boolean;
  tagline: string;
}

export const COLAB_AUTO_MODEL_CATALOG: ColabModelPreset[] = [
  {
    id: "AUTO (najmocniejszy dopasowany do GPU)",
    label: "AUTO (najlepszy dla wykrytego GPU)",
    badge: "✨",
    recommendedGpu: "L4",
    uncensored: true,
    tagline: "Automatycznie dobiera szybki model pod VRAM (L4/T4→Qwen2.5-14B-AWQ, A100-40→Qwen3-32B-AWQ, A100-80→72B-AWQ)",
  },
  {
    id: "AUTO_LIVE (Modal-grade AWQ — najszybszy start)",
    label: "AUTO LIVE (szybki start AWQ jak Modal)",
    badge: "⚡",
    recommendedGpu: "L4",
    uncensored: false,
    tagline: "Pre-kwantyzowane AWQ 4-bit (3.5× szybsze pobieranie, 0 ms <think>, 70–120 tok/s vLLM)",
  },
  {
    id: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    label: "Dolphin 24B Venice (0 cenzury)",
    badge: "🐬",
    recommendedGpu: "L4",
    uncensored: true,
    tagline: "Naturalna rozmowa, świetny polski, idealny na L4 (stawka wg Colab Resources)",
  },
  {
    id: "huihui-ai/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated",
    label: "Mistral Small 3.2 24B (0 cenzury)",
    badge: "⚡",
    recommendedGpu: "L4",
    uncensored: true,
    tagline: "Świeży Mistral 3.2 24B abliterated — błyskotliwy i szybki na L4",
  },
  {
    id: "TheDrummer/Cydonia-24B-v4.3",
    label: "Cydonia 24B v4.3 (18+ / roleplay)",
    badge: "🔥",
    recommendedGpu: "L4",
    uncensored: true,
    tagline: "Kreatywny, barwny styl rozmowy i 0 odmów na L4",
  },
  {
    id: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
    label: "Qwen3.6 35B MoE (80–120 tok/s)",
    badge: "🚀",
    recommendedGpu: "A100",
    uncensored: true,
    tagline: "Rakieta głosowa MoE (wiedza 35B, prędkość 3B) — błyskawiczne odpowiedzi na A100",
  },
  {
    id: "Sao10K/L3.3-70B-Euryale-v2.3",
    label: "Euryale 70B v2.3 (flagowiec 70B)",
    badge: "👑",
    recommendedGpu: "A100",
    uncensored: true,
    tagline: "Najbardziej ludzkie rozmowy i głębia 70B na A100 80 GB",
  },
  {
    id: "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
    label: "Llama 3.3 70B Abliterated",
    badge: "🐉",
    recommendedGpu: "A100",
    uncensored: true,
    tagline: "Wszechstronny kolos 70B bez cenzury na A100 80 GB",
  },
  {
    id: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    label: "Qwen 2.5 72B AWQ",
    badge: "🧠",
    recommendedGpu: "A100",
    uncensored: false,
    tagline: "Maksymalna wiedza, kod i analityka 72B na A100 80 GB",
  },
  {
    id: "RedHatAI/Qwen3.8-27B-MXFP4",
    label: "Qwen3.8-27B MXFP4 (Normal/A100-40)",
    badge: "🧬",
    recommendedGpu: "A100",
    uncensored: false,
    tagline: "Cortex B vLLM >=0.17.0: A100 40 GB lub ciasny L4 24 GB (UNVERIFIED_NEEDS_LIVE_GPU)",
  },
  {
    id: "Qwen/Qwen3.8-27B-FP8",
    label: "Qwen3.8-27B FP8 (Deep A100-80)",
    badge: "👑",
    recommendedGpu: "A100",
    uncensored: false,
    tagline: "Oficjalny Deep Mode Qwen3.8-27B FP8 dla A100 80 GB (UNVERIFIED_NEEDS_LIVE_GPU)",
  },
];

export type ColabAutoPhase =
  | "idle"
  | "checking"
  | "authenticating"
  | "allocating_gpu"
  | "booting_server"
  | "waiting_tunnel"
  | "connecting"
  | "ready"
  | "stopping"
  | "error";

export interface ColabAutoState {
  phase: ColabAutoPhase;
  pct: number;
  message: string;
  stepIndex?: number;
  stepTotal?: number;
  stepId?: ColabLaunchStepId;
  runtimeName?: string;
  sessionName?: string;
  gpu?: string;
  model?: string;
  subscriptionTier?: string;
  inferenceVerified?: boolean;
  authExpired?: boolean;
  lastWorkingGpu?: string;
  lastWorkingModel?: string;
  updatedAt: number;
  error?: string;
}

export interface ParsedGoogleTokenJson {
  ok: boolean;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  accessToken?: string;
  quotaProject?: string;
  message: string;
}

export interface ColabRuntimeSpecItem {
  variant: string;
  accelerator: string;
  shape: string;
  eligible: boolean;
}

export interface ColabRemoteRuntimeInfo {
  name: string;
  variant?: string;
  accelerator?: string;
  shape?: string;
  connectionUrl?: string;
  expireTime?: string;
}

export interface ColabAccountInfo {
  ok: boolean;
  subscriptionTier?: string;
  specs: ColabRuntimeSpecItem[];
  runtimes: ColabRemoteRuntimeInfo[];
  via: "mcp" | "desktop-cli" | "none";
  cliInstalled?: boolean;
  cliSignedIn?: boolean;
  error?: string;
}

export interface ColabAutoLaunchOutcome {
  ok: boolean;
  alreadyOnline?: boolean;
  gpuMismatch?: boolean;
  reusedRuntime?: boolean;
  recoveredTunnel?: boolean;
  inferenceVerified?: boolean;
  authExpired?: boolean;
  runtimeName?: string;
  sessionName?: string;
  gpu?: string;
  model?: string;
  url?: string;
  cuMode?: "full_cost_control" | "bounded_test_session";
  remediationCode?: string;
  warmupDurationMs?: number;
  via?: "already-online" | "mcp" | "desktop-cli";
  message: string;
}

interface DesktopColabBridge {
  colabCliStatus?: () => Promise<{
    ok: boolean;
    installed?: boolean;
    signedIn?: boolean;
    command?: string;
    tokenDetected?: boolean;
    tokenPath?: string;
    usage?: string;
    error?: string;
  }>;
  colabCliListSessions?: () => Promise<{
    ok: boolean;
    installed?: boolean;
    authExpired?: boolean;
    sessions?: Array<{ id: string; gpu?: string; status?: string }>;
    error?: string;
  }>;
  colabCliInstall?: () => Promise<{ ok: boolean; output?: string; error?: string }>;
  colabCliStart?: (opts: {
    gpu?: string;
    model?: string;
    idleStopMinutes?: number;
    ttsVoice?: string;
    sessionName?: string;
    cuEstimatePerHour?: number;
    cuBudget?: number;
    sessionMaxMinutes?: number;
    boundedTestSession?: boolean;
  }) => Promise<{
    ok: boolean;
    url?: string;
    token?: string;
    pairingCode?: string;
    model?: string;
    gpu?: string;
    sessionName?: string;
    error?: string;
  }>;
  colabCliStop?: (sessionName?: string) => Promise<{ ok: boolean; error?: string }>;
  colabReadLocalToken?: () => Promise<{
    ok: boolean;
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    quotaProject?: string;
    source?: string;
    error?: string;
  }>;
  colabWriteLocalToken?: (tokenData: Record<string, string>) => Promise<{ ok: boolean; path?: string; error?: string }>;
  colabHeadlessAuthStart?: (opts?: Record<string, unknown>) => Promise<{
    ok: boolean;
    alreadySignedIn?: boolean;
    waitingForCode?: boolean;
    authUrl?: string;
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    quotaProject?: string;
    source?: string;
    error?: string;
  }>;
  colabHeadlessAuthSubmitCode?: (code: string) => Promise<{
    ok: boolean;
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    quotaProject?: string;
    source?: string;
    error?: string;
  }>;
  colabOAuthConnect?: (clientId: string, clientSecret: string) => Promise<{
    ok: boolean;
    refresh_token?: string;
    access_token?: string;
    error?: string;
  }>;
  colabMcpCall?: (payload: {
    url: string;
    headers: Record<string, string>;
    body: string;
    timeoutMs?: number;
  }) => Promise<{
    ok: boolean;
    status: number;
    contentType?: string;
    text: string;
    error?: string;
  }>;
  colabOAuthTokenExchange?: (payload: Record<string, string>) => Promise<{
    ok: boolean;
    status: number;
    data?: Record<string, unknown>;
    error?: string;
  }>;
  readColabHeartbeat?: () => Promise<{
    ok: boolean;
    payload?: Record<string, unknown> | null;
    source?: string;
    error?: string;
  }>;
}

async function fetchPairedColabBridgeJson<T extends Record<string, unknown>>(
  pathname: string,
  init?: RequestInit,
  fallbackError = "Brak odpowiedzi mostka hosta PC.",
): Promise<T> {
  const base = getPreferredLiveBridgeUrl();
  const tok = String(store.settings.liveVoiceToken || "").trim();
  if (!base || !tok) {
    return { ok: false, error: fallbackError } as unknown as T;
  }
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 12_000) : null;
  try {
    const resp = await fetch(`${base}${pathname}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...buildBridgeAuthHeaders(tok, false),
        ...(init?.headers as Record<string, string> | undefined),
      },
      signal: ctrl?.signal,
    });
    const data = (await resp.json().catch(() => null)) as T | null;
    if (data && typeof data === "object") return data;
    return { ok: false, error: `Mostek Live zwrócił HTTP ${resp.status}.` } as unknown as T;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : fallbackError } as unknown as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getDesktopBridge(): DesktopColabBridge | null {
  if (typeof window !== "undefined") {
    const w = window as unknown as { jarvisDesktop?: DesktopColabBridge; electronAPI?: DesktopColabBridge };
    if (w.jarvisDesktop) return w.jarvisDesktop;
    if (w.electronAPI) return w.electronAPI;
  }
  const cfg = getHostBridgeConfig();
  const tok = String(store.settings.liveVoiceToken || "").trim();
  if ((cfg.lanUrl || cfg.tailscaleUrl) && tok && getPreferredLiveBridgeUrl()) {
    return {
      colabCliStatus: () => fetchPairedColabBridgeJson("/api/colab/cli-status", { method: "GET" }),
      colabCliListSessions: () => fetchPairedColabBridgeJson("/api/colab/cli-sessions", { method: "GET" }),
      colabCliStart: (opts) =>
        fetchPairedColabBridgeJson("/api/colab/cli-start", {
          method: "POST",
          body: JSON.stringify(opts || {}),
        }),
      colabCliStop: (sessionName) =>
        fetchPairedColabBridgeJson("/api/colab/cli-stop", {
          method: "POST",
          body: JSON.stringify({ sessionName: sessionName || "" }),
        }),
    };
  }
  return null;
}

/** Generuje UUID v4 kompatybilne z ES2019 / Chrome 79 (bez wymogu crypto.randomUUID). */
export function makeUuidV4(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex: string[] = [];
  for (let i = 0; i < 16; i++) {
    hex.push(bytes[i].toString(16).padStart(2, "0"));
  }
  return (
    hex.slice(0, 4).join("") +
    "-" +
    hex.slice(4, 6).join("") +
    "-" +
    hex.slice(6, 8).join("") +
    "-" +
    hex.slice(8, 10).join("") +
    "-" +
    hex.slice(10, 16).join("")
  );
}

// ───────────────────── Stan reaktywny dla UI (Settings / LiveOverlay / App) ─────────────────────

const stateListeners = new Set<(st: ColabAutoState) => void>();
let autoState: ColabAutoState = {
  phase: "idle",
  pct: 0,
  message: "",
  updatedAt: 0,
};
let inFlightLaunch: Promise<ColabAutoLaunchOutcome> | null = null;
let inFlightKeySync: Promise<GoogleKeySyncOutcome> | null = null;
let lastAutoBgAttemptAt = 0;
let lastKeySyncAt = 0;

// Pamięć podręczna świeżego access_token (tylko w RAM, nigdy nie trafia do logów)
let cachedAccessToken = "";
let cachedAccessTokenExpMs = 0;

export function getColabAutoState(): ColabAutoState {
  return { ...autoState };
}

export function subscribeColabAutoState(fn: (st: ColabAutoState) => void): () => void {
  stateListeners.add(fn);
  fn(getColabAutoState());
  return () => {
    stateListeners.delete(fn);
  };
}

const COLAB_BOOT_PENDING_KEY = "jarvis.colab.bootPendingUntil";
const COLAB_OAUTH_EXP_KEY = "jarvis.colab.oauthExp.v1";
const COLAB_BOOT_TTL_MS = 8 * 60_000;

function writeStoredColabOAuthExpMs(expMs: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (expMs > 0 && Number.isFinite(expMs)) {
      localStorage.setItem(COLAB_OAUTH_EXP_KEY, String(Math.round(expMs)));
    } else {
      localStorage.removeItem(COLAB_OAUTH_EXP_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function readStoredColabOAuthExpMs(): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    const n = Number(localStorage.getItem(COLAB_OAUTH_EXP_KEY) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function setColabBootPending(active: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (active) localStorage.setItem(COLAB_BOOT_PENDING_KEY, String(Date.now() + COLAB_BOOT_TTL_MS));
    else localStorage.removeItem(COLAB_BOOT_PENDING_KEY);
  } catch {
    /* ignore */
  }
}

export function hasPendingColabBoot(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    return Number(localStorage.getItem(COLAB_BOOT_PENDING_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

function updateAutoState(patch: Partial<ColabAutoState>): void {
  autoState = {
    ...autoState,
    ...patch,
    updatedAt: Date.now(),
  };
  if (
    autoState.phase === "authenticating" ||
    autoState.phase === "allocating_gpu" ||
    autoState.phase === "booting_server" ||
    autoState.phase === "waiting_tunnel" ||
    autoState.phase === "connecting"
  ) {
    setColabBootPending(true);
  } else if (
    autoState.phase === "ready" ||
    autoState.phase === "idle" ||
    autoState.phase === "stopping" ||
    autoState.phase === "error"
  ) {
    setColabBootPending(false);
  }
  const snap = getColabAutoState();
  for (const fn of stateListeners) {
    try {
      fn(snap);
    } catch {
      /* izoluj błąd listenera */
    }
  }
}

export function resetColabAutoRuntimeCacheForTests(): void {
  cachedAccessToken = "";
  cachedAccessTokenExpMs = 0;
  writeStoredColabOAuthExpMs(0);
  inFlightLaunch = null;
  inFlightKeySync = null;
  lastAutoBgAttemptAt = 0;
  lastKeySyncAt = 0;
  setColabBootPending(false);
  autoState = { phase: "idle", pct: 0, message: "", updatedAt: 0 };
}

// ───────────────────── Poświadczenia OAuth Google Colab ─────────────────────

export function hasColabApiCredentials(): boolean {
  const s = store.settings;
  const hasRefresh = Boolean(
    String(s.colabOAuthRefreshToken || "").trim() &&
      String(s.colabOAuthClientId || s.googleClientId || "").trim(),
  );
  const hasAccess = Boolean(String(s.colabOAuthAccessToken || "").trim());
  return hasRefresh || hasAccess;
}

function stripInvisibleAndSmartQuotes(raw: string): string {
  let text = String(raw || "")
    .replace(/\uFEFF|\u200B|\u200C|\u200D|\u2060/g, "")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
  // Usuń ewentualne ogrodzenia markdown ```json ... ```
  if (text.startsWith("```")) {
    text = text.replace(/^```[a-zA-Z0-9_-]*\s*/, "").replace(/\s*```$/, "").trim();
  }
  return text;
}

/**
 * Naprawia łamanie długich tokenów przez terminal mobilny (np. Cloud Shell na Androidzie),
 * które wstawia surowe znaki nowej linii wewnątrz wartości tekstowych JSON.
 */
function repairMultilineJsonStrings(input: string): string {
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inStr) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inStr = false;
      } else if (ch === "\r" || ch === "\n") {
        // Pomiń zawijanie wiersza wewnątrz tokena / klucza JSON
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

function tryParseJsonObject(candidate: string): Record<string, unknown> | null {
  try {
    const obj = JSON.parse(candidate);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      return obj as Record<string, unknown>;
    }
  } catch {
    // spróbujemy dalszych napraw poniżej
  }
  return null;
}

function extractFallbackOAuthFields(text: string): Record<string, string> {
  const keys = [
    "client_id",
    "clientId",
    "client_secret",
    "clientSecret",
    "refresh_token",
    "refreshToken",
    "token",
    "access_token",
    "accessToken",
    "quota_project_id",
    "quotaProject",
    "project_id",
  ];
  const out: Record<string, string> = {};
  for (const key of keys) {
    // Dopasuj pełną wartość w cudzysłowach (nawet wieloliniową)
    const quotedRe = new RegExp(`["']?${key}["']?\\s*:\\s*"([^"]*)"`);
    const m = text.match(quotedRe);
    if (m && m[1]) {
      const cleanedVal = m[1].replace(/\s+/g, "");
      if (cleanedVal) {
        out[key] = cleanedVal;
        continue;
      }
    }
    // Obsługa uciętego końca schowka na telefonie (brak zamykającego cudzysłowu)
    const truncatedRe = new RegExp(`["']?${key}["']?\\s*:\\s*"([A-Za-z0-9._:/~+\\-\\s]{8,})`);
    const m2 = text.match(truncatedRe);
    if (m2 && m2[1]) {
      const cleanedVal = m2[1].replace(/\s+/g, "");
      if (cleanedVal) out[key] = cleanedVal;
    }
  }
  return out;
}

/**
 * Parsuje wklejony JSON z `colab-cli` (`token.json`), `gcloud` (`application_default_credentials.json`)
 * lub wyeksportowany plik OAuth Google i wyciąga pola potrzebne do automatycznego logowania Colab API.
 * Odporny na typograficzne cudzysłowy i zawijanie wierszy w schowku mobilnym.
 */
export function parseGoogleTokenJson(raw: string): ParsedGoogleTokenJson {
  const text = stripInvisibleAndSmartQuotes(raw);
  if (!text) return { ok: false, message: "Wklej treść pliku token.json lub wybierz plik z telefonu." };

  const compactToken = text.replace(/\s+/g, "");
  // Obsługa także samego access_token (ya29....)
  if (/^ya29\.[A-Za-z0-9._-]{20,}$/.test(compactToken)) {
    return {
      ok: true,
      accessToken: compactToken,
      message: "Rozpoznano token dostępowy Google (access_token).",
    };
  }

  let parsed: Record<string, unknown> | null = tryParseJsonObject(text);

  if (!parsed) {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    const sliced =
      firstBrace >= 0
        ? lastBrace > firstBrace
          ? text.slice(firstBrace, lastBrace + 1)
          : text.slice(firstBrace)
        : text;
    const repaired = repairMultilineJsonStrings(sliced).replace(/,\s*([}\]])/g, "$1");
    parsed = tryParseJsonObject(repaired);
    if (!parsed && repaired.startsWith("{") && !repaired.endsWith("}")) {
      parsed = tryParseJsonObject(`${repaired.replace(/,\s*$/, "")}}`);
    }
  }

  if (!parsed) {
    const fallback = extractFallbackOAuthFields(text);
    if (Object.keys(fallback).length > 0) {
      parsed = fallback;
    }
  }

  if (!parsed) {
    return {
      ok: false,
      message: "Nieprawidłowy JSON. Użyj przycisku „Wybierz plik token.json” lub wklej pełną zawartość pliku.",
    };
  }

  // Obsługa zagnieżdżonego obiektu { installed: { client_id, client_secret } } z Google Cloud Console
  const installed =
    (parsed.installed && typeof parsed.installed === "object" ? (parsed.installed as Record<string, unknown>) : null) ||
    (parsed.web && typeof parsed.web === "object" ? (parsed.web as Record<string, unknown>) : null);

  const cleanVal = (v: unknown) => String(v || "").replace(/\s+/g, "");
  const clientId = cleanVal(parsed.client_id || parsed.clientId || installed?.client_id);
  const clientSecret = cleanVal(parsed.client_secret || parsed.clientSecret || installed?.client_secret);
  const refreshToken = cleanVal(parsed.refresh_token || parsed.refreshToken);
  const accessToken = cleanVal(parsed.token || parsed.access_token || parsed.accessToken);
  const quotaProject = cleanVal(
    parsed.quota_project_id || parsed.quotaProject || parsed.project_id || installed?.project_id,
  );

  if (!refreshToken && !accessToken && !clientId) {
    return {
      ok: false,
      message: "W JSON brakuje refresh_token, access_token oraz client_id.",
    };
  }

  const found: string[] = [];
  if (refreshToken) found.push("refresh_token");
  if (accessToken) found.push("access_token");
  if (clientId) found.push("client_id");
  if (quotaProject) found.push(`projekt ${quotaProject}`);

  return {
    ok: true,
    clientId: clientId || undefined,
    clientSecret: clientSecret || undefined,
    refreshToken: refreshToken || undefined,
    accessToken: accessToken || undefined,
    quotaProject: quotaProject || undefined,
    message: `Zaimportowano dane Google Colab (${found.join(", ")}).`,
  };
}

/** Zapisuje sparsowany token.json / credentials.json w lokalnych (szyfrowanych) ustawieniach JARVIS. */
export function importGoogleTokenJsonToSettings(raw: string): ParsedGoogleTokenJson {
  const res = parseGoogleTokenJson(raw);
  if (!res.ok) return res;
  const patch: Record<string, unknown> = {};
  if (res.clientId) patch.colabOAuthClientId = res.clientId;
  if (res.clientSecret) patch.colabOAuthClientSecret = res.clientSecret;
  if (res.refreshToken) patch.colabOAuthRefreshToken = res.refreshToken;
  if (res.accessToken) {
    patch.colabOAuthAccessToken = res.accessToken;
    cachedAccessToken = res.accessToken;
    cachedAccessTokenExpMs = Date.now() + 45 * 60_000;
  }
  if (res.quotaProject) patch.colabQuotaProject = res.quotaProject;
  // Jeśli użytkownik wgrał trwały refresh_token, włącz od razu auto-start
  if (res.refreshToken || res.accessToken) {
    patch.colabAutoStart = true;
  }
  store.setSettings(patch);
  return res;
}

/** Buduje oficjalny URL zgody Google OAuth 2.0 z zakresem `colaboratory`. */
export function buildColabOAuthAuthorizeUrl(opts: {
  clientId: string;
  redirectUri?: string;
  state?: string;
}): string {
  const cid = String(opts.clientId || "").trim();
  const redirect = String(opts.redirectUri || "http://localhost:8085").trim();
  const u = new URL(GOOGLE_OAUTH_AUTH_URL);
  u.searchParams.set("client_id", cid);
  u.searchParams.set("redirect_uri", redirect);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", COLAB_OAUTH_SCOPES.join(" "));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  if (opts.state) u.searchParams.set("state", opts.state);
  return u.toString();
}

async function postGoogleOAuthForm(params: Record<string, string>): Promise<Record<string, unknown>> {
  const desktop = getDesktopBridge();
  if (desktop?.colabOAuthTokenExchange) {
    const r = await desktop.colabOAuthTokenExchange(params);
    if (!r.ok) {
      throw new Error(r.error || `Google OAuth HTTP ${r.status}`);
    }
    return r.data || {};
  }
  const body = new URLSearchParams(params).toString();
  const res = await fetchTimeout(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  }, 10_000);
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const detail = String(data.error_description || data.error || `HTTP ${res.status}`);
    throw new Error(`Błąd Google OAuth: ${detail}`);
  }
  return data;
}

/** Wymienia kod autoryzacji Google OAuth na trwały refresh_token i zapisuje w ustawieniach. */
export async function exchangeColabOAuthCode(opts: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri?: string;
}): Promise<{ ok: boolean; message: string }> {
  const clientId = String(opts.clientId || "").trim();
  const clientSecret = String(opts.clientSecret || "").trim();
  const rawCode = String(opts.code || "").trim();
  // Użytkownik może wkleić cały adres zwrotny http://localhost:8085/?code=... albo sam kod
  let code = rawCode;
  if (/^https?:\/\//i.test(rawCode)) {
    try {
      const u = new URL(rawCode);
      code = u.searchParams.get("code") || rawCode;
    } catch {
      /* zostaw rawCode */
    }
  }
  if (!clientId || !code) {
    return { ok: false, message: "Podaj Google Client ID oraz kod autoryzacji." };
  }
  try {
    const data = await postGoogleOAuthForm({
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      code,
      redirect_uri: String(opts.redirectUri || "http://localhost:8085").trim(),
      grant_type: "authorization_code",
    });
    const accessToken = String(data.access_token || "").trim();
    const refreshToken = String(data.refresh_token || "").trim();
    const expiresIn = Number(data.expires_in || 3500);
    if (!accessToken && !refreshToken) {
      return { ok: false, message: "Google nie zwrócił tokenu dostępu — spróbuj ponownie z prompt=consent." };
    }
    store.setSettings({
      colabOAuthClientId: clientId,
      ...(clientSecret ? { colabOAuthClientSecret: clientSecret } : {}),
      ...(refreshToken ? { colabOAuthRefreshToken: refreshToken } : {}),
      ...(accessToken ? { colabOAuthAccessToken: accessToken } : {}),
      colabAutoStart: true,
    });
    if (accessToken) {
      cachedAccessToken = accessToken;
      cachedAccessTokenExpMs = Date.now() + Math.max(60, expiresIn - 120) * 1000;
    }
    return {
      ok: true,
      message: refreshToken
        ? "Połączono konto Google Colab (trwały refresh_token zapisany — auto-odświeżanie aktywne!)."
        : "Połączono tymczasowym tokenem dostępu (aby mieć trwały refresh_token, odłącz aplikację na koncie Google i połącz ponownie).",
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

function isSafeModalHostUrl(raw: string): boolean {
  const s = String(raw || "").trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase().replace(/\.+$/, "");
    return u.protocol === "https:" && !u.username && !u.password && host.endsWith(".modal.run") && host.length > ".modal.run".length;
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  doFetch: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await doFetch(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Automatycznie wykrywa aktywny projekt GCP (`colabQuotaProject`) z konta Google użytkownika,
 * jeśli `token.json` nie zawierał pola `quota_project_id`.
 */
export async function discoverGoogleQuotaProject(
  accessToken: string,
  doFetch: typeof fetch = fetch,
): Promise<string> {
  const tok = String(accessToken || "").trim();
  if (!tok) return "";
  const r = await fetchJsonWithTimeout(
    "https://cloudresourcemanager.googleapis.com/v1/projects",
    { method: "GET", headers: { Authorization: `Bearer ${tok}` } },
    5_000,
    doFetch,
  );
  if (!r.ok) return "";
  const rawList = Array.isArray(r.data.projects) ? (r.data.projects as Array<Record<string, unknown>>) : [];
  const activeIds = rawList
    .filter((p) => String(p?.lifecycleState || "") === "ACTIVE" && typeof p?.projectId === "string")
    .map((p) => String(p.projectId).trim())
    .filter(Boolean);
  if (!activeIds.length) return "";

  const picked =
    activeIds.find((id) => id === DEFAULT_COLAB_QUOTA_PROJECT) ||
    activeIds.find((id) => /^quantum-flow-/i.test(id)) ||
    activeIds.find((id) => !/^gen-lang-client-/i.test(id)) ||
    activeIds[0];

  if (picked && !String(store.settings.colabQuotaProject || "").trim()) {
    store.setSettings({ colabQuotaProject: picked });
  }
  return picked;
}

/** Zwraca świeży access_token z zakresem `colaboratory` (automatycznie odświeżając refresh_token i projekt GCP). */
export async function resolveColabAccessToken(opts: { forceRefresh?: boolean } = {}): Promise<{ accessToken: string; quotaProject: string }> {
  const s = store.settings;
  let quotaProject = String(s.colabQuotaProject || "").trim();
  let clientId = String(s.colabOAuthClientId || s.googleClientId || "").trim();
  let clientSecret = String(s.colabOAuthClientSecret || s.googleClientSecret || "").trim();
  let refreshToken = String(s.colabOAuthRefreshToken || "").trim();

  // Na Ubuntu Desktop spróbuj automatycznie odczytać istniejący token z ~/.config/colab-cli lub gcloud ADC
  if (!refreshToken && !String(s.colabOAuthAccessToken || "").trim()) {
    const desktop = getDesktopBridge();
    if (desktop?.colabReadLocalToken) {
      try {
        const loc = await desktop.colabReadLocalToken();
        if (loc?.ok && loc.refreshToken && loc.clientId) {
          clientId = loc.clientId;
          clientSecret = loc.clientSecret || "";
          refreshToken = loc.refreshToken;
          if (!quotaProject && loc.quotaProject) quotaProject = loc.quotaProject;
          store.setSettings({
            colabOAuthClientId: clientId,
            ...(clientSecret ? { colabOAuthClientSecret: clientSecret } : {}),
            colabOAuthRefreshToken: refreshToken,
            ...(loc.quotaProject && !s.colabQuotaProject ? { colabQuotaProject: loc.quotaProject } : {}),
          });
        }
      } catch {
        /* fallback do ustawień */
      }
    }
  }

  let resolvedToken = "";
  if (!opts.forceRefresh && cachedAccessToken && Date.now() < cachedAccessTokenExpMs) {
    resolvedToken = cachedAccessToken;
  } else if (refreshToken && clientId) {
    const data = await postGoogleOAuthForm({
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    const fresh = String(data.access_token || "").trim();
    if (!fresh) {
      throw new Error("Nie udało się odświeżyć tokenu Google Colab — zaloguj się ponownie.");
    }
    const expiresIn = Number(data.expires_in || 3500);
    cachedAccessToken = fresh;
    cachedAccessTokenExpMs = Date.now() + Math.max(60, expiresIn - 120) * 1000;
    writeStoredColabOAuthExpMs(cachedAccessTokenExpMs);
    resolvedToken = fresh;
  } else {
    const directAccess = String(s.colabOAuthAccessToken || "").trim();
    const recordedExp = readStoredColabOAuthExpMs();
    if (directAccess && recordedExp > 0 && Date.now() >= recordedExp) {
      writeStoredColabOAuthExpMs(0);
      store.setSettings({ colabOAuthAccessToken: "" });
    } else if (directAccess) {
      resolvedToken = directAccess;
    }
  }

  if (!resolvedToken) {
    throw new Error(
      "Brak poświadczeń Google Colab API. Kliknij „Połącz konto Google” lub wklej token.json w panelu Colab Auto-Start.",
    );
  }

  if (!quotaProject) {
    try {
      const discovered = await discoverGoogleQuotaProject(resolvedToken);
      if (discovered) quotaProject = discovered;
    } catch {
      /* opcjonalne */
    }
  }

  return { accessToken: resolvedToken, quotaProject };
}

/**
 * Pobiera działające (zweryfikowane na żywo 200 OK) klucze Gemini z projektów `gen-lang-client-*`
 * powiązanych z zalogowanym kontem Google — bez ręcznego przeklejania kluczy AIza.
 */
export async function discoverVerifiedGeminiKeysFromGoogle(
  accessToken: string,
  quotaProject = "",
  doFetch: typeof fetch = fetch,
): Promise<string[]> {
  const tok = String(accessToken || "").trim();
  if (!tok) return [];
  const listRes = await fetchJsonWithTimeout(
    "https://cloudresourcemanager.googleapis.com/v1/projects",
    { method: "GET", headers: { Authorization: `Bearer ${tok}` } },
    5_000,
    doFetch,
  );
  if (!listRes.ok) return [];
  const rawProjs = Array.isArray(listRes.data.projects) ? (listRes.data.projects as Array<Record<string, unknown>>) : [];
  const genProjs = rawProjs
    .filter((p) => String(p?.lifecycleState || "") === "ACTIVE" && /^gen-lang-client-/i.test(String(p?.projectId || "")))
    .map((p) => String(p.projectId).trim())
    .slice(0, 4);

  const hdrs: Record<string, string> = {
    Authorization: `Bearer ${tok}`,
    ...(quotaProject ? { "x-goog-user-project": quotaProject } : {}),
  };

  const verified: string[] = [];
  const seen = new Set<string>();
  for (const proj of genProjs) {
    if (verified.length >= 5) break;
    const keysRes = await fetchJsonWithTimeout(
      `https://apikeys.googleapis.com/v2/projects/${encodeURIComponent(proj)}/locations/global/keys`,
      { method: "GET", headers: hdrs },
      5_000,
      doFetch,
    );
    if (!keysRes.ok) continue;
    const keysArr = Array.isArray(keysRes.data.keys) ? (keysRes.data.keys as Array<Record<string, unknown>>) : [];
    for (const k of keysArr.slice(0, 3)) {
      if (verified.length >= 5) break;
      const kName = String(k?.name || "").trim();
      if (!kName) continue;
      const strRes = await fetchJsonWithTimeout(
        `https://apikeys.googleapis.com/v2/${kName}/keyString`,
        { method: "GET", headers: hdrs },
        5_000,
        doFetch,
      );
      const ks = String(strRes.data.keyString || "").trim();
      if (!strRes.ok || !ks || seen.has(ks) || ks.includes("*")) continue;
      seen.add(ks);
      const probe = await fetchJsonWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(ks)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: "OK" }] }] }),
        },
        6_000,
        doFetch,
      );
      if (probe.ok) verified.push(ks);
    }
  }
  return verified;
}

export interface DriveVaultDiscoveryResult {
  keys: Record<string, string>;
  kaggleRaw?: string;
  kaggleUsername?: string;
  colabTailscaleHost?: string;
  heartbeatOnline?: boolean;
}

/**
 * Odczytuje prywatne pliki konfiguracyjne z Dysku Google zalogowanego użytkownika
 * (`jarvis-vault.json`, `jarvis-keys.json`, `kaggle.json`, `colab_heartbeat.json`),
 * dzięki czemu jednym logowaniem Google podpinają się Colab + Kaggle + darmowe modele SOTA.
 */
export async function discoverPrivateVaultAndKaggleFromDrive(
  accessToken: string,
  doFetch: typeof fetch = fetch,
): Promise<DriveVaultDiscoveryResult> {
  const out: DriveVaultDiscoveryResult = { keys: {} };
  const tok = String(accessToken || "").trim();
  if (!tok) return out;

  const q = encodeURIComponent(
    "trashed = false and (name = 'jarvis-vault.json' or name = 'jarvis-keys.json' or name = 'kaggle.json' or name = 'colab_heartbeat.json')",
  );
  const searchRes = await fetchJsonWithTimeout(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=8&fields=files(id,name,modifiedTime)`,
    { method: "GET", headers: { Authorization: `Bearer ${tok}` } },
    5_000,
    doFetch,
  );
  if (!searchRes.ok || !Array.isArray(searchRes.data.files)) return out;

  const seenNames = new Set<string>();
  const files = searchRes.data.files as Array<{ id?: string; name?: string }>;
  for (const f of files) {
    const id = String(f?.id || "").trim();
    const name = String(f?.name || "").trim().toLowerCase();
    if (!id || !name || seenNames.has(name)) continue;
    seenNames.add(name);

    const fileRes = await fetchJsonWithTimeout(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
      { method: "GET", headers: { Authorization: `Bearer ${tok}` } },
      5_000,
      doFetch,
    );
    if (!fileRes.ok || !fileRes.data || typeof fileRes.data !== "object") continue;

    if (name === "kaggle.json") {
      const u = String(fileRes.data.username || "").trim();
      const k = String(fileRes.data.key || fileRes.data.token || "").trim();
      if (k) {
        out.kaggleRaw = u ? JSON.stringify({ username: u, key: k }) : k;
        if (u) out.kaggleUsername = u;
      }
      continue;
    }

    if (name === "colab_heartbeat.json") {
      try {
        const hb = fileRes.data as {
          tunnel_url?: string;
          tailscale_url?: string;
          pairing_code?: string;
          model?: string;
          gpu?: string;
          token?: string;
          last_seen?: number | string;
          status?: string;
        };
        if (hb.last_seen != null) {
          const disc = await import("./colabZeroTouchDiscovery");
          disc.saveLocalColabHeartbeat({ ...hb, last_seen: hb.last_seen });
          const snap = await disc.refreshColabZeroTouchDiscovery({
            heartbeatJson: { ...hb, last_seen: hb.last_seen },
            fetchImpl: doFetch,
          });
          if (snap.state === "ONLINE") {
            out.heartbeatOnline = true;
            const rawPair =
              String(hb.pairing_code || "").trim() ||
              (hb.tunnel_url && hb.token
                ? `jarvis-colab://${String(hb.tunnel_url).replace(/^https?:\/\//i, "")}?token=${encodeURIComponent(String(hb.token))}`
                : "");
            const modalPinned =
              store.settings.provider === "modal" && isSafeModalHostUrl(store.settings.modalUrl || "");
            if (doFetch === fetch && rawPair && !isColabConfigured() && !modalPinned) {
              void connectColabFromInput(rawPair).catch(() => null);
            }
          }
        }
      } catch {
        /* ignore malformed heartbeat */
      }
      continue;
    }

    // jarvis-vault.json / jarvis-keys.json
    const nestedKeys =
      fileRes.data.keys && typeof fileRes.data.keys === "object"
        ? (fileRes.data.keys as Record<string, unknown>)
        : (fileRes.data as Record<string, unknown>);
    for (const kId of [
      "gemini",
      "openrouter",
      "groq",
      "cerebras",
      "mistral",
      "nvidia",
      "together",
      "github",
      "xai",
      "anthropic",
      "modal",
    ] as const) {
      const rawVal = nestedKeys[kId];
      const strVal = Array.isArray(rawVal)
        ? rawVal.map((x) => String(x || "").trim()).filter(Boolean).join("\n")
        : typeof rawVal === "string"
          ? rawVal.trim()
          : "";
      if (strVal && !out.keys[kId]) out.keys[kId] = strVal;
    }
    const kgObj =
      fileRes.data.kaggle && typeof fileRes.data.kaggle === "object"
        ? (fileRes.data.kaggle as Record<string, unknown>)
        : null;
    if (kgObj) {
      const ku = String(kgObj.username || "").trim();
      const kk = String(kgObj.key || kgObj.token || "").trim();
      if (kk && !out.kaggleRaw) {
        out.kaggleRaw = ku ? JSON.stringify({ username: ku, key: kk }) : kk;
        if (ku) out.kaggleUsername = ku;
      }
    }
    const tsHost = String(fileRes.data.colabTailscaleHost || "").trim();
    if (tsHost && !out.colabTailscaleHost) out.colabTailscaleHost = tsHost;
  }
  return out;
}

/**
 * Automatycznie pobiera i zapisuje prywatne klucze i endpointy JARVIS-a (Modal 72B, Modal Voice PL,
 * zweryfikowane klucze Gemini, projekt GCP Colab, prywatny vault Drive, Kaggle T4×2 oraz darmowe SOTA) po zalogowaniu Google.
 */
export function syncKeysFromGoogleAccount(opts: {
  silent?: boolean;
  activateModal?: boolean;
  fetchImpl?: typeof fetch;
  force?: boolean;
} = {}): Promise<GoogleKeySyncOutcome> {
  if (inFlightKeySync) return inFlightKeySync;

  const sNow = store.settings;
  if (
    !opts.force &&
    !opts.activateModal &&
    lastKeySyncAt > 0 &&
    Date.now() - lastKeySyncAt < 30_000 &&
    String(sNow.keys?.modal || "").trim() &&
    String(sNow.keys?.gemini || "").trim() &&
    String(sNow.colabQuotaProject || "").trim()
  ) {
    return Promise.resolve({
      ok: true,
      modalConfigured: isSafeModalHostUrl(sNow.modalUrl || ""),
      geminiCount: parseKeys(sNow.keys?.gemini || "").length,
      quotaProject: sNow.colabQuotaProject || undefined,
      syncedKeys: ["modal", "gemini"],
      message: "✅ Klucze Modal i Google są już aktualne.",
    });
  }

  const doFetch = opts.fetchImpl || fetch;
  const run = (async (): Promise<GoogleKeySyncOutcome> => {
    let accessToken = "";
    let quotaProject = "";
    try {
      const auth = await resolveColabAccessToken();
      accessToken = auth.accessToken;
      quotaProject = auth.quotaProject;
    } catch (e) {
      return {
        ok: false,
        modalConfigured: false,
        geminiCount: 0,
        syncedKeys: [],
        message: e instanceof Error ? e.message : "Najpierw połącz konto Google.",
      };
    }

    const [syncRes, driveVault] = await Promise.all([
      fetchJsonWithTimeout(
        MODAL_GOOGLE_SYNC_URL,
        { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } },
        15_000,
        doFetch,
      ),
      discoverPrivateVaultAndKaggleFromDrive(accessToken, doFetch).catch(
        (): DriveVaultDiscoveryResult => ({ keys: {} }),
      ),
    ]);

    const payload = syncRes.ok ? syncRes.data : {};
    const remoteQuota = typeof payload.quotaProject === "string" ? payload.quotaProject.trim() : "";
    if (!quotaProject && remoteQuota) {
      quotaProject = remoteQuota;
    }
    if (!quotaProject) {
      quotaProject = (await discoverGoogleQuotaProject(accessToken, doFetch)) || "";
    }

    const remoteKeys = (payload.keys && typeof payload.keys === "object" ? payload.keys : {}) as Record<string, unknown>;
    const mergedGeminiRaw = [
      typeof remoteKeys.gemini === "string" ? remoteKeys.gemini : "",
      driveVault.keys.gemini || "",
    ]
      .filter(Boolean)
      .join("\n");
    let geminiKeys = parseKeys(mergedGeminiRaw);
    if (!geminiKeys.length) {
      geminiKeys = await discoverVerifiedGeminiKeysFromGoogle(accessToken, quotaProject, doFetch);
    }

    const cur = store.settings;
    const nextKeys = { ...cur.keys };
    const syncedKeys: string[] = [];

    if (geminiKeys.length) {
      const mergedGemini = Array.from(new Set([...geminiKeys, ...parseKeys(cur.keys?.gemini || "")]));
      nextKeys.gemini = mergedGemini.join("\n");
      syncedKeys.push("gemini");
      void import("./geminiCapabilities")
        .then(({ resolveGeminiLiveModels }) => resolveGeminiLiveModels(geminiKeys[0]))
        .catch(() => {});
    }

    const extraCloudSynced: string[] = [];
    for (const kId of ["openrouter", "xai", "groq", "cerebras", "mistral", "nvidia", "together", "github", "anthropic"] as const) {
      const rawVal =
        (typeof remoteKeys[kId] === "string" ? String(remoteKeys[kId]).trim() : "") ||
        (driveVault.keys[kId] ? String(driveVault.keys[kId]).trim() : "");
      if (rawVal && !String(nextKeys[kId] || "").trim()) {
        nextKeys[kId] = rawVal;
        syncedKeys.push(kId);
        if (kId === "openrouter") extraCloudSynced.push("OpenRouter");
        else if (kId === "xai") extraCloudSynced.push("Grok");
        else if (kId === "groq") extraCloudSynced.push("Groq");
        else if (kId === "cerebras") extraCloudSynced.push("Cerebras");
        else if (kId === "mistral") extraCloudSynced.push("Mistral");
        else if (kId === "together") extraCloudSynced.push("Together AI");
      }
    }

    const remoteModalUrl = typeof payload.modalUrl === "string" ? payload.modalUrl.trim() : "";
    const remoteVoiceUrl = typeof payload.modalVoiceUrl === "string" ? payload.modalVoiceUrl.trim() : "";
    const remoteModalModel = typeof payload.modalModel === "string" ? payload.modalModel.trim() : "";
    const remoteModalKey =
      (typeof remoteKeys.modal === "string" ? remoteKeys.modal.trim() : "") ||
      (driveVault.keys.modal ? driveVault.keys.modal.trim() : "");

    const patch: Record<string, unknown> = { keys: nextKeys };
    if (!cur.onDeviceOnly && !cur.zeroKeyCloudEnabled) {
      patch.zeroKeyCloudEnabled = true;
    }
    if (quotaProject && !String(cur.colabQuotaProject || "").trim()) {
      patch.colabQuotaProject = quotaProject;
    }

    if (geminiKeys.length) {
      const mergedStudio = Array.from(new Set([...geminiKeys, ...parseKeys(cur.studioKeys || "")]));
      patch.studioKeys = mergedStudio.join("\n");
    }

    let modalConfigured = false;
    const canApplyModal =
      Boolean(remoteModalKey) &&
      isSafeModalHostUrl(remoteModalUrl) &&
      (opts.activateModal === true || !cur.modalUrl?.trim() || isSafeModalHostUrl(cur.modalUrl) || !isColabConfigured(cur));

    if (canApplyModal) {
      const existingColab = parseKeys(cur.keys?.modal || "").filter((k) => /^jcolab_/i.test(k));
      nextKeys.modal = Array.from(new Set([remoteModalKey, ...existingColab])).join("\n");
      patch.modalUrl = remoteModalUrl;
      if (isSafeModalHostUrl(remoteVoiceUrl)) {
        patch.modalVoiceUrl = remoteVoiceUrl;
        if (!cur.voiceMode || cur.voiceMode === "gemini" || cur.voiceMode === "system") {
          patch.voiceMode = "modal";
        }
      }
      modalConfigured = true;
      syncedKeys.push("modal");
      const hasOtherPrimary =
        Boolean(String(cur.keys?.anthropic || "").trim()) ||
        (cur.provider !== "modal" && cur.provider !== "auto" && Boolean(String(cur.keys?.[cur.provider as keyof typeof cur.keys] || "").trim()));
      if (opts.activateModal || (!hasOtherPrimary && !isColabConfigured(cur))) {
        patch.provider = "modal";
        patch.model = remoteModalModel || "Qwen/Qwen2.5-72B-Instruct-AWQ";
        patch.freeMode = false;
        patch.onDeviceOnly = false;
      }
    } else {
      if (remoteModalKey) {
        const existingModalKeys = parseKeys(cur.keys?.modal || "");
        if (!existingModalKeys.includes(remoteModalKey)) {
          nextKeys.modal = [...existingModalKeys, remoteModalKey].join("\n");
          syncedKeys.push("modal");
        }
      }
      if (isSafeModalHostUrl(remoteVoiceUrl) && !cur.modalVoiceUrl?.trim()) {
        patch.modalVoiceUrl = remoteVoiceUrl;
        if (!cur.voiceMode || cur.voiceMode === "gemini" || cur.voiceMode === "system") {
          patch.voiceMode = "modal";
        }
      }
    }

    if (driveVault.colabTailscaleHost) {
      try {
        const { syncCredentialVaultConfigSync } = await import("./credentialVault");
        syncCredentialVaultConfigSync({
          includeProcessEnv: false,
          envOverride: { COLAB_TAILSCALE_HOST: driveVault.colabTailscaleHost },
        });
      } catch {
        /* ignore */
      }
    }

    // Automatyczne podpięcie Kaggle T4×2 (z Drive `kaggle.json` / `jarvis-vault.json` lub Modal sync)
    let kaggleConfigured = false;
    const rawKaggle =
      (typeof remoteKeys.kaggle === "string" ? remoteKeys.kaggle.trim() : "") ||
      driveVault.kaggleRaw ||
      "";
    const remoteKgUser =
      (typeof remoteKeys.kaggleUsername === "string" ? remoteKeys.kaggleUsername.trim() : "") ||
      driveVault.kaggleUsername ||
      "";
    if (rawKaggle && !String(cur.kaggleApiToken || "").trim()) {
      try {
        const kg = await import("./kaggleProvider");
        const kgRes = await kg.configureKaggleCredentials(rawKaggle, {
          username: remoteKgUser || undefined,
          syncToHostBridge: true,
        });
        if (kgRes.ok || Boolean(store.settings.kaggleApiToken?.trim())) {
          kaggleConfigured = true;
          syncedKeys.push("kaggle");
        }
      } catch {
        /* ignore */
      }
    }

    if (driveVault.heartbeatOnline) {
      syncedKeys.push("colab_heartbeat");
    }

    const freeEnabledNow = Boolean(!cur.onDeviceOnly && (patch.zeroKeyCloudEnabled || cur.zeroKeyCloudEnabled));
    const ok =
      modalConfigured ||
      geminiKeys.length > 0 ||
      Boolean(quotaProject) ||
      syncedKeys.length > 0 ||
      kaggleConfigured ||
      freeEnabledNow;
    if (ok) {
      store.setSettings(patch);
      try {
        resetHealth();
      } catch {
        /* ignore */
      }
      lastKeySyncAt = Date.now();
    }

    const parts: string[] = [];
    if (modalConfigured) parts.push("Modal 72B + Polski Głos");
    if (geminiKeys.length) parts.push(`Gemini (${geminiKeys.length} klucze)`);
    if (extraCloudSynced.length) parts.push(extraCloudSynced.join(" + "));
    if (kaggleConfigured) parts.push("Kaggle T4×2");
    if (driveVault.heartbeatOnline) parts.push("Colab Auto-Heartbeat");
    if (quotaProject) parts.push(`Colab (${quotaProject})`);
    if (freeEnabledNow) parts.push("Darmowe SOTA (0 zł)");

    return {
      ok,
      modalConfigured,
      geminiCount: geminiKeys.length,
      quotaProject: quotaProject || undefined,
      syncedKeys,
      message: ok
        ? `✅ Pobrano z konta Google: ${parts.join(" · ")}!`
        : `⚠ Nie udało się pobrać kluczy z konta Google (status ${syncRes.status || "sieci"}).`,
    };
  })();

  inFlightKeySync = run;
  return run.finally(() => {
    if (inFlightKeySync === run) inFlightKeySync = null;
  });
}

// ───────────────────── Klient oficjalnego Google Colab MCP API ─────────────────────

export function computeMcpRateLimitBackoffMs(attempt: number, baseMs = 1000, capMs = 16000): number {
  const step = Math.max(0, Math.floor(Number(attempt || 1)) - 1);
  return Math.min(capMs, Math.round(baseMs * Math.pow(2, step)));
}

export class ColabMcpError extends Error {
  readonly code: string;
  readonly status: number;
  readonly reattachable: boolean;
  readonly rateLimited: boolean;

  constructor(message: string, opts: { code?: string; status?: number } = {}) {
    super(message);
    this.name = "ColabMcpError";
    this.code = opts.code || "UNKNOWN";
    this.status = opts.status || 0;
    this.reattachable = /DEADLINE_EXCEEDED|UNAVAILABLE/i.test(this.code) || /DEADLINE_EXCEEDED|UNAVAILABLE/i.test(message);
    const isHardwareCapacityMiss = /accelerator|stockout|no gpu available|unsupported gpu|no backends available/i.test(message);
    this.rateLimited =
      !isHardwareCapacityMiss &&
      (/RESOURCE_EXHAUSTED|TOO_MANY_REQUESTS|RATE_LIMIT/i.test(this.code) || this.status === 429);
  }
}

/** Parsuje odpowiedź MCP — obsługuje zarówno plain JSON jak i strumień SSE `text/event-stream`. */
export function parseMcpHttpPayload(rawText: string, contentType = ""): Record<string, unknown> {
  const txt = String(rawText || "").trim();
  if (!txt) return {};

  const isSse = /text\/event-stream/i.test(contentType) || /^data:/m.test(txt);
  if (isSse) {
    let lastMsg: Record<string, unknown> | null = null;
    for (const line of txt.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const obj = JSON.parse(payload) as Record<string, unknown>;
        if (obj && ("result" in obj || "error" in obj)) {
          lastMsg = obj;
        }
      } catch {
        /* pomiń częściową klatkę SSE */
      }
    }
    if (lastMsg) return lastMsg;
  }

  try {
    return JSON.parse(txt) as Record<string, unknown>;
  } catch {
    return { rawText: txt };
  }
}

function unwrapMcpToolResult(envelope: Record<string, unknown>, httpStatus: number): Record<string, unknown> {
  const rpcErr = envelope.error as { message?: string; code?: string | number } | undefined;
  if (rpcErr) {
    const msg = String(rpcErr.message || `Błąd MCP (${rpcErr.code || httpStatus})`);
    throw new ColabMcpError(msg, { code: String(rpcErr.code || ""), status: httpStatus });
  }

  const result = envelope.result as
    | {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
        content?: Array<{ type?: string; text?: string }>;
      }
    | undefined;

  if (!result) {
    if (httpStatus >= 400) {
      throw new ColabMcpError(`Colab API HTTP ${httpStatus}: ${String(envelope.rawText || "").slice(0, 220)}`, {
        status: httpStatus,
      });
    }
    return envelope;
  }

  const firstText = Array.isArray(result.content)
    ? result.content.map((c) => (typeof c?.text === "string" ? c.text : "")).filter(Boolean).join("\n")
    : "";

  if (result.isError) {
    const codeMatch = firstText.match(
      /\b(DEADLINE_EXCEEDED|UNAVAILABLE|FAILED_PRECONDITION|PERMISSION_DENIED|RESOURCE_EXHAUSTED|NOT_FOUND|ALREADY_EXISTS|UNAUTHENTICATED)\b/,
    );
    const inferredCode = codeMatch
      ? codeMatch[1]
      : /precondition check failed/i.test(firstText)
        ? "FAILED_PRECONDITION"
        : /quota|exhausted|capacity/i.test(firstText)
          ? "RESOURCE_EXHAUSTED"
          : `HTTP_${httpStatus}`;
    throw new ColabMcpError(firstText || `Colab MCP tool error (HTTP ${httpStatus})`, {
      code: inferredCode,
      status: httpStatus,
    });
  }

  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  if (firstText) {
    try {
      const parsed = JSON.parse(firstText);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      /* tekst zwykły */
    }
    return { text: firstText };
  }
  return {};
}

let rpcSeq = 1;

/** Wywołuje narzędzie oficjalnego Google Colab MCP Endpoint (`https://colaboratory.googleapis.com/mcp`). */
export async function callColabMcpTool(
  toolName: string,
  args: Record<string, unknown> = {},
  opts: { accessToken?: string; quotaProject?: string; timeoutMs?: number } = {},
): Promise<Record<string, unknown>> {
  const auth = opts.accessToken
    ? { accessToken: opts.accessToken, quotaProject: opts.quotaProject || "" }
    : await resolveColabAccessToken();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${auth.accessToken}`,
  };
  if (auth.quotaProject) {
    headers["x-goog-user-project"] = auth.quotaProject;
  }

  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: rpcSeq++,
    method: "tools/call",
    params: {
      name: toolName,
      arguments: args,
    },
  });

  const timeoutMs = Math.max(5_000, opts.timeoutMs || 120_000);
  const desktop = getDesktopBridge();

  let status = 0;
  let contentType = "";
  let text = "";

  const isNative = typeof Capacitor?.isNativePlatform === "function" && Capacitor.isNativePlatform();
  if (desktop?.colabMcpCall) {
    const resp = await desktop.colabMcpCall({
      url: COLAB_MCP_ENDPOINT,
      headers,
      body,
      timeoutMs,
    });
    status = resp.status || (resp.ok ? 200 : 500);
    contentType = resp.contentType || "";
    text = resp.text || resp.error || "";
    if (!resp.ok && !text) {
      throw new ColabMcpError(resp.error || `Colab MCP błąd sieci (${status})`, { status });
    }
  } else if (isNative) {
    const capMod = (await import("@capacitor/core")) as unknown as {
      CapacitorHttp?: {
        request: (opts: Record<string, unknown>) => Promise<{
          status: number;
          data: unknown;
          headers?: Record<string, string>;
        }>;
      };
    };
    if (typeof capMod?.CapacitorHttp?.request === "function") {
      try {
        const capResp = await capMod.CapacitorHttp.request({
          url: COLAB_MCP_ENDPOINT,
          method: "POST",
          headers,
          data: body,
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
          responseType: "text",
        });
        status = capResp.status;
        const rh = capResp.headers || {};
        contentType = rh["content-type"] || rh["Content-Type"] || "";
        text = typeof capResp.data === "string" ? capResp.data : JSON.stringify(capResp.data ?? "");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new ColabMcpError(`Błąd sieci Colab API: ${msg}`, { code: "NETWORK_ERROR" });
      }
    }
  }
  if (!desktop?.colabMcpCall && !status && !text) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(COLAB_MCP_ENDPOINT, {
        method: "POST",
        headers,
        body,
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      status = res.status;
      contentType = res.headers.get("content-type") || "";
      text = await res.text();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new ColabMcpError(
        /abort/i.test(msg) ? "DEADLINE_EXCEEDED: przekroczono czas oczekiwania na Colab API" : `Błąd sieci Colab API: ${msg}`,
        { code: /abort/i.test(msg) ? "DEADLINE_EXCEEDED" : "NETWORK_ERROR" },
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (status === 401) {
    // Wyczyść cache tokenu, aby kolejna próba odświeżyła refresh_token lub usunęła martwy token
    cachedAccessToken = "";
    cachedAccessTokenExpMs = 0;
    writeStoredColabOAuthExpMs(0);
    if (!String(store.settings.colabOAuthRefreshToken || "").trim() && String(store.settings.colabOAuthAccessToken || "").trim()) {
      store.setSettings({ colabOAuthAccessToken: "" });
    }
  }

  const envelope = parseMcpHttpPayload(text, contentType);
  return unwrapMcpToolResult(envelope, status);
}

/** Wywołanie z bezpiecznym reattach dla `create_runtime` (ten sam `requestId`) i `execute_code` (ta sama `session` + `executionId`). */
async function callColabMcpReattaching(
  toolName: string,
  args: Record<string, unknown>,
  opts: { accessToken?: string; quotaProject?: string; timeoutMs?: number; maxAttempts?: number } = {},
): Promise<Record<string, unknown>> {
  const maxAttempts = Math.max(1, opts.maxAttempts || 4);
  const rateLimitMax = Math.min(maxAttempts, 3);
  let lastErr: unknown = null;
  for (let i = 1; i <= maxAttempts; i++) {
    try {
      return await callColabMcpTool(toolName, args, opts);
    } catch (e) {
      lastErr = e;
      if (e instanceof ColabMcpError && e.reattachable && i < maxAttempts) {
        await sleepMs(1500 * i);
        continue;
      }
      if (e instanceof ColabMcpError && e.rateLimited && i < rateLimitMax) {
        await sleepMs(computeMcpRateLimitBackoffMs(i));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ───────────────────── Diagnostyka konta i specyfikacji GPU ─────────────────────

export async function getColabAccountInfo(): Promise<ColabAccountInfo> {
  const desktop = getDesktopBridge();
  let cliInstalled = false;
  let cliSignedIn = false;
  if (desktop?.colabCliStatus) {
    try {
      const st = await desktop.colabCliStatus();
      cliInstalled = Boolean(st?.installed);
      cliSignedIn = Boolean(st?.signedIn);
    } catch {
      /* opcjonalne */
    }
  }

  if (!hasColabApiCredentials()) {
    // Spróbuj jeszcze przez ewentualny lokalny token z Desktop
    let hasLocalTok = false;
    if (desktop?.colabReadLocalToken) {
      try {
        const lt = await desktop.colabReadLocalToken();
        hasLocalTok = Boolean(lt?.ok && lt.refreshToken);
      } catch {
        hasLocalTok = false;
      }
    }
    if (!hasLocalTok) {
      return {
        ok: cliSignedIn,
        specs: [],
        runtimes: [],
        via: cliSignedIn ? "desktop-cli" : "none",
        cliInstalled,
        cliSignedIn,
        error: cliSignedIn
          ? undefined
          : "Brak połączonego konta Google Colab (wklej token.json albo zaloguj się przez Colab CLI / OAuth).",
      };
    }
  }

  try {
    const auth = await resolveColabAccessToken();
    const [subRes, specsRes, runtimesRes] = await Promise.all([
      callColabMcpTool("get_subscription", {}, auth).catch((): Record<string, unknown> => ({})),
      callColabMcpTool("list_runtime_specs", {}, auth).catch((): Record<string, unknown> => ({})),
      callColabMcpTool("list_runtimes", {}, auth).catch((): Record<string, unknown> => ({})),
    ]);

    const rawSpecs = Array.isArray(specsRes.runtimeSpecs) ? specsRes.runtimeSpecs : [];
    const specs: ColabRuntimeSpecItem[] = rawSpecs
      .map((item: unknown) => {
        const rec = item as { key?: { variant?: string; accelerator?: string; shape?: string }; eligible?: boolean };
        return {
          variant: String(rec?.key?.variant || ""),
          accelerator: String(rec?.key?.accelerator || ""),
          shape: String(rec?.key?.shape || "SHAPE_STANDARD"),
          eligible: Boolean(rec?.eligible),
        };
      })
      .filter((x) => x.variant);

    const rawRuntimes = Array.isArray(runtimesRes.runtimes) ? runtimesRes.runtimes : [];
    const runtimes: ColabRemoteRuntimeInfo[] = rawRuntimes
      .map((item: unknown) => {
        const rec = item as {
          name?: string;
          runtimeSpec?: { variant?: string; accelerator?: string; shape?: string };
          connectionInfo?: { url?: string; expireTime?: string };
        };
        return {
          name: String(rec?.name || ""),
          variant: rec?.runtimeSpec?.variant,
          accelerator: rec?.runtimeSpec?.accelerator,
          shape: rec?.runtimeSpec?.shape,
          connectionUrl: rec?.connectionInfo?.url,
          expireTime: rec?.connectionInfo?.expireTime,
        };
      })
      .filter((x) => x.name);

    const tier = String(
      subRes.subscriptionTier || subRes.tier || (subRes.subscription as { tier?: string } | undefined)?.tier || "",
    );

    return {
      ok: true,
      subscriptionTier: tier || undefined,
      specs,
      runtimes,
      via: "mcp",
      cliInstalled,
      cliSignedIn,
    };
  } catch (e) {
    return {
      ok: false,
      specs: [],
      runtimes: [],
      via: cliSignedIn ? "desktop-cli" : "mcp",
      cliInstalled,
      cliSignedIn,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

// ───────────────────── Wybór GPU + Skrypt startowy Headless ─────────────────────

/** Buduje uporządkowaną listę wyłącznie eligible GPU zwróconych przez Colab; nie zgaduje specyfikacji. */
export function buildGpuCandidateSpecs(
  preferredGpu: ColabGpuTarget,
  eligibleSpecs: ColabRuntimeSpecItem[] = [],
): Array<{ variant: string; accelerator: string; shape: string }> {
  const order: Array<Exclude<ColabGpuTarget, "AUTO">> =
    preferredGpu === "H100"
      ? ["H100", "A100", "L4", "T4"]
      : preferredGpu === "A100"
        ? ["A100", "L4", "T4"]
        : preferredGpu === "L4"
          ? ["L4", "T4"]
          : preferredGpu === "T4"
            ? ["T4", "L4"]
            : ["H100", "A100", "L4", "T4"];

  const eligibleGpuSpecs = eligibleSpecs.filter((s) => s.variant === "VARIANT_GPU" && s.eligible);
  const candidates: Array<{ variant: string; accelerator: string; shape: string }> = [];
  if (eligibleGpuSpecs.length === 0) return [];

  for (const acc of order) {
    if (eligibleGpuSpecs.length > 0) {
      const matched = eligibleGpuSpecs.filter((s) => s.accelerator.toUpperCase() === acc);
      // Preferuj HIGHMEM jeśli dostępny dla A100/H100, potem STANDARD
      const sorted = matched.sort((a, b) => {
        const aHi = a.shape === "SHAPE_HIGHMEM" ? 0 : 1;
        const bHi = b.shape === "SHAPE_HIGHMEM" ? 0 : 1;
        return acc === "A100" || acc === "H100" ? aHi - bHi : bHi - aHi;
      });
      for (const s of sorted) {
        candidates.push({ variant: s.variant, accelerator: s.accelerator, shape: s.shape });
      }
    } else {
      candidates.push({ variant: "VARIANT_GPU", accelerator: acc, shape: "SHAPE_STANDARD" });
    }
  }

  return candidates;
}

function getColabRuntimeSpecVramGb(spec: { accelerator: string; shape?: string }): number | undefined {
  const accelerator = String(spec.accelerator || "").toUpperCase();
  if (accelerator.includes("H100")) return 80;
  // Colab runtime "shape" denotes the VM shape, not proof of GPU VRAM.
  // Use the conservative A100-40GB profile unless the accelerator itself names 80GB.
  if (accelerator.includes("A100")) return /80\s*GB/.test(accelerator) ? 80 : 40;
  if (accelerator.includes("L4")) return 24;
  if (accelerator.includes("T4")) return 16;
  return undefined;
}

/**
 * Filtruje kwalifikujące się GPU przed alokacją. Kandydat przechodzi wyłącznie wtedy,
 * gdy dla dokładnego wariantu GPU istnieje wiarygodna stawka i limit sesji,
 * albo użytkownik jawnie włączył ograniczoną sesję testową.
 */
export function buildCostAwareGpuCandidateSpecs(
  preferredGpu: ColabGpuTarget,
  eligibleSpecs: ColabRuntimeSpecItem[] = [],
  options: { boundedTestSession?: boolean; boundedTestMaxMinutes?: number; sessionLimitCu?: number } = {},
): Array<{ variant: string; accelerator: string; shape: string }> {
  return buildGpuCandidateSpecs(preferredGpu, eligibleSpecs).filter((spec) => {
    const gate = evaluateColabStartGate({
      gpuHint: spec.accelerator,
      vramGb: getColabRuntimeSpecVramGb(spec),
      overrideSessionLimitCu: options.sessionLimitCu,
      boundedTestSession: options.boundedTestSession,
      boundedTestMaxMinutes: options.boundedTestMaxMinutes,
    });
    return gate.allowed;
  });
}

/** Kandydaci dla Desktop CLI, gdzie list_runtime_specs nie jest dostępne. */
export function buildCostAwareGpuTargetOrder(
  preferredGpu: ColabGpuTarget,
  options: { boundedTestSession?: boolean; boundedTestMaxMinutes?: number; sessionLimitCu?: number } = {},
): ColabGpuTarget[] {
  const order: Exclude<ColabGpuTarget, "AUTO">[] =
    preferredGpu === "H100"
      ? ["H100", "A100", "L4", "T4"]
      : preferredGpu === "A100"
        ? ["A100", "L4", "T4"]
        : preferredGpu === "L4"
          ? ["L4", "T4"]
          : preferredGpu === "T4"
            ? ["T4", "L4"]
            : ["H100", "A100", "L4", "T4"];
  return order.filter((gpu) =>
    evaluateColabStartGate({
      gpuHint: gpu,
      vramGb: gpu === "H100" ? 80 : gpu === "A100" ? 40 : gpu === "L4" ? 24 : 16,
      overrideSessionLimitCu: options.sessionLimitCu,
      boundedTestSession: options.boundedTestSession,
      boundedTestMaxMinutes: options.boundedTestMaxMinutes,
    }).allowed,
  );
}

/**
 * Generuje lekki skrypt Pythona uruchamiany przez Colab MCP `execute_code` (kończy się w ~2 s!).
 * Pobiera Cell 1 z `JARVIS_COLAB_LIVE_PHONE.ipynb` i uruchamia serwer AI + głos PL + tunel Cloudflare
 * jako niezależny proces w tle (start_new_session=True), dzięki czemu nigdy nie blokuje limitu 300 s MCP!
 */
export function buildColabHeadlessBootstrapCode(opts: {
  modelChoice?: string;
  idleStopMinutes?: number;
  ttsVoice?: string;
  enableImageGen?: boolean;
  cuEstimatePerHour?: number;
  cuBudget?: number;
  sessionMaxMinutes?: number;
  boundedTestSession?: boolean;
  costControlMode?: "full_cost_control" | "bounded_test_session";
} = {}): string {
  const cacheBust = `t=${Date.now()}`;
  const cuRate = typeof opts.cuEstimatePerHour === "number" && Number.isFinite(opts.cuEstimatePerHour) && opts.cuEstimatePerHour > 0
    ? opts.cuEstimatePerHour
    : 0;
  const boundedTest = Boolean(opts.boundedTestSession) && !(cuRate > 0);
  const cuBudget = typeof opts.cuBudget === "number" && Number.isFinite(opts.cuBudget) && opts.cuBudget > 0
    ? opts.cuBudget
    : 10;
  const sessionMaxMin = typeof opts.sessionMaxMinutes === "number" && Number.isFinite(opts.sessionMaxMinutes)
    ? Math.max(15, Math.min(180, Math.round(opts.sessionMaxMinutes)))
    : 45;
  const cfg = JSON.stringify({
    model: String(opts.modelChoice || "AUTO (najmocniejszy dopasowany do GPU)"),
    idle_stop_min: typeof opts.idleStopMinutes === "number" ? opts.idleStopMinutes : 45,
    tts_voice: String(opts.ttsVoice || "pl-PL-MarekNeural"),
    enable_image_gen: opts.enableImageGen === true ? "1" : "0",
    cu_estimate_per_hour: cuRate,
    cu_budget: cuBudget,
    session_max_min: sessionMaxMin,
    bounded_test_session: boundedTest ? "1" : "0",
    cost_control_mode: opts.costControlMode || (boundedTest ? "bounded_test_session" : "full_cost_control"),
    nb_urls: [`${COLAB_NOTEBOOK_RAW_URL}?${cacheBust}`, `${COLAB_NOTEBOOK_RAW_FALLBACK_URL}?${cacheBust}`],
  });

  return [
    "import json, os, subprocess, sys, time, urllib.request",
    `CFG = json.loads(${JSON.stringify(cfg)})`,
    "READY = '/tmp/jarvis_colab_ready.json'",
    "SCRIPT = '/tmp/jarvis_colab_server.py'",
    "LOG = '/tmp/jarvis_colab_boot.log'",
    "",
    "def _pid_alive(pid):",
    "    if pid <= 1:",
    "        return False",
    "    try:",
    "        os.kill(pid, 0)",
    "    except Exception:",
    "        return False",
    "    try:",
    "        with open(f'/proc/{pid}/stat', encoding='utf-8') as sf:",
    "            st = sf.read().split(')')[-1].strip().split()",
    "            if st and st[0] == 'Z':",
    "                return False",
    "    except Exception:",
    "        pass",
    "    return True",
    "",
    "def _jarvis_colab_boot():",
    "    # 1) Jesli serwer juz dziala lokalnie i plik ready.json jest swiezy -> zwroc natychmiast (bez SystemExit!)",
    "    if os.path.exists(READY):",
    "        try:",
    "            with open(READY, encoding='utf-8') as fh:",
    "                d = json.load(fh)",
    "            if d.get('status') == 'ready' and d.get('url') and d.get('token'):",
    "                req = urllib.request.Request('http://127.0.0.1:8765/health', headers={'Authorization': 'Bearer ' + d['token']})",
    "                with urllib.request.urlopen(req, timeout=2.5) as r:",
    "                    if r.status == 200:",
    "                        print('JARVIS_BOOT:' + json.dumps({'reused': True, 'ready': d}))",
    "                        return",
    "        except Exception:",
    "            pass",
    "",
    "    # 2) Jesli juz trwa uruchamianie (zywy, niezombi PID z ostatnich 8 min) -> nie duplikuj procesu!",
    "    if os.path.exists(READY):",
    "        try:",
    "            with open(READY, encoding='utf-8') as fh:",
    "                d = json.load(fh)",
    "            pid = int(d.get('pid') or 0)",
    "            age = time.time() - float(d.get('updated_at') or 0)",
    "            if _pid_alive(pid) and age < 480 and d.get('status') in ('booting', 'opening_tunnel'):",
    "                print('JARVIS_BOOT:' + json.dumps({'already_booting': True, 'pid': pid, 'state': d}))",
    "                return",
    "        except Exception:",
    "            pass",
    "",
    "    # 3) Pobierz aktualny JARVIS_COLAB_LIVE_PHONE.ipynb z GitHub i wyodrebnij Cell 1",
    "    nb_raw = None",
    "    last_err = ''",
    "    for u in CFG['nb_urls']:",
    "        try:",
    "            req = urllib.request.Request(u, headers={'User-Agent': 'JARVIS-Colab-Boot/1.0'})",
    "            with urllib.request.urlopen(req, timeout=25) as r:",
    "                nb_raw = r.read().decode('utf-8')",
    "                break",
    "        except Exception as exc:",
    "            last_err = f'{type(exc).__name__}: {exc}'",
    "    if not nb_raw:",
    "        raise RuntimeError('Nie udalo sie pobrac notebooka JARVIS z GitHub: ' + last_err)",
    "    nb = json.loads(nb_raw)",
    "    code_cells = [c for c in nb.get('cells', []) if c.get('cell_type') == 'code']",
    "    if not code_cells:",
    "        raise RuntimeError('Pobrany notebook JARVIS nie zawiera komorek kodu Python.')",
    "    src = ''.join(code_cells[0].get('source', []))",
    "    if 'enable_thinking=False' not in src:",
    "        _orig_tpl = '        return tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)'",
    "        _fast_tpl = (",
    "            '        if HIDE_THINK_TAGS:\\n'",
    "            '            try:\\n'",
    "            '                return tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)\\n'",
    "            '            except TypeError:\\n'",
    "            '                pass\\n'",
    "            '        return tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)'",
    "        )",
    "        src = src.replace(_orig_tpl, _fast_tpl)",
    "    src = src.replace('\"device_map\": \"auto\" if torch.cuda.is_available() else None,', '\"device_map\": {\"\": 0} if torch.cuda.is_available() else None,')",
    "    if 'ALLOW_BOUNDED_TEST_SESSION' not in src:",
    "        src = src.replace(",
    "            'if cu_per_hour is None:',",
    "            \"if cu_per_hour is None and str(os.environ.get('JARVIS_BOUNDED_TEST_SESSION', '')).strip().lower() not in ('1', 'true', 'yes'):\",",
    "        )",
    "        src = src.replace(",
    "            'hard_stop_cu = max(1.0, float(MAX_CU_BUDGET) - CU_SAFETY_MARGIN)',",
    "            'hard_stop_cu = max(1.0, float(MAX_CU_BUDGET) - CU_SAFETY_MARGIN) if cu_per_hour is not None else 999999.0',",
    "        )",
    "        src = src.replace(",
    "            'return round(((time.monotonic() - session_t0) / 3600.0) * cu_per_hour, 3)',",
    "            'return 0.0 if cu_per_hour is None else round(((time.monotonic() - session_t0) / 3600.0) * cu_per_hour, 3)',",
    "        )",
    "        src = src.replace(",
    "            '\"cu_rate_per_hour_estimated\": round(cu_per_hour, 2),',",
    "            '\"cu_rate_per_hour_estimated\": (round(cu_per_hour, 2) if cu_per_hour is not None else None),',",
    "        )",
    "    with open(SCRIPT, 'w', encoding='utf-8') as sf:",
    "        sf.write(src)",
    "",
    "    env = os.environ.copy()",
    "    env['JARVIS_HEADLESS'] = '1'",
    "    env['JARVIS_READY_FILE'] = READY",
    "    env['JARVIS_MODEL_CHOICE'] = CFG['model']",
    "    env['JARVIS_IDLE_STOP_MIN'] = str(CFG['idle_stop_min'])",
    "    env['JARVIS_TTS_VOICE'] = CFG['tts_voice']",
    "    env['JARVIS_ENABLE_IMAGE_GEN'] = CFG['enable_image_gen']",
    "    env['JARVIS_CU_BUDGET'] = str(CFG['cu_budget'])",
    "    env['JARVIS_SESSION_MAX_MIN'] = str(CFG['session_max_min'])",
    "    env['JARVIS_BOUNDED_TEST_SESSION'] = str(CFG['bounded_test_session'])",
    "    env['JARVIS_COST_CONTROL_MODE'] = str(CFG['cost_control_mode'])",
    "    if float(CFG.get('cu_estimate_per_hour') or 0) > 0:",
    "        env['JARVIS_CU_ESTIMATE_PER_HOUR'] = str(CFG['cu_estimate_per_hour'])",
    "    env['HF_HUB_DISABLE_XET'] = '1'",
    "    env['HF_XET_HIGH_PERFORMANCE'] = '0'",
    "    env['HF_HUB_ENABLE_HF_TRANSFER'] = '0'",
    "    env['HF_HUB_DOWNLOAD_TIMEOUT'] = '120'",
    "    env['PYTHONUNBUFFERED'] = '1'",
    "    with open(LOG, 'wb') as log_f:",
    "        proc = subprocess.Popen([sys.executable, '-u', SCRIPT], env=env, stdin=subprocess.DEVNULL, stdout=log_f, stderr=subprocess.STDOUT, start_new_session=True)",
    "    with open(READY, 'w', encoding='utf-8') as rf:",
    "        json.dump({'status': 'booting', 'pid': proc.pid, 'updated_at': int(time.time()), 'detail': 'Pobrano kod serwera — uruchamiam proces GPU w tle…'}, rf)",
    "    time.sleep(0.6)",
    "    rc = proc.poll()",
    "    if rc is not None:",
    "        tail = ''",
    "        try:",
    "            with open(LOG, encoding='utf-8', errors='replace') as lf:",
    "                tail = '\\n'.join(lf.read().splitlines()[-12:])",
    "        except Exception:",
    "            pass",
    "        with open(READY, 'w', encoding='utf-8') as rf:",
    "            json.dump({'status': 'error', 'pid': proc.pid, 'updated_at': int(time.time()), 'error': tail or f'Proces zakonczyl sie kodem {rc}'}, rf)",
    "        print('JARVIS_BOOT:' + json.dumps({'failed': True, 'returncode': rc, 'tail': tail}))",
    "        return",
    "    print('JARVIS_BOOT:' + json.dumps({'started': True, 'pid': proc.pid}))",
    "",
    "_jarvis_colab_boot()",
  ].join("\n");
}

const POLL_READY_PY = [
  "import json, os",
  "p = '/tmp/jarvis_colab_ready.json'",
  "logp = '/tmp/jarvis_colab_boot.log'",
  "state = {'status': 'booting'}",
  "if os.path.exists(p):",
  "    try:",
  "        with open(p, encoding='utf-8') as fh:",
  "            state = json.load(fh)",
  "    except Exception:",
  "        pass",
  "alive = True",
  "pid = int(state.get('pid') or 0)",
  "if pid > 1 and state.get('status') in ('booting', 'opening_tunnel'):",
  "    try:",
  "        os.kill(pid, 0)",
  "    except Exception:",
  "        alive = False",
  "    if alive:",
  "        try:",
  "            with open(f'/proc/{pid}/stat', encoding='utf-8') as sf:",
  "                st = sf.read().split(')')[-1].strip().split()",
  "                if st and st[0] == 'Z':",
  "                    alive = False",
  "        except Exception:",
  "            pass",
  "tail = ''",
  "if os.path.exists(logp):",
  "    try:",
  "        with open(logp, encoding='utf-8', errors='replace') as lf:",
  "            lines = lf.read().splitlines()",
  "            tail = '\\n'.join(lines[-8:])",
  "    except Exception:",
  "        pass",
  "print('JARVIS_POLL:' + json.dumps({'state': state, 'tail': tail, 'alive': alive}))",
].join("\n");

function extractTaggedJson(stdout: string, prefix: string): Record<string, unknown> | null {
  const lines = String(stdout || "").split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i].indexOf(prefix);
    if (idx >= 0) {
      const raw = lines[i].slice(idx + prefix.length).trim();
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
      } catch {
        /* szukaj wcześniejszej linii */
      }
    }
  }
  return null;
}

// ───────────────────── Pamięć ostatniego sprawnego GPU/modelu + test odpowiedzi ─────────────────────

const COLAB_LAST_WORKING_KEY = "jarvis.colab.lastWorking.v1";
const activeColabTasks = new Set<string>();

export function beginColabActiveTask(taskId = `colab_task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`): () => void {
  activeColabTasks.add(taskId);
  return () => {
    activeColabTasks.delete(taskId);
  };
}

export function getActiveColabTaskCount(): number {
  return activeColabTasks.size;
}

export function getLastWorkingColabConfig(): LastWorkingColabConfig | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(COLAB_LAST_WORKING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastWorkingColabConfig;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function rememberWorkingColabConfig(cfg: {
  gpu?: string;
  model?: string;
  endpoint?: string;
  warmupDurationMs?: number;
}): void {
  try {
    if (typeof localStorage === "undefined") return;
    const prev = getLastWorkingColabConfig();
    const next: LastWorkingColabConfig = {
      gpu: cfg.gpu || prev?.gpu,
      model: cfg.model || prev?.model,
      endpoint: cfg.endpoint || prev?.endpoint,
      warmupDurationMs: typeof cfg.warmupDurationMs === "number" ? cfg.warmupDurationMs : prev?.warmupDurationMs,
      updatedAt: Date.now(),
    };
    localStorage.setItem(COLAB_LAST_WORKING_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

function classifyColabAuthError(msg: string): boolean {
  return /\b401\b|invalid_grant|unauthenticated|expired|revoked|brak tokenu google oauth|wymaga.*logowania|unauthorized/i.test(
    String(msg || ""),
  );
}

/**
 * Krok 10: Weryfikuje rzeczywistą odpowiedź LLM (nie tylko /health) lekkim wywołaniem /v1/chat/completions.
 * Przy `strict: true` (lub błędzie 5xx/401/sieci) wymaga pełnego HTTP 200 z niepustą odpowiedzią.
 */
export async function verifyColabRealResponse(
  baseUrl: string,
  token: string,
  model?: string,
  opts: { strict?: boolean; timeoutMs?: number } = {},
): Promise<{ ok: boolean; verified: boolean; latencyMs?: number; sample?: string; error?: string }> {
  const cleanBase = String(baseUrl || "").trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
  const cleanTok = String(token || "").trim();
  if (!cleanBase || !cleanTok) {
    return { ok: false, verified: false, error: "Brak adresu lub tokenu Colab do testu odpowiedzi." };
  }
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(2500, opts.timeoutMs || 12_000));
  try {
    const res = await fetch(`${cleanBase}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cleanTok}`,
        "X-Colab-Token": cleanTok,
      },
      body: JSON.stringify({
        model: model || store.settings.model || "default",
        messages: [{ role: "user", content: "Odpowiedz jednym słowem: OK" }],
        max_tokens: 6,
        temperature: 0,
      }),
      signal: ctrl.signal,
    });
    const latencyMs = Date.now() - t0;
    if (res.status === 401 || res.status === 403) {
      return { ok: false, verified: false, latencyMs, error: `Błąd autoryzacji serwera Colab (HTTP ${res.status}).` };
    }
    if (res.status === 404 || res.status === 405) {
      return { ok: false, verified: false, latencyMs, error: `Endpoint /v1/chat/completions nie odpowiada (HTTP ${res.status}); model nie został zweryfikowany.` };
    }
    if (!res.ok) {
      return { ok: false, verified: false, latencyMs, error: `Serwer modelu Colab zwrócił HTTP ${res.status} podczas testu odpowiedzi.` };
    }
    const data = (await res.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
    } | null;
    const content = String(data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || "").trim();
    if (!content) {
      return { ok: false, verified: false, latencyMs, error: "Model Colab zwrócił pustą odpowiedź podczas testu gotowości." };
    }
    return { ok: true, verified: true, latencyMs, sample: content.slice(0, 60) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, verified: false, error: `Nie udało się uzyskać odpowiedzi modelu Colab: ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

async function wireLiveVoiceColabIfRunning(pairingInput: string): Promise<void> {
  const liveUrl = getPreferredLiveBridgeUrl();
  if (!liveUrl || (isStandaloneMobileRuntime() && isLoopbackHostUrl(liveUrl))) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1600);
  try {
    await fetch(`${liveUrl}/api/colab/connect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildBridgeAuthHeaders(store.settings.liveVoiceToken, false),
      },
      body: JSON.stringify({ pairing: pairingInput }),
      signal: ctrl.signal,
    }).catch(() => {});
  } finally {
    clearTimeout(timer);
  }
}

// ───────────────────── Pełny autonomiczny start + połączenie (11 kroków) ─────────────────────

export function getColabGpuTierRank(gpu?: string): number {
  const s = String(gpu || "").toUpperCase();
  if (/H100|H200/.test(s)) return 4;
  if (/A100/.test(s)) return 3;
  if (/L4/.test(s)) return 2;
  if (/G4/.test(s)) return 1.5;
  if (/T4/.test(s)) return 1;
  return 0;
}

export interface StartColabAutoOptions {
  gpu?: ColabGpuTarget;
  model?: string;
  idleStopMinutes?: number;
  maxWaitMs?: number;
  pollIntervalMs?: number;
  autoExtendWhileAlive?: boolean;
  forceNewRuntime?: boolean;
  upgradeFromT4?: boolean;
  verifyInference?: boolean;
  cuEstimatePerHour?: number;
  sessionLimitCu?: number;
  boundedTestSession?: boolean;
  boundedTestMaxMinutes?: number;
  enforceCostGate?: boolean;
  onProgress?: (st: ColabAutoState) => void;
}

/**
 * Autonomicznie uruchamia Google Colab GPU w 11 krokach (lub przejmuje już żywy runtime),
 * odpala serwer JARVIS AI + STT/TTS + tunel Cloudflare, weryfikuje odpowiedź i synchronizuje CU.
 */
export function startAndConnectColabAuto(opts: StartColabAutoOptions = {}): Promise<ColabAutoLaunchOutcome> {
  if (inFlightLaunch) return inFlightLaunch;
  inFlightLaunch = runStartAndConnectColabAuto(opts).finally(() => {
    inFlightLaunch = null;
  });
  return inFlightLaunch;
}

async function runStartAndConnectColabAuto(opts: StartColabAutoOptions): Promise<ColabAutoLaunchOutcome> {
  const launchStartedAt = Date.now();
  const lastWorking = getLastWorkingColabConfig();
  const emit = (patch: Partial<ColabAutoState>) => {
    updateAutoState({
      stepTotal: 11,
      lastWorkingGpu: lastWorking?.gpu,
      lastWorkingModel: lastWorking?.model,
      ...patch,
    });
    if (opts.onProgress) {
      try {
        opts.onProgress(getColabAutoState());
      } catch {
        /* ignore */
      }
    }
  };

  const s = store.settings;
  // Nie zamykaj się w pułapce T4: jeśli ostatnio zadziałała słabsza karta T4, przy trybie AUTO zawsze próbuj H100 → A100 → L4 → T4.
  const rememberedGpu: ColabGpuTarget =
    getColabGpuTierRank(lastWorking?.gpu) >= 2
      ? ((lastWorking?.gpu?.match(/L4|A100|H100/i)?.[0].toUpperCase() as ColabGpuTarget) || "AUTO")
      : "AUTO";
  const preferredGpu: ColabGpuTarget =
    opts.gpu || (s.colabPreferredGpu && s.colabPreferredGpu !== "AUTO" ? s.colabPreferredGpu : rememberedGpu);
  const preferredModel = opts.model || s.colabPreferredModel || lastWorking?.model || "AUTO (najmocniejszy dopasowany do GPU)";
  const idleStopMinutes =
    typeof opts.idleStopMinutes === "number" ? opts.idleStopMinutes : s.colabIdleStopMinutes ?? 45;
  const maxWaitMs = Math.max(opts.maxWaitMs ? 1_000 : 30_000, opts.maxWaitMs || 480_000);
  const pollIntervalMs = Math.max(1_000, opts.pollIntervalMs || 4_000);
  const allowAutoBounded = opts.boundedTestSession !== false;
  let effectiveBounded = Boolean(opts.boundedTestSession);

  // 0) Egzekwuj twardą bramkę kosztów (enforceCostGate) PRZED jakąkolwiek alokacją lub uruchomieniem GPU
  const ledgerCostDecision = evaluateProviderCostAllowance("colab", { costCategory: "colab_compute_units" });
  const preGateEarly = evaluateColabStartGate({
    gpuHint: preferredGpu === "AUTO" ? undefined : preferredGpu,
    overrideSessionLimitCu: opts.sessionLimitCu,
    boundedTestSession: opts.boundedTestSession,
    boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
  });
  if (opts.enforceCostGate === true && (!ledgerCostDecision.allowed || !preGateEarly.allowed)) {
    const gateMsg =
      ledgerCostDecision.reason ||
      preGateEarly.reason ||
      "Start Colab zablokowany przez enforceCostGate (brak potwierdzonego kosztu/limitu sesji CU).";
    emit({ phase: "error", pct: 0, stepIndex: 1, stepId: "auth", message: gateMsg, error: gateMsg });
    return {
      ok: false,
      remediationCode: preGateEarly.allowed ? "BUDGET_EXCEEDED" : preGateEarly.remediationCode,
      message: gateMsg,
    };
  }

  // 1) Najpierw sprawdź, czy obecny Colab już odpowiada (0 s, 0 CU!)
  if (isColabConfigured() && !opts.forceNewRuntime) {
    emit({ phase: "checking", pct: 18, stepIndex: 2, stepId: "check_runtimes", message: "Sprawdzam czy Google Colab GPU już działa…", error: undefined, authExpired: false });
    const live = await checkActiveColabHealth(4500, { silent: true });
    if (live.state === "online") {
      const requestedGpu = opts.gpu && opts.gpu !== "AUTO" ? opts.gpu : null;
      const liveGpuKey = normalizeColabGpuKey(live.gpu || "", live.vramGb);
      const reqGpuFamily = requestedGpu ? requestedGpu.split("-")[0].toUpperCase() : null;
      const liveGpuFamily = liveGpuKey ? liveGpuKey.split("-")[0].toUpperCase() : null;
      if (requestedGpu && liveGpuFamily && reqGpuFamily && liveGpuFamily !== reqGpuFamily) {
        const mismatchMsg = `Aktywny Colab działa na ${live.gpu || liveGpuKey}, a zażądano ${requestedGpu} — przełączam lub wymagam nowego runtime bez cichego reuse.`;
        emit({ phase: "checking", pct: 22, stepIndex: 2, stepId: "check_runtimes", gpu: live.gpu, model: live.model, message: mismatchMsg });
        return {
          ok: false,
          alreadyOnline: false,
          gpuMismatch: true,
          gpu: live.gpu,
          model: live.model,
          url: live.endpoint,
          remediationCode: "GPU_MISMATCH",
          message: mismatchMsg,
        };
      }
      const tok = String(s.keys?.modal || "").trim();
      emit({ phase: "connecting", pct: 95, stepIndex: 10, stepId: "verify_response", message: "Weryfikuję odpowiedź działającego modelu Colab…" });
      const inf = await verifyColabRealResponse(live.endpoint || s.modalUrl || "", tok, live.model, { strict: opts.verifyInference });
      if (!inf.ok) {
        emit({ phase: "error", pct: 0, stepIndex: 10, stepId: "verify_response", message: inf.error || "Błąd weryfikacji odpowiedzi.", error: inf.error });
        return { ok: false, inferenceVerified: false, message: inf.error || "Model Colab nie odpowiedział poprawnie." };
      }
      const warmupDurationMs = Math.max(0, Date.now() - launchStartedAt);
      rememberWorkingColabConfig({ gpu: live.gpu, model: live.model, endpoint: live.endpoint, warmupDurationMs });
      void syncColabBalanceFromCli().catch(() => {});
      emit({
        phase: "ready",
        pct: 100,
        stepIndex: 11,
        stepId: "ready",
        gpu: live.gpu,
        model: live.model,
        inferenceVerified: inf.verified,
        lastWorkingGpu: live.gpu,
        lastWorkingModel: live.model,
        message: `🟢 Google Colab gotowy (${live.gpu || "GPU"} · ${live.model || "model"})!`,
      });
      return {
        ok: true,
        alreadyOnline: true,
        inferenceVerified: inf.verified,
        gpu: live.gpu,
        model: live.model,
        url: live.endpoint,
        warmupDurationMs,
        via: "already-online",
        message: `Google Colab GPU gotowy (${live.gpu || "GPU"} · ${live.model || ""}).`,
      };
    }
  }

  // 1b) Najpierw egzekwuj limity budżetu/konta. Brak stawki dla zapisanej preferencji
  // nie blokuje AUTO: rzeczywisty typ GPU i jego stawka zostaną ustalone po pobraniu runtime specs.
  if (!ledgerCostDecision.allowed || preGateEarly.remediationCode === "BUDGET_EXCEEDED") {
    const gateMsg = ledgerCostDecision.reason || preGateEarly.reason || "Start Colab zablokowany przez limit budżetu CU.";
    emit({ phase: "error", pct: 0, stepIndex: 1, stepId: "auth", message: gateMsg, error: gateMsg });
    return {
      ok: false,
      remediationCode: ledgerCostDecision.allowed ? preGateEarly.remediationCode : "BUDGET_EXCEEDED",
      message: gateMsg,
    };
  }

  // 2) Na Ubuntu Desktop: jeśli użytkownik ma zalogowane oficjalne `google-colab-cli` i nie ustawił własnego MCP OAuth, użyj CLI (z płynnym zejściem do MCP API w razie błędu)!
  const desktop = getDesktopBridge();
  if (desktop?.colabCliStatus && desktop?.colabCliStart && !hasColabApiCredentials()) {
    try {
      emit({ phase: "authenticating", pct: 9, stepIndex: 1, stepId: "auth", message: "Sprawdzam logowanie Google Colab CLI…", error: undefined, authExpired: false });
      const cliSt = await desktop.colabCliStatus();
      if (cliSt?.installed && !cliSt?.signedIn && !hasColabApiCredentials()) {
        if (desktop.colabReadLocalToken) {
          const loc = await desktop.colabReadLocalToken().catch(() => null);
          if (loc?.ok && loc.refreshToken && loc.clientId) {
            store.setSettings({
              colabOAuthClientId: loc.clientId,
              ...(loc.clientSecret ? { colabOAuthClientSecret: loc.clientSecret } : {}),
              colabOAuthRefreshToken: loc.refreshToken,
              ...(loc.quotaProject ? { colabQuotaProject: loc.quotaProject } : {}),
            });
          }
        }
        if (!hasColabApiCredentials()) {
          const msg = "Sesja Google Colab CLI wygasła lub wymaga logowania (`colab auth login`).";
          emit({ phase: "error", pct: 0, stepIndex: 1, stepId: "auth", authExpired: true, message: msg, error: msg });
          return { ok: false, via: "desktop-cli", authExpired: true, message: msg };
        }
      }
      if (cliSt?.installed && cliSt?.signedIn) {
        let cliGpuCandidates = buildCostAwareGpuTargetOrder(preferredGpu, {
          sessionLimitCu: opts.sessionLimitCu,
          boundedTestSession: effectiveBounded,
          boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
        });
        if (cliGpuCandidates.length === 0 && allowAutoBounded) {
          effectiveBounded = true;
          cliGpuCandidates = buildCostAwareGpuTargetOrder(preferredGpu, {
            sessionLimitCu: opts.sessionLimitCu,
            boundedTestSession: true,
            boundedTestMaxMinutes: opts.boundedTestMaxMinutes || 45,
          });
        }
        if (cliGpuCandidates.length === 0) {
          const gateMsg = "Nie znaleziono GPU z wiarygodną stawką CU/h i bezpiecznym limitem sesji. JARVIS nie uruchomi maszyny o nieznanym koszcie.";
          emit({ phase: "error", pct: 0, stepIndex: 4, stepId: "allocate_runtime", message: gateMsg, error: gateMsg });
          return { ok: false, via: "desktop-cli", remediationCode: "MISSING_GPU_RATE", message: gateMsg };
        }
        let targetCliGpu: ColabGpuTarget = cliGpuCandidates[0];
        let cliGate = evaluateColabStartGate({
          gpuHint: targetCliGpu,
          vramGb: targetCliGpu === "H100" ? 80 : targetCliGpu === "A100" ? 40 : targetCliGpu === "L4" ? 24 : 16,
          overrideSessionLimitCu: opts.sessionLimitCu,
          boundedTestSession: effectiveBounded,
          boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
        });
        emit({ phase: "checking", pct: 18, stepIndex: 2, stepId: "check_runtimes", message: "Sprawdzam istniejące sesje Colab CLI…" });
        const sessInfo = desktop.colabCliListSessions ? await desktop.colabCliListSessions().catch(() => null) : null;
        let reusableCli = opts.forceNewRuntime && !opts.upgradeFromT4
          ? undefined
          : sessInfo?.sessions?.find((x) => x.status !== "stopped");
        const cliReqMinRank = preferredGpu === "H100" ? 4 : preferredGpu === "A100" ? 3 : preferredGpu === "L4" ? 2 : 0;
        if (
          reusableCli &&
          getColabGpuTierRank(reusableCli.gpu) <= 1 &&
          (opts.upgradeFromT4 || cliReqMinRank >= 2)
        ) {
          if (desktop.colabCliStop && reusableCli.id) {
            await desktop.colabCliStop(reusableCli.id).catch(() => {});
          }
          reusableCli = undefined;
        }
        emit({
          phase: reusableCli ? "booting_server" : "allocating_gpu",
          pct: reusableCli ? 42 : 30,
          stepIndex: reusableCli ? 3 : 4,
          stepId: reusableCli ? "reuse_runtime" : "allocate_runtime",
          message: reusableCli
            ? `Przejmuję działającą sesję Colab CLI (${reusableCli.id})…`
            : `Uruchamiam Google Colab GPU (${preferredGpu}) przez oficjalny Colab CLI na Ubuntu…`,
          error: undefined,
        });
        let cliRes: {
          ok?: boolean; url?: string; token?: string; pairingCode?: string;
          model?: string; gpu?: string; sessionName?: string; error?: string;
        } | null = null;
        const reusableGpu = String(reusableCli?.gpu || "");
        const reusableTarget: ColabGpuTarget | null = reusableCli
          ? (/H100/i.test(reusableGpu) ? "H100" : /A100/i.test(reusableGpu) ? "A100" : /L4/i.test(reusableGpu) ? "L4" : /T4/i.test(reusableGpu) ? "T4" : null)
          : null;
        const cliTargetsToTry = reusableCli ? (reusableTarget ? [reusableTarget] : []) : cliGpuCandidates;
        if (reusableCli && cliTargetsToTry.length === 0) {
          const msg = "Istniejąca sesja Colab CLI nie ujawnia typu GPU. JARVIS nie przejmie jej bez potwierdzenia kosztu.";
          emit({ phase: "error", pct: 0, stepIndex: 3, stepId: "reuse_runtime", message: msg, error: msg });
          return { ok: false, via: "desktop-cli", remediationCode: "MISSING_GPU_RATE", message: msg };
        }
        for (const candidateGpu of cliTargetsToTry) {
          targetCliGpu = candidateGpu;
          cliGate = evaluateColabStartGate({
            gpuHint: targetCliGpu,
            vramGb: targetCliGpu === "H100" ? 80 : targetCliGpu === "A100" ? 40 : targetCliGpu === "L4" ? 24 : 16,
            overrideSessionLimitCu: opts.sessionLimitCu,
            boundedTestSession: effectiveBounded,
            boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
          });
          if (!cliGate.allowed && cliGate.remediationCode === "MISSING_GPU_RATE" && allowAutoBounded) {
            effectiveBounded = true;
            cliGate = evaluateColabStartGate({
              gpuHint: targetCliGpu,
              vramGb: targetCliGpu === "H100" ? 80 : targetCliGpu === "A100" ? 40 : targetCliGpu === "L4" ? 24 : 16,
              overrideSessionLimitCu: opts.sessionLimitCu,
              boundedTestSession: true,
              boundedTestMaxMinutes: opts.boundedTestMaxMinutes || 45,
            });
          }
          if (!cliGate.allowed) continue;
          emit({
            phase: "allocating_gpu",
            pct: 38,
            stepIndex: 4,
            stepId: "allocate_runtime",
            message: `Próbuję dostępne i wycenione GPU ${targetCliGpu} przez Colab CLI…`,
          });
          cliRes = await desktop.colabCliStart({
            gpu: targetCliGpu,
            model: preferredModel,
            idleStopMinutes,
            ttsVoice: s.colabTtsVoice || "pl-PL-MarekNeural",
            sessionName: reusableCli?.id || "jarvis",
            cuEstimatePerHour: cliGate.cuPerHour > 0 ? cliGate.cuPerHour : undefined,
            cuBudget: cliGate.sessionLimitCu > 0 ? cliGate.sessionLimitCu : 10,
            sessionMaxMinutes: cliGate.sessionMaxMin,
            boundedTestSession: cliGate.boundedTestSession,
          });
          if (cliRes?.ok) break;
          const capacityFailure = /FAILED_PRECONDITION|PRECONDITION|RESOURCE_EXHAUSTED|CAPACITY|NOT_ELIGIBLE|no (?:available|eligible)|GPU.*(?:unavailable|not available)/i.test(String(cliRes?.error || ""));
          if (reusableCli || !capacityFailure) break;
        }
        if (cliRes?.ok && (cliRes.pairingCode || (cliRes.url && cliRes.token))) {
          emit({ phase: "connecting", pct: 82, stepIndex: 9, stepId: "wire_pipeline", message: "Łączę mózg, STT i TTS z Colabem…" });
          const rawPair =
            cliRes.pairingCode ||
            `jarvis-colab://${String(cliRes.url || "").replace(/^https?:\/\//i, "")}?token=${encodeURIComponent(cliRes.token || "")}`;
          const conn = await connectColabFromInput(rawPair);
          if (conn.ok) {
            await wireLiveVoiceColabIfRunning(rawPair);
            emit({ phase: "connecting", pct: 94, stepIndex: 10, stepId: "verify_response", message: "Testuję rzeczywistą odpowiedź modelu Colab…" });
            const inf = await verifyColabRealResponse(conn.status.endpoint || cliRes.url || "", cliRes.token || store.settings.keys?.modal || "", conn.status.model || cliRes.model, { strict: opts.verifyInference });
            if (!inf.ok) {
              emit({ phase: "error", pct: 0, stepIndex: 10, stepId: "verify_response", message: inf.error || "Test odpowiedzi modelu nie powiódł się.", error: inf.error });
              return { ok: false, via: "desktop-cli", inferenceVerified: false, message: inf.error || "Model nie odpowiedział." };
            }
            const finalGpu = conn.status.gpu || cliRes.gpu;
            const finalModel = conn.status.model || cliRes.model;
            const warmupDurationMs = Math.max(0, Date.now() - launchStartedAt);
            rememberWorkingColabConfig({ gpu: finalGpu, model: finalModel, endpoint: conn.status.endpoint || cliRes.url, warmupDurationMs });
            void syncColabBalanceFromCli().catch(() => {});
            emit({
              phase: "ready",
              pct: 100,
              stepIndex: 11,
              stepId: "ready",
              gpu: finalGpu,
              model: finalModel,
              inferenceVerified: inf.verified,
              lastWorkingGpu: finalGpu,
              lastWorkingModel: finalModel,
              message: `🟢 ${conn.message}`,
            });
            return {
              ok: true,
              reusedRuntime: Boolean(reusableCli),
              inferenceVerified: inf.verified,
              gpu: finalGpu,
              model: finalModel,
              url: conn.status.endpoint || cliRes.url,
              cuMode: cliGate.boundedTestSession ? "bounded_test_session" : "full_cost_control",
              warmupDurationMs,
              via: "desktop-cli",
              message: conn.message,
            };
          }
          emit({ phase: "error", pct: 0, stepIndex: 9, stepId: "wire_pipeline", message: conn.message, error: conn.message });
          return { ok: false, via: "desktop-cli", message: conn.message };
        }
        if (cliRes?.error) {
          if (!hasColabApiCredentials() && desktop.colabReadLocalToken) {
            const loc = await desktop.colabReadLocalToken().catch(() => null);
            if (loc?.ok && loc.refreshToken && loc.clientId) {
              store.setSettings({
                colabOAuthClientId: loc.clientId,
                ...(loc.clientSecret ? { colabOAuthClientSecret: loc.clientSecret } : {}),
                colabOAuthRefreshToken: loc.refreshToken,
                ...(loc.quotaProject ? { colabQuotaProject: loc.quotaProject } : {}),
              });
            }
          }
          if (hasColabApiCredentials()) {
            emit({
              phase: "authenticating",
              pct: 12,
              stepIndex: 1,
              stepId: "auth",
              message: "Przełączam automatycznie na bezpośrednie Google Colab MCP API…",
            });
          } else {
            const expired = classifyColabAuthError(cliRes.error);
            emit({ phase: "error", pct: 0, stepIndex: 4, stepId: "allocate_runtime", authExpired: expired, message: cliRes.error, error: cliRes.error });
            return { ok: false, via: "desktop-cli", authExpired: expired, message: cliRes.error };
          }
        }
      }
    } catch {
      /* spróbuj MCP API poniżej */
    }
  }

  // 3) Główna ścieżka uniwersalna (Android APK + Ubuntu Desktop): Oficjalne Google Colab MCP API!
  try {
    emit({ phase: "authenticating", pct: 9, stepIndex: 1, stepId: "auth", message: "Krok 1/11: Autoryzuję dostęp do oficjalnego Google Colab API…", error: undefined, authExpired: false });
    const auth = await resolveColabAccessToken();

    emit({ phase: "checking", pct: 18, stepIndex: 2, stepId: "check_runtimes", message: "Krok 2/11: Sprawdzam aktywne maszyny GPU na Twoim koncie Colab…" });
    const [subRes, listRes] = await Promise.all([
      callColabMcpTool("get_subscription", {}, auth).catch((): Record<string, unknown> => ({})),
      callColabMcpTool("list_runtimes", {}, auth).catch((): Record<string, unknown> => ({ runtimes: [] })),
    ]);
    const tier = String(subRes.subscriptionTier || subRes.tier || "");
    const existingRuntimes = Array.isArray(listRes.runtimes)
      ? (listRes.runtimes as Array<{
          name?: string;
          runtimeSpec?: { variant?: string; accelerator?: string; shape?: string };
        }>)
      : [];

    // Wybierz już istniejący GPU runtime (preferując najwyższą kartę; zwalniaj słabsze T4 jeśli L4/A100 jest dostępne albo żądane)
    let runtimeName = "";
    let gpuLabel = "";
    let gpuVramGb: number | undefined;
    let reusedRuntime = false;
    let prefetchedSpecsRes: Record<string, unknown> | null = null;
    const requestedMinRank =
      preferredGpu === "H100" ? 4 : preferredGpu === "A100" ? 3 : preferredGpu === "L4" ? 2 : 0;

    if (opts.upgradeFromT4 && existingRuntimes.length > 0) {
      for (const oldRt of existingRuntimes) {
        if (oldRt?.name && getColabGpuTierRank(oldRt.runtimeSpec?.accelerator) <= 1) {
          await callColabMcpTool("delete_runtime", { name: oldRt.name, allowMissing: true }, { ...auth, timeoutMs: 20_000 }).catch(() => {});
        }
      }
    } else if (!opts.forceNewRuntime) {
      const gpuCandidates = existingRuntimes
        .filter((r) => r?.name && (r.runtimeSpec?.variant === "VARIANT_GPU" || /T4|L4|A100|H100|G4/i.test(String(r.runtimeSpec?.accelerator || ""))))
        .sort((a, b) => getColabGpuTierRank(b.runtimeSpec?.accelerator) - getColabGpuTierRank(a.runtimeSpec?.accelerator));
      let existingGpu: (typeof gpuCandidates)[number] | undefined = gpuCandidates[0];
      if (existingGpu?.name) {
        const existingRank = getColabGpuTierRank(existingGpu.runtimeSpec?.accelerator);
        let shouldUpgrade = Boolean(requestedMinRank > existingRank && existingRank > 0);
        if (!shouldUpgrade && preferredGpu === "AUTO" && existingRank === 1) {
          prefetchedSpecsRes = await callColabMcpTool("list_runtime_specs", {}, auth).catch(() => ({ runtimeSpecs: [] }));
          const rawPre = Array.isArray(prefetchedSpecsRes?.runtimeSpecs) ? prefetchedSpecsRes.runtimeSpecs : [];
          const parsedPre: ColabRuntimeSpecItem[] = rawPre.map((item: unknown) => {
            const rec = item as { key?: { variant?: string; accelerator?: string; shape?: string }; eligible?: boolean };
            return {
              variant: String(rec?.key?.variant || ""),
              accelerator: String(rec?.key?.accelerator || ""),
              shape: String(rec?.key?.shape || "SHAPE_STANDARD"),
              eligible: Boolean(rec?.eligible),
            };
          });
          const costedPre = buildCostAwareGpuCandidateSpecs("AUTO", parsedPre, {
            sessionLimitCu: opts.sessionLimitCu,
            boundedTestSession: opts.boundedTestSession,
            boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
          });
          if (costedPre.some((c) => getColabGpuTierRank(c.accelerator) >= 2)) {
            shouldUpgrade = true;
          }
        }
        if (shouldUpgrade) {
          emit({
            phase: "allocating_gpu",
            pct: 29,
            stepIndex: 3,
            stepId: "reuse_runtime",
            message: `Zwalniam słabszą kartę ${existingGpu.runtimeSpec?.accelerator || "T4"} i próbuję mocniejsze GPU (A100 / L4)…`,
          });
          await callColabMcpTool("delete_runtime", { name: existingGpu.name, allowMissing: true }, { ...auth, timeoutMs: 20_000 }).catch(() => {});
          existingGpu = undefined;
        }
      }
      if (existingGpu?.name) {
        runtimeName = existingGpu.name;
        gpuLabel = String(existingGpu.runtimeSpec?.accelerator || "GPU");
        gpuVramGb = getColabRuntimeSpecVramGb({
          accelerator: gpuLabel,
          shape: existingGpu.runtimeSpec?.shape,
        });
        reusedRuntime = true;
        emit({ phase: "checking", pct: 28, stepIndex: 3, stepId: "reuse_runtime", runtimeName, gpu: gpuLabel, message: `Krok 3/11: Przejmuję aktywny runtime ${gpuLabel} bez tworzenia duplikatu…` });
      }
    }

    // Jeśli nie ma aktywnego GPU runtime'u — zaalokuj nowy z automatycznym zejściem A100 → L4 → T4!
    if (!runtimeName) {
      emit({
        phase: "allocating_gpu",
        pct: 32,
        stepIndex: 4,
        stepId: "allocate_runtime",
        subscriptionTier: tier || undefined,
        message: `Krok 4/11: Alokuję GPU (${preferredGpu}) w Google Colab…`,
      });
      const specsRes = prefetchedSpecsRes || (await callColabMcpTool("list_runtime_specs", {}, auth).catch(() => ({ runtimeSpecs: [] })));
      const rawSpecs = Array.isArray(specsRes.runtimeSpecs) ? specsRes.runtimeSpecs : [];
      const eligibleSpecs: ColabRuntimeSpecItem[] = rawSpecs.map((item: unknown) => {
        const rec = item as { key?: { variant?: string; accelerator?: string; shape?: string }; eligible?: boolean };
        return {
          variant: String(rec?.key?.variant || ""),
          accelerator: String(rec?.key?.accelerator || ""),
          shape: String(rec?.key?.shape || "SHAPE_STANDARD"),
          eligible: Boolean(rec?.eligible),
        };
      });

      let candidates = buildCostAwareGpuCandidateSpecs(preferredGpu, eligibleSpecs, {
        sessionLimitCu: opts.sessionLimitCu,
        boundedTestSession: effectiveBounded,
        boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
      });
      if (candidates.length === 0) {
        const available = buildGpuCandidateSpecs(preferredGpu, eligibleSpecs);
        const firstSpec = available[0];
        const firstGate = firstSpec
          ? evaluateColabStartGate({
              gpuHint: firstSpec.accelerator,
              vramGb: getColabRuntimeSpecVramGb(firstSpec),
              overrideSessionLimitCu: opts.sessionLimitCu,
              boundedTestSession: effectiveBounded,
              boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
            })
          : null;
        if (available.length > 0 && firstGate?.remediationCode === "MISSING_GPU_RATE" && allowAutoBounded) {
          effectiveBounded = true;
          candidates = buildCostAwareGpuCandidateSpecs(preferredGpu, eligibleSpecs, {
            sessionLimitCu: opts.sessionLimitCu,
            boundedTestSession: true,
            boundedTestMaxMinutes: opts.boundedTestMaxMinutes || 45,
          });
        }
        if (candidates.length === 0) {
          const gateMsg = available.length === 0
            ? "Google Colab nie zwrócił żadnego kwalifikującego się GPU. JARVIS nie zgaduje dostępności sprzętu."
            : "Dostępne GPU nie mają wiarygodnej stawki CU/h lub limitu sesji. JARVIS nie uruchomi maszyny o nieznanym koszcie.";
          emit({ phase: "error", pct: 0, stepIndex: 4, stepId: "allocate_runtime", message: gateMsg, error: gateMsg });
          return {
            ok: false,
            via: "mcp",
            remediationCode: firstGate?.remediationCode || "MISSING_GPU_RATE",
            message: gateMsg,
          };
        }
      }
      let createErr: unknown = null;
      for (const spec of candidates) {
        emit({
          phase: "allocating_gpu",
          pct: 38,
          stepIndex: 4,
          stepId: "allocate_runtime",
          message: `Przydzielam kartę ${spec.accelerator} (${spec.shape === "SHAPE_HIGHMEM" ? "High-RAM" : "Standard"}) w Google Colab…`,
        });
        try {
          const created = await callColabMcpReattaching(
            "create_runtime",
            {
              requestId: makeUuidV4(),
              runtime: { runtimeSpec: spec },
            },
            { ...auth, timeoutMs: 120_000, maxAttempts: 4 },
          );
          runtimeName = String(created.name || "");
          gpuLabel = spec.accelerator;
          gpuVramGb = getColabRuntimeSpecVramGb(spec);
          if (runtimeName) break;
        } catch (e) {
          createErr = e;
          const errText = e instanceof Error ? `${(e as ColabMcpError).code || ""} ${e.message}` : String(e);
          const isCapacity = /FAILED_PRECONDITION|PRECONDITION|RESOURCE_EXHAUSTED|QUOTA|CAPACITY|NOT_ELIGIBLE|UNAVAILABLE/i.test(
            errText,
          );
          if (isCapacity) {
            continue;
          }
          throw e;
        }
      }
      if (!runtimeName) {
        const detail = createErr instanceof Error ? createErr.message : "";
        if (/precondition/i.test(detail)) {
          throw new Error(
            "Google Colab odrzucił przydział GPU. JARVIS sprawdził kolejne kwalifikujące się i wycenione karty; nie wymaga ręcznego przełączania na T4.",
          );
        }
        throw createErr instanceof Error
          ? createErr
          : new Error("Google Colab nie przydzielił teraz wolnego GPU (brak dostępności lub limit konta).");
      }
    }

    // Brama kosztowa dla faktycznie przydzielonego GPU (nigdy nie kopiuj stawki L4 na fallback T4!)
    const resolvedAllocGpu = normalizeColabGpuKey(gpuLabel, gpuVramGb) || gpuLabel;
    let allocGate = evaluateColabStartGate({
      gpuHint: resolvedAllocGpu,
      vramGb: gpuVramGb,
      overrideSessionLimitCu: opts.sessionLimitCu,
      boundedTestSession: effectiveBounded,
      boundedTestMaxMinutes: opts.boundedTestMaxMinutes,
    });
    if (!allocGate.allowed && allocGate.remediationCode === "MISSING_GPU_RATE" && allowAutoBounded) {
      effectiveBounded = true;
      allocGate = evaluateColabStartGate({
        gpuHint: resolvedAllocGpu,
        vramGb: gpuVramGb,
        overrideSessionLimitCu: opts.sessionLimitCu,
        boundedTestSession: true,
        boundedTestMaxMinutes: opts.boundedTestMaxMinutes || 45,
      });
    }
    if (!allocGate.allowed) {
      if (!reusedRuntime && runtimeName) {
        await callColabMcpTool("delete_runtime", { name: runtimeName, allowMissing: true }, { ...auth, timeoutMs: 15_000 }).catch(() => {});
      }
      const gateMsg = allocGate.reason || `Brak stawki CU/h dla przydzielonego GPU ${gpuLabel}.`;
      emit({ phase: "error", pct: 0, stepIndex: 4, stepId: "allocate_runtime", gpu: gpuLabel, message: gateMsg, error: gateMsg });
      return {
        ok: false,
        via: "mcp",
        gpu: gpuLabel,
        remediationCode: allocGate.remediationCode,
        message: gateMsg,
      };
    }

    // Zapisz nazwę aktywnego runtime'u w ustawieniach (do ponownego użycia i 1-klik stopu)
    store.setSettings({ colabActiveRuntimeName: runtimeName });

    // 5) Otwórz notebook JARVIS LIVE / przejmij sesję jądra `jarvis-live`
    emit({
      phase: "booting_server",
      pct: 48,
      stepIndex: 5,
      stepId: "open_notebook",
      runtimeName,
      gpu: gpuLabel,
      message: reusedRuntime
        ? `Krok 5/11: Przejmuję notebook JARVIS LIVE (${gpuLabel}) i otwieram sesję…`
        : `Krok 5/11: GPU ${gpuLabel} gotowe! Otwieram notebook JARVIS LIVE…`,
    });
    const sessionRes = await callColabMcpTool(
      "create_session",
      { parent: runtimeName, sessionId: "jarvis-live" },
      { ...auth, timeoutMs: 60_000 },
    );
    const sessionName = String(sessionRes.name || `${runtimeName}/sessions/jarvis-live`);
    store.setSettings({ colabActiveSessionName: sessionName });

    // 6) Czekanie na GPU & odpalenie lekkiego bootstrapa w tle
    emit({
      phase: "booting_server",
      pct: 55,
      stepIndex: 6,
      stepId: "wait_gpu",
      runtimeName,
      sessionName,
      gpu: gpuLabel,
      message: `Krok 6/11: Weryfikuję gotowość GPU ${gpuLabel} i uruchamiam serwer JARVIS AI…`,
    });
    const bootCode = buildColabHeadlessBootstrapCode({
      modelChoice: preferredModel,
      idleStopMinutes,
      ttsVoice: s.colabTtsVoice || "pl-PL-MarekNeural",
      enableImageGen: false,
      cuEstimatePerHour: allocGate.cuPerHour > 0 ? allocGate.cuPerHour : opts.cuEstimatePerHour,
      cuBudget: allocGate.sessionLimitCu > 0 ? allocGate.sessionLimitCu : 10,
      sessionMaxMinutes: allocGate.sessionMaxMin,
      boundedTestSession: allocGate.boundedTestSession,
      costControlMode: allocGate.mode === "bounded_test_session" ? "bounded_test_session" : "full_cost_control",
    });
    const bootRes = await callColabMcpReattaching(
      "execute_code",
      { session: sessionName, code: bootCode, executionId: makeUuidV4() },
      { ...auth, timeoutMs: 90_000, maxAttempts: 3 },
    );
    const stripAnsi = (raw: string): string => {
      const esc = String.fromCharCode(27);
      return String(raw || "")
        .split(esc)
        .map((part, idx) => (idx === 0 ? part : part.replace(/^\[[0-9;]*[A-Za-z]/, "")))
        .join("");
    };

    const bootStdout = String(bootRes.stdout || "");
    const bootStderr = String(bootRes.stderr || "");
    const bootTag = extractTaggedJson(bootStdout, "JARVIS_BOOT:");

    if (bootRes.executionError) {
      const errObj = (typeof bootRes.executionError === "object" && bootRes.executionError !== null
        ? bootRes.executionError
        : { value: String(bootRes.executionError) }) as {
        name?: string;
        value?: string;
        ename?: string;
        evalue?: string;
        message?: string;
        traceback?: string[];
      };
      const errName = stripAnsi(String(errObj.name || errObj.ename || "")).trim();
      const errVal = stripAnsi(String(errObj.value || errObj.evalue || errObj.message || "")).trim();
      const isZeroSystemExit = errName === "SystemExit" && (errVal === "" || errVal === "0");

      if (!(isZeroSystemExit && bootTag)) {
        const tbTail = Array.isArray(errObj.traceback)
          ? stripAnsi(errObj.traceback.slice(-3).join(" | ")).replace(/\s+/g, " ").trim().slice(-240)
          : "";
        const stderrTail = stripAnsi(bootStderr).replace(/\s+/g, " ").trim().slice(-180);
        const detail =
          [errName && errVal ? `${errName}: ${errVal}` : errVal || errName, tbTail, stderrTail]
            .filter(Boolean)
            .join(" — ")
            .slice(0, 320) || "nieznany wyjątek w kernelu Colab";
        throw new Error(`Błąd startu serwera na Colabie: ${detail}`);
      }
    }

    if (bootTag?.failed) {
      const failTail = stripAnsi(String(bootTag.tail || "")).replace(/\s+/g, " ").trim().slice(-260);
      throw new Error(
        `Serwer JARVIS na Colabie przerwał start (kod ${String(bootTag.returncode ?? "?")})${failTail ? `: ${failTail}` : "."}`,
      );
    }

    let readyPayload: Record<string, unknown> | null =
      bootTag?.reused && bootTag.ready && typeof bootTag.ready === "object"
        ? (bootTag.ready as Record<string, unknown>)
        : null;

    // 7) Uruchomienie serwera + tunelu Cloudflare (polling /tmp/jarvis_colab_ready.json + samoleczenie sesji)
    const canAutoExtend =
      opts.autoExtendWhileAlive !== undefined
        ? opts.autoExtendWhileAlive
        : (!opts.maxWaitMs || opts.maxWaitMs >= 120_000);
    const extensionWindowMs = opts.maxWaitMs
      ? Math.min(240_000, Math.max(1_000, opts.maxWaitMs))
      : 240_000;
    let activeAuth = auth;
    let activeSessionName = sessionName;
    let consecutivePollFailures = 0;
    let lastKnownAlive = false;
    let autoExtensions = 0;
    const maxAutoExtensions = canAutoExtend ? 2 : 0;
    let deadline = Date.now() + maxWaitMs;
    let pollCount = 0;

    while (!readyPayload) {
      if (Date.now() >= deadline) {
        if (lastKnownAlive && autoExtensions < maxAutoExtensions) {
          autoExtensions++;
          deadline = Date.now() + extensionWindowMs;
          activeAuth = await resolveColabAccessToken().catch(() => activeAuth);
          const reSess = await callColabMcpTool(
            "create_session",
            { parent: runtimeName, sessionId: "jarvis-live" },
            { ...activeAuth, timeoutMs: 30_000 },
          ).catch(() => null);
          if (reSess && typeof reSess.name === "string" && reSess.name) {
            activeSessionName = reSess.name;
            store.setSettings({ colabActiveSessionName: activeSessionName });
          }
          emit({
            phase: "booting_server",
            pct: 85,
            stepIndex: 7,
            stepId: "start_server_tunnel",
            runtimeName,
            sessionName: activeSessionName,
            gpu: gpuLabel,
            message: `Pobieranie wag modelu na Colab (${gpuLabel || "GPU"}) jeszcze trwa — kontynuuję automatycznie w tle (#${autoExtensions}/${maxAutoExtensions}) bez restartu…`,
          });
        } else {
          break;
        }
      }

      pollCount++;
      const pollRes = await callColabMcpTool(
        "execute_code",
        { session: activeSessionName, code: POLL_READY_PY, executionId: makeUuidV4() },
        { ...activeAuth, timeoutMs: 45_000 },
      ).catch(() => ({ stdout: "" }));

      const polled = extractTaggedJson(String(pollRes.stdout || ""), "JARVIS_POLL:");
      if (!polled) {
        consecutivePollFailures++;
        if (consecutivePollFailures >= 2) {
          activeAuth = await resolveColabAccessToken({ forceRefresh: true }).catch(() => activeAuth);
          const reSess = await callColabMcpTool(
            "create_session",
            { parent: runtimeName, sessionId: "jarvis-live" },
            { ...activeAuth, timeoutMs: 30_000 },
          ).catch(() => null);
          if (reSess && typeof reSess.name === "string" && reSess.name) {
            activeSessionName = reSess.name;
            store.setSettings({ colabActiveSessionName: activeSessionName });
          }
          consecutivePollFailures = 0;
        }
        await sleepMs(pollIntervalMs);
        continue;
      }

      consecutivePollFailures = 0;
      if (typeof polled.alive === "boolean") {
        lastKnownAlive = polled.alive;
      }

      const stObj = (polled.state && typeof polled.state === "object"
        ? (polled.state as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const statusStr = String(stObj.status || "booting");
      const detailStr = String(stObj.detail || "").trim();
      const tailStr = stripAnsi(String(polled.tail || "")).replace(/\s+/g, " ").trim().slice(-240);

      if (statusStr === "ready" && (stObj.pairing_code || (stObj.url && stObj.token))) {
        readyPayload = stObj;
        break;
      }
      if (statusStr === "error") {
        throw new Error(String(stObj.error || detailStr || tailStr || "Serwer JARVIS na Colabie zakończył się błędem."));
      }
      if (polled.alive === false && statusStr !== "ready") {
        throw new Error(
          `Proces serwera JARVIS na Colabie zatrzymał się przed otwarciem tunelu${tailStr ? `: ${tailStr}` : "."}`,
        );
      }

      const reportedPct = Number(stObj.pct) || 0;
      const fallbackPct = Math.min(84, 58 + pollCount * 2);
      const progressPct = Math.min(89, Math.max(fallbackPct, reportedPct));

      emit({
        phase: statusStr === "opening_tunnel" ? "waiting_tunnel" : "booting_server",
        pct: statusStr === "opening_tunnel" ? Math.max(84, progressPct) : progressPct,
        stepIndex: 7,
        stepId: "start_server_tunnel",
        runtimeName,
        sessionName: activeSessionName,
        gpu: String(stObj.gpu || gpuLabel || "GPU"),
        model: stObj.model ? String(stObj.model) : undefined,
        message:
          detailStr ||
          (statusStr === "opening_tunnel"
            ? "Krok 7/11: Model załadowany — otwieram tunel Cloudflare…"
            : `Krok 7/11: Ładuję model i polski głos neuronowy na GPU ${gpuLabel || "Colab"}…`),
      });

      await sleepMs(pollIntervalMs);
    }

    if (!readyPayload) {
      throw new Error(
        "Upłynął czas uruchamiania modelu na Colabie (pierwsze pobranie dużego modelu potrafi zająć 3–5 min). Kliknij ponownie — JARVIS przejmie ten sam runtime bez restartu!",
      );
    }

    // 8) Odbiór danych parowania + 9) Spięcie mózgu, STT i TTS
    emit({
      phase: "connecting",
      pct: 86,
      stepIndex: 8,
      stepId: "receive_pairing",
      runtimeName,
      sessionName,
      gpu: String(readyPayload.gpu || gpuLabel || "GPU"),
      model: readyPayload.model ? String(readyPayload.model) : undefined,
      message: "Krok 8/11: Odebrano dane parowania — przygotowuję połączenie…",
    });

    const pairingInput =
      String(readyPayload.pairing_code || "").trim() ||
      `jarvis-colab://${String(readyPayload.url || "").replace(/^https?:\/\//i, "")}?token=${encodeURIComponent(String(readyPayload.token || ""))}`;

    emit({
      phase: "connecting",
      pct: 91,
      stepIndex: 9,
      stepId: "wire_pipeline",
      runtimeName,
      sessionName,
      gpu: String(readyPayload.gpu || gpuLabel || "GPU"),
      model: readyPayload.model ? String(readyPayload.model) : undefined,
      message: "Krok 9/11: Spinam mózg AI, Whisper STT i polski TTS…",
    });
    const conn = await connectColabFromInput(pairingInput);
    if (!conn.ok) {
      throw new Error(conn.message || "Nie udało się połączyć z otwartym tunelem Colab.");
    }
    await wireLiveVoiceColabIfRunning(pairingInput);

    // 10) Test rzeczywistej odpowiedzi modelu
    emit({
      phase: "connecting",
      pct: 96,
      stepIndex: 10,
      stepId: "verify_response",
      runtimeName,
      sessionName,
      gpu: conn.status.gpu || String(readyPayload.gpu || gpuLabel),
      model: conn.status.model || String(readyPayload.model || ""),
      message: "Krok 10/11: Testuję rzeczywistą odpowiedź modelu LLM…",
    });
    const activeToken = String(readyPayload.token || store.settings.keys?.modal || "").trim();
    const activeEndpoint = conn.status.endpoint || String(readyPayload.url || "");
    const inf = await verifyColabRealResponse(
      activeEndpoint,
      activeToken,
      conn.status.model || String(readyPayload.model || ""),
      { strict: opts.verifyInference },
    );
    if (!inf.ok) {
      throw new Error(inf.error || "Model Colab nie odpowiedział na zapytanie testowe.");
    }

    const finalGpu = conn.status.gpu || String(readyPayload.gpu || gpuLabel);
    const finalModel = conn.status.model || String(readyPayload.model || "");
    const warmupDurationMs = Math.max(0, Date.now() - launchStartedAt);
    rememberWorkingColabConfig({ gpu: finalGpu, model: finalModel, endpoint: activeEndpoint, warmupDurationMs });
    void syncColabBalanceFromCli().catch(() => {});

    // 11) READY
    emit({
      phase: "ready",
      pct: 100,
      stepIndex: 11,
      stepId: "ready",
      runtimeName,
      sessionName,
      gpu: finalGpu,
      model: finalModel,
      inferenceVerified: inf.verified,
      lastWorkingGpu: finalGpu,
      lastWorkingModel: finalModel,
      message: `🟢 ${conn.message}`,
      error: undefined,
    });

    return {
      ok: true,
      reusedRuntime,
      inferenceVerified: inf.verified,
      runtimeName,
      sessionName,
      gpu: finalGpu,
      model: finalModel,
      url: activeEndpoint,
      cuMode: allocGate.boundedTestSession ? "bounded_test_session" : "full_cost_control",
      warmupDurationMs,
      via: "mcp",
      message: conn.message,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const expired = classifyColabAuthError(msg);
    emit({ phase: "error", pct: 0, authExpired: expired, message: msg, error: msg });
    return { ok: false, via: "mcp", authExpired: expired, message: msg };
  }
}

/**
 * Odzyskiwanie utraconego tunelu Cloudflare bez alokowania drugiego VM i bez symulowania aktywności:
 * sprawdza żywy runtime/sesję na koncie Google i pobiera odświeżony URL z `/tmp/jarvis_colab_ready.json`.
 */
export async function recoverColabTunnelIfRuntimeAlive(): Promise<ColabAutoLaunchOutcome> {
  const s = store.settings;
  const sessionName = String(s.colabActiveSessionName || "").trim();
  const runtimeName = String(s.colabActiveRuntimeName || "").trim();
  if (!sessionName && !runtimeName) {
    return { ok: false, message: "Brak zapisanej sesji Google Colab do odzyskania tunelu." };
  }
  if (!hasColabApiCredentials()) {
    return { ok: false, message: "Brak poświadczeń Google Colab API do odzyskania tunelu." };
  }
  try {
    updateAutoState({ phase: "waiting_tunnel", pct: 65, stepIndex: 8, stepId: "receive_pairing", message: "Odzyskuję adres tunelu z działającego runtime Colab…" });
    const auth = await resolveColabAccessToken();
    const targetSession = sessionName || `${runtimeName}/sessions/jarvis-live`;
    const pollRes = await callColabMcpTool(
      "execute_code",
      { session: targetSession, code: POLL_READY_PY, executionId: makeUuidV4() },
      { ...auth, timeoutMs: 35_000 },
    );
    const polled = extractTaggedJson(String(pollRes.stdout || ""), "JARVIS_POLL:");
    const stObj = (polled?.state && typeof polled.state === "object" ? polled.state : {}) as Record<string, unknown>;
    if (stObj.status === "ready" && (stObj.pairing_code || (stObj.url && stObj.token))) {
      const pairingInput =
        String(stObj.pairing_code || "").trim() ||
        `jarvis-colab://${String(stObj.url || "").replace(/^https?:\/\//i, "")}?token=${encodeURIComponent(String(stObj.token || ""))}`;
      const conn = await connectColabFromInput(pairingInput);
      if (conn.ok) {
        await wireLiveVoiceColabIfRunning(pairingInput);
        rememberWorkingColabConfig({ gpu: conn.status.gpu, model: conn.status.model, endpoint: conn.status.endpoint });
        updateAutoState({
          phase: "ready",
          pct: 100,
          stepIndex: 11,
          stepId: "ready",
          gpu: conn.status.gpu,
          model: conn.status.model,
          message: "🟢 Odzyskano połączenie z istniejącym tunelem Colab.",
          error: undefined,
        });
        return {
          ok: true,
          reusedRuntime: true,
          recoveredTunnel: true,
          gpu: conn.status.gpu,
          model: conn.status.model,
          url: conn.status.endpoint,
          via: "mcp",
          message: "Odzyskano utracony tunel Google Colab bez tworzenia nowej maszyny.",
        };
      }
    }
    return { ok: false, message: "Istniejący runtime nie udostępnia jeszcze gotowego tunelu." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, authExpired: classifyColabAuthError(msg), message: msg };
  }
}

/**
 * Przycisk „Napraw połączenie” 1-klik:
 *  1) Sprawdza aktualny tunel + prawdziwą odpowiedź modelu,
 *  2) Próbuje przejąć parowanie z lokalnego :3230 (Ubuntu) lub odzyskać tunel z żywego runtime'u,
 *  3) Gdy trzeba — wznawia połączenie pamiętając ostatnie sprawne GPU i model.
 */
export async function repairColabConnectionOneClick(opts: { verifyInference?: boolean } = {}): Promise<ColabAutoLaunchOutcome> {
  if (isColabConfigured()) {
    const live = await checkActiveColabHealth(4500, { silent: true });
    if (live.state === "online") {
      const tok = String(store.settings.keys?.modal || "").trim();
      const inf = await verifyColabRealResponse(live.endpoint || store.settings.modalUrl || "", tok, live.model, { strict: opts.verifyInference });
      if (inf.ok) {
        rememberWorkingColabConfig({ gpu: live.gpu, model: live.model, endpoint: live.endpoint });
        updateAutoState({
          phase: "ready",
          pct: 100,
          stepIndex: 11,
          stepId: "ready",
          gpu: live.gpu,
          model: live.model,
          inferenceVerified: inf.verified,
          message: `🟢 Połączenie Colab sprawne (${live.gpu || "GPU"} · ${live.model || "model"}).`,
          error: undefined,
        });
        return {
          ok: true,
          alreadyOnline: true,
          inferenceVerified: inf.verified,
          gpu: live.gpu,
          model: live.model,
          url: live.endpoint,
          via: "already-online",
          message: "Połączenie Google Colab jest aktywne i zweryfikowane.",
        };
      }
    }
  }

  const recovered = await recoverColabTunnelIfRuntimeAlive();
  if (recovered.ok) return recovered;
  if (recovered.authExpired) {
    const msg = "Wygasła autoryzacja Google OAuth — połącz konto Google ponownie.";
    updateAutoState({ phase: "error", pct: 0, stepIndex: 1, stepId: "auth", authExpired: true, message: msg, error: msg });
    return { ok: false, authExpired: true, message: msg };
  }

  const last = getLastWorkingColabConfig();
  const rememberedHigher =
    getColabGpuTierRank(last?.gpu) >= 2
      ? (last?.gpu?.match(/L4|A100|H100/i)?.[0].toUpperCase() as ColabGpuTarget | undefined)
      : undefined;
  return startAndConnectColabAuto({
    gpu: store.settings.colabPreferredGpu && store.settings.colabPreferredGpu !== "AUTO"
      ? store.settings.colabPreferredGpu
      : (rememberedHigher || "AUTO"),
    model: store.settings.colabPreferredModel || last?.model,
    boundedTestSession: true,
    verifyInference: opts.verifyInference,
  });
}

/**
 * Zatrzymuje serwer JARVIS i usuwa aktywny runtime w Google Colab (przez API lub CLI),
 * natychmiast kończąc zużycie Compute Units!
 */
export async function stopActiveColabRuntime(opts?: {
  reason?: "idle" | "manual" | "emergency" | "low_balance";
  force?: boolean;
}): Promise<{ ok: boolean; deferred?: boolean; message: string }> {
  if (opts?.reason === "idle" && !opts?.force && activeColabTasks.size > 0) {
    return {
      ok: false,
      deferred: true,
      message: `Wstrzymano auto-stop Colab — trwa aktywne zadanie (${activeColabTasks.size}).`,
    };
  }
  updateAutoState({ phase: "stopping", pct: 50, message: "Zatrzymuję serwer i zwalniam GPU Google Colab…" });
  const parts: string[] = [];

  // 1) Najpierw grzeczne /jarvis/shutdown przez aktywny tunel (jeśli odpowiada)
  if (isColabConfigured()) {
    try {
      const r = await shutdownColabServerNow();
      if (r.remoteStopped) parts.push("serwer wyłączony");
    } catch {
      await disconnectColab();
    }
  } else {
    await disconnectColab();
  }

  // 2) Zwolnij VM przez oficjalne Colab MCP API (`delete_runtime` — również dla osieroconych maszyn)
  const runtimeName = String(store.settings.colabActiveRuntimeName || "").trim();
  if (hasColabApiCredentials()) {
    try {
      const auth = await resolveColabAccessToken();
      const targets = new Set<string>();
      if (runtimeName) targets.add(runtimeName);
      if (targets.size === 0) {
        const listed = await callColabMcpTool("list_runtimes", {}, { ...auth, timeoutMs: 20_000 }).catch(() => ({
          runtimes: [],
        }));
        const rawList = Array.isArray(listed.runtimes) ? (listed.runtimes as Array<{ name?: string }>) : [];
        for (const r of rawList) {
          if (r?.name) targets.add(String(r.name));
        }
      }
      for (const target of targets) {
        await callColabMcpTool("delete_runtime", { name: target, allowMissing: true }, { ...auth, timeoutMs: 30_000 });
        parts.push(`usunięto VM (${target.split("/").pop()})`);
      }
    } catch (e) {
      parts.push(`uwaga delete_runtime: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 3) Jeśli na Ubuntu działała sesja `colab-cli` — też ją zatrzymaj
  const desktop = getDesktopBridge();
  if (desktop?.colabCliStop) {
    try {
      const st = await desktop.colabCliStop("jarvis");
      if (st?.ok) parts.push("sesja CLI zatrzymana");
    } catch {
      /* ignore */
    }
  }

  store.setSettings({ colabActiveRuntimeName: "", colabActiveSessionName: "" });
  void syncColabBalanceFromCli().catch(() => {});
  const msg = parts.length
    ? `⏹ Google Colab GPU zatrzymany (${parts.join(" · ")}) — 0 CU zużycia.`
    : "🔌 Odłączono Google Colab GPU.";
  updateAutoState({ phase: "idle", pct: 0, stepIndex: undefined, stepId: undefined, runtimeName: undefined, sessionName: undefined, message: msg, error: undefined });
  return { ok: true, message: msg };
}

registerColabLowBalanceStopHandler(async () => {
  if (isColabConfigured() || Boolean(store.settings.colabActiveRuntimeName)) {
    await stopActiveColabRuntime();
  }
});

/**
 * Bezpieczny auto-start w tle przy otwarciu JARVIS-a lub ekranu rozmowy na żywo.
 * Uruchamia się wyłącznie gdy `colabAutoStart === true`, istnieją poświadczenia (lub CLI)
 * i Colab nie jest jeszcze online. Chroniony przed wielokrotnym wywołaniem (cooldown 90 s).
 */
export async function maybeAutoStartColabInBackground(
  trigger: "app-open" | "live-open" = "app-open",
): Promise<ColabAutoLaunchOutcome | null> {
  const s = store.settings;
  if (!s.colabAutoStart) return null;
  if (inFlightLaunch) return inFlightLaunch;

  // Jeśli aktywnym mózgiem użytkownika jest stały Modal Serverless GPU (*.modal.run + klucz),
  // nie nadpisuj jego URL/klucza przez cichy auto-start Colaba.
  const modalIsActive =
    s.provider === "modal" &&
    /\.modal\.run(?:\/|$|\?)/i.test(String(s.modalUrl || "")) &&
    Boolean(String(s.keys?.modal || "").trim()) &&
    !/^tok_/i.test(String(s.keys?.modal || "").trim());
  if (modalIsActive) return null;

  const now = Date.now();
  if (now - lastAutoBgAttemptAt < 90_000) return null;

  // Sprawdź czy w ogóle mamy jak uruchomić Colab (API OAuth albo CLI na Desktop)
  let canStart = hasColabApiCredentials();
  if (!canStart) {
    const desktop = getDesktopBridge();
    if (desktop?.colabCliStatus) {
      try {
        const st = await desktop.colabCliStatus();
        canStart = Boolean(st?.installed && st?.signedIn);
      } catch {
        canStart = false;
      }
    }
    if (!canStart && desktop?.colabReadLocalToken) {
      try {
        const lt = await desktop.colabReadLocalToken();
        canStart = Boolean(lt?.ok && lt.refreshToken);
      } catch {
        canStart = false;
      }
    }
  }
  if (!canStart) return null;

  lastAutoBgAttemptAt = now;
  const res = await startAndConnectColabAuto({
    gpu: "AUTO",
    model: "AUTO (najmocniejszy dopasowany do GPU)",
    idleStopMinutes: s.colabIdleStopMinutes ?? 45,
    boundedTestSession: true,
  });
  if (!res.ok && trigger === "app-open") {
    // Nie spamuj błędem przy cichym starcie aplikacji — stan jest widoczny w panelu Colab
    return res;
  }
  return res;
}

/**
 * Wznów przerwane przełączeniem aplikacji (Android WebView) uruchamianie Colab GPU —
 * przejmuje istniejącą maszynę VM bez restartu i bez klikania użytkownika.
 */
export function resumeColabBootIfNeeded(): Promise<ColabAutoLaunchOutcome> | null {
  if (inFlightLaunch) return inFlightLaunch;
  if (!hasPendingColabBoot()) return null;
  if (!hasColabApiCredentials()) {
    setColabBootPending(false);
    return null;
  }
  const s = store.settings;
  return startAndConnectColabAuto({
    gpu: "AUTO",
    model: "AUTO (najmocniejszy dopasowany do GPU)",
    idleStopMinutes: s.colabIdleStopMinutes ?? 45,
    boundedTestSession: true,
  });
}

function isTransientColabConnectError(msg: string): boolean {
  return /DEADLINE_EXCEEDED|UNAVAILABLE|timeout|timed?.?out|aborted|failed to fetch|network|cloudflare|tunnel|\b(408|429|500|502|503|504|520|521|522|523|524|530)\b/i.test(
    msg || "",
  );
}

let activeColabStreamsCount = 0;
let lastColabActivityAt = 0;

/** Sygnalizuje aktywny strumień inferencji Colab (idle-aware renewal — nie tnie sesji w połowie odpowiedzi). */
export function beginColabActiveStream(): void {
  activeColabStreamsCount += 1;
  lastColabActivityAt = Date.now();
}

export function endColabActiveStream(): void {
  activeColabStreamsCount = Math.max(0, activeColabStreamsCount - 1);
  lastColabActivityAt = Date.now();
}

export function isColabStreamIdleForRenewal(idleThresholdMs = 5 * 60_000, now = Date.now()): boolean {
  if (activeColabStreamsCount > 0) return false;
  if (lastColabActivityAt > 0 && now - lastColabActivityAt < idleThresholdMs) return false;
  return true;
}

/**
 * Autonomiczne, BEZPRZEGLĄDARKOWE i odporne na błędy łączenie z Google Colab GPU (5 warstw):
 *  1) Sprawdzenie aktywnego tunelu Colab (z szybkim ponowieniem przy 502/504 i weryfikacją heartbeat zanim alokuje nową sesję).
 *  2) Zero-Touch Discovery (Tailscale / colab_heartbeat.json < 90s).
 *  3) Cichy auto-import lokalnego token.json / .env + domyślny projekt GCP.
 *  4) Headless CLI / MCP Auto-Launch z idle-aware renewal + do 2 automatycznych ponowień i odświeżeniem OAuth.
 *  5) Zero-Crash Cloud Shield: w razie braku GPU/tokenu nie otwiera przeglądarki i zostawia rozmowę na stałych kluczach chmurowych.
 */
export async function autonomousConnectColabResilient(
  opts: { gpu?: ColabGpuTarget; model?: string; silent?: boolean } = {},
): Promise<ColabAutoLaunchOutcome> {
  if (inFlightLaunch) return inFlightLaunch;
  const targetGpu: ColabGpuTarget = opts.gpu || store.settings.colabPreferredGpu || "AUTO";
  const targetModel = opts.model || store.settings.colabPreferredModel || "AUTO (najmocniejszy dopasowany do GPU)";
  const desktop = getDesktopBridge();

  // 1) Sprawdź czy tunel Colab już żyje (z 1 szybką próbą naprawczą po chwilowej czkawce Cloudflare 502/524)
  if (isColabConfigured()) {
    updateAutoState({ phase: "checking", pct: 14, stepIndex: 2, stepId: "check_runtimes", message: "Sprawdzam aktywny tunel Google Colab…", error: undefined });
    for (let probeTry = 0; probeTry < 2; probeTry++) {
      const live = await checkActiveColabHealth(4500, { silent: true }).catch(() => ({ state: "offline" as const, endpoint: undefined, gpu: undefined, model: undefined }));
      if (live.state === "online") {
        updateAutoState({ phase: "ready", pct: 100, stepIndex: 11, stepId: "ready", gpu: live.gpu, model: live.model, message: `🟢 Google Colab aktywny (${live.gpu || "GPU"} · ${live.model || "model"}).` });
        return {
          ok: true,
          alreadyOnline: true,
          inferenceVerified: true,
          gpu: live.gpu,
          model: live.model,
          url: live.endpoint,
          via: "already-online",
          message: `Google Colab GPU już działa (${live.gpu || "GPU"} · ${live.model || "model"}).`,
        };
      }
      // Przed alokacją nowego runtime przy 502/524 odśwież heartbeat z dysku/Electrona (tunel mógł się właśnie zrotować)
      if (probeTry === 0) {
        try {
          const hb = await desktop?.readColabHeartbeat?.();
          const hbUrl = String((hb?.payload as { tunnel_url?: string } | null)?.tunnel_url || "").trim();
          if (hb?.ok && hbUrl && hbUrl !== store.settings.modalUrl) {
            const hbTok = String((hb.payload as { token?: string } | null)?.token || store.settings.keys?.modal || "colab-autopilot");
            await connectColabFromInput(`${hbUrl}?token=${encodeURIComponent(hbTok)}`).catch(() => null);
          }
        } catch {
          /* ignore */
        }
        await sleepMs(900);
      }
    }
  }

  // 2) Zero-Touch Discovery: Tailscale lub colab_heartbeat.json
  try {
    const { refreshColabZeroTouchDiscovery } = await import("./colabZeroTouchDiscovery");
    const snap = await refreshColabZeroTouchDiscovery();
    if (snap.state === "ONLINE" && snap.endpointUrl) {
      const cleanHost = snap.endpointUrl.replace(/^https?:\/\//i, "").replace(/\/v1\/?$/i, "");
      const pairUri = `jarvis-colab://${cleanHost}?token=${encodeURIComponent(snap.token || "colab-autopilot")}`;
      const conn = await connectColabFromInput(pairUri);
      if (conn.ok) {
        await wireLiveVoiceColabIfRunning(pairUri).catch(() => {});
        const msg = `🟢 Połączono Zero-Touch z Google Colab (${snap.channel === "tailscale" ? "Tailscale" : "Heartbeat"})!`;
        updateAutoState({ phase: "ready", pct: 100, stepIndex: 11, stepId: "ready", gpu: conn.status.gpu, model: conn.status.model, message: msg });
        return {
          ok: true,
          alreadyOnline: true,
          inferenceVerified: true,
          gpu: conn.status.gpu,
          model: conn.status.model,
          url: conn.status.endpoint,
          via: "already-online",
          message: msg,
        };
      }
    }
  } catch {
    /* przejdź do kolejnych warstw */
  }

  // 3) Cichy auto-import tokenu z dysku / sejfu .env (ZERO otwierania przeglądarki)
  if (!String(store.settings.colabQuotaProject || "").trim()) {
    store.setSettings({ colabQuotaProject: DEFAULT_COLAB_QUOTA_PROJECT });
  }
  if (!hasColabApiCredentials() && desktop?.colabReadLocalToken) {
    const loc = await desktop.colabReadLocalToken().catch(() => null);
    if (loc?.ok && loc.refreshToken && loc.clientId) {
      store.setSettings({
        colabOAuthClientId: loc.clientId,
        ...(loc.clientSecret ? { colabOAuthClientSecret: loc.clientSecret } : {}),
        colabOAuthRefreshToken: loc.refreshToken,
        colabQuotaProject: loc.quotaProject || store.settings.colabQuotaProject || DEFAULT_COLAB_QUOTA_PROJECT,
        colabAutoStart: true,
      });
    }
  }
  if (!hasColabApiCredentials()) {
    try {
      const { hydratePermanentOwnerDefaults } = await import("./credentialVault");
      await hydratePermanentOwnerDefaults();
    } catch {
      /* ignore */
    }
  }

  // Sprawdź czy mamy jakikolwiek headless kanał (API credentials lub zalogowany colab-cli)
  let cliSignedIn = false;
  if (desktop?.colabCliStatus) {
    const st = await desktop.colabCliStatus().catch(() => null);
    cliSignedIn = Boolean(st?.installed && st?.signedIn);
  }

  if (!hasColabApiCredentials() && !cliSignedIn) {
    const activeProv = store.settings.provider;
    const msg =
      `Brak jednorazowego tokenu Google Colab OAuth na tym dysku — nie otwieram przeglądarki. ` +
      `Twoja rozmowa i narzędzia działają nieprzerwanie na stałych kluczach chmurowych (${activeProv.toUpperCase()}). ` +
      `Aby aktywować bezprzeglądarkowy Colab GPU, w Ustawieniach Colab wklej token.json albo użyj sekcji „Autoryzacja Bez Przeglądarki”.`;
    updateAutoState({ phase: "idle", pct: 0, message: msg, error: undefined });
    return { ok: false, authExpired: true, message: msg };
  }

  // 4) Headless Auto-Launch z idle-aware renewal + do 2 automatycznych ponowień i odświeżeniem OAuth
  let lastOutcome: ColabAutoLaunchOutcome = { ok: false, message: "Nie udało się połączyć z Google Colab." };
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Ochrona przed utratą aktywnej sesji strumieniowej przy próbie odnowienia
    if (!isColabStreamIdleForRenewal(10_000) && attempt > 1) {
      await sleepMs(1000);
    }
    lastOutcome = await startAndConnectColabAuto({
      gpu: targetGpu,
      model: targetModel,
      idleStopMinutes: store.settings.colabIdleStopMinutes ?? 45,
      boundedTestSession: true,
      boundedTestMaxMinutes: 45,
      enforceCostGate: false,
      verifyInference: true,
    });
    if (lastOutcome.ok) return lastOutcome;
    if (lastOutcome.authExpired || !isTransientColabConnectError(lastOutcome.message || "")) {
      break;
    }
    if (attempt < 3) {
      updateAutoState({
        phase: "authenticating",
        pct: 12,
        stepIndex: 1,
        stepId: "auth",
        message: `Chwilowy błąd Colab (${attempt}/2) — odświeżam sesję i ponawiam autonomicznie…`,
      });
      await resolveColabAccessToken({ forceRefresh: true }).catch(() => null);
      await sleepMs(1600 * attempt);
    }
  }

  // 5) Zero-Crash Cloud Shield: spokojny komunikat + zachowanie ciągłości na stałych kluczach API
  const safeMsg =
    `${lastOutcome.message} ` +
    `(Rozmowa i wszystkie narzędzia JARVIS-a działają dalej na stałych kluczach chmurowych — nic nie zostało przerwane.)`;
  return { ...lastOutcome, message: safeMsg };
}
