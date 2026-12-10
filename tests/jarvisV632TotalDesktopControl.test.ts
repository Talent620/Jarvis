/**
 * JARVIS 6.3.2 — TOTAL DESKTOP CONTROL
 * Sprawdza rozszerzone sterowanie oknami (X11 wmctrl, Wayland JARVIS GNOME Bridge v2, uczciwy fallback klawiszowy),
 * układy wielu okien, listę monitorów oraz spójność okablowania narzędzi (RISK, toolSelector, Gemini Live, MCP, pakiet .deb).
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toolDefs } from "../src/lib/tools";
import { riskOf } from "../src/lib/permissions";
import { LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { DESKTOP_WINDOW_ACTIONS, DESKTOP_WINDOW_LAYOUTS } from "../src/lib/desktop";

const require = createRequire(import.meta.url);
const {
  createDesktopPilot,
  computeSnapRect,
  computeLayoutRects,
  rectMatches,
  comboToYdotoolKeys,
  WINDOW_ACTIONS,
  WINDOW_LAYOUTS,
  GLOBAL_HOTKEY_ALLOWLIST,
} = require("../electron/desktop-pilot.cjs");

type RunResult = { ok: boolean; code: number | string; stdout: string; stderr: string };
type Call = { cmd: string; args: string[] };
const OK = (stdout = ""): RunResult => ({ ok: true, code: 0, stdout, stderr: "" });
const FAIL = (code: number | string = 1): RunResult => ({ ok: false, code, stdout: "", stderr: "" });
const WAYLAND_ENV = { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" };
const X11_ENV = { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" };
const methodOf = (args: string[]) => args[args.indexOf("--method") + 1] || "";

describe("JARVIS 6.3.2 — geometria okien (funkcje czyste)", () => {
  const mon = { x: 0, y: 0, width: 1920, height: 1080 };

  it("computeSnapRect liczy połowy, ćwiartki, środek i move_resize w obrębie monitora", () => {
    expect(computeSnapRect("snap_left", mon)).toEqual({ x: 0, y: 0, width: 960, height: 1080 });
    expect(computeSnapRect("snap_right", mon)).toEqual({ x: 960, y: 0, width: 960, height: 1080 });
    expect(computeSnapRect("snap_bottom_right", mon)).toEqual({ x: 960, y: 540, width: 960, height: 540 });
    expect(computeSnapRect("snap_right", { x: 1920, y: 0, width: 2560, height: 1440 })).toEqual({ x: 3200, y: 0, width: 1280, height: 1440 });
    const center = computeSnapRect("center", mon);
    expect(center.x + center.width / 2).toBeCloseTo(960, 0);
    expect(computeSnapRect("move_resize", mon, { x: 100, y: 50, width: 800, height: 600 })).toEqual({ x: 100, y: 50, width: 800, height: 600 });
    expect(computeSnapRect("move_resize", mon, { width: 99999, height: 10 })).toMatchObject({ width: 1920, height: 150 });
    expect(computeSnapRect("close", mon)).toBeNull();
  });

  it("computeLayoutRects pokrywa ekran bez nakładania dla side_by_side, grid i rows", () => {
    const sbs = computeLayoutRects("side_by_side", mon, 2);
    expect(sbs).toEqual([
      { x: 0, y: 0, width: 960, height: 1080 },
      { x: 960, y: 0, width: 960, height: 1080 },
    ]);
    const grid4 = computeLayoutRects("grid", mon, 4);
    expect(grid4).toHaveLength(4);
    expect(grid4.reduce((s: number, r: { width: number; height: number }) => s + r.width * r.height, 0)).toBe(1920 * 1080);
    const grid3 = computeLayoutRects("grid", mon, 3);
    expect(grid3[0]).toEqual({ x: 0, y: 0, width: 960, height: 1080 });
    const rows = computeLayoutRects("rows", mon, 3);
    expect(rows.map((r: { height: number }) => r.height).reduce((a: number, b: number) => a + b, 0)).toBe(1080);
    const cascade = computeLayoutRects("cascade", mon, 3);
    expect(cascade[1].x).toBeGreaterThan(cascade[0].x);
    expect(computeLayoutRects("grid", mon, 1)).toEqual([mon]);
  });

  it("rectMatches toleruje dekoracje okna, ale odrzuca brak geometrii", () => {
    expect(rectMatches({ x: 0, y: 37, width: 960, height: 1043 }, { x: 0, y: 0, width: 960, height: 1080 })).toBe(true);
    expect(rectMatches({ x: 500, y: 0, width: 960, height: 1080 }, { x: 0, y: 0, width: 960, height: 1080 })).toBe(false);
    expect(rectMatches(null, { x: 0, y: 0, width: 1, height: 1 })).toBe(false);
  });

  it("comboToYdotoolKeys mapuje skróty na kody wciśnięcia/zwolnienia w odwrotnej kolejności", () => {
    expect(comboToYdotoolKeys("super+left")).toEqual(["125:1", "105:1", "105:0", "125:0"]);
    expect(comboToYdotoolKeys("alt+f4")).toEqual(["56:1", "62:1", "62:0", "56:0"]);
    expect(comboToYdotoolKeys("ctrl+nieznany")).toBeNull();
  });

  it("allowlista skrótów obejmuje sterowanie oknami, ale NIE zabija sesji", () => {
    for (const c of ["alt+f4", "super", "super+left", "super+right", "super+up", "super+d", "ctrl+shift+t", "f11", "super+shift+left"]) {
      expect(GLOBAL_HOTKEY_ALLOWLIST.has(c)).toBe(true);
    }
    expect(GLOBAL_HOTKEY_ALLOWLIST.has("ctrl+alt+delete")).toBe(false);
    expect(GLOBAL_HOTKEY_ALLOWLIST.has("ctrl+alt+backspace")).toBe(false);
  });

  it("listy akcji i układów są identyczne w Electron i w renderer (jedno źródło prawdy dla narzędzi)", () => {
    expect([...DESKTOP_WINDOW_ACTIONS]).toEqual(WINDOW_ACTIONS);
    expect([...DESKTOP_WINDOW_LAYOUTS]).toEqual(WINDOW_LAYOUTS);
  });
});

describe("JARVIS 6.3.2 — X11 (wmctrl) z weryfikacją geometrii", () => {
  function x11Pilot(opts: { geometry?: string; closeRemoves?: boolean } = {}) {
    const calls: Call[] = [];
    let closed = false;
    let geometry = opts.geometry || "0x03200007  0 0 0 800 600 host Mozilla Firefox";
    const pilot = createDesktopPilot({
      platform: "linux",
      env: X11_ENV,
      sleep: async () => {},
      getScreenSize: () => ({ width: 1920, height: 1080 }),
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        if (cmd === "wmctrl" && args[0] === "-l") {
          const rows = ["0x03200007  0 host Mozilla Firefox", "0x04400001  0 host Terminal", "0x05500002  0 host Authentication Required"];
          return OK((closed ? rows.slice(1) : rows).join("\n"));
        }
        if (cmd === "wmctrl" && args[0] === "-lG") return OK(geometry);
        if (cmd === "xrandr") return OK("Monitors: 1\n 0: +*eDP-1 1920/344x1080/194+0+0  eDP-1");
        if (cmd === "wmctrl" && args.includes("-e")) {
          const g = args[args.indexOf("-e") + 1].split(",").map(Number);
          geometry = `0x03200007  0 ${g[1]} ${g[2]} ${g[3]} ${g[4]} host Mozilla Firefox`;
          return OK();
        }
        if (cmd === "wmctrl" && args.includes("-c")) {
          closed = opts.closeRemoves !== false;
          return OK();
        }
        if (cmd === "wmctrl") return OK();
        return FAIL();
      },
    });
    return { pilot, calls };
  }

  it("snap_left przesuwa okno przez wmctrl -e i potwierdza nową geometrię (SUCCESS)", async () => {
    const { pilot, calls } = x11Pilot();
    const res = await pilot.manageWindow({ action: "snap_left", query: "firefox" });
    expect(res).toMatchObject({ ok: true, status: "SUCCESS", backend: "wmctrl", verified: true, rect: { x: 0, y: 0, width: 960, height: 1080 } });
    expect(calls.some((c) => c.cmd === "wmctrl" && c.args.includes("0,0,0,960,1080"))).toBe(true);
  });

  it("move_resize bez potwierdzenia geometrii zwraca UNVERIFIED, nie SUCCESS", async () => {
    const calls: Call[] = [];
    const pilot = createDesktopPilot({
      platform: "linux",
      env: X11_ENV,
      sleep: async () => {},
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        if (cmd === "wmctrl" && args[0] === "-l") return OK("0x03200007  0 host Mozilla Firefox");
        if (cmd === "wmctrl" && args[0] === "-lG") return OK("0x03200007  0 1500 900 300 200 host Mozilla Firefox");
        if (cmd === "wmctrl") return OK();
        return FAIL();
      },
    });
    const res = await pilot.manageWindow({ action: "move_resize", query: "firefox", x: 10, y: 10, width: 900, height: 700 });
    expect(res).toMatchObject({ ok: true, status: "UNVERIFIED", verified: false });
  });

  it("close zamyka okno przez wmctrl -c i sprawdza, że zniknęło", async () => {
    const { pilot, calls } = x11Pilot();
    const res = await pilot.manageWindow({ action: "close", query: "firefox" });
    expect(res).toMatchObject({ ok: true, status: "SUCCESS", verified: true });
    expect(calls.some((c) => c.cmd === "wmctrl" && c.args.join(" ") === "-i -c 0x03200007")).toBe(true);
  });

  it("close okna pytającego o zapis zwraca UNVERIFIED z wyjaśnieniem", async () => {
    const { pilot } = x11Pilot({ closeRemoves: false });
    const res = await pilot.manageWindow({ action: "close", query: "firefox" });
    expect(res).toMatchObject({ ok: true, status: "UNVERIFIED", verified: false });
    expect(String(res.detail)).toMatch(/zapis/);
  });

  it("fullscreen / pin_top / show_desktop używają natywnych właściwości wmctrl", async () => {
    const { pilot, calls } = x11Pilot();
    expect(await pilot.manageWindow({ action: "fullscreen", query: "firefox" })).toMatchObject({ ok: true, status: "SUCCESS" });
    expect(await pilot.manageWindow({ action: "pin_top", query: "terminal" })).toMatchObject({ ok: true, status: "SUCCESS" });
    expect(await pilot.manageWindow({ action: "show_desktop" })).toMatchObject({ ok: true, status: "SUCCESS", backend: "wmctrl" });
    const joined = calls.map((c) => `${c.cmd} ${c.args.join(" ")}`);
    expect(joined).toContain("wmctrl -i -r 0x03200007 -b add,fullscreen");
    expect(joined).toContain("wmctrl -i -r 0x04400001 -b add,above");
    expect(joined).toContain("wmctrl -k on");
  });

  it("okno uwierzytelniania jest chronione przez RiskGuard (PERMISSION_REQUIRED)", async () => {
    const { pilot, calls } = x11Pilot();
    const res = await pilot.manageWindow({ action: "close", query: "authentication" });
    expect(res).toMatchObject({ ok: false, status: "PERMISSION_REQUIRED", error: "err:riskguard-blocked" });
    expect(calls.some((c) => c.args.includes("-c"))).toBe(false);
  });

  it("nieznana akcja i brak celu są odrzucane bez wykonywania poleceń", async () => {
    const { pilot, calls } = x11Pilot();
    expect(await pilot.manageWindow({ action: "format_disk", query: "x" })).toMatchObject({ ok: false, error: "err:unknown-action" });
    expect(await pilot.manageWindow({ action: "close", query: "" })).toMatchObject({ ok: false, error: "err:empty" });
    expect(calls).toHaveLength(0);
  });

  it("arrangeWindows side_by_side układa dwa okna i raportuje każde osobno", async () => {
    const geoms: Record<string, string> = {
      "0x03200007": "0x03200007  0 0 0 800 600 host Mozilla Firefox",
      "0x04400001": "0x04400001  0 0 0 800 600 host Terminal",
    };
    const pilot = createDesktopPilot({
      platform: "linux",
      env: X11_ENV,
      sleep: async () => {},
      run: async (cmd: string, args: string[]) => {
        if (cmd === "wmctrl" && args[0] === "-l") return OK("0x03200007  0 host Mozilla Firefox\n0x04400001  0 host Terminal");
        if (cmd === "wmctrl" && args[0] === "-lG") return OK(Object.values(geoms).join("\n"));
        if (cmd === "xrandr") return OK("Monitors: 1\n 0: +*eDP-1 1920/344x1080/194+0+0  eDP-1");
        if (cmd === "wmctrl" && args.includes("-e")) {
          const id = args[args.indexOf("-r") + 1];
          const g = args[args.indexOf("-e") + 1].split(",").map(Number);
          geoms[id] = `${id}  0 ${g[1]} ${g[2]} ${g[3]} ${g[4]} host W`;
          return OK();
        }
        if (cmd === "wmctrl") return OK();
        return FAIL();
      },
    });
    const res = await pilot.arrangeWindows({ layout: "side_by_side", queries: ["firefox", "terminal"] });
    expect(res).toMatchObject({ ok: true, status: "SUCCESS", arranged: 2, verified: 2, total: 2 });
    expect(geoms["0x04400001"]).toContain(" 960 0 960 1080 ");
  });

  it("listMonitors parsuje xrandr (wiele monitorów)", async () => {
    const pilot = createDesktopPilot({
      platform: "linux",
      env: X11_ENV,
      run: async (cmd: string) =>
        cmd === "xrandr"
          ? OK("Monitors: 2\n 0: +*eDP-1 1920/344x1080/194+0+0  eDP-1\n 1: +HDMI-1 2560/597x1440/336+1920+0  HDMI-1")
          : FAIL(),
    });
    const res = await pilot.listMonitors();
    expect(res).toMatchObject({ ok: true, backend: "xrandr" });
    expect(res.monitors).toHaveLength(2);
    expect(res.monitors[1]).toMatchObject({ name: "HDMI-1", x: 1920, width: 2560, primary: false });
  });
});

describe("JARVIS 6.3.2 — Wayland (JARVIS GNOME Bridge v2 + fallback)", () => {
  const WINDOWS = `('[{"id":77,"title":"Mozilla Firefox","wmClass":"firefox","monitor":0,"workspace":0,"active":true},{"id":88,"title":"Terminal","wmClass":"org.gnome.Console","monitor":0}]',)`;
  const MONITORS = `('[{"index":0,"primary":true,"x":0,"y":0,"width":1920,"height":1080,"workX":0,"workY":32,"workWidth":1920,"workHeight":1048}]',)`;

  it("listWindows i focusWindow używają natywnego mostka GNOME (wszystkie okna, nie tylko XWayland)", async () => {
    const calls: Call[] = [];
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        const m = methodOf(args);
        if (m.endsWith("GetWindows")) return OK(WINDOWS);
        if (m.endsWith("ActivateWindow")) return OK(`('{"ok":true,"id":88}',)`);
        return FAIL();
      },
    });
    const list = await pilot.listWindows();
    expect(list).toMatchObject({ ok: true, backend: "gnome-bridge" });
    expect(list.windows.map((w: { id: string }) => w.id)).toEqual(["gnome:77", "gnome:88"]);
    const focus = await pilot.focusWindow("console");
    expect(focus).toMatchObject({ ok: true, backend: "gnome-bridge" });
    expect(calls.some((c) => methodOf(c.args).endsWith("ActivateWindow") && c.args.includes("88"))).toBe(true);
    expect(calls.some((c) => c.cmd === "wmctrl")).toBe(false);
  });

  it("snap_right używa MoveResizeWindow w obszarze roboczym (bez górnego paska) i weryfikuje prostokąt", async () => {
    const calls: Call[] = [];
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      sleep: async () => {},
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        const m = methodOf(args);
        if (m.endsWith("GetWindows")) return OK(WINDOWS);
        if (m.endsWith("GetMonitors")) return OK(MONITORS);
        if (m.endsWith("MoveResizeWindow")) return OK(`('{"ok":true,"id":77,"rect":{"x":960,"y":32,"width":960,"height":1048}}',)`);
        return FAIL();
      },
    });
    const res = await pilot.manageWindow({ action: "snap_right", query: "firefox" });
    expect(res).toMatchObject({ ok: true, status: "SUCCESS", backend: "gnome-bridge", verified: true, rect: { x: 960, y: 32, width: 960, height: 1048 } });
    const mv = calls.find((c) => methodOf(c.args).endsWith("MoveResizeWindow"));
    expect(mv?.args.slice(-5)).toEqual(["77", "960", "32", "960", "1048"]);
  });

  it("fullscreen, pin_top, close i show_desktop przez mostek v2", async () => {
    let closed = false;
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      sleep: async () => {},
      run: async (_cmd: string, args: string[]) => {
        const m = methodOf(args);
        if (m.endsWith("GetWindows")) return OK(closed ? `('[{"id":88,"title":"Terminal"}]',)` : WINDOWS);
        if (m.endsWith("SetFullscreen") || m.endsWith("SetAbove")) return OK(`('{"ok":true}',)`);
        if (m.endsWith("CloseWindow")) {
          closed = true;
          return OK(`('{"ok":true}',)`);
        }
        if (m.endsWith("ShowDesktop")) return OK(`('{"ok":true,"minimized":2}',)`);
        return FAIL();
      },
    });
    expect(await pilot.manageWindow({ action: "fullscreen", query: "firefox" })).toMatchObject({ ok: true, status: "SUCCESS", backend: "gnome-bridge" });
    expect(await pilot.manageWindow({ action: "pin_top", query: "firefox" })).toMatchObject({ ok: true, status: "SUCCESS" });
    expect(await pilot.manageWindow({ action: "close", query: "firefox" })).toMatchObject({ ok: true, status: "SUCCESS", verified: true });
    expect(await pilot.manageWindow({ action: "show_desktop" })).toMatchObject({ ok: true, status: "SUCCESS", minimized: 2 });
  });

  it("starszy mostek (brak metody) → skrót klawiszowy przez ydotool, uczciwie UNVERIFIED", async () => {
    const calls: Call[] = [];
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      sleep: async () => {},
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        const m = methodOf(args);
        if (m.endsWith("GetWindows")) return OK(WINDOWS);
        if (m.endsWith("GetMonitors")) return OK(MONITORS);
        if (m.endsWith("ActivateWindow")) return OK(`('{"ok":true}',)`);
        if (cmd === "wtype") return FAIL("ENOENT");
        if (cmd === "ydotool") return OK();
        return FAIL();
      },
    });
    const res = await pilot.manageWindow({ action: "snap_left", query: "firefox" });
    expect(res).toMatchObject({ ok: true, status: "UNVERIFIED", verified: false, backend: "keyboard:super+left" });
    const yd = calls.find((c) => c.cmd === "ydotool");
    expect(yd?.args).toEqual(["key", "125:1", "105:1", "105:0", "125:0"]);
  });

  it("bez mostka i bez narzędzi wejścia: move_monitor pozostaje UNAVAILABLE (bez fałszywego sukcesu)", async () => {
    const pilot = createDesktopPilot({ platform: "linux", env: WAYLAND_ENV, sleep: async () => {}, run: async () => FAIL() });
    expect(await pilot.manageWindow({ action: "move_monitor", query: "firefox", monitor: 1 })).toMatchObject({
      ok: false,
      status: "UNAVAILABLE",
      error: "err:wayland-window-move-unavailable",
    });
    expect(await pilot.manageWindow({ action: "snap_left", query: "firefox" })).toMatchObject({ ok: false, status: "UNAVAILABLE" });
  });

  it("globalHotkey na Wayland: wtype, a gdy zawodzi — ydotool", async () => {
    const calls: Call[] = [];
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        if (cmd === "wtype") return FAIL(1);
        if (cmd === "ydotool") return OK();
        return FAIL();
      },
    });
    expect(await pilot.globalHotkey("alt+f4")).toMatchObject({ ok: true });
    expect(calls.map((c) => c.cmd)).toEqual(["wtype", "ydotool"]);
    expect(await pilot.globalHotkey("ctrl+alt+delete")).toMatchObject({ ok: false, error: "err:hotkey-not-allowed" });
  });

  it("listMonitors na Wayland zwraca obszar roboczy z mostka", async () => {
    const pilot = createDesktopPilot({
      platform: "linux",
      env: WAYLAND_ENV,
      run: async (_cmd: string, args: string[]) => (methodOf(args).endsWith("GetMonitors") ? OK(MONITORS) : FAIL()),
    });
    const res = await pilot.listMonitors();
    expect(res).toMatchObject({ ok: true, backend: "gnome-bridge" });
    expect(res.monitors[0]).toMatchObject({ workY: 32, workHeight: 1048 });
  });
});

describe("JARVIS 6.3.2 — spójność okablowania", () => {
  const byName = new Map(toolDefs.map((t) => [t.name, t]));

  it("nowe narzędzia istnieją, są sklasyfikowane w RISK i dostępne dla Gemini Live na komputerze", () => {
    for (const name of ["desktop_window_manage", "desktop_window_layout", "desktop_monitors_list"]) {
      expect(byName.has(name)).toBe(true);
      expect(LIVE_VOICE_DESKTOP_TOOLS).toContain(name);
    }
    expect(riskOf("desktop_monitors_list")).toBe("read");
    expect(riskOf("desktop_window_layout")).toBe("outbound");
    expect(riskOf("desktop_window_manage")).toBe("outbound");
    expect(LIVE_VOICE_DESKTOP_TOOLS).not.toContain("desktop_power");
  });

  it("schemat desktop_window_manage obejmuje wszystkie akcje pilota + geometrię", () => {
    const params = JSON.stringify(byName.get("desktop_window_manage")?.input_schema || {});
    for (const a of WINDOW_ACTIONS) expect(params).toContain(`"${a}"`);
    for (const k of ["\"x\"", "\"y\"", "\"width\"", "\"height\""]) expect(params).toContain(k);
    const layoutParams = JSON.stringify(byName.get("desktop_window_layout")?.input_schema || {});
    for (const l of WINDOW_LAYOUTS) expect(layoutParams).toContain(`"${l}"`);
  });

  it("IPC, preload, MCP laptopa i pakiet .deb zawierają nowe możliwości", () => {
    const main = readFileSync("electron/main.cjs", "utf8");
    const preload = readFileSync("electron/preload.cjs", "utf8");
    const mcp = readFileSync("scripts/laptop-mcp-server.mjs", "utf8");
    const builder = JSON.parse(readFileSync("electron-builder.json", "utf8"));
    expect(main).toContain("jarvis:pilot-arrange-windows");
    expect(preload).toContain("pilotArrangeWindows");
    expect(preload).toContain("jarvis:pilot-arrange-windows");
    expect(mcp).toContain("laptop_window_layout");
    expect(JSON.stringify(builder.extraResources || [])).toContain("jarvis-gnome-bridge");
  });

  it("mostek GNOME v2 deklaruje nowe metody D-Bus i obsługiwane wersje GNOME", () => {
    const ext = readFileSync("scripts/jarvis-gnome-bridge/extension.js", "utf8");
    for (const m of ["CloseWindow", "SetFullscreen", "SetAbove", "MoveResizeWindow", "ShowDesktop"]) {
      expect(ext).toContain(`<method name="${m}">`);
    }
    const meta = JSON.parse(readFileSync("scripts/jarvis-gnome-bridge/metadata.json", "utf8"));
    expect(meta["shell-version"]).toEqual(expect.arrayContaining(["46", "47", "48"]));
  });

  it("instalator i aktualizator instalują mostek GNOME (best effort, bez sudo dla rozszerzenia)", () => {
    const installer = readFileSync("scripts/install-ubuntu-ready.sh", "utf8");
    const updater = readFileSync("scripts/update-jarvis.sh", "utf8");
    expect(installer).toContain("install_desktop_control_best_effort");
    expect(updater).toContain("jarvis-gnome-bridge");
  });
});
