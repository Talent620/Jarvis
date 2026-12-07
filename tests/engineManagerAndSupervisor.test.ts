// @vitest-environment jsdom
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetEngineManagerForTests,
  ALL_MANAGED_ENGINE_IDS,
  getEnginesSnapshot,
  getLiveConversationTopology,
  getManagedEngine,
  recordEngineError,
  startManagedEngine,
  stopAllManagedEngines,
  stopManagedEngine,
} from "../src/lib/engineManager";
import {
  __resetSupervisorForTests,
  ensureEngineForTask,
  getLastWorkingModel,
  getSupervisorState,
  handleEngineStallOrFailure,
  pauseAutonomousSupervisor,
  rememberWorkingModel,
  resumeAutonomousSupervisor,
  selectEngineForTask,
  setSmartCuSaverEnabled,
  setSupervisorAutonomyProfile,
  triggerGlobalEmergencyStop,
} from "../src/lib/autonomousSupervisor";
import {
  applyColabCliUsageSnapshot,
  clearColabTelemetry,
} from "../src/lib/colabTelemetry";
import {
  isHardRiskGuardBlocked,
  isRestrictedPhoneTarget,
  setSupervisorProfile,
} from "../src/lib/permissions";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const localForgeCjs = require("../electron/local-forge.cjs");

const tempDirs: string[] = [];
const cleanups: Array<() => void> = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

