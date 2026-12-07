/**
 * JARVIS SessionCoordinator — niezależny od dostawcy koordynator ciągłości sesji,
 * bezszwowego przełączania na granicy tury i awaryjnego przełączenia (failover) bez podwójnego audio.
 *
 * Zachowuje przy każdej zmianie dostawcy (`Modal <-> Colab <-> Gemini <-> Ollama <-> Local`):
 *  - pełną historię rozmowy + automatycznie aktualizowane podsumowanie bieżące (`rollingSummary`),
 *  - aktywny cel (`activeGoal`), zadania w toku (`pendingTasks`), stan narzędzi (`toolState`),
 *  - fakty z pamięci roboczej (`memoryFacts`) i profil uprawnień (`permissionsProfile`),
 *  - wyłączną blokadę wyjścia audio (`activeAudioLock`) zapobiegającą nakładaniu głosów dwóch silników,
 *  - uczciwy komunikat przy utracie możliwości (np. vision / tryb bez cenzury) na słabszym fallbacku.
 *
 * 100% ES2019-safe.
 */
import { getIntelligenceMeshSnapshot, type MeshProviderId } from "./intelligenceMesh";
import { buildBridgeAuthHeaders } from "./hostBridgeResolver";

export type SwitchPhase =
  | "stable"
  | "prewarming"
  | "waiting_turn_boundary"
  | "switching"
  | "emergency_failover";

export interface CoordinatorTurn {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  spokenText?: string;
  interrupted?: boolean;
  providerId?: MeshProviderId;
  createdAt: number;
}

export interface CoordinatorTaskItem {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "done" | "blocked";
}

export interface SessionCapabilitiesSnapshot {
  vision: boolean;
  uncensored: boolean;
  toolCalling: boolean;
  liveVoice: boolean;
  streamingChat: boolean;
}

export interface ProviderHandoffPacket {
  sessionId: string;
  fromProvider: MeshProviderId;
  toProvider: MeshProviderId;
  activeGoal: string;
  rollingSummary: string;
  pendingTasks: CoordinatorTaskItem[];
  toolState: Record<string, unknown>;
  memoryFacts: string[];
  permissionsProfile: string;
  recentTurns: CoordinatorTurn[];
  alreadySpokenPrefix: string;
  degradationNotice: string | null;
  systemPromptAddon: string;
}

export interface SessionCoordinatorSnapshot {
  sessionId: string;
  activeProvider: MeshProviderId;
  pendingTargetProvider: MeshProviderId | null;
  switchPhase: SwitchPhase;
  turns: CoordinatorTurn[];
  rollingSummary: string;
  activeGoal: string;
  pendingTasks: CoordinatorTaskItem[];
  toolState: Record<string, unknown>;
  memoryFacts: string[];
  permissionsProfile: string;
  activeCapabilities: SessionCapabilitiesSnapshot;
  inFlightTurnId: string | null;
  activeAudioLock: { turnId: string; providerId: MeshProviderId } | null;
  lastSwitchNotice: string | null;
  lastSwitchAt: number | null;
  switchHistory: Array<{
    at: number;
    from: MeshProviderId;
    to: MeshProviderId;
    kind: "planned" | "emergency_failover";
    reason: string;
    degradationNotice: string | null;
  }>;
}

interface PendingSwitchCommit {
  targetProvider: MeshProviderId;
  liveBridgeUrl?: string;
  liveBridgeToken?: string;
  resolve: (result: SeamlessSwitchResult) => void;
}

export interface SeamlessSwitchResult {
  ok: boolean;
  committed: boolean;
  deferredToTurnBoundary?: boolean;
  phase: SwitchPhase;
  activeProvider: MeshProviderId;
  degradationNotice: string | null;
  handoffPacket?: ProviderHandoffPacket;
  error?: string;
}

export interface EmergencyFailoverResult {
  ok: boolean;
  fromProvider: MeshProviderId;
  toProvider: MeshProviderId | null;
  preservedSpokenPrefix: string;
  degradationNotice: string | null;
  handoffPacket?: ProviderHandoffPacket;
  error?: string;
}

const MAX_TURNS = 80;
const MAX_SUMMARY_CHARS = 1200;

