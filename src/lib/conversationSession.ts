/**
 * JARVIS 7.0 — Globalny Manager Sesji Konwersacji i Rozmowy Live
 *
 * Jedno źródło prawdy niezależne od cyklu życia pojedynczych widoków React:
 *  - zarządza trybem komunikacji (chat | live | hybrid) i widokiem (full | dock | mini);
 *  - synchronizuje wyciszenie, pauzę, przerywanie, zakończenie i wysyłkę tekstu do aktywnego silnika Live;
 *  - utrzymuje jedną sesję podczas nawigacji pomiędzy wszystkimi zakładkami;
 *  - pilnuje prywatności: brak automatycznego startu mikrofonu po restarcie i pełne zwolnienie zasobów przy końcu.
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode regex, bez replaceAll ani metody at.
 */
import { useEffect, useState } from "react";
import { desktop } from "./desktop";
import { toast } from "./toast";

export type ConversationMode = "chat" | "live" | "hybrid";
export type LiveView = "full" | "dock" | "mini";
export type LivePhase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "tool" | "paused" | "error";
export type DockPosition = "br" | "bl" | "tr" | "tl";

export interface ConversationSessionState {
  sessionId: string | null;
  active: boolean;
  mode: ConversationMode;
  view: LiveView;
  phase: LivePhase;
  muted: boolean;
  paused: boolean;
  engine: string;
  modelLabel: string;
  detail: string;
  lastError: string;
  startedAt: number | null;
  dockPosition: DockPosition;
}

export interface LiveController {
  setMuted(next: boolean): void;
  pause(): void;
  resume(): void;
  interrupt(): void;
  end(): void;
  sendText(text: string): boolean;
}

const MODE_STORAGE_KEY = "jarvis.conversationMode";
const DOCK_POS_STORAGE_KEY = "jarvis.liveDockPosition";

function readStoredMode(): ConversationMode {
  try {
    if (typeof localStorage === "undefined") return "chat";
    const v = localStorage.getItem(MODE_STORAGE_KEY);
    if (v === "chat" || v === "live" || v === "hybrid") return v;
  } catch {
    /* ignore */
  }
  return "chat";
}

function readStoredDockPosition(): DockPosition {
  try {
    if (typeof localStorage === "undefined") return "br";
    const v = localStorage.getItem(DOCK_POS_STORAGE_KEY);
    if (v === "br" || v === "bl" || v === "tr" || v === "tl") return v;
  } catch {
    /* ignore */
  }
  return "br";
}

function createInitialState(): ConversationSessionState {
  return {
    sessionId: null,
    active: false,
    mode: readStoredMode(),
    view: "full",
    phase: "idle",
    muted: false,
    paused: false,
    engine: "",
    modelLabel: "",
    detail: "",
    lastError: "",
    startedAt: null,
    dockPosition: readStoredDockPosition(),
  };
}

let state: ConversationSessionState = createInitialState();
let controller: LiveController | null = null;
const listeners = new Set<(snap: ConversationSessionState) => void>();
let globalListenersWired = false;
let deviceChangeAttached = false;
let deviceChangePrevHandler: ((this: MediaDevices, ev: Event) => unknown) | null = null;

function notify(): void {
  const snap = { ...state };
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* izoluj błędy subskrybentów */
    }
  });
}

