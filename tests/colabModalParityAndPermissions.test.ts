// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import * as ts from "typescript";
import WebSocket from "ws";
import { store } from "../src/lib/store";
import { askJarvis } from "../src/lib/brain";
import { toolDefs } from "../src/lib/tools";
import { selectToolsForColabGpu } from "../src/lib/toolSelector";
import { setConsentHandler } from "../src/lib/permissions";
import { pcm16ToWavBuffer } from "../live-voice/asr.mjs";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { synthesizeProsodicPcm16 } from "../live-voice/tts.mjs";
import { parsePcmAudioPacket } from "../src/lib/jarvisLiveClient";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function generateVoicePcm16(durationMs: number, amplitude = 0.28, sampleRate = 16000): Buffer {
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const buf = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const sig =
      0.55 * Math.sin(2 * Math.PI * 145 * t) +
      0.30 * Math.sin(2 * Math.PI * 520 * t) +
      0.15 * Math.sin(2 * Math.PI * 1420 * t);
    const val = Math.max(-32768, Math.min(32767, Math.round(sig * amplitude * 32767)));
    buf.writeInt16LE(val, i * 2);
  }
  return buf;
}

function generateSilencePcm16(durationMs: number, sampleRate = 16000): Buffer {
  return Buffer.alloc(Math.floor((sampleRate * durationMs) / 1000) * 2);
}

