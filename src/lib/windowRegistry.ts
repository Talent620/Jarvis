/**
 * JARVIS 7.0 — Rejestr Modułów Okienkowych Renderera (windowRegistry)
 *
 * Wspólne źródło prawdy dla otwierania modułów w osobnych oknach Electron,
 * preferencji Multi-Window, globalnego skalowania UI (100/110/125%) oraz
 * listy aktywnych okien.
 *
 * 100% ES2019 safe.
 */
import { useEffect, useState } from "react";
import {
  isDesktop,
  listModuleWindowsOnPc,
  openModuleWindowOnPc,
  subscribeModuleWindowsChanged,
  type DesktopWindowInfo,
} from "./desktop";
import { publishWindowSync, subscribeWindowSync } from "./windowSyncBus";

export type UiScalePct = 100 | 110 | 125;

export interface WindowModuleMeta {
  moduleId: string;
  label: string;
  shortLabel: string;
  group: string;
  mode: "standalone" | "module";
  defaultSize: string;
}

export const WINDOW_MODULE_CATALOG: WindowModuleMeta[] = [
  { moduleId: "forge", label: "Jarvis Forge Workbench", shortLabel: "Forge", group: "Desktop Operator", mode: "standalone", defaultSize: "1520×940" },
  { moduleId: "history", label: "Historia rozmów", shortLabel: "Historia", group: "Rozmowa", mode: "module", defaultSize: "1180×820" },
  { moduleId: "recall", label: "Wyszukiwarka Recall", shortLabel: "Recall", group: "Rozmowa", mode: "module", defaultSize: "1180×800" },
  { moduleId: "goalStatus", label: "Centrum Autonomii", shortLabel: "Autonomia", group: "Inteligencja", mode: "module", defaultSize: "1320×860" },
  { moduleId: "agentWorkspace", label: "Agenci DAG (Zespół)", shortLabel: "Agenci", group: "Inteligencja", mode: "module", defaultSize: "1380×880" },
  { moduleId: "memory", label: "Pamięć i Fakty", shortLabel: "Pamięć", group: "Inteligencja", mode: "module", defaultSize: "1220×820" },
  { moduleId: "worldBrain", label: "World Brain", shortLabel: "World Brain", group: "Inteligencja", mode: "module", defaultSize: "1380×880" },
  { moduleId: "mind", label: "Umysł JARVIS-a", shortLabel: "Umysł", group: "Inteligencja", mode: "module", defaultSize: "1320×860" },
  { moduleId: "aether", label: "AETHER 3D Omniverse", shortLabel: "AETHER 3D", group: "Inteligencja", mode: "module", defaultSize: "1420×900" },
  { moduleId: "browserOperator", label: "Browser Operator", shortLabel: "Browser", group: "Desktop Operator", mode: "module", defaultSize: "1380×880" },
  { moduleId: "electronicLab", label: "Electronic Lab", shortLabel: "Elektronika", group: "Desktop Operator", mode: "module", defaultSize: "1380×880" },
  { moduleId: "iotHub", label: "IoT & Druk 3D", shortLabel: "IoT / 3D", group: "Desktop Operator", mode: "module", defaultSize: "1360×860" },
  { moduleId: "tasks", label: "Zadania", shortLabel: "Zadania", group: "Zadania i Biznes", mode: "module", defaultSize: "1280×840" },
  { moduleId: "projects", label: "Projekty", shortLabel: "Projekty", group: "Zadania i Biznes", mode: "module", defaultSize: "1280×840" },
  { moduleId: "growthDay", label: "Puls Dnia", shortLabel: "Puls Dnia", group: "Zadania i Biznes", mode: "module", defaultSize: "1280×840" },
  { moduleId: "flow", label: "Tryb Flow", shortLabel: "Flow", group: "Zadania i Biznes", mode: "module", defaultSize: "1180×800" },
  { moduleId: "audit", label: "Historia działań", shortLabel: "Audyt", group: "Zadania i Biznes", mode: "module", defaultSize: "1240×820" },
  { moduleId: "sales", label: "Klienci (CRM)", shortLabel: "CRM", group: "Zadania i Biznes", mode: "module", defaultSize: "1360×860" },
  { moduleId: "finance", label: "Finanse", shortLabel: "Finanse", group: "Zadania i Biznes", mode: "module", defaultSize: "1340×860" },
  { moduleId: "impuls", label: "ImPULS CMS", shortLabel: "ImPULS", group: "Zadania i Biznes", mode: "module", defaultSize: "1420×900" },
  { moduleId: "web", label: "Kreator Stron WWW", shortLabel: "Strony WWW", group: "Zadania i Biznes", mode: "module", defaultSize: "1420×900" },
  { moduleId: "integrations", label: "Integracje i Połączenia", shortLabel: "Integracje", group: "Integracje", mode: "module", defaultSize: "1340×860" },
  { moduleId: "skillsManager", label: "Skille & MCP", shortLabel: "Skille", group: "Integracje", mode: "module", defaultSize: "1320×840" },
  { moduleId: "cloud-control", label: "GPU Hub (Colab / Modal)", shortLabel: "GPU Hub", group: "Integracje", mode: "module", defaultSize: "1340×860" },
  { moduleId: "portableProfile", label: "Profil USB & Kopia", shortLabel: "Profil USB", group: "Integracje", mode: "module", defaultSize: "1260×820" },
  { moduleId: "command-center", label: "Command Center 3.0", shortLabel: "Command Ctr", group: "Centrum Systemu", mode: "module", defaultSize: "1380×880" },
  { moduleId: "missionControl", label: "Mission Control", shortLabel: "Mission Ctr", group: "Centrum Systemu", mode: "module", defaultSize: "1360×860" },
  { moduleId: "guardian", label: "Diagnostyka i Strażnik", shortLabel: "Diagnostyka", group: "Centrum Systemu", mode: "module", defaultSize: "1280×840" },
  { moduleId: "costs", label: "Koszty & Limity AI", shortLabel: "Koszty AI", group: "Centrum Systemu", mode: "module", defaultSize: "1220×820" },
  { moduleId: "showcase", label: "Live Showcase", shortLabel: "Showcase", group: "Centrum Systemu", mode: "module", defaultSize: "1380×880" },
  { moduleId: "settings", label: "Ustawienia i Wygląd", shortLabel: "Ustawienia", group: "Centrum Systemu", mode: "module", defaultSize: "1260×860" },
];

