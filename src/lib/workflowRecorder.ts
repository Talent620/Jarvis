// === JARVIS Workflow Recorder (wraps existing workflowLearning.ts + MissionManager) ===
// Zapisuje TYLKO kolejność narzędzi i bezpieczne NAZWY parametrów (nigdy haseł/tokenów/treści maili).
// Chrome 79 / ES2019 safe.

import { riskOf } from "./permissions";
import {
  buildProcedure,
  procedurePreview,
  procedureToPlan,
  removeProcedure,
  safeParamKeys,
  type WorkflowProcedure,
} from "./workflowLearning";
import { missionManager, type DurableMission } from "./missionManager";

const STORAGE_KEY = "jarvis.workflow.procedures.v1";
const MAX_PROCEDURES = 30;
const IGNORED_TOOLS = new Set(["workflow_recorder", "mission_create", "mission_list", "mission_control"]);

export interface RecordedStepDraft {
  tool: string;
  paramKeys: string[];
  at: number;
}

export interface WorkflowRecorderSnapshot {
  recording: {
    name: string;
    startedAt: number;
    steps: RecordedStepDraft[];
  } | null;
  procedures: WorkflowProcedure[];
}

let activeRecording: { name: string; startedAt: number; steps: RecordedStepDraft[] } | null = null;
let procedures: WorkflowProcedure[] = [];
let loaded = false;
const listeners = new Set<(snap: WorkflowRecorderSnapshot) => void>();

function hasStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

function loadProcedures(): void {
  if (loaded) return;
  loaded = true;
  if (!hasStorage()) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      procedures = parsed.slice(0, MAX_PROCEDURES);
    }
  } catch {
    procedures = [];
  }
}

function saveProcedures(): void {
  if (!hasStorage()) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(procedures.slice(0, MAX_PROCEDURES)));
  } catch {
    /* ignore */
  }
}

function emit(): void {
  const snap = getWorkflowRecorderState();
  for (const cb of listeners) {
    try {
      cb(snap);
    } catch {
      /* ignore */
    }
  }
}

export function getWorkflowRecorderState(): WorkflowRecorderSnapshot {
  loadProcedures();
  return {
    recording: activeRecording
      ? {
          name: activeRecording.name,
          startedAt: activeRecording.startedAt,
          steps: activeRecording.steps.map((s) => ({ ...s, paramKeys: s.paramKeys.slice() })),
        }
      : null,
    procedures: procedures.map((p) => ({
      ...p,
      steps: p.steps.map((st) => ({ ...st })),
      parameters: p.parameters.slice(),
    })),
  };
}

export function subscribeWorkflowRecorder(cb: (snap: WorkflowRecorderSnapshot) => void): () => void {
  listeners.add(cb);
  cb(getWorkflowRecorderState());
  return () => {
    listeners.delete(cb);
  };
}

export function startWorkflowRecording(name: string): WorkflowRecorderSnapshot {
  loadProcedures();
  const cleanName = String(name || "").trim() || `Procedura ${new Date().toLocaleTimeString("pl-PL")}`;
  activeRecording = {
    name: cleanName.slice(0, 80),
    startedAt: Date.now(),
    steps: [],
  };
  emit();
  return getWorkflowRecorderState();
}

export function recordToolInvocation(toolName: string, input: unknown): void {
  if (!activeRecording) return;
  const tool = String(toolName || "").trim();
  if (!tool || IGNORED_TOOLS.has(tool)) return;
  const rawKeys =
    input && typeof input === "object" && !Array.isArray(input) ? Object.keys(input as Record<string, unknown>) : [];
  activeRecording.steps.push({
    tool,
    paramKeys: safeParamKeys(rawKeys),
    at: Date.now(),
  });
  emit();
}

