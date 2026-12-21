/**
 * JARVIS 7.0 — Cross-Window Sync Bus (windowSyncBus)
 *
 * Lekka szyna synchronizacji deltowej między głównym oknem JARVIS,
 * niezależnym oknem Forge oraz oknami modułów (#module/<id>).
 *
 * Transporty (bez pętli echa — zawsze filtruje własny WINDOW_INSTANCE_ID):
 * 1) Electron IPC (jarvis:window-sync-emit / jarvis:window-sync);
 * 2) BroadcastChannel("jarvis.sovereign.sync.v1") jako fallback w trybie przeglądarki.
 *
 * 100% ES2019 safe.
 */
import { emitCrossWindowSync, isDesktop, subscribeCrossWindowSync, type CrossWindowSyncEnvelope } from "./desktop";

export type WindowSyncTopic =
  | "store:data"
  | "store:settings"
  | "workspace:state"
  | "layout:config"
  | "tasks:autonomous"
  | "tools:status"
  | "multiwindow:prefs";

type SyncHandler = (payload: unknown, envelope: CrossWindowSyncEnvelope) => void;

const CHANNEL_NAME = "jarvis.sovereign.sync.v1";

export const WINDOW_INSTANCE_ID = `win_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const handlers = new Map<string, Set<SyncHandler>>();
let initialized = false;
let bc: BroadcastChannel | null = null;
let offIpc: (() => void) | null = null;

function dispatchIncoming(envelope: CrossWindowSyncEnvelope | null | undefined): void {
  if (!envelope || typeof envelope.topic !== "string") return;
  if (envelope.sourceId && envelope.sourceId === WINDOW_INSTANCE_ID) return;
  const set = handlers.get(envelope.topic);
  if (!set || set.size === 0) return;
  set.forEach((fn) => {
    try {
      fn(envelope.payload, envelope);
    } catch {
      /* izolacja błędu pojedynczego subskrybenta */
    }
  });
}

export function initWindowSyncBus(): () => void {
  if (initialized) return () => {};
  initialized = true;

  try {
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (ev: MessageEvent) => {
        dispatchIncoming(ev.data as CrossWindowSyncEnvelope);
      };
    }
  } catch {
    bc = null;
  }

  try {
    offIpc = subscribeCrossWindowSync((env) => {
      dispatchIncoming(env);
    });
  } catch {
    offIpc = null;
  }

  return () => {
    disposeWindowSyncBus();
  };
}

export function disposeWindowSyncBus(): void {
  initialized = false;
  if (bc) {
    try {
      bc.close();
    } catch {
      /* ignore */
    }
    bc = null;
  }
  if (offIpc) {
    try {
      offIpc();
    } catch {
      /* ignore */
    }
    offIpc = null;
  }
}

export function publishWindowSync(topic: WindowSyncTopic, payload: unknown = null): void {
  const envelope: CrossWindowSyncEnvelope = {
    topic,
    payload,
    sourceId: WINDOW_INSTANCE_ID,
    ts: Date.now(),
  };
  if (bc) {
    try {
      bc.postMessage(envelope);
    } catch {
      /* ignore */
    }
  }
  if (isDesktop()) {
    void emitCrossWindowSync(envelope);
  }
}

export function subscribeWindowSync(topic: WindowSyncTopic, handler: SyncHandler): () => void {
  initWindowSyncBus();
  let set = handlers.get(topic);
  if (!set) {
    set = new Set<SyncHandler>();
    handlers.set(topic, set);
  }
  set.add(handler);
  return () => {
    const cur = handlers.get(topic);
    if (cur) {
      cur.delete(handler);
      if (cur.size === 0) handlers.delete(topic);
    }
  };
}

/** Tylko do testów jednostkowych — pozwala zasymulować zdarzenie z innego okna. */
export function __simulateIncomingWindowSync(envelope: CrossWindowSyncEnvelope): void {
  dispatchIncoming(envelope);
}
