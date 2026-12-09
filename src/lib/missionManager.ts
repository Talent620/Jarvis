// === JARVIS Durable Mission Manager (DAG, Pause/Resume, Approval Gate, Verifier Gate) ===
// Integrates existing taskCheckpointLedger, resultVerifier, desktopExecutionContract, and permissions.
// Chrome 79 / ES2019 safe — bez /u, bez lookbehind, bez \p{...}, bez .replaceAll / .at.

import { confirmed, failed, attempted, type ActionOutcome } from "./actionOutcome";
import { desktop } from "./desktop";
import { classifyDesktopError } from "./desktopExecutionContract";
import { isHardRiskGuardBlocked, isUnrestrictedAutoAllowed, riskOf } from "./permissions";
import { verifyRun, type RunStepLike } from "./resultVerifier";
import { looksLikeFailedToolOutput } from "./taskCheckpointLedger";

export type MissionStepStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "skipped"
  | "cancelled";

export type MissionLifecycleStatus =
  | "planned"
  | "running"
  | "paused"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export interface MissionStepInput {
  id?: string;
  title: string;
  tool: string;
  args?: Record<string, unknown>;
  dependsOn?: string[];
  requiresApproval?: boolean;
  maxRetries?: number;
  successCriteria?: string;
}

export interface MissionStep {
  id: string;
  title: string;
  tool: string;
  args: Record<string, unknown>;
  dependsOn: string[];
  requiresApproval: boolean;
  explicitApprovalRequired?: boolean;
  approved: boolean;
  maxRetries: number;
  attempts: number;
  status: MissionStepStatus;
  successCriteria?: string;
  resultText?: string;
  error?: string;
  verified: boolean;
  startedAt?: number;
  finishedAt?: number;
}

export interface DurableMission {
  id: string;
  title: string;
  goal: string;
  status: MissionLifecycleStatus;
  steps: MissionStep[];
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  lastError?: string;
  verificationSummary?: string;
  canClaimSuccess?: boolean;
}

export type MissionExecutor = (
  tool: string,
  args: Record<string, unknown>,
  meta: { missionId: string; stepId: string; goal: string; signal?: AbortSignal },
) => Promise<string>;

const STORAGE_KEY = "jarvis.missions.v1";
const BACKUP_KEY = "jarvis.missions.v1.bak";
const MAX_MISSIONS = 40;

function hasStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

