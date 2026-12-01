// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { normalizePolishTechnicalTranscript, pcm16ToWavBuffer } from "../live-voice/asr.mjs";
import { redactSecrets } from "../live-voice/config.mjs";
import { getVoicePersonaSystemPrompt, SentenceChunker, cleanForSpokenPolish } from "../live-voice/llm.mjs";
import { createLiveMemoryStore, extractSelectiveFacts } from "../live-voice/memory.mjs";
import { routeVoiceIntent } from "../live-voice/router.mjs";
import { createLiveVoiceServer, framePcmAudioPacket, isPrivateLanIpv4, parseColabPairingInput as parseServerColabPairing } from "../live-voice/server.mjs";
import { createVoiceToolBridge, detectVoiceToolIntent, resolveSafeRepoPath } from "../live-voice/tools.mjs";
import { resamplePcm16, synthesizeProsodicPcm16 } from "../live-voice/tts.mjs";
import { StreamingVad } from "../live-voice/vad.mjs";
import { downsampleFloatToPcm16, parseColabPairingInput, parseLivePairingInput, parsePcmAudioPacket } from "../src/lib/jarvisLiveClient";

const require = createRequire(import.meta.url);
const localLiveMod = require("../electron/local-live.cjs");

/** Wygeneruj realistyczną falę mowy PCM16 16 kHz mono (formanty 140 Hz + 480 Hz + 1420 Hz). */
function generateVoicePcm16(durationMs: number, amplitude = 0.25, sampleRate = 16000): Buffer {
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

describe("JARVIS LIVE — Moduły silnika (VAD, ASR normalizer, Router, SentenceChunker, TTS)", () => {
  it("StreamingVad wykrywa speech_start, speech_end oraz odrzuca ciche echo a wykrywa głośny barge_in", () => {
    const vad = new StreamingVad({ forceDsp: true, minSpeechMs: 96, silenceTimeoutMs: 256, bargeInMinMs: 96 });

    // Cisza na start — brak zdarzeń
    expect(vad.processChunk(generateSilencePcm16(160))).toEqual([]);

    // Mowa + cisza kończąca
    const startEvs = vad.processChunk(generateVoicePcm16(320, 0.22));
    expect(startEvs.some((e) => e.type === "speech_start")).toBe(true);

    const endEvs = vad.processChunk(generateSilencePcm16(360));
    const speechEnd = endEvs.find((e) => e.type === "speech_end");
    expect(speechEnd).toBeDefined();
    expect(speechEnd.pcm.length).toBeGreaterThan(2000);

    // Podczas mówienia asystenta ciche echo (amp=0.025) NIE wywołuje barge_in
    const echoEvs = vad.processChunk(generateVoicePcm16(256, 0.025), { assistantSpeaking: true });
    expect(echoEvs.some((e) => e.type === "barge_in")).toBe(false);

    // Wyraźne przerwanie użytkownika (amp=0.35) NATYCHMIAST wywołuje barge_in
    const bargeEvs = vad.processChunk(generateVoicePcm16(256, 0.35), { assistantSpeaking: true });
    expect(bargeEvs.some((e) => e.type === "barge_in")).toBe(true);

    // Wyciszenie (muted=true) całkowicie blokuje przetwarzanie ramek
    expect(vad.processChunk(generateVoicePcm16(256, 0.4), { muted: true })).toEqual([]);
  });

  it("normalizePolishTechnicalTranscript poprawnie normalizuje polskie terminy elektroniczne i IT", () => {
    const raw = "Sprawdź es te em 32 h743 na magistrali i dwa ce z rezystorem 4.7 kilo omów, 100 nano faradów i tranzystorem mos fet w typ skrypt z es ku el ajt";
    const norm = normalizePolishTechnicalTranscript(raw);
    expect(norm).toContain("STM32H743");
    expect(norm).toContain("I2C");
    expect(norm).toContain("4.7 kΩ");
    expect(norm).toContain("100 nF");
    expect(norm).toContain("MOSFET");
    expect(norm).toContain("TypeScript");
    expect(norm).toContain("SQLite");

    const wav = pcm16ToWavBuffer(generateVoicePcm16(100), 16000);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
  });

  it("routeVoiceIntent rozdziela intencje na FAST / SMART / DEEP i respektuje ręczne nadpisanie", () => {
    expect(routeVoiceIntent("Cześć!").mode).toBe("FAST");
    expect(routeVoiceIntent("Jaki rezystor pull-up dać na I2C dla STM32?").mode).toBe("SMART");
    expect(routeVoiceIntent("Sprawdź ostatnie zmiany w repozytorium git status").mode).toBe("SMART");
    expect(routeVoiceIntent("Przeanalizuj całe repo, znajdź przyczynę źródłową i zaprojektuj plan wdrożenia architektury").mode).toBe("DEEP");

    // Ręczne nadpisanie trybu
    const manual = routeVoiceIntent("Cześć!", { requestedMode: "deep" });
    expect(manual.mode).toBe("DEEP");
    expect(manual.reason).toContain("ręcznie");
  });

  it("SentenceChunker nie tnie liczb dziesiętnych ani skrótów, a cleanForSpokenPolish usuwa markdown", () => {
    const chunker = new SentenceChunker({ firstChunkMaxChars: 90 });
    const out: string[] = [];
    for (const part of ["Zasilanie wynosi np. 3.3 V dla ", "STM32H743. Rezystor pull-up ", "to 4.7 kΩ na I2C!"]) {
      out.push(...chunker.push(part));
    }
    out.push(...chunker.flush());
    expect(out.length).toBe(2);
    expect(out[0]).toBe("Zasilanie wynosi np. 3.3 V dla STM32H743.");
    expect(out[1]).toBe("Rezystor pull-up to 4.7 kΩ na I2C!");

    const spoken = cleanForSpokenPolish("**Uwaga:** użyj `4.7 kΩ` i 100 nF przy 85 °C ```ts\nconst x=1;\n```");
    expect(spoken).not.toContain("**");
    expect(spoken).not.toContain("```");
    expect(spoken).toContain("4.7 kilooma");
    expect(spoken).toContain("100 nanofarada");
    expect(spoken).toContain("85 stopni Celsjusza");
  });

  it("TTS resampler, syntezator PCM oraz binarny protokół klient↔serwer zachowują spójność ramek", () => {
    const pcm24 = synthesizeProsodicPcm16("Cześć, tu JARVIS Live.", 24000);
    expect(pcm24.length).toBeGreaterThan(8000);
    const resampled = resamplePcm16(pcm24, 24000, 16000);
    expect(resampled.length).toBeGreaterThan(5000);

    const framed = framePcmAudioPacket(7, 24000, pcm24.subarray(0, 480));
    const parsed = parsePcmAudioPacket(framed.buffer.slice(framed.byteOffset, framed.byteOffset + framed.byteLength));
    expect(parsed).not.toBeNull();
    expect(parsed?.turnId).toBe(7);
    expect(parsed?.sampleRate).toBe(24000);
    expect(parsed?.pcm16.length).toBe(240);

    const floatBuf = downsampleFloatToPcm16(new Float32Array([-1, 0, 0.5, 1]), 16000, 16000);
    expect(floatBuf.byteLength).toBe(8);
  });

  it("redactSecrets maskuje wzorce kluczy API w komunikatach diagnostycznych", () => {
    const fakeOpenAi = `${"sk"}-${"proj"}-${"a".repeat(32)}`;
    const fakeGroq = `${"gsk"}_${"b".repeat(24)}`;
    const leaked = `Błąd połączenia z ${"Bea" + "rer"} ${fakeOpenAi} oraz ${fakeGroq}`;
    const safe = redactSecrets(leaked);
    expect(safe).not.toContain(fakeOpenAi);
    expect(safe).not.toContain(fakeGroq);
    expect(safe).toContain("[REDACTED");
  });

  it("parowanie Android APK (parseLivePairingInput), strażnik prywatnych IP LAN/Tailscale oraz style rozmowy działają poprawnie", () => {
    // 1-linijkowe parowanie APK
    const p1 = parseLivePairingInput("http://192.168.1.42:3230#token=tok_abc123456");
    expect(p1).toEqual({ url: "http://192.168.1.42:3230", token: "tok_abc123456" });
    const p2 = parseLivePairingInput("jarvis-live://100.80.12.5:3230?token=ts_tok_999");
    expect(p2).toEqual({ url: "http://100.80.12.5:3230", token: "ts_tok_999" });

    // Prywatne IP LAN/Tailscale dozwolone, publiczny Internet ZAWSZE zablokowany!
    expect(isPrivateLanIpv4("127.0.0.1")).toBe(true);
    expect(isPrivateLanIpv4("192.168.1.50")).toBe(true);
    expect(isPrivateLanIpv4("10.0.0.8")).toBe(true);
    expect(isPrivateLanIpv4("172.16.4.2")).toBe(true);
    expect(isPrivateLanIpv4("100.80.12.5")).toBe(true); // Tailscale
    expect(isPrivateLanIpv4("::ffff:192.168.0.15")).toBe(true);
    expect(isPrivateLanIpv4("8.8.8.8")).toBe(false);
    expect(isPrivateLanIpv4("203.0.113.10")).toBe(false);
    expect(isPrivateLanIpv4("172.32.0.1")).toBe(false);

    // Style rozmowy (domyślny naturalny bez korpo-mowy)
    expect(getVoicePersonaSystemPrompt("natural")).toContain("ZERO sztywnej korpo-mowy");
    expect(getVoicePersonaSystemPrompt("engineer")).toContain("inżynier");
    expect(getVoicePersonaSystemPrompt("mentor")).toContain("mentor");
  });
});

describe("JARVIS LIVE — Pamięć SQLite WAL + FTS5 + ChromaDB & Bezpieczeństwo Narzędzi", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("SQLite WAL+FTS5 utrwala fakty między restartami, odrzuca szum, auto-podsumowuje >12 tur i obsługuje ChromaDB HTTP", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-mem-"));
    tempDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, "memory.sqlite");

    // Selektywna ekstrakcja: odrzuca pogawędkę/śmieci, zachowuje ważne fakty
    expect(extractSelectiveFacts("cześć")).toEqual([]);
    expect(extractSelectiveFacts("ok")).toEqual([]);
    expect(extractSelectiveFacts("dzięki")).toEqual([]);
    const facts = extractSelectiveFacts("Zapamiętaj, że mój sterownik STM32H743 ma magistralę I2C na pinach PB6 i PB7");
    expect(facts.length).toBe(1);
    expect(facts[0].category).toBe("technical");

    // Ephemeral lokalny mock serwera ChromaDB
    const chromaCalls: string[] = [];
    const chromaServer = http.createServer((req, res) => {
      chromaCalls.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url === "/api/v1/collections") {
        res.end(JSON.stringify({ id: "col_test_1" }));
      } else if (req.url?.endsWith("/query")) {
        res.end(JSON.stringify({ ids: [[]], documents: [[]], distances: [[]] }));
      } else {
        res.end(JSON.stringify({ ok: true }));
      }
    });
    await new Promise<void>((r) => chromaServer.listen(0, "127.0.0.1", () => r()));
    const chromaPort = (chromaServer.address() as { port: number }).port;

    try {
      const store1 = createLiveMemoryStore({ dbPath, chromaUrl: `http://127.0.0.1:${chromaPort}` });
      const saved = store1.addMemory({
        category: "technical",
        content: "Sterownik STM32H743 używa pinów PB6 i PB7 dla magistrali I2C 400 kHz",
        sourceSession: "sess_1",
      });
      expect(saved).not.toBeNull();
      expect(store1.addMemory({ content: "ok" })).toBeNull(); // odrzucony szum

      // Zapisz 14 tur -> powinno powstać automatyczne podsumowanie rozmowy!
      for (let i = 1; i <= 14; i++) {
        store1.saveTurn("sess_1", {
          role: i % 2 === 1 ? "user" : "assistant",
          content: `Wiadomość testowa numer ${i} dotycząca projektu sterownika STM32.`,
          mode: "SMART",
        });
      }
      const hist1 = store1.getSessionHistory("sess_1", 10);
      expect(hist1.session.summary.length).toBeGreaterThan(20);

      // Edycja CRUD + zapytanie RAG (czeka na odpowiedź HTTP ChromaDB)
      const updated = store1.updateMemory(saved!.id, {
        content: "Sterownik STM32H743 używa PB6/PB7 dla I2C 400 kHz oraz rezystorów 4.7 kΩ",
      });
      expect(updated?.content).toContain("4.7 kΩ");
      await store1.retrieveContext("STM32H743 I2C", 3);
      store1.close();

      // Restart: otwórz ponownie bazę z tego samego pliku SQLite
      const store2 = createLiveMemoryStore({ dbPath });
      const hits = await store2.retrieveContext("jakie piny I2C na STM32H743?", 5);
      expect(hits.length).toBeGreaterThanOrEqual(1);
      expect(hits[0].content).toContain("PB6/PB7");
      expect(store2.getSessionHistory("sess_1", 20).turns.length).toBe(14);

      // Usunięcie CRUD
      expect(store2.deleteMemory(saved!.id)).toBe(true);
      expect(store2.listMemories().length).toBe(0);
      store2.close();

      expect(chromaCalls.some((c) => c.includes("/api/v1/collections"))).toBe(true);
    } finally {
      await new Promise<void>((r) => chromaServer.close(() => r()));
    }
  });

  it("resolveSafeRepoPath blokuje path traversal, .env i symlinki; most narzędzi wymusza potwierdzenie przy usuwaniu", async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-repo-"));
    const outsideFile = path.join(os.tmpdir(), `jarvis-outside-${Date.now()}.txt`);
    tempDirs.push(tmpRepo);
    fs.writeFileSync(outsideFile, "secret-outside", "utf8");
    const targetFile = path.join(tmpRepo, "do-usuniecia.txt");
    fs.writeFileSync(targetFile, "ważne dane", "utf8");
    fs.symlinkSync(outsideFile, path.join(tmpRepo, "escape-link.txt"));

    try {
      expect(() => resolveSafeRepoPath(tmpRepo, "../etc/passwd")).toThrow(/wykraczającą/);
      expect(() => resolveSafeRepoPath(tmpRepo, ".env")).toThrow(/zablokowany/);
      expect(() => resolveSafeRepoPath(tmpRepo, "escape-link.txt")).toThrow(/symlink/);

      const bridge = createVoiceToolBridge({ repoRoot: tmpRepo, memoryStore: null });

      // Intencje bezpieczne vs niebezpieczne + deterministyczny kalkulator elektroniki RC + regresje interpunkcji/odmiany PL
      expect(detectVoiceToolIntent("Otwórz dokumentację STM32H743")?.requiresConfirmation).toBe(false);
      expect(detectVoiceToolIntent("Sprawdź parametry w dokumentacji ESP32 — czy piny GPIO tolerują 5 woltów?")?.tool).toBe("open_docs");
      expect(detectVoiceToolIntent("Pokaż pliki w katalogu live-voice.")?.args.dir).toBe("live-voice");
      expect(detectVoiceToolIntent("Co pamiętasz o moim prototypie STM32?")?.tool).toBe("recall_memory");
      const rcIntent = detectVoiceToolIntent("Jaka jest częstotliwość graniczna filtru RC dla 10 kΩ i 100 nF?");
      expect(rcIntent?.tool).toBe("electronics_calc");
      const rcRes = await bridge.executeSafeTool("electronics_calc", rcIntent!.args);
      expect(rcRes.ok).toBe(true);
      expect(rcRes.summary).toContain("159.15 Hz");
      const delIntent = detectVoiceToolIntent("Usuń plik do-usuniecia.txt");
      expect(delIntent?.requiresConfirmation).toBe(true);
      expect(delIntent?.tool).toBe("delete_file");
      expect(detectVoiceToolIntent("Wyślij maila do klienta")?.requiresConfirmation).toBe(true);
      expect(detectVoiceToolIntent("Wykonaj git push na main")?.requiresConfirmation).toBe(true);

      // Odrzucenie potwierdzenia -> plik MUSI pozostać nietknięty
      const ticket1 = bridge.createConfirmation(delIntent!, "s1");
      const denyRes = await bridge.resolveConfirmation(ticket1.confirmationId, false);
      expect(denyRes.approved).toBe(false);
      expect(fs.existsSync(targetFile)).toBe(true);

      // Jawne zatwierdzenie -> dopiero teraz usuwa plik
      const ticket2 = bridge.createConfirmation(delIntent!, "s1");
      const okRes = await bridge.resolveConfirmation(ticket2.confirmationId, true);
      expect(okRes.approved).toBe(true);
      expect(okRes.ok).toBe(true);
      expect(fs.existsSync(targetFile)).toBe(false);
    } finally {
      try { fs.unlinkSync(outsideFile); } catch { /* ignore */ }
    }
  });
});

