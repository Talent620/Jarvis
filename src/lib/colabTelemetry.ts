/**
 * Telemetria, statystyki zużycia Compute Units (CU) oraz limity użytkownika dla Google Colab Pro+ / AI Ultra.
 *
 * - Śledzi historię sesji Colab (GPU, VRAM, model, czas, zużyte CU, zapytania, tokeny, średnie opóźnienie).
 * - Rozdziela saldo dostawcy, ręczną kalibrację i lokalne estymacje; nie zakłada salda konta.
 * - Egzekwuje ustawione przez użytkownika twarde limity (sesyjny / dzienny / miesięczny) z opcją auto-rozłączenia.
 * - Wylicza zapas godzin wyłącznie na podstawie stawki jawnie podanej przez runtime.
 * - ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez Unicode property escapes.
 */
import { loadJson, saveJson } from "./lsJson";
import { desktop } from "./desktop";
import { toast } from "./toast";

const STORAGE_KEY = "jarvis.colab.telemetry.v1";
const DAY_MS = 86_400_000;
const MAX_SESSIONS = 120;

export const COLAB_GPU_RATES_CU_PER_HOUR: Record<string, number> = {};

export type ColabCliSyncState = "synced" | "not_installed" | "not_signed_in" | "error" | "unknown";
export type ColabAlarmLevel = 25 | 15 | 10;

export interface ColabCliUsageParseResult {
  ok: boolean;
  signedIn: boolean;
  authExpired: boolean;
  status: "REAL" | "UNKNOWN";
  balanceCu: number | null;
  burnRateCuPerHour: number | null;
  activeAssignments: number | null;
  error: string;
}

export interface ColabBudgetConfig {
  /** Ręczny, lokalny budżet do ochrony; nie oznacza odczytu salda konta Google. */
  totalPoolCu: number;
  /** Twardy limit na pojedynczą sesję (0 = wyłączony). */
  sessionLimitCu: number;
  /** Twardy limit dzienny CU (0 = wyłączony). */
  dailyLimitCu: number;
  /** Twardy limit miesięczny CU (0 = wyłączony). */
  monthlyLimitCu: number;
  /** Automatycznie odłącz tunel Colab i przełącz na zapasowy/lokalny mózg po osiągnięciu limitu. */
  autoDisconnectOnLimit: boolean;
  /** Etykieta organizacyjna aktywnej puli (np. "Konto 1" .. "Konto 5"). */
  activeAccountLabel: string;
  /** Opcjonalne saldo ręcznie odczytane przez użytkownika lub zaufane źródło zewnętrzne. */
  calibratedBalanceCu?: number;
  calibratedBalanceSource?: "manual";
  /** Wartość allTimeCu w momencie kalibracji salda (od niej odejmujemy nowe zużycie na bieżąco). */
  calibratedSpentBaselineCu?: number;
  /** Timestamp ostatniej kalibracji salda (ms). */
  calibratedAt?: number;
  /** Auto-Idle Guard: po ilu minutach bez rozmów automatycznie zatrzymać serwer Colab (0 = wyłączony). */
  idleShutdownMinutes?: number;
  /** Hybrydowy Smart CU-Saver: proste pytania idą na 0-CU refleks/lokalny, ciężkie i bez cenzury na Colab GPU. */
  smartCuSaver?: boolean;
  /** Rzeczywiste saldo Compute Units odczytane przez oficjalne CLI `colab usage`. */
  cliBalanceCu?: number;
  /** Punkt odniesienia dla alarmów progowych 25% / 15% / 10% salda. */
  cliBaselineCu?: number;
  /** Rzeczywiste zużycie CU/h z `colab usage` (`Usage rate`). */
  cliBurnRateCuPerHour?: number;
  /** Liczba aktywnych runtime'ów / przypisań z `colab usage` (`Active assignments`). */
  cliActiveRuntimes?: number;
  /** Czas ostatniej synchronizacji `colab usage` (epoch ms). */
  cliSyncedAt?: number;
  /** Status synchronizacji CLI. */
  cliSyncState?: ColabCliSyncState;
  /** Ostatni komunikat błędu synchronizacji CLI (bez tokenów). */
  cliLastError?: string;
  /** Próg alarmowy (procent pozostałego salda), przy którym automatycznie zatrzymać Colab GPU (0 = wyłączone). */
  autoStopAtPct?: 0 | 10 | 15 | 25;
  /** Zarejestrowane już progi alarmowe (25 / 15 / 10), resetowane po doładowaniu salda. */
  firedAlarmLevels?: ColabAlarmLevel[];
}

export interface ColabSessionRecord {
  id: string;
  endpoint: string;
  gpu: string;
  vramGb?: number;
  model: string;
  accountLabel: string;
  startedAt: number;
  lastSeenAt: number;
  /** Ostatnio zaraportowane lub oszacowane zużycie CU dla tej sesji (monotoniczne w obrębie sesji). */
  cuSpent: number;
  cuMeasurement?: "measured" | "estimated" | "unknown";
  cuRatePerHour?: number;
  cuLimit?: number;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  latencySumMs: number;
  latencySamples: number;
}

interface ColabTelemetryState {
  version: 1;
  config: ColabBudgetConfig;
  sessions: ColabSessionRecord[];
}

export interface ColabLimitCheck {
  exceeded: boolean;
  warning: boolean;
  reason: string | null;
  sessionPct: number;
  dailyPct: number;
  monthlyPct: number;
  poolPct: number;
}

export interface ColabBreakdownRow {
  key: string;
  cuSpent: number;
  sessions: number;
  calls: number;
  tokens: number;
}

