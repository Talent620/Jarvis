// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import React, { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

import CommandRail from "../src/components/CommandRail";
import WindowManagerPopover from "../src/components/workspace/WindowManagerPopover";
import ContextInspectorPanel from "../src/components/workspace/ContextInspectorPanel";
import CommandPalette from "../src/components/CommandPalette";
import {
  WINDOW_INSTANCE_ID,
  __simulateIncomingWindowSync,
  subscribeWindowSync,
} from "../src/lib/windowSyncBus";
import {
  cancelToolExecution,
  clearToolExecutions,
  completeToolExecution,
  failToolExecution,
  listToolDiagnostics,
  listToolExecutions,
  markToolUnavailable,
  startToolExecution,
  updateToolExecution,
} from "../src/lib/toolStatusStore";
import { invokeAction, registerAction } from "../src/lib/capabilityGateway";
import { getAdaptiveLayout } from "../src/lib/adaptiveLayout";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const {
  MODULE_WINDOW_SPECS,
  resolveModuleWindowSpec,
  createWindowRegistry,
} = require("../electron/window-registry.cjs");

const REPO_ROOT = path.resolve(__dirname, "..");
const tmpDirs: string[] = [];

function makeTmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-mw-"));
  tmpDirs.push(dir);
  return dir;
}

class FakeBrowserWindow {
  opts: Record<string, unknown>;
  handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  onceHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
  sent: Array<{ ch: string; payload: unknown }> = [];
  loaded: Array<{ file: string; opts?: unknown }> = [];
  destroyed = false;
  minimized = false;
  maximized = false;
  fullScreen = false;
  focused = false;
  bounds = { x: 40, y: 40, width: 1280, height: 820 };
  webContents = {
    on: () => {},
    setWindowOpenHandler: () => {},
    send: (ch: string, payload: unknown) => {
      this.sent.push({ ch, payload });
    },
  };
  constructor(opts: Record<string, unknown>) {
    this.opts = opts;
    this.bounds = {
      x: typeof opts.x === "number" ? opts.x : 40,
      y: typeof opts.y === "number" ? opts.y : 40,
      width: Number(opts.width) || 1280,
      height: Number(opts.height) || 820,
    };
  }
  on(ev: string, fn: (...args: unknown[]) => void) {
    const arr = this.handlers.get(ev) || [];
    arr.push(fn);
    this.handlers.set(ev, arr);
  }
  once(ev: string, fn: (...args: unknown[]) => void) {
    const arr = this.onceHandlers.get(ev) || [];
    arr.push(fn);
    this.onceHandlers.set(ev, arr);
  }
  emit(ev: string) {
    (this.onceHandlers.get(ev) || []).splice(0).forEach((fn) => fn());
    (this.handlers.get(ev) || []).forEach((fn) => fn());
  }
  loadFile(file: string, opts?: unknown) {
    this.loaded.push({ file, opts });
    this.emit("ready-to-show");
  }
  isDestroyed() { return this.destroyed; }
  isMinimized() { return this.minimized; }
  isMaximized() { return this.maximized; }
  isFullScreen() { return this.fullScreen; }
  isFocused() { return this.focused; }
  restore() { this.minimized = false; }
  show() { this.focused = true; }
  focus() { this.focused = true; }
  minimize() { this.minimized = true; this.focused = false; }
  maximize() { this.maximized = true; }
  unmaximize() { this.maximized = false; }
  setFullScreen(v: boolean) { this.fullScreen = v; }
  getBounds() { return { ...this.bounds }; }
  getNormalBounds() { return { ...this.bounds }; }
  close() {
    this.emit("close");
    this.destroyed = true;
    this.emit("closed");
  }
}

function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  return {
    host,
    unmount: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  clearToolExecutions();
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });
});