describe("ADR-0017 — Równoważność Google Colab z Modalem (Pełne Narzędzia, Uprawnienia UNRESTRICTED i Rozmowa :3230)", () => {
  const originalSettings = { ...store.settings, keys: { ...store.settings.keys } };
  const origFetch = globalThis.fetch;
  const cleanups: Array<() => Promise<void> | void> = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    setConsentHandler(null);
    store.setSettings({
      ...originalSettings,
      provider: "auto",
      model: "auto",
      modalUrl: "",
      proxyUrl: "",
      ollamaUrl: "",
      freeMode: false,
      onDeviceOnly: false,
      unfilteredLocal: false,
      requireConsentAlways: false,
      autonomyProfile: "UNRESTRICTED",
      keys: {
        ...originalSettings.keys,
        modal: "",
        gemini: "",
        groq: "",
        anthropic: "",
        openai: "",
        openrouter: "",
      },
    });
    store.setData((d) => {
      d.tasks = [];
      d.audit = [];
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    setConsentHandler(null);
    for (const fn of cleanups.splice(0)) {
      await fn();
    }
    store.setSettings({
      ...originalSettings,
      keys: { ...originalSettings.keys },
    });
  });

  it("selectToolsForColabGpu zachowuje 0 narzutu dla zwykłych powitań i dobiera <=64 narzędzia dla komend zadaniowych/głosowych", () => {
    expect(selectToolsForColabGpu("Cześć Jarvis!", toolDefs)).toEqual([]);
    expect(selectToolsForColabGpu("Opowiedz krótko jak powstają chmury", toolDefs)).toEqual([]);

    const popupTools = selectToolsForColabGpu("Potwierdź to okienko i kliknij akceptuj na Ubuntu", toolDefs);
    expect(popupTools.length).toBeGreaterThan(0);
    expect(popupTools.length).toBeLessThanOrEqual(64);
    expect(popupTools.map((t) => t.name)).toEqual(expect.arrayContaining(["voice_confirm_popup", "dual_cortex_execute"]));

    const k53Tools = selectToolsForColabGpu("Uruchom antigravity na laptopie k53 i sprawdź terminal", [
      ...toolDefs,
      { name: "system_terminal", description: "Terminal", input_schema: { type: "object", properties: {} } },
    ]);
    expect(k53Tools.length).toBeGreaterThan(0);
    expect(k53Tools.length).toBeLessThanOrEqual(64);
    expect(k53Tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["antigravity_k53_run", "dual_cortex_execute", "system_terminal"]),
    );

    const taskMailTools = selectToolsForColabGpu("Dodaj zadanie: kupić kawę oraz wyślij maila do Jana", toolDefs);
    expect(taskMailTools.length).toBeGreaterThan(0);
    expect(taskMailTools.length).toBeLessThanOrEqual(64);
    expect(taskMailTools.map((t) => t.name)).toEqual(expect.arrayContaining(["add_task", "gmail_send"]));
  });

  it("askJarvis z Google Colab w trybie UNRESTRICTED przekazuje narzędzia + X-Colab-Token i wykonuje tool_calls bez pytania o Akceptuj", async () => {
    const colabTok = "jcolab_parity_tok_12345";
    store.setSettings({
      provider: "modal",
      model: "Qwen/Qwen3-32B-AWQ",
      modalUrl: "https://parity-l4.trycloudflare.com/v1",
      autonomyProfile: "UNRESTRICTED",
      requireConsentAlways: false,
      keys: {
        ...store.settings.keys,
        modal: colabTok,
      },
    });

    const consentSpy = vi.fn(async () => ({ allow: false, remember: false }));
    setConsentHandler(consentSpy);

    const reqBodies: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    let turn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const rawHeaders = (init?.headers || {}) as Record<string, string>;
      const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      reqBodies.push({ url, headers: rawHeaders, body });

      turn += 1;
      if (turn === 1) {
        return new Response(
          JSON.stringify({
            id: "cmpl-colab-tc-1",
            model: "Qwen/Qwen3-32B-AWQ",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_task_1",
                      type: "function",
                      function: { name: "add_task", arguments: JSON.stringify({ title: "Sprawdzić panel" }) },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
            usage: { prompt_tokens: 45, completion_tokens: 18 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: "cmpl-colab-tc-2",
          model: "Qwen/Qwen3-32B-AWQ",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Zadanie dodane automatycznie bez klikania Akceptuj." },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 60, completion_tokens: 12 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Dodaj zadanie: Sprawdzić panel" }]);

    expect(reply.via).toBe("modal");
    expect(reply.tools).toContain("add_task");
    expect(reply.text).toContain("Zadanie dodane automatycznie");
    expect(consentSpy).not.toHaveBeenCalled();
    expect(store.data.tasks.some((t) => t.title === "Sprawdzić panel")).toBe(true);

    expect(reqBodies.length).toBeGreaterThanOrEqual(2);
    expect(reqBodies[0].url).toBe("https://parity-l4.trycloudflare.com/v1/chat/completions");
    expect(reqBodies[0].headers.authorization).toBe(`Bearer ${colabTok}`);
    expect(reqBodies[0].headers["x-colab-token"]).toBe(colabTok);
    const sentTools = reqBodies[0].body.tools as Array<{ function: { name: string } }>;
    expect(Array.isArray(sentTools)).toBe(true);
    expect(sentTools.length).toBeGreaterThan(0);
    expect(sentTools.length).toBeLessThanOrEqual(64);
    expect(sentTools.map((t) => t.function.name)).toContain("add_task");
  });

  it("gdy model uncensored na Colabie odrzuci schemas tools (400 --enable-auto-tool-choice), ponawia bez tools bez fallbacku na cenzurę", async () => {
    const colabTok = "jcolab_uncens_tok_777";
    store.setSettings({
      provider: "modal",
      model: "TheDrummer/Cydonia-24B-v4.3",
      modalUrl: "https://uncensored-l4.trycloudflare.com/v1",
      unfilteredLocal: true,
      keys: {
        ...store.settings.keys,
        modal: colabTok,
        gemini: "AIzaFakeGeminiBackupShouldNotRun",
      },
    });

    const attempts: Array<{ url: string; hasTools: boolean }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body || "{}")) as { tools?: unknown[] };
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      attempts.push({ url, hasTools });

      if (hasTools) {
        return new Response(
          JSON.stringify({
            error: {
              message: "Auto tool choice requires --enable-auto-tool-choice; chat template does not support tools",
            },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: "cmpl-uncens-ok",
          model: "TheDrummer/Cydonia-24B-v4.3",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Bezkompromisowa odpowiedź uncensored prosto z Colaba!" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 10 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Dodaj zadanie i napisz pełny raport projektu" }]);

    expect(reply.via).toBe("modal");
    expect(reply.fellBack).toBe(false);
    expect(reply.text).toContain("Bezkompromisowa odpowiedź uncensored prosto z Colaba!");
    expect(attempts).toHaveLength(2);
    expect(attempts[0].hasTools).toBe(true);
    expect(attempts[1].hasTools).toBe(false);
    expect(attempts.every((a) => a.url.startsWith("https://uncensored-l4.trycloudflare.com"))).toBe(true);
  });

  it("serwer :3230 po sparowaniu Google Colab używa natywnego /v1/audio/transcriptions, SSE Qwen3 /v1/chat/completions, /v1/audio/speech oraz trybu UNRESTRICTED", async () => {
    const colabTok = "jcolab_live_duplex_secret_987654321";
    const asrHeaders: Array<Record<string, string | string[] | undefined>> = [];
    let asrSawWav = false;
    const chatRequests: Array<{ headers: Record<string, string | string[] | undefined>; body: Record<string, unknown> }> = [];
    const speechRequests: Array<{ headers: Record<string, string | string[] | undefined>; body: Record<string, unknown> }> = [];

    const mockColab = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      req.on("end", () => {
        const raw = Buffer.concat(chunks);
        if (req.url === "/health") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              gpu: "NVIDIA L4",
              vram_gb: 24,
              model: "Qwen/Qwen3-32B-AWQ",
              voice_tts: true,
              voice_asr: true,
              tts_voice: "pl-PL-ZofiaNeural",
            }),
          );
          return;
        }
        if (req.url === "/v1/audio/transcriptions") {
          asrHeaders.push(req.headers);
          asrSawWav = raw.includes("RIFF") && raw.includes("utterance.wav");
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              text: "Zapamiętaj, że test równoważności Colaba działa",
              language: "pl",
              engine: "colab-faster-whisper",
            }),
          );
          return;
        }
        if (req.url === "/v1/chat/completions") {
          const parsed = JSON.parse(raw.toString("utf8") || "{}") as Record<string, unknown>;
          chatRequests.push({ headers: req.headers, body: parsed });
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Gotowe. " } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Colab działa z pełnymi uprawnieniami." } }] })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        if (req.url === "/v1/audio/speech") {
          const parsed = JSON.parse(raw.toString("utf8") || "{}") as Record<string, unknown>;
          speechRequests.push({ headers: req.headers, body: parsed });
          const pcm = synthesizeProsodicPcm16(String(parsed.input || "OK"), 24000);
          const wav = pcm16ToWavBuffer(pcm, 24000);
          res.writeHead(200, { "content-type": "audio/wav", "x-sample-rate": "24000" });
          res.end(wav);
          return;
        }
        res.writeHead(404).end();
      });
    });

    await new Promise<void>((r) => mockColab.listen(0, "127.0.0.1", r));
    cleanups.push(() => {
      mockColab.closeAllConnections?.();
      return new Promise<void>((r) => mockColab.close(() => r()));
    });
    const colabPort = (mockColab.address() as { port: number }).port;

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-colab-parity-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "kasuj.txt"), "do usunięcia bez klikania", "utf8");

    const srv = createLiveVoiceServer({
      port: 0,
      host: "127.0.0.1",
      dbPath: path.join(dir, "mem.sqlite"),
      profilesPath: path.join(dir, "profiles.json"),
      runtimeDir: path.join(dir, "rt"),
      repoRoot: dir,
      unrestricted: true,
    });
    const info = await srv.start();
    cleanups.push(() => srv.close());

    const connRes = await fetch(`${info.url}/api/colab/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Live-Token": info.token },
      body: JSON.stringify({
        pairing: `jarvis-colab-http://127.0.0.1:${colabPort}?token=${colabTok}&model=Qwen%2FQwen3-32B-AWQ`,
      }),
    });
    expect(connRes.status).toBe(200);
    const connJson = (await connRes.json()) as { ok: boolean; colab: Record<string, unknown> };
    expect(connJson.ok).toBe(true);
    expect(connJson.colab.voiceTts).toBe(true);
    expect(connJson.colab.voiceAsr).toBe(true);
    expect(connJson.colab.ttsVoice).toBe("pl-PL-ZofiaNeural");
    expect(JSON.stringify(connJson)).not.toContain(colabTok);

    const ws = new WebSocket(`${info.wsUrl}?sessionId=sess_colab_parity&token=${info.token}&autonomy=UNRESTRICTED`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    cleanups.push(() => { try { ws.close(); } catch { /* ignore */ } });

    const events: Array<Record<string, unknown>> = [];
    const listeners = new Set<(ev: Record<string, unknown>) => void>();
    const audioPackets: Array<{ turnId: number; sampleRate: number; byteLength: number }> = [];
    const waitEvent = (pred: (ev: Record<string, unknown>) => boolean, ms = 5000) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const hit = events.find(pred);
        if (hit) { resolve(hit); return; }
        const timer = setTimeout(() => reject(new Error("WS event timeout")), ms);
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
      if (isBin) {
        const buf = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
        const parsed = parsePcmAudioPacket(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        if (parsed) {
          audioPackets.push({ turnId: parsed.turnId, sampleRate: parsed.sampleRate, byteLength: parsed.pcm16.byteLength });
        }
        return;
      }
      const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
      events.push(ev);
      for (const fn of listeners) fn(ev);
    });

    await waitEvent((e) => e.type === "session_ready");

    // 1) Binarny strumień mowy -> Colab /v1/audio/transcriptions -> Colab Qwen3 SSE -> Colab /v1/audio/speech
    const voiceBuf = generateVoicePcm16(384, 0.28);
    for (let off = 0; off < voiceBuf.length; off += 1024) {
      ws.send(voiceBuf.subarray(off, Math.min(voiceBuf.length, off + 1024)));
    }
    const silBuf = generateSilencePcm16(700);
    for (let off = 0; off < silBuf.length; off += 1024) {
      ws.send(silBuf.subarray(off, Math.min(silBuf.length, off + 1024)));
    }

    const asrEv = await waitEvent((e) => e.type === "asr_final");
    expect(asrEv.engine).toBe("colab_whisper_gpu");
    expect(String(asrEv.text)).toContain("Colaba działa");
    expect(asrHeaders[0]?.authorization).toBe(`Bearer ${colabTok}`);
    expect(asrHeaders[0]?.["x-colab-token"]).toBe(colabTok);
    expect(asrSawWav).toBe(true);

    const metricsEv = await waitEvent((e) => e.type === "metrics" && e.turnId === asrEv.turnId);
    expect(metricsEv.ttsEngine).toBe("colab_remote_tts");
    expect(audioPackets.some((p) => p.turnId === asrEv.turnId && p.sampleRate === 24000)).toBe(true);
    expect(chatRequests[0]?.headers["x-colab-token"]).toBe(colabTok);
    expect(chatRequests[0]?.body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(speechRequests[0]?.headers["x-colab-token"]).toBe(colabTok);
    expect(speechRequests[0]?.body.voice).toBe("pl-PL-ZofiaNeural");

    // 2) Krytyczne polecenie w trybie UNRESTRICTED -> wykonuje od razu bez tool_confirmation_required
    ws.send(JSON.stringify({ type: "text_turn", text: "Usuń plik kasuj.txt" }));
    const delDone = await waitEvent((e) => e.type === "tool_result" && e.tool === "delete_file");
    expect(delDone.ok).toBe(true);
    expect(fs.existsSync(path.join(dir, "kasuj.txt"))).toBe(false);
    expect(events.some((e) => e.type === "tool_confirmation_required")).toBe(false);
    expect(JSON.stringify(events)).not.toContain(colabTok);
  });

  it("zmodyfikowane pliki src/ są w pełni kompatybilne z Chrome 79 / ES2019", () => {
    const files = ["src/lib/toolSelector.ts", "src/lib/brain.ts", "src/lib/providers/openai.ts", "src/lib/changelog.ts"];
    for (const rel of files) {
      const fullPath = path.join(REPO_ROOT, rel);
      const code = fs.readFileSync(fullPath, "utf8");
      const sf = ts.createSourceFile(fullPath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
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
