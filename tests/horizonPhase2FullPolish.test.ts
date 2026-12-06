import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { createRequire } from "node:module";

import { isStopCommand } from "../src/lib/controlCommand";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { abortable, throwIfAborted } from "../src/lib/abort";
import {
  canRetainConversation,
  isMemoryToolBlocked,
  redactConversationAudit,
} from "../src/lib/conversationPrivacy";
import {
  cancelGeneration,
  generationSignal,
  isCurrent,
  resetGeneration,
  startGeneration,
} from "../src/lib/generation";
import {
  beginGoalRun,
  getActiveGoalIds,
  requestGoalStop,
  stopAllGoals,
} from "../src/lib/goalControl";
import { applyLightweightLocalProfile, probeIntegration } from "../src/lib/integrationsHub";
import { store } from "../src/lib/store";
import { resolveScreen } from "../src/lib/navIntent";

const requireCjs = createRequire(import.meta.url);
const {
  createBrowserBridgeService,
  isLoopback,
  parseExtensionOrigin,
} = requireCjs("../electron/browser-bridge.cjs");
const { createGoalService } = requireCjs("../electron/goal-service.cjs");

function maskClientTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : (() => {
          const h = Buffer.alloc(4);
          h[0] = 0x81;
          h[1] = 0x80 | 126;
          h.writeUInt16BE(payload.length, 2);
          return h;
        })();
  return Buffer.concat([header, mask, masked]);
}

