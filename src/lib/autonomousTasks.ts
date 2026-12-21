/**
 * JARVIS 7.0 — Rejestr Trwałych Zadań Autonomicznych (P4 Autonomous Core)
 *
 * Rozszerza `multiStepEngine` o:
 *  - trwałe rekordy w `localStorage["jarvis.autonomousTasks.v1"]` (checkpoint po każdym kroku);
 *  - pauzę na granicy kroku, wznowienie z pominięciem ukończonych kroków i poprawki użytkownika (`amendments`);
 *  - odzyskiwanie przerwanych zadań po restarcie (`recoverInterruptedTasks`);
 *  - globalne sterowanie przez `goalControl` (STOP obejmuje zadania);
 *  - naturalne sterowanie i odpytywanie głosem/czatem (`handleAutonomousTaskCommand`, `describeTaskForVoice`).
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode regex, bez replaceAll ani metody at.
 */
import { beginGoalRun, requestGoalPause, requestGoalStop } from "./goalControl";
import { getCloudGpuWakePolicy, type CloudGpuWakePolicy } from "./modalControl";
import { executeMultiStepGoal, type MultiStepPhase, type MultiStepRunSnapshot } from "./multiStepEngine";
import { findSimilarProcedure, recordProcedureFromRun } from "./procedureMemory";
import { store } from "./store";
import { publishWindowSync, subscribeWindowSync } from "./windowSyncBus";

export type AutonomousTaskStatus =
  | "CREATED"
  | "PLANNING"
  | "READY"
  | "RUNNING"
  | "WAITING"
  | "PAUSED"
  | "BLOCKED"
  | "RETRYING"
  | "VERIFYING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "ROLLED_BACK";

export type AutonomousTaskOrigin = "chat" | "voice" | "panel" | "tool";

export interface AutonomousTaskRecord {
  id: string;
  goal: string;
  origin: AutonomousTaskOrigin;
  status: AutonomousTaskStatus;
  priority: "low" | "normal" | "high";
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  run?: MultiStepRunSnapshot;
  amendments: string[];
  resumedCount: number;
  checkpoints: number;
  interruptedByRestart?: boolean;
  partial?: boolean;
  toolCalls: number;
}

export type AutonomousTaskExecutor = typeof executeMultiStepGoal;

const STORAGE_KEY = "jarvis.autonomousTasks.v1";
const MAX_RECORDS = 30;
const MAX_EVIDENCE_CHARS = 1500;

const memStorage = new Map<string, string>();
const subs = new Set<(tasks: AutonomousTaskRecord[]) => void>();
const inFlightPromises = new Map<string, Promise<AutonomousTaskRecord | undefined>>();
let customExecutor: AutonomousTaskExecutor | null = null;

function foldPl(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/\s+/g, " ")
    .trim();
}

function readRaw(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(STORAGE_KEY) || "[]";
    }
  } catch {
    /* ignore */
  }
  return memStorage.get(STORAGE_KEY) || "[]";
}

function writeRaw(json: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, json);
      return;
    }
  } catch {
    /* ignore */
  }
  memStorage.set(STORAGE_KEY, json);
}

function trimSnapshotForStorage(run?: MultiStepRunSnapshot): MultiStepRunSnapshot | undefined {
  if (!run) return undefined;
  return {
    ...run,
    steps: run.steps.map((s) => ({
      ...s,
      deps: s.deps.slice(),
      toolsUsed: s.toolsUsed.slice(),
      evidence: s.evidence ? s.evidence.slice(0, MAX_EVIDENCE_CHARS) : undefined,
      error: s.error ? s.error.slice(0, 400) : undefined,
      recoveryNote: s.recoveryNote ? s.recoveryNote.slice(0, 300) : undefined,
    })),
    finalReport: run.finalReport ? run.finalReport.slice(0, 4000) : undefined,
  };
}

function loadAll(): AutonomousTaskRecord[] {
  try {
    const parsed = JSON.parse(readRaw());
    return Array.isArray(parsed) ? (parsed as AutonomousTaskRecord[]) : [];
  } catch {
    return [];
  }
}

function saveAll(records: AutonomousTaskRecord[]): void {
  const sorted = [...records]
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_RECORDS)
    .map((r) => ({ ...r, run: trimSnapshotForStorage(r.run) }));
  writeRaw(JSON.stringify(sorted));
  const copy = sorted.slice();
  subs.forEach((cb) => {
    try {
      cb(copy);
    } catch {
      /* izoluj */
    }
  });
  publishWindowSync("tasks:autonomous", { count: sorted.length });
}

