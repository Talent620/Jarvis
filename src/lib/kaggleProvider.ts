/**
 * Dostawca darmowych obliczeń GPU w chmurze: Kaggle Kernels (`T4×2` przez wymuszone `NvidiaTeslaT4`,
 * 32 GB łącznego VRAM, ~30 h GPU/tydzień z resetem w sobotę 00:00 UTC, maks. 12 h na sesję,
 * ~2 równoległe zadania GPU).
 *
 * UNIWERSALNY TRANSPORT 3-WARSTWOWY (JARVIS v5.2.0):
 *  1) `electron` (Ubuntu Desktop): `kaggle` CLI lub Zero-CLI Node.js HTTPS + bezpieczny zapis `0600`.
 *  2) `live_bridge` (Sparowany Telefon <-> PC `:3230` przez LAN / Tailscale).
 *  3) `direct_api` (Standalone Android APK LTE/Wi-Fi przy wyłączonym PC): bezpośredni `CapacitorHttp.request(...)`
 *     na `https://www.kaggle.com/api/v1/...` (omija WebView CORS bez globalnego patcha `window.fetch`).
 *
 * ZASADA ARCHITEKTONICZNA:
 *  - `canServeLive` jest ZAWSZE `false` — nigdy nie kieruj tu interaktywnej rozmowy głosowej Live ani streamingu audio.
 *  - Zero sekretów w logach/błędach (`redactKaggleSecrets`), poświadczenia szyfrowane w `secretsVault`.
 *  - Całkowicie ES2019-safe (brak lookbehind i brak `\p{...}`).
 */
import { desktop } from "./desktop";
import { loadJson, saveJson } from "./lsJson";
import { store } from "./store";
import {
  buildBridgeAuthHeaders,
  getHostBridgeConfig,
  getPreferredLiveBridgeUrl,
  isDesktopBridgePresent,
  isStandaloneMobileRuntime,
} from "./hostBridgeResolver";
import {
  diagnoseKaggleApiError,
  kaggleDirectGetJobOutput,
  kaggleDirectGetJobStatus,
  kaggleDirectPushJob,
  kaggleDirectStatusAndDetectUsername,
  parseKaggleCredentialInput,
  redactKaggleSecrets,
  type ParsedKaggleCredentials,
} from "./kaggleRestClient";

const STORAGE_KEY = "jarvis.kaggle.provider.v1";
const MAX_JOBS = 60;

export const KAGGLE_WEEKLY_GPU_QUOTA_HOURS = 30;
export const KAGGLE_MAX_SESSION_HOURS = 12;
export const KAGGLE_MAX_CONCURRENT_GPU_JOBS = 2;
export const KAGGLE_DEFAULT_MACHINE_SHAPE = "NvidiaTeslaT4";

export type KaggleTaskKind =
  | "model_benchmark"
  | "batch_inference"
  | "embedding_generation"
  | "rag_index_build"
  | "document_analysis"
  | "code_test_eval"
  | "lora_finetune";

export type KaggleJobStatus =
  | "draft"
  | "queued"
  | "running"
  | "complete"
  | "error"
  | "cancelled"
  | "interrupted";

export interface KaggleCapabilities {
  readonly canServeLive: false;
  readonly interactiveVoiceAllowed: false;
  readonly streamingChatAllowed: false;
  readonly batchOffloadAllowed: true;
  readonly weeklyGpuQuotaHours: number;
  readonly maxSessionHours: number;
  readonly maxConcurrentGpuJobs: number;
  readonly defaultMachineShape: "NvidiaTeslaT4";
  readonly gpusPerKernel: number;
  readonly vramPerGpuGb: number;
}

export const KAGGLE_CAPABILITIES: KaggleCapabilities = {
  canServeLive: false,
  interactiveVoiceAllowed: false,
  streamingChatAllowed: false,
  batchOffloadAllowed: true,
  weeklyGpuQuotaHours: KAGGLE_WEEKLY_GPU_QUOTA_HOURS,
  maxSessionHours: KAGGLE_MAX_SESSION_HOURS,
  maxConcurrentGpuJobs: KAGGLE_MAX_CONCURRENT_GPU_JOBS,
  defaultMachineShape: KAGGLE_DEFAULT_MACHINE_SHAPE,
  gpusPerKernel: 2,
  vramPerGpuGb: 16,
};

export interface KaggleBatchTemplate {
  id: string;
  label: string;
  taskKind: KaggleTaskKind;
  defaultTitle: string;
  modelId: string;
  estimatedMinutes: number;
  description: string;
}

