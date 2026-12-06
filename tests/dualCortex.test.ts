import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { createUbuntuDriver, buildWtypeHotkeyArgs } from "../live-voice/dual-cortex/ubuntu-driver.mjs";
import { parseAndroidUiAutomatorXml } from "../live-voice/dual-cortex/android-bridge.mjs";
import { resolveDeicticIntent } from "../live-voice/dual-cortex/world-state.mjs";
import { allCenterIds, duplicateCenterIds } from "../src/lib/centerModel";
import { resolveScreen } from "../src/lib/navIntent";
import { isClassified, requiresFreshConsent, riskOf } from "../src/lib/permissions";
import { evaluateFeatureGate } from "../src/lib/readinessGate";
import { selectToolsForIntent } from "../src/lib/toolSelector";
import { toolDefs } from "../src/lib/tools";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const cleanupFns: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  while (cleanupFns.length) {
    const fn = cleanupFns.pop();
    if (fn) await fn();
  }
});

describe("Dual-Cortex — Sterownik Ubuntu 24.04 (Wayland / X11 / AT-SPI2 / RiskGuard)", () => {
  it("prawidłowo wykrywa Wayland vs X11 i buduje bezpieczne argumenty skrótów wtype bez powłoki", async () => {
    expect(buildWtypeHotkeyArgs("ctrl+c")).toEqual(["-M", "ctrl", "-k", "c", "-m", "ctrl"]);
    expect(buildWtypeHotkeyArgs("ctrl+shift+tab")).toEqual(["-M", "ctrl", "-M", "shift", "-k", "Tab", "-m", "shift", "-m", "ctrl"]);
    expect(buildWtypeHotkeyArgs("ctrl+rm -rf")).toBeNull();

    const calls: Array<{ cmd: string; args: string[] }> = [];
    const driver = createUbuntuDriver({
      env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", PATH: "/usr/bin:/bin" },
      which: (c) => (["wtype", "wpctl", "wl-copy", "wl-paste", "systemctl"].includes(c) ? `/usr/bin/${c}` : null),
      run: async (cmd, args) => {
        calls.push({ cmd, args });
        if (cmd === "python3" && args[1]?.includes("import gi")) return { ok: true, code: 0, stdout: "OK\n", stderr: "" };
        if (cmd === "wpctl" && args[0] === "status") return { ok: true, code: 0, stdout: " * 42. WH-1000XM5 Bluetooth Headset\n", stderr: "" };
        return { ok: true, code: 0, stdout: "", stderr: "" };
      },
    });

    const caps = await driver.probeUbuntuCapabilities();
    expect(caps.sessionType).toBe("wayland");
    expect(caps.audioBackend).toBe("pipewire");
    expect(caps.headsetConnected).toBe(true);
    expect(caps.tools.wtype).toBe(true);

    const typed = await driver.sendUbuntuInput({ kind: "type", text: "Zażółć gęślą jaźń" });
    expect(typed.ok).toBe(true);
    expect(typed.backend).toBe("wtype");
    expect(calls.some((c) => c.cmd === "wtype" && c.args[0] === "--" && c.args[1] === "Zażółć gęślą jaźń")).toBe(true);
  });

  it("twardo blokuje RiskGuard przełączanie/klikanie okien uwierzytelniania i haseł (Polkit/Keyring)", async () => {
    const driver = createUbuntuDriver({
      env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11", PATH: "/usr/bin" },
      which: (c) => (c === "wmctrl" ? "/usr/bin/wmctrl" : null),
      run: async (cmd, args) => {
        if (cmd === "python3" && args[1]?.includes("import gi")) return { ok: false, code: 1, stdout: "", stderr: "" };
        if (cmd === "wmctrl" && args[0] === "-l") {
          return {
            ok: true,
            code: 0,
            stdout: "0x01 0 host Authenticate Password Dialog\n0x02 0 host Mozilla Firefox\n",
            stderr: "",
          };
        }
        return { ok: true, code: 0, stdout: "", stderr: "" };
      },
    });

    const blocked = await driver.focusUbuntuWindow("Authenticate Password");
    expect(blocked.ok).toBe(false);
    expect(blocked.blocked).toBe(true);
    expect(blocked.error).toContain("RiskGuard");
  });

  it("wyszukuje ostatnio edytowane projekty na dysku po dacie modyfikacji", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-proj-scan-"));
    cleanupFns.push(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const oldProj = path.join(tmp, "alpha-old");
    const newProj = path.join(tmp, "beta-fresh");
    fs.mkdirSync(oldProj);
    fs.mkdirSync(newProj);
    fs.writeFileSync(path.join(oldProj, "package.json"), "{}");
    fs.writeFileSync(path.join(newProj, "package.json"), "{}");
    const oldDate = new Date(Date.now() - 120_000);
    fs.utimesSync(path.join(oldProj, "package.json"), oldDate, oldDate);

    const driver = createUbuntuDriver({ homeDir: tmp, repoRoot: tmp });
    const found = driver.findRecentProjects({ roots: [tmp], limit: 5 });
    expect(found.length).toBe(2);
    expect(found[0].name).toBe("beta-fresh");
  });
});

