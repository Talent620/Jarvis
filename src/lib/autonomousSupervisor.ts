/**
 * JARVIS Autonomous Supervisor — centralny mózg nadzoru autonomii, samonaprawy,
 * doboru silników, oszczędzania CU oraz globalnego STOP / PAUSE.
 *
 * Wymagania architektoniczne:
 *  - Profile SAFE / OPERATOR / AUTONOMOUS (zsynchronizowane z `permissions.ts`, NIGDY nie wyłączają RiskGuard!).
 *  - Globalny przycisk STOP (natychmiastowe zatrzymanie mowy, pilotów, celów i opcjonalnie silników)
 *    oraz PAUSE / WZNÓW.
 *  - Klasyfikator zadań i Smart CU Saver (proste -> 0 CU bez budzenia GPU, kodowanie -> model kodujący,
 *    ciężkie/bez cenzury -> Colab/Modal, LIVE -> najniższe opóźnienie).
 *  - Zapamiętywanie ostatniego sprawnego modelu per typ zadania.
 *  - Wykrywanie zawieszenia/utraty połączenia, ograniczona liczba prób samonaprawy + automatyczny failover.
 *  - Automatyczne zatrzymywanie niepotrzebnych zasobów GPU po bezczynności lub przekroczeniu budżetu.
 *  - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez Unicode property escapes.
 */
import { store } from "./store";
import { desktop } from "./desktop";
import { primaryKey } from "./keys";
import {
  getSupervisorProfile,
  setSupervisorProfile as applyPermissionSupervisorProfile,
  type SupervisorProfile,
} from "./permissions";
import {
  getColabBudgetConfig,
  getColabUsageSummary,
  setColabBudgetConfig,
  subscribeColabTelemetry,
} from "./colabTelemetry";
import {
  repairColabConnectionOneClick,
} from "./colabAutoLauncher";
import {
  getEnginesSnapshot,
  getManagedEngine,
  recordEngineError,
  refreshAllEnginesStatus,
  restartManagedEngine,
  startManagedEngine,
  stopAllManagedEngines,
  stopManagedEngine,
  type ManagedEngineId,
  type ManagedEngineState,
} from "./engineManager";
import { stopSpeaking } from "./voice";
import { abortOmniPilot } from "./omniPilot";
import { stopOmniSentinel } from "./omniSentinel";
import { stopAllGoals } from "./goalControl";
import { isModalServerlessUrl } from "./modalControl";
import { getActiveColabTaskCount } from "./colabAutoLauncher";
import {
  buildKaggleBatchScript,
  getKaggleQueueSummary,
  submitKaggleJob,
  type KaggleBatchJob,
  type KaggleTaskKind,
} from "./kaggleProvider";
import { getGlobalCostLedgerSummary } from "./globalCostLedger";
import { getIntelligenceMeshSnapshot, type MeshProviderId } from "./intelligenceMesh";
import {
  getSessionCoordinatorSnapshot,
  requestSeamlessProviderSwitch,
  triggerEmergencyProviderFailover,
  type EmergencyFailoverResult,
  type SeamlessSwitchResult,
} from "./sessionCoordinator";
import {
  getHostBridgeConfig,
  resolveActiveHostBridge,
  type HostBridgeMode,
  type HostBridgeRouteKind,
} from "./hostBridgeResolver";

export type SupervisorMode = "ACTIVE" | "PAUSED" | "STOPPED";
export type SupervisorTaskKind = "simple" | "coding" | "hard" | "live_voice" | "uncensored";

export interface LastWorkingModelMemory {
  engineId: ManagedEngineId;
  provider: string;
  model: string;
  gpu?: string | null;
  updatedAt: number;
}

export interface SupervisorActionReport {
  id: string;
  at: number;
  kind:
    | "profile"
    | "pause"
    | "resume"
    | "stop"
    | "route"
    | "autostart"
    | "autostop"
    | "repair"
    | "failover";
  engineId?: ManagedEngineId;
  summary: string;
  ok: boolean;
}

export interface SupervisorTaskRoutingDecision {
  taskKind: SupervisorTaskKind;
  recommendedEngine: ManagedEngineId;
  fallbackEngine: ManagedEngineId;
  preferredCloudProvider?: "ollama" | "webllm" | "groq" | "gemini" | "anthropic" | "modal";
  avoidWakingPaidGpu: boolean;
  smartCuSaverActive: boolean;
  reason: string;
}