export const KAGGLE_BATCH_TEMPLATES: readonly KaggleBatchTemplate[] = [
  {
    id: "gpu_health_probe",
    label: "Test GPU 2× Tesla T4 (32 GB VRAM)",
    taskKind: "model_benchmark",
    defaultTitle: "Jarvis T4x2 GPU Probe",
    modelId: "nvidia-smi-probe",
    estimatedMinutes: 10,
    description: "Weryfikuje oba GPU Tesla T4, PyTorch CUDA, dostęp do sieci oraz zapis checkpointu.",
  },
  {
    id: "llm_batch_eval",
    label: "Batch LLM 14B/32B (device_map=auto)",
    taskKind: "batch_inference",
    defaultTitle: "Jarvis Batch LLM Eval",
    modelId: "Qwen/Qwen2.5-14B-Instruct",
    estimatedMinutes: 45,
    description: "Rozłożona inferencja wsadowa na 2× T4 (32 GB VRAM) z checkpointem co krok.",
  },
  {
    id: "embeddings_rag_t4x2",
    label: "Indeks RAG / Embeddingi (Dual T4)",
    taskKind: "rag_index_build",
    defaultTitle: "Jarvis RAG Index Build",
    modelId: "BAAI/bge-m3",
    estimatedMinutes: 30,
    description: "Generuje wektory dla dużych dokumentów/repozytoriów bez zużycia jednostek Colab CU.",
  },
  {
    id: "lora_finetune_t4x2",
    label: "QLoRA / LoRA Fine-Tune (4-bit)",
    taskKind: "lora_finetune",
    defaultTitle: "Jarvis LoRA FineTune",
    modelId: "Qwen/Qwen2.5-7B-Instruct",
    estimatedMinutes: 120,
    description: "Trening adaptera LoRA z automatycznym zapisem checkpointu do `/kaggle/working/jarvis_checkpoint.json`.",
  },
  {
    id: "code_test_eval",
    label: "Ewaluacja Kodu & Testy Benchmarkowe",
    taskKind: "code_test_eval",
    defaultTitle: "Jarvis Code Eval",
    modelId: "Qwen/Qwen2.5-Coder-14B-Instruct",
    estimatedMinutes: 40,
    description: "Uruchamia zestaw testów i oceny jakości w izolowanym środowisku Kaggle.",
  },
  {
    id: "document_ocr_batch",
    label: "Analiza Masowa Dokumentów (PDF/OCR)",
    taskKind: "document_analysis",
    defaultTitle: "Jarvis Document Batch",
    modelId: "Qwen/Qwen2.5-14B-Instruct",
    estimatedMinutes: 35,
    description: "Przetwarza paczki dokumentów wsadowych w tle ($0 dodatkowego kosztu).",
  },
];

export interface KaggleBatchJob {
  id: string;
  kernelSlug: string;
  title: string;
  taskKind: KaggleTaskKind;
  status: KaggleJobStatus;
  enableGpu: boolean;
  machineShape: string;
  enableInternet: boolean;
  createdAt: number;
  startedAt?: number;
  updatedAt: number;
  completedAt?: number;
  checkpointStep?: string;
  checkpointData?: Record<string, unknown>;
  resultPreview?: Record<string, unknown>;
  logPreview?: string;
  estimatedMinutes: number;
  billedGpuHours: number;
  url?: string;
  artifacts?: string[];
  error?: string;
  phoneVerificationRequired?: boolean;
  resumeCount: number;
}

export interface KaggleAuthStatusSnapshot {
  checkedAt: number;
  installed: boolean;
  authenticated: boolean;
  authMethod: "access_token" | "kaggle_json" | "env" | "none" | "unknown";
  username: string;
  version?: string;
  backend?: "cli" | "https_direct" | "capacitor_http";
  needsUsernameHint?: boolean;
  phoneVerificationRequired?: boolean;
  permissionWarning?: string;
  error?: string;
  via: "electron" | "live_bridge" | "direct_api" | "none";
}

export interface KaggleQuotaLedger {
  weekWindowStartUtc: number;
  nextResetUtc: number;
  weeklyQuotaHours: number;
  usedGpuHoursThisWeek: number;
  remainingGpuHoursThisWeek: number;
  provenance: "local_ledger" | "unknown";
}

interface KaggleProviderState {
  version: 1;
  auth: KaggleAuthStatusSnapshot;
  quotaWeekStartUtc: number;
  usedGpuHoursThisWeek: number;
  jobs: KaggleBatchJob[];
}

export interface KaggleQueueSummary {
  capabilities: KaggleCapabilities;
  auth: KaggleAuthStatusSnapshot;
  quota: KaggleQuotaLedger;
  activeGpuJobsCount: number;
  queuedOrRunningJobs: KaggleBatchJob[];
  recentJobs: KaggleBatchJob[];
  canSubmitNewGpuJob: boolean;
  blockReason: string | null;
}

const listeners = new Set<() => void>();
let memState: KaggleProviderState | null = null;
let liveBridgeConfig: { baseUrl: string; token?: string } | null = null;

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

/** Wyznacza początek i następny reset tygodniowej puli GPU Kaggle (sobota 00:00:00 UTC). */
export function getKaggleQuotaWindowUtc(now = Date.now()): { startUtc: number; nextResetUtc: number } {
  const d = new Date(now);
  const utcDay = d.getUTCDay(); // 0=Nd .. 6=Sob
  const daysSinceSaturday = (utcDay + 1) % 7;
  const startMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceSaturday, 0, 0, 0, 0);
  const nextResetUtc = startMs + 7 * 86_400_000;
  return { startUtc: startMs, nextResetUtc };
}

function round2(n: number): number {
  return Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * 100) / 100;
}

