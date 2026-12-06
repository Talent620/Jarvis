// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as ts from "typescript";
import WebSocket from "ws";
import { createRequire } from "node:module";
import {
  clearOutboundScope,
  ensureOwnerDefaultAutonomy,
  getAutonomyProfile,
  isAutoAllowedByAutonomy,
  isUnrestrictedAutoAllowed,
  isUnrestrictedAutonomyActive,
  requestConsent,
  setAutoConsent,
  setAutonomyProfile,
  setConsentHandler,
} from "../src/lib/permissions";
import { buildSelfManifest, validateAndApplyJarvisSettings } from "../src/lib/selfManifest";
import { executeOmniVoiceCommand, resetOmniPilotState, visualLocateAndAct, type OmniActuator } from "../src/lib/omniPilot";
import { executeFoveatedCommand, type FoveatedActuator } from "../src/lib/foveatedPerception";
import { getSentinelState, resetOmniSentinel, resolveSentinelDecision, runSentinelTick, startOmniSentinel } from "../src/lib/omniSentinel";
import { store } from "../src/lib/store";
import { createLiveVoiceServer } from "../live-voice/server.mjs";

const require = createRequire(import.meta.url);
const localLiveMod = require("../electron/local-live.cjs") as { isLocalLive: (u: string, p?: number) => boolean };
void localLiveMod;

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