export interface ColabUsageSummary {
  config: ColabBudgetConfig;
  todayCu: number;
  weekCu: number;
  monthCu: number;
  allTimeCu: number;
  remainingPoolCu: number | null;
  /** Czy saldo bazuje na ręcznej/automatycznej synchronizacji z Google Colab. */
  balanceCalibrated: boolean;
  balanceSource: "cli_real" | "manual" | "configured_budget" | "unknown";
  balanceProvenanceLabel: string;
  usageMeasurement: "measured" | "estimated" | "mixed" | "unknown";
  /** Aktualna stawka spalania CU/h dla aktywnego (lub z CLI `colab usage`) GPU. */
  activeRateCuPerHour: number;
  realBurnRateCuPerHour: number | null;
  activeRuntimesCount: number | null;
  predictedExhaustionAt: number | null;
  pctRemaining: number | null;
  alarmThresholdTriggered: ColabAlarmLevel | null;
  cliSyncState: ColabCliSyncState;
  cliSyncedAt: number | null;
  cliLastError: string | null;
  /** Szacowany zapas godzin na aktualnie podłączonym GPU (wyłącznie z rzeczywistej stawki CU/h). */
  activeGpuHoursLeft: number | null;
  activeSession: ColabSessionRecord | null;
  totalSessions: number;
  totalCalls: number;
  totalTokens: number;
  avgLatencyMs: number;
  byGpu: ColabBreakdownRow[];
  byModel: ColabBreakdownRow[];
  byAccount: ColabBreakdownRow[];
  hoursRemaining: { gpu: string; rateCuPerHour: number | null; hours: number | null }[];
  limits: ColabLimitCheck;
  recentSessions: ColabSessionRecord[];
}

const DEFAULT_CONFIG: ColabBudgetConfig = {
  totalPoolCu: 0,
  sessionLimitCu: 10,
  dailyLimitCu: 0,
  monthlyLimitCu: 0,
  autoDisconnectOnLimit: true,
  activeAccountLabel: "Konto 1",
  smartCuSaver: false,
  autoStopAtPct: 0,
};

