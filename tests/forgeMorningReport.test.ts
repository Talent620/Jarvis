import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { buildForgeMorningReportPl } from "../forge/beacon.mjs";

const require = createRequire(import.meta.url);
const { createTelegramBridge } = require("../electron/telegram-bridge.cjs");

const tempDirs: string[] = [];

function makeTempConfigPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-tg-test-"));
  tempDirs.push(dir);
  return path.join(dir, "telegram-bridge.json");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    try {
      if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

function fakeBeacon(overrides: Record<string, unknown> = {}) {
  return {
    state: "working",
    headlinePl: "PRACUJE (0,00 zł)",
    doingPl: "Testuję zmiany w /home/secretuser/Jarvis-latest",
    consecutiveFailures: 0,
    engine: { namePl: "Ollama (0 zł)", costPl: "0,00 zł" },
    ramGuard: { labelPl: "RAM OK (1,2 GB wolne)" },
    counts: { completed: 3, waitingApply: 2, pending: 4, skipped: 0, running: 1, total: 10 },
    needsYou: { count: 2, reasonPl: "2 zmiany czekają na klik w Poczekalni" },
    ...overrides,
  };
}

describe("M7 — Poranny raport Forge i opt-in powiadomienia Telegram", () => {
  it("generuje zwięzły polski raport (maks. 10 linii) dla wszystkich głównych stanów", () => {
    for (const state of ["working", "waiting_quota", "stopped_safe", "done"]) {
      const report = buildForgeMorningReportPl(
        fakeBeacon({ state, headlinePl: state.toUpperCase() }),
        { appliedCount: 3, waitingCount: 2, revertedCount: 1, revertReasonPl: "błąd testu" },
      );
      const lines = report.split("\n").filter(Boolean);
      expect(lines.length).toBeGreaterThanOrEqual(5);
      expect(lines.length).toBeLessThanOrEqual(10);
      expect(report).toContain("0,00 zł");
      expect(report).toContain("Zrobione: 3");
      expect(report).toContain("Czeka na klik (Poczekalnia): 2");
      expect(report).toContain("Cofnięte: 1");
    }
  });

  it("redaguje prywatne ścieżki i potencjalne sekrety z raportu", () => {
    const fakeKey = ["nvapi", "ABCDEF1234567890abcdef1234567890"].join("-");
    const report = buildForgeMorningReportPl(
      fakeBeacon({
        doingPl: `Błąd pliku /home/alice/.env oraz token ${fakeKey} i Bearer eyJhbGciOiJIUzI1NiJ9.abcdef`,
      }),
    );
    expect(report).not.toContain("/home/alice");
    expect(report).not.toContain(fakeKey);
    expect(report).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(report).toContain("<katalog>");
  });

  it("domyślnie nie wysyła powiadomień Telegram (opt-in = false)", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, result: {} }) }));
    const bridge = createTelegramBridge({
      configPath: makeTempConfigPath(),
      fetchImpl: fetchMock,
    });
    bridge.configure({ token: "123456:fake", ownerChatId: "999", forgeNotificationsEnabled: false });
    const res = await bridge.notifyForgeBeaconTransition(fakeBeacon({ state: "done" }));
    expect(res.sent).toBe(false);
    expect(res.reason).toBe("disabled_by_default");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("wysyła wyłącznie dla 3 przejść: done, needsYou>0, stopped_safe oraz bez ścieżek / sekretów", async () => {
    const sentBodies: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: { body?: string }) => {
      if (init?.body) sentBodies.push(init.body);
      return { ok: true, json: async () => ({ ok: true, result: {} }) };
    });
    const bridge = createTelegramBridge({
      configPath: makeTempConfigPath(),
      fetchImpl: fetchMock,
    });
    bridge.configure({ token: "123456:fake", ownerChatId: "999", forgeNotificationsEnabled: true });

    const quiet = await bridge.notifyForgeBeaconTransition(fakeBeacon({ state: "working", needsYou: { count: 0 } }));
    expect(quiet.sent).toBe(false);

    const needs = await bridge.notifyForgeBeaconTransition(
      fakeBeacon({
        state: "working",
        needsYou: { count: 1, reasonPl: "Sprawdź /home/bob/secret.ts" },
      }),
    );
    expect(needs.sent).toBe(true);
    expect(needs.event).toBe("needs_you");
    expect(needs.message).not.toContain("/home/bob");

    const done = await bridge.notifyForgeBeaconTransition(fakeBeacon({ state: "done", needsYou: { count: 1 } }));
    expect(done.sent).toBe(true);
    expect(done.event).toBe("done");

    const stopped = await bridge.notifyForgeBeaconTransition(
      fakeBeacon({ state: "stopped_safe", doingPl: "Awaria z Bearer supersecretvalue1234567890" }),
    );
    expect(stopped.sent).toBe(true);
    expect(stopped.event).toBe("stopped_safe");
    expect(stopped.message).not.toContain("supersecretvalue1234567890");
    expect(sentBodies.length).toBe(3);
  });
});
