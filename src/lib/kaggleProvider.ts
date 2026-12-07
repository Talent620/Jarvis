/**
 * Dostawca darmowych obliczeń GPU w chmurze: Kaggle Kernels (`T4×2` / `P100` wyłączone przez wymuszone `NvidiaTeslaT4`,
 * ~30 h GPU/tydzień z resetem w sobotę 00:00 UTC, maks. 12 h na sesję, ~2 równoległe zadania GPU).
 *
 * ZASADA ARCHITEKTONICZNA:
 *  - Kaggle służy WYŁĄCZNIE do zadań wsadowych / offloadu (benchmarki, embeddingi, budowa indeksów RAG,
 *    analiza dużych dokumentów, testy kodu, fine-tuning LoRA).
 *  - `canServeLive` jest ZAWSZE `false` — nigdy nie kieruj tu interaktywnej rozmowy głosowej Live ani streamingu audio.
 *  - Całkowicie ES2019-safe (brak lookbehind i brak `\p{...}`).
 */
import { desktop } from "./desktop";
import { loadJson, saveJson } from "./lsJson";
import { store } from "./store";
import {
  buildBridgeAuthHeaders,
  getHostBridgeConfig,
  getPreferredLiveBridgeUrl,
} from "./hostBridgeResolver";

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
  estimatedMinutes: number;
  billedGpuHours: number;
  url?: string;
  artifacts?: string[];
  error?: string;
  resumeCount: number;
}

