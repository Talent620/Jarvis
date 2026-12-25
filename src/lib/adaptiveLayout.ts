/**
 * JARVIS Adaptive Command Center — Silnik Adaptacyjnego Układu i Personalizacji (v3.0)
 *
 * Zarządza rzeczywistymi wymiarami paneli (przeciąganie myszą z ograniczeniami min/max),
 * trybami pracy (Focus, Standard, Operator, Mission Control, Research, Developer, Custom),
 * 2- i 3-panelowym Split-View, trwałym zapisem w localStorage (z debounce 350 ms dla USB 3.0),
 * własnymi profilami użytkownika, eksportem/importem oraz historią ostatnich czynności.
 *
 * 100% zgodny z ES2019 (Chrome 79 / Samsung S9).
 */
import { useEffect, useState } from "react";
import { publishWindowSync, subscribeWindowSync } from "./windowSyncBus";

export type LayoutPresetId =
  | "focus"
  | "standard"
  | "operator"
  | "mission"
  | "research"
  | "developer"
  | "custom";

export type LeftMenuMode = "expanded" | "icons" | "hidden";

export type RightInspectorTab =
  | "overview"
  | "plan"
  | "tasks"
  | "tools"
  | "desktop"
  | "logs"
  | "diagnostics";

export type BottomDrawerTab = "activity" | "logs" | "telemetry" | "commands";

export type SplitModuleId =
  | "galaxy"
  | "tasks"
  | "projects"
  | "pulse"
  | "gpu"
  | "integrations"
  | "desktop"
  | "browser"
  | "plan"
  | "memory"
  | "logs"
  | "diagnostics";

export type MaximizedArea = null | "center" | "right" | "bottom" | "split-0" | "split-1";

export type TextScaleId = "sm" | "md" | "lg" | "xl";
export type DensityId = "compact" | "comfortable" | "spacious";
export type MotionModeId = "normal" | "reduced" | "off";

export interface SplitPaneConfig {
  id: string;
  module: SplitModuleId;
  /** Względna waga szerokości w wierszu głównym (np. 34 z 100). */
  ratio: number;
}

export interface AdaptiveDimensionSnapshot {
  leftWidth: number;
  leftMode: LeftMenuMode;
  centerMaxWidth: number | "full";
  rightOpen: boolean;
  rightWidth: number;
  bottomOpen: boolean;
  bottomHeight: number;
  splitEnabled: boolean;
  mainRatio: number;
  splitPanes: SplitPaneConfig[];
}

export interface SavedLayoutProfile {
  id: string;
  name: string;
  createdAt: number;
  snapshot: AdaptiveDimensionSnapshot & {
    preset: LayoutPresetId;
    rightTab: RightInspectorTab;
    bottomTab: BottomDrawerTab;
  };
}

export interface RecentUiAction {
  id: string;
  label: string;
  kind: "screen" | "split" | "preset" | "command" | "help" | "tool";
  target: string;
  at: number;
}

export interface AdaptiveLayoutConfig {
  version: 3;
  preset: LayoutPresetId;
  leftWidth: number;
  leftMode: LeftMenuMode;
  centerMaxWidth: number | "full";
  rightOpen: boolean;
  rightWidth: number;
  rightPinned: boolean;
  rightTab: RightInspectorTab;
  bottomOpen: boolean;
  bottomHeight: number;
  bottomTab: BottomDrawerTab;
  maximizedArea: MaximizedArea;
  previousSnapshot: AdaptiveDimensionSnapshot | null;
  split: {
    enabled: boolean;
    mainRatio: number;
    panes: SplitPaneConfig[];
  };
  nav: {
    collapsedCategories: Record<string, boolean>;
    hiddenModules: string[];
    quickActionIds: string[];
  };
  prefs: {
    textScale: TextScaleId;
    density: DensityId;
    animations: MotionModeId;
    autoContextRightPanel: boolean;
    showQuickActionsBar: boolean;
    showExecutionFlow: boolean;
    showTelemetryStrip: boolean;
  };
  profiles: SavedLayoutProfile[];
  recentActions: RecentUiAction[];
}

export interface LayoutPresetMeta {
  id: LayoutPresetId;
  label: string;
  shortLabel: string;
  shortcut: string;
  description: string;
  apply: Partial<AdaptiveDimensionSnapshot> & {
    rightTab?: RightInspectorTab;
    bottomTab?: BottomDrawerTab;
    showQuickActionsBar?: boolean;
  };
}

export const LAYOUT_LIMITS = {
  leftMin: 196,
  leftMax: 380,
  leftCollapsedPx: 62,
  rightMin: 280,
  rightMax: 620,
  bottomMin: 130,
  bottomMax: 420,
  centerMin: 680,
  centerMax: 1600,
  minAreaRatio: 20,
};

export const SPLIT_MODULE_LABELS: Record<SplitModuleId, string> = {
  galaxy: "Galaktyka 3D",
  tasks: "Zadania",
  projects: "Projekty",
  pulse: "Puls Dnia",
  gpu: "GPU Hub",
  integrations: "Integracje",
  desktop: "Desktop Operator",
  browser: "Przeglądarka & Web",
  plan: "Plan & Autonomia",
  memory: "Pamięć i Fakty",
  logs: "Logi & Routing",
  diagnostics: "Diagnostyka & 0 PLN",
};