export interface SupervisorState {
  profile: SupervisorProfile;
  mode: SupervisorMode;
  riskGuardActive: boolean;
  smartCuSaver: boolean;
  autoStopIdleResources: boolean;
  lastWorkingModels: Partial<Record<"general" | "coding" | "hard" | "live_voice", LastWorkingModelMemory>>;
  lastActivityAt: number;
  actions: SupervisorActionReport[];
}

const STORAGE_KEY = "jarvis.supervisor.state.v1";
const MAX_ACTIONS = 60;
const REPAIR_WINDOW_MS = 3 * 60_000;
const MAX_REPAIRS_PER_WINDOW = 2;

interface PersistedSupervisorData {
  autoStopIdleResources?: boolean;
  lastWorkingModels?: SupervisorState["lastWorkingModels"];
}

function loadPersisted(): PersistedSupervisorData {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedSupervisorData;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function savePersisted(data: PersistedSupervisorData): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

const initialPersisted = loadPersisted();

let state: SupervisorState = {
  profile: getSupervisorProfile(),
  mode: "ACTIVE",
  riskGuardActive: true,
  smartCuSaver: Boolean(getColabBudgetConfig().smartCuSaver),
  autoStopIdleResources: initialPersisted.autoStopIdleResources !== false,
  lastWorkingModels: initialPersisted.lastWorkingModels || {},
  lastActivityAt: Date.now(),
  actions: [],
};

const listeners = new Set<(st: SupervisorState) => void>();
const repairHistory = new Map<ManagedEngineId, number[]>();
let watchdogTimer: ReturnType<typeof setInterval> | null = null;

function notify(): void {
  const snap = getSupervisorState();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* ignore */
    }
  }
}