const listeners = new Set<() => void>();
const spokenSentencesByTurn = new Map<string, string[]>();
const completedAudioTurns = new Set<string>();
let pendingBoundaryCommit: PendingSwitchCommit | null = null;

function resolveCapabilities(providerId: MeshProviderId): SessionCapabilitiesSnapshot {
  const snap = getIntelligenceMeshSnapshot();
  const found = snap.providers.find((p) => p.id === providerId);
  if (!found) {
    return {
      vision: false,
      uncensored: false,
      toolCalling: false,
      liveVoice: providerId !== "kaggle",
      streamingChat: providerId !== "kaggle",
    };
  }
  return {
    vision: found.capabilities.vision,
    uncensored: found.capabilities.uncensored,
    toolCalling: found.capabilities.toolCalling,
    liveVoice: found.capabilities.liveVoice,
    streamingChat: found.capabilities.streamingChat,
  };
}

let state: SessionCoordinatorSnapshot = {
  sessionId: `jarvis_${Date.now()}`,
  activeProvider: "modal",
  pendingTargetProvider: null,
  switchPhase: "stable",
  turns: [],
  rollingSummary: "",
  activeGoal: "",
  pendingTasks: [],
  toolState: {},
  memoryFacts: [],
  permissionsProfile: "OPERATOR",
  activeCapabilities: resolveCapabilities("modal"),
  inFlightTurnId: null,
  activeAudioLock: null,
  lastSwitchNotice: null,
  lastSwitchAt: null,
  switchHistory: [],
};

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeSessionCoordinator(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getSessionCoordinatorSnapshot(): SessionCoordinatorSnapshot {
  return {
    ...state,
    turns: state.turns.map((t) => ({ ...t })),
    pendingTasks: state.pendingTasks.map((t) => ({ ...t })),
    toolState: { ...state.toolState },
    memoryFacts: [...state.memoryFacts],
    activeCapabilities: { ...state.activeCapabilities },
    activeAudioLock: state.activeAudioLock ? { ...state.activeAudioLock } : null,
    switchHistory: [...state.switchHistory],
  };
}

export function updateCoordinatorContext(patch: {
  sessionId?: string;
  activeProvider?: MeshProviderId;
  activeGoal?: string;
  pendingTasks?: CoordinatorTaskItem[];
  toolState?: Record<string, unknown>;
  memoryFacts?: string[];
  permissionsProfile?: string;
}): void {
  if (patch.sessionId && patch.sessionId.trim()) {
    state.sessionId = patch.sessionId.trim();
  }
  if (patch.activeProvider) {
    state.activeProvider = patch.activeProvider;
    state.activeCapabilities = resolveCapabilities(patch.activeProvider);
  }
  if (patch.activeGoal !== undefined) {
    state.activeGoal = String(patch.activeGoal || "");
  }
  if (Array.isArray(patch.pendingTasks)) {
    state.pendingTasks = patch.pendingTasks.map((t) => ({ ...t }));
  }
  if (patch.toolState && typeof patch.toolState === "object") {
    state.toolState = { ...state.toolState, ...patch.toolState };
  }
  if (Array.isArray(patch.memoryFacts)) {
    const merged = new Set<string>(state.memoryFacts);
    for (const f of patch.memoryFacts) {
      const clean = String(f || "").trim();
      if (clean) merged.add(clean);
    }
    state.memoryFacts = Array.from(merged).slice(-40);
  }
  if (patch.permissionsProfile) {
    state.permissionsProfile = String(patch.permissionsProfile);
  }
  notify();
}

function updateRollingSummary(): void {
  if (state.turns.length <= 12) return;
  const older = state.turns.slice(0, state.turns.length - 8);
  const digest = older
    .slice(-8)
    .map((t) => `${t.role === "assistant" ? "JARVIS" : "User"}: ${t.content.slice(0, 120)}`)
    .join(" | ");
  state.rollingSummary = digest.slice(-MAX_SUMMARY_CHARS);
}

/** Rejestruje rozpoczęcie nowej tury rozmowy (zwraca `turnId`). */
export function beginCoordinatorTurn(input: {
  role: "user" | "assistant";
  text: string;
  providerId?: MeshProviderId;
  turnId?: string;
  now?: number;
}): string {
  const now = input.now ?? Date.now();
  const id = input.turnId || `turn_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const providerId = input.providerId || state.activeProvider;
  state.turns.push({
    id,
    role: input.role,
    content: String(input.text || ""),
    providerId,
    createdAt: now,
  });
  if (state.turns.length > MAX_TURNS) {
    state.turns = state.turns.slice(-MAX_TURNS);
  }
  if (input.role === "user") {
    state.inFlightTurnId = id;
    spokenSentencesByTurn.set(id, []);
  }
  updateRollingSummary();
  notify();
  return id;
}

/** Zapamiętuje już wypowiedziane zdanie danej tury, aby failover nigdy go nie powtarzał ani nie dublował. */
export function recordCoordinatorSpokenChunk(turnId: string, sentence: string): void {
  const clean = String(sentence || "").trim();
  if (!turnId || !clean) return;
  const list = spokenSentencesByTurn.get(turnId) || [];
  if (list[list.length - 1] !== clean) {
    list.push(clean);
    spokenSentencesByTurn.set(turnId, list);
  }
}

/** Zwraca wyłączną blokadę audio dla `(turnId, providerId)` — gwarantuje brak podwójnego głosu. */
export function claimAudioOutputLock(turnId: string, providerId: MeshProviderId): boolean {
  if (!turnId || completedAudioTurns.has(turnId)) return false;
  if (state.activeAudioLock && state.activeAudioLock.turnId === turnId && state.activeAudioLock.providerId !== providerId) {
    return false;
  }
  state.activeAudioLock = { turnId, providerId };
  notify();
  return true;
}

export function releaseAudioOutputLock(turnId: string, providerId: MeshProviderId, markTurnComplete = true): void {
  if (state.activeAudioLock && state.activeAudioLock.turnId === turnId && state.activeAudioLock.providerId === providerId) {
    state.activeAudioLock = null;
    if (markTurnComplete) completedAudioTurns.add(turnId);
    notify();
  }
}

function computeCapabilityDegradationNotice(fromId: MeshProviderId, toId: MeshProviderId): string | null {
  const fromCaps = resolveCapabilities(fromId);
  const toCaps = resolveCapabilities(toId);
  const lost: string[] = [];
  if (fromCaps.vision && !toCaps.vision) lost.push("analiza obrazu (vision)");
  if (fromCaps.uncensored && !toCaps.uncensored) lost.push("tryb bez cenzury");
  if (fromCaps.toolCalling && !toCaps.toolCalling) lost.push("wywoływanie narzędzi");
  if (lost.length === 0) return null;
  return `Przełączono na ${toId} — tymczasowo niedostępne: ${lost.join(", ")}. Kontekst sesji został zachowany.`;
}

export function buildProviderHandoffPacket(
  targetProvider: MeshProviderId,
  alreadySpokenPrefix = "",
): ProviderHandoffPacket {
  const degradationNotice = computeCapabilityDegradationNotice(state.activeProvider, targetProvider);
  const lines: string[] = [
    `[PRZEKAZANIE KONTEKSTU SESJI -> ${targetProvider.toUpperCase()}]`,
    state.activeGoal ? `Aktywny cel użytkownika: ${state.activeGoal}` : "",
    state.rollingSummary ? `Podsumowanie dotychczasowej rozmowy: ${state.rollingSummary}` : "",
    state.pendingTasks.length > 0
      ? `Zadania w toku: ${state.pendingTasks.map((t) => `${t.title} [${t.status}]`).join("; ")}`
      : "",
    state.memoryFacts.length > 0
      ? `Zapamiętane ustalenia: ${state.memoryFacts.slice(-8).join(" | ")}`
      : "",
    `Profil uprawnień: ${state.permissionsProfile}`,
    alreadySpokenPrefix
      ? `Użytkownik usłyszał już początek odpowiedzi: "${alreadySpokenPrefix}". Kontynuuj płynnie od miejsca przerwania bez powtarzania tego fragmentu.`
      : "",
    degradationNotice ? `Uwaga o możliwościach silnika: ${degradationNotice}` : "",
  ].filter(Boolean);

  return {
    sessionId: state.sessionId,
    fromProvider: state.activeProvider,
    toProvider: targetProvider,
    activeGoal: state.activeGoal,
    rollingSummary: state.rollingSummary,
    pendingTasks: state.pendingTasks.map((t) => ({ ...t })),
    toolState: { ...state.toolState },
    memoryFacts: [...state.memoryFacts],
    permissionsProfile: state.permissionsProfile,
    recentTurns: state.turns.slice(-12).map((t) => ({ ...t })),
    alreadySpokenPrefix,
    degradationNotice,
    systemPromptAddon: lines.join("\n"),
  };
}

export async function syncSessionToLiveServer(
  liveBaseUrl: string,
  token?: string,
): Promise<{ ok: boolean; importedTurns?: number; error?: string }> {
  const cleanBase = String(liveBaseUrl || "").trim().replace(/\/+$/, "");
  if (!cleanBase) return { ok: false, error: "Brak adresu serwera JARVIS Live (:3230)." };
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 4_000) : null;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...buildBridgeAuthHeaders(token, false),
    };
    const resp = await fetch(`${cleanBase}/api/sessions/import`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        sessionId: state.sessionId,
        title: state.activeGoal || `Sesja JARVIS (${state.activeProvider})`,
        summary: state.rollingSummary,
        activeGoal: state.activeGoal,
        activeProvider: state.activeProvider,
        turns: state.turns.slice(-40).map((t) => ({
          role: t.role === "assistant" ? "assistant" : "user",
          content: t.content,
          spokenText: t.spokenText || t.content,
          interrupted: Boolean(t.interrupted),
          model: t.providerId || state.activeProvider,
        })),
        memoryFacts: state.memoryFacts,
      }),
      signal: ctrl?.signal,
    });
    const data = (await resp.json().catch(() => null)) as { ok?: boolean; importedTurns?: number; error?: string } | null;
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.error || `HTTP ${resp.status}` };
    }
    return { ok: true, importedTurns: data.importedTurns ?? 0 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function commitProviderTransition(
  targetProvider: MeshProviderId,
  kind: "planned" | "emergency_failover",
  reason: string,
  alreadySpokenPrefix = "",
): { packet: ProviderHandoffPacket; degradationNotice: string | null } {
  const fromProvider = state.activeProvider;
  const packet = buildProviderHandoffPacket(targetProvider, alreadySpokenPrefix);
  const now = Date.now();
  state.activeProvider = targetProvider;
  state.activeCapabilities = resolveCapabilities(targetProvider);
  state.pendingTargetProvider = null;
  state.switchPhase = "stable";
  state.activeAudioLock = null;
  state.lastSwitchNotice = packet.degradationNotice;
  state.lastSwitchAt = now;
  state.switchHistory.push({
    at: now,
    from: fromProvider,
    to: targetProvider,
    kind,
    reason,
    degradationNotice: packet.degradationNotice,
  });
  if (state.switchHistory.length > 25) {
    state.switchHistory = state.switchHistory.slice(-25);
  }
  notify();
  return { packet, degradationNotice: packet.degradationNotice };
}

/** Kończy bieżącą turę asystenta i zatwierdza oczekujące bezszwowe przełączenie na granicy tury. */
export function completeCoordinatorTurn(
  turnId: string,
  assistantText: string,
  meta?: { providerId?: MeshProviderId; interrupted?: boolean; spokenText?: string; now?: number },
): void {
  const now = meta?.now ?? Date.now();
  const providerId = meta?.providerId || state.activeProvider;
  const spoken = meta?.spokenText ?? (spokenSentencesByTurn.get(turnId)?.join(" ") || assistantText);

  if (assistantText.trim()) {
    state.turns.push({
      id: `${turnId}_reply`,
      role: "assistant",
      content: assistantText,
      spokenText: spoken,
      interrupted: Boolean(meta?.interrupted),
      providerId,
      createdAt: now,
    });
    if (state.turns.length > MAX_TURNS) {
      state.turns = state.turns.slice(-MAX_TURNS);
    }
  }
  if (state.inFlightTurnId === turnId) {
    state.inFlightTurnId = null;
  }
  releaseAudioOutputLock(turnId, providerId, true);
  updateRollingSummary();

  const pending = pendingBoundaryCommit;
  if (pending && state.switchPhase === "waiting_turn_boundary") {
    pendingBoundaryCommit = null;
    const { packet, degradationNotice } = commitProviderTransition(
      pending.targetProvider,
      "planned",
      "Bezszwowe przełączenie na granicy tury po zakończeniu wypowiedzi",
    );
    if (pending.liveBridgeUrl) {
      void syncSessionToLiveServer(pending.liveBridgeUrl, pending.liveBridgeToken);
    }
    pending.resolve({
      ok: true,
      committed: true,
      phase: "stable",
      activeProvider: pending.targetProvider,
      degradationNotice,
      handoffPacket: packet,
    });
    return;
  }
  notify();
}

/**
 * Planuje płynne przełączenie dostawcy:
 * - odrzuca `kaggle` (`canServeLive=false`),
 * - podgrzewa silnik docelowy równolegle (`prewarmFn`),
 * - jeśli trwa wypowiedź/tura, wstrzymuje zmianę dokładnie do granicy tury (`waiting_turn_boundary`),
 *   zapewniając 0 urwanych zdań i 0 podwójnego audio.
 */
export async function requestSeamlessProviderSwitch(
  targetProvider: MeshProviderId,
  opts: {
    prewarmFn?: () => Promise<{ ok: boolean; error?: string }>;
    waitForTurnBoundary?: boolean;
    liveBridgeUrl?: string;
    liveBridgeToken?: string;
  } = {},
): Promise<SeamlessSwitchResult> {
  if (targetProvider === "kaggle") {
    return {
      ok: false,
      committed: false,
      phase: state.switchPhase,
      activeProvider: state.activeProvider,
      degradationNotice: null,
      error: "Kaggle (`canServeLive=false`) jest dostawcą wsadowym — nie może obsłużyć sesji Live.",
    };
  }
  if (targetProvider === state.activeProvider) {
    const packet = buildProviderHandoffPacket(targetProvider);
    return {
      ok: true,
      committed: true,
      phase: "stable",
      activeProvider: targetProvider,
      degradationNotice: null,
      handoffPacket: packet,
    };
  }

  state.pendingTargetProvider = targetProvider;
  state.switchPhase = "prewarming";
  notify();

  if (typeof opts.prewarmFn === "function") {
    try {
      const warmRes = await opts.prewarmFn();
      if (!warmRes.ok) {
        state.pendingTargetProvider = null;
        state.switchPhase = "stable";
        notify();
        return {
          ok: false,
          committed: false,
          phase: "stable",
          activeProvider: state.activeProvider,
          degradationNotice: null,
          error: warmRes.error || `Nie udało się przygotować silnika ${targetProvider}.`,
        };
      }
    } catch (e) {
      state.pendingTargetProvider = null;
      state.switchPhase = "stable";
      notify();
      return {
        ok: false,
        committed: false,
        phase: "stable",
        activeProvider: state.activeProvider,
        degradationNotice: null,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }

  if (state.inFlightTurnId) {
    state.switchPhase = "waiting_turn_boundary";
    notify();
    if (opts.waitForTurnBoundary) {
      return await new Promise<SeamlessSwitchResult>((resolve) => {
        pendingBoundaryCommit = {
          targetProvider,
          liveBridgeUrl: opts.liveBridgeUrl,
          liveBridgeToken: opts.liveBridgeToken,
          resolve,
        };
      });
    }
    // Tryb deterministyczny: zwraca obietnicę granicy tury, a `completeCoordinatorTurn` zatwierdzi zmianę.
    return await new Promise<SeamlessSwitchResult>((resolve) => {
      pendingBoundaryCommit = {
        targetProvider,
        liveBridgeUrl: opts.liveBridgeUrl,
        liveBridgeToken: opts.liveBridgeToken,
        resolve,
      };
    });
  }

  state.switchPhase = "switching";
  notify();
  const { packet, degradationNotice } = commitProviderTransition(
    targetProvider,
    "planned",
    "Bezszwowe przełączenie między turami",
  );
  if (opts.liveBridgeUrl) {
    await syncSessionToLiveServer(opts.liveBridgeUrl, opts.liveBridgeToken);
  }
  return {
    ok: true,
    committed: true,
    phase: "stable",
    activeProvider: targetProvider,
    degradationNotice,
    handoffPacket: packet,
  };
}

/**
 * Awaryjny failover przy utracie połączenia lub błędzie dostawcy w trakcie tury:
 * - natychmiast zwalnia starą blokadę audio,
 * - zachowuje wypowiedziany prefiks żeby nowy silnik NIE powtarzał słów użytkownika/asystenta,
 * - przełącza się na pierwszy gotowy fallback Live i jawnie sygnalizuje ewentualną degradację możliwości.
 */
export async function triggerEmergencyProviderFailover(opts: {
  reason: string;
  failedProvider?: MeshProviderId;
  candidates?: MeshProviderId[];
  partialSpokenText?: string;
  liveBridgeUrl?: string;
  liveBridgeToken?: string;
}): Promise<EmergencyFailoverResult> {
  const fromProvider = opts.failedProvider || state.activeProvider;
  const activeTurn = state.inFlightTurnId;
  const spokenList = activeTurn ? (spokenSentencesByTurn.get(activeTurn) || []) : [];
  const preservedSpokenPrefix = String(opts.partialSpokenText || spokenList.join(" ")).trim();

  if (activeTurn) {
    if (preservedSpokenPrefix) {
      state.turns.push({
        id: `${activeTurn}_partial`,
        role: "assistant",
        content: `${preservedSpokenPrefix} [przełączono w locie: ${opts.reason}]`,
        spokenText: preservedSpokenPrefix,
        interrupted: true,
        providerId: fromProvider,
        createdAt: Date.now(),
      });
    }
    releaseAudioOutputLock(activeTurn, fromProvider, true);
    state.inFlightTurnId = null;
  }

  state.switchPhase = "emergency_failover";
  notify();

  const mesh = getIntelligenceMeshSnapshot();
  const readySet = new Set(
    mesh.providers
      .filter((p) => p.id !== "kaggle" && p.capabilities.liveVoice && (p.status === "READY" || p.status === "BUSY"))
      .map((p) => p.id),
  );

  const orderedCandidates: MeshProviderId[] = opts.candidates && opts.candidates.length > 0
    ? opts.candidates
    : ["modal", "colab", "gemini", "ollama", "cloud-free", "local-device"];

  const chosen =
    orderedCandidates.find((id) => id !== fromProvider && id !== "kaggle" && readySet.has(id))
    || orderedCandidates.find((id) => id !== fromProvider && id !== "kaggle" && id === "local-device")
    || null;

  if (!chosen) {
    state.switchPhase = "stable";
    notify();
    return {
      ok: false,
      fromProvider,
      toProvider: null,
      preservedSpokenPrefix,
      degradationNotice: null,
      error: `Brak dostępnego silnika zapasowego po awarii ${fromProvider}.`,
    };
  }

  const { packet, degradationNotice } = commitProviderTransition(
    chosen,
    "emergency_failover",
    opts.reason,
    preservedSpokenPrefix,
  );
  if (opts.liveBridgeUrl) {
    await syncSessionToLiveServer(opts.liveBridgeUrl, opts.liveBridgeToken);
  }

  return {
    ok: true,
    fromProvider,
    toProvider: chosen,
    preservedSpokenPrefix,
    degradationNotice,
    handoffPacket: packet,
  };
}

export function resetSessionCoordinatorForTests(): void {
  pendingBoundaryCommit = null;
  spokenSentencesByTurn.clear();
  completedAudioTurns.clear();
  state = {
    sessionId: `jarvis_test_${Date.now()}`,
    activeProvider: "modal",
    pendingTargetProvider: null,
    switchPhase: "stable",
    turns: [],
    rollingSummary: "",
    activeGoal: "",
    pendingTasks: [],
    toolState: {},
    memoryFacts: [],
    permissionsProfile: "OPERATOR",
    activeCapabilities: resolveCapabilities("modal"),
    inFlightTurnId: null,
    activeAudioLock: null,
    lastSwitchNotice: null,
    lastSwitchAt: null,
    switchHistory: [],
  };
}