export const QUICK_ACTION_CATALOG: Array<{ id: string; label: string; kind: "screen" | "split" | "action"; target: string }> = [
  { id: "qa-live", label: "Rozmowa Live", kind: "action", target: "live" },
  { id: "qa-tasks", label: "Zadania", kind: "split", target: "tasks" },
  { id: "qa-desktop", label: "Pod kursorem AR", kind: "action", target: "foveated" },
  { id: "qa-browser", label: "Browser Op", kind: "screen", target: "browserOperator" },
  { id: "qa-autonomy", label: "Autonomia", kind: "screen", target: "goalStatus" },
  { id: "qa-forge", label: "Jarvis Forge", kind: "screen", target: "forge" },
  { id: "qa-integrations", label: "Integracje", kind: "screen", target: "integrations" },
  { id: "qa-guardian", label: "Diagnostyka", kind: "action", target: "guardian" },
];

export const LAYOUT_PRESETS: LayoutPresetMeta[] = [
  {
    id: "focus",
    label: "Focus — maksymalna przestrzeń na rozmowę",
    shortLabel: "Focus",
    shortcut: "Alt+1",
    description: "Ukrywa panele boczne i dolne, oddając niemal cały ekran na rozmowę i koncentrację.",
    apply: {
      leftMode: "icons",
      centerMaxWidth: 960,
      rightOpen: false,
      bottomOpen: false,
      splitEnabled: false,
      showQuickActionsBar: false,
    },
  },
  {
    id: "standard",
    label: "Standard — czysty ekran dowodzenia",
    shortLabel: "Standard",
    shortcut: "Alt+2",
    description: "Wygodne menu kategorii po lewej, szeroka rozmowa pośrodku i prawy panel ukryty do jednego kliknięcia.",
    apply: {
      leftMode: "expanded",
      leftWidth: 244,
      centerMaxWidth: 1120,
      rightOpen: false,
      bottomOpen: false,
      splitEnabled: false,
      showQuickActionsBar: true,
    },
  },
  {
    id: "operator",
    label: "Operator — rozmowa i narzędzia pulpitu",
    shortLabel: "Operator",
    shortcut: "Alt+3",
    description: "Kompaktowe menu ikon, pełna szerokość czatu + kontekstowy panel Desktop / Narzędzia po prawej.",
    apply: {
      leftMode: "icons",
      centerMaxWidth: "full",
      rightOpen: true,
      rightWidth: 372,
      rightTab: "desktop",
      bottomOpen: false,
      splitEnabled: false,
      showQuickActionsBar: true,
    },
  },
  {
    id: "mission",
    label: "Mission Control — zadania, plan i postęp",
    shortLabel: "Mission Control",
    shortcut: "Alt+4",
    description: "Czat + panel zadań Split-View + prawy inspektor planu oraz dolna oś aktywności.",
    apply: {
      leftMode: "icons",
      centerMaxWidth: "full",
      rightOpen: true,
      rightWidth: 360,
      rightTab: "plan",
      bottomOpen: true,
      bottomHeight: 190,
      bottomTab: "activity",
      splitEnabled: true,
      mainRatio: 54,
      splitPanes: [{ id: "pane-1", module: "tasks", ratio: 46 }],
      showQuickActionsBar: true,
    },
  },
  {
    id: "research",
    label: "Research — 3-panelowa analiza źródeł i sieci",
    shortLabel: "Research",
    shortcut: "Alt+5",
    description: "Trzy równoległe obszary: Rozmowa + Przeglądarka/Pamięć + Plan i źródła po prawej.",
    apply: {
      leftMode: "icons",
      centerMaxWidth: "full",
      rightOpen: true,
      rightWidth: 356,
      rightTab: "overview",
      bottomOpen: false,
      splitEnabled: true,
      mainRatio: 38,
      splitPanes: [
        { id: "pane-1", module: "browser", ratio: 34 },
        { id: "pane-2", module: "memory", ratio: 28 },
      ],
      showQuickActionsBar: true,
    },
  },
  {
    id: "developer",
    label: "Developer — terminal, logi i diagnostyka",
    shortLabel: "Developer",
    shortcut: "Alt+6",
    description: "Układ inżynierski z otwartym panelem dolnym (Logi & Telemetria 0 PLN) oraz diagnostyką.",
    apply: {
      leftMode: "expanded",
      leftWidth: 236,
      centerMaxWidth: "full",
      rightOpen: true,
      rightWidth: 396,
      rightTab: "diagnostics",
      bottomOpen: true,
      bottomHeight: 210,
      bottomTab: "logs",
      splitEnabled: false,
      mainRatio: 60,
      splitPanes: [{ id: "pane-1", module: "tasks", ratio: 40 }],
      showQuickActionsBar: true,
    },
  },
  {
    id: "custom",
    label: "Custom — własny układ użytkownika",
    shortLabel: "Custom",
    shortcut: "",
    description: "Dowolnie dostosowane szerokości, tryby paneli i układ Split-View.",
    apply: {},
  },
];

