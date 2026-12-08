/**
 * JARVIS Task Checkpoint Ledger & Resumable Continuity (v5.4.0)
 *
 * Rozdziela zwykłą pamięć konwersacyjną od trwałego stanu wykonania zadań:
 *  - Zapisuje punkty kontrolne (`TaskExecutionCheckpoint`) z deterministycznym `argsHash`,
 *    `idempotencyKey` i sumą integralności + kopią atomową `.bak`.
 *  - Chroni narzędzia o nieodwracalnych skutkach ubocznych (`gmail_send`, `send_sms`, `make_call`,
 *    `desktop_power`, `clear_tally` itd.) przed podwójnym wykonaniem po restarcie lub wznowieniu.
 *  - Obsługuje intencję „JARVIS, kontynuujemy wczorajszą pracę” — buduje zwięzłe wprowadzenie
 *    z niedokończonych checkpointów, celów z IndexedDB i ostatnich wątków czatu.
 *
 * 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { loadGoals, type GoalRecord } from "./goalState";
import { riskOf } from "./permissions";

export type TaskCheckpointStatus =
  | "planned"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "skipped_idempotent";

export interface TaskExecutionCheckpoint {
  taskId: string;
  conversationId: string;
  objective: string;
  stepIndex: number;
  toolName: string;
  toolCallId: string;
  argsHash: string;
  idempotencyKey: string;
  status: TaskCheckpointStatus;
  resultSummary: string;
  verified: boolean;
  pendingApproval?: boolean;
  nextStep?: string;
  updatedAt: number;
  integrityHash: string;
  fromRestoredStorage?: boolean;
}

export interface PersistedTaskLedger {
  version: 1;
  activeTaskId: string;
  activeConversationId: string;
  lastObjective: string;
  checkpoints: TaskExecutionCheckpoint[];
  updatedAt: number;
  integrityHash: string;
}

export interface IdempotencyCheckResult {
  skip: boolean;
  reason?: string;
  existing?: TaskExecutionCheckpoint;
}

const LEDGER_STORAGE_KEY = "jarvis.taskCheckpointLedger.v1";
const LEDGER_BACKUP_KEY = "jarvis.taskCheckpointLedger.v1.bak";
const MAX_CHECKPOINTS = 120;
const SIDE_EFFECT_DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;

const ALWAYS_IDEMPOTENT_OUTBOUND_TOOLS = new Set<string>([
  "gmail_send",
  "gmail_reply",
  "send_test_email",
  "send_offers_all",
  "salesos_email",
  "salesos_flush_emails",
  "send_sms",
  "text_contact",
  "make_call",
  "call_contact",
  "clear_tally",
  "desktop_power",
]);

const TASK_SCOPED_IDEMPOTENT_TOOLS = new Set<string>([
  "system_files_write",
  "system_git",
  "system_docker",
  "run_automation",
  "gcal_add",
]);

let memLedger: PersistedTaskLedger | null = null;
let loadedFromStorageOnce = false;

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

/** Deterministyczny skrót FNV-1a (bez zależności od WebCrypto async) do stabilnego klucza idempotencji i integralności. */
export function fnv1aHex(raw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  const s = String(raw || "");
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${p1}${p2}`;
}

function stableSortValue(val: unknown): unknown {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map(stableSortValue);
  const rec = val as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === "forceRepeat" || k === "idempotencyKey" || k === "taskId" || k === "conversationId") continue;
    out[k] = stableSortValue(rec[k]);
  }
  return out;
}

export function hashToolArgs(input: unknown): string {
  try {
    return fnv1aHex(JSON.stringify(stableSortValue(input ?? {})));
  } catch {
    return fnv1aHex(String(input ?? ""));
  }
}

export function computeCheckpointIntegrity(cp: Omit<TaskExecutionCheckpoint, "integrityHash" | "fromRestoredStorage">): string {
  const payload = [
    cp.taskId,
    cp.conversationId,
    cp.objective,
    String(cp.stepIndex),
    cp.toolName,
    cp.toolCallId,
    cp.argsHash,
    cp.idempotencyKey,
    cp.status,
    cp.resultSummary,
    cp.verified ? "1" : "0",
    String(cp.updatedAt),
  ].join("|");
  return fnv1aHex(payload);
}

function computeLedgerIntegrity(ledger: Omit<PersistedTaskLedger, "integrityHash">): string {
  const cpDigest = ledger.checkpoints.map((c) => c.integrityHash).join(",");
  return fnv1aHex(`${ledger.version}|${ledger.activeTaskId}|${ledger.activeConversationId}|${ledger.lastObjective}|${ledger.updatedAt}|${cpDigest}`);
}

function makeEmptyLedger(): PersistedTaskLedger {
  const base: Omit<PersistedTaskLedger, "integrityHash"> = {
    version: 1,
    activeTaskId: "",
    activeConversationId: "",
    lastObjective: "",
    checkpoints: [],
    updatedAt: 0,
  };
  return { ...base, integrityHash: computeLedgerIntegrity(base) };
}

function tryParseVerifiedLedger(rawJson: string | null, markRestored: boolean): PersistedTaskLedger | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<PersistedTaskLedger> | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.checkpoints)) return null;
    const validCheckpoints: TaskExecutionCheckpoint[] = [];
    for (const item of parsed.checkpoints) {
      if (!item || typeof item !== "object") continue;
      const expectedHash = computeCheckpointIntegrity({
        taskId: String(item.taskId || ""),
        conversationId: String(item.conversationId || ""),
        objective: String(item.objective || ""),
        stepIndex: Number(item.stepIndex || 0),
        toolName: String(item.toolName || ""),
        toolCallId: String(item.toolCallId || ""),
        argsHash: String(item.argsHash || ""),
        idempotencyKey: String(item.idempotencyKey || ""),
        status: (item.status as TaskCheckpointStatus) || "planned",
        resultSummary: String(item.resultSummary || ""),
        verified: Boolean(item.verified),
        pendingApproval: item.pendingApproval,
        nextStep: item.nextStep,
        updatedAt: Number(item.updatedAt || 0),
      });
      if (item.integrityHash === expectedHash) {
        validCheckpoints.push({
          ...item,
          fromRestoredStorage: markRestored ? true : Boolean(item.fromRestoredStorage),
        } as TaskExecutionCheckpoint);
      }
    }
    const base: Omit<PersistedTaskLedger, "integrityHash"> = {
      version: 1,
      activeTaskId: String(parsed.activeTaskId || ""),
      activeConversationId: String(parsed.activeConversationId || ""),
      lastObjective: String(parsed.lastObjective || ""),
      checkpoints: validCheckpoints.slice(-MAX_CHECKPOINTS),
      updatedAt: Number(parsed.updatedAt || 0),
    };
    const expectedLedgerHash = computeLedgerIntegrity(base);
    if (parsed.integrityHash !== expectedLedgerHash && validCheckpoints.length !== parsed.checkpoints.length) {
      return null;
    }
    return { ...base, integrityHash: computeLedgerIntegrity(base) };
  } catch {
    return null;
  }
}

function loadLedger(): PersistedTaskLedger {
  if (memLedger) return memLedger;
  if (hasLocalStorage()) {
    const markRestored = !loadedFromStorageOnce;
    loadedFromStorageOnce = true;
    const primary = tryParseVerifiedLedger(localStorage.getItem(LEDGER_STORAGE_KEY), markRestored);
    if (primary) {
      memLedger = primary;
      return memLedger;
    }
    const backup = tryParseVerifiedLedger(localStorage.getItem(LEDGER_BACKUP_KEY), true);
    if (backup) {
      memLedger = backup;
      try {
        localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(backup));
      } catch {
        /* ignore storage error */
      }
      return memLedger;
    }
  }
  memLedger = makeEmptyLedger();
  return memLedger;
}

function saveLedger(next: Omit<PersistedTaskLedger, "integrityHash">): PersistedTaskLedger {
  const trimmed: Omit<PersistedTaskLedger, "integrityHash"> = {
    ...next,
    checkpoints: next.checkpoints.slice(-MAX_CHECKPOINTS),
  };
  const finalized: PersistedTaskLedger = {
    ...trimmed,
    integrityHash: computeLedgerIntegrity(trimmed),
  };
  memLedger = finalized;
  if (hasLocalStorage()) {
    try {
      const prevRaw = localStorage.getItem(LEDGER_STORAGE_KEY);
      if (prevRaw) {
        localStorage.setItem(LEDGER_BACKUP_KEY, prevRaw);
      }
      localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(finalized));
    } catch {
      /* ignore quota errors */
    }
  }
  return finalized;
}

export function isSideEffectIdempotentTool(toolName: string): boolean {
  const clean = String(toolName || "").trim();
  if (ALWAYS_IDEMPOTENT_OUTBOUND_TOOLS.has(clean)) return true;
  return riskOf(clean) === "outbound";
}

export function isTaskScopedIdempotentTool(toolName: string): boolean {
  const clean = String(toolName || "").trim();
  return isSideEffectIdempotentTool(clean) || TASK_SCOPED_IDEMPOTENT_TOOLS.has(clean);
}

export function looksLikeFailedToolOutput(output: string): boolean {
  const low = String(output || "").trim().toLowerCase();
  if (!low) return true;
  if (low.startsWith("anulowano") || low.startsWith("błąd") || low.startsWith("nie udało")) return true;
  if (low.includes("nie wygląda na e-mail") || low.includes("zostało zablokowane")) return true;
  return false;
}

export function beginTaskSession(params: {
  taskId: string;
  conversationId?: string;
  objective: string;
}): PersistedTaskLedger {
  const cur = loadLedger();
  const now = Date.now();
  return saveLedger({
    ...cur,
    activeTaskId: String(params.taskId || "").trim() || cur.activeTaskId || `task_${now.toString(36)}`,
    activeConversationId: String(params.conversationId || cur.activeConversationId || `conv_${now.toString(36)}`),
    lastObjective: String(params.objective || cur.lastObjective || "").trim().slice(0, 260),
    updatedAt: now,
  });
}

export function clearActiveTaskSession(): void {
  const cur = loadLedger();
  saveLedger({
    ...cur,
    activeTaskId: "",
    updatedAt: Date.now(),
  });
}

export function buildIdempotencyKey(params: {
  toolName: string;
  input: unknown;
  taskId?: string;
  explicitKey?: string;
}): { argsHash: string; idempotencyKey: string } {
  const rec =
    params.input && typeof params.input === "object" && !Array.isArray(params.input)
      ? (params.input as Record<string, unknown>)
      : {};
  const explicit = String(params.explicitKey || rec.idempotencyKey || "").trim();
  const argsHash = hashToolArgs(params.input);
  if (explicit) {
    return { argsHash, idempotencyKey: `key:${params.toolName}:${explicit}` };
  }
  const tId = String(params.taskId || rec.taskId || "").trim();
  if (tId) {
    return { argsHash, idempotencyKey: `task:${tId}:${params.toolName}:${argsHash}` };
  }
  return { argsHash, idempotencyKey: `tool:${params.toolName}:${argsHash}` };
}

/**
 * Zapisuje punkt kontrolny kroku zadania (z atomową kopią `.bak` i sumą integralności).
 */
export function recordTaskCheckpoint(entry: {
  taskId?: string;
  conversationId?: string;
  objective?: string;
  stepIndex?: number;
  toolName: string;
  toolCallId?: string;
  input?: unknown;
  explicitIdempotencyKey?: string;
  status: TaskCheckpointStatus;
  resultSummary: string;
  verified: boolean;
  pendingApproval?: boolean;
  nextStep?: string;
  updatedAt?: number;
}): TaskExecutionCheckpoint {
  const cur = loadLedger();
  const now = entry.updatedAt ?? Date.now();
  const taskId = String(entry.taskId || cur.activeTaskId || "default_session").trim();
  const conversationId = String(entry.conversationId || cur.activeConversationId || "default_conv").trim();
  const objective = String(entry.objective || cur.lastObjective || entry.toolName).trim().slice(0, 260);
  const { argsHash, idempotencyKey } = buildIdempotencyKey({
    toolName: entry.toolName,
    input: entry.input,
    taskId: entry.taskId || cur.activeTaskId || undefined,
    explicitKey: entry.explicitIdempotencyKey,
  });
  const base: Omit<TaskExecutionCheckpoint, "integrityHash"> = {
    taskId,
    conversationId,
    objective,
    stepIndex: entry.stepIndex ?? cur.checkpoints.filter((c) => c.taskId === taskId).length + 1,
    toolName: entry.toolName,
    toolCallId: String(entry.toolCallId || `call_${now.toString(36)}`),
    argsHash,
    idempotencyKey,
    status: entry.status,
    resultSummary: String(entry.resultSummary || "").trim().slice(0, 320),
    verified: Boolean(entry.verified),
    ...(entry.pendingApproval !== undefined ? { pendingApproval: entry.pendingApproval } : {}),
    ...(entry.nextStep ? { nextStep: String(entry.nextStep).trim().slice(0, 220) } : {}),
    updatedAt: now,
    fromRestoredStorage: false,
  };
  const cp: TaskExecutionCheckpoint = {
    ...base,
    integrityHash: computeCheckpointIntegrity(base),
  };

  const nextList = cur.checkpoints.filter((c) => c.idempotencyKey !== cp.idempotencyKey || cp.status !== "completed");
  nextList.push(cp);
  saveLedger({
    ...cur,
    ...(objective ? { lastObjective: objective } : {}),
    checkpoints: nextList,
    updatedAt: now,
  });
  return cp;
}

/**
 * Sprawdza, czy nieodwracalna akcja zewnętrzna była już pomyślnie wykonana w tym zadaniu
 * lub odtworzona z pamięci sprzed restartu (chroni przed podwójną wysyłką maila / SMS / przelewu).
 */
export function checkSideEffectIdempotency(
  toolName: string,
  input: unknown,
  opts: {
    taskId?: string;
    idempotencyKey?: string;
    forceRepeat?: boolean;
    now?: number;
  } = {},
): IdempotencyCheckResult {
  const rec =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  if (opts.forceRepeat === true || rec.forceRepeat === true) {
    return { skip: false };
  }
  const explicitTask = String(opts.taskId || rec.taskId || "").trim();
  const explicitKey = String(opts.idempotencyKey || rec.idempotencyKey || "").trim();
  const cur = loadLedger();
  const activeTask = explicitTask || cur.activeTaskId;
  const scopedAllowed = isTaskScopedIdempotentTool(toolName);
  const alwaysOutbound = isSideEffectIdempotentTool(toolName);
  if (!alwaysOutbound && !(scopedAllowed && (activeTask || explicitKey))) {
    return { skip: false };
  }

  const now = opts.now ?? Date.now();
  const { argsHash, idempotencyKey } = buildIdempotencyKey({
    toolName,
    input,
    taskId: activeTask || undefined,
    explicitKey: explicitKey || undefined,
  });

  const hit = [...cur.checkpoints].reverse().find((c) => {
    if (c.status !== "completed" || !c.verified) return false;
    if (now - c.updatedAt > SIDE_EFFECT_DEDUP_WINDOW_MS) return false;
    if (c.toolName !== toolName) return false;
    if (explicitKey || activeTask) {
      return c.idempotencyKey === idempotencyKey || (c.argsHash === argsHash && (c.taskId === activeTask || Boolean(c.fromRestoredStorage)));
    }
    return Boolean(c.fromRestoredStorage) && c.argsHash === argsHash;
  });

  if (!hit) return { skip: false };
  return {
    skip: true,
    existing: hit,
    reason: `Idempotency guard: akcja „${toolName}” została już wykonana wcześniej i zweryfikowana (${hit.resultSummary || "OK"}). Nie powtarzam bez jawnego forceRepeat.`,
  };
}

/**
 * Symuluje restart aplikacji (czyści pamięć RAM rejestru i przeładowuje zweryfikowany stan z dysku).
 */
export function simulateLedgerRestartForSession(): PersistedTaskLedger {
  memLedger = null;
  loadedFromStorageOnce = false;
  return loadLedger();
}

export function resetTaskCheckpointLedgerForTests(): void {
  memLedger = makeEmptyLedger();
  loadedFromStorageOnce = true;
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(LEDGER_STORAGE_KEY);
      localStorage.removeItem(LEDGER_BACKUP_KEY);
    } catch {
      /* ignore */
    }
  }
}

export function getTaskCheckpointLedgerSnapshot(): PersistedTaskLedger {
  return loadLedger();
}

export function getUnfinishedCheckpoints(): TaskExecutionCheckpoint[] {
  const cur = loadLedger();
  return cur.checkpoints.filter(
    (c) => c.status === "planned" || c.status === "awaiting_approval" || c.status === "running" || c.status === "failed",
  );
}

/**
 * Wykrywa polską intencję powrotu do wczorajszej / przerwanej pracy.
 * ES2019 safe.
 */
export function detectResumeWorkIntent(text: string): boolean {
  const s = String(text || "").trim().toLowerCase();
  if (!s) return false;
  return /(?:kontynuuj(?:my|emy)?\s+(?:wczorajsz|poprzedni|ostatni|t[ęa]\s+prac)|wzn[oó]w\s+(?:prac[ęe]|zadani|poprzedni|ostatni)|na\s+czym\s+(?:my\s+)?sko[ńn]czyli[śs]my|co\s+robili[śs]my\s+wczoraj|wr[oó][ćc]my\s+do\s+(?:wczorajsz|ostatni|poprzedni)|co\s+zosta[łl]o\s+niedoko[ńn]czone)/.test(
    s,
  );
}

export interface ResumeWorkBriefing {
  hasWorkToResume: boolean;
  summaryText: string;
  activeObjective: string;
  completedCount: number;
  unfinishedCount: number;
  unfinishedSteps: TaskExecutionCheckpoint[];
  resumableGoalTitles: string[];
}

export async function buildResumeWorkBriefing(opts: {
  recentChatTitles?: string[];
  goals?: GoalRecord[];
} = {}): Promise<ResumeWorkBriefing> {
  const ledger = loadLedger();
  const unfinished = getUnfinishedCheckpoints();
  const completedCount = ledger.checkpoints.filter((c) => c.status === "completed").length;

  let goals: GoalRecord[] = opts.goals || [];
  if (!opts.goals) {
    try {
      const all = await loadGoals();
      goals = all.filter((g) => g.status !== "completed" && g.status !== "failed");
    } catch {
      goals = [];
    }
  }
  const goalTitles = goals.map((g) => g.goal).filter(Boolean).slice(0, 5);
  const recentChats = (opts.recentChatTitles || []).filter(Boolean).slice(0, 3);
  const activeObjective = ledger.lastObjective || unfinished[0]?.objective || goalTitles[0] || "";
  const hasWorkToResume = Boolean(activeObjective || unfinished.length > 0 || completedCount > 0 || goalTitles.length > 0);

  if (!hasWorkToResume) {
    return {
      hasWorkToResume: false,
      summaryText: "Brak niedokończonych zadań ani zapisanych punktów kontrolnych z poprzedniej sesji.",
      activeObjective: "",
      completedCount: 0,
      unfinishedCount: 0,
      unfinishedSteps: [],
      resumableGoalTitles: [],
    };
  }

  const lines: string[] = [];
  if (activeObjective) lines.push(`Ostatni cel: ${activeObjective}`);
  if (completedCount > 0) {
    const lastDone = [...ledger.checkpoints].reverse().find((c) => c.status === "completed");
    lines.push(
      `Wykonane kroki (${completedCount}): ostatni zweryfikowany to „${lastDone?.toolName}” (${lastDone?.resultSummary || "OK"}) — nie będzie powtórzony podwójnie.`,
    );
  }
  if (unfinished.length > 0) {
    const nextItem = unfinished[0];
    lines.push(
      `Niedokończone kroki (${unfinished.length}): „${nextItem.toolName}” (status: ${nextItem.status})${nextItem.nextStep ? ` → następny krok: ${nextItem.nextStep}` : ""}.`,
    );
  }
  if (goalTitles.length > 0) {
    lines.push(`Otwarte cele autonomiczne: ${goalTitles.join("; ")}.`);
  }
  if (recentChats.length > 0) {
    lines.push(`Ostatnie wątki rozmów: ${recentChats.join(" | ")}.`);
  }

  return {
    hasWorkToResume: true,
    summaryText: lines.join(" "),
    activeObjective,
    completedCount,
    unfinishedCount: unfinished.length,
    unfinishedSteps: unfinished,
    resumableGoalTitles: goalTitles,
  };
}