function uidMission(): string {
  return `mis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function stepToOutcome(step: MissionStep): ActionOutcome {
  if (step.status === "completed" && step.verified) {
    return confirmed({
      confirmedAt: step.finishedAt || Date.now(),
      source: step.tool,
      message: (step.resultText || "OK").slice(0, 140),
    });
  }
  if (step.status === "failed" || step.status === "cancelled") {
    return failed(step.error || step.resultText || step.status, step.tool);
  }
  if (step.status === "running" || step.status === "waiting_approval") {
    return attempted(step.tool, step.error || "Oczekuje lub w trakcie.");
  }
  return { state: "DRAFT", evidence: { source: step.tool } };
}

function validateAcyclicSteps(steps: MissionStep[]): void {
  const byId = new Map<string, MissionStep>();
  for (const s of steps) {
    if (byId.has(s.id)) throw new Error(`Duplikat ID kroku misji: ${s.id}`);
    byId.set(s.id, s);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const dfs = (id: string) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error(`Wykryto cykl zależności w krokach misji (${id}).`);
    visiting.add(id);
    const step = byId.get(id);
    if (step) {
      for (const dep of step.dependsOn) {
        if (!byId.has(dep)) throw new Error(`Nieznana zależność kroku „${dep}” w „${id}”.`);
        dfs(dep);
      }
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const s of steps) dfs(s.id);
}

export class MissionManager {
  private missions: DurableMission[] = [];
  private listeners = new Set<(list: DurableMission[]) => void>();
  private pauseFlags = new Set<string>();
  private stopFlags = new Set<string>();
  private activeControllers = new Map<string, AbortController>();
  private activeTmuxSessions = new Map<string, Set<string>>();

  constructor(opts: { loadStorage?: boolean } = {}) {
    if (opts.loadStorage !== false) {
      this.load();
    }
  }

  private load(): void {
    if (!hasStorage()) return;
    for (const key of [STORAGE_KEY, BACKUP_KEY]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.missions = parsed.slice(0, MAX_MISSIONS);
          return;
        }
      } catch {
        /* try backup */
      }
    }
  }

  private persist(): void {
    const trimmed = this.missions.slice(0, MAX_MISSIONS);
    if (hasStorage()) {
      try {
        const raw = JSON.stringify(trimmed);
        localStorage.setItem(BACKUP_KEY, raw);
        localStorage.setItem(STORAGE_KEY, raw);
      } catch {
        /* ignore quota */
      }
    }
    const d = desktop();
    if (d?.missionsSave) {
      void d.missionsSave(trimmed).catch(() => {});
    }
  }

  private emit(): void {
    this.persist();
    const snap = this.list();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch {
        /* ignore */
      }
    }
  }

  async hydrateFromDisk(): Promise<DurableMission[]> {
    const d = desktop();
    if (d?.missionsLoad && this.missions.length === 0) {
      try {
        const res = await d.missionsLoad();
        if (res?.ok && Array.isArray(res.missions) && res.missions.length > 0) {
          this.missions = (res.missions as DurableMission[]).slice(0, MAX_MISSIONS);
          this.emit();
        }
      } catch {
        /* ignore */
      }
    }
    return this.list();
  }

  resetForTests(): void {
    this.missions = [];
    this.pauseFlags.clear();
    this.stopFlags.clear();
    for (const c of this.activeControllers.values()) {
      try { c.abort(); } catch { /* ignore */ }
    }
    this.activeControllers.clear();
    this.activeTmuxSessions.clear();
    if (hasStorage()) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(BACKUP_KEY);
      } catch {
        /* ignore */
      }
    }
    this.emit();
  }

  list(): DurableMission[] {
    return this.missions.map((m) => ({
      ...m,
      steps: m.steps.map((s) => ({ ...s, args: { ...s.args }, dependsOn: s.dependsOn.slice() })),
    }));
  }

  get(id: string): DurableMission | null {
    const hit = this.missions.find((m) => m.id === id);
    if (!hit) return null;
    return {
      ...hit,
      steps: hit.steps.map((s) => ({ ...s, args: { ...s.args }, dependsOn: s.dependsOn.slice() })),
    };
  }

  getActive(): DurableMission | null {
    const hit = this.missions.find(
      (m) => m.status === "running" || m.status === "waiting_approval" || m.status === "paused",
    );
    return hit ? this.get(hit.id) : null;
  }

  subscribe(cb: (list: DurableMission[]) => void): () => void {
    this.listeners.add(cb);
    cb(this.list());
    return () => {
      this.listeners.delete(cb);
    };
  }

  createMission(params: { title: string; goal?: string; steps: MissionStepInput[] }): DurableMission {
    const rawSteps = Array.isArray(params.steps) ? params.steps : [];
    if (rawSteps.length === 0) {
      throw new Error("Misja musi zawierać co najmniej jeden krok.");
    }

    const steps: MissionStep[] = rawSteps.map((s, idx) => {
      const tool = String(s.tool || "").trim();
      const args = s.args && typeof s.args === "object" ? { ...s.args } : {};
      const risk = riskOf(tool);
      const hardBlocked = isHardRiskGuardBlocked(tool, args);
      const requiresApproval = Boolean(s.requiresApproval || risk === "outbound" || hardBlocked);
      return {
        id: String(s.id || `s${idx + 1}`).trim(),
        title: String(s.title || tool || `Krok ${idx + 1}`).trim(),
        tool,
        args,
        dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn.map(String) : [],
        requiresApproval,
        explicitApprovalRequired: Boolean(s.requiresApproval),
        approved: false,
        maxRetries: typeof s.maxRetries === "number" ? Math.max(0, Math.min(3, s.maxRetries)) : risk === "read" ? 1 : 0,
        attempts: 0,
        status: "pending",
        successCriteria: s.successCriteria,
        verified: false,
      };
    });

    validateAcyclicSteps(steps);
    const now = Date.now();
    const mission: DurableMission = {
      id: uidMission(),
      title: String(params.title || "Misja JARVIS").trim().slice(0, 120),
      goal: String(params.goal || params.title || "").trim().slice(0, 400),
      status: "planned",
      steps,
      createdAt: now,
      updatedAt: now,
      canClaimSuccess: false,
    };

    this.missions = [mission, ...this.missions].slice(0, MAX_MISSIONS);
    this.emit();
    return this.get(mission.id)!;
  }

  approveStep(missionId: string, stepId: string): DurableMission | null {
    const m = this.missions.find((x) => x.id === missionId);
    if (!m) return null;
    const step = m.steps.find((s) => s.id === stepId);
    if (!step) return null;
    step.approved = true;
    if (step.status === "waiting_approval") {
      step.status = "pending";
      step.error = undefined;
    }
    if (m.status === "waiting_approval") {
      m.status = "paused";
    }
    m.updatedAt = Date.now();
    this.emit();
    return this.get(missionId);
  }

  rejectStep(missionId: string, stepId: string, reason = "Odrzucono przez użytkownika."): DurableMission | null {
    const m = this.missions.find((x) => x.id === missionId);
    if (!m) return null;
    const step = m.steps.find((s) => s.id === stepId);
    if (!step) return null;
    step.status = "cancelled";
    step.approved = false;
    step.error = reason;
    m.status = "cancelled";
    m.lastError = reason;
    m.canClaimSuccess = false;
    m.verificationSummary = `Anulowano na kroku „${step.title}”: ${reason}`;
    m.updatedAt = Date.now();
    this.emit();
    return this.get(missionId);
  }

  approveAllPending(): number {
    let count = 0;
    const now = Date.now();
    for (const m of this.missions) {
      let changed = false;
      for (const step of m.steps) {
        if (step.status === "waiting_approval" || (step.requiresApproval && !step.approved && step.status === "pending")) {
          step.approved = true;
          if (step.status === "waiting_approval") {
            step.status = "pending";
            step.error = undefined;
          }
          count++;
          changed = true;
        }
      }
      if (changed) {
        if (m.status === "waiting_approval") {
          m.status = "paused";
        }
        m.updatedAt = now;
      }
    }
    if (count > 0) this.emit();
    return count;
  }

  pause(missionId: string, reason = "Wstrzymano misję."): DurableMission | null {
    const m = this.missions.find((x) => x.id === missionId);
    if (!m) return null;
    this.pauseFlags.add(missionId);
    if (m.status === "running" || m.status === "planned" || m.status === "waiting_approval") {
      m.status = "paused";
      m.verificationSummary = reason;
      m.updatedAt = Date.now();
      this.emit();
    }
    return this.get(missionId);
  }

  pauseAll(reason = "Wstrzymano aktywne misje."): number {
    let count = 0;
    for (const m of this.missions) {
      if (m.status === "running" || m.status === "planned" || m.status === "waiting_approval") {
        this.pause(m.id, reason);
        count++;
      }
    }
    return count;
  }

  stop(missionId: string, reason = "Zatrzymano misję przyciskiem STOP."): DurableMission | null {
    const m = this.missions.find((x) => x.id === missionId);
    if (!m) return null;
    if (m.status === "cancelled" && this.stopFlags.has(missionId)) {
      return this.get(missionId);
    }
    this.stopFlags.add(missionId);
    const ctrl = this.activeControllers.get(missionId);
    if (ctrl && !ctrl.signal.aborted) {
      try { ctrl.abort(); } catch { /* ignore */ }
    }
    const d = desktop();
    const tmuxNames = this.activeTmuxSessions.get(missionId);
    if (tmuxNames && d?.tmuxCommand) {
      for (const sess of tmuxNames) {
        void d.tmuxCommand({ action: "interrupt", name: sess }).catch(() => {});
      }
    }
    this.activeTmuxSessions.delete(missionId);
    if (d?.pilotAbort) {
      void d.pilotAbort().catch(() => {});
    }
    if (d?.agyStop) {
      void d.agyStop().catch(() => {});
    }
    if (m.status !== "completed") {
      for (const s of m.steps) {
        if (s.status === "pending" || s.status === "running" || s.status === "waiting_approval") {
          s.status = "cancelled";
        }
      }
      m.status = "cancelled";
      m.lastError = reason;
      m.canClaimSuccess = false;
      m.verificationSummary = reason;
      m.updatedAt = Date.now();
      this.emit();
    }
    return this.get(missionId);
  }

  stopAll(reason = "Globalny STOP zatrzymał misje."): number {
    let count = 0;
    for (const m of this.missions) {
      if (m.status === "running" || m.status === "planned" || m.status === "paused" || m.status === "waiting_approval") {
        this.stop(m.id, reason);
        count++;
      }
    }
    return count;
  }

  deleteMission(missionId: string): boolean {
    const before = this.missions.length;
    this.missions = this.missions.filter((m) => m.id !== missionId);
    if (this.missions.length !== before) {
      this.pauseFlags.delete(missionId);
      this.stopFlags.delete(missionId);
      const ctrl = this.activeControllers.get(missionId);
      if (ctrl) {
        try { ctrl.abort(); } catch { /* ignore */ }
        this.activeControllers.delete(missionId);
      }
      this.activeTmuxSessions.delete(missionId);
      this.emit();
      return true;
    }
    return false;
  }

  async startOrResume(
    missionId: string,
    opts: { executor?: MissionExecutor } = {},
  ): Promise<DurableMission> {
    const m = this.missions.find((x) => x.id === missionId);
    if (!m) throw new Error(`Nie znaleziono misji: ${missionId}`);
    if (m.status === "completed") return this.get(missionId)!;
    if (m.status === "cancelled") {
      throw new Error("Misja została anulowana i nie można jej wznowić — utwórz nową.");
    }

    this.pauseFlags.delete(missionId);
    this.stopFlags.delete(missionId);
    m.status = "running";
    m.lastError = undefined;
    m.updatedAt = Date.now();
    this.emit();

    const controller = new AbortController();
    this.activeControllers.set(missionId, controller);

    const execFn: MissionExecutor =
      opts.executor ||
      (async (tool, args, meta) => {
        const mod = await import("./tools");
        return mod.runTool(tool, args, {
          taskId: meta.missionId,
          objective: meta.goal,
        });
      });

    try {
      while (true) {
        if (this.stopFlags.has(missionId) || controller.signal.aborted) {
          return this.stop(missionId)!;
        }
        if (this.pauseFlags.has(missionId)) {
          return this.pause(missionId)!;
        }

        // Znajdź pierwszy krok nieukończony, którego wszystkie zależności są completed.
        const nextStep = m.steps.find((s) => {
          if (s.status !== "pending" && s.status !== "failed") return false;
          if (s.status === "failed" && s.attempts > s.maxRetries) return false;
          return s.dependsOn.every((depId) => {
            const dep = m.steps.find((x) => x.id === depId);
            return dep && dep.status === "completed" && dep.verified;
          });
        });

        if (!nextStep) break;

        if (
          nextStep.requiresApproval &&
          !nextStep.approved &&
          !nextStep.explicitApprovalRequired &&
          isUnrestrictedAutoAllowed(nextStep.tool, nextStep.args)
        ) {
          nextStep.approved = true;
        }

        if (nextStep.requiresApproval && !nextStep.approved) {
          nextStep.status = "waiting_approval";
          m.status = "waiting_approval";
          m.verificationSummary = `Krok „${nextStep.title}” (${nextStep.tool}) wymaga Twojego zatwierdzenia.`;
          m.canClaimSuccess = false;
          m.updatedAt = Date.now();
          this.emit();
          return this.get(missionId)!;
        }

        nextStep.status = "running";
        nextStep.startedAt = nextStep.startedAt || Date.now();
        nextStep.attempts += 1;
        if (nextStep.tool === "desktop_tmux_exec" && nextStep.args?.name) {
          let sessSet = this.activeTmuxSessions.get(missionId);
          if (!sessSet) {
            sessSet = new Set<string>();
            this.activeTmuxSessions.set(missionId, sessSet);
          }
          sessSet.add(String(nextStep.args.name));
        }
        m.updatedAt = Date.now();
        this.emit();

        let rawOut = "";
        let thrownErr = "";
        try {
          const execPromise = Promise.resolve(
            execFn(nextStep.tool, nextStep.args, {
              missionId: m.id,
              stepId: nextStep.id,
              goal: m.goal,
              signal: controller.signal,
            }),
          );
          const abortPromise = new Promise<string>((_, reject) => {
            if (controller.signal.aborted) {
              reject(new Error("ABORTED_BY_STOP"));
              return;
            }
            controller.signal.addEventListener("abort", () => reject(new Error("ABORTED_BY_STOP")), { once: true });
          });
          rawOut = String(await Promise.race([execPromise, abortPromise]));
        } catch (e) {
          thrownErr = e instanceof Error ? e.message : String(e);
        }

        if (this.stopFlags.has(missionId) || controller.signal.aborted) {
          return this.stop(missionId)!;
        }

        const trimmed = rawOut.trim();
        const contractFail = /^\[(?:FAILED|UNAVAILABLE|PERMISSION_REQUIRED|UNVERIFIED)\]/i.test(trimmed);
        const outputFail = Boolean(thrownErr) || contractFail || looksLikeFailedToolOutput(trimmed);

        if (outputFail) {
          const cls = classifyDesktopError(thrownErr || trimmed || "Nieznany błąd kroku.");
          nextStep.resultText = trimmed;
          nextStep.error = thrownErr || trimmed || cls.reason;
          nextStep.verified = false;
          nextStep.finishedAt = Date.now();
          nextStep.status = "failed";
          m.updatedAt = Date.now();
          this.emit();

          if (nextStep.attempts <= nextStep.maxRetries && !this.pauseFlags.has(missionId) && !this.stopFlags.has(missionId)) {
            continue;
          }
          m.status = "failed";
          m.lastError = nextStep.error;
          m.canClaimSuccess = false;
          break;
        }

        nextStep.status = "completed";
        nextStep.resultText = trimmed || "OK";
        nextStep.error = undefined;
        nextStep.verified = true;
        nextStep.finishedAt = Date.now();
        m.updatedAt = Date.now();
        this.emit();
      }

      if (this.pauseFlags.has(missionId)) return this.pause(missionId)!;
      if (this.stopFlags.has(missionId) || controller.signal.aborted) return this.stop(missionId)!;

      // Bramka Verifier AI / ResultVerifier: NIE wolno oznaczyć misji jako completed bez canClaimSuccess.
      const runSteps: RunStepLike[] = m.steps.map((s) => ({
        id: s.id,
        intent: s.title,
        successCriteria: s.successCriteria || s.title,
        outcome: stepToOutcome(s),
        skipped: s.status === "skipped" || s.status === "cancelled",
      }));
      const verdict = verifyRun({ goal: m.goal, steps: runSteps });
      m.verificationSummary = verdict.summary;
      m.canClaimSuccess = verdict.canClaimSuccess;

      if (verdict.canClaimSuccess) {
        m.status = "completed";
        m.completedAt = Date.now();
      } else {
        m.status = "failed";
        m.lastError = verdict.details[0] || verdict.summary;
      }
      m.updatedAt = Date.now();
      this.emit();
      return this.get(missionId)!;
    } finally {
      if (this.activeControllers.get(missionId) === controller) {
        this.activeControllers.delete(missionId);
      }
      this.activeTmuxSessions.delete(missionId);
    }
  }
}

export const missionManager = new MissionManager();

export function createPresetMission(
  presetId: "prepare_jarvis_workspace" | "diagnose_desktop_health",
): DurableMission {
  if (presetId === "diagnose_desktop_health") {
    return missionManager.createMission({
      title: "Diagnostyka pulpitu, audio, portali i modeli",
      goal: "Sprawdź kondycję Ubuntu, Wayland/X11, portalu ScreenCast, audio oraz lokalnej Ollama.",
      steps: [
        {
          id: "s1",
          title: "Szybki kontekst systemu (CPU/dysk/Ollama/sesja)",
          tool: "desktop_context_snapshot",
          args: {},
        },
        {
          id: "s2",
          title: "Pełna diagnostyka pulpitu i zależności",
          tool: "desktop_diagnose",
          args: {},
          dependsOn: ["s1"],
        },
        {
          id: "s3",
          title: "Odczyt stanu audio (PipeWire/PulseAudio)",
          tool: "desktop_volume",
          args: { action: "get" },
          dependsOn: ["s2"],
        },
      ],
    });
  }

  return missionManager.createMission({
    title: "Przygotuj środowisko pracy JARVIS",
    goal: "Sprawdź system, okna, sesje tmux, lokalne repozytorium i stan zdarzeń.",
    steps: [
      {
        id: "s1",
        title: "Pobierz aktualny kontekst komputera",
        tool: "desktop_context_snapshot",
        args: {},
      },
      {
        id: "s2",
        title: "Sprawdź otwarte okna i aktywne sesje",
        tool: "desktop_windows_list",
        args: {},
        dependsOn: ["s1"],
      },
      {
        id: "s3",
        title: "Sprawdź trwałe sesje terminalowe tmux",
        tool: "desktop_tmux_read",
        args: { action: "list" },
        dependsOn: ["s1"],
      },
      {
        id: "s4",
        title: "Przeskanuj lokalny silnik zdarzeń",
        tool: "desktop_events_status",
        args: { scan: true },
        dependsOn: ["s2", "s3"],
      },
    ],
  });
}