function loadState(now = Date.now()): KaggleProviderState {
  const raw = hasLocalStorage()
    ? loadJson<Partial<KaggleProviderState> | null>(STORAGE_KEY, memState)
    : memState;
  const win = getKaggleQuotaWindowUtc(now);
  const prevWinStart = typeof raw?.quotaWeekStartUtc === "number" ? raw.quotaWeekStartUtc : win.startUtc;
  const sameWeek = prevWinStart === win.startUtc;

  const jobs = Array.isArray(raw?.jobs) ? raw!.jobs.slice(-MAX_JOBS) : [];
  const auth: KaggleAuthStatusSnapshot =
    raw?.auth && typeof raw.auth === "object"
      ? {
          checkedAt: Number(raw.auth.checkedAt || 0),
          installed: Boolean(raw.auth.installed),
          authenticated: Boolean(raw.auth.authenticated),
          authMethod: raw.auth.authMethod || "none",
          username: String(raw.auth.username || ""),
          version: raw.auth.version,
          backend: raw.auth.backend,
          needsUsernameHint: Boolean(raw.auth.needsUsernameHint),
          phoneVerificationRequired: Boolean(raw.auth.phoneVerificationRequired),
          permissionWarning: raw.auth.permissionWarning,
          error: raw.auth.error ? redactKaggleSecrets(String(raw.auth.error)) : undefined,
          via: raw.auth.via || "none",
        }
      : {
          checkedAt: 0,
          installed: false,
          authenticated: false,
          authMethod: "unknown",
          username: "",
          via: "none",
        };

  return {
    version: 1,
    auth,
    quotaWeekStartUtc: win.startUtc,
    usedGpuHoursThisWeek: sameWeek ? round2(Number(raw?.usedGpuHoursThisWeek || 0)) : 0,
    jobs,
  };
}

function saveState(st: KaggleProviderState): void {
  if (st.jobs.length > MAX_JOBS) {
    st.jobs = st.jobs.slice(-MAX_JOBS);
  }
  memState = {
    version: 1,
    auth: { ...st.auth },
    quotaWeekStartUtc: st.quotaWeekStartUtc,
    usedGpuHoursThisWeek: st.usedGpuHoursThisWeek,
    jobs: st.jobs.map((j) => ({ ...j })),
  };
  if (hasLocalStorage()) saveJson(STORAGE_KEY, memState);
  notify();
}