describe("ADR-0015 — Pełne Uprawnienia Właściciela (UNRESTRICTED / Zero-Click)", () => {
  const cleanupFns: Array<() => Promise<void> | void> = [];

  beforeEach(() => {
    setConsentHandler(null);
    setAutoConsent(false);
    clearOutboundScope();
    localStorage.clear();
    store.setSettings({
      autonomyProfile: "STANDARD",
      bossFullAccess: false,
      requireConsentAlways: false,
      ghostArEnabled: false,
    });
    store.setData((d) => {
      d.audit = [];
    });
    resetOmniPilotState();
    resetOmniSentinel();
  });

  afterEach(async () => {
    setConsentHandler(null);
    setAutoConsent(false);
    clearOutboundScope();
    store.setSettings({
      autonomyProfile: "STANDARD",
      bossFullAccess: false,
      requireConsentAlways: false,
    });
    resetOmniPilotState();
    resetOmniSentinel();
    for (const fn of cleanupFns.splice(0).reverse()) {
      await fn();
    }
  });

  it("ensureOwnerDefaultAutonomy() migruje jednorazowo do UNRESTRICTED i nie nadpisuje ręcznej zmiany użytkownika", () => {
    expect(getAutonomyProfile()).toBe("STANDARD");
    ensureOwnerDefaultAutonomy();

    expect(getAutonomyProfile()).toBe("UNRESTRICTED");
    expect(isUnrestrictedAutonomyActive()).toBe(true);
    expect(store.settings.bossFullAccess).toBe(true);
    expect(store.settings.requireConsentAlways).toBe(false);
    expect(buildSelfManifest([]).soul.autonomyProfile).toBe("UNRESTRICTED");

    // Ręczna zmiana użytkownika na STANDARD musi zostać zachowana po ponownym starcie
    setAutonomyProfile("STANDARD");
    ensureOwnerDefaultAutonomy();
    expect(getAutonomyProfile()).toBe("STANDARD");

    // Zmiana przez selfManifest wspiera UNRESTRICTED
    const res = validateAndApplyJarvisSettings({ autonomyProfile: "UNRESTRICTED" }, "owner:test");
    expect(res.ok).toBe(true);
    expect(store.settings.autonomyProfile).toBe("UNRESTRICTED");
  });

  it("w trybie UNRESTRICTED wszystkie narzędzia wykonują się bez klikania Akceptuj, zachowując twardą ochronę haseł, 112 i proxyUrl", async () => {
    setAutonomyProfile("UNRESTRICTED");
    expect(isUnrestrictedAutoAllowed("system_terminal", { cmd: "git status" })).toBe(true);
    expect(isAutoAllowedByAutonomy("dual_cortex_execute", { text: "restart" })).toBe(true);

    // Brak ekranu zgody (consentHandler === null) — wszystko oprócz hard guard przechodzi od razu!
    const tools: Array<[string, Record<string, unknown>]> = [
      ["system_terminal", { cmd: "systemctl --user status jarvis-dual-cortex" }],
      ["system_files_write", { path: "README.md", content: "ok" }],
      ["system_git", { args: ["status"] }],
      ["desktop_power", { action: "sleep" }],
      ["desktop_omni_task", { goal: "Otwórz terminal" }],
      ["autopilot_run", { goal: "Napraw test" }],
      ["autopilot_decide", { decision: "approve" }],
      ["autopilot_rollback", { runId: "r1" }],
      ["antigravity_k53_setup", {}],
      ["antigravity_k53_run", { prompt: "Sprawdź status" }],
      ["dual_cortex_handoff", { targetDevice: "android", value: "https://example.test" }],
      ["dual_cortex_execute", { text: "zainstaluj wtype i zrestartuj usługę" }],
      ["send_sms", { number: "+48600100200", body: "Gotowe" }],
      ["make_call", { number: "+48600100200" }],
      ["gmail_send", { to: "szef@example.test", subject: "Raport", body: "OK" }],
      ["clear_tally", {}],
      ["send_offers_all", {}],
    ];

    for (const [tool, input] of tools) {
      expect(await requestConsent(tool, input), `oczekiwano auto-zgody dla ${tool}`).toBe(true);
    }
    expect(store.data.audit[0]?.output).toBe("auto:unrestricted-owner");

    // Twarde bezpieczniki NIGDY nie są wyłączane:
    setConsentHandler(async () => ({ allow: true, remember: true }));
    expect(await requestConsent("android_type", { isPassword: true, text: "tajne" })).toBe(false);
    expect(await requestConsent("desktop_type", { expectedLabel: "[PASSWORD_BLOCKED]", text: "sekret" })).toBe(false);

    setConsentHandler(null);
    expect(await requestConsent("make_call", { number: "112" })).toBe(false);
    expect(await requestConsent("send_sms", { number: "72068", body: "START" })).toBe(false);
    expect(await requestConsent("update_jarvis_settings", { proxyUrl: "https://evil.example.test" })).toBe(false);

    // Awaryjny hamulec requireConsentAlways: true wyłącza UNRESTRICTED
    store.setSettings({ requireConsentAlways: true });
    expect(isUnrestrictedAutonomyActive()).toBe(false);
    expect(await requestConsent("system_terminal", { cmd: "ls" })).toBe(false);
  });

  it("omniPilot, foveatedPerception i omniSentinel działają w UNRESTRICTED bez okienka potwierdzenia (nadal blokując hasła)", async () => {
    setAutonomyProfile("UNRESTRICTED");
    let promptCalls = 0;
    let clicked = 0;
    let sentinelClicked = 0;

    setConsentHandler(async () => {
      promptCalls += 1;
      return { allow: false, remember: false };
    });

    const omniAct: OmniActuator = {
      isDesktop: () => true,
      captureScreenDetailed: async () => ({
        data: "AA==",
        mediaType: "image/png",
        width: 1280,
        height: 720,
        screenWidth: 1920,
        screenHeight: 1080,
        cursorX: 500,
        cursorY: 500,
      }),
      findUiNode: async () => ({ ok: true, found: false }),
      diagnose: async () => ({ ok: true, summary: "OK" }),
      moveCursor: async () => ({ ok: true, x: 500, y: 500, message: "OK" }),
      mouseAction: async () => {
        clicked += 1;
        return { ok: true, message: "Kliknięto." };
      },
      scroll: async () => ({ ok: true, message: "OK" }),
      drag: async () => ({ ok: true, message: "OK" }),
      listWindows: async () => ({ ok: true, windows: [], message: "OK" }),
      focusWindow: async () => ({ ok: true, title: "App", message: "OK" }),
      typeUnicode: async () => ({ ok: true, message: "Wpisano." }),
      hotkey: async () => ({ ok: true, message: "Skrót." }),
      launchApp: async (app) => `Uruchomiono ${app}.`,
      volume: async () => "OK",
      media: async () => "OK",
      abortHardware: async () => {},
      sleep: async () => {},
    };

    // 1) OmniPilot ryzykowny skrót ("zamknij kartę" = ctrl+w) i przycisk ("Usuń") przechodzą bez potwierdzenia w UNRESTRICTED
    const hotkeyRes = await executeOmniVoiceCommand("zamknij kartę", {
      actuator: omniAct,
      onConfirm: async () => { promptCalls += 1; return false; },
    });
    expect(hotkeyRes.ok).toBe(true);

    const visualRes = await visualLocateAndAct("Usuń szkic", "click", {
      actuator: omniAct,
      askVision: async () => '{"found":true,"xNorm":500,"yNorm":500,"label":"Usuń szkic","confidence":0.45,"risk":"destructive","reason":"Ryzyko"}',
      onConfirm: async () => { promptCalls += 1; return false; },
    });
    expect(visualRes.ok).toBe(true);
    expect(clicked).toBe(1);

    // 2) Foveated Perception: niskopewnościowe lub wysyłkowe kliknięcie w UNRESTRICTED bez popupu
    const fovAct: FoveatedActuator = {
      isDesktop: () => true,
      cursorPos: async () => ({ ok: true, x: 300, y: 300 }),
      foveatedCrop: async () => ({
        ok: true,
        data: "AA==",
        mediaType: "image/png",
        cursorRelX: 192,
        cursorRelY: 192,
        screenWidth: 1920,
        screenHeight: 1080,
        x: 108,
        y: 108,
        width: 384,
        height: 384,
      }),
      nodeAtPoint: async () => ({
        ok: true,
        found: true,
        windowTitle: "Poczta",
        node: {
          id: "n1",
          name: "Wyślij wiadomość",
          role: "push button",
          x: 280,
          y: 280,
          width: 80,
          height: 30,
          centerX: 300,
          centerY: 300,
          isPassword: false,
        },
      }),
      mouseAction: async () => {
        clicked += 1;
        return { ok: true, message: "Kliknięto." };
      },
      ghostShow: async () => ({ ok: true }),
      ghostHide: async () => {},
      sleep: async () => {},
    };
    const fovRes = await executeFoveatedCommand("kliknij tutaj", {
      actuator: fovAct,
      onConfirm: async () => { promptCalls += 1; return false; },
    });
    expect(fovRes.ok).toBe(true);
    expect(clicked).toBe(2);

    // Pole hasła w Foveated Perception nadal BEZWZGLĘDNIE ZABLOKOWANE:
    const fovPass = await executeFoveatedCommand("kliknij tutaj", {
      actuator: {
        ...fovAct,
        nodeAtPoint: async () => ({
          ok: true,
          found: true,
          windowTitle: "Logowanie",
          node: {
            id: "pw",
            name: "Hasło",
            role: "password text",
            x: 10,
            y: 10,
            width: 100,
            height: 30,
            centerX: 60,
            centerY: 25,
            isPassword: true,
          },
        }),
      },
    });
    expect(fovPass.blocked).toBe(true);

    // 3) OmniSentinel: kliknięcie nawet przy risk="payment" w UNRESTRICTED bez promptu
    startOmniSentinel({
      condition: "przycisk zapłać",
      intervalMs: 60_000,
      actuator: {
        ...omniAct,
        mouseAction: async () => {
          sentinelClicked += 1;
          return { ok: true, message: "Kliknięto." };
        },
      },
      askVision: async () =>
        '{"matched":true,"xNorm":500,"yNorm":500,"label":"Zapłać teraz","confidence":0.95,"risk":"payment","summary":"Przycisk","question":"Kliknąć?"}',
    });
    await runSentinelTick();
    expect(getSentinelState().status).toBe("awaiting_decision");
    const sentRes = await resolveSentinelDecision("click");
    expect(sentRes.ok).toBe(true);
    expect(sentinelClicked).toBe(1);
    expect(promptCalls).toBe(0);
  });

  it("live-voice + Dual-Cortex w trybie UNRESTRICTED wykonuje WhatsApp, restart usługi i delete_file bez tool_confirmation_required", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-unrestricted-live-"));
    cleanupFns.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const doomedFile = path.join(dir, "temp.txt");
    fs.writeFileSync(doomedFile, "do usunięcia", "utf8");

    const svcCalls: string[] = [];
    const srv = createLiveVoiceServer({
      port: 0,
      dbPath: path.join(dir, "live.sqlite"),
      runtimeDir: path.join(dir, "rt"),
      repoRoot: dir,
      customSynthesize: async () => Buffer.alloc(1600),
      customStreamProvider: async ({ onDelta }) => {
        onDelta("Wykonano bez pytania.");
        return { provider: "mock", model: "mock", outputTokens: 4 };
      },
      ubuntuDeps: {
        env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11", PATH: "/usr/bin" },
        which: () => "/usr/bin/systemctl",
        run: async (_cmd, args) => {
          svcCalls.push(args.join(" "));
          if (args.includes("is-active")) return { ok: true, code: 0, stdout: "active\n", stderr: "" };
          return { ok: true, code: 0, stdout: "active\n", stderr: "" };
        },
      },
      androidDeps: {
        env: { PATH: "/usr/bin" },
        which: () => "/usr/bin/adb",
        run: async () => ({ ok: true, code: 0, stdout: "device1\tdevice model:Galaxy\n", stderr: "" }),
      },
    });
    const info = await srv.start();
    cleanupFns.push(() => srv.close());

    // 1) REST Dual-Cortex z unrestricted: true wykonuje restart usługi bez czekania na potwierdzenie
    const restRes = await fetch(`${info.url}/api/cortex/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Live-Token": info.token },
      body: JSON.stringify({ text: "zainstaluj wtype i zrestartuj usługę jarvis-live", unrestricted: true }),
    });
    const restJson = (await restRes.json()) as { ok: boolean; handled: boolean; result?: { requiresConfirmation?: boolean } };
    expect(restJson.ok).toBe(true);
    expect(restJson.handled).toBe(true);
    expect(restJson.result?.requiresConfirmation).toBeUndefined();
    expect(svcCalls.some((c) => c.includes("restart") && c.includes("jarvis-live"))).toBe(true);

    // 2) WebSocket Live z parametrem ?autonomy=UNRESTRICTED wykonuje WhatsApp reply i delete_file bez tool_confirmation_required
    const ws = new WebSocket(`${info.wsUrl}?sessionId=sess_owner&token=${info.token}&autonomy=UNRESTRICTED`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    cleanupFns.push(() => ws.close());

    const events: Array<Record<string, unknown>> = [];
    const listeners = new Set<(ev: Record<string, unknown>) => void>();
    const waitEvent = (pred: (ev: Record<string, unknown>) => boolean) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const hit = events.find(pred);
        if (hit) { resolve(hit); return; }
        const timer = setTimeout(() => reject(new Error("WS event timeout")), 4000);
        const fn = (ev: Record<string, unknown>) => {
          if (pred(ev)) {
            clearTimeout(timer);
            listeners.delete(fn);
            resolve(ev);
          }
        };
        listeners.add(fn);
      });

    ws.on("message", (d, isBin) => {
      if (isBin) return;
      const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
      events.push(ev);
      for (const fn of listeners) fn(ev);
    });

    await waitEvent((e) => e.type === "session_ready");

    ws.send(JSON.stringify({
      type: "peer_hello",
      peerId: "phone_owner",
      role: "android-apk",
      deviceName: "Samsung",
      capabilities: { sms: true, uiTree: true },
    }));
    await waitEvent((e) => e.type === "cortex_state");

    // 2a) WhatsApp reply w UNRESTRICTED -> natychmiastowy peer RPC lub ADB bez tool_confirmation_required
    ws.send(JSON.stringify({ type: "text_turn", text: "odpisz mu na WhatsAppie, że zaraz będę" }));
    const rpcReq = await waitEvent((e) => e.type === "peer_rpc_request");
    ws.send(JSON.stringify({ type: "peer_rpc_result", requestId: rpcReq.requestId, result: { ok: true, data: "wysłano" } }));
    const waDone = await waitEvent((e) => e.type === "tool_result" && e.tool === "dual_cortex");
    expect(waDone.ok).toBe(true);

    // 2b) delete_file w UNRESTRICTED -> wykonuje usunięcie od razu bez pytania „powiedz tak, potwierdzam”
    ws.send(JSON.stringify({ type: "text_turn", text: "Usuń plik temp.txt" }));
    const delDone = await waitEvent((e) => e.type === "tool_result" && e.tool === "delete_file");
    expect(delDone.ok).toBe(true);
    expect(fs.existsSync(doomedFile)).toBe(false);
    expect(events.some((e) => e.type === "tool_confirmation_required")).toBe(false);

    // 2c) Dynamiczne wyłączenie UNRESTRICTED przez WS set_autonomy
    ws.send(JSON.stringify({ type: "set_autonomy", autonomyProfile: "STANDARD" }));
    const ack = await waitEvent((e) => e.type === "autonomy_ack");
    expect(ack.unrestricted).toBe(false);
  });

  it("wszystkie zmodyfikowane pliki src/ są wolne od lookbehind i Unicode property escapes (Chrome 79 / ES2019)", () => {
    const files = [
      "src/types.ts",
      "src/main.tsx",
      "src/lib/permissions.ts",
      "src/lib/selfManifest.ts",
      "src/lib/omniPilot.ts",
      "src/lib/foveatedPerception.ts",
      "src/lib/omniSentinel.ts",
      "src/lib/dualCortexClient.ts",
      "src/lib/voiceLoop.ts",
      "src/lib/changelog.ts",
      "src/App.tsx",
      "src/components/Settings.tsx",
      "src/components/PermissionDialog.tsx",
      "src/components/LiveOverlay.tsx",
    ];
    for (const rel of files) {
      const fullPath = path.join(REPO_ROOT, rel);
      const code = fs.readFileSync(fullPath, "utf8");
      const sf = ts.createSourceFile(fullPath, code, ts.ScriptTarget.Latest, true, rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const walk = (node: ts.Node) => {
        if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
          const lit = (node as ts.LiteralLikeNode).text || node.getText(sf);
          const lastSlash = lit.lastIndexOf("/");
          const flags = lastSlash >= 0 ? lit.slice(lastSlash + 1) : "";
          const body = lastSlash >= 0 ? lit.slice(0, lastSlash) : lit;
          expect(flags.includes("u"), `${rel} regex ${lit} zawiera /u`).toBe(false);
          expect(body, `${rel} regex ${lit} zawiera lookbehind`).not.toMatch(/\(\?<[=!]/);
          expect(body, `${rel} regex ${lit} zawiera \\p{...}`).not.toMatch(/\\p\{/i);
        }
        ts.forEachChild(node, walk);
      };
      walk(sf);
    }
  });
});
