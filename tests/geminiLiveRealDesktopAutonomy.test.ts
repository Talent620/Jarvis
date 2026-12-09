// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const hoisted = vi.hoisted(() => ({
  visionQueue: [] as string[],
}));

vi.mock("../src/lib/autocore/gateway", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/autocore/gateway")>();
  return {
    ...actual,
    aiRequest: vi.fn(async () => ({
      text: hoisted.visionQueue.shift() ?? '{"action":"done","risk":"none","summary":"Wykonano krok."}',
      model: "mock-vision",
      provider: "gemini",
      via: "mock",
    })),
  };
});

import {
  LIVE_MODEL_NATIVE,
  LIVE_VOICE_DESKTOP_TOOLS,
  LiveSession,
  createLiveToolExecutor,
  selectLiveVoiceTools,
} from "../src/lib/liveVoice";
import { runTool, toolDefs } from "../src/lib/tools";
import {
  getAutonomyProfile,
  grantOutboundScope,
  isAutoAllowedByAutonomy,
  isHardRiskGuardBlocked,
  riskOf,
  setAutonomyProfile,
  setConsentHandler,
} from "../src/lib/permissions";
import { assessDesktopActionRisk } from "../src/lib/omniVision";
import {
  abortOmniPilot,
  getLastScreenObservation,
  resetOmniPilotState,
} from "../src/lib/omniPilot";
import { resetTaskCheckpointLedgerForTests } from "../src/lib/taskCheckpointLedger";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const { createDesktopPilot } = require("../electron/desktop-pilot.cjs");

interface RecordedIpcCall {
  op: string;
  args: unknown[];
}