afterEach(() => {
  document.body.innerHTML = "";
  while (tmpDirs.length) {
    const d = tmpDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("JARVIS 7.0 Multi-Window — Electron WindowRegistry (Etap 10.D #1–#12)", () => {
  it("obsługuje single-instance per moduł, wiele jednoczesnych okien, zamykanie bez utraty main, allowlistę i sandbox", () => {
    const userData = makeTmpDir();
    const mainWin = new FakeBrowserWindow({ width: 1400, height: 900 });
    const summonMain = vi.fn();
    let displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];

    const reg = createWindowRegistry({
      app: { getPath: () => userData },
      BrowserWindow: FakeBrowserWindow,
      screen: { getAllDisplays: () => displays },
      shell: { openExternal: vi.fn() },
      preloadPath: path.join(REPO_ROOT, "electron/preload.cjs"),
      distDir: path.join(REPO_ROOT, "dist"),
      getMainWindow: () => mainWin,
      summonMainWindow: summonMain,
    });

    // Allowlista
    expect(Object.keys(MODULE_WINDOW_SPECS).length).toBeGreaterThanOrEqual(25);
    expect(resolveModuleWindowSpec("crm")?.moduleId).toBe("sales");
    expect(resolveModuleWindowSpec("pulse")?.moduleId).toBe("growthDay");
    expect(resolveModuleWindowSpec("gpu")?.moduleId).toBe("cloud-control");
    expect(resolveModuleWindowSpec("diagnostics")?.moduleId).toBe("guardian");
    expect(reg.openWindow("evil-arbitrary-route").ok).toBe(false);

    // 1. Otwarcie Forge i sprawdzenie twardego sandboxa
    const r1 = reg.openWindow("forge", { section: "review" });
    expect(r1.ok).toBe(true);
    expect(r1.reused).toBe(false);
    const forgeWin = reg.getWindow("forge") as FakeBrowserWindow;
    expect(forgeWin.opts.show).toBe(false);
    expect(forgeWin.opts.backgroundColor).toBe("#050A09");
    expect((forgeWin.opts.webPreferences as Record<string, unknown>).contextIsolation).toBe(true);
    expect((forgeWin.opts.webPreferences as Record<string, unknown>).nodeIntegration).toBe(false);
    expect((forgeWin.opts.webPreferences as Record<string, unknown>).sandbox).toBe(true);

    // 2–3. Ponowne otwarcie Forge nie tworzy duplikatu
    const r2 = reg.openWindow("forge", { section: "missions" });
    expect(r2.ok).toBe(true);
    expect(r2.reused).toBe(true);
    expect(reg.listWindows().length).toBe(2);

    // 4–5. Otwarcie drugiego i trzeciego modułu jednocześnie
    expect(reg.openWindow("tasks").ok).toBe(true);
    expect(reg.openWindow("worldBrain").ok).toBe(true);
    expect(reg.listWindows().length).toBe(4);

    // 6. Synchronizacja cross-window pomija nadawcę i blokuje niedozwolone topiki
    const syncBad = reg.broadcastSync(forgeWin.webContents, { topic: "evil:topic", payload: 1 });
    expect(syncBad.ok).toBe(false);
    const syncOk = reg.broadcastSync(forgeWin.webContents, { topic: "store:data", payload: { version: 4 }, sourceId: "s1" });
    expect(syncOk.ok).toBe(true);
    expect(syncOk.delivered).toBe(3); // main + tasks + worldBrain (pomija forge!)
    expect(mainWin.sent.some((s) => s.ch === "jarvis:window-sync")).toBe(true);

    // 7–8. Zapis sesji i zamknięcie jednego modułu nie zamyka main ani pozostałych
    const tasksWin = reg.getWindow("tasks") as FakeBrowserWindow;
    tasksWin.bounds = { x: 2200, y: 120, width: 1180, height: 760 };
    reg.persistSessionBeforeQuit();
    expect(reg.closeWindow("tasks").ok).toBe(true);
    expect(mainWin.isDestroyed()).toBe(false);
    expect(reg.getWindow("forge")).not.toBeNull();
    expect(reg.listWindows().length).toBe(3);

    // 9. Ponowne otwarcie z odłączonym monitorem — clamp sprowadza bounds na główny ekran
    displays = [{ workArea: { x: 0, y: 0, width: 1366, height: 768 } }];
    expect(reg.openWindow("tasks").ok).toBe(true);
    const reopenedTasks = reg.getWindow("tasks") as FakeBrowserWindow;
    expect(reopenedTasks.bounds.width).toBeLessThanOrEqual(1366);
    expect(reopenedTasks.bounds.x).toBeLessThan(1366);

    // 10. Fokus głównego okna
    expect(reg.focusWindow("main").ok).toBe(true);
    expect(summonMain).toHaveBeenCalledTimes(1);

    // 11. Zamknięcie wszystkich modułów zapisuje legacy forge-window-state.json i nie psuje stanu głównego okna
    reg.closeAllModuleWindows();
    expect(fs.existsSync(path.join(userData, "jarvis-window-registry.json"))).toBe(true);
    expect(fs.existsSync(path.join(userData, "forge-window-state.json"))).toBe(true);
    expect(reg.listWindows().length).toBe(1);
    expect(mainWin.isDestroyed()).toBe(false);
  });
});

describe("JARVIS 7.0 — Cross-Window SyncBus & ToolStatus Contract", () => {
  it("filtruje własny sourceId (brak pętli echa) i przekazuje delty z innych okien", () => {
    const received: unknown[] = [];
    const off = subscribeWindowSync("store:data", (payload) => received.push(payload));
    __simulateIncomingWindowSync({ topic: "store:data", payload: "self", sourceId: WINDOW_INSTANCE_ID, ts: Date.now() });
    __simulateIncomingWindowSync({ topic: "store:data", payload: "other", sourceId: "other_win", ts: Date.now() });
    off();
    expect(received).toEqual(["other"]);
  });

  it("rejestruje wszystkie 7 stanów ToolStatus i współpracuje z Capability Gateway", async () => {
    expect(listToolDiagnostics().length).toBe(3);

    const idRun = startToolExecution({ toolId: "demo_run", label: "Demo", onCancel: () => {} });
    expect(listToolExecutions()[0].status).toBe("Running");
    updateToolExecution(idRun, { status: "Waiting", progressText: "Czeka" });
    expect(listToolExecutions()[0].status).toBe("Waiting");
    cancelToolExecution(idRun);
    expect(listToolExecutions()[0].status).toBe("Cancelled");

    const idOk = startToolExecution({ toolId: "demo_ok", label: "OK" });
    completeToolExecution(idOk, "wynik-123");
    expect(listToolExecutions()[0].status).toBe("Completed");
    expect(listToolExecutions()[0].outputPreview).toContain("wynik-123");

    const idFail = startToolExecution({ toolId: "demo_fail", label: "Fail" });
    failToolExecution(idFail, "Brak uprawnień", "Token");
    expect(listToolExecutions()[0].status).toBe("Failed");

    markToolUnavailable("demo_na", "Niedostępne", "Brak Electrona");
    expect(listToolExecutions()[0].status).toBe("Unavailable");

    registerAction({
      id: "test.gw.ok",
      label: "Test GW OK",
      keywords: ["test"],
      risk: "READ",
      run: () => "ok-gw",
    });
    const res = await invokeAction("test.gw.ok", {}, { origin: "ui" });
    expect(res.ok).toBe(true);
    expect(listToolExecutions()[0].toolId).toBe("test.gw.ok");
    expect(listToolExecutions()[0].status).toBe("Completed");

    const missing = await invokeAction("test.gw.missing", {}, { origin: "ui" });
    expect(missing.ok).toBe(false);
    expect(listToolExecutions()[0].status).toBe("Unavailable");
  });
});

describe("JARVIS 7.0 — Nawigacja, WindowManager, Global Search, Narzędzia i Guardrails", () => {
  it("CommandRail pokazuje przycisk odpinania i menu kontekstowe dla modułów, a NIE dla chat/live", () => {
    const detached: string[] = [];
    const opened: string[] = [];
    const view = mount(
      createElement(CommandRail, {
        collapsed: false,
        onToggleCollapse: () => {},
        activeScreen: null,
        splitOpen: false,
        splitTab: "tasks",
        simpleMode: false,
        onToggleSimpleMode: () => {},
        onToggleSplit: () => {},
        onFocusChat: () => {},
        onOpenLive: () => {},
        onOpenScreen: (id: string) => opened.push(id),
        onOpenMore: () => {},
        onOpenSettings: () => {},
        onOpenGuardian: () => {},
        onOpenInNewWindow: (id: string) => detached.push(id),
        openWindowModules: ["forge"],
        stats: { openTasks: 2, projects: 1, leads: 0, memory: 3, colabOnline: false, hasBrain: true },
      }),
    );
    try {
      // Nie powinno być przycisku detach dla chat i live
      expect(view.host.querySelector('[data-testid="nav-detach-chat"]')).toBeNull();
      expect(view.host.querySelector('[data-testid="nav-detach-live"]')).toBeNull();

      // Forge ma ikonę otwartego okna i przycisk detach
      const forgeDetach = view.host.querySelector('[data-testid="nav-detach-forge"]') as HTMLElement | null;
      expect(forgeDetach).not.toBeNull();
      flushSync(() => forgeDetach!.click());
      expect(detached).toContain("forge");

      // Menu kontekstowe na zadaniach
      const tasksBtn = view.host.querySelector('[data-testid="nav-item-tasks"]');
      expect(tasksBtn).not.toBeNull();
      flushSync(() => {
        tasksBtn!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
      });
      expect(view.host.querySelector('[data-testid="nav-context-menu"]')).not.toBeNull();
      const ctxNewWin = view.host.querySelector('[data-testid="nav-ctx-open-window"]') as HTMLElement | null;
      expect(ctxNewWin).not.toBeNull();
      flushSync(() => ctxNewWin!.click());
      expect(detached).toContain("tasks");
      expect(opened.length).toBe(0);
    } finally {
      view.unmount();
    }
  });

  it("WindowManagerPopover przełącza skalę UI 110%/125% i preferencje wielu okien", () => {
    const view = mount(
      createElement(WindowManagerPopover, {
        open: true,
        onClose: () => {},
      }),
    );
    try {
      expect(view.host.querySelector('[data-testid="window-manager-dialog"]')).not.toBeNull();
      const scale125 = view.host.querySelector('[data-testid="winmgr-scale-125"]') as HTMLElement;
      flushSync(() => scale125.click());
      expect(document.body.getAttribute("data-ui-scale")).toBe("125");
      const scale100 = view.host.querySelector('[data-testid="winmgr-scale-100"]') as HTMLElement;
      flushSync(() => scale100.click());
      expect(document.body.getAttribute("data-ui-scale")).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("ContextInspectorPanel w zakładce NARZĘDZIA pokazuje diagnostykę zależności i wykonane narzędzia", () => {
    const id = startToolExecution({ toolId: "inspect_tool", label: "Inspekcja testowa" });
    completeToolExecution(id, "ok-preview-data");
    const layout = { ...getAdaptiveLayout(), rightTab: "tools" as const, rightOpen: true };
    const view = mount(
      createElement(ContextInspectorPanel, {
        layout,
        messages: [],
        busy: false,
        activeScreen: null,
        onClose: () => {},
        onOpenScreen: () => {},
        onOpenHelp: () => {},
        onOpenGuardian: () => {},
        onRunPrompt: () => {},
      }),
    );
    try {
      expect(view.host.querySelector('[data-testid="tool-diagnostics-card"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="tool-run-inspect_tool"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("CommandPalette wyszukuje prawdziwe zadania ze store.data", () => {
    store.setData((d) => {
      d.tasks = [{ id: "t1", title: "Kwantowy Audyt Okien 777", done: false, priority: true, createdAt: Date.now(), updatedAt: Date.now() }];
    });
    const view = mount(
      createElement(CommandPalette, {
        commands: [],
        onClose: () => {},
        onOpenScreen: () => {},
      }),
    );
    try {
      const input = view.host.querySelector('[data-testid="cmdk-input"]') as HTMLInputElement;
      flushSync(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "Kwantowy");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(view.host.textContent).toContain("Kwantowy Audyt Okien 777");
    } finally {
      view.unmount();
    }
  });

  it("nowe pliki TS/TSX spełniają ES2019, a CSS spełnia Zero-Blur / Zero-Oklab / brak :has() i :where()", () => {
    const codeFiles = [
      "src/lib/windowSyncBus.ts",
      "src/lib/windowRegistry.ts",
      "src/lib/toolStatusStore.ts",
      "src/components/ModuleWindowHost.tsx",
      "src/components/workspace/WindowManagerPopover.tsx",
    ];
    for (const rel of codeFiles) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(src, `${rel}: (?<=`).not.toContain("(?<=");
      expect(src, `${rel}: (?<!`).not.toContain("(?<!");
      expect(src, `${rel}: \\p{`).not.toMatch(/\\p\{/);
      expect(src, `${rel}: .replaceAll(`).not.toContain(".replaceAll(");
      expect(src, `${rel}: .at(`).not.toMatch(/\.at\(/);
    }

    for (const cssRel of ["src/styles/sovereignMatrixDesktop.css", "src/styles/tokens.css"]) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, cssRel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(raw, `${cssRel}: backdrop-filter`).not.toMatch(/backdrop-filter\s*:/i);
      expect(raw, `${cssRel}: oklab`).not.toMatch(/\boklab\(/i);
      expect(raw, `${cssRel}: oklch`).not.toMatch(/\boklch\(/i);
      expect(raw, `${cssRel}: :has(`).not.toContain(":has(");
      expect(raw, `${cssRel}: :where(`).not.toContain(":where(");
    }
  });
});