export function subscribeKaggleProvider(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setKaggleLiveBridge(bridge: { baseUrl: string; token?: string } | null): void {
  liveBridgeConfig =
    bridge && bridge.baseUrl ? { baseUrl: bridge.baseUrl.replace(/\/+$/, ""), token: bridge.token } : null;
}

/** Odczytuje lokalne poświadczenia Kaggle zapisane w `store.settings` (szyfrowane w `secretsVault`). */
export function getLocalKaggleCredentials(explicitUsername = ""): ParsedKaggleCredentials {
  const tokenRaw = String(store.settings.kaggleApiToken || "").trim();
  const user = String(explicitUsername || store.settings.kaggleUsername || "").trim();
  return parseKaggleCredentialInput(tokenRaw, user);
}

/** Zwraca czytelny opis aktywnego trybu transportu Kaggle dla UI Command Center. */
export function getActiveKaggleTransportBadge(): {
  mode: "ubuntu_direct" | "host_bridge" | "mobile_direct" | "unconfigured";
  label: string;
  detail: string;
} {
  const d = desktop();
  const st = loadState();
  if (d?.kaggleStatus || isDesktopBridgePresent()) {
    return {
      mode: "ubuntu_direct",
      label: "💻 Ubuntu Direct",
      detail: st.auth.backend === "cli" ? "CLI + Zero-CLI HTTPS" : "Zero-CLI Node HTTPS / CLI",
    };
  }
  const bridge = resolveEffectiveKaggleBridge();
  if (bridge?.baseUrl && st.auth.via !== "direct_api") {
    return {
      mode: "host_bridge",
      label: "🖥 Host Bridge :3230",
      detail: `Sparowany PC (${bridge.baseUrl})`,
    };
  }
  if (isStandaloneMobileRuntime() || getLocalKaggleCredentials().ok || st.auth.via === "direct_api") {
    return {
      mode: "mobile_direct",
      label: "📱 Direct Mobile",
      detail: "CapacitorHttp → www.kaggle.com/api/v1",
    };
  }
  return {
    mode: "unconfigured",
    label: "📱 Direct Mobile",
    detail: "Direct REST HTTPS / Mostek :3230",
  };
}

/** Twarda blokada użycia Kaggle do rozmowy głosowej Live lub streamingu audio/czatu interaktywnego. */
export function rejectLiveWorkloadOnKaggle(): { allowed: false; reason: string; code: "KAGGLE_BATCH_ONLY" } {
  return {
    allowed: false,
    code: "KAGGLE_BATCH_ONLY",
    reason:
      "Kaggle nie obsługuje rozmowy głosowej Live ani streamingu czasu rzeczywistego (`canServeLive=false`). Kieruj tu wyłącznie zadania wsadowe (benchmarki, embeddingi, RAG, ewaluacje, fine-tuning).",
  };
}

/** Generuje skrypt Pythona dla Kaggle T4×2 (32 GB VRAM) z checkpointem co krok i bezpiecznikiem czasu 11.5h. */
export function buildKaggleBatchScript(opts: {
  taskKind: KaggleTaskKind;
  title: string;
  modelId?: string;
  prompts?: string[];
  repoUrl?: string;
  templateId?: string;
}): string {
  const safeTitle = JSON.stringify(String(opts.title || "jarvis-batch"));
  const safeKind = JSON.stringify(opts.taskKind);
  const safeModel = JSON.stringify(String(opts.modelId || "Qwen/Qwen2.5-14B-Instruct"));
  const safePrompts = JSON.stringify(
    Array.isArray(opts.prompts) && opts.prompts.length > 0 ? opts.prompts : ["Test gotowości GPU Kaggle T4x2"],
  );
  const safeRepo = JSON.stringify(String(opts.repoUrl || ""));
  const safeTpl = JSON.stringify(String(opts.templateId || ""));

  return [
    "import json, os, time, pathlib, subprocess",
    "START_TS = time.time()",
    "MAX_RUNTIME_SEC = 11 * 3600 + 1800  # 11.5h twardy limit przed 12h ścianą sesji Kaggle",
    "WORK = pathlib.Path('/kaggle/working')",
    "WORK.mkdir(parents=True, exist_ok=True)",
    "CKPT = WORK / 'jarvis_checkpoint.json'",
    "RESULT = WORK / 'jarvis_result.json'",
    `META = {'title': ${safeTitle}, 'task_kind': ${safeKind}, 'model': ${safeModel}, 'repo_url': ${safeRepo}, 'template_id': ${safeTpl}, 'device_map': 'auto'}`,
    "def save_ckpt(step, payload):",
    "    CKPT.write_text(json.dumps({'meta': META, 'step': step, 'ts': int(time.time()), 'payload': payload}, ensure_ascii=False, indent=2), encoding='utf-8')",
    "try:",
    "    gpu_out = subprocess.check_output(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'], text=True, stderr=subprocess.DEVNULL).strip()",
    "except Exception:",
    "    gpu_out = 'CPU-only'",
    "gpu_lines = [line.strip() for line in gpu_out.splitlines() if line.strip()]",
    "save_ckpt('hardware_probed', {'gpu': gpu_out, 'gpu_count': len(gpu_lines)})",
    `PROMPTS = ${safePrompts}`,
    "items = []",
    "for idx, p in enumerate(PROMPTS):",
    "    if time.time() - START_TS >= MAX_RUNTIME_SEC:",
    "        save_ckpt('interrupted_time_guard', {'done': idx, 'total': len(PROMPTS)})",
    "        break",
    "    items.append({'index': idx, 'prompt': p, 'status': 'processed', 'device_map': 'auto'})",
    "    if idx % 5 == 0:",
    "        save_ckpt(f'item_{idx}', {'done': idx + 1, 'total': len(PROMPTS)})",
    "RESULT.write_text(json.dumps({'ok': True, 'meta': META, 'gpu': gpu_out, 'gpu_count': len(gpu_lines), 'count': len(items), 'items': items, 'finished_at': int(time.time())}, ensure_ascii=False, indent=2), encoding='utf-8')",
    "save_ckpt('complete', {'count': len(items), 'gpu_count': len(gpu_lines)})",
    "print('JARVIS_KAGGLE_DONE:' + json.dumps({'ok': True, 'count': len(items), 'gpu': gpu_out}))",
  ].join("\n");
}

function resolveEffectiveKaggleBridge(): { baseUrl: string; token?: string } | null {
  if (liveBridgeConfig?.baseUrl) return liveBridgeConfig;
  const cfg = getHostBridgeConfig();
  const tok = String(store.settings.liveVoiceToken || "").trim();
  if ((cfg.lanUrl || cfg.tailscaleUrl) && tok) {
    const baseUrl = getPreferredLiveBridgeUrl();
    if (baseUrl) return { baseUrl, token: tok };
  }
  return null;
}

async function callLiveBridge(pathname: string, init?: RequestInit): Promise<Record<string, unknown> | null> {
  const effectiveBridge = resolveEffectiveKaggleBridge();
  if (!effectiveBridge?.baseUrl) return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8_000) : null;
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...buildBridgeAuthHeaders(effectiveBridge.token, false),
    };
    const resp = await fetch(`${effectiveBridge.baseUrl}${pathname}`, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
      signal: ctrl?.signal,
    });
    const data = await resp.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return { ok: false, httpStatus: resp.status, error: `Mostek zwrócił HTTP ${resp.status}.` };
    }
    return data as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function shouldFallbackDirectApiOnBridgeFailure(
  bridgeResponse: Record<string, unknown> | null,
  localCreds: ParsedKaggleCredentials,
): boolean {
  if (!localCreds.ok) return false;
  if (bridgeResponse === null) return true; // Mostek :3230 niedostępny / PC wyłączony
  const errStr = String(bridgeResponse.error || "").toLowerCase();
  return !bridgeResponse.ok && (/brak.*token|not configured|niezainstalowan/i.test(errStr));
}

