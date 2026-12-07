// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { resetIntelligenceMeshForTests, setMeshProviderOverrideForTests } from "../src/lib/intelligenceMesh";
import {
  beginCoordinatorTurn,
  claimAudioOutputLock,
  completeCoordinatorTurn,
  getSessionCoordinatorSnapshot,
  recordCoordinatorSpokenChunk,
  requestSeamlessProviderSwitch,
  resetSessionCoordinatorForTests,
  triggerEmergencyProviderFailover,
  updateCoordinatorContext,
} from "../src/lib/sessionCoordinator";

const REPO_ROOT = path.resolve(process.cwd());

function startMockModalServer(): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const bodyRaw = Buffer.concat(chunks).toString("utf8");

      if (req.method === "GET" && reqPath === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", model: "qwen3-32b-awq", gpu: "NVIDIA L4" }));
        return;
      }

      if (req.method === "POST" && (reqPath === "/v1/chat/completions" || reqPath === "/chat/completions")) {
        expect(bodyRaw).toContain("Sprawdź status połączenia.");
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        res.write('data: {"choices":[{"delta":{"content":"Cześć Artur, "}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":"Modal Live działa płynnie."}}]}\n\n');
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      if (req.method === "POST" && reqPath === "/v1/tts") {
        const pcm = Buffer.alloc(4800, 1);
        res.writeHead(200, { "Content-Type": "audio/pcm", "Content-Length": String(pcm.length) });
        res.end(pcm);
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: `Not found: ${reqPath}` }));
    });
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Brak adresu serwera mock Modal"));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((done) => srv.close(() => done())),
      });
    });
  });
}

