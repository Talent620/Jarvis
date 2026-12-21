import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { createRequire } from "node:module";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { createTriHemisphereTrustDb } from "../live-voice/tri-hemisphere-sqlite.mjs";

const require = createRequire(import.meta.url);
void require;

describe("TRI-HEMISPHERE SQLite + Live Voice Server (CINEMA-DUPLEX WS)", () => {
  it("tri-hemisphere-sqlite.mjs zapisuje negative_knowledge, blokuje 3. próbę tej samej hipotezy i zapisuje task_contracts", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-trust-db-"));
    const dbPath = path.join(tmpDir, "jarvis_neg_knowledge.sqlite");
    const db = createTriHemisphereTrustDb(dbPath);
    try {
      const r1 = db.evaluateHypothesisAttempt({
        envFingerprint: "gtx1050ti-i5",
        hypothesis: "Restart serwera naprawi blokadę portu",
      });
      expect(r1.allowed).toBe(true);
      db.recordNegativeKnowledge({
        envFingerprint: "gtx1050ti-i5",
        hypothesis: "Restart serwera naprawi blokadę portu",
        action: "restart",
        evidence: "EADDRINUSE",
      });
      db.recordNegativeKnowledge({
        envFingerprint: "gtx1050ti-i5",
        hypothesis: "Restart serwera naprawi blokadę portu",
        action: "restart",
        evidence: "EADDRINUSE #2",
      });
      const r3 = db.evaluateHypothesisAttempt({
        envFingerprint: "gtx1050ti-i5",
        hypothesis: "Restart serwera naprawi blokadę portu",
      });
      expect(r3.allowed).toBe(false);

      const hits = db.lookupNegativeKnowledge("blokadę portu", "gtx1050ti-i5");
      expect(hits.length).toBeGreaterThanOrEqual(1);

      db.saveTaskContract({
        goal: "Zdiagnozuj port 8000",
        constraints: ["read_only"],
        passCriteria: ["brak EADDRINUSE"],
        planOrDiff: "sprawdź ss -tlnp",
        logs: "ok",
        verdict: "verified",
        epistemicState: "verified",
      });
      const stats = db.getTrustStats();
      expect(stats.negativeKnowledgeCount).toBeGreaterThanOrEqual(1);
      expect(stats.taskContractsCount).toBe(1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("live-voice server obsługuje /api/tri-hemisphere/*, backchannel_ack (mhm nie przerywa) oraz Spoken-Only Commit (cutOffUnheard)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-duplex-"));
    const dbPath = path.join(tmpDir, "memory.sqlite");
    const trustDbPath = path.join(tmpDir, "trust.sqlite");

    const srv = createLiveVoiceServer({
      port: 0,
      host: "127.0.0.1",
      dbPath,
      trustDbPath,
      runtimeDir: tmpDir,
      customStreamProvider: async ({ onDelta }) => {
        onDelta("Pierwsze zdanie gotowe. ");
        await new Promise((r) => setTimeout(r, 120));
        onDelta("Drugie zdanie bardzo długie, które zostanie przerwane. ");
        await new Promise((r) => setTimeout(r, 800));
        return { text: "Pierwsze zdanie gotowe. Drugie zdanie bardzo długie, które zostanie przerwane.", outputTokens: 20 };
      },
      customSynthesize: async () => ({
        engine: "mock_pcm",
        firstChunkMs: 5,
        aborted: false,
      }),
    });
    const info = await srv.start();

    const events: any[] = [];
    let ws: WebSocket | null = null;
    try {
      const baseUrl = info.url;
      const authHeaders = {
        Authorization: `Bearer ${info.token}`,
        "Content-Type": "application/json",
      };

      const stRes = await fetch(`${baseUrl}/api/tri-hemisphere/status`, { headers: authHeaders });
      expect(stRes.status).toBe(200);
      const stJson = (await stRes.json()) as any;
      expect(stJson.ok).toBe(true);
      expect(stJson.schemaVersion).toBe("2.0.0");

      ws = new WebSocket(`${info.wsUrl}?sessionId=sess_duplex&token=${info.token}`, {
        headers: { Origin: info.url },
      });
      ws.on("message", (raw, isBin) => {
        if (!isBin) {
          try {
            events.push(JSON.parse(raw.toString("utf8")));
          } catch {
            /* ignore */
          }
        }
      });
      await new Promise<void>((res, rej) => {
        ws!.once("open", () => res());
        ws!.once("error", rej);
      });

      const waitFor = async (pred: (e: any) => boolean, ms = 4000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const hit = events.find(pred);
          if (hit) return hit;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error("Timeout czekania na zdarzenie WS");
      };

      await waitFor((e) => e.type === "session_ready");

      ws.send(JSON.stringify({ type: "text_turn", text: "Opowiedz szczegółowo o routerze." }));
      await waitFor((e) => e.type === "tts_start");

      // 1) BACKCHANNEL „mhm” NIE może przerwać tury!
      ws.send(JSON.stringify({ type: "text_turn", text: "mhm" }));
      const bc = await waitFor((e) => e.type === "backchannel_ack");
      expect(bc.text).toBe("mhm");
      expect(events.some((e) => e.type === "barge_in_ack")).toBe(false);

      // Poczekaj aż przyjdzie drugie zdanie w strumieniu LLM
      await waitFor((e) => e.type === "llm_token" && String(e.full || "").includes("Drugie zdanie"));

      // 2) Twardy barge_in zapisuje Spoken-Only Commit i cutOffUnheard
      ws.send(JSON.stringify({ type: "barge_in" }));
      const bi = await waitFor((e) => e.type === "barge_in_ack");
      expect(bi.cancelledTurnId).toBeGreaterThan(0);
      expect(typeof bi.spokenPrefix).toBe("string");
      expect(bi.spokenPrefix).toContain("Pierwsze zdanie");
      expect(typeof bi.cutOffUnheard).toBe("string");
    } finally {
      if (ws) ws.close();
      await srv.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