function pushAction(entry: Omit<SupervisorActionReport, "id" | "at">): SupervisorActionReport {
  const rec: SupervisorActionReport = {
    id: `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    ...entry,
  };
  state = {
    ...state,
    actions: [rec, ...state.actions].slice(0, MAX_ACTIONS),
  };
  notify();
  return rec;
}

subscribeColabTelemetry(() => {
  const cfg = getColabBudgetConfig();
  if (Boolean(cfg.smartCuSaver) !== state.smartCuSaver) {
    state = { ...state, smartCuSaver: Boolean(cfg.smartCuSaver) };
    notify();
  }
});

export function getSupervisorState(): SupervisorState {
  return {
    ...state,
    profile: getSupervisorProfile(),
    riskGuardActive: true,
    smartCuSaver: Boolean(getColabBudgetConfig().smartCuSaver),
    lastWorkingModels: { ...state.lastWorkingModels },
    actions: state.actions.map((a) => ({ ...a })),
  };
}

export function subscribeAutonomousSupervisor(fn: (st: SupervisorState) => void): () => void {
  listeners.add(fn);
  fn(getSupervisorState());
  return () => {
    listeners.delete(fn);
  };
}

export function __resetSupervisorForTests(): void {
  stopSupervisorWatchdog();
  repairHistory.clear();
  state = {
    profile: getSupervisorProfile(),
    mode: "ACTIVE",
    riskGuardActive: true,
    smartCuSaver: Boolean(getColabBudgetConfig().smartCuSaver),
    autoStopIdleResources: true,
    lastWorkingModels: {},
    lastActivityAt: Date.now(),
    actions: [],
  };
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  notify();
}

export function markSupervisorActivity(): void {
  state.lastActivityAt = Date.now();
}

/** Zmień profil autonomii (SAFE / OPERATOR / AUTONOMOUS). RiskGuard pozostaje zawsze włączony. */
export function setSupervisorAutonomyProfile(profile: SupervisorProfile): SupervisorProfile {
  applyPermissionSupervisorProfile(profile);
  state = { ...state, profile, riskGuardActive: true };
  pushAction({
    kind: "profile",
    summary: `Zmieniono profil autonomii na ${profile} (RiskGuard aktywny).`,
    ok: true,
  });
  return profile;
}

export function setSmartCuSaverEnabled(enabled: boolean): boolean {
  setColabBudgetConfig({ smartCuSaver: Boolean(enabled) });
  state = { ...state, smartCuSaver: Boolean(enabled) };
  pushAction({
    kind: "route",
    summary: enabled
      ? "Włączono Smart CU Saver — proste pytania idą do 0-CU bez wybudzania GPU."
      : "Wyłączono Smart CU Saver — domyślny routing AI.",
    ok: true,
  });
  return Boolean(enabled);
}

export function setAutoStopIdleResources(enabled: boolean): void {
  state = { ...state, autoStopIdleResources: Boolean(enabled) };
  savePersisted({ autoStopIdleResources: state.autoStopIdleResources, lastWorkingModels: state.lastWorkingModels });
  notify();
}

export function pauseAutonomousSupervisor(reason = "Wstrzymano przez użytkownika."): SupervisorState {
  state = { ...state, mode: "PAUSED" };
  try {
    void import("./missionManager").then((m) => m.missionManager.pauseAll(reason)).catch(() => {});
  } catch {
    /* ignore */
  }
  pushAction({
    kind: "pause",
    summary: `PAUZA autonomii: ${reason}`,
    ok: true,
  });
  return getSupervisorState();
}

export function resumeAutonomousSupervisor(): SupervisorState {
  state = { ...state, mode: "ACTIVE", lastActivityAt: Date.now() };
  pushAction({
    kind: "resume",
    summary: "Wznowiono Autonomous Supervisora.",
    ok: true,
  });
  return getSupervisorState();
}

/**
 * Globalny przycisk STOP: natychmiast przerywa mowę TTS, Omni-Pilot, Strażnika Ekranu,
 * wszystkie aktywne cele autonomiczne oraz (domyślnie) zatrzymuje wszystkie uruchomione silniki.
 */
export async function triggerGlobalEmergencyStop(opts: {
  stopAllEngines?: boolean;
  reason?: string;
} = {}): Promise<SupervisorState> {
  const stopEngines = opts.stopAllEngines !== false;
  state = { ...state, mode: "STOPPED" };

  try { stopSpeaking(); } catch { /* ignore */ }
  try { abortOmniPilot(); } catch { /* ignore */ }
  try { stopOmniSentinel("Globalne zatrzymanie STOP."); } catch { /* ignore */ }
  try { stopAllGoals(); } catch { /* ignore */ }
  try {
    const mod = await import("./missionManager");
    mod.missionManager.stopAll(opts.reason || "Globalny STOP.");
  } catch { /* ignore */ }
  const d = desktop();
  if (d?.pilotAbort) {
    void d.pilotAbort().catch(() => {});
  }
  if (d?.agyStop) {
    void d.agyStop().catch(() => {});
  }

  if (stopEngines) {
    await stopAllManagedEngines().catch(() => []);
  }

  pushAction({
    kind: "stop",
    summary: opts.reason
      || (stopEngines
        ? "AWARYJNY STOP: przerwano strumienie, cele, pilotów i zatrzymano wszystkie silniki."
        : "STOP aktywności: przerwano mowę, cele i operacje pulpitu."),
    ok: true,
  });
  return getSupervisorState();
}

/** Zapamiętaj ostatni sprawny model dla danej roli, aby móc do niego wrócić po restarcie lub awarii. */
export function rememberWorkingModel(
  role: "general" | "coding" | "hard" | "live_voice",
  info: { engineId: ManagedEngineId; provider: string; model: string; gpu?: string | null },
): void {
  const next: SupervisorState["lastWorkingModels"] = {
    ...state.lastWorkingModels,
    [role]: {
      engineId: info.engineId,
      provider: info.provider,
      model: info.model,
      gpu: info.gpu ?? null,
      updatedAt: Date.now(),
    },
  };
  state = { ...state, lastWorkingModels: next };
  savePersisted({ autoStopIdleResources: state.autoStopIdleResources, lastWorkingModels: next });
  notify();
}

export function getLastWorkingModel(role: "general" | "coding" | "hard" | "live_voice"): LastWorkingModelMemory | null {
  return state.lastWorkingModels[role] || null;
}

const CODING_RE =
  /(\b(kod|code|bug|debug|typescript|javascript|python|rust|react|vite|vitest|sql|bash|docker|git|refactor|refaktor|api|endpoint|testy|kompilacj|b[łl][aą]d\s+w\s+kodzie)\b|\.[jt]sx?\b|\.py\b)/i;
const UNCENSORED_RE = /bez\s*cenzury|uncensored|abliterated|bez\s+filtra|18\+/i;
const HARD_RE =
  /architektur|szczeg[oó][lł]ow|przeanalizuj|strategi|wieloetapow|por[oó]wnaj\s+dok[łl]adnie|dlaczego\s+tak|raport|audyt|plan\s+dzia[łl]ania/i;

export function classifySupervisorTask(input: {
  text: string;
  hasImage?: boolean;
  liveVoice?: boolean;
  forceUncensored?: boolean;
}): SupervisorTaskKind {
  if (input.liveVoice) return "live_voice";
  const text = String(input.text || "").trim();
  if (input.forceUncensored || UNCENSORED_RE.test(text)) return "uncensored";
  if (CODING_RE.test(text)) return "coding";
  if (input.hasImage || text.length > 180 || HARD_RE.test(text)) return "hard";
  return "simple";
}

function findEngine(snap: ManagedEngineState[], id: ManagedEngineId): ManagedEngineState | undefined {
  return snap.find((e) => e.id === id);
}

/**
 * Samodzielny dobór najlepszego silnika do zadania z poszanowaniem Smart CU Saver i budżetu Colab/Modal.
 */
export function selectEngineForTask(input: {
  text: string;
  hasImage?: boolean;
  liveVoice?: boolean;
  forceUncensored?: boolean;
}): SupervisorTaskRoutingDecision {
  const s = store.settings;
  const colabSummary = getColabUsageSummary();
  const smartCuSaverActive = Boolean(colabSummary.config.smartCuSaver);
  const taskKind = classifySupervisorTask(input);
  const snap = getEnginesSnapshot();

  const ollamaUp = findEngine(snap, "ollama")?.status === "READY" || Boolean(s.ollamaUrl?.trim());
  const colabReady = findEngine(snap, "colab")?.status === "READY";
  const modalConfigured = isModalServerlessUrl(s.modalUrl) && Boolean(primaryKey("modal"));
  const geminiConfigured = Boolean(primaryKey("gemini"));
  const groqConfigured = Boolean(primaryKey("groq"));
  const claudeConfigured = Boolean(primaryKey("anthropic"));
  const live3230Ready = findEngine(snap, "jarvis-live")?.status === "READY";
  const colabLowCritical = colabSummary.alarmThresholdTriggered === 10 || colabSummary.limits.exceeded;

  // 1) Proste pytania w trybie Smart CU Saver -> 0-CU lokalny / darmowa chmura, NIGDY nie budzi śpiącego GPU
  if (taskKind === "simple" && smartCuSaverActive) {
    if (ollamaUp) {
      return {
        taskKind,
        recommendedEngine: "ollama",
        fallbackEngine: geminiConfigured ? "gemini-live" : "jarvis-live",
        preferredCloudProvider: "ollama",
        avoidWakingPaidGpu: true,
        smartCuSaverActive,
        reason: "Smart CU Saver: proste pytanie kierowane lokalnie do Ollamy (0 CU, bez budzenia GPU).",
      };
    }
    if (groqConfigured || geminiConfigured) {
      return {
        taskKind,
        recommendedEngine: "gemini-live",
        fallbackEngine: "ollama",
        preferredCloudProvider: groqConfigured ? "groq" : "gemini",
        avoidWakingPaidGpu: true,
        smartCuSaverActive,
        reason: `Smart CU Saver: proste pytanie kierowane do darmowej chmury (${groqConfigured ? "Groq" : "Gemini"}) bez zużycia CU/GPU.`,
      };
    }
  }

  // 2) Rozmowa głosowa LIVE -> najniższe opóźnienie wśród zdrowych silników audio
  if (taskKind === "live_voice") {
    if (live3230Ready) {
      return {
        taskKind,
        recommendedEngine: "jarvis-live",
        fallbackEngine: geminiConfigured ? "gemini-live" : "colab",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: "Rozmowa LIVE: aktywny nisko-opóźnieniowy serwer JARVIS Live (:3230).",
      };
    }
    if (geminiConfigured) {
      return {
        taskKind,
        recommendedEngine: "gemini-live",
        fallbackEngine: "jarvis-live",
        preferredCloudProvider: "gemini",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: "Rozmowa LIVE: Gemini Live Native Audio (~250 ms).",
      };
    }
  }

  // 3) Kodowanie -> najlepszy dostępny model kodujący
  if (taskKind === "coding") {
    if (colabReady && !colabLowCritical) {
      return {
        taskKind,
        recommendedEngine: "colab",
        fallbackEngine: modalConfigured ? "modal" : ollamaUp ? "ollama" : "gemini-live",
        preferredCloudProvider: "modal",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: "Zadanie programistyczne: aktywny Colab GPU (niski koszt i duży kontekst).",
      };
    }
    if (modalConfigured) {
      return {
        taskKind,
        recommendedEngine: "modal",
        fallbackEngine: claudeConfigured || geminiConfigured ? "gemini-live" : "ollama",
        preferredCloudProvider: "modal",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: "Zadanie programistyczne: Modal Serverless GPU (Qwen 72B/32B).",
      };
    }
    if (claudeConfigured || geminiConfigured) {
      return {
        taskKind,
        recommendedEngine: "gemini-live",
        fallbackEngine: "ollama",
        preferredCloudProvider: claudeConfigured ? "anthropic" : "gemini",
        avoidWakingPaidGpu: true,
        smartCuSaverActive,
        reason: `Zadanie programistyczne: ${claudeConfigured ? "Claude" : "Gemini"} coding model.`,
      };
    }
    if (ollamaUp) {
      return {
        taskKind,
        recommendedEngine: "ollama",
        fallbackEngine: "forge",
        preferredCloudProvider: "ollama",
        avoidWakingPaidGpu: true,
        smartCuSaverActive,
        reason: "Zadanie programistyczne: lokalna Ollama.",
      };
    }
  }

  // 4) Zadania trudne / bez cenzury -> Colab lub Modal (z poszanowaniem progu krytycznego 10% CU)
  if (taskKind === "hard" || taskKind === "uncensored") {
    if (!colabLowCritical && (colabReady || (!modalConfigured && (hasCredsForColab())))) {
      return {
        taskKind,
        recommendedEngine: "colab",
        fallbackEngine: modalConfigured ? "modal" : "ollama",
        preferredCloudProvider: "modal",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: taskKind === "uncensored"
          ? "Zadanie bez cenzury: Google Colab GPU (Dolphin/Abliterated)."
          : "Złożone zadanie: Google Colab GPU zgodnie z budżetem CU.",
      };
    }
    if (modalConfigured) {
      return {
        taskKind,
        recommendedEngine: "modal",
        fallbackEngine: "ollama",
        preferredCloudProvider: "modal",
        avoidWakingPaidGpu: false,
        smartCuSaverActive,
        reason: colabLowCritical
          ? "Saldo Colab <= 10% lub limit przekroczony — przełączam ciężkie zadanie na Modal Serverless GPU."
          : "Złożone zadanie: Modal Serverless GPU.",
      };
    }
  }

  // 5) Domyślna ścieżka ogólna
  if (colabReady && !colabLowCritical && !smartCuSaverActive) {
    return {
      taskKind,
      recommendedEngine: "colab",
      fallbackEngine: "ollama",
      preferredCloudProvider: "modal",
      avoidWakingPaidGpu: false,
      smartCuSaverActive,
      reason: "Aktywny Google Colab GPU.",
    };
  }
  if (ollamaUp) {
    return {
      taskKind,
      recommendedEngine: "ollama",
      fallbackEngine: "gemini-live",
      preferredCloudProvider: "ollama",
      avoidWakingPaidGpu: smartCuSaverActive,
      smartCuSaverActive,
      reason: "Lokalna Ollama gotowa (0 kosztów).",
    };
  }
  return {
    taskKind,
    recommendedEngine: geminiConfigured ? "gemini-live" : "modal",
    fallbackEngine: "ollama",
    preferredCloudProvider: geminiConfigured ? "gemini" : "modal",
    avoidWakingPaidGpu: smartCuSaverActive,
    smartCuSaverActive,
    reason: "Automatyczny wybór zdrowego silnika z puli dostępnych.",
  };
}

function hasCredsForColab(): boolean {
  const s = store.settings;
  return Boolean(s.colabOAuthRefreshToken?.trim() || s.colabOAuthAccessToken?.trim() || s.modalUrl?.trim());
}

/** Automatyczne uruchomienie wymaganej usługi do roli z poszanowaniem stanu PAUSED / STOPPED. */
export async function ensureEngineForTask(input: {
  text: string;
  hasImage?: boolean;
  liveVoice?: boolean;
  forceUncensored?: boolean;
}): Promise<{ ok: boolean; decision: SupervisorTaskRoutingDecision; error?: string }> {
  const decision = selectEngineForTask(input);
  if (state.mode !== "ACTIVE") {
    return {
      ok: false,
      decision,
      error: `Autonomous Supervisor jest w stanie ${state.mode} — wznowienie wymaga akcji użytkownika.`,
    };
  }
  state.lastActivityAt = Date.now();
  const cur = getManagedEngine(decision.recommendedEngine);
  if (cur.status === "READY" || cur.status === "BUSY") {
    return { ok: true, decision };
  }
  if (decision.avoidWakingPaidGpu && (decision.recommendedEngine === "colab" || decision.recommendedEngine === "modal")) {
    return { ok: true, decision };
  }
  const started = await startManagedEngine(decision.recommendedEngine, { allowFallback: true });
  pushAction({
    kind: started.ok ? "autostart" : "failover",
    engineId: started.fallbackUsed || decision.recommendedEngine,
    summary: started.ok
      ? `Autostart ${decision.recommendedEngine} dla zadania "${decision.taskKind}".`
      : `Autostart ${decision.recommendedEngine} nie powiódł się (${started.message}).`,
    ok: started.ok || Boolean(started.fallbackUsed),
  });
  return { ok: started.ok || Boolean(started.fallbackUsed), decision, error: started.ok ? undefined : started.error };
}

/**
 * Samonaprawa + failover po wykryciu zawieszenia / braku odpowiedzi / utraty połączenia silnika.
 * Ograniczona do MAX_REPAIRS_PER_WINDOW w oknie 3 minut, aby nigdy nie wpaść w pętlę naprawczą.
 */
export async function handleEngineStallOrFailure(
  engineId: ManagedEngineId,
  reason: string,
): Promise<{ repaired: boolean; failoverTo: ManagedEngineId | null; message: string }> {
  const fallback = recordEngineError(engineId, reason, { allowFallback: true });
  if (state.mode !== "ACTIVE") {
    return {
      repaired: false,
      failoverTo: fallback,
      message: `Wykryto awarię ${engineId}, ale Supervisor jest w stanie ${state.mode}.`,
    };
  }

  const now = Date.now();
  const recent = (repairHistory.get(engineId) || []).filter((ts) => now - ts < REPAIR_WINDOW_MS);
  if (recent.length >= MAX_REPAIRS_PER_WINDOW) {
    let failoverTo: ManagedEngineId | null = null;
    if (fallback && fallback !== engineId) {
      const fb = await startManagedEngine(fallback, { allowFallback: false });
      if (fb.ok) failoverTo = fallback;
    }
    const msg = failoverTo
      ? `${engineId} wielokrotnie przestał odpowiadać — przełączono na ${failoverTo}.`
      : `${engineId} przekroczył limit samonapraw (${MAX_REPAIRS_PER_WINDOW}) — brak automatycznego restartu.`;
    pushAction({ kind: "failover", engineId: failoverTo || engineId, summary: msg, ok: Boolean(failoverTo) });
    return { repaired: false, failoverTo, message: msg };
  }

  recent.push(now);
  repairHistory.set(engineId, recent);

  let repaired = false;
  if (engineId === "colab") {
    const rec = await repairColabConnectionOneClick();
    repaired = rec.ok;
    if (repaired) await refreshAllEnginesStatus().catch(() => {});
  } else {
    const res = await restartManagedEngine(engineId);
    repaired = res.ok;
  }

  if (repaired) {
    const msg = `Samonaprawa silnika ${engineId} zakończona powodzeniem (${reason}).`;
    pushAction({ kind: "repair", engineId, summary: msg, ok: true });
    return { repaired: true, failoverTo: null, message: msg };
  }

  let failoverTo: ManagedEngineId | null = null;
  if (fallback && fallback !== engineId) {
    const fb = await startManagedEngine(fallback, { allowFallback: false });
    if (fb.ok) failoverTo = fallback;
  }
  const msg = failoverTo
    ? `Samonaprawa ${engineId} nie powiodła się — automatyczny failover na ${failoverTo}.`
    : `Samonaprawa ${engineId} nie powiodła się i brak zdrowego fallbacku.`;
  pushAction({ kind: "failover", engineId: failoverTo || engineId, summary: msg, ok: Boolean(failoverTo) });
  return { repaired: false, failoverTo, message: msg };
}

/** Cykl nadzorczy: wyłącza bezczynne GPU oraz sprawdza zdrowie aktywnych silników. */
export async function runSupervisorHealthTick(now = Date.now()): Promise<void> {
  if (state.mode !== "ACTIVE") return;
  const colabState = getManagedEngine("colab");
  if (state.autoStopIdleResources && colabState.status === "READY") {
    const idleMin = Number(getColabBudgetConfig().idleShutdownMinutes ?? store.settings.colabIdleStopMinutes ?? 45);
    if (idleMin > 0 && getActiveColabTaskCount() === 0 && now - state.lastActivityAt >= idleMin * 60_000) {
      await stopManagedEngine("colab");
      pushAction({
        kind: "autostop",
        engineId: "colab",
        summary: `Auto-stop bezczynnego GPU Google Colab po ${idleMin} min bez aktywności.`,
        ok: true,
      });
    }
  }
  await refreshAllEnginesStatus(2200).catch(() => {});
}

export function startSupervisorWatchdog(intervalMs = 60_000): () => void {
  if (watchdogTimer !== null) return stopSupervisorWatchdog;
  watchdogTimer = setInterval(() => {
    void runSupervisorHealthTick();
  }, Math.max(15_000, intervalMs));
  return stopSupervisorWatchdog;
}

export function stopSupervisorWatchdog(): void {
  if (watchdogTimer !== null) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

export interface AutonomousSelfDiagnostics {
  checkedAt: number;
  mode: SupervisorMode;
  riskGuardActive: boolean;
  activeProvider: MeshProviderId;
  activeColabTasks: number;
  colabGateBlocked: boolean;
  colabGateReason: string;
  kaggleQuotaRemainingHours: number;
  costMode: string;
  extraPaidUsd: number;
  bridgeMode?: HostBridgeMode;
  bridgeRoute?: HostBridgeRouteKind;
  readyProviders: MeshProviderId[];
  degradedProviders: MeshProviderId[];
  issues: string[];
  summary: string;
}

/** Centralny START Autonomous Supervisora (zachowuje RiskGuard=true). */
export async function startAutonomousSupervisor(): Promise<SupervisorState> {
  state.mode = "ACTIVE";
  state.riskGuardActive = true;
  state.lastActivityAt = Date.now();
  startSupervisorWatchdog();
  await refreshAllEnginesStatus(2500).catch(() => {});
  pushAction({
    kind: "autostart",
    summary: "Uruchomiono centralny Autonomous Supervisor (RiskGuard aktywny).",
    ok: true,
  });
  notify();
  return getSupervisorState();
}

/** Zatrzymuje nadzór (z opcjonalnym bezpiecznym zatrzymaniem bezczynnego GPU chmury). */
export async function stopAutonomousSupervisor(
  opts: { stopCloudGpu?: boolean; force?: boolean; reason?: string } = {},
): Promise<SupervisorState> {
  stopSupervisorWatchdog();
  state.mode = "STOPPED";
  state.riskGuardActive = true;
  stopSpeaking();
  if (opts.stopCloudGpu && (opts.force || getActiveColabTaskCount() === 0)) {
    await stopManagedEngine("colab").catch(() => {});
  }
  pushAction({
    kind: "stop",
    summary: opts.reason ? `Zatrzymano Autonomous Supervisor: ${opts.reason}` : "Zatrzymano Autonomous Supervisor.",
    ok: true,
  });
  notify();
  return getSupervisorState();
}

/** Zbiera pełną autodiagnostykę silników, bramek CU Colab, limitu Kaggle, kosztów i sesji Live. */
export function runAutonomousSelfDiagnostics(now = Date.now()): AutonomousSelfDiagnostics {
  const colabSummary = getColabUsageSummary(store.settings.modalUrl, now);
  const kaggleSnap = getKaggleQueueSummary(now);
  const costSummary = getGlobalCostLedgerSummary(now);
  const mesh = getIntelligenceMeshSnapshot(now);
  const coord = getSessionCoordinatorSnapshot();
  const activeColabTasks = getActiveColabTaskCount();
  const bridgeCfg = getHostBridgeConfig();
  const bridgeMode: HostBridgeMode =
    bridgeCfg.activeRoute === "lan"
      ? "paired-lan"
      : bridgeCfg.activeRoute === "tailscale"
        ? "paired-tailscale"
        : bridgeCfg.activeRoute === "loopback"
          ? "desktop"
          : "standalone-mobile";

  const readyProviders = mesh.providers
    .filter((p) => p.status === "READY" || p.status === "BUSY")
    .map((p) => p.id);
  const degradedProviders = mesh.providers
    .filter((p) => p.status === "ERROR")
    .map((p) => p.id);

  const issues: string[] = [];
  if (!colabSummary.startGate.allowed) {
    issues.push(`Colab Start Gate: ${colabSummary.startGate.reason || "brak znanej stawki CU/h"}`);
  }
  if (kaggleSnap.auth.phoneVerificationRequired) {
    issues.push(
      "Kaggle T4×2 wymaga jednorazowej weryfikacji numeru telefonu (SMS) w https://www.kaggle.com/settings, aby odblokować GPU i Internet.",
    );
  }
  if (degradedProviders.length > 0) {
    issues.push(`Silniki w stanie ERROR: ${degradedProviders.join(", ")}`);
  }
  if (readyProviders.length === 0) {
    issues.push("Brak aktywnego silnika w Intelligence Mesh — wymagany start lub fallback lokalny.");
  }

  return {
    checkedAt: now,
    mode: state.mode,
    riskGuardActive: true,
    activeProvider: coord.activeProvider,
    activeColabTasks,
    colabGateBlocked: !colabSummary.startGate.allowed,
    colabGateReason: colabSummary.startGate.reason || "",
    kaggleQuotaRemainingHours: kaggleSnap.quota.remainingGpuHoursThisWeek,
    costMode: costSummary.mode,
    extraPaidUsd: costSummary.totals.paidApiSpentUsd,
    bridgeMode,
    bridgeRoute: bridgeCfg.activeRoute,
    readyProviders,
    degradedProviders,
    issues,
    summary:
      issues.length === 0
        ? `System zdrowy: ${readyProviders.length} gotowych dostawców, aktywny ${coord.activeProvider}, koszt ekstra $${costSummary.totals.paidApiSpentUsd.toFixed(2)}.`
        : `Wykryto ${issues.length} problem(y): ${issues.join(" | ")}`,
  };
}

/** Samonaprawa Autonomous Supervisora: odświeża trasy mostka (LAN -> Tailscale -> Standalone) i wykonuje failover jeśli aktywny dostawca padł. */
export async function repairAutonomousSystem(): Promise<{
  ok: boolean;
  failoverResult: EmergencyFailoverResult | null;
  diagnostics: AutonomousSelfDiagnostics;
}> {
  state.riskGuardActive = true;
  await resolveActiveHostBridge({ forceProbe: true }).catch(() => null);
  await refreshAllEnginesStatus(2500).catch(() => {});
  const before = runAutonomousSelfDiagnostics();
  let failoverResult: EmergencyFailoverResult | null = null;

  if (state.mode !== "STOPPED" && (before.degradedProviders.includes(before.activeProvider) || before.readyProviders.length === 0)) {
    failoverResult = await triggerEmergencyProviderFailover({
      reason: "autonomous_self_repair",
      failedProvider: before.activeProvider,
    });
  }

  const after = runAutonomousSelfDiagnostics();
  pushAction({
    kind: "repair",
    summary: failoverResult?.ok
      ? `Samonaprawa: przełączono Live z ${failoverResult.fromProvider} na ${failoverResult.toProvider}.`
      : `Samonaprawa zakończona: ${after.summary}`,
    ok: after.readyProviders.length > 0,
  });
  notify();
  return {
    ok: after.readyProviders.length > 0,
    failoverResult,
    diagnostics: after,
  };
}

/** Bezszwowe przełączenie aktywnego dostawcy przez Autonomous Supervisor + SessionCoordinator. */
export async function switchSupervisorProvider(
  targetProvider: MeshProviderId,
  opts: { liveBridgeUrl?: string; liveBridgeToken?: string; waitForTurnBoundary?: boolean } = {},
): Promise<SeamlessSwitchResult> {
  const res = await requestSeamlessProviderSwitch(targetProvider, opts);
  state.lastActivityAt = Date.now();
  pushAction({
    kind: res.ok ? "failover" : "route",
    summary: res.ok
      ? `Przełączono aktywnego dostawcę na ${res.activeProvider}${res.degradationNotice ? ` (${res.degradationNotice})` : ""}.`
      : `Odmowa przełączenia na ${targetProvider}: ${res.error || "nieznany powód"}`,
    ok: res.ok,
  });
  notify();
  return res;
}

/**
 * Zleca ciężkie zadanie wsadowe na darmowe Kaggle T4×2 (32 GB VRAM, 30 h/tydz.),
 * oszczędzając jednostki CU Google Colab oraz płatne kredyty. NIGDY do rozmów Live.
 */
export async function offloadHeavyBatchToKaggle(input: {
  title: string;
  taskKind: KaggleTaskKind;
  prompts?: string[];
  modelId?: string;
  code?: string;
  estimatedMinutes?: number;
  force?: boolean;
}): Promise<{ ok: boolean; job?: KaggleBatchJob; phoneVerificationRequired?: boolean; error?: string }> {
  if (state.mode !== "ACTIVE" && !input.force) {
    return {
      ok: false,
      error: `Autonomous Supervisor jest w stanie ${state.mode} — wznów przed wysłaniem wsadu Kaggle.`,
    };
  }
  state.lastActivityAt = Date.now();
  const code =
    input.code && input.code.trim()
      ? input.code
      : buildKaggleBatchScript({
          taskKind: input.taskKind,
          title: input.title,
          modelId: input.modelId,
          prompts: input.prompts,
        });
  const res = await submitKaggleJob({
    title: input.title,
    taskKind: input.taskKind,
    code,
    enableGpu: true,
    enableInternet: true,
    estimatedMinutes: input.estimatedMinutes ?? 35,
  });
  pushAction({
    kind: res.ok ? "route" : "failover",
    summary: res.ok
      ? `Smart CU Saver: skierowano wsad "${input.title}" na Kaggle T4×2 (${res.job?.kernelSlug || "queued"}, 0 CU Colab).`
      : `Nie udało się skierować wsadu "${input.title}" na Kaggle T4×2: ${res.error || "błąd"}`,
    ok: res.ok,
  });
  notify();
  return res;
}