const ALIASES: Record<string, string> = {
  conversation: "history",
  pulse: "growthDay",
  "daily-pulse": "growthDay",
  gpu: "cloud-control",
  "gpu-hub": "cloud-control",
  crm: "sales",
  diagnostics: "guardian",
  "desktop-operator": "browserOperator",
  "world-brain": "worldBrain",
  "mission-control": "missionControl",
  "electronic-lab": "electronicLab",
  "iot-hub": "iotHub",
  "skills-manager": "skillsManager",
  "agent-workspace": "agentWorkspace",
  "goal-status": "goalStatus",
  "portable-profile": "portableProfile",
};

const PREFS_KEY = "jarvis.multiwindow.prefs.v1";

export interface MultiWindowPrefs {
  openModulesInSeparateWindow: boolean;
  alwaysSeparateForge: boolean;
  restoreWindowsOnStartup: boolean;
  uiScale: UiScalePct;
}

const DEFAULT_PREFS: MultiWindowPrefs = {
  openModulesInSeparateWindow: true,
  alwaysSeparateForge: true,
  restoreWindowsOnStartup: true,
  uiScale: 100,
};

const prefListeners = new Set<() => void>();
let syncWired = false;

function readPrefsFromDisk(): MultiWindowPrefs {
  try {
    if (typeof localStorage === "undefined") return { ...DEFAULT_PREFS };
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<MultiWindowPrefs>;
    const sc = parsed.uiScale === 110 || parsed.uiScale === 125 ? parsed.uiScale : 100;
    return {
      openModulesInSeparateWindow:
        typeof parsed.openModulesInSeparateWindow === "boolean"
          ? parsed.openModulesInSeparateWindow
          : DEFAULT_PREFS.openModulesInSeparateWindow,
      alwaysSeparateForge:
        typeof parsed.alwaysSeparateForge === "boolean"
          ? parsed.alwaysSeparateForge
          : DEFAULT_PREFS.alwaysSeparateForge,
      restoreWindowsOnStartup:
        typeof parsed.restoreWindowsOnStartup === "boolean"
          ? parsed.restoreWindowsOnStartup
          : DEFAULT_PREFS.restoreWindowsOnStartup,
      uiScale: sc,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let currentPrefs: MultiWindowPrefs = readPrefsFromDisk();

export function applyUiScaleToDocument(scale: UiScalePct): void {
  if (typeof document === "undefined" || !document.body) return;
  if (scale === 100) {
    document.body.removeAttribute("data-ui-scale");
  } else {
    document.body.setAttribute("data-ui-scale", String(scale));
  }
}

export function applyUiScaleFromPrefs(): void {
  currentPrefs = readPrefsFromDisk();
  let effective: UiScalePct = currentPrefs.uiScale;
  if (typeof location !== "undefined" && location.search) {
    try {
      const m = location.search.match(/[?&]uiScale=(110|125)(?:&|$)/);
      if (m) effective = m[1] === "125" ? 125 : 110;
    } catch {
      /* ignore */
    }
  }
  applyUiScaleToDocument(effective);
}

function notifyPrefs(): void {
  applyUiScaleToDocument(currentPrefs.uiScale);
  prefListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* izolacja */
    }
  });
}