const listeners = new Set<() => void>();
let memState: ColabTelemetryState | null = null;
let autoSyncTimer: ReturnType<typeof setInterval> | null = null;
let autoSyncInFlight: Promise<boolean> | null = null;
let lowBalanceStopHandler: ((reason: string) => void | Promise<void>) | null = null;

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function round2(n: number): number {
  return Math.round(Math.max(0, Number.isFinite(n) ? n : 0) * 100) / 100;
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

function normalizeAutoStopPct(raw: unknown): 0 | 10 | 15 | 25 {
  const n = Number(raw);
  if (n === 10 || n === 15 || n === 25) return n;
  return 0;
}

function loadState(): ColabTelemetryState {
  const raw = hasLocalStorage()
    ? loadJson<Partial<ColabTelemetryState> | null>(STORAGE_KEY, memState)
    : memState;
  const cfg: Partial<ColabBudgetConfig> = raw?.config && typeof raw.config === "object" ? raw.config : {};
  const sessions = Array.isArray(raw?.sessions)
    ? raw!.sessions.slice(-MAX_SESSIONS).map((session) => ({
        ...session,
        // History has no trusted measurement provenance: old "measured" values came from runtime claims.
        cuMeasurement: (session.cuMeasurement === "unknown" || !(Number(session.cuSpent) > 0) ? "unknown" : "estimated") as ColabSessionRecord["cuMeasurement"],
      }))
    : [];
  const hasCliBal = typeof cfg.cliBalanceCu === "number" && Number.isFinite(cfg.cliBalanceCu) && cfg.cliBalanceCu >= 0;
  return {
    version: 1,
    config: {
      totalPoolCu: Math.max(0, Number(cfg.totalPoolCu ?? DEFAULT_CONFIG.totalPoolCu) || 0),
      sessionLimitCu: Math.max(0, Number(cfg.sessionLimitCu ?? DEFAULT_CONFIG.sessionLimitCu) || 0),
      dailyLimitCu: Math.max(0, Number(cfg.dailyLimitCu ?? DEFAULT_CONFIG.dailyLimitCu) || 0),
      monthlyLimitCu: Math.max(0, Number(cfg.monthlyLimitCu ?? DEFAULT_CONFIG.monthlyLimitCu) || 0),
      autoDisconnectOnLimit: cfg.autoDisconnectOnLimit !== false,
      activeAccountLabel: String(cfg.activeAccountLabel || DEFAULT_CONFIG.activeAccountLabel).trim() || "Konto 1",
      idleShutdownMinutes: Math.max(0, Math.min(180, Number(cfg.idleShutdownMinutes ?? 45) || 0)),
      smartCuSaver: Boolean(cfg.smartCuSaver),
      autoStopAtPct: normalizeAutoStopPct(cfg.autoStopAtPct),
      cliSyncState: (cfg.cliSyncState as ColabCliSyncState) || (hasCliBal ? "synced" : "unknown"),
      ...(cfg.cliSyncedAt ? { cliSyncedAt: Number(cfg.cliSyncedAt) } : {}),
      ...(cfg.cliLastError ? { cliLastError: String(cfg.cliLastError) } : {}),
      ...(hasCliBal ? { cliBalanceCu: round2(cfg.cliBalanceCu!) } : {}),
      ...(typeof cfg.cliBaselineCu === "number" && Number.isFinite(cfg.cliBaselineCu) && cfg.cliBaselineCu > 0
        ? { cliBaselineCu: round2(cfg.cliBaselineCu) }
        : {}),
      ...(typeof cfg.cliBurnRateCuPerHour === "number" && Number.isFinite(cfg.cliBurnRateCuPerHour) && cfg.cliBurnRateCuPerHour >= 0
        ? { cliBurnRateCuPerHour: round2(cfg.cliBurnRateCuPerHour) }
        : {}),
      ...(typeof cfg.cliActiveRuntimes === "number" && Number.isFinite(cfg.cliActiveRuntimes) && cfg.cliActiveRuntimes >= 0
        ? { cliActiveRuntimes: Math.trunc(cfg.cliActiveRuntimes) }
        : {}),
      ...(Array.isArray(cfg.firedAlarmLevels)
        ? {
            firedAlarmLevels: cfg.firedAlarmLevels.filter((x): x is ColabAlarmLevel => x === 25 || x === 15 || x === 10),
          }
        : {}),
      ...(typeof cfg.calibratedBalanceCu === "number" && Number.isFinite(cfg.calibratedBalanceCu) && String(cfg.calibratedBalanceSource || "") !== "provider_api"
        ? {
            calibratedBalanceCu: Math.max(0, round2(cfg.calibratedBalanceCu)),
            calibratedBalanceSource: "manual",
            calibratedSpentBaselineCu: Math.max(0, round2(Number(cfg.calibratedSpentBaselineCu || 0))),
            calibratedAt: Number(cfg.calibratedAt || 0) || undefined,
          }
        : {}),
    },
    sessions,
  };
}

function saveState(st: ColabTelemetryState): void {
  if (st.sessions.length > MAX_SESSIONS) {
    st.sessions = st.sessions.slice(-MAX_SESSIONS);
  }
  memState = {
    version: 1,
    config: { ...st.config },
    sessions: st.sessions.map((s) => ({ ...s })),
  };
  if (hasLocalStorage()) saveJson(STORAGE_KEY, memState);
  notify();
}

export function subscribeColabTelemetry(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getColabBudgetConfig(): ColabBudgetConfig {
  return loadState().config;
}

export function setColabBudgetConfig(patch: Partial<ColabBudgetConfig>): ColabBudgetConfig {
  const st = loadState();
  const clearCalibration = patch.totalPoolCu !== undefined && patch.calibratedBalanceCu === undefined;
  st.config = {
    totalPoolCu: patch.totalPoolCu !== undefined ? Math.max(0, round2(Number(patch.totalPoolCu) || 0)) : st.config.totalPoolCu,
    sessionLimitCu: patch.sessionLimitCu !== undefined ? Math.max(0, round2(Number(patch.sessionLimitCu) || 0)) : st.config.sessionLimitCu,
    dailyLimitCu: patch.dailyLimitCu !== undefined ? Math.max(0, round2(Number(patch.dailyLimitCu) || 0)) : st.config.dailyLimitCu,
    monthlyLimitCu: patch.monthlyLimitCu !== undefined ? Math.max(0, round2(Number(patch.monthlyLimitCu) || 0)) : st.config.monthlyLimitCu,
    autoDisconnectOnLimit: patch.autoDisconnectOnLimit !== undefined ? Boolean(patch.autoDisconnectOnLimit) : st.config.autoDisconnectOnLimit,
    activeAccountLabel:
      patch.activeAccountLabel !== undefined
        ? String(patch.activeAccountLabel || "Konto 1").trim().slice(0, 32) || "Konto 1"
        : st.config.activeAccountLabel,
    idleShutdownMinutes:
      patch.idleShutdownMinutes !== undefined
        ? Math.max(0, Math.min(180, Math.round(Number(patch.idleShutdownMinutes) || 0)))
        : (st.config.idleShutdownMinutes ?? 45),
    smartCuSaver:
      patch.smartCuSaver !== undefined ? Boolean(patch.smartCuSaver) : Boolean(st.config.smartCuSaver),
    autoStopAtPct:
      patch.autoStopAtPct !== undefined ? normalizeAutoStopPct(patch.autoStopAtPct) : (st.config.autoStopAtPct ?? 0),
    cliSyncState: patch.cliSyncState ?? st.config.cliSyncState ?? "unknown",
    ...(patch.cliSyncedAt !== undefined ? { cliSyncedAt: patch.cliSyncedAt } : st.config.cliSyncedAt ? { cliSyncedAt: st.config.cliSyncedAt } : {}),
    ...(patch.cliLastError !== undefined ? { cliLastError: patch.cliLastError } : st.config.cliLastError ? { cliLastError: st.config.cliLastError } : {}),
    ...(patch.cliBalanceCu !== undefined
      ? { cliBalanceCu: Math.max(0, round2(Number(patch.cliBalanceCu) || 0)) }
      : typeof st.config.cliBalanceCu === "number"
        ? { cliBalanceCu: st.config.cliBalanceCu }
        : {}),
    ...(patch.cliBaselineCu !== undefined
      ? { cliBaselineCu: Math.max(0, round2(Number(patch.cliBaselineCu) || 0)) }
      : typeof st.config.cliBaselineCu === "number"
        ? { cliBaselineCu: st.config.cliBaselineCu }
        : {}),
    ...(patch.cliBurnRateCuPerHour !== undefined
      ? { cliBurnRateCuPerHour: Math.max(0, round2(Number(patch.cliBurnRateCuPerHour) || 0)) }
      : typeof st.config.cliBurnRateCuPerHour === "number"
        ? { cliBurnRateCuPerHour: st.config.cliBurnRateCuPerHour }
        : {}),
    ...(patch.cliActiveRuntimes !== undefined
      ? { cliActiveRuntimes: Math.max(0, Math.trunc(Number(patch.cliActiveRuntimes) || 0)) }
      : typeof st.config.cliActiveRuntimes === "number"
        ? { cliActiveRuntimes: st.config.cliActiveRuntimes }
        : {}),
    ...(patch.firedAlarmLevels !== undefined
      ? { firedAlarmLevels: patch.firedAlarmLevels }
      : st.config.firedAlarmLevels
        ? { firedAlarmLevels: st.config.firedAlarmLevels }
        : {}),
    ...(!clearCalibration && typeof st.config.calibratedBalanceCu === "number"
      ? {
          calibratedBalanceCu: st.config.calibratedBalanceCu,
          calibratedBalanceSource: st.config.calibratedBalanceSource,
          calibratedSpentBaselineCu: st.config.calibratedSpentBaselineCu,
          calibratedAt: st.config.calibratedAt,
        }
      : {}),
    ...(patch.calibratedBalanceCu !== undefined
      ? {
          calibratedBalanceCu: Math.max(0, round2(Number(patch.calibratedBalanceCu) || 0)),
          calibratedBalanceSource: patch.calibratedBalanceSource || "manual",
          calibratedSpentBaselineCu:
            patch.calibratedSpentBaselineCu !== undefined
              ? Math.max(0, round2(Number(patch.calibratedSpentBaselineCu) || 0))
              : st.config.calibratedSpentBaselineCu ?? 0,
          calibratedAt: patch.calibratedAt ?? Date.now(),
        }
      : {}),
  };
  saveState(st);
  return st.config;
}

/**
 * Zapisz saldo odczytane przez użytkownika lub zaufane źródło zewnętrzne.
 * Zwykły endpoint notebooka Colab nie jest źródłem salda konta Google.
 */
export function setActualColabBalance(currentBalanceCu: number, now = Date.now()): ColabBudgetConfig {
  const st = loadState();
  const cleanBal = Math.max(0, round2(Number(currentBalanceCu) || 0));
  const currentSpent = round2(st.sessions.reduce((acc, s) => acc + (s.cuMeasurement !== "unknown" ? Number(s.cuSpent) || 0 : 0), 0));
  st.config = {
    ...st.config,
    calibratedBalanceCu: cleanBal,
    calibratedBalanceSource: "manual",
    calibratedSpentBaselineCu: currentSpent,
    calibratedAt: now,
    cliBaselineCu: Math.max(cleanBal, Number(st.config.cliBaselineCu || 0)),
    firedAlarmLevels: [],
  };
  saveState(st);
  return st.config;
}

/** Nie wyprowadzaj stawek z typu GPU: cena CU zależy od planu i bieżących zasad Google. */
export function estimateGpuRateCuPerHour(gpuName?: string, vramGb?: number): number {
  void gpuName;
  void vramGb;
  return 0;
}

function normalizeEndpointKey(endpoint: string): string {
  return String(endpoint || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1(?:\/chat\/completions)?$/i, "")
    .toLowerCase();
}

/**
 * Zapisz / zaktualizuj próbkę zdrowia aktywnej sesji Google Colab (/health).
 * Monotonicznie aktualizuje zużycie CU bez dublowania sesji dla tego samego tunelu.
 */
export function recordColabHealthSample(sample: {
  endpoint: string;
  gpu?: string;
  vramGb?: number;
  model?: string;
  cuSpent?: number;
  cuMeasurement?: "measured" | "estimated" | "unknown";
  cuRatePerHour?: number;
  cuLimit?: number;
  latencyMs?: number;
  now?: number;
}): ColabSessionRecord {
  const st = loadState();
  const now = sample.now ?? Date.now();
  const ep = normalizeEndpointKey(sample.endpoint);
  const existing = [...st.sessions]
    .reverse()
    .find((s) => s.endpoint === ep && now - s.lastSeenAt < 4 * 3600_000);

  if (existing) {
    existing.lastSeenAt = Math.max(existing.lastSeenAt, now);
    if (sample.gpu) existing.gpu = sample.gpu;
    if (typeof sample.vramGb === "number") existing.vramGb = sample.vramGb;
    if (sample.model) existing.model = sample.model;
    if (sample.cuRatePerHour !== undefined && Number.isFinite(sample.cuRatePerHour)) existing.cuRatePerHour = Math.max(0, sample.cuRatePerHour);
    if (typeof sample.cuLimit === "number") existing.cuLimit = sample.cuLimit;
    if (typeof sample.cuSpent === "number" && Number.isFinite(sample.cuSpent)) {
      existing.cuSpent = round2(Math.max(existing.cuSpent, sample.cuSpent));
      existing.cuMeasurement = sample.cuMeasurement || "estimated";
    } else {
      existing.cuMeasurement = existing.cuMeasurement || "unknown";
    }
    if (typeof sample.latencyMs === "number" && sample.latencyMs > 0) {
      existing.latencySumMs += Math.round(sample.latencyMs);
      existing.latencySamples += 1;
    }
    saveState(st);
    return existing;
  }

  const created: ColabSessionRecord = {
    id: `colab_${now}_${Math.random().toString(36).slice(2, 6)}`,
    endpoint: ep,
    gpu: sample.gpu || "Google Colab GPU",
    vramGb: sample.vramGb,
    model: sample.model || "Colab Model",
    accountLabel: st.config.activeAccountLabel || "Konto 1",
    startedAt: now,
    lastSeenAt: now,
    cuSpent: typeof sample.cuSpent === "number" ? round2(sample.cuSpent) : 0,
    cuMeasurement: typeof sample.cuSpent === "number" ? (sample.cuMeasurement || "estimated") : "unknown",
    cuRatePerHour: typeof sample.cuRatePerHour === "number" ? Math.max(0, sample.cuRatePerHour) : undefined,
    cuLimit: sample.cuLimit,
    calls: 0,
    tokensIn: 0,
    tokensOut: 0,
    latencySumMs: typeof sample.latencyMs === "number" && sample.latencyMs > 0 ? Math.round(sample.latencyMs) : 0,
    latencySamples: typeof sample.latencyMs === "number" && sample.latencyMs > 0 ? 1 : 0,
  };
  st.sessions.push(created);
  saveState(st);
  return created;
}

/** Zapisz wykonane zapytanie LLM do aktywnego serwera Google Colab (liczba wywołań, tokeny, czas). */
export function recordColabInferenceCall(call: {
  endpoint: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  now?: number;
}): void {
  const st = loadState();
  const now = call.now ?? Date.now();
  const ep = normalizeEndpointKey(call.endpoint);
  if (!ep) return;
  let target = [...st.sessions].reverse().find((s) => s.endpoint === ep && now - s.lastSeenAt < 4 * 3600_000);
  if (!target) {
    target = {
      id: `colab_${now}_${Math.random().toString(36).slice(2, 6)}`,
      endpoint: ep,
      gpu: "Google Colab GPU",
      model: call.model || "Colab Model",
      accountLabel: st.config.activeAccountLabel || "Konto 1",
      startedAt: now,
      lastSeenAt: now,
      cuSpent: 0,
      cuMeasurement: "unknown",
      calls: 0,
      tokensIn: 0,
      tokensOut: 0,
      latencySumMs: 0,
      latencySamples: 0,
    };
    st.sessions.push(target);
  }
  target.lastSeenAt = Math.max(target.lastSeenAt, now);
  if (call.model) target.model = call.model;
  target.calls += 1;
  target.tokensIn += Math.max(0, Math.round(call.tokensIn || 0));
  target.tokensOut += Math.max(0, Math.round(call.tokensOut || 0));
  if (typeof call.latencyMs === "number" && call.latencyMs > 0) {
    target.latencySumMs += Math.round(call.latencyMs);
    target.latencySamples += 1;
  }
  saveState(st);
}

/** Wyślij zaktualizowany limit CU/czasu/auto-idle bezpośrednio do działającego serwera Colab (jeśli wspiera /api/limits). */
export async function pushLiveColabLimits(opts: {
  baseUrl: string;
  token: string;
  cuLimit?: number;
  sessionMaxMin?: number;
  idleStopMin?: number;
}): Promise<{ ok: boolean; error?: string }> {
  const base = normalizeEndpointKey(opts.baseUrl);
  const tok = String(opts.token || "").trim();
  if (!base || !tok) return { ok: false, error: "Brak aktywnego połączenia z Colab." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(`${base}/api/limits`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tok}`,
        "X-Colab-Token": tok,
      },
      body: JSON.stringify({
        ...(typeof opts.cuLimit === "number" && opts.cuLimit > 0 ? { cu_limit: opts.cuLimit } : {}),
        ...(typeof opts.sessionMaxMin === "number" && opts.sessionMaxMin > 0 ? { session_max_min: opts.sessionMaxMin } : {}),
        ...(typeof opts.idleStopMin === "number" && opts.idleStopMin >= 0 ? { idle_stop_min: opts.idleStopMin } : {}),
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Błąd sieci" };
  } finally {
    clearTimeout(timer);
  }
}

const HEAVY_OR_UNCENSORED_RE =
  /bez cenzury|uncensored|napisz kod|refaktor|architektur|strategi|analiz[aeęy]|wygeneruj|opowiadani|scenariusz|esej|szczeg[oó][lł]ow|dlaczego|por[oó]wnaj/i;

/**
 * Pure: czy w trybie Smart CU-Saver tę prostą wiadomość warto puścić przez darmowy 0-CU refleks
 * (np. Ollama / Groq / Gemini), oszczędzając moc i kredyty Google Colab GPU na ciężkie/kreatywne/bez-cenzury pytania.
 */
export function shouldUseFreeReflexToSaveColabCu(
  text: string,
  opts: { hasImage?: boolean; complex?: boolean; kind?: string; uncensored?: boolean } = {},
): boolean {
  const cfg = getColabBudgetConfig();
  if (!cfg.smartCuSaver) return false;
  if (opts.hasImage || opts.complex || opts.uncensored) return false;
  if (opts.kind && opts.kind !== "simple") return false;
  const clean = String(text || "").trim();
  if (!clean || clean.length > 140) return false;
  if (HEAVY_OR_UNCENSORED_RE.test(clean)) return false;
  return true;
}

/** Zarejestruj funkcję zatrzymującą aktywny runtime GPU Colab przy przekroczeniu progu salda. */
export function registerColabLowBalanceStopHandler(handler: ((reason: string) => void | Promise<void>) | null): void {
  lowBalanceStopHandler = handler;
}

const ANSI_CSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g");

function redactUsageText(raw: string): string {
  return String(raw || "")
    .replace(ANSI_CSI_RE, "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [REDACTED]")
    .replace(/ya29\.[0-9A-Za-z._~+/-]{10,}/g, "ya29.[REDACTED]");
}

/**
 * Pure (ES2019): parsuje wyjście oficjalnego `colab usage` (`google-colab-cli`, GET /tun/m/ccu-info).
 * Obsługuje tekst (`Current balance: ... compute units`, `Usage rate: .../hr`, `Active assignments: N`) oraz JSON.
 */
export function parseColabCliUsageText(rawStdout: string, rawStderr = ""): ColabCliUsageParseResult {
  const cleanOut = redactUsageText(rawStdout).trim();
  const cleanErr = redactUsageText(rawStderr).trim();
  const combined = `${cleanOut}\n${cleanErr}`.trim();
  const authExpired = /not logged in|colab auth login|enter the authorization code|visit this url|no valid default credentials|not authenticated|unauthenticated|\bunauthorized\b|\b401\b|invalid_grant|token.*expired/i.test(
    combined,
  );
  if (authExpired) {
    return {
      ok: false,
      signedIn: false,
      authExpired: true,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: "Google Colab CLI wymaga ponownego logowania (`colab auth login`).",
    };
  }
  if (cleanOut.startsWith("{") && cleanOut.endsWith("}")) {
    try {
      const j = JSON.parse(cleanOut) as Record<string, unknown>;
      const rawBal = j.balance ?? j.current_balance ?? j.currentBalance ?? j.paid_balance ?? j.compute_units ?? j.computeUnits;
      const balNum = typeof rawBal === "number" ? rawBal : Number(rawBal);
      if (Number.isFinite(balNum) && balNum >= 0) {
        const rawRate = j.usage_rate ?? j.usageRate ?? j.burn_rate ?? j.burnRate ?? j.usage_rate_cu_hr;
        const rateNum = rawRate === undefined || rawRate === null ? null : Number(rawRate);
        const rawAct = j.active_assignments ?? j.activeAssignments ?? j.active_runtimes ?? j.activeRuntimes;
        const actNum = rawAct === undefined || rawAct === null ? null : Number(rawAct);
        return {
          ok: true,
          signedIn: true,
          authExpired: false,
          status: "REAL",
          balanceCu: round2(balNum),
          burnRateCuPerHour: rateNum !== null && Number.isFinite(rateNum) && rateNum >= 0 ? round2(rateNum) : null,
          activeAssignments: actNum !== null && Number.isFinite(actNum) && actNum >= 0 ? Math.trunc(actNum) : null,
          error: "",
        };
      }
    } catch {
      /* fallback tekstowy */
    }
  }
  const balMatch = cleanOut.match(
    /(?:current\s+balance|compute\s+units?\s+balance|balance|saldo)\s*:\s*([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:compute\s+units?|cu\b))?/i,
  );
  if (!balMatch) {
    return {
      ok: false,
      signedIn: cleanOut.length > 0 && !/error|failed|exception/i.test(cleanErr),
      authExpired: false,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: (cleanErr || cleanOut || "Nie udało się odczytać salda z `colab usage`.").slice(0, 260),
    };
  }
  const balanceCu = Number(balMatch[1].replace(",", "."));
  if (!Number.isFinite(balanceCu) || balanceCu < 0) {
    return {
      ok: false,
      signedIn: false,
      authExpired: false,
      status: "UNKNOWN",
      balanceCu: null,
      burnRateCuPerHour: null,
      activeAssignments: null,
      error: "Nieprawidłowa wartość salda Compute Units z CLI.",
    };
  }
  const rateMatch = cleanOut.match(
    /(?:usage\s+rate|burn\s+rate|zu[żz]ycie)\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:(?:compute\s+units?|cu)\s*)?\/\s*h(?:r|our)?/i,
  );
  const assignMatch = cleanOut.match(/(?:active\s+assignments?|active\s+runtimes?|active\s+sessions?)\s*:\s*(\d+)/i);
  const burnRateCuPerHour = rateMatch ? Number(rateMatch[1].replace(",", ".")) : null;
  const activeAssignments = assignMatch ? Number(assignMatch[1]) : null;
  return {
    ok: true,
    signedIn: true,
    authExpired: false,
    status: "REAL",
    balanceCu: round2(balanceCu),
    burnRateCuPerHour: burnRateCuPerHour !== null && Number.isFinite(burnRateCuPerHour) && burnRateCuPerHour >= 0 ? round2(burnRateCuPerHour) : null,
    activeAssignments: activeAssignments !== null && Number.isFinite(activeAssignments) && activeAssignments >= 0 ? Math.trunc(activeAssignments) : null,
    error: "",
  };
}

function evaluateLowBalanceAlarms(st: ColabTelemetryState, remainingCu: number | null, now: number): {
  triggeredNow: ColabAlarmLevel | null;
  shouldAutoStop: boolean;
  pctLeft: number | null;
} {
  if (remainingCu === null) return { triggeredNow: null, shouldAutoStop: false, pctLeft: null };
  const hasRealCli = st.config.cliSyncState === "synced" && Number(st.config.cliBaselineCu || 0) > 0;
  const baseline = hasRealCli
    ? Math.max(Number(st.config.cliBaselineCu || 0), Number(st.config.totalPoolCu || 0))
    : Math.max(Number(st.config.calibratedBalanceCu || 0), Number(st.config.totalPoolCu || 0));
  if (!(baseline > 0)) return { triggeredNow: null, shouldAutoStop: false, pctLeft: null };

  const pctLeft = Math.round(Math.max(0, Math.min(100, (remainingCu / baseline) * 100)) * 10) / 10;
  let fired = Array.isArray(st.config.firedAlarmLevels) ? [...st.config.firedAlarmLevels] : [];
  // Jeśli saldo wzrosło po doładowaniu powyżej progu, zresetuj wyższe alarmy.
  fired = fired.filter((lvl) => pctLeft <= lvl + 2);

  let triggeredNow: ColabAlarmLevel | null = null;
  const thresholds: ColabAlarmLevel[] = [10, 15, 25];
  for (const t of thresholds) {
    if (pctLeft <= t && !fired.includes(t)) {
      fired.push(t);
      if (triggeredNow === null) triggeredNow = t;
    }
  }
  st.config.firedAlarmLevels = fired.sort((a, b) => b - a);
  void now;

  const autoPct = normalizeAutoStopPct(st.config.autoStopAtPct);
  const shouldAutoStop = autoPct > 0 && pctLeft <= autoPct;
  return { triggeredNow, shouldAutoStop, pctLeft };
}

/** Zapisz odczytane przez `colab usage` dane salda (bez zmyślania stawek GPU) i oceń alarmy 25%/15%/10%. */
export function applyColabCliUsageSnapshot(snap: {
  ok: boolean;
  installed?: boolean;
  signedIn?: boolean;
  authExpired?: boolean;
  balanceCu?: number | null;
  burnRateCuPerHour?: number | null;
  activeAssignments?: number | null;
  syncedAt?: number;
  error?: string;
}): ColabUsageSummary {
  const st = loadState();
  const now = snap.syncedAt ?? Date.now();
  let alarmJustFired: ColabAlarmLevel | null = null;
  let stopReason: string | null = null;

  if (snap.ok && typeof snap.balanceCu === "number" && Number.isFinite(snap.balanceCu) && snap.balanceCu >= 0) {
    const cleanBal = round2(snap.balanceCu);
    st.config.cliBalanceCu = cleanBal;
    if (!(st.config.cliBaselineCu && st.config.cliBaselineCu > 0) || cleanBal > st.config.cliBaselineCu) {
      st.config.cliBaselineCu = cleanBal;
      st.config.firedAlarmLevels = [];
    }
    if (typeof snap.burnRateCuPerHour === "number" && Number.isFinite(snap.burnRateCuPerHour) && snap.burnRateCuPerHour >= 0) {
      st.config.cliBurnRateCuPerHour = round2(snap.burnRateCuPerHour);
    }
    if (typeof snap.activeAssignments === "number" && Number.isFinite(snap.activeAssignments) && snap.activeAssignments >= 0) {
      st.config.cliActiveRuntimes = Math.trunc(snap.activeAssignments);
    }
    st.config.cliSyncedAt = now;
    st.config.cliSyncState = "synced";
    delete st.config.cliLastError;

    const evalRes = evaluateLowBalanceAlarms(st, cleanBal, now);
    alarmJustFired = evalRes.triggeredNow;
    if (evalRes.shouldAutoStop) {
      stopReason = `Saldo Google Colab spadło do ${cleanBal} CU (${evalRes.pctLeft}% bazy <= próg ${st.config.autoStopAtPct}%). Zatrzymuję GPU.`;
    }
  } else {
    st.config.cliSyncedAt = now;
    if (snap.installed === false) {
      st.config.cliSyncState = "not_installed";
    } else if (snap.authExpired || snap.signedIn === false) {
      st.config.cliSyncState = "not_signed_in";
    } else if (snap.error) {
      st.config.cliSyncState = "error";
    } else {
      st.config.cliSyncState = "unknown";
    }
    st.config.cliLastError = String(snap.error || "Brak odpowiedzi `colab usage`.").slice(0, 240);
  }

  saveState(st);

  if (alarmJustFired !== null) {
    toast(`⚠ Saldo Google Colab <= ${alarmJustFired}% (${st.config.cliBalanceCu ?? "?"} CU).`);
  }
  if (stopReason && lowBalanceStopHandler) {
    toast(`🛑 ${stopReason}`);
    void Promise.resolve(lowBalanceStopHandler(stopReason)).catch(() => {});
  }
  return getColabUsageSummary(undefined, now);
}

/** Odczytaj aktualne saldo konta Google Colab bezpośrednio przez natywny Electron `colab usage`. */
export async function syncColabBalanceFromCli(): Promise<{ ok: boolean; summary: ColabUsageSummary; error?: string }> {
  if (autoSyncInFlight) {
    await autoSyncInFlight;
    return { ok: getColabBudgetConfig().cliSyncState === "synced", summary: getColabUsageSummary() };
  }
  const run = (async (): Promise<boolean> => {
    const d = desktop();
    if (!d?.colabCliUsage) {
      applyColabCliUsageSnapshot({
        ok: false,
        installed: false,
        error: "Odczyt prawdziwego salda `colab usage` wymaga aplikacji desktopowej Electron.",
      });
      return false;
    }
    try {
      const res = await d.colabCliUsage();
      applyColabCliUsageSnapshot(res);
      return Boolean(res?.ok);
    } catch (e) {
      applyColabCliUsageSnapshot({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
  })();

  autoSyncInFlight = run;
  try {
    const ok = await run;
    const summary = getColabUsageSummary();
    return { ok, summary, error: ok ? undefined : summary.cliLastError || undefined };
  } finally {
    autoSyncInFlight = null;
  }
}

export function startColabBalanceAutoSync(intervalMs = 90_000): () => void {
  if (autoSyncTimer !== null) return stopColabBalanceAutoSync;
  void syncColabBalanceFromCli();
  autoSyncTimer = setInterval(() => {
    void syncColabBalanceFromCli();
  }, Math.max(15_000, intervalMs));
  return stopColabBalanceAutoSync;
}

export function stopColabBalanceAutoSync(): void {
  if (autoSyncTimer !== null) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
}

export function clearColabCliSnapshot(): void {
  const st = loadState();
  delete st.config.cliBalanceCu;
  delete st.config.cliBaselineCu;
  delete st.config.cliBurnRateCuPerHour;
  delete st.config.cliActiveRuntimes;
  delete st.config.cliSyncedAt;
  delete st.config.cliLastError;
  delete st.config.firedAlarmLevels;
  st.config.cliSyncState = "unknown";
  saveState(st);
}

export function clearColabTelemetry(): void {
  const st = loadState();
  st.sessions = [];
  delete st.config.cliBalanceCu;
  delete st.config.cliBaselineCu;
  delete st.config.cliBurnRateCuPerHour;
  delete st.config.cliActiveRuntimes;
  delete st.config.cliSyncedAt;
  delete st.config.cliLastError;
  delete st.config.firedAlarmLevels;
  st.config.cliSyncState = "unknown";
  saveState(st);
}

function groupRows(sessions: ColabSessionRecord[], pickKey: (s: ColabSessionRecord) => string): ColabBreakdownRow[] {
  const map = new Map<string, ColabBreakdownRow>();
  for (const s of sessions) {
    const key = pickKey(s) || "Inne";
    const cur = map.get(key) || { key, cuSpent: 0, sessions: 0, calls: 0, tokens: 0 };
    cur.cuSpent = round2(cur.cuSpent + s.cuSpent);
    cur.sessions += 1;
    cur.calls += s.calls;
    cur.tokens += s.tokensIn + s.tokensOut;
    map.set(key, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.cuSpent - a.cuSpent || b.calls - a.calls);
}

/** Zwróć pełne podsumowanie statystyk Colab CU, godzin zapasu per GPU oraz ocenę limitów. */
export function getColabUsageSummary(activeEndpoint?: string, now = Date.now()): ColabUsageSummary {
  const st = loadState();
  const cfg = st.config;
  const sessions = st.sessions;
  const ep = activeEndpoint ? normalizeEndpointKey(activeEndpoint) : "";

  let todayCu = 0;
  let weekCu = 0;
  let monthCu = 0;
  let allTimeCu = 0;
  let totalCalls = 0;
  let totalTokens = 0;
  let latSum = 0;
  let latCount = 0;

  for (const s of sessions) {
    if (s.cuMeasurement !== "unknown") allTimeCu += s.cuSpent;
    totalCalls += s.calls;
    totalTokens += s.tokensIn + s.tokensOut;
    latSum += s.latencySumMs;
    latCount += s.latencySamples;
    const age = now - s.lastSeenAt;
    if (s.cuMeasurement !== "unknown") {
      if (age <= DAY_MS) todayCu += s.cuSpent;
      if (age <= 7 * DAY_MS) weekCu += s.cuSpent;
      if (age <= 30 * DAY_MS) monthCu += s.cuSpent;
    }
  }

  todayCu = round2(todayCu);
  weekCu = round2(weekCu);
  monthCu = round2(monthCu);
  allTimeCu = round2(allTimeCu);

  const activeSession = ep
    ? [...sessions].reverse().find((s) => s.endpoint === ep && now - s.lastSeenAt < 4 * 3600_000) || null
    : [...sessions].reverse().find((s) => now - s.lastSeenAt < 15 * 60_000) || null;

  const hasRealCliBalance = cfg.cliSyncState === "synced" && typeof cfg.cliBalanceCu === "number" && Number.isFinite(cfg.cliBalanceCu);
  const balanceCalibrated = hasRealCliBalance || (typeof cfg.calibratedBalanceCu === "number" && Number.isFinite(cfg.calibratedBalanceCu));
  const balanceSource: ColabUsageSummary["balanceSource"] = hasRealCliBalance
    ? "cli_real"
    : typeof cfg.calibratedBalanceCu === "number" && Number.isFinite(cfg.calibratedBalanceCu)
      ? (cfg.calibratedBalanceSource || "manual")
      : cfg.totalPoolCu > 0
        ? "configured_budget"
        : "unknown";

  const deltaSinceCalib = !hasRealCliBalance && typeof cfg.calibratedBalanceCu === "number"
    ? Math.max(0, round2(allTimeCu - (cfg.calibratedSpentBaselineCu ?? 0)))
    : 0;
  const remainingPoolCu = hasRealCliBalance
    ? round2(cfg.cliBalanceCu!)
    : typeof cfg.calibratedBalanceCu === "number" && Number.isFinite(cfg.calibratedBalanceCu)
      ? round2(Math.max(0, cfg.calibratedBalanceCu - deltaSinceCalib))
      : cfg.totalPoolCu > 0
        ? round2(Math.max(0, cfg.totalPoolCu - allTimeCu))
        : null;

  const balanceProvenanceLabel =
    balanceSource === "cli_real"
      ? "Rzeczywiste (Google Colab CLI)"
      : balanceSource === "manual"
        ? "Ręczna kalibracja"
        : balanceSource === "configured_budget"
          ? "Lokalna estymacja budżetu"
          : "UNKNOWN (brak synchronizacji)";

  const sessionCu = activeSession && activeSession.cuMeasurement !== "unknown" ? activeSession.cuSpent : null;
  const sessionPct = cfg.sessionLimitCu > 0 && sessionCu !== null ? sessionCu / cfg.sessionLimitCu : 0;
  const dailyPct = cfg.dailyLimitCu > 0 ? todayCu / cfg.dailyLimitCu : 0;
  const monthlyPct = cfg.monthlyLimitCu > 0 ? monthCu / cfg.monthlyLimitCu : 0;
  const poolBase = hasRealCliBalance
    ? Math.max(cfg.cliBaselineCu || 0, cfg.totalPoolCu || 0)
    : Math.max(cfg.calibratedBalanceCu || 0, cfg.totalPoolCu || 0);
  const poolPct = poolBase > 0 && remainingPoolCu !== null ? Math.min(1, Math.max(0, (poolBase - remainingPoolCu) / poolBase)) : 0;

  const observed = sessions.filter((s) => s.cuMeasurement !== "unknown");
  const usageMeasurement: ColabUsageSummary["usageMeasurement"] = observed.length === 0
    ? "unknown"
    : observed.length !== sessions.length
      ? "mixed"
      : observed.every((s) => s.cuMeasurement === "measured")
        ? "measured"
        : observed.every((s) => s.cuMeasurement === "estimated") ? "estimated" : "mixed";

  let exceeded = false;
  let warning = false;
  let reason: string | null = null;

  if (cfg.sessionLimitCu > 0 && sessionCu !== null && sessionCu >= cfg.sessionLimitCu) {
    exceeded = true;
    reason = `Osiągnięto limit sesji Colab (${sessionCu}/${cfg.sessionLimitCu} CU).`;
  } else if (cfg.dailyLimitCu > 0 && todayCu >= cfg.dailyLimitCu) {
    exceeded = true;
    reason = `Osiągnięto dzienny limit Colab (${todayCu}/${cfg.dailyLimitCu} CU).`;
  } else if (cfg.monthlyLimitCu > 0 && monthCu >= cfg.monthlyLimitCu) {
    exceeded = true;
    reason = `Osiągnięto miesięczny limit Colab (${monthCu}/${cfg.monthlyLimitCu} CU).`;
  } else if (sessionPct >= 0.8 || dailyPct >= 0.8 || monthlyPct >= 0.8) {
    warning = true;
    reason = "Zbliżasz się do ustawionego limitu zużycia CU w Google Colab (>80%).";
  }

  const cliRate = typeof cfg.cliBurnRateCuPerHour === "number" && cfg.cliBurnRateCuPerHour > 0 ? cfg.cliBurnRateCuPerHour : 0;
  const sessionRate = Number(activeSession?.cuRatePerHour || 0);
  const activeRateCuPerHour = cliRate > 0 ? cliRate : sessionRate;
  const realBurnRateCuPerHour = typeof cfg.cliBurnRateCuPerHour === "number" ? cfg.cliBurnRateCuPerHour : (sessionRate > 0 ? sessionRate : null);
  const activeRuntimesCount =
    typeof cfg.cliActiveRuntimes === "number"
      ? cfg.cliActiveRuntimes
      : activeSession
        ? 1
        : null;

  const activeGpuHoursLeft = activeRateCuPerHour > 0 && remainingPoolCu !== null
    ? Math.round((remainingPoolCu / activeRateCuPerHour) * 10) / 10
    : null;
  const predictedExhaustionAt =
    activeRateCuPerHour > 0 && remainingPoolCu !== null
      ? Math.round(now + (remainingPoolCu / activeRateCuPerHour) * 3_600_000)
      : null;

  const pctRemaining =
    poolBase > 0 && remainingPoolCu !== null
      ? Math.round(Math.max(0, Math.min(100, (remainingPoolCu / poolBase) * 100)) * 10) / 10
      : null;
  let alarmThresholdTriggered: ColabAlarmLevel | null = null;
  if (pctRemaining !== null) {
    if (pctRemaining <= 10) alarmThresholdTriggered = 10;
    else if (pctRemaining <= 15) alarmThresholdTriggered = 15;
    else if (pctRemaining <= 25) alarmThresholdTriggered = 25;
  }

  const hoursRemaining = (["T4", "L4", "A100 40GB", "A100 80GB", "H100"] as const).map((gpu) => {
    const activeGpu = String(activeSession?.gpu || "").toUpperCase();
    const isActive = activeGpu.includes(gpu.replace(" ", "").toUpperCase())
      || (gpu === "A100 40GB" && activeGpu.includes("A100") && !activeGpu.includes("80"))
      || (gpu === "A100 80GB" && activeGpu.includes("A100") && activeGpu.includes("80"));
    const rate = isActive ? activeRateCuPerHour : 0;
    return {
      gpu,
      rateCuPerHour: rate > 0 ? rate : null,
      hours: rate > 0 && remainingPoolCu !== null ? Math.round((remainingPoolCu / rate) * 10) / 10 : null,
    };
  });

  return {
    config: cfg,
    todayCu,
    weekCu,
    monthCu,
    allTimeCu,
    remainingPoolCu,
    balanceCalibrated,
    balanceSource,
    balanceProvenanceLabel,
    usageMeasurement,
    activeRateCuPerHour,
    realBurnRateCuPerHour,
    activeRuntimesCount,
    predictedExhaustionAt,
    pctRemaining,
    alarmThresholdTriggered,
    cliSyncState: cfg.cliSyncState || (hasRealCliBalance ? "synced" : "unknown"),
    cliSyncedAt: cfg.cliSyncedAt ?? null,
    cliLastError: cfg.cliLastError ?? null,
    activeGpuHoursLeft,
    activeSession,
    totalSessions: sessions.length,
    totalCalls,
    totalTokens,
    avgLatencyMs: latCount > 0 ? Math.round(latSum / latCount) : 0,
    byGpu: groupRows(sessions, (s) => s.gpu),
    byModel: groupRows(sessions, (s) => s.model),
    byAccount: groupRows(sessions, (s) => s.accountLabel),
    hoursRemaining,
    limits: { exceeded, warning, reason, sessionPct, dailyPct, monthlyPct, poolPct },
    recentSessions: [...sessions].reverse().slice(0, 12),
  };
}

export interface ColabLiveSnapshot {
  configured: boolean;
  state: "disconnected" | "checking" | "online" | "offline";
  tokensPerSec?: number;
  updatedAt: number;
}

let colabLiveSnap: ColabLiveSnapshot = {
  configured: false,
  state: "disconnected",
  updatedAt: 0,
};

export function setColabLiveSnapshot(snap: Partial<ColabLiveSnapshot>): void {
  colabLiveSnap = {
    configured: snap.configured ?? colabLiveSnap.configured,
    state: snap.state ?? colabLiveSnap.state,
    tokensPerSec: snap.tokensPerSec,
    updatedAt: Date.now(),
  };
}

export function getColabLiveSnapshot(): ColabLiveSnapshot {
  return { ...colabLiveSnap };
}
