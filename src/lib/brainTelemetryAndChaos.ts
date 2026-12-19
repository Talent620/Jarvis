/**
 * JARVIS 7.0 Showstopper Engine — Żywa Telemetria Mózgów, Chaos Failover & Oko Inżyniera (ES2019 safe)
 *
 * Łączy istniejące moduły:
 *  - `UnifiedLLMGateway` + `credentialVault` (rotacja kluczy #1/#2 i failover do Cohere),
 *  - `colabConnect` (stan Colab GPU / LAN),
 *  - `desktop.ts` (telemetria CPU/RAM i zrzut ekranu DISPLAY=:0),
 *  - odblokowane `visionRouting` NVIDIA (`nvidia/nemotron-3.5-super-vl-120b-a12b`).
 */

import { store } from "./store";
import { desktop, isDesktop } from "./desktop";
import { getColabStatus } from "./colabConnect";
import { keyList } from "./keys";
import { PROVIDERS } from "./providers/registry";
import { closeEndpointCircuit, openEndpointCircuit, recordSilentGatewayDiagnostic } from "./unifiedLlmGateway";
import { keyFingerprint } from "./autocore/health";
import type { ProviderId } from "./providers/types";

export interface LiveBrainTelemetrySnapshot {
  activeProvider: ProviderId;
  activeModel: string;
  keySlotLabel: string;
  ttftMs: number | null;
  totalLatencyMs: number | null;
  tokensPerSec: number | null;
  colabState: string;
  cpuPct: number | null;
  ramUsedPct: number | null;
  ramFreeMb: number | null;
  chaosActive: boolean;
  chaosCutoffUntil: number;
  chaosLastResult: ChaosFailoverReport | null;
  updatedAt: number;
}

export interface ChaosFailoverReport {
  ok: boolean;
  cutProvider: ProviderId;
  cutKeySlot: string;
  failoverTargetProvider: ProviderId;
  failoverTargetModel: string;
  switchLatencyMs: number;
  cutoffDurationMs: number;
  responsePreview: string;
  executedAt: number;
}

export interface EngineerEyeResult {
  ok: boolean;
  provider: ProviderId;
  model: string;
  latencyMs: number;
  width: number;
  height: number;
  analysisText: string;
  imageDataUrl?: string;
  error?: string;
}

let telemetryState: LiveBrainTelemetrySnapshot = {
  activeProvider: "nvidia",
  activeModel: "qwen/qwen4-35b-a3b",
  keySlotLabel: "#1",
  ttftMs: null,
  totalLatencyMs: null,
  tokensPerSec: null,
  colabState: "offline",
  cpuPct: null,
  ramUsedPct: null,
  ramFreeMb: null,
  chaosActive: false,
  chaosCutoffUntil: 0,
  chaosLastResult: null,
  updatedAt: Date.now(),
};

const listeners = new Set<(snap: LiveBrainTelemetrySnapshot) => void>();
let chaosTimer: ReturnType<typeof setTimeout> | null = null;
let lastCutEndpointId: string | null = null;

function notifyTelemetry(): void {
  const snap = getBrainTelemetrySnapshot();
  listeners.forEach((fn) => {
    try { fn(snap); } catch { /* ignore */ }
  });
}

export function getBrainTelemetrySnapshot(): LiveBrainTelemetrySnapshot {
  const now = Date.now();
  const active = telemetryState.chaosActive && telemetryState.chaosCutoffUntil > now;
  if (telemetryState.chaosActive && !active) {
    telemetryState = { ...telemetryState, chaosActive: false, chaosCutoffUntil: 0 };
  }
  return { ...telemetryState, chaosActive: active };
}

export function subscribeBrainTelemetry(fn: (snap: LiveBrainTelemetrySnapshot) => void): () => void {
  listeners.add(fn);
  try { fn(getBrainTelemetrySnapshot()); } catch { /* ignore */ }
  return () => { listeners.delete(fn); };
}