function makeSessionId(): string {
  return `live_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function updateActiveDesktopBridge(prevActive: boolean, nextActive: boolean): void {
  if (prevActive === nextActive) return;
  try {
    void desktop()?.setLiveBackgroundActive?.(nextActive);
  } catch {
    /* ignore */
  }
  if (nextActive) {
    attachDeviceChangeListener();
  } else {
    detachDeviceChangeListener();
  }
}

function onAudioDeviceChange(): void {
  if (!state.active) return;
  publishLiveState({ detail: "Zmieniono urządzenia audio — sprawdź mikrofon" });
  try {
    toast("🎧 Wykryto zmianę urządzeń audio — sprawdź mikrofon lub wyjście w Live Docku.");
  } catch {
    /* ignore */
  }
}

function attachDeviceChangeListener(): void {
  if (deviceChangeAttached || typeof navigator === "undefined" || !navigator.mediaDevices) return;
  try {
    const md = navigator.mediaDevices as MediaDevices & {
      addEventListener?: (t: string, cb: () => void) => void;
    };
    if (typeof md.addEventListener === "function") {
      md.addEventListener("devicechange", onAudioDeviceChange);
      deviceChangeAttached = true;
    } else if ("ondevicechange" in md) {
      deviceChangePrevHandler = md.ondevicechange;
      md.ondevicechange = () => onAudioDeviceChange();
      deviceChangeAttached = true;
    }
  } catch {
    /* ignore */
  }
}

function detachDeviceChangeListener(): void {
  if (!deviceChangeAttached || typeof navigator === "undefined" || !navigator.mediaDevices) {
    deviceChangeAttached = false;
    return;
  }
  try {
    const md = navigator.mediaDevices as MediaDevices & {
      removeEventListener?: (t: string, cb: () => void) => void;
    };
    if (typeof md.removeEventListener === "function") {
      md.removeEventListener("devicechange", onAudioDeviceChange);
    } else if ("ondevicechange" in md) {
      md.ondevicechange = deviceChangePrevHandler;
      deviceChangePrevHandler = null;
    }
  } catch {
    /* ignore */
  }
  deviceChangeAttached = false;
}

function ensureBeforeUnload(): void {
  if (globalListenersWired || typeof window === "undefined") return;
  globalListenersWired = true;
  try {
    window.addEventListener("beforeunload", () => {
      if (state.active) endLive();
    });
  } catch {
    /* ignore */
  }
}

export function getConversationSession(): ConversationSessionState {
  return { ...state };
}

export function subscribeConversationSession(cb: (snap: ConversationSessionState) => void): () => void {
  ensureBeforeUnload();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useConversationSessionState(): ConversationSessionState {
  const [snap, setSnap] = useState<ConversationSessionState>(() => getConversationSession());
  useEffect(() => {
    setSnap(getConversationSession());
    return subscribeConversationSession(setSnap);
  }, []);
  return snap;
}

export function getPreferredConversationMode(): ConversationMode {
  return readStoredMode();
}

/**
 * Zmień preferowany tryb komunikacji (zapis preferencji — NIGDY sam nie uruchamia mikrofonu).
 */
export function setConversationMode(mode: ConversationMode): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    }
  } catch {
    /* ignore */
  }
  state = { ...state, mode };
  notify();
}

export function mapEngineStateToPhase(engineState: string): LivePhase {
  const s = String(engineState || "").toLowerCase().trim();
  if (s === "listening" || s === "barge_in") return "listening";
  if (s === "thinking") return "thinking";
  if (s === "speaking") return "speaking";
  if (s === "connecting" || s === "reconnecting") return "connecting";
  if (s === "paused") return "paused";
  if (s === "tool") return "tool";
  if (s === "error" || s === "closed" || s === "disconnected") return "error";
  return "idle";
}

export function requestLiveStart(opts: { view?: LiveView; mode?: ConversationMode } = {}): ConversationSessionState {
  ensureBeforeUnload();
  const prevActive = state.active;
  const requestedMode = opts.mode || (state.mode === "chat" ? "live" : state.mode);
  const nextMode: ConversationMode = requestedMode === "chat" ? "live" : requestedMode;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(MODE_STORAGE_KEY, nextMode);
    }
  } catch {
    /* ignore */
  }
  state = {
    ...state,
    sessionId: state.active && state.sessionId ? state.sessionId : makeSessionId(),
    active: true,
    mode: nextMode,
    view: opts.view || state.view || "full",
    phase: state.active ? state.phase : "connecting",
    paused: false,
    lastError: "",
    startedAt: state.active && state.startedAt ? state.startedAt : Date.now(),
  };
  updateActiveDesktopBridge(prevActive, true);
  notify();
  return getConversationSession();
}

export function registerLiveController(ctrl: LiveController): () => void {
  ensureBeforeUnload();
  controller = ctrl;
  return () => {
    if (controller !== ctrl) return;
    controller = null;
    const prevActive = state.active;
    state = {
      ...state,
      sessionId: null,
      active: false,
      phase: "idle",
      muted: false,
      paused: false,
      engine: "",
      modelLabel: "",
      detail: "",
      startedAt: null,
    };
    updateActiveDesktopBridge(prevActive, false);
    notify();
  };
}

export function publishLiveState(partial: Partial<ConversationSessionState>): void {
  const prevActive = state.active;
  state = { ...state, ...partial };
  updateActiveDesktopBridge(prevActive, state.active);
  notify();
}

export function setLiveView(view: LiveView): void {
  if (state.view === view) return;
  state = { ...state, view };
  notify();
}

export function toggleLiveMute(): boolean {
  const next = !state.muted;
  state = { ...state, muted: next };
  try {
    controller?.setMuted(next);
  } catch {
    /* ignore */
  }
  notify();
  return next;
}

export function pauseLive(): void {
  state = { ...state, paused: true, muted: true, phase: "paused" };
  try {
    controller?.pause();
  } catch {
    /* ignore */
  }
  notify();
}

export function resumeLive(): void {
  state = { ...state, paused: false, muted: false, phase: state.active ? "listening" : "idle" };
  try {
    controller?.resume();
  } catch {
    /* ignore */
  }
  notify();
}

export function toggleLivePause(): boolean {
  if (state.paused) {
    resumeLive();
    return false;
  }
  pauseLive();
  return true;
}

export function interruptLive(): void {
  try {
    controller?.interrupt();
  } catch {
    /* ignore */
  }
}

export function endLive(): void {
  const ctrl = controller;
  if (ctrl) {
    try {
      ctrl.end();
      return;
    } catch {
      /* fallback reset poniżej */
    }
  }
  const prevActive = state.active;
  controller = null;
  state = {
    ...state,
    sessionId: null,
    active: false,
    phase: "idle",
    muted: false,
    paused: false,
    engine: "",
    modelLabel: "",
    detail: "",
    startedAt: null,
  };
  updateActiveDesktopBridge(prevActive, false);
  notify();
}

export function sendTextToLive(text: string): boolean {
  const clean = String(text || "").trim();
  if (!clean || !state.active || !controller) return false;
  try {
    return Boolean(controller.sendText(clean));
  } catch {
    return false;
  }
}

export function cycleDockPosition(): DockPosition {
  const order: DockPosition[] = ["br", "bl", "tr", "tl"];
  const idx = order.indexOf(state.dockPosition);
  const next = order[(idx + 1) % order.length];
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DOCK_POS_STORAGE_KEY, next);
    }
  } catch {
    /* ignore */
  }
  state = { ...state, dockPosition: next };
  notify();
  return next;
}

export function resetConversationSessionForTests(): void {
  controller = null;
  detachDeviceChangeListener();
  state = createInitialState();
  listeners.clear();
}