let taskSyncWired = false;
function ensureTaskSync(): void {
  if (taskSyncWired) return;
  taskSyncWired = true;
  subscribeWindowSync("tasks:autonomous", () => {
    const copy = loadAll().slice();
    subs.forEach((cb) => {
      try {
        cb(copy);
      } catch {
        /* izoluj */
      }
    });
  });
}

function upsertRecord(rec: AutonomousTaskRecord): void {
  const list = loadAll();
  const idx = list.findIndex((x) => x.id === rec.id);
  if (idx >= 0) list[idx] = rec;
  else list.unshift(rec);
  saveAll(list);
}

export function mapPhaseToStatus(phase: MultiStepPhase): AutonomousTaskStatus {
  if (phase === "planning") return "PLANNING";
  if (phase === "executing") return "RUNNING";
  if (phase === "reflecting") return "RETRYING";
  if (phase === "verifying" || phase === "synthesizing") return "VERIFYING";
  if (phase === "completed") return "COMPLETED";
  if (phase === "partial") return "FAILED";
  if (phase === "paused") return "PAUSED";
  if (phase === "stopped") return "CANCELLED";
  return "RUNNING";
}

export function isTaskActiveStatus(st: AutonomousTaskStatus): boolean {
  return st === "CREATED" || st === "PLANNING" || st === "READY" || st === "RUNNING" || st === "RETRYING" || st === "VERIFYING" || st === "WAITING";
}

export function listAutonomousTasks(): AutonomousTaskRecord[] {
  return loadAll();
}

export function getAutonomousTask(id: string): AutonomousTaskRecord | undefined {
  return loadAll().find((x) => x.id === id);
}