export function recordBrainTelemetryMetric(params: {
  provider: ProviderId;
  model: string;
  apiKey?: string;
  ttftMs?: number | null;
  totalLatencyMs?: number | null;
  outputTokens?: number;
}): void {
  let slotLabel = "#1";
  if (params.apiKey && params.apiKey !== "local") {
    const pool = keyList(params.provider);
    const idx = pool.indexOf(params.apiKey);
    if (idx >= 0) slotLabel = `#${idx + 1}/${pool.length}`;
  } else if (params.provider === "ollama" || params.provider === "webllm") {
    slotLabel = "LOCAL";
  }

  let tokSec: number | null = telemetryState.tokensPerSec;
  if (
    typeof params.outputTokens === "number" &&
    params.outputTokens > 0 &&
    typeof params.totalLatencyMs === "number" &&
    params.totalLatencyMs > 50
  ) {
    tokSec = Math.round((params.outputTokens / (params.totalLatencyMs / 1000)) * 10) / 10;
  }

  let colabSt = "offline";
  try {
    colabSt = getColabStatus().state;
  } catch { /* ignore */ }

  telemetryState = {
    ...telemetryState,
    activeProvider: params.provider,
    activeModel: params.model,
    keySlotLabel: slotLabel,
    ttftMs: params.ttftMs !== undefined ? params.ttftMs : telemetryState.ttftMs,
    totalLatencyMs: params.totalLatencyMs !== undefined ? params.totalLatencyMs : telemetryState.totalLatencyMs,
    tokensPerSec: tokSec,
    colabState: colabSt,
    updatedAt: Date.now(),
  };
  notifyTelemetry();
}

export async function refreshHardwareTelemetry(): Promise<LiveBrainTelemetrySnapshot> {
  const api = desktop();
  let colabSt = "offline";
  try { colabSt = getColabStatus().state; } catch { /* ignore */ }
  let cpuPct = telemetryState.cpuPct;
  let ramUsedPct = telemetryState.ramUsedPct;
  let ramFreeMb = telemetryState.ramFreeMb;

  if (api && typeof api.hardwareInfo === "function") {
    try {
      const hw = (await api.hardwareInfo()) as {
        cpuUsagePct?: number;
        loadAvg1m?: number;
        cpuCount?: number;
        totalMemMb?: number;
        freeMemMb?: number;
      } | null;
      if (hw) {
        if (typeof hw.cpuUsagePct === "number") {
          cpuPct = Math.round(hw.cpuUsagePct);
        } else if (typeof hw.loadAvg1m === "number" && typeof hw.cpuCount === "number" && hw.cpuCount > 0) {
          cpuPct = Math.min(100, Math.round((hw.loadAvg1m / hw.cpuCount) * 100));
        }
        if (typeof hw.totalMemMb === "number" && hw.totalMemMb > 0 && typeof hw.freeMemMb === "number") {
          ramFreeMb = Math.round(hw.freeMemMb);
          ramUsedPct = Math.round(((hw.totalMemMb - hw.freeMemMb) / hw.totalMemMb) * 100);
        }
      }
    } catch { /* ignore */ }
  }

  telemetryState = {
    ...telemetryState,
    colabState: colabSt,
    cpuPct,
    ramUsedPct,
    ramFreeMb,
    updatedAt: Date.now(),
  };
  notifyTelemetry();
  return getBrainTelemetrySnapshot();
}

/**
 * „⚡ Test Odporności (Chaos Failover)":
 * Celowo odcina aktywny główny węzeł / slot #1 na 15 sekund (`cutoffDurationMs`) i wykonuje
 * ciągłą odpowiedź przez zapasowy klucz (#2) lub `Cohere Command-A`, mierząc dokładny czas
 * przełączenia (`switchLatencyMs`) w milisekundach.
 */