const STORAGE_KEY = "jarvis.adaptive.layout.v3";
const WRITE_DEBOUNCE_MS = 350;

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function defaultQuickActionIds(): string[] {
  return ["qa-live", "qa-tasks", "qa-desktop", "qa-browser", "qa-autonomy", "qa-integrations"];
}

export function createDefaultAdaptiveLayout(): AdaptiveLayoutConfig {
  return {
    version: 3,
    preset: "standard",
    leftWidth: 244,
    leftMode: "icons",
    centerMaxWidth: 1240,
    rightOpen: false,
    rightWidth: 372,
    rightPinned: false,
    rightTab: "overview",
    bottomOpen: false,
    bottomHeight: 210,
    bottomTab: "activity",
    maximizedArea: null,
    previousSnapshot: null,
    split: {
      enabled: false,
      mainRatio: 54,
      panes: [{ id: "pane-1", module: "tasks", ratio: 46 }],
    },
    nav: {
      collapsedCategories: {},
      hiddenModules: [],
      quickActionIds: defaultQuickActionIds(),
    },
    prefs: {
      textScale: "md",
      density: "comfortable",
      animations: "reduced",
      autoContextRightPanel: false,
      showQuickActionsBar: true,
      showExecutionFlow: true,
      showTelemetryStrip: true,
    },
    profiles: [],
    recentActions: [],
  };
}

function normalizeSplitPanes(rawMainRatio: number, rawPanes: SplitPaneConfig[]): { mainRatio: number; panes: SplitPaneConfig[] } {
  const limited = (Array.isArray(rawPanes) ? rawPanes : []).slice(0, 2);
  if (limited.length === 0) {
    return { mainRatio: 54, panes: [{ id: "pane-1", module: "tasks", ratio: 46 }] };
  }
  const cleanPanes: SplitPaneConfig[] = limited.map((p, idx) => ({
    id: typeof p?.id === "string" && p.id ? p.id : `pane-${idx + 1}`,
    module: p?.module && SPLIT_MODULE_LABELS[p.module] ? p.module : idx === 0 ? "tasks" : "plan",
    ratio: clampNumber(p?.ratio ?? (limited.length === 1 ? 46 : 28), LAYOUT_LIMITS.minAreaRatio, 65, 30),
  }));
  let main = clampNumber(rawMainRatio, LAYOUT_LIMITS.minAreaRatio, 70, limited.length === 1 ? 54 : 40);
  const sum = main + cleanPanes.reduce((acc, p) => acc + p.ratio, 0);
  if (sum !== 100 && sum > 0) {
    const scale = 100 / sum;
    main = Math.max(LAYOUT_LIMITS.minAreaRatio, Math.round(main * scale));
    let used = main;
    for (let i = 0; i < cleanPanes.length; i++) {
      if (i === cleanPanes.length - 1) {
        cleanPanes[i].ratio = Math.max(LAYOUT_LIMITS.minAreaRatio, 100 - used);
      } else {
        const scaled = Math.max(LAYOUT_LIMITS.minAreaRatio, Math.round(cleanPanes[i].ratio * scale));
        cleanPanes[i].ratio = scaled;
        used += scaled;
      }
    }
    const finalDiff = 100 - (main + cleanPanes.reduce((acc, p) => acc + p.ratio, 0));
    if (finalDiff !== 0) {
      main = Math.max(LAYOUT_LIMITS.minAreaRatio, main + finalDiff);
    }
  }
  return { mainRatio: main, panes: cleanPanes };
}

