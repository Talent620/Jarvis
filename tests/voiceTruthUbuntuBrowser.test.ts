/**
 * Prawdomówne sterowanie Ubuntu i przeglądarką (v6.3.4): okna X11/Wayland z weryfikacją stanu,
 * wykrywanie przeglądarek i kart, stan Gemini, brak autoryzacji oraz straż przed fałszywym „zrobiłem”.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { toolDefs } from "../src/lib/tools";
import { riskOf } from "../src/lib/permissions";
import { LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import {
  claimsExecution,
  guardUnverifiedClaims,
  makeEnvelope,
  formatEnvelope,
  statusOfToolOutput,
  beginTurnToolLog,
  noteToolResult,
  getTurnToolLog,
} from "../src/lib/voiceTruth";

const require = createRequire(import.meta.url);
const { createDesktopPilot } = require("../electron/desktop-pilot.cjs");
const aw = require("../electron/browser-awareness.cjs");
const { createBrowserBridgeService } = require("../electron/browser-bridge.cjs");

type R = { ok: boolean; code: number | string; stdout: string; stderr: string };
const OK = (stdout = ""): R => ({ ok: true, code: 0, stdout, stderr: "" });
const FAIL = (code: number | string = 1): R => ({ ok: false, code, stdout: "", stderr: "" });
const X11 = { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" };
const WL = { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" };
const WM_LIST = "0x03200007  0 host JARVIS — Asystent\n0x03400003  0 host Terminal\n";

function pilot(env: Record<string, string>, handler: (cmd: string, args: string[]) => R) {
  return createDesktopPilot({
    platform: "linux",
    env,
    sleep: async () => undefined,
    run: async (cmd: string, args: string[]) => handler(cmd, args),
    getScreenSize: () => ({ width: 1920, height: 1080 }),
  });
}

describe("Ubuntu X11 — minimalizacja z weryfikacją stanu okna", () => {
  it("minimalizuje konkretne okno i potwierdza _NET_WM_STATE_HIDDEN (SUCCESS + evidence)", async () => {
    const calls: string[] = [];
    const p = pilot(X11, (cmd, args) => {
      calls.push(`${cmd} ${args.join(" ")}`);
      if (cmd === "wmctrl") return OK(WM_LIST);
      if (cmd === "xdotool") return OK();
      if (cmd === "xprop") return OK("_NET_WM_STATE(ATOM) = _NET_WM_STATE_HIDDEN, _NET_WM_STATE_SKIP_TASKBAR\n");
      return FAIL("ENOENT");
    });
    const r = await p.manageWindow({ action: "minimize", query: "jarvis" });
    expect(r.status).toBe("SUCCESS");
    expect(r.verified).toBe(true);
    expect(r.evidence).toMatchObject({ hidden: true, expected: "minimized" });
    expect(calls).toContain("xdotool windowminimize 0x03200007");
  });

  it("polecenie przeszło, ale stan się nie zmienił → FAILED, nie SUCCESS", async () => {
    const p = pilot(X11, (cmd) => (cmd === "wmctrl" ? OK(WM_LIST) : cmd === "xdotool" ? OK() : OK("_NET_WM_STATE(ATOM) =\n")));
    const r = await p.manageWindow({ action: "minimize", query: "jarvis" });
    expect(r.ok).toBe(false);
    expect(r.status).toBe("FAILED");
    expect(r.error).toBe("err:state-not-changed");
  });

  it("brak xprop → UNVERIFIED (nigdy verified:true)", async () => {
    const p = pilot(X11, (cmd) => (cmd === "wmctrl" ? OK(WM_LIST) : cmd === "xdotool" ? OK() : FAIL("ENOENT")));
    const r = await p.manageWindow({ action: "minimize", query: "jarvis" });
    expect(r.status).toBe("UNVERIFIED");
    expect(r.verified).toBe(false);
  });

  it("brak okna → err:window-not-found; brak xdotool → UNAVAILABLE", async () => {
    const p1 = pilot(X11, (cmd) => (cmd === "wmctrl" ? OK(WM_LIST) : FAIL("ENOENT")));
    const miss = await p1.manageWindow({ action: "minimize", query: "nieistniejace" });
    expect(miss).toMatchObject({ ok: false, error: "err:window-not-found" });
    const noTool = await p1.manageWindow({ action: "minimize", query: "terminal" });
    expect(noTool).toMatchObject({ ok: false, status: "UNAVAILABLE", error: "err:xdotool-missing" });
  });

  it("maksymalizacja i przywrócenie są weryfikowane", async () => {
    let maximized = false;
    const p = pilot(X11, (cmd, args) => {
      if (cmd === "wmctrl" && args[0] === "-l") return OK(WM_LIST);
      if (cmd === "wmctrl" && args.includes("-b")) { maximized = args.some((a) => a.startsWith("add")); return OK(); }
      if (cmd === "xprop") return OK(maximized ? "_NET_WM_STATE(ATOM) = _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_MAXIMIZED_HORZ\n" : "_NET_WM_STATE(ATOM) =\n");
      return OK();
    });
    expect((await p.manageWindow({ action: "maximize", query: "terminal" })).status).toBe("SUCCESS");
    expect((await p.manageWindow({ action: "restore", query: "terminal" })).status).toBe("SUCCESS");
  });
});

describe("Wayland / wykrywanie sesji", () => {
  it("detectSession rozróżnia x11, wayland i unknown", () => {
    expect(aw.detectSession(X11)).toBe("x11");
    expect(aw.detectSession(WL)).toBe("wayland");
    expect(aw.detectSession({})).toBe("unknown");
  });

  it("Wayland bez GNOME Bridge nie udaje sukcesu minimalizacji", async () => {
    const p = pilot(WL, () => FAIL("ENOENT"));
    const r = await p.manageWindow({ action: "minimize", query: "jarvis" });
    expect(r.status).not.toBe("SUCCESS");
    expect(r.verified === true).toBe(false);
  });
});

describe("Przeglądarki i karty", () => {
  it("wykrywa uruchomione przeglądarki z listy procesów (bez argumentów/URL)", async () => {
    const r = await aw.detectBrowsers(async () => OK("systemd\nfirefox\nchrome\nbash\n"));
    expect(r.success).toBe(true);
    expect(r.result.browsers.map((b: { id: string }) => b.id).sort()).toEqual(["chrome", "firefox"]);
    const none = await aw.detectBrowsers(async () => OK("bash\n"));
    expect(none.result.running).toBe(false);
    const broken = await aw.detectBrowsers(async () => FAIL("ENOENT"));
    expect(broken).toMatchObject({ success: false, status: "UNAVAILABLE" });
  });

  it("sanitizeTab odcina parametry zapytania i fragmenty adresu", () => {
    const t = aw.sanitizeTab({ tabId: 1, url: "https://gemini.google.com/app/abc?token=SECRET#x", title: "Gemini" });
    expect(t.url).toBe("https://gemini.google.com/app/abc");
    expect(JSON.stringify(t)).not.toContain("SECRET");
  });

  it("brak sparowanego rozszerzenia → PERMISSION_REQUIRED dla kart i Gemini (jawna autoryzacja)", async () => {
    const svc = createBrowserBridgeService({ storageDir: null, port: 0 });
    try {
      for (const action of ["tabs_list", "gemini_status", "tab_switch", "tab_open"]) {
        const r = await svc.command({ action, query: "gemini", url: "https://example.com" });
        expect(r.success).toBe(false);
        expect(r.status).toBe("PERMISSION_REQUIRED");
        expect(r.error).toBe("err:browser-not-authorized");
      }
    } finally {
      svc.close();
    }
  });
});

describe("Gemini — otwarte / generuje / skończone / niedostępne", () => {
  const tab = (url: string, active = true) => ({ tabId: 7, windowId: 1, active, url, title: "Gemini" });
  it("brak karty Gemini → open:false", () => {
    const r = aw.classifyGemini({ tabs: [tab("https://example.com/")], domState: null });
    expect(r).toMatchObject({ success: true, status: "SUCCESS", result: { open: false } });
  });
  it("generating / finished / waiting_for_prompt są potwierdzone", () => {
    const tabs = [tab("https://gemini.google.com/app")];
    expect(aw.classifyGemini({ tabs, domState: { state: "generating", responses: 2 } }).result.state).toBe("generating");
    expect(aw.classifyGemini({ tabs, domState: { state: "finished", responses: 2 } }).result.state).toBe("finished");
    expect(aw.classifyGemini({ tabs, domState: { state: "waiting_for_prompt", responses: 0 } }).result.state).toBe("waiting_for_prompt");
  });
  it("stan nieznany lub brak odpowiedzi strony → UNVERIFIED, success=false", () => {
    const tabs = [tab("https://gemini.google.com/app")];
    const r = aw.classifyGemini({ tabs, domState: null });
    expect(r).toMatchObject({ success: false, status: "UNVERIFIED", error: "err:gemini-state-unconfirmed" });
    expect(aw.classifyGemini({ tabs, domState: { state: "unknown" } }).success).toBe(false);
  });
});

describe("Prawdomówność modelu", () => {
  it("kontrakt narzędzia: success, status, result, error, evidence", () => {
    const e = makeEnvelope("FAILED", { error: "err:x" });
    expect(Object.keys(e).sort()).toEqual(["error", "evidence", "result", "status", "success"]);
    expect(e.success).toBe(false);
    expect(statusOfToolOutput(formatEnvelope("browser", "x", e))).toBe("FAILED");
  });

  it("model twierdzi „zminimalizowałem” bez wywołania narzędzia → zastąpione „Nie udało się potwierdzić”", () => {
    beginTurnToolLog();
    expect(claimsExecution("Zminimalizowałem okno JARVIS.")).toBe(true);
    const g = guardUnverifiedClaims("Zminimalizowałem okno JARVIS.");
    expect(g.rewritten).toBe(true);
    expect(g.reason).toBe("no-tool-call");
    expect(g.text).toContain("Nie udało się potwierdzić");
  });

  it("narzędzie zwróciło błąd/brak uprawnień, a model mówi „gotowe” → uczciwy komunikat z przyczyną", () => {
    beginTurnToolLog();
    noteToolResult("desktop_window_manage", "[PERMISSION_REQUIRED][desktop-local] brak zgody");
    const g = guardUnverifiedClaims("Przełączyłem okno, wszystko działa.");
    expect(g.rewritten).toBe(true);
    expect(g.text).toContain("PERMISSION_REQUIRED");
    beginTurnToolLog();
    noteToolResult("browser_tab_switch", "[UNVERIFIED][browser] x");
    expect(guardUnverifiedClaims("Przełączyłem kartę.").reason).toBe("tool-not-confirmed");
  });

  it("potwierdzony SUCCESS przepuszcza odpowiedź; zwykła rozmowa nie jest ruszana", () => {
    beginTurnToolLog();
    noteToolResult("desktop_window_manage", "[SUCCESS][desktop-local] ok");
    expect(guardUnverifiedClaims("Zminimalizowałem okno.").rewritten).toBe(false);
    beginTurnToolLog();
    expect(guardUnverifiedClaims("Gotowe, oto streszczenie dokumentu.").rewritten).toBe(false);
  });

  it("dziennik tury zapisuje tylko nazwę i status (bez treści wyniku/tokenów)", () => {
    beginTurnToolLog();
    noteToolResult("browser_tabs_list", "[SUCCESS][browser] token=abc123SECRET tytuł karty");
    expect(JSON.stringify(getTurnToolLog())).not.toContain("SECRET");
  });
});

describe("Okablowanie narzędzi przeglądarki", () => {
  const names = ["browser_status", "browser_tabs_list", "browser_gemini_status", "browser_tab_switch", "browser_tab_open"];
  it("każde narzędzie jest zdefiniowane, sklasyfikowane w RISK i dostępne w Live (desktop)", () => {
    const defs = new Set(toolDefs.map((t) => t.name));
    for (const n of names) {
      expect(defs.has(n)).toBe(true);
      expect(LIVE_VOICE_DESKTOP_TOOLS.has(n)).toBe(true);
    }
    expect(riskOf("browser_tabs_list")).toBe("read");
    expect(riskOf("browser_gemini_status")).toBe("read");
    expect(riskOf("browser_tab_switch")).toBe("outbound");
    expect(riskOf("browser_tab_open")).toBe("outbound");
  });
});