describe("Dual-Cortex — Parser XML Android ADB + Polski Resolver Deiktyczny", () => {
  it("parsuje XML uiautomator dump do [id] Role \"Label\" (x,y) i redaguje pola haseł", () => {
    const xml = `
      <hierarchy rotation="0">
        <node package="com.whatsapp" class="android.widget.EditText" text="MojSekretHaslo123" password="true" clickable="true" bounds="[10,100][310,200]" />
        <node package="com.whatsapp" class="android.widget.ImageButton" content-desc="Wyślij" password="false" clickable="true" bounds="[900,1800][1060,1960]" />
      </hierarchy>
    `;
    const parsed = parseAndroidUiAutomatorXml(xml);
    expect(parsed.packageName).toBe("com.whatsapp");
    expect(parsed.elements).toHaveLength(2);
    expect(parsed.elements[0].isPassword).toBe(true);
    expect(parsed.elements[0].label).toBe("[PASSWORD_BLOCKED]");
    expect(parsed.compactTree).not.toContain("MojSekretHaslo123");
    expect(parsed.elements[1].x).toBe(980);
    expect(parsed.elements[1].y).toBe(1880);
  });

  it("rozpoznaje wszystkie kluczowe potoczne scenariusze i ignoruje zwykłe pytania rozmowy", () => {
    const mockSnap = {
      ubuntu: {
        openWindows: [
          { index: 1, id: "0x111", title: "Terminal - Jarvis", active: true },
          { index: 2, id: "0x222", title: "Mozilla Firefox", active: false },
        ],
      },
    };
    expect(resolveDeicticIntent("ogarnij ten błąd co wyskoczył na Ubuntu", mockSnap)?.kind).toBe("ubuntu_error_triage");
    expect(resolveDeicticIntent("zainstaluj wtype i zrestartuj usługę jarvis-live", mockSnap)).toMatchObject({
      kind: "ubuntu_service_control",
      action: "install_and_restart",
      packageName: "wtype",
      serviceName: "jarvis-live",
      requiresConfirmation: true,
    });
    expect(resolveDeicticIntent("przerzuć to co mam teraz otwarte na kompie na telefon", mockSnap)?.direction).toBe("ubuntu_to_android");
    expect(resolveDeicticIntent("odpisz mu na WhatsAppie, że zaraz będę", mockSnap)).toMatchObject({
      kind: "android_messaging_reply",
      platform: "whatsapp",
      message: "zaraz będę",
      requiresConfirmation: true,
    });
    expect(resolveDeicticIntent("znajdź w plikach ten ostatni projekt i odpal go", mockSnap)?.kind).toBe("ubuntu_project_launch");
    expect(resolveDeicticIntent("czekaj, nie to okno, to drugie", mockSnap, { kind: "ubuntu_window_control", targetWindowId: "0x111" })).toMatchObject({
      kind: "course_correction",
      excludeIds: ["0x111"],
    });

    // Zwykłe pytania NIE mogą być przechwycone (muszą trafiać do LLM)
    expect(resolveDeicticIntent("Cześć!", mockSnap)).toBeNull();
    expect(resolveDeicticIntent("Hej, sprawdź czy działa GPU Colab", mockSnap)).toBeNull();
    expect(resolveDeicticIntent("Jaki rezystor pull-up dać na I2C dla STM32?", mockSnap)).toBeNull();
  });
});

