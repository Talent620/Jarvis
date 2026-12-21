/**
 * JARVIS 7.0 — WorkspaceStateStore
 *
 * Centralny magazyn trwałości stanu modułów (szkice formularzy, wymiary paneli,
 * flagi niezapisanych zmian, pozycja przewijania, ostatnie i ulubione moduły).
 * Zapisuje do localStorage["jarvis.workspace.v1"] z debouncem 400 ms (ochrona USB 3.0).
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani metody at.
 */
import { useCallback, useEffect, useState } from "react";
import { publishWindowSync, subscribeWindowSync } from "./windowSyncBus";

export interface PaneSizesState {
  left: number;
  right: number;
  bottom: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomCollapsed: boolean;
}

export interface ModuleWorkspaceState {
  drafts: Record<string, unknown>;
  panes?: PaneSizesState;
  dirty?: boolean;
  scrollTop?: number;
  updatedAt: number;
}

export interface WorkspaceStoreSnapshot {
  modules: Record<string, ModuleWorkspaceState>;
  recents: string[];
  favorites: string[];
}

const STORAGE_KEY = "jarvis.workspace.v1";
const WRITE_DEBOUNCE_MS = 400;
const MAX_RECENTS = 12;

export const DEFAULT_PANE_SIZES: PaneSizesState = {
  left: 260,
  right: 320,
  bottom: 200,
  leftCollapsed: false,
  rightCollapsed: false,
  bottomCollapsed: false,
};

let memRaw = "";
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let beforeUnloadWired = false;
let syncBusWired = false;
const listeners = new Set<() => void>();

function readRawFromStorage(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(STORAGE_KEY) || "";
    }
  } catch {
    /* ignore */
  }
  return memRaw;
}

function writeRawToStorage(json: string): void {
  memRaw = json;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, json);
    }
  } catch {
    /* ignore */
  }
}

function loadInitialStore(): WorkspaceStoreSnapshot {
  try {
    const raw = readRawFromStorage();
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceStoreSnapshot>;
      if (parsed && typeof parsed === "object") {
        const modules: Record<string, ModuleWorkspaceState> = {};
        const rawMods = parsed.modules && typeof parsed.modules === "object" ? parsed.modules : {};
        const modKeys = Object.keys(rawMods);
        for (let i = 0; i < modKeys.length; i++) {
          const k = modKeys[i];
          const m = rawMods[k];
          if (m && typeof m === "object") {
            modules[k] = {
              drafts: m.drafts && typeof m.drafts === "object" ? m.drafts : {},
              panes: m.panes,
              dirty: false, // stan dirty po restarcie nie blokuje nawigacji
              scrollTop: typeof m.scrollTop === "number" ? m.scrollTop : 0,
              updatedAt: typeof m.updatedAt === "number" ? m.updatedAt : Date.now(),
            };
          }
        }
        return {
          modules,
          recents: Array.isArray(parsed.recents) ? parsed.recents.filter((x) => typeof x === "string") : [],
          favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x) => typeof x === "string") : [],
        };
      }
    }
  } catch {
    /* ignore */
  }
  return { modules: {}, recents: [], favorites: [] };
}

let state: WorkspaceStoreSnapshot = loadInitialStore();

function ensureBeforeUnload(): void {
  if (!syncBusWired) {
    syncBusWired = true;
    subscribeWindowSync("workspace:state", () => {
      state = loadInitialStore();
      notify();
    });
  }
  if (beforeUnloadWired || typeof window === "undefined") return;
  beforeUnloadWired = true;
  try {
    window.addEventListener("beforeunload", (e: BeforeUnloadEvent) => {
      flushWorkspaceStateNow();
      if (anyDirty()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  } catch {
    /* ignore */
  }
}

function notify(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* izoluj UI */
    }
  });
}

function serializeForStorage(): string {
  // Nie zapisujemy ulotnej flagi dirty między restartami aplikacji
  const cleanModules: Record<string, ModuleWorkspaceState> = {};
  const keys = Object.keys(state.modules);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const m = state.modules[k];
    cleanModules[k] = {
      drafts: m.drafts || {},
      panes: m.panes,
      scrollTop: m.scrollTop,
      updatedAt: m.updatedAt,
    };
  }
  return JSON.stringify({
    modules: cleanModules,
    recents: state.recents.slice(0, MAX_RECENTS),
    favorites: state.favorites.slice(0, 24),
  });
}

function scheduleFlush(): void {
  ensureBeforeUnload();
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    writeRawToStorage(serializeForStorage());
  }, WRITE_DEBOUNCE_MS);
}

export function flushWorkspaceStateNow(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  writeRawToStorage(serializeForStorage());
  publishWindowSync("workspace:state", { at: Date.now() });
}