export function stopWorkflowRecording(
  successCriteria?: string,
): { ok: boolean; procedure?: WorkflowProcedure; error?: string } {
  loadProcedures();
  if (!activeRecording) {
    return { ok: false, error: "Brak aktywnego nagrywania procedury." };
  }
  const draft = activeRecording;
  activeRecording = null;
  if (draft.steps.length < 1) {
    emit();
    return { ok: false, error: "Nie zarejestrowano żadnych kroków narzędzi podczas nagrywania." };
  }

  const tools = draft.steps.map((s) => s.tool);
  const paramKeys = safeParamKeys(draft.steps.reduce<string[]>((acc, s) => acc.concat(s.paramKeys), []));
  const proc = buildProcedure(
    {
      signature: tools.join(" > "),
      tools,
      count: 1,
      paramKeys,
    },
    {
      id: `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: draft.name,
      riskOf,
      now: Date.now(),
      successCriteria: successCriteria ? String(successCriteria).trim() : undefined,
    },
  );
  procedures = [proc, ...procedures].slice(0, MAX_PROCEDURES);
  saveProcedures();
  emit();
  return { ok: true, procedure: proc };
}

export function listSavedWorkflows(): WorkflowProcedure[] {
  return getWorkflowRecorderState().procedures;
}

export function previewSavedWorkflow(id: string): string {
  const proc = listSavedWorkflows().find((p) => p.id === id);
  if (!proc) return "Nie znaleziono zapisanej procedury.";
  return procedurePreview(proc);
}

export function deleteSavedWorkflow(id: string): boolean {
  loadProcedures();
  const next = removeProcedure(procedures, id);
  if (next.length === procedures.length) return false;
  procedures = next;
  saveProcedures();
  emit();
  return true;
}

export async function replayWorkflowAsMission(
  id: string,
  runtimeParams: Record<string, unknown> = {},
  opts: { autoStart?: boolean } = {},
): Promise<{ ok: boolean; mission?: DurableMission; error?: string }> {
  const proc = listSavedWorkflows().find((p) => p.id === id);
  if (!proc) {
    return { ok: false, error: `Nie znaleziono zapisanej procedury: ${id}` };
  }
  const plan = procedureToPlan(proc, runtimeParams, { goal: proc.name });
  const mission = missionManager.createMission({
    title: `Workflow: ${proc.name}`,
    goal: proc.successCriteria || proc.name,
    steps: plan.steps
      .filter((s) => Boolean(s.tool))
      .map((s) => {
        const toolName = String(s.tool || "");
        return {
          id: s.id,
          title: s.intent,
          tool: toolName,
          args: (s.arguments as Record<string, unknown>) || {},
          dependsOn: s.dependsOn,
          requiresApproval: Boolean(s.requiresConsent || riskOf(toolName) === "outbound"),
        };
      }),
  });
  if (opts.autoStart !== false) {
    const executed = await missionManager.startOrResume(mission.id);
    return { ok: true, mission: executed };
  }
  return { ok: true, mission };
}

export function installStarterWorkflowTemplates(): { added: number; total: number } {
  loadProcedures();
  const existingIds = new Set(procedures.map((p) => p.id));
  const now = Date.now();
  const starters: Array<{ id: string; name: string; tools: string[]; paramKeys: string[]; criteria: string }> = [
    {
      id: "wf_starter_workbench",
      name: "Poranny przegląd stanowiska JARVIS",
      tools: ["desktop_context_snapshot", "desktop_windows_list", "desktop_tmux_read"],
      paramKeys: ["action"],
      criteria: "Potwierdzony stan okien, sesji tmux i usług lokalnych.",
    },
    {
      id: "wf_starter_downloads",
      name: "Porządek w Pobranych i kontrola dysku",
      tools: ["desktop_files_list", "desktop_events_status"],
      paramKeys: ["path", "scan"],
      criteria: "Przeskanowane Pobrane i sprawdzone wolne miejsce na dysku.",
    },
    {
      id: "wf_starter_health_audio",
      name: "Audyt kondycji pulpitu, modeli i audio",
      tools: ["desktop_diagnose", "desktop_volume"],
      paramKeys: ["action"],
      criteria: "Zweryfikowany stan PipeWire/PulseAudio, portalu Wayland i Ollama.",
    },
  ];
  let added = 0;
  for (const st of starters) {
    if (existingIds.has(st.id)) continue;
    const proc = buildProcedure(
      { signature: st.tools.join(" > "), tools: st.tools, count: 1, paramKeys: st.paramKeys },
      { id: st.id, name: st.name, riskOf, now, successCriteria: st.criteria },
    );
    procedures = [proc, ...procedures].slice(0, MAX_PROCEDURES);
    added += 1;
  }
  if (added > 0) {
    saveProcedures();
    emit();
  }
  return { added, total: procedures.length };
}

export function resetWorkflowRecorderForTests(): void {
  activeRecording = null;
  procedures = [];
  loaded = true;
  if (hasStorage()) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  emit();
}