describe("P3/Section 7 — Seamless Modal Live :3230 Parity, Session Import/Resume & SessionCoordinator Failover", () => {
  let tmpRoot = "";

  beforeEach(() => {
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
    tmpRoot = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "jarvis-live-mesh4-"));
  });

  afterEach(() => {
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("utrzymuje limit max_len=8192 dla qwen3-32b-awq na L4 w deploy/modal_brain.py (ochrona przed FA-005 OOM)", () => {
    const py = fs.readFileSync(path.join(REPO_ROOT, "deploy", "modal_brain.py"), "utf8");
    const blockMatch = py.match(/"qwen3-32b-awq":\s*\{[\s\S]*?\}/);
    expect(blockMatch).not.toBeNull();
    expect(blockMatch![0]).toContain('"gpu": "L4"');
    expect(blockMatch![0]).toContain('"max_len": 8192');
    expect(blockMatch![0]).not.toContain('"max_len": 24576');
  });

  it("łączy :3230 z Modal Brain+Voice (/api/modal/connect), importuje historię (/api/sessions/import), wznawia WS (session.resume) i strumieniuje PCM16 24 kHz", async () => {
    const mockModal = await startMockModalServer();
    const srv = createLiveVoiceServer({
      port: 0,
      warmup: false,
      dbPath: path.join(tmpRoot, "live.db"),
      runtimeDir: path.join(tmpRoot, "runtime"),
    });
    const info = await srv.start();
    let ws: WebSocket | null = null;

    try {
      const connectRes = await fetch(`${info.url}/api/modal/connect`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Live-Token": info.token,
        },
        body: JSON.stringify({
          brainUrl: mockModal.url,
          voiceUrl: mockModal.url,
          token: "modal_tok_123",
        }),
      });
      const connectJson = (await connectRes.json()) as Record<string, unknown>;
      expect(connectRes.status).toBe(200);
      expect(connectJson.ok).toBe(true);
      expect(connectJson.modal).toMatchObject({
        connected: true,
        model: "qwen3-32b-awq",
        voiceTts: true,
        voiceAsr: true,
      });

      const importRes = await fetch(`${info.url}/api/sessions/import`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Live-Token": info.token,
        },
        body: JSON.stringify({
          sessionId: "sess_mesh_4",
          activeGoal: "Test ciągłości rozmowy",
          summary: "Ustalono migrację z Colab na Modal",
          turns: [
            { role: "user", content: "Pamiętasz nad czym pracujemy?" },
            { role: "assistant", content: "Tak, nad płynnym przełączaniem silników Live." },
          ],
        }),
      });
      expect(importRes.status).toBe(200);

      const wsUrl = `${info.wsUrl}?token=${encodeURIComponent(info.token)}&client=jarvis-ui`;
      ws = new WebSocket(wsUrl, { headers: { Origin: info.url } });

      const jsonEvents: Array<Record<string, unknown>> = [];
      const audioFrames: Buffer[] = [];
      let notifyWaiter: (() => void) | null = null;

      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          audioFrames.push(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
        } else {
          try {
            const parsed = JSON.parse(Buffer.from(data as Buffer).toString("utf8")) as Record<string, unknown>;
            jsonEvents.push(parsed);
          } catch {
            /* ignore malformed test frame */
          }
        }
        notifyWaiter?.();
      });

      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("Timeout otwarcia WS")), 5000);
        ws!.once("open", () => {
          clearTimeout(t);
          resolve();
        });
        ws!.once("error", (err) => {
          clearTimeout(t);
          reject(err);
        });
      });

      const waitUntil = (pred: () => boolean, label: string, timeoutMs = 8000) =>
        new Promise<void>((resolve, reject) => {
          if (pred()) return resolve();
          const timer = setTimeout(() => {
            notifyWaiter = null;
            reject(new Error(`Timeout oczekiwania na zdarzenie WS: ${label}`));
          }, timeoutMs);
          notifyWaiter = () => {
            if (pred()) {
              clearTimeout(timer);
              notifyWaiter = null;
              resolve();
            }
          };
        });

      await waitUntil(() => jsonEvents.some((e) => e.type === "session_ready"), "session_ready");

      ws.send(JSON.stringify({ type: "session.resume", sessionId: "sess_mesh_4" }));
      await waitUntil(() => jsonEvents.some((e) => e.type === "session_resumed"), "session_resumed");
      const resumed = jsonEvents.find((e) => e.type === "session_resumed")!;
      expect(Array.isArray(resumed.restoredTurns)).toBe(true);
      expect((resumed.restoredTurns as unknown[]).length).toBeGreaterThanOrEqual(2);
      expect(resumed.modal).toMatchObject({ connected: true, model: "qwen3-32b-awq" });

      ws.send(JSON.stringify({ type: "text_turn", text: "Sprawdź status połączenia." }));
      await waitUntil(() => jsonEvents.some((e) => e.type === "metrics"), "metrics");

      const llmTokens = jsonEvents.filter((e) => e.type === "llm_token");
      const llmSentences = jsonEvents.filter((e) => e.type === "llm_sentence");
      const ttsStart = jsonEvents.find((e) => e.type === "tts_start");
      const ttsEnd = jsonEvents.find((e) => e.type === "tts_end");
      const metricsEv = jsonEvents.find((e) => e.type === "metrics")!;

      expect(llmTokens.length).toBeGreaterThan(0);
      expect(llmSentences.map((s) => String(s.text || "")).join(" ")).toContain("Cześć Artur");
      expect(ttsStart?.sampleRate).toBe(24000);
      expect(audioFrames.length).toBeGreaterThanOrEqual(1);
      expect(audioFrames[0].length).toBeGreaterThan(8);
      expect(audioFrames[0].readUInt32LE(4)).toBe(24000);
      expect(ttsEnd).toBeDefined();
      expect(metricsEv.activeModel).toBe("qwen3-32b-awq");
      expect(metricsEv.ttsEngine).toBe("modal_voice_tts");
      expect(Number(metricsEv.totalFirstAudioMs)).toBeGreaterThanOrEqual(0);
    } finally {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
      await srv.close();
      await mockModal.close();
    }
  });

  it("przełącza dostawców płynnie na granicy tury, blokuje Kaggle dla Live, zapobiega podwójnemu audio i wykonuje awaryjny failover z zachowaniem prefiksu", async () => {
    // 1. Kaggle musi zostać odrzucony przy próbie przełączenia sesji Live
    const rejectedKaggle = await requestSeamlessProviderSwitch("kaggle");
    expect(rejectedKaggle.ok).toBe(false);

    // 2. Kontekst sesji + przełączenie w trakcie tury -> czeka na granicę tury bez ucinania wypowiedzi
    updateCoordinatorContext({
      activeGoal: "Naprawa CU",
      memoryFacts: ["Użyj CLI"],
      pendingTasks: [{ id: "t1", title: "Kalibracja", status: "in_progress" }],
    });
    const t1 = beginCoordinatorTurn({
      role: "user",
      text: "Wyjaśnij krok po kroku",
      providerId: "modal",
    });

    const switchPromise = requestSeamlessProviderSwitch("gemini", { waitForTurnBoundary: true });
    expect(getSessionCoordinatorSnapshot().switchPhase).toBe("waiting_turn_boundary");
    expect(getSessionCoordinatorSnapshot().activeProvider).toBe("modal");

    completeCoordinatorTurn(t1, "Oto pełne wyjaśnienie bez przerwania zdania.", { providerId: "modal" });
    const switched = await switchPromise;
    expect(switched.ok).toBe(true);
    expect(switched.committed).toBe(true);
    expect(switched.activeProvider).toBe("gemini");

    const snapAfterBoundary = getSessionCoordinatorSnapshot();
    expect(snapAfterBoundary.activeGoal).toBe("Naprawa CU");
    expect(snapAfterBoundary.memoryFacts).toContain("Użyj CLI");
    expect(snapAfterBoundary.pendingTasks).toHaveLength(1);
    expect(snapAfterBoundary.turns.length).toBeGreaterThanOrEqual(2);

    // 3. Przejście na Colab (vision + uncensored) i awaryjny failover na Ollama z blokadą podwójnego audio + zachowaniem prefiksu
    const toColab = await requestSeamlessProviderSwitch("colab");
    expect(toColab.ok).toBe(true);
    expect(getSessionCoordinatorSnapshot().activeProvider).toBe("colab");

    const t2 = beginCoordinatorTurn({
      role: "user",
      text: "Kontynuuj analizę",
      providerId: "colab",
    });
    expect(claimAudioOutputLock(t2, "colab")).toBe(true);
    expect(claimAudioOutputLock(t2, "modal")).toBe(false);
    recordCoordinatorSpokenChunk(t2, "Pierwsze zdanie zostało już wypowiedziane.");

    setMeshProviderOverrideForTests("ollama", { status: "READY", warm: true });
    const failover = await triggerEmergencyProviderFailover({
      reason: "colab_tunnel_lost",
      failedProvider: "colab",
      candidates: ["ollama"],
    });
    expect(failover.ok).toBe(true);
    expect(failover.fromProvider).toBe("colab");
    expect(failover.toProvider).toBe("ollama");
    expect(failover.preservedSpokenPrefix).toBe("Pierwsze zdanie zostało już wypowiedziane.");
    expect(failover.handoffPacket?.alreadySpokenPrefix).toContain("Pierwsze zdanie zostało już wypowiedziane.");
    expect(failover.degradationNotice).toBeTruthy();
    expect(failover.degradationNotice).toMatch(/vision|bez cenzury/i);
    expect(getSessionCoordinatorSnapshot().activeAudioLock).toBeNull();
    expect(getSessionCoordinatorSnapshot().activeProvider).toBe("ollama");
  });
});