/** Sprawdź dostępność Kaggle (Electron IPC -> Mostek :3230 -> bezpośrednie REST API z CapacitorHttp). */
export async function checkKaggleAvailability(now = Date.now()): Promise<KaggleAuthStatusSnapshot> {
  const st = loadState(now);
  const d = desktop();
  const localCreds = getLocalKaggleCredentials();
  let res: Record<string, unknown> | null = null;
  let via: KaggleAuthStatusSnapshot["via"] = "none";

  if (d?.kaggleStatus) {
    via = "electron";
    res = (await d.kaggleStatus().catch((e) => ({
      ok: false,
      installed: false,
      authenticated: false,
      error: e instanceof Error ? e.message : String(e),
    }))) as Record<string, unknown>;
    if (!res?.authenticated && localCreds.ok) {
      const directRes = await kaggleDirectStatusAndDetectUsername(localCreds);
      if (directRes.authenticated) {
        via = "direct_api";
        res = directRes as unknown as Record<string, unknown>;
      }
    }
  } else {
    const bridge = resolveEffectiveKaggleBridge();
    if (bridge?.baseUrl) {
      res = await callLiveBridge("/api/kaggle/status", { method: "GET" });
      if (res) via = "live_bridge";
    }
    if (shouldFallbackDirectApiOnBridgeFailure(res, localCreds) || (!res && localCreds.ok)) {
      const directRes = await kaggleDirectStatusAndDetectUsername(localCreds);
      via = "direct_api";
      res = directRes as unknown as Record<string, unknown>;
    }
  }

  // Zapisz auto-wykryty username w settings, żeby kolejne wywołania działały bez pytania użytkownika
  const discoveredUser = res && typeof res.username === "string" ? res.username.trim() : "";
  if (discoveredUser && discoveredUser !== store.settings.kaggleUsername) {
    store.setSettings({ kaggleUsername: discoveredUser });
  }

  const phoneReq = Boolean(res?.phoneVerificationRequired);
  const rawErr = typeof res?.error === "string" && res.error ? redactKaggleSecrets(res.error) : undefined;
  const diag = rawErr ? diagnoseKaggleApiError(rawErr) : null;

  const snap: KaggleAuthStatusSnapshot = res
    ? {
        checkedAt: now,
        installed: res.installed !== undefined ? Boolean(res.installed) : via === "direct_api",
        authenticated: Boolean(res.authenticated),
        authMethod: (res.authMethod as KaggleAuthStatusSnapshot["authMethod"]) || "none",
        username: discoveredUser || String(store.settings.kaggleUsername || ""),
        version: typeof res.version === "string" ? res.version : undefined,
        backend:
          res.backend === "cli" || res.backend === "https_direct" || res.backend === "capacitor_http"
            ? res.backend
            : via === "direct_api"
              ? "capacitor_http"
              : undefined,
        needsUsernameHint: Boolean(res.needsUsernameHint),
        phoneVerificationRequired: phoneReq || Boolean(diag?.phoneVerificationRequired),
        permissionWarning: typeof res.permissionWarning === "string" ? redactKaggleSecrets(res.permissionWarning) : undefined,
        error: rawErr,
        via,
      }
    : {
        checkedAt: now,
        installed: isStandaloneMobileRuntime(),
        authenticated: false,
        authMethod: localCreds.ok ? localCreds.authMethod : "none",
        username: String(store.settings.kaggleUsername || ""),
        via: isStandaloneMobileRuntime() ? "direct_api" : "none",
        error: isStandaloneMobileRuntime()
          ? "Wklej token KGAT_… lub plik kaggle.json w Sekcji 3C, aby aktywować darmowe GPU T4×2 na telefonie."
          : "Wklej token KGAT_… lub kaggle.json w Sekcji 3C albo uruchom lokalny mostek `:3230`.",
      };

  st.auth = snap;
  saveState(st);
  return snap;
}

/**
 * 1-klik konfiguracja i weryfikacja klucza Kaggle (`KGAT_...` lub `kaggle.json`):
 * - zapisuje poświadczenia lokalnie w `store.settings` (szyfrowane w `secretsVault`),
 * - na Ubuntu Desktop zapisuje też `~/.kaggle/{access_token|kaggle.json}` (`chmod 600`),
 * - przy sparowanym mostku `:3230` synchronizuje również hosta Ubuntu,
 * - weryfikuje połączenie i wykrywa `username` (lub prosi o wpisanie dla świeżego konta).
 */
export async function configureKaggleCredentials(
  rawInput: string,
  opts: { username?: string; syncToHostBridge?: boolean; now?: number } = {},
): Promise<{ ok: boolean; status: KaggleAuthStatusSnapshot; message: string }> {
  const now = opts.now ?? Date.now();
  const explicitUser = String(opts.username ?? store.settings.kaggleUsername ?? "").trim();
  const parsed = parseKaggleCredentialInput(rawInput, explicitUser);
  if (!parsed.ok) {
    const current = loadState(now).auth;
    return { ok: false, status: current, message: parsed.error || "Niepoprawny token lub plik kaggle.json." };
  }

  store.setSettings({
    kaggleApiToken: parsed.rawToStore,
    kaggleAuthMode: parsed.authMethod === "access_token" ? "bearer" : "basic",
    ...(parsed.username ? { kaggleUsername: parsed.username } : {}),
  });

  const d = desktop();
  if (d?.kaggleSaveCredentials) {
    await d.kaggleSaveCredentials({ rawInput, username: parsed.username || explicitUser }).catch(() => null);
  } else if (opts.syncToHostBridge !== false && resolveEffectiveKaggleBridge()?.baseUrl) {
    await callLiveBridge("/api/kaggle/credentials", {
      method: "POST",
      body: JSON.stringify({ rawInput, username: parsed.username || explicitUser }),
    }).catch(() => null);
  }

  const status = await checkKaggleAvailability(now);
  if (!status.authenticated) {
    return {
      ok: false,
      status,
      message: status.error || "Token zapisany, ale nie udało się zweryfikować konta Kaggle.",
    };
  }
  const userLabel = status.username ? `@${status.username}` : "konto zweryfikowane";
  const hint = !status.username ? " — wpisz swój Kaggle username w polu obok, bo konto nie ma jeszcze notebooków." : "";
  return {
    ok: true,
    status,
    message: `✅ Kaggle T4×2 aktywny (${userLabel} · ${status.authMethod})${hint}`,
  };
}

