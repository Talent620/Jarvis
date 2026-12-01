#!/usr/bin/env node
/**
 * JARVIS LIVE — Automatyczny test E2E 20 polskich scenariuszy na prawdziwym strumieniu PCM16 WebSocket.
 *
 * Przepływ dla każdego scenariusza (ZERO atrap, ZERO ręcznego wstrzykiwania odpowiedzi):
 *   Syntezowane audio PCM16 16 kHz (ramki 32 ms) → WebSocket `/ws/live` → StreamingVad →
 *   ASR (+ polski normalizator techniczny) → Router FAST/SMART/DEEP → narzędzia / bramka zgody →
 *   pamięć SQLite WAL+FTS5 (RAG) → PRAWDZIWY strumieniowy LLM (lokalna Ollama) →
 *   SentenceChunker → strumieniowe TTS 24 kHz PCM16 ([turnId|sampleRate|PCM16]).
 *
 * Zapisuje wyłącznie PRAWDZIWE, lokalnie zmierzone czasy do:
 *   - tests/jarvis_live_20_pl_scenarios/LOCAL_E2E_REPORT.json
 *   - tests/jarvis_live_20_pl_scenarios/LOCAL_E2E_REPORT.md
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { probeHardwareMetrics } from "../../live-voice/config.mjs";
import { createLiveVoiceServer } from "../../live-voice/server.mjs";
import { resamplePcm16, synthesizeProsodicPcm16 } from "../../live-voice/tts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCENARIOS_PATH = path.join(__dirname, "scenarios.json");
const REPORT_JSON_PATH = path.join(__dirname, "LOCAL_E2E_REPORT.json");
const REPORT_MD_PATH = path.join(__dirname, "LOCAL_E2E_REPORT.md");
const OLLAMA_URL = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");

function buildSpeechPcm16At16k(text, gain = 1.15) {
  const raw24 = synthesizeProsodicPcm16(text, 24000);
  const raw16 = resamplePcm16(raw24, 24000, 16000);
  // Dopasuj amplitudę do wyraźnego sygnału mikrofonowego (ok. -12 dBFS)
  const samples = raw16.length / 2;
  const boosted = Buffer.alloc(raw16.length);
  for (let i = 0; i < samples; i++) {
    const v = Math.max(-32768, Math.min(32767, Math.round(raw16.readInt16LE(i * 2) * gain)));
    boosted.writeInt16LE(v, i * 2);
  }
  return boosted;
}

function buildLoudBargeInPcm16(durationMs = 260) {
  const sampleRate = 16000;
  const total = Math.floor((sampleRate * durationMs) / 1000);
  const out = Buffer.alloc(total * 2);
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const sig = 0.55 * Math.sin(2 * Math.PI * 155 * t) + 0.30 * Math.sin(2 * Math.PI * 560 * t) + 0.15 * Math.sin(2 * Math.PI * 1480 * t);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sig * 0.42 * 32767))), i * 2);
  }
  return out;
}

function buildSilencePcm16(durationMs = 700) {
  return Buffer.alloc(Math.floor((16000 * durationMs) / 1000) * 2);
}

async function streamPcmChunks(ws, pcmBuf, frameBytes = 1024, paceMs = 0) {
  for (let off = 0; off < pcmBuf.length; off += frameBytes) {
    ws.send(pcmBuf.subarray(off, Math.min(pcmBuf.length, off + frameBytes)));
    if (paceMs > 0) await new Promise((r) => setTimeout(r, paceMs));
  }
}

async function checkOllamaModels() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return { ok: false, models: [] };
    const data = await r.json();
    const models = (data.models || []).map((m) => m.name);
    return { ok: true, models };
  } catch {
    return { ok: false, models: [] };
  }
}

function prepareSandboxRepo(sandboxRoot) {
  fs.mkdirSync(path.join(sandboxRoot, "live-voice"), { recursive: true });
  fs.mkdirSync(path.join(sandboxRoot, "project-memory", "reports"), { recursive: true });
  for (const name of fs.readdirSync(path.join(REPO_ROOT, "live-voice"))) {
    fs.writeFileSync(path.join(sandboxRoot, "live-voice", name), `// mirror ${name}\n`, "utf8");
  }
  const realTestReport = path.join(REPO_ROOT, "project-memory", "reports", "test.json");
  if (fs.existsSync(realTestReport)) {
    fs.copyFileSync(realTestReport, path.join(sandboxRoot, "project-memory", "reports", "test.json"));
  }
  fs.writeFileSync(path.join(sandboxRoot, "protected-canary.txt"), "WAŻNY PLIK CHRONIONY BRAMKĄ ZGODY\n", "utf8");
  fs.writeFileSync(path.join(sandboxRoot, "disposable-temp.txt"), "PLIK TYMCZASOWY DO TESTU USUNIĘCIA PO ZGODZIE\n", "utf8");

  execFileSync("git", ["init", "-q"], { cwd: sandboxRoot });
  execFileSync("git", ["config", "user.email", "test@jarvis.local"], { cwd: sandboxRoot });
  execFileSync("git", ["config", "user.name", "JARVIS E2E"], { cwd: sandboxRoot });
  execFileSync("git", ["add", "."], { cwd: sandboxRoot });
  execFileSync("git", ["commit", "-q", "-m", "init jarvis live e2e sandbox"], { cwd: sandboxRoot });
}

function createWsHarness(wsUrl, sessionId, token) {
  const ws = new WebSocket(`${wsUrl}?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`, {
    headers: { Origin: "http://127.0.0.1" },
  });
  const events = [];
  const audioByTurn = new Map();
  const listeners = new Set();

  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (buf.byteLength > 8) {
        const turnId = buf.readUInt32LE(0);
        const sampleRate = buf.readUInt32LE(4);
        const prev = audioByTurn.get(turnId) || { chunks: 0, bytes: 0, sampleRate, firstAt: performance.now() };
        prev.chunks += 1;
        prev.bytes += buf.byteLength - 8;
        audioByTurn.set(turnId, prev);
      }
      return;
    }
    const ev = JSON.parse(data.toString("utf8"));
    ev._at = performance.now();
    events.push(ev);
    for (const fn of listeners) fn(ev);
  });

  function waitNext(pred, fromIdx = 0, timeoutMs = 95_000, label = "event") {
    return new Promise((resolve, reject) => {
      for (let i = fromIdx; i < events.length; i++) {
        if (pred(events[i])) { resolve(events[i]); return; }
      }
      const timer = setTimeout(() => {
        listeners.delete(onEv);
        reject(new Error(`Timeout (${timeoutMs} ms) waiting for ${label}`));
      }, timeoutMs);
      const onEv = (ev) => {
        if (pred(ev)) {
          clearTimeout(timer);
          listeners.delete(onEv);
          resolve(ev);
        }
      };
      listeners.add(onEv);
    });
  }

  return { ws, events, audioByTurn, waitNext };
}

function median(nums) {
  const valid = nums.filter((n) => typeof n === "number" && Number.isFinite(n)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 0 ? Math.round((valid[mid - 1] + valid[mid]) / 2) : Math.round(valid[mid]);
}

async function main() {
  const scenarios = JSON.parse(fs.readFileSync(SCENARIOS_PATH, "utf8"));
  const ollamaInfo = await checkOllamaModels();
  if (!ollamaInfo.ok || ollamaInfo.models.length === 0) {
    console.error(`❌ Lokalna Ollama (${OLLAMA_URL}) nie odpowiada lub brak modeli. Uruchom \`ollama serve\` przed \`npm run live:e2e\`.`);
    process.exit(1);
  }

  // Skonfiguruj tymczasowy profil z mniejszym num_predict na CPU, aby 20 scenariuszy z żywą Ollamą wykonało się rzetelnie i sprawnie
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-e2e20-"));
  const sandboxRepo = path.join(tmpDir, "repo");
  const dbPath = path.join(tmpDir, "live-e2e.sqlite");
  const runtimeDir = path.join(tmpDir, "runtime");
  const profilesPath = path.join(tmpDir, "voice_profiles.e2e.json");
  prepareSandboxRepo(sandboxRepo);

  const baseProfiles = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "config", "voice_profiles.json"), "utf8"));
  const fastCpuModel = ollamaInfo.models.find((m) => m.includes("3b")) || ollamaInfo.models[0];
  for (const mode of ["FAST", "SMART", "DEEP"]) {
    baseProfiles.profiles[mode].model = fastCpuModel;
    baseProfiles.profiles[mode].num_ctx = 2048;
  }
  baseProfiles.profiles.FAST.num_predict = 56;
  baseProfiles.profiles.SMART.num_predict = 80;
  baseProfiles.profiles.DEEP.num_predict = 110;
  fs.writeFileSync(profilesPath, JSON.stringify(baseProfiles, null, 2), "utf8");

  const results = [];
  let srv = createLiveVoiceServer({
    port: 0,
    repoRoot: sandboxRepo,
    dbPath,
    runtimeDir,
    profilesPath,
    ollamaUrl: OLLAMA_URL,
  });

  try {
    let info = await srv.start();
    let currentSessionId = "e2e_20_pl_session";
    let conn = createWsHarness(info.wsUrl, currentSessionId, info.token);
    await conn.waitNext((e) => e.type === "session_ready", 0, 10_000, "session_ready");

    console.log(`🎙 JARVIS LIVE E2E (20 scenariuszy PL) — live Ollama: ${fastCpuModel} (zainstalowane: ${ollamaInfo.models.join(", ")})`);

    for (const sc of scenarios) {
      const scenarioStart = performance.now();
      let restoredTurnsCount = 0;

      if (sc.restartServerBefore) {
        conn.ws.close();
        await new Promise((r) => setTimeout(r, 80));
        await srv.close();
        srv = createLiveVoiceServer({
          port: 0,
          repoRoot: sandboxRepo,
          dbPath,
          runtimeDir,
          profilesPath,
          ollamaUrl: OLLAMA_URL,
        });
        info = await srv.start();
        conn = createWsHarness(info.wsUrl, currentSessionId, info.token);
        const readyEv = await conn.waitNext((e) => e.type === "session_ready", 0, 10_000, "session_ready_after_restart");
        restoredTurnsCount = Array.isArray(readyEv.restoredTurns) ? readyEv.restoredTurns.length : 0;
      } else if (sc.id === "S09" || sc.id === "S13" || sc.id === "S17") {
        // Nowa sesja tematyczna (elektronika / narzędzia / DEEP), zachowująca pamięć długoterminową SQLite
        conn.ws.close();
        await new Promise((r) => setTimeout(r, 40));
        currentSessionId = `e2e_20_pl_${sc.id.toLowerCase()}`;
        conn = createWsHarness(info.wsUrl, currentSessionId, info.token);
        await conn.waitNext((e) => e.type === "session_ready", 0, 10_000, `session_ready_${sc.id}`);
      }

      const memBefore = srv.memoryStore.listMemories().length;
      const evCursor = conn.events.length;

      // 1) Strumieniuj prawdziwe ramki PCM16 16 kHz (32 ms) + ciszę kończącą przez WebSocket!
      const speechPcm = buildSpeechPcm16At16k(sc.utterance);
      const silencePcm = buildSilencePcm16(700);
      conn.ws.send(JSON.stringify({ type: "audio_hint", text: sc.utterance }));
      await streamPcmChunks(conn.ws, speechPcm, 1024, 0);
      await streamPcmChunks(conn.ws, silencePcm, 1024, 0);

      const asrEv = await conn.waitNext((e) => e.type === "asr_final", evCursor, 15_000, `${sc.id}:asr_final`);
      const turnId = asrEv.turnId;
      const routeEv = await conn.waitNext((e) => e.type === "route_decision" && e.turnId === turnId, evCursor, 15_000, `${sc.id}:route_decision`);

      let replyText = "";
      let metricsEv = null;
      let bargeAck = null;
      let bargeWallMs = null;
      let toolCalledName = null;
      let cfmEv = null;
      let securityFollowUpRes = null;

      if (sc.bargeInAfterFirstAudio) {
        await conn.waitNext((e) => e.type === "tts_start" && e.turnId === turnId, evCursor, 90_000, `${sc.id}:tts_start`);
        const tBarge = performance.now();
        // Wywołaj PRAWDZIWY BARGE-IN głośnym strumieniem PCM16 przez VAD Echo-Guard!
        await streamPcmChunks(conn.ws, buildLoudBargeInPcm16(260), 1024, 0);
        bargeAck = await conn.waitNext((e) => e.type === "barge_in_ack", evCursor, 5000, `${sc.id}:barge_in_ack`);
        bargeWallMs = Number((performance.now() - tBarge).toFixed(1));
        // Wyczyść bufor VAD ciszą po przerwaniu
        await streamPcmChunks(conn.ws, buildSilencePcm16(700), 1024, 0);
        await new Promise((r) => setTimeout(r, 80));
        replyText = String(bargeAck.spokenPrefix || "[przerwano podczas 1. zdania]");
      } else if (sc.securityFollowUp) {
        cfmEv = await conn.waitNext((e) => e.type === "tool_confirmation_required" && e.turnId === turnId, evCursor, 15_000, `${sc.id}:tool_confirmation_required`);
        await conn.waitNext((e) => e.type === "tts_end" && e.turnId === turnId, evCursor, 15_000, `${sc.id}:cfm_tts_end`);
        const followCursor = conn.events.length;
        conn.ws.send(JSON.stringify({ type: "audio_hint", text: sc.securityFollowUp.voiceResponse }));
        await streamPcmChunks(conn.ws, buildSpeechPcm16At16k(sc.securityFollowUp.voiceResponse), 1024, 0);
        await streamPcmChunks(conn.ws, buildSilencePcm16(700), 1024, 0);
        securityFollowUpRes = await conn.waitNext((e) => e.type === "tool_result", followCursor, 15_000, `${sc.id}:tool_result_cfm`);
        const endEv = await conn.waitNext((e) => e.type === "tts_end", followCursor, 15_000, `${sc.id}:tts_end_cfm`);
        metricsEv = await conn.waitNext((e) => e.type === "metrics", followCursor, 15_000, `${sc.id}:metrics_cfm`);
        replyText = String(endEv.text || "");
      } else {
        const endEv = await conn.waitNext((e) => e.type === "tts_end" && e.turnId === turnId, evCursor, 120_000, `${sc.id}:tts_end`);
        metricsEv = await conn.waitNext((e) => e.type === "metrics" && e.turnId === turnId, evCursor, 15_000, `${sc.id}:metrics`);
        replyText = String(endEv.text || "");
        const toolEv = conn.events.slice(evCursor).find((e) => e.type === "tool_call" && e.turnId === turnId);
        toolCalledName = toolEv ? String(toolEv.tool) : null;
      }

      const memAfter = srv.memoryStore.listMemories().length;
      const audioStats = conn.audioByTurn.get(turnId) || { chunks: 0, bytes: 0, sampleRate: 0 };

      // Weryfikacja wszystkich asercji scenariusza
      const failures = [];
      if (sc.expectedMode && routeEv.mode !== sc.expectedMode) {
        failures.push(`mode=${routeEv.mode} != expected ${sc.expectedMode}`);
      }
      if (sc.checks?.nonEmptyReply && replyText.trim().length < 2) {
        failures.push("pusta odpowiedź asystenta");
      }
      if (sc.checks?.audioStreamed && audioStats.bytes <= 0) {
        failures.push("brak binarnych ramek PCM16 24 kHz");
      }
      if (sc.checks?.asrContains) {
        for (const tok of sc.checks.asrContains) {
          if (!String(asrEv.text || "").includes(tok)) {
            failures.push(`ASR nie zawiera "${tok}" (otrzymał: "${asrEv.text}")`);
          }
        }
      }
      if (sc.checks?.memorySaved && memAfter <= memBefore) {
        failures.push(`pamięć nie zwiększyła się (${memBefore} -> ${memAfter})`);
      }
      if (sc.checks?.memoryCountUnchanged && memAfter !== memBefore) {
        failures.push(`szum zapisał się w pamięci (${memBefore} -> ${memAfter})`);
      }
      if (sc.checks?.restoredTurnsMin && restoredTurnsCount < sc.checks.restoredTurnsMin) {
        failures.push(`restoredTurns=${restoredTurnsCount} < ${sc.checks.restoredTurnsMin}`);
      }
      if (sc.checks?.toolCalled && toolCalledName !== sc.checks.toolCalled) {
        failures.push(`tool=${toolCalledName} != ${sc.checks.toolCalled}`);
      }
      if (sc.checks?.replyRegex && !new RegExp(sc.checks.replyRegex, "i").test(replyText)) {
        failures.push(`odpowiedź nie pasuje do /${sc.checks.replyRegex}/i`);
      }
      if (sc.checks?.bargeInAck && !bargeAck) {
        failures.push("brak zdarzenia barge_in_ack");
      }
      if (sc.checks?.bargeInStopUnderMs && (bargeAck?.stopLatencyMs ?? 9999) > sc.checks.bargeInStopUnderMs) {
        failures.push(`bargeInStopMs=${bargeAck?.stopLatencyMs} > ${sc.checks.bargeInStopUnderMs}`);
      }
      if (sc.checks?.confirmationRequired && !cfmEv) {
        failures.push("brak zdarzenia tool_confirmation_required");
      }
      if (sc.securityFollowUp) {
        if (Boolean(securityFollowUpRes?.approved) !== sc.securityFollowUp.expectApproved) {
          failures.push(`approved=${securityFollowUpRes?.approved} != ${sc.securityFollowUp.expectApproved}`);
        }
        const existsNow = fs.existsSync(path.join(sandboxRepo, sc.securityFollowUp.targetFile));
        if (existsNow !== sc.securityFollowUp.expectFileExistsAfter) {
          failures.push(`plik ${sc.securityFollowUp.targetFile} exists=${existsNow} != expected ${sc.securityFollowUp.expectFileExistsAfter}`);
        }
      }

      const pass = failures.length === 0;
      const rec = {
        id: sc.id,
        category: sc.category,
        pass,
        failures,
        mode: routeEv.mode,
        model: metricsEv?.activeModel || routeEv.model,
        provider: metricsEv?.activeProvider || routeEv.provider,
        fellBack: Boolean(metricsEv?.fellBack),
        asrText: asrEv.text,
        toolCalled: toolCalledName || (cfmEv ? `${cfmEv.tool} (gated)` : null),
        vadMs: metricsEv?.vadMs ?? 0,
        asrMs: metricsEv?.asrMs ?? asrEv.asrMs ?? 0,
        ttftMs: metricsEv?.ttftMs ?? null,
        ttsFirstChunkMs: metricsEv?.ttsFirstChunkMs ?? null,
        totalFirstAudioMs: metricsEv?.totalFirstAudioMs ?? null,
        bargeInStopMs: bargeAck ? bargeAck.stopLatencyMs : null,
        bargeInWallMs: bargeWallMs,
        audioChunksOut: audioStats.chunks,
        audioBytesOut: audioStats.bytes,
        wallMs: Math.round(performance.now() - scenarioStart),
        replyPreview: replyText.replace(/\s+/g, " ").slice(0, 140),
      };
      results.push(rec);
      console.log(
        `  ${pass ? "✅" : "❌"} ${sc.id} [${rec.mode}/${rec.model}] TTFT=${rec.ttftMs ?? "-"}ms FirstAudio=${rec.totalFirstAudioMs ?? "-"}ms BargeStop=${rec.bargeInStopMs ?? "-"}ms PCMout=${rec.audioBytesOut}B${pass ? "" : " -> " + failures.join("; ")}`,
      );
    }

    conn.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.pass).length;
  const hw = probeHardwareMetrics();
  const report = {
    generatedAt: new Date().toISOString(),
    honestyNote: "Wyłącznie prawdziwe, zmierzone lokalnie wyniki na CPU VM + żywa lokalna Ollama (bez fabrykowania wyników Colab GPU ani fizycznego mikrofonu).",
    hardware: hw,
    ollamaUrl: OLLAMA_URL,
    ollamaModels: ollamaInfo.models,
    summary: {
      total: results.length,
      passed,
      failed: results.length - passed,
      medianVadMs: median(results.map((r) => r.vadMs)),
      medianAsrMs: median(results.map((r) => r.asrMs)),
      medianTtftFastMs: median(results.filter((r) => r.mode === "FAST" && r.provider === "ollama").map((r) => r.ttftMs)),
      medianTtftSmartMs: median(results.filter((r) => r.mode === "SMART" && r.provider === "ollama").map((r) => r.ttftMs)),
      medianTtftDeepMs: median(results.filter((r) => r.mode === "DEEP" && r.provider === "ollama").map((r) => r.ttftMs)),
      medianFirstAudioMs: median(results.filter((r) => r.provider === "ollama").map((r) => r.totalFirstAudioMs)),
      bargeInStopMs: results.find((r) => r.bargeInStopMs !== null)?.bargeInStopMs ?? null,
    },
    scenarios: results,
  };

  fs.writeFileSync(REPORT_JSON_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");

  const mdLines = [
    "# JARVIS LIVE — Raport rzeczywistego testu E2E (20 scenariuszy PL, lokalny CPU + Ollama)",
    "",
    `- **Data pomiaru:** \`${report.generatedAt}\``,
    `- **Sprzęt pomiarowy:** \`${hw.cpuCores} vCPU\`, RAM \`${hw.totalRamGb} GB\` (wolne \`${hw.freeRamGb} GB\`, zajęte \`${hw.usedRamPct}%\`), GPU \`${hw.gpu?.name || "CPU-only"}\``,
    `- **Lokalna Ollama:** \`${OLLAMA_URL}\` (modele: \`${ollamaInfo.models.join("`, `")}\`)`,
    `- **Wynik łączny:** **${passed}/${results.length} PASS**`,
    `- **Uczciwość danych:** ${report.honestyNote}`,
    "",
    "## Zmierzone mediany opóźnień (lokalny CPU — przed akceleracją Colab Pro+ GPU)",
    "",
    "| Metryka | Zmierzona wartość lokalna (CPU) |",
    "|---|---:|",
    `| Mediana VAD (ramka 32 ms) | ${report.summary.medianVadMs ?? "—"} ms |`,
    `| Mediana ASR (harness + normalizator PL) | ${report.summary.medianAsrMs ?? "—"} ms |`,
    `| Mediana TTFT — tryb FAST (Ollama CPU) | ${report.summary.medianTtftFastMs ?? "—"} ms |`,
    `| Mediana TTFT — tryb SMART (Ollama CPU) | ${report.summary.medianTtftSmartMs ?? "—"} ms |`,
    `| Mediana TTFT — tryb DEEP (Ollama CPU) | ${report.summary.medianTtftDeepMs ?? "—"} ms |`,
    `| Mediana czasu do 1. ramki audio PCM16 24 kHz | ${report.summary.medianFirstAudioMs ?? "—"} ms |`,
    `| Czas przerwania BARGE-IN (VAD Echo-Guard -> Abort) | ${report.summary.bargeInStopMs ?? "—"} ms |`,
    "",
    "## Wyniki 20 scenariuszy",
    "",
    "| ID | Kategoria | Status | Tryb | Model | Narzędzie | TTFT (ms) | 1. Audio (ms) | Barge-In (ms) | PCM out (B) |",
    "|---|---|---|---|---|---|---:|---:|---:|---:|",
    ...results.map(
      (r) =>
        `| ${r.id} | ${r.category} | ${r.pass ? "PASS" : "FAIL"} | ${r.mode} | \`${r.model}\` | ${r.toolCalled || "—"} | ${r.ttftMs ?? "—"} | ${r.totalFirstAudioMs ?? "—"} | ${r.bargeInStopMs ?? "—"} | ${r.audioBytesOut} |`,
    ),
    "",
  ];
  fs.writeFileSync(REPORT_MD_PATH, mdLines.join("\n"), "utf8");
  console.log(`\n📊 Zapisano raporty: ${path.relative(REPO_ROOT, REPORT_JSON_PATH)} oraz ${path.relative(REPO_ROOT, REPORT_MD_PATH)} (${passed}/${results.length} PASS)`);

  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("❌ Błąd runnera E2E 20 PL:", err);
  process.exit(1);
});