export function subscribeAutonomousTasks(cb: (tasks: AutonomousTaskRecord[]) => void): () => void {
  ensureTaskSync();
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

export function setAutonomousTaskExecutorForTests(fn: AutonomousTaskExecutor | null): void {
  customExecutor = fn;
}

export function clearAutonomousTasksForTests(): void {
  inFlightPromises.clear();
  saveAll([]);
}

function makeTaskId(): string {
  return `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function gpuPolicyLabel(policy: CloudGpuWakePolicy): string {
  if (policy === "manual") return "tryb Ręcznie (nie budzę GPU)";
  if (policy === "heavy_only") return "tryb Tylko ciężkie";
  return "tryb Auto";
}

function launchExecution(
  initialRec: AutonomousTaskRecord,
  opts: {
    allowTools?: boolean;
    seedRun?: MultiStepRunSnapshot;
    onUpdate?: (rec: AutonomousTaskRecord) => void;
    onFinish?: (rec: AutonomousTaskRecord) => void;
  },
): AutonomousTaskRecord {
  const control = beginGoalRun(initialRec.id);
  const exec = customExecutor || executeMultiStepGoal;
  const planHint = opts.seedRun ? undefined : findSimilarProcedure(initialRec.goal) || undefined;

  let currentRec: AutonomousTaskRecord = {
    ...initialRec,
    status: opts.seedRun ? "RUNNING" : "PLANNING",
    startedAt: initialRec.startedAt || Date.now(),
    updatedAt: Date.now(),
  };
  upsertRecord(currentRec);

  const runPromise = (async (): Promise<AutonomousTaskRecord | undefined> => {
    try {
      const finalSnap = await exec(currentRec.goal, {
        signal: control.signal,
        allowTools: opts.allowTools !== false,
        maxSteps: 7,
        shouldStop: control.shouldStop,
        seedRun: opts.seedRun,
        amendments: currentRec.amendments.slice(),
        planHint,
        onUpdate: (snap) => {
          const nextStatus: AutonomousTaskStatus =
            snap.phase === "stopped" && control.shouldStop() && !control.wasStopped()
              ? "PAUSED"
              : mapPhaseToStatus(snap.phase);
          currentRec = {
            ...currentRec,
            status: nextStatus,
            partial: snap.phase === "partial" ? true : currentRec.partial,
            run: snap,
            checkpoints: currentRec.checkpoints + 1,
            toolCalls: snap.totalToolsUsed,
            updatedAt: Date.now(),
          };
          upsertRecord(currentRec);
          try {
            opts.onUpdate?.(currentRec);
          } catch {
            /* izoluj UI */
          }
        },
      });

      let finalStatus = mapPhaseToStatus(finalSnap.phase);
      if (finalStatus === "CANCELLED" && control.shouldStop() && !control.wasStopped()) {
        finalStatus = "PAUSED";
      }
      currentRec = {
        ...currentRec,
        status: finalStatus,
        partial: finalSnap.phase === "partial",
        run: finalSnap,
        toolCalls: finalSnap.totalToolsUsed,
        finishedAt: finalStatus === "PAUSED" ? undefined : Date.now(),
        updatedAt: Date.now(),
      };
      upsertRecord(currentRec);

      if (finalStatus === "COMPLETED") {
        recordProcedureFromRun(finalSnap);
      }

      try {
        opts.onFinish?.(currentRec);
      } catch {
        /* izoluj UI */
      }
      return currentRec;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e || "Błąd wykonania zadania");
      currentRec = {
        ...currentRec,
        status: control.wasStopped() ? "CANCELLED" : "FAILED",
        finishedAt: Date.now(),
        updatedAt: Date.now(),
        run: currentRec.run
          ? {
              ...currentRec.run,
              phase: control.wasStopped() ? "stopped" : "partial",
              finalReport: currentRec.run.finalReport || `⚠ Zadanie zakończyło się błędem: ${msg}`,
            }
          : undefined,
      };
      upsertRecord(currentRec);
      try {
        opts.onFinish?.(currentRec);
      } catch {
        /* izoluj */
      }
      return currentRec;
    } finally {
      control.finish();
      inFlightPromises.delete(initialRec.id);
    }
  })();

  inFlightPromises.set(initialRec.id, runPromise);
  return currentRec;
}

export function startAutonomousTask(
  goal: string,
  opts: {
    origin?: AutonomousTaskOrigin;
    priority?: "low" | "normal" | "high";
    allowTools?: boolean;
    onUpdate?: (rec: AutonomousTaskRecord) => void;
    onFinish?: (rec: AutonomousTaskRecord) => void;
  } = {},
): AutonomousTaskRecord {
  const now = Date.now();
  const rec: AutonomousTaskRecord = {
    id: makeTaskId(),
    goal: String(goal || "").trim(),
    origin: opts.origin || "chat",
    status: "CREATED",
    priority: opts.priority || "normal",
    createdAt: now,
    updatedAt: now,
    amendments: [],
    resumedCount: 0,
    checkpoints: 0,
    toolCalls: 0,
  };
  return launchExecution(rec, {
    allowTools: opts.allowTools,
    onUpdate: opts.onUpdate,
    onFinish: opts.onFinish,
  });
}

export function waitForAutonomousTask(id: string): Promise<AutonomousTaskRecord | undefined> {
  const p = inFlightPromises.get(id);
  if (p) return p;
  return Promise.resolve(getAutonomousTask(id));
}

export function pauseAutonomousTask(id: string): boolean {
  const rec = getAutonomousTask(id);
  if (!rec) return false;
  if (requestGoalPause(id)) {
    upsertRecord({
      ...rec,
      status: "PAUSED",
      updatedAt: Date.now(),
    });
    return true;
  }
  if (isTaskActiveStatus(rec.status)) {
    upsertRecord({
      ...rec,
      status: "PAUSED",
      updatedAt: Date.now(),
    });
    return true;
  }
  return false;
}

export function resumeAutonomousTask(
  id: string,
  opts: {
    amendment?: string;
    allowTools?: boolean;
    onUpdate?: (rec: AutonomousTaskRecord) => void;
    onFinish?: (rec: AutonomousTaskRecord) => void;
  } = {},
): AutonomousTaskRecord | null {
  const rec = getAutonomousTask(id);
  if (!rec) return null;
  if (inFlightPromises.has(id)) return rec;

  const cleanAmendment = opts.amendment ? String(opts.amendment).trim() : "";
  const nextAmendments = cleanAmendment ? [...rec.amendments, cleanAmendment] : rec.amendments.slice();

  const prepared: AutonomousTaskRecord = {
    ...rec,
    status: "READY",
    amendments: nextAmendments,
    resumedCount: rec.resumedCount + 1,
    interruptedByRestart: false,
    finishedAt: undefined,
    updatedAt: Date.now(),
  };
  upsertRecord(prepared);

  return launchExecution(prepared, {
    allowTools: opts.allowTools,
    seedRun: rec.run,
    onUpdate: opts.onUpdate,
    onFinish: opts.onFinish,
  });
}

export function cancelAutonomousTask(id: string): boolean {
  const rec = getAutonomousTask(id);
  if (!rec) return false;
  requestGoalStop(id);
  upsertRecord({
    ...rec,
    status: "CANCELLED",
    finishedAt: Date.now(),
    updatedAt: Date.now(),
  });
  return true;
}

export function removeFinishedAutonomousTasks(): number {
  const list = loadAll();
  const kept = list.filter((t) => isTaskActiveStatus(t.status) || t.status === "PAUSED" || t.status === "BLOCKED");
  const removed = list.length - kept.length;
  if (removed > 0) saveAll(kept);
  return removed;
}

/**
 * Wywoływane przy starcie aplikacji — zadania przerwane przez zamknięcie/restart
 * przechodzą bezpiecznie w PAUSED z flagą `interruptedByRestart`, aby dało się je wznowić bez duplikacji.
 */
export function recoverInterruptedTasks(): number {
  const list = loadAll();
  let changed = 0;
  const now = Date.now();
  const next = list.map((rec) => {
    if (isTaskActiveStatus(rec.status) && !inFlightPromises.has(rec.id)) {
      changed++;
      return {
        ...rec,
        status: "PAUSED" as AutonomousTaskStatus,
        interruptedByRestart: true,
        updatedAt: now,
      };
    }
    return rec;
  });
  if (changed > 0) saveAll(next);
  return changed;
}

export function describeTaskForVoice(
  rec: AutonomousTaskRecord,
  opts: { modelLabel?: string; gpuPolicy?: CloudGpuWakePolicy } = {},
): string {
  const steps = rec.run?.steps || [];
  const total = steps.length;
  const doneCount = steps.filter((s) => s.status === "done" || s.status === "retried").length;
  const remaining = Math.max(0, total - doneCount);
  const runningStep = steps.find((s) => s.status === "running") || steps.find((s) => s.status === "pending");
  const policy = opts.gpuPolicy || getCloudGpuWakePolicy(store.settings);
  const modelTxt = opts.modelLabel || `${store.settings.provider}/${store.settings.model || "auto"}`;
  const stepPart = total > 0 && runningStep
    ? `krok ${runningStep.index} z ${total} — ${runningStep.title}.`
    : rec.status === "COMPLETED"
      ? "zakończone."
      : `status ${rec.status}.`;
  return [
    `Zadanie „${rec.goal.slice(0, 70)}”: ${stepPart}`,
    total > 0 ? `Ukończone: ${doneCount}. Pozostało: ${remaining}.` : "",
    rec.status === "PAUSED" ? "Zadanie jest wstrzymane i czeka na wznowienie." : "",
    `Model: ${modelTxt}. GPU: ${gpuPolicyLabel(policy)}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

function findMostRelevantTask(preferPaused = false): AutonomousTaskRecord | undefined {
  const list = loadAll();
  if (!list.length) return undefined;
  if (preferPaused) {
    return list.find((t) => t.status === "PAUSED") || list.find((t) => isTaskActiveStatus(t.status));
  }
  const active = list.find((t) => isTaskActiveStatus(t.status));
  if (active) return active;
  const paused = list.find((t) => t.status === "PAUSED");
  if (paused) return paused;
  const dayAgo = Date.now() - 24 * 60 * 60_000;
  return list.find((t) => (t.updatedAt || 0) >= dayAgo);
}

function extractAmendment(rawText: string): string {
  const raw = String(rawText || "").trim();
  const colonIdx = raw.indexOf(":");
  if (colonIdx >= 0 && colonIdx < raw.length - 1) {
    return raw.slice(colonIdx + 1).trim();
  }
  const m = raw.match(/\b(?:ale|z tym że|z tym ze|zmień|zmien|dodaj)\s+(.+)$/i);
  return m && m[1] ? m[1].trim() : "";
}

/**
 * Wspólny parser komend czatowych i głosowych dla trwałych zadań autonomicznych.
 */
export async function handleAutonomousTaskCommand(
  text: string,
  origin: AutonomousTaskOrigin = "voice",
): Promise<{ handled: boolean; text?: string; spokenText?: string; taskId?: string }> {
  const raw = String(text || "").trim();
  if (!raw) return { handled: false };
  const f = foldPl(raw);

  // 1) Start zadania w tle: "zadanie w tle: <cel>" lub "plan w tle: <cel>"
  const bgMatch = raw.match(/^(?:zadanie|plan)\s+w\s+tle\s*:\s*(.+)$/i);
  if (bgMatch && bgMatch[1]?.trim()) {
    const rec = startAutonomousTask(bgMatch[1].trim(), { origin });
    const msg = `⚡ Uruchomiłem w tle zadanie „${rec.goal}”. Możesz normalnie rozmawiać i przełączać zakładki.`;
    return { handled: true, text: msg, spokenText: msg, taskId: rec.id };
  }

  // 2) Pauza / wstrzymanie zadania
  if (
    /^(?:zatrzymaj|wstrzymaj)(?:\s+na\s+chwile)?(?:\s+(?:to|biezace|aktualne))?(?:\s+zadanie)?\b/.test(f) ||
    /\b(?:zatrzymaj|wstrzymaj)\s+(?:na\s+chwile\s+)?(?:to\s+|biezace\s+|aktualne\s+)?zadanie\b/.test(f)
  ) {
    const active = findMostRelevantTask(false);
    if (!active || !isTaskActiveStatus(active.status)) {
      if (f === "zatrzymaj" || f === "zatrzymaj sie" || f === "stop") return { handled: false };
      return { handled: false };
    }
    pauseAutonomousTask(active.id);
    const tailNote = extractAmendment(raw);
    const msg = tailNote
      ? `⏸ Wstrzymuję zadanie „${active.goal}” z zachowaniem checkpointu. Zanotowałem uwagę: „${tailNote}”. Powiedz „kontynuuj: ${tailNote}” lub „kontynuuj”, gdy mam ruszyć dalej.`
      : `⏸ Wstrzymałem zadanie „${active.goal}” i zapisałem checkpoint. Możesz w każdej chwili powiedzieć „kontynuuj”.`;
    return { handled: true, text: msg, spokenText: msg, taskId: active.id };
  }

  // 3) Wznowienie zadania (opcjonalnie z poprawką planu)
  if (/^(?:kontynuuj|wznow|dzialaj dalej|ruszaj dalej)\b/.test(f) || /\b(?:wznow|kontynuuj)\s+(?:to\s+|ostatnie\s+)?zadanie\b/.test(f)) {
    const paused = findMostRelevantTask(true);
    if (!paused || paused.status !== "PAUSED") return { handled: false };
    const amendment = extractAmendment(raw);
    const resumed = resumeAutonomousTask(paused.id, { amendment: amendment || undefined });
    if (!resumed) return { handled: false };
    const msg = amendment
      ? `▶ Wznawiam zadanie „${resumed.goal}” z uwzględnieniem zmiany: „${amendment}”.`
      : `▶ Wznawiam zadanie „${resumed.goal}” od ostatniego zapisanego kroku.`;
    return { handled: true, text: msg, spokenText: msg, taskId: resumed.id };
  }

  // 4) Anulowanie zadania
  if (/\b(?:anuluj|porzuc|zakoncz)\s+(?:to\s+|biezace\s+|aktualne\s+)?zadanie\b/.test(f)) {
    const target = findMostRelevantTask(false);
    if (!target || (!isTaskActiveStatus(target.status) && target.status !== "PAUSED")) {
      return { handled: false };
    }
    cancelAutonomousTask(target.id);
    const msg = `⏹ Anulowałem zadanie „${target.goal}”.`;
    return { handled: true, text: msg, spokenText: msg, taskId: target.id };
  }

  // 5) Zapytania o status/postęp/etap zadania
  const asksStatus =
    /\b(?:na jakim etapie|co teraz robisz|co robisz|jaki jest postep|jaki postep|status zadania|pokaz.*co.*robisz|co juz zrobiles|co juz wykonales|co jeszcze zostalo|ile jeszcze)\b/.test(f);
  if (asksStatus) {
    const target = findMostRelevantTask(false);
    if (!target) return { handled: false };
    const desc = describeTaskForVoice(target);
    return { handled: true, text: desc, spokenText: desc, taskId: target.id };
  }

  return { handled: false };
}