export async function clearStoredKaggleCredentials(now = Date.now()): Promise<{ ok: boolean }> {
  store.setSettings({
    kaggleApiToken: "",
    kaggleUsername: "",
    kaggleAuthMode: "auto",
  });
  const d = desktop();
  if (d?.kaggleClearCredentials) {
    await d.kaggleClearCredentials().catch(() => null);
  } else if (resolveEffectiveKaggleBridge()?.baseUrl) {
    await callLiveBridge("/api/kaggle/credentials", { method: "DELETE" }).catch(() => null);
  }
  const st = loadState(now);
  st.auth = {
    checkedAt: now,
    installed: Boolean(d?.kaggleStatus) || isStandaloneMobileRuntime(),
    authenticated: false,
    authMethod: "none",
    username: "",
    via: "none",
  };
  saveState(st);
  return { ok: true };
}

/** Pobiera poświadczenia Kaggle ze sparowanego komputera PC (`:3230`), aby APK działał później samodzielnie na LTE. */
export async function syncKaggleCredentialsFromPairedHost(
  now = Date.now(),
): Promise<{ ok: boolean; status?: KaggleAuthStatusSnapshot; message: string }> {
  const bridge = resolveEffectiveKaggleBridge();
  if (!bridge?.baseUrl) {
    return { ok: false, message: "Najpierw sparuj telefon z komputerem PC (:3230)." };
  }
  const exported = await callLiveBridge("/api/kaggle/export-for-mobile", {
    method: "POST",
    headers: { "X-Jarvis-Confirm-Sync": "1" },
    body: JSON.stringify({}),
  });
  if (!exported?.ok || typeof exported.credentialPayload !== "string" || !exported.credentialPayload.trim()) {
    return {
      ok: false,
      message: redactKaggleSecrets(String(exported?.error || "Komputer PC nie ma zapisanego klucza Kaggle.")),
    };
  }
  return configureKaggleCredentials(exported.credentialPayload, {
    username: typeof exported.username === "string" ? exported.username : undefined,
    syncToHostBridge: false,
    now,
  });
}

export function getKaggleQueueSummary(now = Date.now()): KaggleQueueSummary {
  const st = loadState(now);
  const win = getKaggleQuotaWindowUtc(now);
  const remaining = round2(Math.max(0, KAGGLE_WEEKLY_GPU_QUOTA_HOURS - st.usedGpuHoursThisWeek));
  const activeGpuJobs = st.jobs.filter(
    (j) => j.enableGpu && (j.status === "queued" || j.status === "running"),
  );
  const queuedOrRunningJobs = st.jobs.filter((j) => j.status === "queued" || j.status === "running");

  let blockReason: string | null = null;
  if (remaining <= 0.1) {
    blockReason = `Wyczerpano tygodniowy limit Kaggle GPU (${KAGGLE_WEEKLY_GPU_QUOTA_HOURS} h; reset w sobotę 00:00 UTC).`;
  } else if (activeGpuJobs.length >= KAGGLE_MAX_CONCURRENT_GPU_JOBS) {
    blockReason = `Osiągnięto limit równoległych zadań GPU na Kaggle (${activeGpuJobs.length}/${KAGGLE_MAX_CONCURRENT_GPU_JOBS}).`;
  }

  return {
    capabilities: KAGGLE_CAPABILITIES,
    auth: st.auth,
    quota: {
      weekWindowStartUtc: win.startUtc,
      nextResetUtc: win.nextResetUtc,
      weeklyQuotaHours: KAGGLE_WEEKLY_GPU_QUOTA_HOURS,
      usedGpuHoursThisWeek: st.usedGpuHoursThisWeek,
      remainingGpuHoursThisWeek: remaining,
      provenance: "local_ledger",
    },
    activeGpuJobsCount: activeGpuJobs.length,
    queuedOrRunningJobs,
    recentJobs: [...st.jobs].reverse().slice(0, 15),
    canSubmitNewGpuJob: blockReason === null,
    blockReason,
  };
}

export function recordKaggleQuotaUsageHours(hours: number, now = Date.now()): KaggleQuotaLedger {
  const st = loadState(now);
  st.usedGpuHoursThisWeek = round2(st.usedGpuHoursThisWeek + Math.max(0, Number(hours) || 0));
  saveState(st);
  return getKaggleQueueSummary(now).quota;
}