function ensurePrefsSync(): void {
  if (syncWired) return;
  syncWired = true;
  subscribeWindowSync("multiwindow:prefs", () => {
    currentPrefs = readPrefsFromDisk();
    notifyPrefs();
  });
}

export function getMultiWindowPrefs(): MultiWindowPrefs {
  ensurePrefsSync();
  return currentPrefs;
}

export function updateMultiWindowPrefs(patch: Partial<MultiWindowPrefs>): MultiWindowPrefs {
  ensurePrefsSync();
  currentPrefs = {
    ...currentPrefs,
    ...patch,
    uiScale:
      patch.uiScale === 100 || patch.uiScale === 110 || patch.uiScale === 125
        ? patch.uiScale
        : currentPrefs.uiScale,
  };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PREFS_KEY, JSON.stringify(currentPrefs));
    }
  } catch {
    /* ignore */
  }
  notifyPrefs();
  publishWindowSync("multiwindow:prefs", currentPrefs);
  return currentPrefs;
}

export function useMultiWindowPrefs(): [MultiWindowPrefs, (patch: Partial<MultiWindowPrefs>) => void] {
  const [prefs, setPrefs] = useState<MultiWindowPrefs>(() => getMultiWindowPrefs());
  useEffect(() => {
    ensurePrefsSync();
    const onChange = () => setPrefs(currentPrefs);
    prefListeners.add(onChange);
    return () => {
      prefListeners.delete(onChange);
    };
  }, []);
  return [prefs, (patch) => { updateMultiWindowPrefs(patch); }];
}

export function canonicalWindowModuleId(rawId: string): string | null {
  const clean = String(rawId || "").trim();
  if (!clean) return null;
  for (let i = 0; i < WINDOW_MODULE_CATALOG.length; i++) {
    if (WINDOW_MODULE_CATALOG[i].moduleId === clean) return clean;
  }
  const lower = clean.toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  for (let i = 0; i < WINDOW_MODULE_CATALOG.length; i++) {
    if (WINDOW_MODULE_CATALOG[i].moduleId.toLowerCase() === lower) {
      return WINDOW_MODULE_CATALOG[i].moduleId;
    }
  }
  return null;
}

export function isWindowableModule(rawId: string): boolean {
  return canonicalWindowModuleId(rawId) !== null;
}

export function getWindowModuleMeta(rawId: string): WindowModuleMeta | undefined {
  const id = canonicalWindowModuleId(rawId);
  if (!id) return undefined;
  return WINDOW_MODULE_CATALOG.find((m) => m.moduleId === id);
}

export function isStandaloneWindowRoute(): boolean {
  if (typeof location === "undefined") return false;
  const h = location.hash.replace(/^#\/?/, "");
  return /^forge(\b|\/|$)/i.test(h) || /^module\//i.test(h);
}

export function useOpenWindowsList(): DesktopWindowInfo[] {
  const [rows, setRows] = useState<DesktopWindowInfo[]>(() => [
    {
      moduleId: "main",
      title: "JARVIS · Okno główne",
      mode: "main",
      isFocused: typeof document !== "undefined" ? document.hasFocus() : true,
      isMinimized: false,
      isMaximized: false,
      isFullScreen: false,
    },
  ]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listModuleWindowsOnPc().then((next) => {
        if (active && Array.isArray(next) && next.length > 0) setRows(next);
      });
    };
    refresh();
    const offChanged = subscribeModuleWindowsChanged((next) => {
      if (active && Array.isArray(next)) setRows(next);
    });
    if (typeof window !== "undefined") {
      window.addEventListener("focus", refresh);
    }
    return () => {
      active = false;
      offChanged();
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", refresh);
      }
    };
  }, []);

  return rows;
}

export interface OpenModuleSmartOptions {
  fallbackInCurrentWindow: () => void;
  forceSeparate?: boolean;
  forceCurrent?: boolean;
  section?: string;
}

export async function openModuleSmart(
  rawId: string,
  opts: OpenModuleSmartOptions,
): Promise<{ mode: "separate" | "current"; ok: boolean; error?: string }> {
  const canonical = canonicalWindowModuleId(rawId);
  if (!canonical || opts.forceCurrent) {
    opts.fallbackInCurrentWindow();
    return { mode: "current", ok: true };
  }
  const prefs = getMultiWindowPrefs();
  const wantSeparate =
    Boolean(opts.forceSeparate) ||
    (isDesktop() &&
      ((canonical === "forge" && prefs.alwaysSeparateForge) || prefs.openModulesInSeparateWindow));

  if (!wantSeparate) {
    opts.fallbackInCurrentWindow();
    return { mode: "current", ok: true };
  }

  const res = await openModuleWindowOnPc(canonical, { section: opts.section });
  if (res && res.ok) {
    return { mode: "separate", ok: true };
  }
  opts.fallbackInCurrentWindow();
  return { mode: "current", ok: true, error: res?.error };
}