export function subscribeWorkspaceState(cb: () => void): () => void {
  ensureBeforeUnload();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getModuleState(moduleId: string): ModuleWorkspaceState {
  const existing = state.modules[moduleId];
  if (existing) return existing;
  return { drafts: {}, dirty: false, scrollTop: 0, updatedAt: 0 };
}

export function patchModuleState(
  moduleId: string,
  patch: Partial<ModuleWorkspaceState>,
): ModuleWorkspaceState {
  const prev = getModuleState(moduleId);
  const next: ModuleWorkspaceState = {
    ...prev,
    ...patch,
    drafts: patch.drafts ? { ...prev.drafts, ...patch.drafts } : prev.drafts,
    updatedAt: Date.now(),
  };
  state = {
    ...state,
    modules: {
      ...state.modules,
      [moduleId]: next,
    },
  };
  scheduleFlush();
  notify();
  return next;
}

export function getDraft<T>(moduleId: string, key: string, fallback: T): T {
  const mod = state.modules[moduleId];
  if (!mod || !mod.drafts || !(key in mod.drafts)) return fallback;
  const val = mod.drafts[key];
  return val === undefined ? fallback : (val as T);
}

export function setDraft<T>(moduleId: string, key: string, value: T): void {
  const prev = getModuleState(moduleId);
  const nextDrafts = { ...prev.drafts, [key]: value };
  patchModuleState(moduleId, { drafts: nextDrafts });
}

/**
 * Hook o API identycznym jak React.useState, lecz przetrzymujący stan poza cyklem życia widoku.
 */
export function usePersistentState<T>(
  moduleId: string,
  key: string,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [val, setVal] = useState<T>(() => getDraft<T>(moduleId, key, initial));

  useEffect(() => {
    setVal(getDraft<T>(moduleId, key, initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId, key]);

  const setPersistent = useCallback(
    (next: T | ((prev: T) => T)) => {
      setVal((prev) => {
        const computed = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        setDraft(moduleId, key, computed);
        return computed;
      });
    },
    [moduleId, key],
  );

  return [val, setPersistent];
}

export function clampPane(val: number, min: number, max: number): number {
  if (typeof val !== "number" || Number.isNaN(val)) return min;
  if (val < min) return min;
  if (val > max) return max;
  return Math.round(val);
}

export function getPaneSizes(moduleId: string, defaults?: Partial<PaneSizesState>): PaneSizesState {
  const base: PaneSizesState = {
    ...DEFAULT_PANE_SIZES,
    ...(defaults || {}),
  };
  const saved = state.modules[moduleId]?.panes;
  if (!saved) return base;
  return {
    left: clampPane(saved.left ?? base.left, 160, 480),
    right: clampPane(saved.right ?? base.right, 200, 560),
    bottom: clampPane(saved.bottom ?? base.bottom, 120, 420),
    leftCollapsed: Boolean(saved.leftCollapsed),
    rightCollapsed: Boolean(saved.rightCollapsed),
    bottomCollapsed: Boolean(saved.bottomCollapsed),
  };
}

export function usePaneSizes(
  moduleId: string,
  defaults?: Partial<PaneSizesState>,
): {
  panes: PaneSizesState;
  setPaneSize: (side: "left" | "right" | "bottom", px: number) => void;
  togglePaneCollapsed: (side: "left" | "right" | "bottom", force?: boolean) => void;
} {
  const [panes, setPanes] = useState<PaneSizesState>(() => getPaneSizes(moduleId, defaults));

  useEffect(() => {
    setPanes(getPaneSizes(moduleId, defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId]);

  const setPaneSize = useCallback(
    (side: "left" | "right" | "bottom", px: number) => {
      const cur = getPaneSizes(moduleId, defaults);
      const min = side === "left" ? 160 : side === "right" ? 200 : 120;
      const max = side === "left" ? 480 : side === "right" ? 560 : 420;
      const next: PaneSizesState = { ...cur, [side]: clampPane(px, min, max) };
      patchModuleState(moduleId, { panes: next });
      setPanes(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moduleId],
  );

  const togglePaneCollapsed = useCallback(
    (side: "left" | "right" | "bottom", force?: boolean) => {
      const cur = getPaneSizes(moduleId, defaults);
      const flagKey =
        side === "left" ? "leftCollapsed" : side === "right" ? "rightCollapsed" : "bottomCollapsed";
      const nextVal = typeof force === "boolean" ? force : !cur[flagKey];
      const next: PaneSizesState = { ...cur, [flagKey]: nextVal };
      patchModuleState(moduleId, { panes: next });
      setPanes(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moduleId],
  );

  return { panes, setPaneSize, togglePaneCollapsed };
}

export function setDirty(moduleId: string, dirty: boolean): void {
  const prev = getModuleState(moduleId);
  if (Boolean(prev.dirty) === Boolean(dirty)) return;
  patchModuleState(moduleId, { dirty: Boolean(dirty) });
}

export function isDirty(moduleId: string): boolean {
  return Boolean(state.modules[moduleId]?.dirty);
}

export function anyDirty(): boolean {
  const keys = Object.keys(state.modules);
  for (let i = 0; i < keys.length; i++) {
    if (state.modules[keys[i]]?.dirty) return true;
  }
  return false;
}

export function saveScroll(moduleId: string, scrollTop: number): void {
  const safe = Math.max(0, Math.round(scrollTop || 0));
  patchModuleState(moduleId, { scrollTop: safe });
}

export function readScroll(moduleId: string): number {
  return Math.max(0, state.modules[moduleId]?.scrollTop || 0);
}

export function recordVisit(screenId: string): void {
  const clean = String(screenId || "").trim();
  if (!clean || clean === "chat") return;
  const filtered = state.recents.filter((id) => id !== clean);
  state = {
    ...state,
    recents: [clean, ...filtered].slice(0, MAX_RECENTS),
  };
  scheduleFlush();
  notify();
}

export function listRecents(limit = 6): string[] {
  return state.recents.slice(0, Math.max(0, limit));
}

export function isFavorite(screenId: string): boolean {
  return state.favorites.indexOf(screenId) >= 0;
}

export function toggleFavorite(screenId: string): boolean {
  const clean = String(screenId || "").trim();
  if (!clean) return false;
  const idx = state.favorites.indexOf(clean);
  let added = false;
  const next = state.favorites.slice();
  if (idx >= 0) {
    next.splice(idx, 1);
  } else {
    next.unshift(clean);
    added = true;
  }
  state = { ...state, favorites: next };
  scheduleFlush();
  notify();
  return added;
}

export function listFavorites(): string[] {
  return state.favorites.slice();
}

export function resetWorkspaceStateForTests(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  state = { modules: {}, recents: [], favorites: [] };
  writeRawToStorage(JSON.stringify(state));
  notify();
}