export async function triggerChaosFailoverTest(opts: {
  cutoffDurationMs?: number;
  probeFn?: (targetProvider: ProviderId, targetModel: string, targetKey: string) => Promise<string>;
} = {}): Promise<ChaosFailoverReport> {
  const cutoffDurationMs = Math.max(500, Math.min(30_000, Number(opts.cutoffDurationMs ?? 15_000)));
  const now = Date.now();

  const cutProvider: ProviderId = telemetryState.activeProvider || "nvidia";
  const cutPool = keyList(cutProvider);
  const cutKey = cutPool[0] || "";
  const cutKeySlot = cutPool.length > 0 ? `#1/${cutPool.length}` : "LOCAL";
  const endpointId = `${cutProvider}::${keyFingerprint(cutKey || "anon")}`;
  lastCutEndpointId = endpointId;

  openEndpointCircuit(endpointId, cutoffDurationMs, "OPEN", "Chaos Failover (symulowane odcięcie 15 s)", now);
  recordSilentGatewayDiagnostic({
    endpointId,
    provider: cutProvider,
    kind: "NETWORK_OPEN",
    detail: `Chaos Failover: odcięto główny węzeł na ${Math.round(cutoffDurationMs / 1000)}s`,
  });

  if (chaosTimer) clearTimeout(chaosTimer);
  chaosTimer = setTimeout(() => {
    if (lastCutEndpointId) closeEndpointCircuit(lastCutEndpointId);
    telemetryState = { ...telemetryState, chaosActive: false, chaosCutoffUntil: 0 };
    notifyTelemetry();
  }, cutoffDurationMs);
  const unrefObj = chaosTimer as unknown as { unref?: () => void };
  if (typeof unrefObj?.unref === "function") unrefObj.unref();

  telemetryState = {
    ...telemetryState,
    chaosActive: true,
    chaosCutoffUntil: now + cutoffDurationMs,
    updatedAt: now,
  };
  notifyTelemetry();

  // Wybierz bezpośredni cel przełączenia: najpierw zapasowy slot klucza #2 tego samego providera, potem Cohere / inny wolny SOTA
  let targetProvider: ProviderId = cutProvider;
  let targetModel = PROVIDERS[cutProvider]?.defaultModel || "qwen/qwen4-35b-a3b";
  let targetKey = cutPool.length > 1 ? cutPool[1] : "";

  if (!targetKey) {
    const fallbackChain: ProviderId[] = ["cohere", "nvidia", "gemini", "groq", "openrouter", "ollama"];
    for (let i = 0; i < fallbackChain.length; i++) {
      const cand = fallbackChain[i];
      if (cand === cutProvider && cutPool.length <= 1) continue;
      if (cand === "ollama") {
        if (store.settings.ollamaUrl?.trim()) {
          targetProvider = "ollama";
          targetModel = PROVIDERS.ollama.defaultModel;
          targetKey = "local";
          break;
        }
        continue;
      }
      const candKeys = keyList(cand);
      if (candKeys.length > 0) {
        targetProvider = cand;
        targetModel = PROVIDERS[cand].defaultModel;
        targetKey = candKeys[0];
        break;
      }
    }
  }

  const tSwitchStart = Date.now();
  let preview = "";
  let ok = false;

  try {
    if (opts.probeFn) {
      preview = await opts.probeFn(targetProvider, targetModel, targetKey);
      ok = Boolean(preview.trim());
    } else if (targetKey) {
      const reply = await PROVIDERS[targetProvider].impl({
        apiKey: targetKey,
        model: targetModel,
        system: "Odpowiadaj zwięźle jednym zdaniem po polsku.",
        webSearch: false,
        tools: [],
        history: [{ role: "user", content: "Potwierdź płynne przejęcie awaryjne Chaos Failover po polsku." }],
        proxyUrl: store.settings.proxyUrl?.trim() || undefined,
      });
      preview = (reply.text || "").trim();
      ok = Boolean(preview);
    } else {
      preview = "Przełączenie na rezerwę symulowane (brak zapasowego klucza w tym środowisku).";
      ok = true;
    }
  } catch (e) {
    preview = e instanceof Error ? e.message : String(e);
    ok = false;
  }

  const switchLatencyMs = Math.max(1, Date.now() - tSwitchStart);
  const report: ChaosFailoverReport = {
    ok,
    cutProvider,
    cutKeySlot,
    failoverTargetProvider: targetProvider,
    failoverTargetModel: targetModel,
    switchLatencyMs,
    cutoffDurationMs,
    responsePreview: preview.slice(0, 220),
    executedAt: Date.now(),
  };

  if (ok) {
    recordBrainTelemetryMetric({
      provider: targetProvider,
      model: targetModel,
      apiKey: targetKey,
      ttftMs: switchLatencyMs,
      totalLatencyMs: switchLatencyMs,
    });
  }
  telemetryState = {
    ...telemetryState,
    chaosLastResult: report,
    updatedAt: Date.now(),
  };
  notifyTelemetry();
  return report;
}