function sanitizeConfig(raw: unknown): AdaptiveLayoutConfig {
  const base = createDefaultAdaptiveLayout();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<AdaptiveLayoutConfig>;

  const validPreset = LAYOUT_PRESETS.some((p) => p.id === r.preset) ? (r.preset as LayoutPresetId) : base.preset;
  const validLeftMode: LeftMenuMode =
    r.leftMode === "expanded" || r.leftMode === "icons" || r.leftMode === "hidden" ? r.leftMode : base.leftMode;
  const validCenter: number | "full" =
    r.centerMaxWidth === "full"
      ? "full"
      : clampNumber(Number(r.centerMaxWidth ?? base.centerMaxWidth), LAYOUT_LIMITS.centerMin, LAYOUT_LIMITS.centerMax, 1120);

  const normSplit = normalizeSplitPanes(
    r.split?.mainRatio ?? base.split.mainRatio,
    r.split?.panes ?? base.split.panes,
  );

  const collapsedCategories: Record<string, boolean> = {};
  if (r.nav?.collapsedCategories && typeof r.nav.collapsedCategories === "object") {
    const keys = Object.keys(r.nav.collapsedCategories);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (typeof r.nav.collapsedCategories[k] === "boolean") {
        collapsedCategories[k] = r.nav.collapsedCategories[k];
      }
    }
  }

  return {
    version: 3,
    preset: validPreset,
    leftWidth: clampNumber(r.leftWidth ?? base.leftWidth, LAYOUT_LIMITS.leftMin, LAYOUT_LIMITS.leftMax, base.leftWidth),
    leftMode: validLeftMode,
    centerMaxWidth: validCenter,
    rightOpen: Boolean(r.rightOpen),
    rightWidth: clampNumber(r.rightWidth ?? base.rightWidth, LAYOUT_LIMITS.rightMin, LAYOUT_LIMITS.rightMax, base.rightWidth),
    rightPinned: Boolean(r.rightPinned),
    rightTab:
      r.rightTab === "overview" ||
      r.rightTab === "plan" ||
      r.rightTab === "tasks" ||
      r.rightTab === "tools" ||
      r.rightTab === "desktop" ||
      r.rightTab === "logs" ||
      r.rightTab === "diagnostics"
        ? r.rightTab
        : base.rightTab,
    bottomOpen: Boolean(r.bottomOpen),
    bottomHeight: clampNumber(
      r.bottomHeight ?? base.bottomHeight,
      LAYOUT_LIMITS.bottomMin,
      LAYOUT_LIMITS.bottomMax,
      base.bottomHeight,
    ),
    bottomTab:
      r.bottomTab === "activity" || r.bottomTab === "logs" || r.bottomTab === "telemetry" || r.bottomTab === "commands"
        ? r.bottomTab
        : base.bottomTab,
    maximizedArea:
      r.maximizedArea === "center" ||
      r.maximizedArea === "right" ||
      r.maximizedArea === "bottom" ||
      r.maximizedArea === "split-0" ||
      r.maximizedArea === "split-1"
        ? r.maximizedArea
        : null,
    previousSnapshot: r.previousSnapshot || null,
    split: {
      enabled:
        Boolean(r.split?.enabled) &&
        !(
          r.preset === "developer" &&
          Boolean(r.bottomOpen) &&
          (r.bottomTab === "logs" || !r.bottomTab) &&
          normSplit.panes.length === 1 &&
          normSplit.panes[0]?.module === "logs"
        ),
      mainRatio: normSplit.mainRatio,
      panes: normSplit.panes,
    },
    nav: {
      collapsedCategories,
      hiddenModules: Array.isArray(r.nav?.hiddenModules)
        ? r.nav!.hiddenModules.filter((x): x is string => typeof x === "string")
        : [],
      quickActionIds: Array.isArray(r.nav?.quickActionIds) && r.nav!.quickActionIds.length > 0
        ? r.nav!.quickActionIds.filter((x): x is string => typeof x === "string")
        : defaultQuickActionIds(),
    },
    prefs: {
      textScale:
        r.prefs?.textScale === "sm" || r.prefs?.textScale === "md" || r.prefs?.textScale === "lg" || r.prefs?.textScale === "xl"
          ? r.prefs.textScale
          : "md",
      density:
        r.prefs?.density === "compact" || r.prefs?.density === "comfortable" || r.prefs?.density === "spacious"
          ? r.prefs.density
          : "comfortable",
      animations:
        r.prefs?.animations === "normal" || r.prefs?.animations === "reduced" || r.prefs?.animations === "off"
          ? r.prefs.animations
          : "normal",
      autoContextRightPanel: r.prefs?.autoContextRightPanel !== false,
      showQuickActionsBar: r.prefs?.showQuickActionsBar !== false,
      showExecutionFlow: r.prefs?.showExecutionFlow !== false,
      showTelemetryStrip: r.prefs?.showTelemetryStrip !== false,
    },
    profiles: Array.isArray(r.profiles) ? r.profiles.slice(0, 16) : [],
    recentActions: Array.isArray(r.recentActions) ? r.recentActions.slice(0, 20) : [],
  };
}

let loaded = false;
let cache: AdaptiveLayoutConfig = createDefaultAdaptiveLayout();
let writeTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(cfg: AdaptiveLayoutConfig) => void>();

function loadFromDisk(): AdaptiveLayoutConfig {
  if (loaded) return cache;
  loaded = true;
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        cache = sanitizeConfig(JSON.parse(raw));
      } else if (typeof window !== "undefined" && window.innerWidth >= 1120 && window.innerWidth < 1440) {
        // Na węższym desktopie (np. 1366x768) sensowny start bez ścisku: tryb ikon po lewej
        cache.leftMode = "icons";
      }
    }
  } catch {
    cache = createDefaultAdaptiveLayout();
  }
  return cache;
}

export function applyAdaptiveLayoutCssVars(cfg: AdaptiveLayoutConfig): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const activeRailPx =
    cfg.leftMode === "hidden"
      ? 0
      : cfg.leftMode === "icons"
        ? LAYOUT_LIMITS.leftCollapsedPx
        : cfg.leftWidth;

  root.style.setProperty("--acc-active-rail-w", `${activeRailPx}px`);
  root.style.setProperty("--acc-left-w", `${cfg.leftWidth}px`);
  root.style.setProperty("--acc-right-w", `${cfg.rightOpen ? cfg.rightWidth : 0}px`);
  root.style.setProperty("--acc-bottom-h", `${cfg.bottomOpen ? cfg.bottomHeight : 0}px`);
  root.style.setProperty(
    "--acc-center-max-w",
    cfg.centerMaxWidth === "full" ? "100%" : `${cfg.centerMaxWidth}px`,
  );

  if (document.body) {
    document.body.setAttribute("data-acc-text", cfg.prefs.textScale);
    document.body.setAttribute("data-acc-density", cfg.prefs.density);
    document.body.setAttribute("data-acc-motion", cfg.prefs.animations);
    document.body.setAttribute("data-acc-preset", cfg.preset);
  }
}