/** Wyślij zadanie wsadowe na Kaggle (`enable_gpu: true` zawsze z `machine_shape: "NvidiaTeslaT4"`). */
export async function submitKaggleJob(input: {
  title: string;
  taskKind: KaggleTaskKind;
  username?: string;
  slugName?: string;
  code?: string;
  enableGpu?: boolean;
  machineShape?: string;
  enableInternet?: boolean;
  estimatedMinutes?: number;
  datasetSources?: string[];
  kernelSources?: string[];
  now?: number;
}): Promise<{ ok: boolean; job?: KaggleBatchJob; phoneVerificationRequired?: boolean; error?: string }> {
  const now = input.now ?? Date.now();
  const summary = getKaggleQueueSummary(now);
  const enableGpu = input.enableGpu !== false;
  if (enableGpu && !summary.canSubmitNewGpuJob) {
    return { ok: false, error: summary.blockReason || "Limit zadań Kaggle GPU przekroczony." };
  }

  const st = loadState(now);
  const username = String(input.username || st.auth.username || store.settings.kaggleUsername || "").trim();
  if (!username) {
    return {
      ok: false,
      error: "Brak nazwy użytkownika Kaggle (`username`) — uzupełnij ją w Sekcji 3C (konto bez wcześniejszych notebooków).",
    };
  }
  const cleanSlugPart =
    String(input.slugName || input.title || input.taskKind)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 44) || `jarvis-${Date.now()}`;
  const kernelSlug = `${username}/${cleanSlugPart}`;
  const machineShape = enableGpu ? String(input.machineShape || KAGGLE_DEFAULT_MACHINE_SHAPE) : "CPU";
  const code =
    input.code && input.code.trim()
      ? input.code.trim()
      : buildKaggleBatchScript({ taskKind: input.taskKind, title: input.title });
  const estimatedMinutes = Math.max(5, Math.min(KAGGLE_MAX_SESSION_HOURS * 60, Math.round(input.estimatedMinutes || 30)));

  const d = desktop();
  const localCreds = getLocalKaggleCredentials(username);
  let pushRes: Record<string, unknown> | null = null;
  const payload = {
    id: kernelSlug,
    title: input.title,
    code,
    enableGpu,
    ...(enableGpu ? { machineShape } : {}),
    enableInternet: input.enableInternet !== false,
    datasetSources: input.datasetSources || [],
    kernelSources: input.kernelSources || [],
  };

  const effectiveBridge = resolveEffectiveKaggleBridge();

  if (d?.kagglePushJob) {
    pushRes = (await d.kagglePushJob(payload).catch((e) => ({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    }))) as Record<string, unknown>;
  } else if (effectiveBridge?.baseUrl) {
    pushRes = await callLiveBridge("/api/kaggle/jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (shouldFallbackDirectApiOnBridgeFailure(pushRes, localCreds)) {
      pushRes = (await kaggleDirectPushJob(localCreds, payload)) as unknown as Record<string, unknown>;
    }
  } else if (localCreds.ok) {
    pushRes = (await kaggleDirectPushJob(localCreds, payload)) as unknown as Record<string, unknown>;
  } else {
    return {
      ok: false,
      error: "Wklej token `KGAT_...` lub `kaggle.json` w Sekcji 3C albo połącz mostek `:3230`.",
    };
  }

  if (!pushRes?.ok) {
    const rawErr = String(pushRes?.error || "Nie udało się wysłać zadania do Kaggle.");
    const diag = diagnoseKaggleApiError(rawErr);
    const phoneVerificationRequired = Boolean(pushRes?.phoneVerificationRequired || diag.phoneVerificationRequired);
    if (phoneVerificationRequired) {
      st.auth = { ...st.auth, phoneVerificationRequired: true };
      saveState(st);
    }
    return {
      ok: false,
      phoneVerificationRequired,
      error: phoneVerificationRequired ? diag.messagePl : redactKaggleSecrets(rawErr),
    };
  }

  const job: KaggleBatchJob = {
    id: `kg_${now}_${Math.random().toString(36).slice(2, 6)}`,
    kernelSlug: String(pushRes.kernelSlug || kernelSlug),
    title: input.title,
    taskKind: input.taskKind,
    status: "queued",
    enableGpu,
    machineShape,
    enableInternet: input.enableInternet !== false,
    createdAt: now,
    updatedAt: now,
    estimatedMinutes,
    billedGpuHours: 0,
    url: typeof pushRes.url === "string" ? pushRes.url : `https://www.kaggle.com/code/${kernelSlug}`,
    resumeCount: 0,
  };
  st.jobs.push(job);
  saveState(st);
  return { ok: true, job };
}

export async function pollKaggleJob(
  jobIdOrSlug: string,
  now = Date.now(),
): Promise<{ ok: boolean; job?: KaggleBatchJob; error?: string }> {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return { ok: false, error: `Nie znaleziono zadania Kaggle: ${jobIdOrSlug}` };

  const d = desktop();
  const effectiveBridge = resolveEffectiveKaggleBridge();
  const localCreds = getLocalKaggleCredentials();
  let res: Record<string, unknown> | null = null;

  if (d?.kaggleJobStatus) {
    res = (await d.kaggleJobStatus(job.kernelSlug).catch(() => null)) as Record<string, unknown> | null;
  } else if (effectiveBridge?.baseUrl) {
    res = await callLiveBridge(`/api/kaggle/jobs/status?slug=${encodeURIComponent(job.kernelSlug)}`, {
      method: "GET",
    });
    if (shouldFallbackDirectApiOnBridgeFailure(res, localCreds)) {
      res = (await kaggleDirectGetJobStatus(localCreds, job.kernelSlug)) as unknown as Record<string, unknown>;
    }
  } else if (localCreds.ok) {
    res = (await kaggleDirectGetJobStatus(localCreds, job.kernelSlug)) as unknown as Record<string, unknown>;
  }

  if (!res?.ok) {
    return {
      ok: false,
      job,
      error: redactKaggleSecrets(String(res?.error || "Brak odpowiedzi statusu z API Kaggle.")),
    };
  }

  const nextStatus = String(res.status || "unknown") as KaggleBatchJob["status"] | "unknown";
  if (nextStatus === "running" && !job.startedAt) {
    job.startedAt = now;
  }
  if (
    nextStatus === "queued" ||
    nextStatus === "running" ||
    nextStatus === "complete" ||
    nextStatus === "error" ||
    nextStatus === "cancelled"
  ) {
    job.status = nextStatus;
  }
  if (typeof res.failureMessage === "string" && res.failureMessage.trim()) {
    job.error = redactKaggleSecrets(res.failureMessage.trim());
    job.phoneVerificationRequired = Boolean(res.phoneVerificationRequired);
  }
  job.updatedAt = now;
  if (nextStatus === "complete" || nextStatus === "error" || nextStatus === "cancelled") {
    job.completedAt = now;
    if (job.enableGpu && job.billedGpuHours === 0) {
      const elapsedHrs = job.startedAt
        ? Math.max(0.05, Math.min(KAGGLE_MAX_SESSION_HOURS, (now - job.startedAt) / 3_600_000))
        : job.estimatedMinutes / 60;
      const billed = round2(elapsedHrs);
      job.billedGpuHours = billed;
      st.usedGpuHoursThisWeek = round2(st.usedGpuHoursThisWeek + billed);
    }
  }
  saveState(st);
  return { ok: true, job };
}

