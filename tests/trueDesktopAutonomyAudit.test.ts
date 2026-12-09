// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as ts from "typescript";
import { createRequire } from "node:module";

import {
  buildLiveDesktopCapabilityPrompt,
  classifyDesktopError,
  formatDesktopOutcome,
} from "../src/lib/desktopExecutionContract";
import { askOllamaNative } from "../src/lib/providers/ollama";
import { diagnoseError } from "../src/lib/errorDoctor";
import { LIVE_VOICE_DESKTOP_TOOLS, LIVE_VOICE_STYLE, selectLiveVoiceTools } from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";
import { runTool, toolDefs } from "../src/lib/tools";

const require = createRequire(import.meta.url);
const { listLocalDir, searchLocalFiles, resolveSafeHomePath } = require("../electron/linux-files.cjs");
const { launchLinuxDetailed, resolveCandidates } = require("../electron/launch-app.cjs");
const { linuxVolumeStatus, linuxVolumeControl, linuxDiagnostics } = require("../electron/linux-system.cjs");
const { createDesktopPilot } = require("../electron/desktop-pilot.cjs");
const { createDesktopDoctor } = require("../electron/desktop-doctor.cjs");

const tmpDirs: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Audyt JARVIS Live — 5-stanowy kontrakt, lokalne pliki, kgx, audio, Wayland, Ollama", () => {
  it("1. desktopExecutionContract: 5 stanów, separacja ADB vs desktop, Wayland bez wymuszania X11", () => {
    expect(
      formatDesktopOutcome({
        status: "SUCCESS",
        channel: "desktop-local",
        action: "volume",
        summary: `Głośność 65% ${["KGAT", "secret_token_should_redact_12345678"].join("_")}`,
        verified: true,
      }),
    ).toMatch(/^\[SUCCESS\]\[desktop-local\] Głośność 65% \[REDACTED\]/);

    const portalErr = classifyDesktopError("err:wayland-portal-permission");
    expect(portalErr.status).toBe("PERMISSION_REQUIRED");
    expect(portalErr.channel).toBe("desktop-local");
    expect(portalErr.reason).toContain("XDG Desktop Portal");

    const wmErr = classifyDesktopError("err:wayland-window-move-unavailable");
    expect(wmErr.status).toBe("UNAVAILABLE");
    expect(wmErr.channel).toBe("desktop-local");
    expect(wmErr.fixHint).toContain("jarvis-gnome-bridge");

    const adbErr = classifyDesktopError("Failed to connect to the device. Ensure ADB is enabled and the device is connected.");
    expect(adbErr.channel).toBe("android-adb");
    expect(adbErr.reason).toContain("nie dotyczy lokalnego pulpitu Ubuntu");

    const capPrompt = buildLiveDesktopCapabilityPrompt({
      sessionType: "wayland",
      checks: [
        { id: "audio", status: "ok", detail: "Volume: 0.65" },
        { id: "gnome_bridge", status: "warn", detail: "Nie zainstalowany" },
      ],
    });
    expect(capPrompt).toContain("session=wayland");
    expect(capPrompt).toContain("gnome_bridge=warn");
    expect(capPrompt.length).toBeLessThanOrEqual(540);
  });

  it("2. electron/linux-files.cjs: bezpieczny odczyt lokalnego Pobrane, szukanie, ochrona przed .., symlink i sekretami", () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-home-files-"));
    tmpDirs.push(fakeHome);
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-outside-"));
    tmpDirs.push(outsideDir);
    fs.writeFileSync(path.join(outsideDir, "tajne.txt"), "x");

    const downloads = path.join(fakeHome, "Pobrane");
    const subA = path.join(downloads, "Faktury 2026");
    const subB = path.join(downloads, "Instalki");
    fs.mkdirSync(subA, { recursive: true });
    fs.mkdirSync(subB, { recursive: true });
    fs.writeFileSync(path.join(downloads, "notes.txt"), "ok");
    fs.writeFileSync(path.join(downloads, ".env"), "SECRET=123");
    fs.writeFileSync(path.join(subA, "raport.pdf"), "pdf");
    fs.mkdirSync(path.join(fakeHome, ".ssh"));
    fs.writeFileSync(path.join(fakeHome, ".ssh", "id_rsa"), "key");
    fs.symlinkSync(outsideDir, path.join(downloads, "ucieczka"));

    const listed = listLocalDir(
      { path: "pobrane", onlyDirs: true },
      { homeDir: fakeHome, env: { HOME: fakeHome }, execFileSync: () => downloads },
    );
    expect(listed.ok).toBe(true);
    expect(listed.status).toBe("SUCCESS");
    expect(listed.entries.map((e: { name: string }) => e.name)).toEqual(["Faktury 2026", "Instalki"]);

    const allListed = listLocalDir(
      { path: "pobrane", onlyDirs: false },
      { homeDir: fakeHome, env: { HOME: fakeHome }, execFileSync: () => downloads },
    );
    const names = allListed.entries.map((e: { name: string }) => e.name);
    expect(names).toContain("notes.txt");
    expect(names).not.toContain(".env");
    expect(names).not.toContain("ucieczka");

    const found = searchLocalFiles(
      { path: "pobrane", query: "raport" },
      { homeDir: fakeHome, env: { HOME: fakeHome }, execFileSync: () => downloads },
    );
    expect(found.ok).toBe(true);
    expect(found.matches[0].name).toBe("raport.pdf");

    expect(resolveSafeHomePath("../../etc/passwd", { homeDir: fakeHome }).ok).toBe(false);
    expect(resolveSafeHomePath(".ssh/id_rsa", { homeDir: fakeHome }).ok).toBe(false);
    expect(resolveSafeHomePath("Pobrane/ucieczka", { homeDir: fakeHome }).ok).toBe(false);
  });

  it("3. electron/launch-app.cjs: terminal uruchamia kgx / x-terminal-emulator gdy brak gnome-terminal i raportuje UNVERIFIED", async () => {
    const { candidates } = resolveCandidates("terminal");
    expect(candidates.some((c: string[]) => c[0] === "kgx")).toBe(true);
    expect(candidates.some((c: string[]) => c[0] === "x-terminal-emulator")).toBe(true);

    const tried: string[] = [];
    const res = await launchLinuxDetailed("terminal", {
      spawnStarted: async (cmd: string) => {
        tried.push(cmd);
        if (cmd === "kgx") return { ok: true, pid: 4242 };
        return { ok: false, code: "ENOENT" };
      },
    });
    expect(tried).toEqual(["x-terminal-emulator", "kgx"]);
    expect(res).toMatchObject({ ok: true, status: "UNVERIFIED", channel: "desktop-local", command: "kgx" });
  });

  it("4. electron/linux-system.cjs: weryfikuje głośność PipeWire/PulseAudio, ogranicza set<=100 i raportuje XDG Portal + kgx", async () => {
    const statusOk = await linuxVolumeStatus({
      run: async (cmd: string) =>
        cmd === "wpctl"
          ? { ok: true, code: 0, stdout: "Volume: 0.45 [MUTED]\n", stderr: "" }
          : { ok: false, code: "ENOENT", stdout: "", stderr: "" },
    });
    expect(statusOk).toMatchObject({ ok: true, status: "SUCCESS", backend: "wpctl", percent: 45, muted: true });

    const calls: string[] = [];
    const ctrlSet = await linuxVolumeControl("set", 150, {
      run: async (cmd: string, args: string[]) => {
        calls.push(`${cmd} ${args.join(" ")}`);
        if (cmd === "wpctl" && args[0] === "set-volume") return { ok: true, code: 0, stdout: "", stderr: "" };
        if (cmd === "wpctl" && args[0] === "get-volume") return { ok: true, code: 0, stdout: "Volume: 1.00\n", stderr: "" };
        return { ok: false, code: "ENOENT", stdout: "", stderr: "" };
      },
    });
    expect(calls[0]).toBe("wpctl set-volume -l 1.0 @DEFAULT_AUDIO_SINK@ 100%");
    expect(ctrlSet).toMatchObject({ ok: true, status: "SUCCESS", verified: true, percent: 100 });

    const ctrlMissing = await linuxVolumeControl("up", 10, {
      run: async () => ({ ok: false, code: "ENOENT", stdout: "", stderr: "" }),
    });
    expect(ctrlMissing.ok).toBe(false);
    expect(ctrlMissing.status).toBe("UNAVAILABLE");

    const diag = await linuxDiagnostics({
      env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", XDG_CURRENT_DESKTOP: "ubuntu:GNOME" },
      readFile: () => 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\n',
      readdir: () => [],
      run: async (cmd: string, args: string[]) => {
        if (cmd === "systemctl" && args.includes("xdg-desktop-portal")) return { ok: true, code: 0, stdout: "active\n", stderr: "" };
        if (cmd === "kgx") return { ok: true, code: 0, stdout: "kgx 46.0", stderr: "" };
        if (cmd === "gdbus") return { ok: false, code: 1, stdout: "", stderr: "not registered" };
        return { ok: false, code: "ENOENT", stdout: "", stderr: "" };
      },
    });
    const byId = Object.fromEntries(diag.items.map((i: { id: string }) => [i.id, i]));
    expect(byId.xdg_portal.status).toBe("available");
    expect(byId.terminal.status).toBe("available");
    expect(byId.gnome_bridge.status).toBe("disabled");
  });

  it("5. electron/desktop-pilot.cjs + desktop-doctor.cjs: przenoszenie okien/pulpitów X11 wmctrl, Wayland GNOME Bridge i uczciwe UNAVAILABLE", async () => {
    const x11Calls: string[] = [];
    const x11Pilot = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
      run: async (cmd: string, args: string[]) => {
        x11Calls.push(`${cmd} ${args.join(" ")}`);
        if (cmd === "xrandr") {
          return {
            ok: true,
            code: 0,
            stdout: "Monitors: 2\n 0: +*DP-1 1920/520x1080/290+0+0  DP-1\n 1: +HDMI-1 1920/520x1080/290+1920+0  HDMI-1\n",
            stderr: "",
          };
        }
        if (cmd === "wmctrl" && args[0] === "-l") {
          return { ok: true, code: 0, stdout: "0x01a 1 host Mozilla Firefox\n", stderr: "" };
        }
        if (cmd === "wmctrl" && args[0] === "-lG") {
          return { ok: true, code: 0, stdout: "0x01a 0 40 40 1200 800 host Mozilla Firefox\n", stderr: "" };
        }
        if (cmd === "wmctrl" && args[0] === "-d") {
          return {
            ok: true,
            code: 0,
            stdout: x11Calls.some((c) => c === "wmctrl -s 1") ? "0  - DG: ...\n1  * DG: ...\n" : "0  * DG: ...\n1  - DG: ...\n",
            stderr: "",
          };
        }
        return { ok: true, code: 0, stdout: "", stderr: "" };
      },
      sleep: async () => {},
    });

    const mvMon = await x11Pilot.manageWindow({ action: "move_monitor", query: "Firefox", monitor: 0 });
    expect(mvMon).toMatchObject({ ok: true, status: "SUCCESS", backend: "wmctrl", verified: true });
    const swWs = await x11Pilot.switchWorkspace({ target: 1 });
    expect(swWs).toMatchObject({ ok: true, status: "SUCCESS", workspace: 1, verified: true });

    const waylandNoBridge = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
      run: async () => ({ ok: false, code: 1, stdout: "", stderr: "no bridge" }),
      sleep: async () => {},
    });
    const wlDenied = await waylandNoBridge.manageWindow({ action: "move_monitor", query: "Firefox", monitor: 0 });
    expect(wlDenied).toMatchObject({ ok: false, status: "UNAVAILABLE", error: "err:wayland-window-move-unavailable" });

    const waylandWithBridge = createDesktopPilot({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
      run: async (_cmd: string, args: string[]) => {
        const method = args[args.indexOf("--method") + 1] || "";
        if (method.endsWith("GetWindows")) {
          return { ok: true, code: 0, stdout: `('[{"id":77,"title":"Mozilla Firefox","wmClass":"firefox","monitor":1}]',)`, stderr: "" };
        }
        if (method.endsWith("MoveWindowToMonitor")) {
          return { ok: true, code: 0, stdout: `('{"ok":true,"id":77,"monitor":0}',)`, stderr: "" };
        }
        return { ok: false, code: 1, stdout: "", stderr: "" };
      },
      sleep: async () => {},
    });
    const wlMoved = await waylandWithBridge.manageWindow({ action: "move_monitor", query: "Firefox", monitor: 0 });
    expect(wlMoved).toMatchObject({ ok: true, status: "SUCCESS", backend: "gnome-bridge", verified: true });

    const doc = createDesktopDoctor({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
      run: async (cmd: string, args: string[]) => {
        if (cmd === "ollama" && args[0] === "list") {
          return { ok: true, code: 0, stdout: "NAME ID SIZE\nqwen2.5:3b abc 2GB\n", stderr: "" };
        }
        if (cmd === "systemctl" && args.includes("is-active")) return { ok: true, code: 0, stdout: "active\n", stderr: "" };
        if (cmd === "kgx") return { ok: true, code: 0, stdout: "46.0", stderr: "" };
        return { ok: false, code: 1, stdout: "", stderr: "" };
      },
    });
    const rep = await doc.diagnose();
    const docIds = Object.fromEntries(rep.checks.map((c: { id: string }) => [c.id, c]));
    expect(docIds.xdg_portal.status).toBe("ok");
    expect(docIds.terminal.status).toBe("ok");
    expect(docIds.ollama_models.detail).toContain("qwen2.5:3b");
  });

  it("6. ollama.ts: przy 404 model 'qwen3.5:4b' not found pobiera /api/tags, omija embeddingi i przełącza na zainstalowany model", async () => {
    const seenModels: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith("/api/ps")) {
          return new Response(JSON.stringify({ models: [{ name: "nomic-embed-text:latest" }] }), { status: 200 });
        }
        if (u.endsWith("/api/tags")) {
          return new Response(
            JSON.stringify({
              models: [{ name: "nomic-embed-text:latest" }, { name: "qwen2.5:3b" }],
            }),
            { status: 200 },
          );
        }
        if (u.endsWith("/api/chat")) {
          const body = JSON.parse(String(init?.body || "{}"));
          seenModels.push(body.model);
          if (body.model === "qwen3.5:4b") {
            return new Response(JSON.stringify({ error: "model 'qwen3.5:4b' not found" }), { status: 404 });
          }
          return new Response(JSON.stringify({ message: { role: "assistant", content: "Działa z qwen2.5:3b" } }), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      }),
    );

    const res = await askOllamaNative(
      {
        apiKey: "local",
        model: "qwen3.5:4b",
        system: "sys",
        history: [{ role: "user", content: "hej" }],
        tools: [],
        webSearch: false,
      },
      { base: "http://127.0.0.1:11434", think: false, options: { num_ctx: 4096 } },
    );
    expect(seenModels).toEqual(["qwen3.5:4b", "qwen2.5:3b"]);
    expect(res.text).toBe("Działa z qwen2.5:3b");

    // Brak jakichkolwiek modeli czatu → uczciwy błąd [UNAVAILABLE]
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.endsWith("/api/ps")) return new Response(JSON.stringify({ models: [] }), { status: 200 });
        if (u.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "nomic-embed-text:latest" }] }), { status: 200 });
        return new Response(JSON.stringify({ error: "model 'qwen3.5:4b' not found" }), { status: 404 });
      }),
    );
    await expect(
      askOllamaNative(
        {
          apiKey: "local",
          model: "qwen3.5:4b",
          system: "sys",
          history: [{ role: "user", content: "hej" }],
          tools: [],
          webSearch: false,
        },
        { base: "http://127.0.0.1:11434", think: false, options: { num_ctx: 4096 } },
      ),
    ).rejects.toThrow(/\[UNAVAILABLE\].*nomic-embed-text/);
  });

  it("7. separacja kanałów, nowe narzędzia desktopowe, open_screen vs pulpit i reguła S9 ES2019", async () => {
    // ErrorDoctor oddziela ADB od Ubuntu i Wayland od X11
    const adbDiag = diagnoseError("Failed to connect to the device. Ensure ADB is enabled and the device is connected.");
    expect(adbDiag.code).toBe("android_adb_channel_error");
    expect(adbDiag.title).toContain("Android ADB");

    const wlDiag = diagnoseError("err:wayland-portal-permission");
    expect(wlDiag.code).toBe("wayland_portal_or_wm");
    expect(wlDiag.solution).toContain("xdg-desktop-portal");

    // Selekcja Live Voice: nowe narzędzia desktop_* tylko na desktopie, mobile <= 62
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: false });
    expect(mobileTools.length).toBeLessThanOrEqual(62);
    expect(mobileTools.some((t) => t.name.startsWith("desktop_"))).toBe(false);

    const desktopNames = selectLiveVoiceTools(toolDefs, riskOf, { allowOutbound: true, desktop: true }).map((t) => t.name);
    expect(desktopNames).toEqual(
      expect.arrayContaining([
        "desktop_files_list",
        "desktop_files_search",
        "desktop_window_manage",
        "desktop_screen_inspect",
      ]),
    );
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("desktop_files_list")).toBe(true);
    expect(LIVE_VOICE_STYLE).toContain("desktop_files_list");
    expect(LIVE_VOICE_STYLE).toContain("XDG Desktop Portal");

    const openScreenDef = toolDefs.find((d) => d.name === "open_screen");
    expect(openScreenDef?.description).toContain("NIE służy do podglądu pulpitu");

    // Mock Electron bridge: desktop_files_list i desktop_screen_inspect (odmowa portalu)
    (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop = {
      platform: "linux",
      listLocalFiles: async () => ({
        ok: true,
        status: "SUCCESS",
        resolvedPath: "/home/user/Pobrane",
        entries: [{ name: "Projekty", type: "directory" }],
        totalCount: 1,
        truncated: false,
      }),
      screenshotDetailed: async () => ({ ok: false, error: "err:wayland-portal-permission" }),
      pilotWindows: async () => ({ ok: true, windows: [{ id: "1", title: "Firefox" }] }),
      activeWindow: async () => ({ ok: true, title: "Firefox" }),
      pilotUiTree: async () => ({ ok: false, nodes: [] }),
    };

    const filesOut = await runTool("desktop_files_list", { path: "pobrane", onlyDirs: true });
    expect(filesOut).toContain("[SUCCESS][desktop-local]");
    expect(filesOut).toContain("Projekty");

    const screenOut = await runTool("desktop_screen_inspect", {});
    expect(screenOut).toContain("[PERMISSION_REQUIRED][desktop-local]");
    expect(screenOut).toContain("XDG Desktop Portal");
    expect(screenOut).not.toMatch(/\bADB\b/);

    // ES2019 / Chrome 79 guard na wszystkich nowych/edytowanych plikach w src/ (analiza AST literałów regex + replaceAll)
    for (const rel of [
      "src/lib/desktopExecutionContract.ts",
      "src/lib/desktop.ts",
      "src/lib/tools.ts",
      "src/lib/permissions.ts",
      "src/lib/toolSelector.ts",
      "src/lib/liveVoice.ts",
      "src/lib/errorDoctor.ts",
      "src/lib/providers/ollama.ts",
      "src/lib/research.ts",
      "src/components/LiveOverlay.tsx",
    ]) {
      const abs = path.resolve(process.cwd(), rel);
      const code = fs.readFileSync(abs, "utf8");
      const sf = ts.createSourceFile(abs, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const regexLits: string[] = [];
      const walk = (n: ts.Node) => {
        if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) {
          regexLits.push((n as ts.LiteralLikeNode).text || n.getText(sf));
        }
        ts.forEachChild(n, walk);
      };
      walk(sf);
      for (const lit of regexLits) {
        const lastSlash = lit.lastIndexOf("/");
        const flags = lastSlash >= 0 ? lit.slice(lastSlash + 1) : "";
        const body = lastSlash >= 0 ? lit.slice(0, lastSlash) : lit;
        expect(flags.includes("u"), `${rel} /u flag in ${lit}`).toBe(false);
        expect(body.includes("\\p{"), `${rel} Unicode property in ${lit}`).toBe(false);
        expect(/\(\?<[=!]/.test(body), `${rel} lookbehind in ${lit}`).toBe(false);
      }
      expect(code, `${rel} replaceAll`).not.toContain(".replaceAll(");
    }
  });
});