function scheduleSave(): void {
  if (writeTimer !== null) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    flushAdaptiveLayoutNow();
  }, WRITE_DEBOUNCE_MS);
}

function emitAndSave(): void {
  cache = sanitizeConfig(cache);
  applyAdaptiveLayoutCssVars(cache);
  scheduleSave();
  listeners.forEach((fn) => {
    try {
      fn(cache);
    } catch {
      /* ignore listener errors */
    }
  });
}

export function flushAdaptiveLayoutNow(): void {
  if (writeTimer !== null) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(loadFromDisk()));
      publishWindowSync("layout:config", { preset: cache?.preset || "standard" });
    }
  } catch {
    /* ignore quota errors */
  }
}

let layoutSyncWired = false;
function ensureLayoutSync(): void {
  if (layoutSyncWired) return;
  layoutSyncWired = true;
  subscribeWindowSync("layout:config", () => {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return;
      cache = sanitizeConfig(JSON.parse(raw));
      applyAdaptiveLayoutCssVars(cache);
      listeners.forEach((fn) => {
        try {
          fn(cache!);
        } catch {
          /* ignore */
        }
      });
    } catch {
      /* ignore */
    }
  });
}

export function getAdaptiveLayout(): AdaptiveLayoutConfig {
  ensureLayoutSync();
  return loadFromDisk();
}

export function subscribeAdaptiveLayout(fn: (cfg: AdaptiveLayoutConfig) => void): () => void {
  ensureLayoutSync();
  loadFromDisk();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useAdaptiveLayout(): AdaptiveLayoutConfig {
  const [cfg, setCfg] = useState<AdaptiveLayoutConfig>(() => {
    const cur = getAdaptiveLayout();
    applyAdaptiveLayoutCssVars(cur);
    return cur;
  });

  useEffect(() => {
    applyAdaptiveLayoutCssVars(getAdaptiveLayout());
    return subscribeAdaptiveLayout((next) => setCfg({ ...next }));
  }, []);

  return cfg;
}

export function captureDimensionSnapshot(cfg: AdaptiveLayoutConfig = loadFromDisk()): AdaptiveDimensionSnapshot {
  return {
    leftWidth: cfg.leftWidth,
    leftMode: cfg.leftMode,
    centerMaxWidth: cfg.centerMaxWidth,
    rightOpen: cfg.rightOpen,
    rightWidth: cfg.rightWidth,
    bottomOpen: cfg.bottomOpen,
    bottomHeight: cfg.bottomHeight,
    splitEnabled: cfg.split.enabled,
    mainRatio: cfg.split.mainRatio,
    splitPanes: cfg.split.panes.map((p) => ({ ...p })),
  };
}

function rememberSnapshotBeforeManualChange(cur: AdaptiveLayoutConfig): AdaptiveDimensionSnapshot {
  return cur.previousSnapshot || captureDimensionSnapshot(cur);
}

export function applyLayoutPreset(presetId: LayoutPresetId): AdaptiveLayoutConfig {
  const cur = loadFromDisk();
  const meta = LAYOUT_PRESETS.find((p) => p.id === presetId);
  if (!meta) return cur;

  if (presetId === "custom") {
    cache = { ...cur, preset: "custom" };
    emitAndSave();
    return cache;
  }

  const prevSnap = captureDimensionSnapshot(cur);
  const a = meta.apply;
  const nextPanes = a.splitPanes ? a.splitPanes.map((p) => ({ ...p })) : cur.split.panes;
  const norm = normalizeSplitPanes(a.mainRatio ?? cur.split.mainRatio, nextPanes);

  cache = {
    ...cur,
    preset: presetId,
    maximizedArea: null,
    previousSnapshot: prevSnap,
    leftMode: a.leftMode ?? cur.leftMode,
    leftWidth: a.leftWidth ?? cur.leftWidth,
    centerMaxWidth: a.centerMaxWidth ?? cur.centerMaxWidth,
    rightOpen: a.rightOpen !== undefined ? a.rightOpen : cur.rightOpen,
    rightWidth: a.rightWidth ?? cur.rightWidth,
    rightTab: a.rightTab ?? cur.rightTab,
    bottomOpen: a.bottomOpen !== undefined ? a.bottomOpen : cur.bottomOpen,
    bottomHeight: a.bottomHeight ?? cur.bottomHeight,
    bottomTab: a.bottomTab ?? cur.bottomTab,
    split: {
      enabled: a.splitEnabled !== undefined ? a.splitEnabled : cur.split.enabled,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
    prefs: {
      ...cur.prefs,
      showQuickActionsBar: a.showQuickActionsBar !== undefined ? a.showQuickActionsBar : cur.prefs.showQuickActionsBar,
    },
  };
  emitAndSave();
  return cache;
}

export function toggleFocusPreset(): AdaptiveLayoutConfig {
  const cur = loadFromDisk();
  if (cur.preset === "focus") {
    if (cur.previousSnapshot) {
      return restorePreviousDimensions();
    }
    return applyLayoutPreset("standard");
  }
  return applyLayoutPreset("focus");
}

export function restorePreviousDimensions(): AdaptiveLayoutConfig {
  const cur = loadFromDisk();
  if (!cur.previousSnapshot) return cur;
  const snap = cur.previousSnapshot;
  const norm = normalizeSplitPanes(snap.mainRatio, snap.splitPanes);
  cache = {
    ...cur,
    preset: "custom",
    maximizedArea: null,
    leftWidth: snap.leftWidth,
    leftMode: snap.leftMode,
    centerMaxWidth: snap.centerMaxWidth,
    rightOpen: snap.rightOpen,
    rightWidth: snap.rightWidth,
    bottomOpen: snap.bottomOpen,
    bottomHeight: snap.bottomHeight,
    split: {
      enabled: snap.splitEnabled,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
    previousSnapshot: null,
  };
  emitAndSave();
  return cache;
}

export function setLeftMenuWidth(widthPx: number, markCustom = true): void {
  const cur = loadFromDisk();
  const nextW = clampNumber(widthPx, LAYOUT_LIMITS.leftMin, LAYOUT_LIMITS.leftMax, cur.leftWidth);
  cache = {
    ...cur,
    preset: markCustom ? "custom" : cur.preset,
    leftMode: "expanded",
    leftWidth: nextW,
    previousSnapshot: rememberSnapshotBeforeManualChange(cur),
  };
  emitAndSave();
}

export function setLeftMenuMode(mode: LeftMenuMode): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    leftMode: mode,
    previousSnapshot: rememberSnapshotBeforeManualChange(cur),
  };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("jarvis.rail.collapsed", mode === "icons" ? "1" : "0");
    }
  } catch {
    /* ignore */
  }
  emitAndSave();
}