describe("Horizon OS Phase 2 — STOP spine, Local Commands, Privacy, Integrations, BrowserBridge & Durable Monitors", () => {
  beforeEach(() => {
    resetGeneration();
    stopAllGoals();
  });

  it("rozpoznaje dokładne komendy STOP po polsku i angielsku bez fałszywych alarmów", () => {
    expect(isStopCommand("stop")).toBe(true);
    expect(isStopCommand("Jarvis, zatrzymaj wszystko!")).toBe(true);
    expect(isStopCommand("przerwij zadanie")).toBe(true);
    expect(isStopCommand("Zatrzymaj się.")).toBe(true);
    expect(isStopCommand("Napisz artykuł o tym jak zatrzymać klienta w e-commerce")).toBe(false);
  });

  it("parsuje natychmiastowe komendy lokalne 0 ms bez LLM (dodaj zadanie / dodaj notatkę)", () => {
    expect(parseLocalToolCommand("dodaj zadanie: Przygotować ofertę Q4")).toEqual({
      name: "add_task",
      input: { title: "Przygotować ofertę Q4" },
    });
    expect(parseLocalToolCommand("Jarvis, dodaj notatkę: Hasło do routera zmienione")).toEqual({
      name: "add_note",
      input: { text: "Hasło do routera zmienione" },
    });
    expect(parseLocalToolCommand("dodaj zadanie:   ")).toBeNull();
    expect(parseLocalToolCommand("co dziś robimy?")).toBeNull();
  });

  it("obsługuje AbortSignal w abort.ts, generation.ts oraz goalControl.ts", async () => {
    const ctrl = new AbortController();
    expect(() => throwIfAborted(ctrl.signal)).not.toThrow();
    ctrl.abort();
    expect(() => throwIfAborted(ctrl.signal)).toThrow();

    const ctrl2 = new AbortController();
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));
    setTimeout(() => ctrl2.abort(), 15);
    await expect(abortable(slow, ctrl2.signal)).rejects.toThrow();

    const t1 = startGeneration();
    const sig1 = generationSignal(t1);
    expect(isCurrent(t1)).toBe(true);
    expect(sig1?.aborted).toBe(false);
    cancelGeneration();
    expect(isCurrent(t1)).toBe(false);
    expect(sig1?.aborted).toBe(true);

    const run = beginGoalRun("g-test-1");
    expect(getActiveGoalIds()).toContain("g-test-1");
    expect(run.signal?.aborted).toBe(false);
    expect(requestGoalStop("g-test-1")).toBe(true);
    expect(run.shouldStop()).toBe(true);
    expect(run.wasStopped()).toBe(true);
    expect(run.signal?.aborted).toBe(true);
    run.finish();
    expect(getActiveGoalIds()).not.toContain("g-test-1");
  });

  it("chroni prywatność rozmowy tymczasowej w conversationPrivacy.ts", () => {
    expect(canRetainConversation({ memoryPolicy: "normal" })).toBe(true);
    expect(canRetainConversation({ memoryPolicy: "private" })).toBe(false);
    expect(isMemoryToolBlocked("remember_fact", { memoryPolicy: "private" })).toBe(true);
    expect(isMemoryToolBlocked("add_task", { memoryPolicy: "private" })).toBe(false);
    expect(redactConversationAudit("tajna wiadomość", { memoryPolicy: "private" })).toBe(
      "[Treść prywatnej rozmowy pominięta]",
    );
  });

  it("konfiguruje O3 Lekki Profil Lokalny i rozpoznaje ekrany Integracji oraz Autonomii w navIntent", async () => {
    const prevUrl = store.settings.ollamaUrl;
    const prevModel = store.settings.model;
    try {
      const msg = applyLightweightLocalProfile("http://127.0.0.1:11434", "qwen2.5:1.5b");
      expect(msg).toContain("qwen2.5:1.5b");
      expect(store.settings.provider).toBe("ollama");
      expect(store.settings.localEmbeddings).toBe(false);

      const mailSnap = await probeIntegration("mail");
      expect(mailSnap.id).toBe("mail");
      expect(Array.isArray(mailSnap.technicalReport)).toBe(true);

      expect(resolveScreen("integracje")?.id).toBe("integrations");
      expect(resolveScreen("centrum autonomii")?.id).toBe("goalStatus");
    } finally {
      store.setSettings({ ollamaUrl: prevUrl, model: prevModel, provider: "auto" });
    }
  });

  describe("BrowserBridge loopback RFC 6455 server", () => {
    let tmpDir = "";
    let bridge: ReturnType<typeof createBrowserBridgeService> | null = null;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-bb-test-"));
    });

    afterEach(() => {
      bridge?.close();
      bridge = null;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("weryfikuje adresy loopback, Origin wtyczki oraz pełne parowanie 6-cyfrowe po WebSocket", async () => {
      expect(isLoopback("127.0.0.1")).toBe(true);
      expect(isLoopback("192.168.1.10")).toBe(false);
      expect(parseExtensionOrigin("chrome-extension://abcdefghijklmnop")).toEqual({
        scheme: "chrome-extension",
        extensionId: "abcdefghijklmnop",
      });
      expect(parseExtensionOrigin("https://evil.example.com")).toBeNull();

      bridge = createBrowserBridgeService({ storageDir: tmpDir, port: 0 });
      const port = await bridge.ensureStarted();
      expect(port).toBeGreaterThan(0);

      const pair = await bridge.command({ action: "pair" });
      expect(pair.ok).toBe(true);
      expect(pair.code).toMatch(/^\d{6}$/);

      // Połącz się prawdziwym gniazdem TCP + RFC 6455 Upgrade z Origin chrome-extension://
      const welcome = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
          const wsKey = crypto.randomBytes(16).toString("base64");
          sock.write(
            `GET /bridge HTTP/1.1\r\n` +
              `Host: 127.0.0.1:${port}\r\n` +
              `Upgrade: websocket\r\n` +
              `Connection: Upgrade\r\n` +
              `Origin: chrome-extension://testext12345\r\n` +
              `Sec-WebSocket-Key: ${wsKey}\r\n` +
              `Sec-WebSocket-Version: 13\r\n\r\n`,
          );
        });

        let upgraded = false;
        sock.on("data", (buf) => {
          if (!upgraded) {
            const head = buf.toString("utf8");
            if (!head.includes("101 Switching Protocols")) {
              sock.destroy();
              reject(new Error(`Unexpected handshake: ${head}`));
              return;
            }
            upgraded = true;
            sock.write(
              maskClientTextFrame(
                JSON.stringify({
                  type: "hello",
                  browser: "chromium",
                  pairCode: pair.code,
                }),
              ),
            );
            return;
          }
          // Server unmasked text frame: 0x81, len, payload
          const len = buf[1] & 0x7f;
          const jsonText = buf.subarray(2, 2 + len).toString("utf8");
          sock.end();
          resolve(JSON.parse(jsonText));
        });
        sock.on("error", reject);
      });

      expect(welcome.type).toBe("welcome");
      expect(typeof welcome.token).toBe("string");
      expect(String(welcome.token)).toMatch(/^[0-9a-f]{64}$/);

      // Na dysku zapisany jest wyłącznie skrót SHA-256, nigdy surowy token!
      const rawSaved = fs.readFileSync(path.join(tmpDir, "browser-bridge-tokens.json"), "utf8");
      expect(rawSaved).not.toContain(String(welcome.token));
    });
  });

  describe("Durable Goal Service (electron/goal-service.cjs)", () => {
    let tmpDir = "";

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-goalsvc-"));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("tworzy zgodę właściciela, rejestruje monitor katalogu i obsługuje globalny stop_all", async () => {
      const watchDir = path.join(tmpDir, "watched");
      fs.mkdirSync(watchDir, { recursive: true });
      const svc = createGoalService({ directory: path.join(tmpDir, "state") });
      try {
        const grant = await svc.command(
          {
            action: "grant",
            source: { kind: "directory", path: watchDir },
            desktopNotification: false,
          },
          { trustedUserAction: true },
        );
        expect(grant.id).toBeTruthy();

        const goal = await svc.command({
          action: "create",
          title: "Monitoruj faktury PDF",
          originalCommand: "pilnuj nowych faktur w katalogu",
          source: { kind: "directory", path: watchDir },
          criteria: { contains: "faktura" },
          intervalMs: 60_000,
        });
        expect(goal.state).toBe("WAITING_TIMER");

        const stopRes = await svc.command({ action: "stop_all" });
        expect(stopRes.stopped).toBe(true);

        const listed = await svc.command({ action: "list" });
        expect(listed.goals[0].state).toBe("CANCELLED");
      } finally {
        await svc.stop();
      }
    });
  });
});