describe("Dual-Cortex E2E — Żywy serwer /ws/live + HTTP REST + Telefon Peer RPC + Korekta w locie + RiskGuard", () => {
  it("obsługuje pełny obieg Ubuntu ↔ Android Peer WS, korektę kursu Barge-In oraz potwierdzenie WhatsApp", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-dual-cortex-e2e-"));
    cleanupFns.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    let activeWin = "0x111";
    const rpcLog: Array<{ action: string; args: Record<string, unknown> }> = [];
    let llmCalled = 0;

    const srv = createLiveVoiceServer({
      port: 0,
      dbPath: path.join(dir, "live.sqlite"),
      runtimeDir: path.join(dir, "rt"),
      repoRoot: dir,
      customSynthesize: async () => Buffer.alloc(1600),
      customStreamProvider: async ({ onDelta }) => {
        llmCalled += 1;
        onDelta("Wszystko działa poprawnie.");
        return { provider: "mock_llm", model: "mock", outputTokens: 4 };
      },
      ubuntuDeps: {
        env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11", PATH: "/usr/bin" },
        which: (c) => (c === "wmctrl" ? "/usr/bin/wmctrl" : null),
        run: async (cmd, args) => {
          if (cmd === "wmctrl" && args[0] === "-l") {
            return {
              ok: true,
              code: 0,
              stdout: "0x111 0 host VS Code — https://github.com/Talent620/Jarvis\n0x222 0 host Mozilla Firefox — Dokumentacja\n",
              stderr: "",
            };
          }
          if (cmd === "wmctrl" && args[0] === "-ia") {
            activeWin = String(args[1]);
            return { ok: true, code: 0, stdout: "", stderr: "" };
          }
          return { ok: false, code: 1, stdout: "", stderr: "" };
        },
      },
    });
    const info = await srv.start();
    cleanupFns.push(() => srv.close());

    // 1. Podłącz symulowany telefon Android APK przez /ws/live
    const phoneWs = new WebSocket(`${info.wsUrl}?sessionId=sess_cortex&token=${info.token}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    cleanupFns.push(() => phoneWs.close());

    const phoneEvents: Array<Record<string, unknown>> = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WS timeout")), 4000);
      phoneWs.on("message", (d, isBin) => {
        if (isBin) return;
        const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
        phoneEvents.push(ev);
        if (ev.type === "session_ready") {
          clearTimeout(timer);
          resolve();
        }
        if (ev.type === "peer_rpc_request") {
          rpcLog.push({ action: String(ev.action), args: (ev.args || {}) as Record<string, unknown> });
          phoneWs.send(JSON.stringify({
            type: "peer_rpc_result",
            requestId: ev.requestId,
            result: { ok: true, delivered: true },
          }));
        }
      });
    });

    phoneWs.send(JSON.stringify({
      type: "peer_hello",
      peerId: "android_apk_test",
      role: "android-apk",
      deviceName: "Samsung Galaxy",
      batteryPct: 87,
      activeApp: "WhatsApp",
    }));

    const waitForEvent = (pred: (ev: Record<string, unknown>) => boolean, fromIdx = 0) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Timeout waiting WS event")), 4000);
        const checkExisting = () => {
          for (let i = fromIdx; i < phoneEvents.length; i++) {
            if (pred(phoneEvents[i])) {
              clearTimeout(timer);
              resolve(phoneEvents[i]);
              return true;
            }
          }
          return false;
        };
        if (checkExisting()) return;
        const onMsg = () => {
          if (checkExisting()) phoneWs.off("message", onMsg);
        };
        phoneWs.on("message", onMsg);
      });

    await waitForEvent((e) => e.type === "cortex_state" && (e.state as Record<string, Record<string, unknown>>)?.android?.connected === true);

    // 2. Transfer Ubuntu -> Telefon
    let cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Przerzuć to co mam teraz otwarte na kompie na telefon" }));
    const handoffEv = await waitForEvent((e) => e.type === "cortex_handoff_received", cursor);
    await waitForEvent((e) => e.type === "tts_end", cursor);
    expect((handoffEv.item as Record<string, unknown>).kind).toBe("url");
    expect((handoffEv.item as Record<string, unknown>).value).toBe("https://github.com/Talent620/Jarvis");
    expect(rpcLog.some((r) => r.action === "open_url" && r.args.url === "https://github.com/Talent620/Jarvis")).toBe(true);

    // 3. Korekta kursu w locie: pierwsze okno -> czekaj, nie to okno, to drugie
    cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Przełącz na pierwsze okno" }));
    await waitForEvent((e) => e.type === "tts_end", cursor);
    expect(activeWin).toBe("0x111");

    cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Czekaj, nie to okno, to drugie" }));
    const correctedEnd = await waitForEvent((e) => e.type === "tts_end", cursor);
    expect(activeWin).toBe("0x222");
    expect(String(correctedEnd.text)).toContain("Mozilla Firefox");

    // 4. WhatsApp z twardą bramką potwierdzenia
    cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Odpisz mu na WhatsAppie, że zaraz będę" }));
    const cfmReq = await waitForEvent((e) => e.type === "tool_confirmation_required", cursor);
    await waitForEvent((e) => e.type === "tts_end", cursor);
    expect(cfmReq.tool).toBe("cortex_whatsapp_reply");
    expect(rpcLog.some((r) => String(r.args.url || "").startsWith("whatsapp://send"))).toBe(false);

    cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Tak, potwierdzam" }));
    const cfmEnd = await waitForEvent((e) => e.type === "tts_end", cursor);
    expect(String(cfmEnd.text)).toContain("Wykonano");
    expect(rpcLog.some((r) => r.action === "open_url" && String(r.args.url || "").includes("whatsapp://send"))).toBe(true);

    // 5. Zwykła rozmowa trafia normalnie do LLM bez przechwytywania
    cursor = phoneEvents.length;
    phoneWs.send(JSON.stringify({ type: "text_turn", text: "Cześć, co słychać?" }));
    const chatEnd = await waitForEvent((e) => e.type === "tts_end", cursor);
    expect(llmCalled).toBe(1);
    expect(String(chatEnd.text)).toContain("Wszystko działa poprawnie");

    // 6. Endpoint REST /api/cortex/state działa poprawnie
    const stateRes = await fetch(`${info.url}/api/cortex/state`, { headers: { "X-Live-Token": info.token } });
    expect(stateRes.status).toBe(200);
    const stateJson = (await stateRes.json()) as { ok: boolean; state: { android: { connected: boolean } } };
    expect(stateJson.ok).toBe(true);
    expect(stateJson.state.android.connected).toBe(true);
  });
});

describe("Dual-Cortex — Spójność UI, ES2019 Chrome 79, narzędzia i skrypty", () => {
  it("dual-cortex jest zarejestrowany w centerModel, navIntent, readinessGate i narzędziach AI", () => {
    expect(duplicateCenterIds()).toEqual([]);
    expect(allCenterIds()).toContain("dual-cortex");
    expect(resolveScreen("otwórz dual cortex")?.id).toBe("dual-cortex");
    expect(evaluateFeatureGate("dual-cortex", { desktop: false, online: false, brainStage: "unconfigured" }).locked).toBe(false);

    const names = toolDefs.map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(["dual_cortex_status", "dual_cortex_handoff", "dual_cortex_execute"]));
    expect(isClassified("dual_cortex_status")).toBe(true);
    expect(riskOf("dual_cortex_status")).toBe("read");
    expect(riskOf("dual_cortex_handoff")).toBe("outbound");
    expect(riskOf("dual_cortex_execute")).toBe("outbound");
    expect(requiresFreshConsent("dual_cortex_execute")).toBe(true);

    const picked = selectToolsForIntent("przerzuć to z ubuntu na telefon dual-cortex", toolDefs).map((d) => d.name);
    expect(picked).toEqual(expect.arrayContaining(["dual_cortex_status", "dual_cortex_handoff", "dual_cortex_execute"]));
  });

  it("nowe pliki src/ są wolne od lookbehind oraz \\p{...} i zachowują .panel-close", () => {
    for (const rel of ["src/lib/dualCortexClient.ts", "src/components/DualCortexCockpit.tsx"]) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(src).not.toMatch(/\(\?<[=!]/);
      expect(src).not.toMatch(/\\p\{/);
    }
    const cockpit = fs.readFileSync(path.join(REPO_ROOT, "src/components/DualCortexCockpit.tsx"), "utf8");
    expect(cockpit).toContain('className="panel-head"');
    expect(cockpit).toContain('className="panel-close"');

    expect(() => execFileSync("bash", ["-n", path.join(REPO_ROOT, "scripts/jarvis-dual-cortex.sh")], { stdio: "pipe" })).not.toThrow();
  });
});