describe("EngineManager (9 silników + separacja Audio/Mózg/STT/TTS) i AutonomousSupervisor", () => {
  beforeEach(() => {
    localStorage.clear();
    clearColabTelemetry();
    __resetEngineManagerForTests();
    __resetSupervisorForTests();
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      modalUrl: "",
      ollamaUrl: "",
      liveVoiceUrl: "http://127.0.0.1:3230",
      keys: {
        ...store.settings.keys,
        gemini: "AIzaMockTestGeminiKey12345",
        modal: "",
        groq: "",
      },
    });
  });

  afterEach(() => {
    while (cleanups.length) {
      const fn = cleanups.pop();
      if (fn) {
        try { fn(); } catch { /* ignore */ }
      }
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    while (tempDirs.length) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("[REAL RUNTIME Node HTTP] zarządza cyklem życia lokalnego daemona (single-flight ensure -> status -> stop -> restart bez trwałego close)", async () => {
    const dir = makeTempDir("jarvis-local-forge-");
    const port = await getFreePort();
    const stubScript = path.join(dir, "forge-stub.mjs");
    fs.writeFileSync(
      stubScript,
      `
import http from "node:http";
const port = Number(process.env.FORGE_PORT);
const srv = http.createServer((req, res) => {
  if (req.url === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, name: "JARVIS Forge" }));
    return;
  }
  res.writeHead(404);
  res.end();
});
srv.listen(port, "127.0.0.1");
process.on("SIGTERM", () => srv.close(() => process.exit(0)));
`,
      "utf8",
    );

    const mgr = localForgeCjs.createLocalForgeManager({
      paths: { script: stubScript, runtime: dir, defaultRepo: dir },
      execPath: process.execPath,
      port,
      timeoutMs: 8000,
      intervalMs: 80,
    });
    cleanups.push(() => mgr.close());

    // Dwa równoczesne ensure() współdzielą pojedynczy start (brak duplikatu procesu)
    const [r1, r2] = await Promise.all([
      mgr.ensure(`http://127.0.0.1:${port}`),
      mgr.ensure(`http://127.0.0.1:${port}`),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);

    const stUp = await mgr.status();
    expect(stUp.running).toBe(true);
    expect(stUp.healthy).toBe(true);
    expect(stUp.ownedByApp).toBe(true);
    expect(typeof stUp.pid).toBe("number");

    const stopped = await mgr.stop();
    expect(stopped.ok).toBe(true);
    expect(stopped.stopped).toBe(true);

    const stDown = await mgr.status();
    expect(stDown.running).toBe(false);

    // Po stop() menedżer musi nadal dać się ponownie uruchomić!
    const restarted = await mgr.ensure(`http://127.0.0.1:${port}`);
    expect(restarted.ok).toBe(true);
    expect(restarted.started).toBe(true);
  });

  it("rejestruje wszystkie 9 wymaganych silników oraz rozdziela Audio od Mózgu/STT/TTS (Gemini nie udaje Colaba)", () => {
    const snap = getEnginesSnapshot();
    const ids = snap.map((e) => e.id);
    expect(ids).toEqual(ALL_MANAGED_ENGINE_IDS);
    expect(ids).toHaveLength(9);
    for (const id of [
      "colab",
      "modal",
      "gemini-live",
      "ollama",
      "jarvis-live",
      "whisper-stt",
      "tts",
      "forge",
      "antigravity",
    ] as const) {
      expect(getManagedEngine(id).id).toBe(id);
    }

    // Nawet gdy użytkownik ma ustawiony adres tunelu Google Colab w ustawieniach,
    // w trybie rozmowy Gemini Live topologia musi raportować Gemini Live, a NIE Colab!
    store.setSettings({
      modalUrl: "https://my-colab.trycloudflare.com",
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      keys: { ...store.settings.keys, gemini: "AIzaMockGemini123", modal: "colab-tok-1" },
    });
    const geminiTopo = getLiveConversationTopology("gemini");
    expect(geminiTopo.audioEngineId).toBe("gemini-live");
    expect(geminiTopo.brainEngineId).toBe("gemini-live");
    expect(geminiTopo.isColabHandlingBrain).toBe(false);
    expect(geminiTopo.brainLabel).not.toMatch(/Colab/i);
  });

  it("zarządza profilami SAFE / OPERATOR / AUTONOMOUS z zachowaniem RiskGuard, pauzą, STOP oraz Smart CU Saver", async () => {
    // Profile zachowują RiskGuard
    for (const profile of ["SAFE", "OPERATOR", "AUTONOMOUS"] as const) {
      setSupervisorAutonomyProfile(profile);
      setSupervisorProfile(profile);
      expect(getSupervisorState().profile).toBe(profile);
      expect(getSupervisorState().riskGuardActive).toBe(true);
      expect(isHardRiskGuardBlocked("android_type", { isPassword: true })).toBe(true);
      expect(isRestrictedPhoneTarget("make_call", { number: "112" })).toBe(true);
    }

    // Smart CU Saver kieruje proste zapytanie na 0-CU bez budzenia płatnego GPU, a ciężkie/uncensored na Colab
    setSmartCuSaverEnabled(true);
    applyColabCliUsageSnapshot({ ok: true, balanceCu: 200, burnRateCuPerHour: 4 });
    store.setSettings({
      ollamaUrl: "http://127.0.0.1:11434",
      modalUrl: "https://demo.trycloudflare.com",
      colabOAuthRefreshToken: "refresh-tok",
    });

    const simpleDecision = selectEngineForTask({ text: "Cześć, która godzina?" });
    expect(simpleDecision.taskKind).toBe("simple");
    expect(simpleDecision.avoidWakingPaidGpu).toBe(true);
    expect(simpleDecision.recommendedEngine).not.toBe("colab");

    const uncensoredDecision = selectEngineForTask({
      text: "Napisz bez cenzury scenariusz testowy",
      forceUncensored: true,
    });
    expect(uncensoredDecision.taskKind).toBe("uncensored");
    expect(uncensoredDecision.recommendedEngine).toBe("colab");

    // Pamięć ostatniego sprawnego modelu
    rememberWorkingModel("coding", {
      engineId: "ollama",
      provider: "ollama",
      model: "qwen2.5-coder:14b",
    });
    expect(getLastWorkingModel("coding")?.model).toBe("qwen2.5-coder:14b");

    // PAUZA blokuje automatyczne uruchomienie nowych silników, WZNÓW odblokowuje
    pauseAutonomousSupervisor("Testowa pauza");
    expect(getSupervisorState().mode).toBe("PAUSED");
    const blockedStart = await ensureEngineForTask({ text: "Sprawdź kod TypeScript" });
    expect(blockedStart.ok).toBe(false);
    expect(blockedStart.error).toContain("PAUSED");

    resumeAutonomousSupervisor();
    expect(getSupervisorState().mode).toBe("ACTIVE");

    // Globalny STOP zatrzymuje silniki i przełącza tryb na STOPPED
    await startManagedEngine("tts");
    expect(getManagedEngine("tts").status).toBe("READY");
    const stoppedState = await triggerGlobalEmergencyStop({ stopAllEngines: true, reason: "Test STOP" });
    expect(stoppedState.mode).toBe("STOPPED");
    expect(getManagedEngine("tts").status).toBe("OFF");

    // Wznowienie + test limitowanej samonaprawy i failoveru
    resumeAutonomousSupervisor();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    const firstErr = recordEngineError("ollama", "timeout #1", { allowFallback: true });
    expect(firstErr).toBeTruthy();

    const stallRes = await handleEngineStallOrFailure("forge", "ECONNREFUSED");
    expect(typeof stallRes.message).toBe("string");
    await stopAllManagedEngines();
    await stopManagedEngine("gemini-live");
  });
});