function makeMockJarvisDesktop(overrides: Record<string, unknown> = {}) {
  const ipcCalls: RecordedIpcCall[] = [];
  const bridge = {
    platform: "linux",
    open: vi.fn(async (target: string) => {
      ipcCalls.push({ op: "open", args: [target] });
      return "ok";
    }),
    launch: vi.fn(async (app: string) => {
      ipcCalls.push({ op: "launch", args: [app] });
      return "ok";
    }),
    power: vi.fn(async (action: string) => {
      ipcCalls.push({ op: "power", args: [action] });
      return "ok";
    }),
    volume: vi.fn(async (action: string) => {
      ipcCalls.push({ op: "volume", args: [action] });
      return "ok";
    }),
    media: vi.fn(async (action: string) => {
      ipcCalls.push({ op: "media", args: [action] });
      return "ok";
    }),
    type: vi.fn(async (text: string, win?: string) => {
      ipcCalls.push({ op: "type_legacy", args: [text, win] });
      return "ok";
    }),
    hotkey: vi.fn(async (combo: string, win?: string) => {
      ipcCalls.push({ op: "hotkey_legacy", args: [combo, win] });
      return "ok";
    }),
    click: vi.fn(async (x: number, y: number, win: string) => {
      ipcCalls.push({ op: "click_legacy", args: [x, y, win] });
      return "ok";
    }),
    activeWindow: vi.fn(async () => {
      ipcCalls.push({ op: "activeWindow", args: [] });
      return { ok: true, title: "Mozilla Firefox" };
    }),
    screenshot: vi.fn(async () => {
      ipcCalls.push({ op: "screenshot", args: [] });
      return {
        ok: true,
        data: `iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB_${ipcCalls.length}`,
        mediaType: "image/png",
      };
    }),
    screenshotDetailed: vi.fn(async () => {
      ipcCalls.push({ op: "screenshotDetailed", args: [] });
      return {
        ok: true,
        data: `iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB_${ipcCalls.length}`,
        mediaType: "image/png",
        width: 1440,
        height: 810,
        screenWidth: 1920,
        screenHeight: 1080,
        cursorX: 120,
        cursorY: 140,
      };
    }),
    pilotCursorPos: vi.fn(async () => {
      ipcCalls.push({ op: "pilotCursorPos", args: [] });
      return { ok: true, x: 120, y: 140 };
    }),
    pilotMove: vi.fn(async (payload: unknown) => {
      ipcCalls.push({ op: "pilotMove", args: [payload] });
      return { ok: true, x: 960, y: 540 };
    }),
    pilotMouse: vi.fn(async (payload: unknown) => {
      ipcCalls.push({ op: "pilotMouse", args: [payload] });
      return { ok: true };
    }),
    pilotScroll: vi.fn(async (payload: unknown) => {
      ipcCalls.push({ op: "pilotScroll", args: [payload] });
      return { ok: true };
    }),
    pilotDrag: vi.fn(async (payload: unknown) => {
      ipcCalls.push({ op: "pilotDrag", args: [payload] });
      return { ok: true };
    }),
    pilotWindows: vi.fn(async () => {
      ipcCalls.push({ op: "pilotWindows", args: [] });
      return {
        ok: true,
        windows: [
          { id: "0x1", title: "Mozilla Firefox" },
          { id: "0x2", title: "Visual Studio Code" },
        ],
      };
    }),
    pilotFocus: vi.fn(async (query: string) => {
      ipcCalls.push({ op: "pilotFocus", args: [query] });
      return { ok: true, title: "Mozilla Firefox" };
    }),
    pilotTypeUnicode: vi.fn(async (text: string) => {
      ipcCalls.push({ op: "pilotTypeUnicode", args: [text] });
      return { ok: true, chars: text.length };
    }),
    pilotHotkey: vi.fn(async (combo: string) => {
      ipcCalls.push({ op: "pilotHotkey", args: [combo] });
      return { ok: true, combo };
    }),
    pilotAbort: vi.fn(async () => {
      ipcCalls.push({ op: "pilotAbort", args: [] });
      return { ok: true };
    }),
    pilotUiTree: vi.fn(async () => {
      ipcCalls.push({ op: "pilotUiTree", args: [] });
      return {
        ok: true,
        backend: "at-spi2",
        windowTitle: "Ustawienia — Mozilla Firefox",
        nodes: [
          {
            id: "btn-save",
            name: "Zapisz",
            role: "push button",
            x: 800,
            y: 600,
            width: 80,
            height: 30,
            centerX: 840,
            centerY: 615,
          },
        ],
      };
    }),
    pilotUiFind: vi.fn(async (query: string) => {
      ipcCalls.push({ op: "pilotUiFind", args: [query] });
      if (/zapisz|nowa karta|opcj/i.test(query)) {
        return {
          ok: true,
          found: true,
          backend: "at-spi2",
          windowTitle: "Ustawienia — Mozilla Firefox",
          score: 0.96,
          node: {
            id: "btn-save",
            name: "Zapisz",
            role: "push button",
            x: 800,
            y: 600,
            width: 80,
            height: 30,
            centerX: 840,
            centerY: 615,
          },
        };
      }
      return { ok: true, found: false };
    }),
    pilotUiNodeAt: vi.fn(async (x: number, y: number) => {
      ipcCalls.push({ op: "pilotUiNodeAt", args: [x, y] });
      return { ok: true, found: false };
    }),
    desktopDiagnose: vi.fn(async () => {
      ipcCalls.push({ op: "desktopDiagnose", args: [] });
      return { ok: true, platform: "linux", sessionType: "x11", checks: [] };
    }),
    ...overrides,
  };
  (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop = bridge;
  return { bridge, ipcCalls };
}

class MockWs {
  static OPEN = 1;
  static instances: MockWs[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {
    MockWs.instances.push(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  emitServerMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 8));
  }
  throw new Error("Timed out waiting for expectation");
}

function getToolResponses(ws: MockWs) {
  return ws.sent
    .map((s) => {
      try {
        return JSON.parse(s);
      } catch {
        return null;
      }
    })
    .filter((m) => m && m.toolResponse && Array.isArray(m.toolResponse.functionResponses))
    .flatMap((m) => m.toolResponse.functionResponses as Array<{ id?: string; name: string; response: { result: string } }>);
}

describe("JARVIS Gemini Live — Real Desktop Autonomy & OMNI-PILOT Integration", () => {
  const realFetch = globalThis.fetch;
  let savedProfile = getAutonomyProfile();

  beforeEach(() => {
    savedProfile = getAutonomyProfile();
    hoisted.visionQueue = [];
    MockWs.instances = [];
    resetOmniPilotState();
    resetTaskCheckpointLedgerForTests();
    store.setSettings({ requireConsentAlways: false, ghostArEnabled: false });
    setAutonomyProfile("UNRESTRICTED");
    grantOutboundScope("*");
    setConsentHandler(async () => ({ allow: true, remember: false }));
    vi.stubGlobal("WebSocket", MockWs as unknown as typeof WebSocket);
  });

  afterEach(() => {
    resetOmniPilotState();
    resetTaskCheckpointLedgerForTests();
    setConsentHandler(null);
    setAutonomyProfile(savedProfile);
    globalThis.fetch = realFetch;
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    vi.unstubAllGlobals();
  });

  async function startDesktopLiveSession(onToolCancel?: (ids: string[]) => void) {
    const deskTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: true });
    const exec = createLiveToolExecutor({
      runTool,
      riskOf,
      isAutoAllowedByAutonomy,
      isHardRiskGuardBlocked,
      assessDesktopActionRisk,
    });
    const session = new LiveSession(
      "AIzaFakeLiveKeyForDesktopAutonomy",
      "System prompt",
      () => {},
      undefined,
      deskTools,
      exec,
      "Charon",
      LIVE_MODEL_NATIVE,
      false,
      undefined,
      undefined,
      { onToolCancel },
    );
    await session.start();
    await waitFor(() => MockWs.instances.length > 0 && MockWs.instances[0].sent.length >= 1);
    const ws = MockWs.instances[0];
    ws.emitServerMessage({ setupComplete: {} });
    return { session, ws, deskTools };
  }

  it("1-2. Ubuntu dostaje pełny kuratorowany zestaw OMNI-PILOT (bez android_* i < 171), a Android zero desktop_* (<= 62)", () => {
    const deskTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: true });
    const deskNames = deskTools.map((t) => t.name);
    expect(deskNames).toEqual(
      expect.arrayContaining([
        "desktop_launch_app",
        "desktop_cursor_move",
        "desktop_mouse_action",
        "desktop_scroll",
        "desktop_drag",
        "desktop_windows_list",
        "desktop_window_focus",
        "desktop_visual_locate",
        "desktop_visual_act",
        "desktop_ui_tree",
        "desktop_foveated_inspect",
        "desktop_omni_task",
        "desktop_type",
        "desktop_hotkey",
      ]),
    );
    expect(deskNames.some((n) => n.startsWith("android_"))).toBe(false);
    expect(deskNames).not.toContain("desktop_power");
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("desktop_power")).toBe(false);
    expect(deskTools.length).toBeLessThan(toolDefs.length);

    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: false });
    const mobileNames = mobileTools.map((t) => t.name);
    expect(mobileTools.length).toBeLessThanOrEqual(62);
    expect(mobileNames.some((n) => n.startsWith("desktop_"))).toBe(false);

    // Chrome 79 / ES2019 brak lookbehind i \p{...} w zmodyfikowanych plikach src/
    for (const rel of [
      "src/lib/liveVoice.ts",
      "src/lib/desktop.ts",
      "src/lib/omniPilot.ts",
      "src/lib/tools.ts",
      "src/components/LiveOverlay.tsx",
    ]) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(code, `${rel} ma lookbehind`).not.toMatch(/\(\?<[=!]/);
      expect(code, `${rel} ma Unicode property`).not.toMatch(/\\p\{/);
    }
  });

  it("3-7 + 14. Gemini Live WS function calls uruchamiają rzeczywiste akcje IPC i zwracają toolResponse, aby rozmowa trwała dalej", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    const { ws, session } = await startDesktopLiveSession();

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [
          { id: "c1", name: "desktop_launch_app", args: { app: "firefox" } },
          { id: "c2", name: "desktop_cursor_move", args: { mode: "named", preset: "center" } },
          { id: "c3", name: "desktop_mouse_action", args: { action: "double" } },
          { id: "c4", name: "desktop_scroll", args: { direction: "down", amount: 5 } },
          { id: "c5", name: "desktop_drag", args: { x1: 100, y1: 120, x2: 480, y2: 360 } },
        ],
      },
    });

    await waitFor(() => getToolResponses(ws).length === 5);
    const res = getToolResponses(ws);
    expect(res.map((r) => ({ id: r.id, name: r.name }))).toEqual([
      { id: "c1", name: "desktop_launch_app" },
      { id: "c2", name: "desktop_cursor_move" },
      { id: "c3", name: "desktop_mouse_action" },
      { id: "c4", name: "desktop_scroll" },
      { id: "c5", name: "desktop_drag" },
    ]);
    expect(ipcCalls.find((c) => c.op === "launch")?.args[0]).toBe("firefox");
    expect(ipcCalls.find((c) => c.op === "pilotMove")?.args[0]).toMatchObject({ mode: "named", preset: "center" });
    expect(ipcCalls.find((c) => c.op === "pilotMouse")?.args[0]).toMatchObject({ action: "double" });
    expect(ipcCalls.find((c) => c.op === "pilotScroll")?.args[0]).toMatchObject({ direction: "down", amount: 5 });
    expect(ipcCalls.find((c) => c.op === "pilotDrag")?.args[0]).toMatchObject({ x1: 100, y1: 120, x2: 480, y2: 360 });
    session.stop();
  });

  it("8. desktop_visual_locate / desktop_ui_tree + kontekstowe „kliknij go” klikają element bez zgadywania współrzędnych", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    const { ws, session } = await startDesktopLiveSession();

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "vis-1", name: "desktop_visual_locate", args: { target: "przycisk Zapisz" } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 1);
    expect(getLastScreenObservation()?.lastTarget?.label).toBe("Zapisz");

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "vis-2", name: "desktop_visual_act", args: { target: "kliknij go", action: "click" } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 2);
    const mouseCall = ipcCalls.find((c) => c.op === "pilotMouse");
    expect(mouseCall?.args[0]).toMatchObject({ action: "click", x: 840, y: 615 });

    // Odświeżenie z desktop_ui_tree również zasila obserwację dla „kliknij go”
    resetOmniPilotState();
    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "tree-1", name: "desktop_ui_tree", args: { maxNodes: 20 } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 3);
    expect(getLastScreenObservation()?.windowTitle).toContain("Firefox");
    expect(getLastScreenObservation()?.lastTarget?.x).toBe(840);
    session.stop();
  });

  it("9. desktop_omni_task przez Gemini Live wykonuje wielokrokową pętlę Obserwuj → Zaplanuj → Wykonaj → Zweryfikuj", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    hoisted.visionQueue = [
      '{"action":"focus_window","window":"Firefox","risk":"none","summary":"Przełączam na Firefox"}',
      '{"action":"visual_click","target":"Nowa karta","xNorm":200,"yNorm":60,"risk":"none","summary":"Klikam Nowa karta"}',
      '{"action":"done","risk":"none","summary":"Otwarto nową kartę i sprawdzono efekt."}',
    ];
    const { ws, session } = await startDesktopLiveSession();

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [
          { id: "omni-1", name: "desktop_omni_task", args: { goal: "Przełącz na Firefoksa i otwórz nową kartę", maxSteps: 5 } },
        ],
      },
    });

    await waitFor(() => getToolResponses(ws).length === 1, 2500);
    const out = getToolResponses(ws)[0].response.result;
    expect(out).toContain("OMNI-PILOT");
    expect(ipcCalls.some((c) => c.op === "pilotFocus")).toBe(true);
    expect(ipcCalls.some((c) => c.op === "pilotMouse")).toBe(true);
    session.stop();
  });

  it("10. desktop_type z polskimi znakami i desktop_hotkey kierują przez OMNI-PILOT Unicode z fokusem okna (z fallbackiem na legacy bez pilotTypeUnicode)", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    const { ws, session } = await startDesktopLiveSession();

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [
          { id: "u1", name: "desktop_type", args: { text: "Zażółć gęślą jaźń", window: "Firefox" } },
          { id: "u2", name: "desktop_hotkey", args: { combo: "ctrl+shift+t", window: "Firefox" } },
        ],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 2);
    expect(ipcCalls.some((c) => c.op === "pilotFocus" && c.args[0] === "Firefox")).toBe(true);
    expect(ipcCalls.some((c) => c.op === "pilotTypeUnicode" && c.args[0] === "Zażółć gęślą jaźń")).toBe(true);
    expect(ipcCalls.some((c) => c.op === "pilotHotkey" && c.args[0] === "ctrl+shift+t")).toBe(true);
    expect(ipcCalls.some((c) => c.op === "type_legacy")).toBe(false);

    // Fallback gdy starszy bridge nie ma pilotTypeUnicode
    const { ipcCalls: legacyCalls } = makeMockJarvisDesktop({ pilotTypeUnicode: undefined });
    const legacyMsg = await runTool("desktop_type", { text: "abc", window: "Terminal" });
    expect(legacyMsg).toContain("Wpisuję");
    expect(legacyCalls.some((c) => c.op === "type_legacy" && c.args[0] === "abc")).toBe(true);
    session.stop();
  });

  it("11 & 13a. Błąd IPC nie udaje sukcesu i nie zrywa sesji WebSocket, a duplikat call.id jest deduplikowany", async () => {
    const { bridge } = makeMockJarvisDesktop({
      pilotMove: vi.fn(async () => ({ ok: false, error: "err:linux-xdotool-missing" })),
    });
    const { ws, session } = await startDesktopLiveSession();

    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "err-1", name: "desktop_cursor_move", args: { preset: "center" } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 1);
    expect(getToolResponses(ws)[0].response.result).toMatch(/xdotool|Nie udało/i);

    // Kolejne wywołanie w tej samej sesji nadal działa
    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "dup-scroll", name: "desktop_scroll", args: { direction: "up", amount: 3 } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 2);

    // Duplikat ID (ten sam call.id) -> wykonuje akcję tylko raz, zwraca toolResponse
    ws.emitServerMessage({
      toolCall: {
        functionCalls: [{ id: "dup-scroll", name: "desktop_scroll", args: { direction: "up", amount: 3 } }],
      },
    });
    await waitFor(() => getToolResponses(ws).length === 3);
    expect(bridge.pilotScroll).toHaveBeenCalledTimes(1);
    session.stop();
  });

  it("12. STOP / toolCallCancellation przerywa aktywne wykonanie, a desktop-pilot.cjs abort() zwalnia wciśnięty przycisk podczas drag", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    const cancelled: string[] = [];
    const { ws, session } = await startDesktopLiveSession((ids) => {
      cancelled.push(...ids);
      abortOmniPilot();
    });

    // Anulowanie przed zakończeniem długiego kroku nie wysyła przestarzałego toolResponse
    let resolveSlow!: (v: string) => void;
    const slowPromise = new Promise<string>((r) => {
      resolveSlow = r;
    });
    const exec = createLiveToolExecutor({
      runTool: () => slowPromise,
      riskOf,
      isAutoAllowedByAutonomy,
      isHardRiskGuardBlocked,
      assessDesktopActionRisk,
    });
    const cancelWsTest = new LiveSession(
      "AIzaFakeCancelKey",
      "Sys",
      () => {},
      undefined,
      [],
      exec,
      "Charon",
      LIVE_MODEL_NATIVE,
      false,
      undefined,
      undefined,
      {
        onToolCancel: (ids) => {
          cancelled.push(...ids);
          abortOmniPilot();
        },
      },
    );
    await cancelWsTest.start();
    await waitFor(() => MockWs.instances.length >= 2);
    const cws = MockWs.instances[1];
    cws.emitServerMessage({ setupComplete: {} });
    cws.emitServerMessage({ toolCall: { functionCalls: [{ id: "slow-stop-1", name: "desktop_scroll", args: { direction: "down" } }] } });
    await new Promise((r) => setTimeout(r, 10));
    cws.emitServerMessage({ toolCallCancellation: { ids: ["slow-stop-1"] } });
    expect(cancelled).toContain("slow-stop-1");
    expect(ipcCalls.some((c) => c.op === "pilotAbort")).toBe(true);
    resolveSlow("done after cancel");
    await new Promise((r) => setTimeout(r, 20));
    expect(getToolResponses(cws).some((r) => r.id === "slow-stop-1")).toBe(false);
    cancelWsTest.stop();
    session.stop();
    void ws;

    // Test realnej logiki abort() w electron/desktop-pilot.cjs podczas drag -> wysyła mouseup 1
    const dragCmds: string[] = [];
    const pilotRef: { current?: { abort: () => void } } = {};
    const pilot = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
      run: async (cmd: string, args: string[]) => {
        const line = `${cmd} ${args.join(" ")}`;
        dragCmds.push(line);
        if (line === "xdotool mousedown 1" && pilotRef.current) {
          pilotRef.current.abort();
        }
        return { ok: true, code: 0, stdout: "", stderr: "" };
      },
      sleep: async () => {},
    });
    pilotRef.current = pilot;
    const dragRes = await pilot.drag({ x1: 100, y1: 100, x2: 500, y2: 500 });
    expect(dragRes.ok).toBe(false);
    expect(dragRes.error).toBe("err:aborted");
    await new Promise((r) => setTimeout(r, 10));
    expect(dragCmds).toContain("xdotool mouseup 1");

    // Brak wciśniętych przycisków podczas zwykłego ruchu -> abort() NIE dodaje nadmiarowych wywołań
    const idleCmds: string[] = [];
    const idlePilot = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
      run: async (cmd: string, args: string[]) => {
        idleCmds.push(`${cmd} ${args.join(" ")}`);
        return { ok: true, code: 0, stdout: "500 500\n", stderr: "" };
      },
      sleep: async () => {},
    });
    await idlePilot.moveCursor({ mode: "relative", dx: 50, dy: 0 });
    const countBefore = idleCmds.length;
    idlePilot.abort();
    await new Promise((r) => setTimeout(r, 10));
    expect(idleCmds.length).toBe(countBefore);
  });

  it("13b. RiskGuard chroni hasła, 2FA/OTP, Polkit, ctrl+alt+del (nawet z podanym window) oraz desktop_power", async () => {
    makeMockJarvisDesktop();
    const runner = vi.fn(runTool);
    const exec = createLiveToolExecutor({
      runTool: runner,
      riskOf,
      isAutoAllowedByAutonomy,
      isHardRiskGuardBlocked,
      assessDesktopActionRisk,
    });

    const pwdBlocked = await exec("desktop_type", { text: "tajne123", expectedLabel: "[PASSWORD_BLOCKED]" });
    expect(pwdBlocked).toMatch(/RiskGuard|Zablokowano/i);

    const twoFaBlocked = await exec("desktop_type", { text: "123456", target: "Kod 2FA" });
    expect(twoFaBlocked).toMatch(/RiskGuard|Zablokowano/i);

    const polkitBlocked = await exec("desktop_visual_act", { target: "Uwierzytelnienie wymagane Polkit", action: "click" });
    expect(polkitBlocked).toMatch(/RiskGuard|Polkit|Zablokowano/i);

    const cadBlocked = await exec("desktop_hotkey", { combo: "ctrl+alt+del", window: "Terminal" });
    expect(cadBlocked).toMatch(/RiskGuard|Zablokowano/i);
    expect(runner).not.toHaveBeenCalled();

    // desktop_power w STANDARD wymaga potwierdzenia dwukrokowego
    setAutonomyProfile("STANDARD");
    store.setSettings({ requireConsentAlways: true });
    const pwrWait = await exec("desktop_power", { action: "lock" });
    expect(pwrWait).toContain("WYMAGA POTWIERDZENIA");
    expect(runner).not.toHaveBeenCalled();
  });

  it("launch-app.cjs aliasy PL/folderów oraz dual_cortex_execute lokalny fallback na Ubuntu gdy :3230 jest offline", async () => {
    const { ipcCalls } = makeMockJarvisDesktop();
    const launchCode = fs.readFileSync(path.resolve(process.cwd(), "electron/launch-app.cjs"), "utf8");
    expect(launchCode).toContain("firefoksa:");
    expect(launchCode).toContain('"vs code"');
    expect(launchCode).toContain("pobrane:");
    expect(launchCode).toContain("jarvis:");

    globalThis.fetch = vi.fn(() => Promise.reject(new Error("fetch ECONNREFUSED 127.0.0.1:3230"))) as unknown as typeof fetch;
    const localResult = await runTool("dual_cortex_execute", { command: "przesuń kursor w prawo" });
    expect(localResult).toContain("kursor");
    expect(ipcCalls.some((c) => c.op === "pilotMove")).toBe(true);

    // Polecenie dotyczące telefonu Android nie próbuje udawać wykonania na lokalnym pulpicie
    const androidResult = await runTool("dual_cortex_execute", { command: "wyślij SMS na Androida" });
    expect(androidResult).toContain("Dual-Cortex");
  });
});