export interface KaggleAuthStatusSnapshot {
  checkedAt: number;
  installed: boolean;
  authenticated: boolean;
  authMethod: "access_token" | "kaggle_json" | "env" | "none" | "unknown";
  username: string;
  version?: string;
  permissionWarning?: string;
  error?: string;
  via: "electron" | "live_bridge" | "none";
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
  const auth: KaggleAuthStatusSnapshot = raw?.auth && typeof raw.auth === "object"
    ? {
        checkedAt: Number(raw.auth.checkedAt || 0),
        installed: Boolean(raw.auth.installed),
        authenticated: Boolean(raw.auth.authenticated),
        authMethod: raw.auth.authMethod || "none",
        username: String(raw.auth.username || ""),
        version: raw.auth.version,
        permissionWarning: raw.auth.permissionWarning,
        error: raw.auth.error,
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
  liveBridgeConfig = bridge && bridge.baseUrl ? { baseUrl: bridge.baseUrl.replace(/\/+$/, ""), token: bridge.token } : null;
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

/** Generuje gotowy skrypt Pythona dla Kaggle z checkpointowaniem postępu co krok do `/kaggle/working/jarvis_checkpoint.json`. */
export function buildKaggleBatchScript(opts: {
  taskKind: KaggleTaskKind;
  title: string;
  modelId?: string;
  prompts?: string[];
  repoUrl?: string;
}): string {
  const safeTitle = JSON.stringify(String(opts.title || "jarvis-batch"));
  const safeKind = JSON.stringify(opts.taskKind);
  const safeModel = JSON.stringify(String(opts.modelId || "Qwen/Qwen2.5-7B-Instruct"));
  const safePrompts = JSON.stringify(Array.isArray(opts.prompts) && opts.prompts.length > 0 ? opts.prompts : ["Test gotowości GPU Kaggle T4x2"]);
  const safeRepo = JSON.stringify(String(opts.repoUrl || ""));

  return [
    "import json, os, time, pathlib, subprocess",
    "WORK = pathlib.Path('/kaggle/working')",
    "WORK.mkdir(parents=True, exist_ok=True)",
    "CKPT = WORK / 'jarvis_checkpoint.json'",
    "RESULT = WORK / 'jarvis_result.json'",
    `META = {'title': ${safeTitle}, 'task_kind': ${safeKind}, 'model': ${safeModel}, 'repo_url': ${safeRepo}}`,
    "def save_ckpt(step, payload):",
    "    CKPT.write_text(json.dumps({'meta': META, 'step': step, 'ts': int(time.time()), 'payload': payload}, ensure_ascii=False, indent=2), encoding='utf-8')",
    "try:",
    "    gpu_out = subprocess.check_output(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'], text=True, stderr=subprocess.DEVNULL).strip()",
    "except Exception:",
    "    gpu_out = 'CPU-only'",
    "save_ckpt('hardware_probed', {'gpu': gpu_out})",
    `PROMPTS = ${safePrompts}`,
    "items = []",
    "for idx, p in enumerate(PROMPTS):",
    "    items.append({'index': idx, 'prompt': p, 'status': 'processed'})",
    "    if idx % 5 == 0:",
    "        save_ckpt(f'item_{idx}', {'done': idx + 1, 'total': len(PROMPTS)})",
    "RESULT.write_text(json.dumps({'ok': True, 'meta': META, 'gpu': gpu_out, 'count': len(items), 'items': items, 'finished_at': int(time.time())}, ensure_ascii=False, indent=2), encoding='utf-8')",
    "save_ckpt('complete', {'count': len(items)})",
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
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Sprawdź dostępność Kaggle CLI oraz tokenu użytkownika (Electron IPC -> mostek `:3230`). */
export async function checkKaggleAvailability(now = Date.now()): Promise<KaggleAuthStatusSnapshot> {
  const st = loadState(now);
  const d = desktop();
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
  } else if (resolveEffectiveKaggleBridge()?.baseUrl) {
    via = "live_bridge";
    res = await callLiveBridge("/api/kaggle/status", { method: "GET" });
  }

  const snap: KaggleAuthStatusSnapshot = res
    ? {
        checkedAt: now,
        installed: Boolean(res.installed),
        authenticated: Boolean(res.authenticated),
        authMethod: (res.authMethod as KaggleAuthStatusSnapshot["authMethod"]) || "none",
        username: String(res.username || ""),
        version: typeof res.version === "string" ? res.version : undefined,
        permissionWarning: typeof res.permissionWarning === "string" ? res.permissionWarning : undefined,
        error: typeof res.error === "string" && res.error ? res.error : undefined,
        via,
      }
    : {
        checkedAt: now,
        installed: false,
        authenticated: false,
        authMethod: "unknown",
        username: "",
        via: "none",
        error: "Mostek Kaggle CLI wymaga Electron desktop lub aktywnego serwera `:3230` (loopback).",
      };

  st.auth = snap;
  saveState(st);
  return snap;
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
}): Promise<{ ok: boolean; job?: KaggleBatchJob; error?: string }> {
  const now = input.now ?? Date.now();
  const summary = getKaggleQueueSummary(now);
  const enableGpu = input.enableGpu !== false;
  if (enableGpu && !summary.canSubmitNewGpuJob) {
    return { ok: false, error: summary.blockReason || "Limit zadań Kaggle GPU przekroczony." };
  }

  const st = loadState(now);
  const username = String(input.username || st.auth.username || "").trim();
  if (!username) {
    return { ok: false, error: "Brak nazwy użytkownika Kaggle (`username`) potrzebnej do utworzenia sluga kernela." };
  }
  const cleanSlugPart = String(input.slugName || input.title || input.taskKind)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44) || `jarvis-${Date.now()}`;
  const kernelSlug = `${username}/${cleanSlugPart}`;
  const machineShape = enableGpu ? String(input.machineShape || KAGGLE_DEFAULT_MACHINE_SHAPE) : "CPU";
  const code = input.code && input.code.trim()
    ? input.code.trim()
    : buildKaggleBatchScript({ taskKind: input.taskKind, title: input.title });
  const estimatedMinutes = Math.max(5, Math.min(KAGGLE_MAX_SESSION_HOURS * 60, Math.round(input.estimatedMinutes || 30)));

  const d = desktop();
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

  if (d?.kagglePushJob) {
    pushRes = (await d.kagglePushJob(payload).catch((e) => ({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    }))) as Record<string, unknown>;
  } else if (liveBridgeConfig?.baseUrl) {
    pushRes = await callLiveBridge("/api/kaggle/jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } else {
    return {
      ok: false,
      error: "Brak połączenia z mostkiem Kaggle CLI (Electron IPC lub `:3230`).",
    };
  }

  if (!pushRes?.ok) {
    return { ok: false, error: String(pushRes?.error || "Nie udało się wysłać zadania do Kaggle.") };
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

export async function pollKaggleJob(jobIdOrSlug: string, now = Date.now()): Promise<{ ok: boolean; job?: KaggleBatchJob; error?: string }> {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return { ok: false, error: `Nie znaleziono zadania Kaggle: ${jobIdOrSlug}` };

  const d = desktop();
  let res: Record<string, unknown> | null = null;
  if (d?.kaggleJobStatus) {
    res = (await d.kaggleJobStatus(job.kernelSlug).catch(() => null)) as Record<string, unknown> | null;
  } else if (liveBridgeConfig?.baseUrl) {
    res = await callLiveBridge(`/api/kaggle/jobs/status?slug=${encodeURIComponent(job.kernelSlug)}`, { method: "GET" });
  }
  if (!res?.ok) {
    return { ok: false, job, error: String(res?.error || "Brak odpowiedzi statusu z Kaggle CLI.") };
  }

  const nextStatus = String(res.status || "unknown") as KaggleBatchJob["status"] | "unknown";
  if (nextStatus === "running" && !job.startedAt) {
    job.startedAt = now;
  }
  if (nextStatus === "queued" || nextStatus === "running" || nextStatus === "complete" || nextStatus === "error" || nextStatus === "cancelled") {
    job.status = nextStatus;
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

export async function collectKaggleJobArtifacts(jobIdOrSlug: string, destDir?: string, now = Date.now()): Promise<{
  ok: boolean;
  files: string[];
  destDir?: string;
  error?: string;
}> {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return { ok: false, files: [], error: `Nie znaleziono zadania Kaggle: ${jobIdOrSlug}` };

  const d = desktop();
  let res: Record<string, unknown> | null = null;
  if (d?.kaggleDownloadOutput) {
    res = (await d.kaggleDownloadOutput({ slug: job.kernelSlug, destDir }).catch(() => null)) as Record<string, unknown> | null;
  } else if (liveBridgeConfig?.baseUrl) {
    res = await callLiveBridge("/api/kaggle/jobs/output", {
      method: "POST",
      body: JSON.stringify({ slug: job.kernelSlug, ...(destDir ? { destDir } : {}) }),
    });
  }
  if (!res?.ok) {
    return { ok: false, files: [], error: String(res?.error || "Nie udało się pobrać artefaktów Kaggle.") };
  }
  const files = Array.isArray(res.files) ? res.files.map(String) : [];
  job.artifacts = files;
  job.updatedAt = now;
  saveState(st);
  return {
    ok: true,
    files,
    destDir: typeof res.destDir === "string" ? res.destDir : destDir,
  };
}

export function markKaggleJobInterrupted(jobIdOrSlug: string, checkpointStep: string, error?: string, now = Date.now()): KaggleBatchJob | null {
  const st = loadState(now);
  const job = st.jobs.find((j) => j.id === jobIdOrSlug || j.kernelSlug === jobIdOrSlug);
  if (!job) return null;
  job.status = "interrupted";
  job.checkpointStep = checkpointStep;
  job.updatedAt = now;
  if (error) job.error = error;
  saveState(st);
  return job;
}

export async function resumeInterruptedKaggleJob(jobIdOrSlug: string, opts?: { code?: string; now?: number }): Promise<{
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
