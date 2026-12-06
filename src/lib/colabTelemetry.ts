/**
 * Telemetria, statystyki zużycia Compute Units (CU) oraz limity użytkownika dla Google Colab Pro+ / AI Ultra.
 *
 * - Śledzi historię sesji Colab (GPU, VRAM, model, czas, zużyte CU, zapytania, tokeny, średnie opóźnienie).
 * - Rozdziela saldo dostawcy, ręczną kalibrację i lokalne estymacje; nie zakłada salda konta.
 * - Egzekwuje ustawione przez użytkownika twarde limity (sesyjny / dzienny / miesięczny) z opcją auto-rozłączenia.
 * - Wylicza zapas godzin wyłącznie na podstawie stawki jawnie podanej przez runtime.
 * - ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { loadJson, saveJson } from "./lsJson";

const STORAGE_KEY = "jarvis.colab.telemetry.v1";
const DAY_MS = 86_400_000;
const MAX_SESSIONS = 120;

export const COLAB_GPU_RATES_CU_PER_HOUR: Record<string, number> = {};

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
  balanceSource: "manual" | "configured_budget" | "unknown";
  usageMeasurement: "measured" | "estimated" | "mixed" | "unknown";
  /** Aktualna stawka spalania CU/h dla aktywnego (lub domyślnego L4) GPU. */
  activeRateCuPerHour: number;
  /** Szacowany zapas godzin na aktualnie podłączonym (lub domyślnym L4) GPU. */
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
};

const listeners = new Set<() => void>();
let memState: ColabTelemetryState | null = null;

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

export function clearColabTelemetry(): void {
  const st = loadState();
  st.sessions = [];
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

  const balanceCalibrated = typeof cfg.calibratedBalanceCu === "number" && Number.isFinite(cfg.calibratedBalanceCu);
  const balanceSource: ColabUsageSummary["balanceSource"] = balanceCalibrated
    ? (cfg.calibratedBalanceSource || "manual")
    : cfg.totalPoolCu > 0 ? "configured_budget" : "unknown";
  const deltaSinceCalib = balanceCalibrated ? Math.max(0, round2(allTimeCu - (cfg.calibratedSpentBaselineCu ?? 0))) : 0;
  const remainingPoolCu = balanceCalibrated
    ? round2(Math.max(0, (cfg.calibratedBalanceCu ?? 0) - deltaSinceCalib))
    : cfg.totalPoolCu > 0
      ? round2(Math.max(0, cfg.totalPoolCu - allTimeCu))
      : null;

  const sessionCu = activeSession && activeSession.cuMeasurement !== "unknown" ? activeSession.cuSpent : null;
  const sessionPct = cfg.sessionLimitCu > 0 && sessionCu !== null ? sessionCu / cfg.sessionLimitCu : 0;
  const dailyPct = cfg.dailyLimitCu > 0 ? todayCu / cfg.dailyLimitCu : 0;
  const monthlyPct = cfg.monthlyLimitCu > 0 ? monthCu / cfg.monthlyLimitCu : 0;
  const poolPct = cfg.totalPoolCu > 0 && remainingPoolCu !== null ? Math.min(1, Math.max(0, (cfg.totalPoolCu - remainingPoolCu) / cfg.totalPoolCu)) : 0;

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

  const activeRateCuPerHour = Number(activeSession?.cuRatePerHour || 0);
  const activeGpuHoursLeft = activeRateCuPerHour > 0 && remainingPoolCu !== null
    ? Math.round((remainingPoolCu / activeRateCuPerHour) * 10) / 10
    : null;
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
    usageMeasurement,
    activeRateCuPerHour,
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
