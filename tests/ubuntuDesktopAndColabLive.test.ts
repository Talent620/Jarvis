import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — moduły ESM w live-voice są testowane bezpośrednio w Node
import { createLiveMemoryStore } from "../live-voice/memory.mjs";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — moduły ESM w live-voice są testowane bezpośrednio w Node
import { createLiveVoiceServer } from "../live-voice/server.mjs";

const REPO_ROOT = path.resolve(__dirname, "..");

describe("Ubuntu Desktop packaging, JSON memory fallback & 1-click Colab Live E2E", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("electron-builder.json pakuje live-voice, config, ws oraz rejestruje schemat jarvis-colab:// dla Ubuntu", () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "electron-builder.json"), "utf8"));
    const schemes: string[] = (cfg.protocols || []).flatMap((p: { schemes?: string[] }) => p.schemes || []);
    expect(schemes).toContain("jarvis");
    expect(schemes).toContain("jarvis-colab");
    expect(schemes).toContain("jarvis-colab-http");
    expect(String(cfg.linux?.desktop?.MimeType || "")).toContain("x-scheme-handler/jarvis-colab");

    const extras = (cfg.extraResources || []) as Array<{ from: string; to: string }>;
    expect(extras.some((r) => r.from === "live-voice" && r.to === "live-voice")).toBe(true);
    expect(extras.some((r) => r.from === "config" && r.to === "config")).toBe(true);
    expect(extras.some((r) => r.from === "node_modules/ws" && r.to === "live-voice/node_modules/ws")).toBe(true);
  });

  it("live-voice/memory.mjs działa w pełni w trybie JSON fallback (kompatybilność z Node 20 w Electronie)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-mem-json-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const dbPath = path.join(tmpDir, "memory.sqlite");

    const mem = createLiveMemoryStore({ dbPath, forceJsonFallback: true });
    expect(mem.stats().backend).toContain("json-fallback");

    mem.ensureSession("s1", { title: "Test Ubuntu" });
    mem.saveTurn("s1", { role: "user", content: "Zapamiętaj: mój serwer Ubuntu ma 32 GB RAM i kartę RTX.", mode: "FAST" });
    const extracted = mem.extractAndPersist("s1", "Zapamiętaj: używam Ubuntu 24.04 z lokalną Ollamą i kartą RTX.");
    expect(extracted.length).toBeGreaterThan(0);

    const hits = await mem.retrieveContext("Ubuntu Ollama RTX", 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].content).toContain("Ubuntu");

    const updated = mem.updateMemory(extracted[0].id, { content: "Używam Ubuntu 24.04 z Ollamą i Colab Ultra." });
    expect(updated?.content).toContain("Colab Ultra");
    mem.close();

    // Ponowne odtworzenie z pliku po restarcie aplikacji
    const mem2 = createLiveMemoryStore({ dbPath, forceJsonFallback: true });
    expect(mem2.getSessionHistory("s1", 10).turns.length).toBe(1);
    expect(mem2.listMemories().some((m: { content: string }) => m.content.includes("Colab Ultra"))).toBe(true);
    expect(mem2.deleteMemory(extracted[0].id)).toBe(true);
    mem2.close();
  });

  it("Live Voice Server + Colab GPU: parowanie, /api/colab/catalog, hot-swap /api/colab/switch-model i żywa rozmowa WS + TTS", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-colab-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const secretToken = "test_colab_session_token_9876543210abcdef";
    let activeColabModel = "dphn/Dolphin-Mistral-24B-Venice-Edition";
    const chatModelsSeen: string[] = [];

    // 1. Prawdziwy lokalny serwer HTTP udający notebook JARVIS_COLAB_LIVE_PHONE.ipynb
    const colabSrv = http.createServer((req, res) => {
      const auth = String(req.headers.authorization || "");
      if (auth !== `Bearer ${secretToken}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "unauthorized" }));
        return;
      }
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            model: activeColabModel,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            cu_spent: 1.4,
            cu_limit: 1200,
          }),
        );
        return;
      }
      if (req.method === "GET" && req.url === "/api/catalog") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            active_model: activeColabModel,
            models: [
              { id: "dphn/Dolphin-Mistral-24B-Venice-Edition", est_vram_gb: 16.7, fits: true, active: activeColabModel.includes("Dolphin") },
              { id: "speakleash/Bielik-11B-v2.6-Instruct", est_vram_gb: 8.6, fits: true, active: activeColabModel.includes("Bielik") },
            ],
          }),
        );
        return;
      }
      if (req.method === "POST" && req.url === "/api/switch-model") {
        let raw = "";
        req.on("data", (c) => { raw += c; });
        req.on("end", () => {
          const parsed = JSON.parse(raw || "{}");
          activeColabModel = String(parsed.model_id || activeColabModel);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, model: activeColabModel, load_sec: 1.2 }));
        });
        return;
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        let raw = "";
        req.on("data", (c) => { raw += c; });
        req.on("end", () => {
          const parsed = JSON.parse(raw || "{}");
          chatModelsSeen.push(String(parsed.model || ""));
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
          });
          const reply = "Cześć! Colab GPU oraz rozmowa na żywo na Ubuntu działają płynnie na modelu Bielik.";
          const chunk = { choices: [{ delta: { content: reply } }] };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => colabSrv.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise<void>((resolve) => colabSrv.close(() => resolve())));
    const colabAddr = colabSrv.address();
    const colabPort = typeof colabAddr === "object" && colabAddr ? colabAddr.port : 0;

    // 2. Prawdziwy serwer JARVIS Live Voice (:ephemeral)
    const live = createLiveVoiceServer({
      port: 0,
      host: "127.0.0.1",
      runtimeDir: path.join(tmpDir, "runtime"),
      dbPath: path.join(tmpDir, "live.sqlite"),
      repoRoot: REPO_ROOT,
      configPath: path.join(REPO_ROOT, "config", "voice_profiles.json"),
    });
    const started = await live.start();
    cleanups.push(() => live.close());

    const liveHeaders = {
      "X-Live-Token": started.token,
      "Content-Type": "application/json",
      Origin: "http://127.0.0.1",
    };

    // 3. Parowanie 1-linijkowe jarvis-colab-http://...
    const pairing = `jarvis-colab-http://127.0.0.1:${colabPort}?token=${secretToken}&model=dphn/Dolphin-Mistral-24B-Venice-Edition`;
    const connRes = await fetch(`${started.url}/api/colab/connect`, {
      method: "POST",
      headers: liveHeaders,
      body: JSON.stringify({ pairing }),
    });
    const connJson = await connRes.json();
    expect(connRes.status).toBe(200);
    expect(connJson.ok).toBe(true);
    expect(connJson.colab.connected).toBe(true);
    expect(connJson.colab.gpu).toBe("NVIDIA L4");

    // 4. Pobranie katalogu modeli z Colab GPU przez Live Voice
    const catRes = await fetch(`${started.url}/api/colab/catalog`, { headers: liveHeaders });
    const catJson = await catRes.json();
    expect(catRes.status).toBe(200);
    expect(catJson.models.length).toBe(2);

    // 5. Hot-swap modelu na żywo (Dolphin -> Bielik) bez ponownego parowania!
    const swRes = await fetch(`${started.url}/api/colab/switch-model`, {
      method: "POST",
      headers: liveHeaders,
      body: JSON.stringify({ model_id: "speakleash/Bielik-11B-v2.6-Instruct" }),
    });
    const swJson = await swRes.json();
    expect(swRes.status).toBe(200);
    expect(swJson.ok).toBe(true);
    expect(swJson.model).toBe("speakleash/Bielik-11B-v2.6-Instruct");
    expect(swJson.colab.model).toBe("speakleash/Bielik-11B-v2.6-Instruct");

    // 6. Prawdziwa rozmowa na żywo przez WebSocket /ws/live → Colab GPU → strumieniowy TTS PCM16
    const ws = new WebSocket(`${started.wsUrl}?sessionId=ubuntu-test&token=${encodeURIComponent(started.token)}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    cleanups.push(() => { try { ws.close(); } catch { /* ignore */ } });

    const wsEvents: Array<Record<string, unknown>> = [];
    let audioBytes = 0;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WS Live turn timeout")), 10_000);
      ws.on("error", (err) => { clearTimeout(timer); reject(err); });
      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          audioBytes += Buffer.isBuffer(data) ? data.byteLength : Buffer.from(data as ArrayBuffer).byteLength;
          return;
        }
        const ev = JSON.parse(data.toString("utf8")) as Record<string, unknown>;
        wsEvents.push(ev);
        if (ev.type === "session_ready") {
          // Testuj również, że config_ack NIE zwraca apiKey Colaba!
          ws.send(JSON.stringify({ type: "config", persona: "mentor" }));
        } else if (ev.type === "config_ack") {
          expect(JSON.stringify(ev)).not.toContain(secretToken);
          ws.send(JSON.stringify({ type: "text_turn", text: "Sprawdź czy Colab i głos działają poprawnie." }));
        } else if (ev.type === "tts_end") {
          clearTimeout(timer);
          resolve();
        } else if (ev.type === "error") {
          clearTimeout(timer);
          reject(new Error(String(ev.message || "WS error")));
        }
      });
    });

    const ttsEnd = wsEvents.find((e) => e.type === "tts_end");
    expect(String(ttsEnd?.spokenText || "")).toContain("Bielik");
    expect(audioBytes).toBeGreaterThan(100);
    expect(chatModelsSeen).toContain("speakleash/Bielik-11B-v2.6-Instruct");

    // 7. Rozłączenie Colaba
    const discRes = await fetch(`${started.url}/api/colab/disconnect`, {
      method: "POST",
      headers: liveHeaders,
      body: "{}",
    });
    const discJson = await discRes.json();
    expect(discJson.ok).toBe(true);
    expect(discJson.colab.connected).toBe(false);
  });

  it("registerIntents obsługuje deep-linki jarvis-colab:// z Electrona (Ubuntu/Desktop) bez duplikatów", async () => {
    const { registerIntents } = await import("../src/lib/intents");
    let listener: ((url: string) => void) | null = null;
    const hadWindow = "window" in globalThis;
    const prevWindow = (globalThis as unknown as { window?: unknown }).window;
    const url = "jarvis-colab://demo-ubuntu.trycloudflare.com?token=tok_demo_123456&model=speakleash/Bielik-11B-v2.6-Instruct";

    (globalThis as unknown as { window?: unknown }).window = {
      jarvisDesktop: {
        consumeDeepLink: vi.fn().mockResolvedValue(url),
        onDeepLink: vi.fn((cb: (u: string) => void) => {
          listener = cb;
          return () => { listener = null; };
        }),
      },
    };
    cleanups.push(() => {
      if (hadWindow) {
        (globalThis as unknown as { window?: unknown }).window = prevWindow;
      } else {
        delete (globalThis as unknown as { window?: unknown }).window;
      }
    });

    const onColab = vi.fn();
    const dispose = registerIntents(vi.fn(), undefined, undefined, onColab);
    cleanups.push(dispose);

    await Promise.resolve();
    await Promise.resolve();
    // Symulacja jednoczesnego eventu did-finish-load i consumeDeepLink (musi wywołać parowanie tylko raz)
    listener?.(url);

    expect(onColab).toHaveBeenCalledTimes(1);
    expect(onColab).toHaveBeenCalledWith(url);
  });
});