export function setCenterMaxWidth(width: number | "full"): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    preset: "custom",
    centerMaxWidth:
      width === "full" ? "full" : clampNumber(width, LAYOUT_LIMITS.centerMin, LAYOUT_LIMITS.centerMax, 1120),
    previousSnapshot: rememberSnapshotBeforeManualChange(cur),
  };
  emitAndSave();
}

export function setRightPanelOpen(open: boolean, tab?: RightInspectorTab): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    rightOpen: open,
    rightTab: tab || cur.rightTab,
    maximizedArea: !open && cur.maximizedArea === "right" ? null : cur.maximizedArea,
  };
  emitAndSave();
}

export function setRightPanelWidth(widthPx: number): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    preset: "custom",
    rightOpen: true,
    rightWidth: clampNumber(widthPx, LAYOUT_LIMITS.rightMin, LAYOUT_LIMITS.rightMax, cur.rightWidth),
    previousSnapshot: rememberSnapshotBeforeManualChange(cur),
  };
  emitAndSave();
}

export function setRightPanelPinned(pinned: boolean): void {
  const cur = loadFromDisk();
  cache = { ...cur, rightPinned: pinned };
  emitAndSave();
}

export function setRightPanelTab(tab: RightInspectorTab): void {
  const cur = loadFromDisk();
  cache = { ...cur, rightTab: tab, rightOpen: true };
  emitAndSave();
}

export function setBottomPanelOpen(open: boolean, tab?: BottomDrawerTab): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    bottomOpen: open,
    bottomTab: tab || cur.bottomTab,
    maximizedArea: !open && cur.maximizedArea === "bottom" ? null : cur.maximizedArea,
  };
  emitAndSave();
}

export function setBottomPanelHeight(heightPx: number): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    preset: "custom",
    bottomOpen: true,
    bottomHeight: clampNumber(heightPx, LAYOUT_LIMITS.bottomMin, LAYOUT_LIMITS.bottomMax, cur.bottomHeight),
    previousSnapshot: rememberSnapshotBeforeManualChange(cur),
  };
  emitAndSave();
}

export function setBottomPanelTab(tab: BottomDrawerTab): void {
  const cur = loadFromDisk();
  cache = { ...cur, bottomTab: tab, bottomOpen: true };
  emitAndSave();
}

export function toggleMaximizeArea(area: Exclude<MaximizedArea, null>): void {
  const cur = loadFromDisk();
  if (cur.maximizedArea === area) {
    cache = { ...cur, maximizedArea: null };
  } else {
    cache = {
      ...cur,
      previousSnapshot: cur.previousSnapshot || captureDimensionSnapshot(cur),
      maximizedArea: area,
    };
  }
  emitAndSave();
}