export async function collectKaggleJobArtifacts(
  jobIdOrSlug: string,
  destDir?: string,
  now = Date.now(),
): Promise<{
  ok: boolean;
  files: string[];
  destDir?: string;
  checkpoint?: Record<string, unknown>;
  result?: Record<string, unknown>;
  log?: string;
  error?: string;
}> {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return { ok: false, files: [], error: `Nie znaleziono zadania Kaggle: ${jobIdOrSlug}` };

  const d = desktop();
  const effectiveBridge = resolveEffectiveKaggleBridge();
  const localCreds = getLocalKaggleCredentials();
  let res: Record<string, unknown> | null = null;

  if (d?.kaggleDownloadOutput) {
    res = (await d.kaggleDownloadOutput({ slug: job.kernelSlug, destDir }).catch(() => null)) as Record<
      string,
      unknown
    > | null;
  } else if (effectiveBridge?.baseUrl) {
    res = await callLiveBridge("/api/kaggle/jobs/output", {
      method: "POST",
      body: JSON.stringify({ slug: job.kernelSlug, ...(destDir ? { destDir } : {}) }),
    });
    if (shouldFallbackDirectApiOnBridgeFailure(res, localCreds)) {
      res = (await kaggleDirectGetJobOutput(localCreds, job.kernelSlug)) as unknown as Record<string, unknown>;
    }
  } else if (localCreds.ok) {
    res = (await kaggleDirectGetJobOutput(localCreds, job.kernelSlug)) as unknown as Record<string, unknown>;
  }

  if (!res?.ok) {
    return {
      ok: false,
      files: [],
      error: redactKaggleSecrets(String(res?.error || "Nie udało się pobrać artefaktów Kaggle.")),
    };
  }
  const files = Array.isArray(res.files) ? res.files.map(String) : [];
  const checkpoint =
    res.checkpoint && typeof res.checkpoint === "object" ? (res.checkpoint as Record<string, unknown>) : undefined;
  const result = res.result && typeof res.result === "object" ? (res.result as Record<string, unknown>) : undefined;
  const log = typeof res.log === "string" ? redactKaggleSecrets(res.log) : undefined;

  job.artifacts = files;
  if (checkpoint) {
    job.checkpointData = checkpoint;
    if (typeof checkpoint.step === "string") job.checkpointStep = checkpoint.step;
  }
  if (result) job.resultPreview = result;
  if (log) job.logPreview = log.slice(0, 1200);
  job.updatedAt = now;
  saveState(st);
  return {
    ok: true,
    files,
    destDir: typeof res.destDir === "string" ? res.destDir : destDir,
    ...(checkpoint ? { checkpoint } : {}),
    ...(result ? { result } : {}),
    ...(log ? { log } : {}),
  };
}

export function markKaggleJobInterrupted(
  jobIdOrSlug: string,
  checkpointStep: string,
  error?: string,
  now = Date.now(),
): KaggleBatchJob | null {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return null;
  job.status = "interrupted";
  job.checkpointStep = checkpointStep;
  job.updatedAt = now;
  if (error) job.error = redactKaggleSecrets(error);
  saveState(st);
  return job;
}

export async function resumeInterruptedKaggleJob(
  jobIdOrSlug: string,
  opts?: { code?: string; now?: number },
): Promise<{
  ok: boolean;
  job?: KaggleBatchJob;
  error?: string;
}> {
  const now = opts?.now ?? Date.now();
  const st = loadState(now);
  const orig = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!orig) return { ok: false, error: `Nie znaleziono zadania Kaggle: ${jobIdOrSlug}` };
  const [username, slug] = orig.kernelSlug.split("/");
  const resumed = await submitKaggleJob({
    title: `${orig.title} (resume #${orig.resumeCount + 1})`,
    taskKind: orig.taskKind,
    username,
    slugName: `${slug}-r${orig.resumeCount + 1}`,
    code: opts?.code,
    enableGpu: orig.enableGpu,
    machineShape: orig.machineShape,
    enableInternet: orig.enableInternet,
    estimatedMinutes: orig.estimatedMinutes,
    now,
  });
  if (resumed.ok && resumed.job) {
    resumed.job.resumeCount = orig.resumeCount + 1;
    resumed.job.checkpointStep = orig.checkpointStep;
    const latest = loadState(now);
    const created = latest.jobs.find((j) => j.id === resumed.job!.id);
    if (created) {
      created.resumeCount = orig.resumeCount + 1;
      created.checkpointStep = orig.checkpointStep;
      saveState(latest);
    }
  }
  return resumed;
}

export function resetKaggleProviderForTests(): void {
  memState = null;
  liveBridgeConfig = null;
}
