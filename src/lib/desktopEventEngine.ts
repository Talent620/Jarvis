// === JARVIS Reactive Desktop Event Engine (Client Store & IPC Bridge) ===
// Chrome 79 / ES2019 safe.
import { desktop } from "./desktop";

export interface DesktopEventRule {
  id: string;
  enabled: boolean;
  title: string;
}

export interface DesktopEventItem {
  id: string;
  at: number;
  kind: string;
  severity: "info" | "warn" | "ok";
  ruleId: string;
  title: string;
  detail: string;
  suggestedAction?: string;
  acknowledged?: boolean;
  payload?: Record<string, unknown>;
}

export interface UndoableMoveItem {
  undoId: string;
  fileName: string;
  from: string;
  to: string;
  at: number;
}

export interface DesktopEventEngineState {
  available: boolean;
  running: boolean;
  downloadsDir: string;
  rules: DesktopEventRule[];
  events: DesktopEventItem[];
  undoableMoves: UndoableMoveItem[];
}

const MAX_EVENTS = 100;

let state: DesktopEventEngineState = {
  available: false,
  running: false,
  downloadsDir: "",
  rules: [],
  events: [],
  undoableMoves: [],
};

const listeners = new Set<(snap: DesktopEventEngineState) => void>();
let ipcUnsub: (() => void) | null = null;

function emit(): void {
  const snap = getDesktopEventState();
  for (const cb of listeners) {
    try {
      cb(snap);
    } catch {
      /* ignore */
    }
  }
}

function ensureIpcSubscribed(): void {
  if (ipcUnsub) return;
  const d = desktop();
  if (d?.onDesktopEvent) {
    ipcUnsub = d.onDesktopEvent((raw) => {
      const evt = raw as unknown as DesktopEventItem;
      if (!evt || !evt.id) return;
      const filtered = state.events.filter((e) => e.id !== evt.id);
      state = {
        ...state,
        available: true,
        events: [evt, ...filtered].slice(0, MAX_EVENTS),
      };
      emit();
    });
  }
}

export function getDesktopEventState(): DesktopEventEngineState {
  return {
    ...state,
    rules: state.rules.map((r) => ({ ...r })),
    events: state.events.map((e) => ({ ...e })),
    undoableMoves: state.undoableMoves.map((u) => ({ ...u })),
  };
}

export function subscribeDesktopEvents(cb: (snap: DesktopEventEngineState) => void): () => void {
  ensureIpcSubscribed();
  listeners.add(cb);
  cb(getDesktopEventState());
  return () => {
    listeners.delete(cb);
  };
}

export async function refreshDesktopEvents(): Promise<DesktopEventEngineState> {
  ensureIpcSubscribed();
  const d = desktop();
  if (!d?.eventEngineStatus) {
    state = { ...state, available: false, running: false };
    emit();
    return getDesktopEventState();
  }
  try {
    const res = await d.eventEngineStatus();
    if (res?.ok) {
      state = {
        available: true,
        running: Boolean(res.running),
        downloadsDir: String(res.downloadsDir || ""),
        rules: Array.isArray(res.rules) ? res.rules : [],
        events: Array.isArray(res.events) ? (res.events as unknown as DesktopEventItem[]).slice(0, MAX_EVENTS) : [],
        undoableMoves: Array.isArray(res.undoableMoves) ? res.undoableMoves : [],
      };
    }
  } catch {
    /* ignore */
  }
  emit();
  return getDesktopEventState();
}

export async function triggerDesktopEventScan(): Promise<{ ok: boolean; emittedCount: number }> {
  const d = desktop();
  if (!d?.eventEngineScan) return { ok: false, emittedCount: 0 };
  const r = await d.eventEngineScan().catch(() => ({ ok: false, emitted: [] }));
  await refreshDesktopEvents();
  return { ok: Boolean(r?.ok), emittedCount: Array.isArray(r?.emitted) ? r.emitted.length : 0 };
}

export async function toggleDesktopEventRule(ruleId: string, enabled: boolean): Promise<boolean> {
  const d = desktop();
  if (!d?.eventEngineToggleRule) return false;
  const r = await d.eventEngineToggleRule(ruleId, enabled).catch(() => ({ ok: false }));
  await refreshDesktopEvents();
  return Boolean(r?.ok);
}

export async function acknowledgeDesktopEvent(eventId: string): Promise<boolean> {
  const d = desktop();
  if (!d?.eventEngineAck) return false;
  const r = await d.eventEngineAck(eventId).catch(() => ({ ok: false }));
  await refreshDesktopEvents();
  return Boolean(r?.ok);
}

export async function organizeDownloadEvent(
  fileName: string,
  category?: string,
): Promise<{ ok: boolean; undoId?: string; folder?: string; error?: string }> {
  const d = desktop();
  if (!d?.eventEngineOrganize) return { ok: false, error: "Organizacja plików wymaga aplikacji desktopowej." };
  const r = await d.eventEngineOrganize(fileName, category).catch((e) => ({ ok: false, error: String(e) }));
  await refreshDesktopEvents();
  return r;
}

export async function undoDownloadOrganize(undoId: string): Promise<{ ok: boolean; restoredTo?: string; error?: string }> {
  const d = desktop();
  if (!d?.eventEngineUndo) return { ok: false, error: "Cofanie przeniesienia wymaga aplikacji desktopowej." };
  const r = await d.eventEngineUndo(undoId).catch((e) => ({ ok: false, error: String(e) }));
  await refreshDesktopEvents();
  return r;
}