export function setSplitEnabled(enabled: boolean, firstModule?: SplitModuleId): void {
  const cur = loadFromDisk();
  const panes = cur.split.panes.length > 0 ? cur.split.panes.map((p) => ({ ...p })) : [{ id: "pane-1", module: "tasks" as SplitModuleId, ratio: 46 }];
  if (firstModule) {
    panes[0].module = firstModule;
  }
  const norm = normalizeSplitPanes(cur.split.mainRatio, panes);
  cache = {
    ...cur,
    split: {
      enabled,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
    maximizedArea: !enabled && (cur.maximizedArea === "split-0" || cur.maximizedArea === "split-1") ? null : cur.maximizedArea,
  };
  emitAndSave();
}

export function addSplitPane(module: SplitModuleId = "plan"): void {
  const cur = loadFromDisk();
  if (cur.split.panes.length >= 2) {
    cache = {
      ...cur,
      split: {
        ...cur.split,
        enabled: true,
        panes: [cur.split.panes[0], { ...cur.split.panes[1], module }],
      },
    };
    emitAndSave();
    return;
  }
  const id = `pane-${Date.now().toString(36)}`;
  const nextPanes: SplitPaneConfig[] = [
    { ...cur.split.panes[0], ratio: 32 },
    { id, module, ratio: 28 },
  ];
  const norm = normalizeSplitPanes(40, nextPanes);
  cache = {
    ...cur,
    preset: "custom",
    split: {
      enabled: true,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
  };
  emitAndSave();
}

export function removeSplitPane(index: number): void {
  const cur = loadFromDisk();
  if (cur.split.panes.length <= 1) {
    setSplitEnabled(false);
    return;
  }
  const remaining = cur.split.panes.filter((_, i) => i !== index);
  const norm = normalizeSplitPanes(54, remaining);
  cache = {
    ...cur,
    preset: "custom",
    maximizedArea: null,
    split: {
      enabled: true,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
  };
  emitAndSave();
}

export function setSplitPaneModule(index: number, module: SplitModuleId): void {
  const cur = loadFromDisk();
  const panes = cur.split.panes.map((p, i) => (i === index ? { ...p, module } : p));
  cache = {
    ...cur,
    split: {
      ...cur.split,
      enabled: true,
      panes,
    },
  };
  emitAndSave();
}

export function swapSplitPanes(idxA: number, idxB: number): void {
  const cur = loadFromDisk();
  const panes = cur.split.panes.map((p) => ({ ...p }));
  if (idxA < 0 || idxB < 0 || idxA >= panes.length || idxB >= panes.length || idxA === idxB) return;
  const tmpMod = panes[idxA].module;
  panes[idxA].module = panes[idxB].module;
  panes[idxB].module = tmpMod;
  cache = {
    ...cur,
    preset: "custom",
    split: { ...cur.split, panes },
  };
  emitAndSave();
}

/** Zmienia proporcję pomiędzy kolumną `leftBoundaryIdx` (0 = główny ↔ pane[0], 1 = pane[0] ↔ pane[1]). */
export function resizeSplitBoundary(boundaryIdx: 0 | 1, deltaPx: number, stageWidthPx: number): void {
  const cur = loadFromDisk();
  const safeStage = Math.max(480, stageWidthPx || 1200);
  const deltaRatio = (deltaPx / safeStage) * 100;
  const minR = LAYOUT_LIMITS.minAreaRatio;
  const panes = cur.split.panes.map((p) => ({ ...p }));
  let mainRatio = cur.split.mainRatio;

  if (boundaryIdx === 0 && panes[0]) {
    const combined = mainRatio + panes[0].ratio;
    const nextMain = clampNumber(mainRatio + deltaRatio, minR, combined - minR, mainRatio);
    mainRatio = nextMain;
    panes[0].ratio = combined - nextMain;
  } else if (boundaryIdx === 1 && panes[0] && panes[1]) {
    const combined = panes[0].ratio + panes[1].ratio;
    const nextFirst = clampNumber(panes[0].ratio + deltaRatio, minR, combined - minR, panes[0].ratio);
    panes[0].ratio = nextFirst;
    panes[1].ratio = combined - nextFirst;
  }

  const norm = normalizeSplitPanes(mainRatio, panes);
  cache = {
    ...cur,
    preset: "custom",
    split: {
      ...cur.split,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
  };
  emitAndSave();
}

export function applySplitComboPreset(modules: SplitModuleId[]): void {
  const clean = modules.filter((m) => Boolean(SPLIT_MODULE_LABELS[m])).slice(0, 2);
  if (clean.length === 0) return;
  const cur = loadFromDisk();
  const panes: SplitPaneConfig[] = clean.map((m, idx) => ({
    id: `pane-${idx + 1}`,
    module: m,
    ratio: clean.length === 1 ? 46 : idx === 0 ? 32 : 28,
  }));
  const norm = normalizeSplitPanes(clean.length === 1 ? 54 : 40, panes);
  cache = {
    ...cur,
    preset: "custom",
    split: {
      enabled: true,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
  };
  emitAndSave();
}

export function toggleNavCategoryCollapsed(catId: string): void {
  const cur = loadFromDisk();
  const next = { ...cur.nav.collapsedCategories };
  next[catId] = !next[catId];
  cache = {
    ...cur,
    nav: {
      ...cur.nav,
      collapsedCategories: next,
    },
  };
  emitAndSave();
}

export function setModuleHidden(moduleId: string, hidden: boolean): void {
  const cur = loadFromDisk();
  const set = new Set(cur.nav.hiddenModules);
  if (hidden) set.add(moduleId);
  else set.delete(moduleId);
  cache = {
    ...cur,
    nav: {
      ...cur.nav,
      hiddenModules: Array.from(set),
    },
  };
  emitAndSave();
}

export function toggleQuickActionItem(actionId: string): void {
  const cur = loadFromDisk();
  const exists = cur.nav.quickActionIds.indexOf(actionId) >= 0;
  const next = exists
    ? cur.nav.quickActionIds.filter((id) => id !== actionId)
    : [...cur.nav.quickActionIds, actionId].slice(0, 10);
  cache = {
    ...cur,
    nav: {
      ...cur.nav,
      quickActionIds: next.length > 0 ? next : ["qa-live"],
    },
  };
  emitAndSave();
}

export function updateLayoutPrefs(patch: Partial<AdaptiveLayoutConfig["prefs"]>): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    prefs: {
      ...cur.prefs,
      ...patch,
    },
  };
  emitAndSave();
}

export function saveNamedLayoutProfile(rawName: string): SavedLayoutProfile | null {
  const name = String(rawName || "").trim().slice(0, 40);
  if (!name) return null;
  const cur = loadFromDisk();
  const profile: SavedLayoutProfile = {
    id: `prof-${Date.now().toString(36)}`,
    name,
    createdAt: Date.now(),
    snapshot: {
      ...captureDimensionSnapshot(cur),
      preset: cur.preset,
      rightTab: cur.rightTab,
      bottomTab: cur.bottomTab,
    },
  };
  const others = cur.profiles.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
  cache = {
    ...cur,
    profiles: [profile, ...others].slice(0, 12),
  };
  emitAndSave();
  return profile;
}

export function applyNamedLayoutProfile(profileId: string): boolean {
  const cur = loadFromDisk();
  const found = cur.profiles.find((p) => p.id === profileId);
  if (!found) return false;
  const snap = found.snapshot;
  const norm = normalizeSplitPanes(snap.mainRatio, snap.splitPanes);
  cache = {
    ...cur,
    previousSnapshot: captureDimensionSnapshot(cur),
    preset: snap.preset || "custom",
    leftWidth: snap.leftWidth,
    leftMode: snap.leftMode,
    centerMaxWidth: snap.centerMaxWidth,
    rightOpen: snap.rightOpen,
    rightWidth: snap.rightWidth,
    rightTab: snap.rightTab || cur.rightTab,
    bottomOpen: snap.bottomOpen,
    bottomHeight: snap.bottomHeight,
    bottomTab: snap.bottomTab || cur.bottomTab,
    maximizedArea: null,
    split: {
      enabled: snap.splitEnabled,
      mainRatio: norm.mainRatio,
      panes: norm.panes,
    },
  };
  emitAndSave();
  return true;
}

export function deleteNamedLayoutProfile(profileId: string): void {
  const cur = loadFromDisk();
  cache = {
    ...cur,
    profiles: cur.profiles.filter((p) => p.id !== profileId),
  };
  emitAndSave();
}

export function recordRecentUiAction(
  label: string,
  kind: RecentUiAction["kind"],
  target: string,
): void {
  const cleanLabel = String(label || "").trim();
  const cleanTarget = String(target || "").trim();
  if (!cleanLabel || !cleanTarget) return;
  const cur = loadFromDisk();
  const entry: RecentUiAction = {
    id: `${kind}:${cleanTarget}`,
    label: cleanLabel,
    kind,
    target: cleanTarget,
    at: Date.now(),
  };
  const next = [entry, ...cur.recentActions.filter((x) => x.id !== entry.id)].slice(0, 16);
  cache = { ...cur, recentActions: next };
  emitAndSave();
}

export function exportAdaptiveLayoutJson(): string {
  return JSON.stringify(loadFromDisk(), null, 2);
}

export function importAdaptiveLayoutJson(rawJson: string): { ok: boolean; error?: string } {
  try {
    const parsed = JSON.parse(String(rawJson || ""));
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Plik nie zawiera poprawnego obiektu JSON konfiguracji." };
    }
    cache = sanitizeConfig(parsed);
    emitAndSave();
    flushAdaptiveLayoutNow();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Niepoprawna składnia JSON." };
  }
}

export function resetAdaptiveLayoutToDefaults(): AdaptiveLayoutConfig {
  const prevProfiles = loadFromDisk().profiles;
  cache = { ...createDefaultAdaptiveLayout(), profiles: prevProfiles };
  emitAndSave();
  flushAdaptiveLayoutNow();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("jarvis.rail.collapsed");
    }
  } catch {
    /* ignore */
  }
  return cache;
}

export function resetAdaptiveLayoutForTests(): void {
  if (writeTimer !== null) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  loaded = false;
  cache = createDefaultAdaptiveLayout();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
}