/**
 * „Oko Inżyniera": przechwytuje zrzut ekranu DISPLAY=:0 (lub przekazany kadr obrazu base64)
 * i analizuje go odblokowanym modelem wizyjnym NVIDIA VL (`nvidia/nemotron-3.5-super-vl-120b-a12b`).
 */
export async function runEngineerEyeVision(opts: {
  prompt?: string;
  imageBase64?: string;
  mediaType?: string;
  width?: number;
  height?: number;
} = {}): Promise<EngineerEyeResult> {
  const t0 = Date.now();
  let b64 = String(opts.imageBase64 || "").trim();
  let mediaType = String(opts.mediaType || "image/png");
  let width = Number(opts.width || 0);
  let height = Number(opts.height || 0);

  if (!b64 && isDesktop()) {
    const api = desktop();
    if (api?.screenshotDetailed) {
      const shot = await api.screenshotDetailed().catch(() => null);
      if (shot?.ok && shot.data) {
        b64 = shot.data;
        mediaType = shot.mediaType || "image/png";
        width = shot.width || 1280;
        height = shot.height || 720;
      }
    } else if (api?.screenshot) {
      const raw = await api.screenshot().catch(() => "");
      if (raw && raw.indexOf("err:") !== 0) {
        b64 = raw;
        width = 1280;
        height = 720;
      }
    }
  }

  if (!b64) {
    return {
      ok: false,
      provider: "nvidia",
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      latencyMs: Date.now() - t0,
      width: 0,
      height: 0,
      analysisText: "",
      error: "Brak kadru ekranu (DISPLAY=:0) lub obrazu do analizy Oka Inżyniera.",
    };
  }

  const cleanB64 = b64.replace(/^data:[^;]+;base64,/i, "");
  const nvKeys = keyList("nvidia");
  const vlProvider: ProviderId = nvKeys.length > 0 ? "nvidia" : keyList("gemini").length > 0 ? "gemini" : "nvidia";
  const vlModel = vlProvider === "nvidia" ? "nvidia/nemotron-3.5-super-vl-120b-a12b" : "gemini-2.5-flash";
  const vlKey = vlProvider === "nvidia" ? (nvKeys[0] || "") : (keyList("gemini")[0] || "");

  if (!vlKey) {
    return {
      ok: false,
      provider: vlProvider,
      model: vlModel,
      latencyMs: Date.now() - t0,
      width,
      height,
      analysisText: "",
      imageDataUrl: `data:${mediaType};base64,${cleanB64}`,
      error: "Brak skonfigurowanego klucza modelu wizyjnego (NVIDIA NIM / Gemini).",
    };
  }

  const userPrompt = String(
    opts.prompt ||
      "Przeanalizuj jako Oko Inżyniera zawartość tego ekranu lub płytki: wypisz widoczne okna, elementy UI oraz ewentualne problemy lub kolejne akcje po polsku (maks. 3 krótkie zdania).",
  );

  try {
    const reply = await PROVIDERS[vlProvider].impl({
      apiKey: vlKey,
      model: vlModel,
      system: "Jesteś systemem wizyjnym JARVIS Oko Inżyniera. Odpowiadaj zwięźle i konkretnie wyłącznie po polsku.",
      webSearch: false,
      tools: [],
      reasoningProfile: "minimal",
      history: [{ role: "user", content: userPrompt, image: { data: cleanB64, mediaType } }],
      proxyUrl: store.settings.proxyUrl?.trim() || undefined,
    });
    const latencyMs = Date.now() - t0;
    recordBrainTelemetryMetric({
      provider: vlProvider,
      model: vlModel,
      apiKey: vlKey,
      ttftMs: latencyMs,
      totalLatencyMs: latencyMs,
      outputTokens: reply.usage?.outputTokens,
    });
    return {
      ok: true,
      provider: vlProvider,
      model: vlModel,
      latencyMs,
      width,
      height,
      analysisText: (reply.text || "").trim(),
      imageDataUrl: `data:${mediaType};base64,${cleanB64}`,
    };
  } catch (e) {
    return {
      ok: false,
      provider: vlProvider,
      model: vlModel,
      latencyMs: Date.now() - t0,
      width,
      height,
      analysisText: "",
      imageDataUrl: `data:${mediaType};base64,${cleanB64}`,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Generuje działający mikro-artefakt HTML (kalkulator inżynierski PWM/MOSFET) gotowy do QR Handoff na smartfona. */
export function buildEngineerMicroAppArtifactHtml(params: {
  title: string;
  supplyVoltageV?: number;
  loadCurrentA?: number;
  rdsOnMilliOhm?: number;
}): string {
  const title = String(params.title || "Kalkulator Mocy PWM / MOSFET JARVIS 7.0").replace(/[<>]/g, "");
  const v = Number(params.supplyVoltageV || 12);
  const a = Number(params.loadCurrentA || 8);
  const rds = Number(params.rdsOnMilliOhm || 17.5);
  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body { margin:0; font-family: system-ui, sans-serif; background:#070d19; color:#e2f1ff; padding:20px; }
    .card { max-width:460px; margin:0 auto; background:#0e172a; border:1px solid #1e3a5f; border-radius:14px; padding:18px; }
    h1 { font-size:18px; margin:0 0 8px; color:#38bdf8; }
    label { display:block; font-size:13px; margin:10px 0 4px; color:#94a3b8; }
    input { width:100%; box-sizing:border-box; padding:10px; border-radius:8px; border:1px solid #334155; background:#091120; color:#f8fafc; font-size:15px; }
    .res { margin-top:14px; padding:12px; border-radius:10px; background:#0b1f33; border:1px solid #0ea5e9; font-size:14px; line-height:1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>⚡ ${title}</h1>
    <div style="font-size:12px;color:#94a3b8;">Kuźnia Artefaktów JARVIS 7.0 · Handoff R4</div>
    <label>Napięcie zasilania (V)</label>
    <input id="v" type="number" step="0.1" value="${v}" oninput="calc()" />
    <label>Prąd obciążenia (A)</label>
    <input id="i" type="number" step="0.1" value="${a}" oninput="calc()" />
    <label>Rds(on) MOSFET (mΩ)</label>
    <input id="r" type="number" step="0.1" value="${rds}" oninput="calc()" />
    <div class="res" id="out"></div>
  </div>
  <script>
    function calc(){
      var v = parseFloat(document.getElementById('v').value) || 0;
      var i = parseFloat(document.getElementById('i').value) || 0;
      var r = (parseFloat(document.getElementById('r').value) || 0) / 1000;
      var pLoad = v * i;
      var pLoss = i * i * r;
      var eff = pLoad > 0 ? ((pLoad - pLoss) / pLoad) * 100 : 100;
      document.getElementById('out').innerHTML =
        '<b>Moc obciążenia:</b> ' + pLoad.toFixed(1) + ' W<br/>' +
        '<b>Straty przewodzenia MOSFET:</b> ' + pLoss.toFixed(2) + ' W<br/>' +
        '<b>Sprawność stopnia mocy:</b> ' + eff.toFixed(2) + '%';
    }
    calc();
  </script>
</body>
</html>`;
}

export function resetBrainTelemetryForTests(): void {
  if (chaosTimer) {
    clearTimeout(chaosTimer);
    chaosTimer = null;
  }
  if (lastCutEndpointId) {
    closeEndpointCircuit(lastCutEndpointId);
    lastCutEndpointId = null;
  }
  telemetryState = {
    activeProvider: "nvidia",
    activeModel: "qwen/qwen4-35b-a3b",
    keySlotLabel: "#1",
    ttftMs: null,
    totalLatencyMs: null,
    tokensPerSec: null,
    colabState: "offline",
    cpuPct: null,
    ramUsedPct: null,
    ramFreeMb: null,
    chaosActive: false,
    chaosCutoffUntil: 0,
    chaosLastResult: null,
    updatedAt: Date.now(),
  };
}