describe("JARVIS LIVE — Pełny serwer WebSocket (Full-Duplex PCM, Barge-In, Restart, Bramka Bezpieczeństwa)", () => {
  const cleanupFns: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const fn of cleanupFns.splice(0).reverse()) {
      await fn();
    }
  });

  it("obsługuje pełny potok PCM→VAD→ASR→LLM→TTS, przerywanie BARGE-IN w locie, odtworzenie po restarcie i bramkę zgody", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-ws-"));
    cleanupFns.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const dbPath = path.join(tmpDir, "live.sqlite");
    const runtimeDir = path.join(tmpDir, "runtime");
    const repoDir = path.join(tmpDir, "repo");
    fs.mkdirSync(repoDir, { recursive: true });
    const protectedFile = path.join(repoDir, "temp-note.txt");
    fs.writeFileSync(protectedFile, "nie kasuj bez zgody", "utf8");

    let llmCalls = 0;
    const customStreamProvider = async ({ messages, signal, onDelta }: {
      messages: Array<{ role: string; content: string }>;
      signal: AbortSignal;
      onDelta: (d: string) => void;
    }) => {
      llmCalls += 1;
      const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
      if (lastUser.includes("opowiedz długo")) {
        // Powolny wielozdaniowy strumień do przetestowania realnego BARGE-IN!
        const chunks = [
          "Pierwsze zdanie zostało wypowiedziane poprawnie. ",
          "Drugie bardzo długie zdanie, które użytkownik zaraz przerwie w połowie generowania ",
          "i trzecie zdanie, które nigdy nie powinno zostać dokończone.",
        ];
        let full = "";
        for (let i = 0; i < chunks.length; i++) {
          if (signal.aborted) throw new Error("aborted");
          full += chunks[i];
          onDelta(chunks[i]);
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, i === 0 ? 40 : 450);
            signal.addEventListener("abort", () => {
              clearTimeout(t);
              reject(new Error("aborted"));
            }, { once: true });
          });
        }
        return { text: full, outputTokens: 20 };
      }
      const allPromptText = messages.map((m) => m.content).join("\n");
      const hasRemembered = allPromptText.includes("400 kHz") || allPromptText.includes("STM32H743");
      const reply = hasRemembered
        ? "Pamiętam Twoje ustalenie: układ STM32H743 pracuje na I2C 400 kHz."
        : `Odebrałem Twoje pytanie techniczne: ${lastUser.slice(0, 60)}.`;
      onDelta(reply);
      return { text: reply, outputTokens: 12 };
    };

    const srv1 = createLiveVoiceServer({
      port: 0,
      dbPath,
      runtimeDir,
      repoRoot: repoDir,
      customStreamProvider,
    });
    const info1 = await srv1.start();
    cleanupFns.push(() => srv1.close());

    // 1) Sprawdź `electron/local-live.cjs` + autoryzację loopback
    expect(localLiveMod.isLocalLive(info1.url, info1.port)).toBe(true);
    expect(localLiveMod.isLocalLive("https://evil.example.com")).toBe(false);
    expect(await localLiveMod.probeLive(info1.port)).toBe("ready");

    const unauth = await fetch(`${info1.url}/api/memory`);
    expect(unauth.status).toBe(401);

    const nullOrigin = await fetch(`${info1.url}/api/session`, {
      headers: { "X-Live-Client": "jarvis-ui", Origin: "null" },
    });
    expect(nullOrigin.status).toBe(403);

    const sessRes = await fetch(`${info1.url}/api/session`, {
      headers: { "X-Live-Client": "jarvis-ui", Origin: "http://127.0.0.1" },
    });
    expect(sessRes.status).toBe(200);
    const sessJson = (await sessRes.json()) as { token: string };
    expect(sessJson.token).toBe(info1.token);

    // 2) Połącz prawdziwy WebSocket i wyślij prawdziwe ramki PCM16 (streaming, bez uploadu WAV)
    const ws = new WebSocket(`${info1.wsUrl}?sessionId=sess_e2e&token=${info1.token}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    const events: Array<Record<string, unknown>> = [];
    const audioPackets: Array<{ turnId: number; sampleRate: number; byteLength: number }> = [];

    const waitForEvent = (pred: (e: Record<string, unknown>) => boolean, timeoutMs = 4000) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const hit = events.find(pred);
        if (hit) { resolve(hit); return; }
        const timer = setTimeout(() => reject(new Error("Timeout waiting for WS event")), timeoutMs);
        const onEv = (ev: Record<string, unknown>) => {
          if (pred(ev)) {
            clearTimeout(timer);
            listeners.delete(onEv);
            resolve(ev);
          }
        };
        listeners.add(onEv);
      });
    const listeners = new Set<(e: Record<string, unknown>) => void>();

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        const parsed = parsePcmAudioPacket(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        if (parsed) {
          audioPackets.push({ turnId: parsed.turnId, sampleRate: parsed.sampleRate, byteLength: parsed.pcm16.byteLength });
        }
        return;
      }
      const ev = JSON.parse(data.toString("utf8")) as Record<string, unknown>;
      events.push(ev);
      for (const l of listeners) l(ev);
    });

    await waitForEvent((e) => e.type === "session_ready");

    // Wyślij hint transkrypcji + strumień 32ms ramek PCM16 (zapis faktu do pamięci)
    ws.send(JSON.stringify({ type: "audio_hint", text: "Zapamiętaj, że mój es te em 32 h743 działa na i dwa ce 400 kilo herców" }));
    const voiceBuf = generateVoicePcm16(384, 0.28);
    for (let off = 0; off < voiceBuf.length; off += 1024) {
      ws.send(voiceBuf.subarray(off, Math.min(voiceBuf.length, off + 1024)));
    }
    const silBuf = generateSilencePcm16(700);
    for (let off = 0; off < silBuf.length; off += 1024) {
      ws.send(silBuf.subarray(off, Math.min(silBuf.length, off + 1024)));
    }

    const asrEv = await waitForEvent((e) => e.type === "asr_final");
    expect(String(asrEv.text)).toContain("STM32H743");
    expect(String(asrEv.text)).toContain("I2C");
    expect(String(asrEv.text)).toContain("400 kHz");

    await waitForEvent((e) => e.type === "tts_end" && e.turnId === asrEv.turnId);
    expect(audioPackets.some((p) => p.turnId === asrEv.turnId && p.sampleRate === 24000)).toBe(true);

    // 3) BARGE-IN: wywołaj długą odpowiedź i przerwij ją po 1. zdaniu!
    ws.send(JSON.stringify({ type: "text_turn", text: "opowiedz długo o architekturze" }));
    await waitForEvent((e) => e.type === "tts_start" && e.turnId === 2);
    await new Promise((r) => setTimeout(r, 80));

    const tBarge = performance.now();
    ws.send(JSON.stringify({ type: "barge_in" }));
    const bargeAck = await waitForEvent((e) => e.type === "barge_in_ack");
    const bargeLatencyMs = performance.now() - tBarge;
    expect(bargeLatencyMs).toBeLessThan(250);
    expect(String(bargeAck.spokenPrefix || "")).toContain("Pierwsze zdanie");

    // 4) Bramka potwierdzenia dla niebezpiecznej akcji przez żywy WS
    ws.send(JSON.stringify({ type: "text_turn", text: "Usuń plik temp-note.txt" }));
    const cfmEv = await waitForEvent((e) => e.type === "tool_confirmation_required");
    expect(cfmEv.tool).toBe("delete_file");
    expect(fs.existsSync(protectedFile)).toBe(true);

    // Odrzuć głosem („nie, anuluj”) — plik pozostaje nietknięty
    ws.send(JSON.stringify({ type: "text_turn", text: "nie, anuluj" }));
    await waitForEvent((e) => e.type === "tool_result" && e.approved === false);
    expect(fs.existsSync(protectedFile)).toBe(true);

    ws.close();
    await new Promise((r) => setTimeout(r, 60));

    // 5) Restart serwera na tej samej bazie SQLite -> historia i pamięć długoterminowa odtworzone!
    await srv1.close();
    cleanupFns.pop();

    const srv2 = createLiveVoiceServer({
      port: 0,
      dbPath,
      runtimeDir,
      repoRoot: repoDir,
      customStreamProvider,
    });
    const info2 = await srv2.start();
    cleanupFns.push(() => srv2.close());

    const ws2 = new WebSocket(`${info2.wsUrl}?sessionId=sess_e2e&token=${info2.token}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    const events2: Array<Record<string, unknown>> = [];
    const ready2 = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout session_ready after restart")), 3000);
      ws2.on("message", (d, isBin) => {
        if (isBin) return;
        const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
        events2.push(ev);
        if (ev.type === "session_ready") {
          clearTimeout(timer);
          resolve(ev);
        }
      });
    });

    const restoredTurns = (ready2.restoredTurns as Array<{ interrupted: boolean; spokenText: string }>) || [];
    expect(restoredTurns.length).toBeGreaterThanOrEqual(3);
    expect(restoredTurns.some((t) => t.interrupted && t.spokenText.includes("Pierwsze zdanie"))).toBe(true);

    // Dopytaj po restarcie — RAG powinien podać zapamiętane STM32H743 / 400 kHz do promptu LLM!
    ws2.send(JSON.stringify({ type: "text_turn", text: "Co pamiętasz o moim układzie STM32H743?" }));
    const recallEnd = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout recall tts_end")), 3000);
      ws2.on("message", (d, isBin) => {
        if (isBin) return;
        const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
        if (ev.type === "tts_end") {
          clearTimeout(timer);
          resolve(ev);
        }
      });
    });
    expect(String(recallEnd.text)).toContain("STM32H743");
    expect(String(recallEnd.text)).toContain("400 kHz");
    expect(llmCalls).toBeGreaterThanOrEqual(3);
    ws2.close();
  });

  it("Google Colab GPU: 1-linijkowe parowanie, strumieniowanie SSE z Bearer, zero wycieku tokenu i czyste odłączenie", async () => {
    const colabTok = ["colab", "sess", "alpha", "9876543210"].join("_");
    const pairStr = `jarvis-colab://demo-gpu.trycloudflare.com?token=${colabTok}&model=dphn%2FDolphin-Mistral-24B-Venice-Edition`;

    const parsedUi = parseColabPairingInput(pairStr);
    expect(parsedUi.ok).toBe(true);
    expect(parsedUi.url).toBe("https://demo-gpu.trycloudflare.com");
    expect(parsedUi.token).toBe(colabTok);
    expect(parsedUi.model).toBe("dphn/Dolphin-Mistral-24B-Venice-Edition");

    const parsedSrv = parseServerColabPairing(pairStr);
    expect(parsedSrv.ok).toBe(true);
    expect(parsedSrv.endpoint).toBe("https://demo-gpu.trycloudflare.com");

    // Niepoprawne protokoły i brak tokenu są odrzucane
    expect(parseColabPairingInput("javascript:alert(1)").ok).toBe(false);
    expect(parseColabPairingInput("https://demo-gpu.trycloudflare.com").ok).toBe(false);

    // Lokalny mock serwera Colab GPU (identyczny kontrakt /health + /v1/chat/completions SSE z Sekcji 7)
    let seenAuth = "";
    let sseRequests = 0;
    const mockColab = http.createServer((req, res) => {
      const auth = String(req.headers.authorization || "");
      seenAuth = auth;
      if (auth !== `Bearer ${colabTok}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ detail: "Unauthorized" }));
        return;
      }
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          ok: true,
          interactive_only: true,
          gpu: "NVIDIA L4",
          vram_gb: 24.0,
          model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
          cu_spent: 1.5,
          cu_limit: 120.0,
          expires_in_min: 88.0,
        }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        sseRequests += 1;
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        const chunk1 = JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion.chunk",
          choices: [{ index: 0, delta: { content: "Cześć! Lecę prosto z NVIDIA L4 " }, finish_reason: null }],
        });
        const chunk2 = JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion.chunk",
          choices: [{ index: 0, delta: { content: "na modelu Dolphin 24B." }, finish_reason: "stop" }],
        });
        res.write(`data: ${chunk1}\n\n`);
        res.write(`data: ${chunk2}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockColab.listen(0, "127.0.0.1", () => resolve()));
    cleanupFns.push(() => new Promise<void>((resolve) => mockColab.close(() => resolve())));
    const mockAddr = mockColab.address() as { port: number };

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-colab-"));
    cleanupFns.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const srv = createLiveVoiceServer({
      port: 0,
      dbPath: path.join(dir, "live.sqlite"),
      runtimeDir: path.join(dir, "rt"),
      repoRoot: dir,
    });
    const info = await srv.start();
    cleanupFns.push(() => srv.close());

    // Podłącz Colab GPU przez /api/colab/connect (jarvis-colab-http dla lokalnego testu)
    const connectRes = await fetch(`${info.url}/api/colab/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Live-Token": info.token },
      body: JSON.stringify({
        pairing: `jarvis-colab-http://127.0.0.1:${mockAddr.port}?token=${colabTok}&model=dphn%2FDolphin-Mistral-24B-Venice-Edition`,
      }),
    });
    expect(connectRes.status).toBe(200);
    const connectJson = (await connectRes.json()) as { ok: boolean; colab: Record<string, unknown> };
    expect(connectJson.ok).toBe(true);
    expect(connectJson.colab.connected).toBe(true);
    expect(connectJson.colab.gpu).toBe("NVIDIA L4");
    expect(connectJson.colab.hasToken).toBe(true);
    // Token NIGDY nie może wyciec w odpowiedziach REST (/api/colab/connect, /api/colab/status, /api/profiles)!
    expect(JSON.stringify(connectJson)).not.toContain(colabTok);

    const profRes = await fetch(`${info.url}/api/profiles`, {
      headers: { "X-Live-Token": info.token },
    });
    const profText = await profRes.text();
    expect(profRes.status).toBe(200);
    expect(profText).not.toContain(colabTok);
    expect(profText).toContain("Dolphin-Mistral-24B-Venice-Edition");

    // Prawdziwa tura WebSocket -> strumieniuje tokeny SSE prosto z mock Colaba z tokenem Bearer!
    const ws = new WebSocket(`${info.wsUrl}?sessionId=sess_colab&token=${info.token}`, {
      headers: { Origin: "http://127.0.0.1" },
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WS open timeout")), 3000);
      ws.on("message", (d, isBin) => {
        if (isBin) return;
        const ev = JSON.parse(d.toString("utf8")) as { type?: string };
        if (ev.type === "session_ready") {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    ws.send(JSON.stringify({ type: "text_turn", text: "Hej, sprawdź czy działa GPU Colab" }));
    const endEv = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timeout colab tts_end")), 4000);
      ws.on("message", (d, isBin) => {
        if (isBin) return;
        const ev = JSON.parse(d.toString("utf8")) as Record<string, unknown>;
        if (ev.type === "tts_end") {
          clearTimeout(timer);
          resolve(ev);
        }
      });
    });
    expect(sseRequests).toBe(1);
    expect(seenAuth).toBe(`Bearer ${colabTok}`);
    expect(String(endEv.text)).toContain("NVIDIA L4");
    expect(String(endEv.text)).toContain("Dolphin 24B");
    ws.close();

    // Czyste odłączenie Colab GPU -> powrót do lokalnych profili
    const discRes = await fetch(`${info.url}/api/colab/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Live-Token": info.token },
      body: "{}",
    });
    const discJson = (await discRes.json()) as { ok: boolean; colab: { connected: boolean; hasToken: boolean } };
    expect(discRes.status).toBe(200);
    expect(discJson.colab.connected).toBe(false);
    expect(discJson.colab.hasToken).toBe(false);
  });
});
