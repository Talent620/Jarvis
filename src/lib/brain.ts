import { collectAmbientContextFusion } from "./omni/ambientContextFusion";
import { applyInterfaceCommand } from "./interfaceMode";
import { store, uid } from "./store";
import { brand } from "./brand";
import { beginTurnToolLog, guardUnverifiedClaims, TRUTHFULNESS_RULE } from "./voiceTruth";
import { toolDefs, resetCitations, getCitations, runTool, createTurnExecutionScope, runWithTurnScope } from "./tools";
import { riskOf, clearTurnTaint } from "./permissions";
import { runPlan, makeDefaultExecTool, type RunResult } from "./agentRun";
import type { AgentPlan } from "./agentPlanner";
import { selectToolsForColabGpu, selectToolsForIntent, selectToolsForLocalWindow } from "./toolSelector";
import { PROVIDERS, PROVIDER_LIST, autoPick, isUncensored, hasModalEndpoint, pickUncensoredModelForProvider } from "./providers/registry";
import { isOllamaConfirmedEmpty } from "./providers/ollama";
import { prepareMemoryContext, memoryBlock, rememberFact, ensureIndexed, rankJournal, setActiveMemoryScopeId, clearMemoryScope } from "./memory";
import { memoryContextBlock, addMemory, resolveNamespace, memoryServiceAvailable } from "./memoryService";
import { COGNITIVE_CORE, REASONING_SYSTEM } from "./cognition";
import { buildDeepThinkingBlock, buildVoiceEpistemicCue } from "./deepThinking";
import { retrieveKnowledge, matchVoiceKnowledge } from "./knowledge";
import { buildDriveKnowledgeContextBlock } from "./googleDriveKnowledge";
import { buildProfileBlock } from "./profile";
import { isDesktop, isLinuxDesktop } from "./desktop";
import { verifyResult, type VerifyStep } from "./resultVerifier";
import { attempted as outcomeAttempted, draft as outcomeDraft, confirmed as outcomeConfirmed, failed as outcomeFailed } from "./actionOutcome";
import {
  shouldFallback, isNetworkError, isKeyError, isContextLengthError, isUnsupportedToolsError,
  isStallOrTimeoutError, isModelMismatchError, isEmptyModelText, humanize, classifyFailoverReason, sanitizeFailReason, PERSONAL_CUES,
} from "./aiHelpers";
import { providerShortName } from "./providerNames";
import { orderedKeys, primaryKey, coolDownKey, keyList, ZERO_KEY_SENTINEL } from "./keys";
import { classifyTask, needsDeepThink, isComplex, logRouteDecision, adaptiveConfidenceThreshold, type TaskKind } from "./modelRouter";
import { classifyCognitionLocal } from "./cognitiveController";
import { learnFromUserMessage, correctionRulesBlock } from "./cognitiveRuntime";
import type { Correction } from "./learningLoop";
import { loadJson, saveJson } from "./lsJson";
import { curateContext, contextBudgetChars } from "./contextCurator";
import { gatherContextCandidates } from "./contextCandidates";
import { recordEpisode, loadEpisodes } from "./episodicMemory";
import { buildFusionBlock } from "./contextFusion";
import { recordWorld, worldContextBlock } from "./worldModel";
import { estimateConfidence, isLowConfidence } from "./confidence";
import { speculativeAnswer } from "./speculative";
import { localRefine, critiqueInstruction } from "./localRefine";
import { VERIFY_SYSTEM, buildVerifyUser, verifyVerdict } from "./verify";
import { freeOnly, isFreeProvider } from "./freeMode";
import { inReserveZone } from "./brainReserve";
import { localSelfConsistency } from "./localConsensus";
import { conversationStyleDirectives } from "./conversationStyle";
import { webllmSupported } from "./webllm";
import { withBackoff, CircuitBreaker } from "./resilience";
import { logError, recordLatency } from "./errorLog";
import { formatErrorWithSolution } from "./errorDoctor";
import { buildSoulPromptBlock } from "./soulModes";
import { buildRelationalMemoryCallback, JARVIS_CHARACTER_SIGNATURE } from "./jarvisCharacterEngine";
import { buildLifeCompassPromptBlock, loadLifeCompass } from "./lifeCompass";
import { buildSleepMemoryPromptBlock, consolidateOpenLoops, recordCorrectionLesson } from "./sleepCompute";
import { buildSelfAwarenessPromptBlock } from "./selfManifest";
import { VISION_ROUTABLE, PROFILES, PROFILE_LIST, taskModelFor, isKeylessProvider, modelHasVisionHeuristic, providerSupportsVision } from "./autocore/catalog";
import {
  providerUsable, modelUsable, keyUsable, keyFingerprint, blockReason, reportFailure, reportSuccess, providerCounters, statusOf,
} from "./autocore/health";
import { budgetFilter, budgetGate, budgetState, recordCall } from "./autocore/budget";
import { discoveredModelsFor } from "./autocore/discovery";
import { classifyTaskClass, rankForTask, notePrimary, promotionFor, checkRollback, type TaskClass } from "./autocore/router";
import { registerGatewayExecutor } from "./autocore/gateway";
import { shouldUseFreeReflexToSaveColabCu, getColabLiveSnapshot } from "./colabTelemetry";
import { getCloudGpuWakePolicy, getModalStatus, isCloudGpuAutoWakeAllowed, startModalWakeInBackground } from "./modalControl";
import { buildWorkstationKnowledgeBlock, WORKSTATION_ANTI_REFUSAL_RULE } from "./workstationKnowledge";
import { recordBrainTelemetryMetric } from "./brainTelemetryAndChaos";
import {
  getOrderedPoolKeys, markKeyBillingQuarantine, markKeyInvalidAuth, markKeyNoCredits, markKeyRateLimited, recordKeyUsageHit, trySilentRefreshOnce,
} from "./credentialVault";
import type { CompletedToolTurnEntry } from "./providers/electronBridge";
import { markColabSleepingOnFailure } from "./colabZeroTouchDiscovery";
import { recordGatewayPaidSpendUsd, verifyPaidBurstPreFlight, type CascadeTier } from "./frontierCascadeRouter";
import {
  CIRCUIT_OPEN_COOLDOWN_MS, NO_CREDITS_COOLDOWN_MS, classifyGatewayError, closeEndpointCircuit,
  isEndpointCircuitBlocked, openEndpointCircuit, recordSilentGatewayDiagnostic,
} from "./unifiedLlmGateway";
import { recordAutopilotActiveTier } from "./autopilotStatus";
import type { AskCtx, JarvisReply, Msg, ProviderId, FallbackReasonKind } from "./providers/types";

// Retry przy chwilowym błędzie sieci — z WYKŁADNICZYM backoffem + jitterem (do 2 ponowień).
// Ponawiamy TYLKO błędy sieciowe (nie błędy klucza/limitu — te idą do rotacji/fallbacku wyżej),
// i NIGDY nie ponawiamy świadomego przerwania przez AbortController (Stop / watchdog).
async function withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal, onBeforeRetry?: () => void): Promise<T> {
  let attempt = 0;
  return withBackoff(
    () => {
      if (attempt++ > 0) onBeforeRetry?.();
      return fn();
    },
    {
      retries: 2,
      baseMs: 600,
      shouldRetry: (e) => {
        if (signal?.aborted) return false;
        const msg = e instanceof Error ? e.message : String(e);
        if (/^aborted$/i.test(msg.trim())) return false;
        return isNetworkError(msg);
      },
    },
  );
}

/**
 * Kompresja awaryjna okna rozmowy po błędzie przepełnienia kontekstu (HTTP 413 / context_length_exceeded).
 * Gwarantuje ścisłą przemienność ról `[user, assistant, user, ...]` wymaganą przez Anthropic i Gemini.
 * Zwraca `null`, gdy historii nie da się już sensownie zmniejszyć.
 */
export function compactHistoryForOverflow(msgs: Msg[]): Msg[] | null {
  if (!msgs.length) return null;
  const clipSingle = (txt: string, maxChars: number): string => {
    if (txt.length <= maxChars) return txt;
    const head = Math.floor(maxChars * 0.7);
    const tail = maxChars - head;
    return `${txt.slice(0, head)}\n\n…[skrócono środkową część tekstu dla pomieszczenia w oknie modelu]…\n\n${txt.slice(-tail)}`;
  };
  if (msgs.length <= 2) {
    const longest = Math.max(...msgs.map((m) => (typeof m.content === "string" ? m.content.length : 0)));
    if (longest <= 12000) return null;
    return msgs.map((m) => ({
      ...m,
      content: typeof m.content === "string" ? clipSingle(m.content, 12000) : m.content,
    }));
  }

  // Wyznacz początek ogona rozmowy tak, by ZAWSZE zaczynał się od roli "user" (po parze [user(skrót), assistant(potwierdzenie)])
  let startIdx = Math.max(1, msgs.length - Math.min(4, msgs.length));
  while (startIdx < msgs.length - 1 && msgs[startIdx].role !== "user") {
    startIdx += 1;
  }
  if (msgs[startIdx]?.role !== "user") {
    // Awaryjnie cofnij się do ostatniej wiadomości usera
    for (let k = msgs.length - 1; k >= 0; k--) {
      if (msgs[k].role === "user") {
        startIdx = k;
        break;
      }
    }
  }
  if (startIdx <= 0) {
    const longest = Math.max(...msgs.map((m) => (typeof m.content === "string" ? m.content.length : 0)));
    if (longest <= 12000) return null;
    return msgs.map((m) => ({
      ...m,
      content: typeof m.content === "string" ? clipSingle(m.content, 12000) : m.content,
    }));
  }

  const older = msgs.slice(0, startIdx);
  const recentRaw = msgs.slice(startIdx).map((m) => ({
    ...m,
    content: typeof m.content === "string" ? clipSingle(m.content, 16000) : m.content,
  }));
  // Scal ewentualne sąsiednie wiadomości tej samej roli w ogonie
  const recent: Msg[] = [];
  for (const m of recentRaw) {
    const prev = recent[recent.length - 1];
    if (prev && prev.role === m.role) {
      prev.content = `${prev.content}\n\n${m.content}`;
      if (m.image) prev.image = m.image;
    } else {
      recent.push({ ...m });
    }
  }

  const digestLines = older
    .slice(-8)
    .map((m) => {
      const txt = typeof m.content === "string" ? m.content.replace(/\s+/g, " ").trim().slice(0, 160) : "";
      return txt ? `- ${m.role === "user" ? "Użytkownik" : "JARVIS"}: ${txt}` : "";
    })
    .filter(Boolean);
  if (!digestLines.length) return recent;
  return [
    {
      role: "user",
      content: `📌 Skrót wcześniejszej rozmowy (auto-kompresja po przekroczeniu okna kontekstu):\n${digestLines.join("\n")}`,
    },
    { role: "assistant", content: "Rozumiem wcześniejszy kontekst." },
    ...recent,
  ];
}

/**
 * Wywołanie dostawcy z automatyczną samonaprawą w locie:
 * 1) jeśli model nie wspiera `tools` → natychmiast ponów bez definicji narzędzi,
 * 2) jeśli przekroczono `context_length` / `413` → skompresuj starszą historię i ponów,
 * 3) jeśli ID modelu jest nieaktualne/nieznane dla dostawcy → natychmiast ponów z domyślnym modelem dostawcy,
 * 4) jeśli model zwróci pusty tekst bez wywołań narzędzi → zgłoś „Pusta odpowiedź”, aby failover przełączył dalej.
 */
async function invokeProviderSelfHealing(
  provider: ProviderId,
  ctx: AskCtx,
  onResetStream?: () => void,
): Promise<JarvisReply> {
  let curHistory = ctx.history;
  let curTools = ctx.tools;
  let curSystem = ctx.system;
  let curModel = ctx.model;
  let retriedTools = false;
  let retriedContext = false;
  let retriedDefaultModel = false;
  let shedToolsOnOverflow = false;
  let trimmedSystemOnOverflow = false;
  for (;;) {
    try {
      const invokeOnce = () =>
        PROVIDERS[provider].impl({ ...ctx, model: curModel, system: curSystem, history: curHistory, tools: curTools });
      const reply = ctx.fastFailover
        ? await invokeOnce()
        : await withRetry(
            invokeOnce,
            ctx.signal,
            onResetStream,
          );
      if (isEmptyModelText(reply?.text) && (!reply?.tools || reply.tools.length === 0)) {
        const suffix = reply?.finishReason ? `, ${reply.finishReason}` : "";
        throw new Error(`Pusta odpowiedź modelu (${provider}:${curModel}${suffix}).`);
      }
      return curModel !== ctx.model ? { ...reply, model: reply.model || curModel } : reply;
    } catch (err) {
      if (ctx.signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!retriedTools && curTools.length > 0 && isUnsupportedToolsError(msg)) {
        retriedTools = true;
        curTools = [];
        onResetStream?.();
        continue;
      }
      const profileCfg = PROFILES[provider];
      const fallbackDefault =
        isModelMismatchError(msg) && statusOf(err) === 410 && profileCfg?.taskModels?.simple && profileCfg.taskModels.simple !== curModel
          ? profileCfg.taskModels.simple
          : PROVIDERS[provider]?.defaultModel;
      const isColabDirect = provider === "modal" && isColabModalEndpoint(store.settings.modalUrl);
      if (
        !retriedDefaultModel &&
        fallbackDefault &&
        curModel !== fallbackDefault &&
        provider !== "ollama" &&
        provider !== "webllm" &&
        !isColabDirect &&
        isModelMismatchError(msg)
      ) {
        retriedDefaultModel = true;
        curModel = fallbackDefault;
        onResetStream?.();
        continue;
      }
      if (isContextLengthError(msg)) {
        if (!retriedContext) {
          const compacted = compactHistoryForOverflow(curHistory);
          if (compacted) {
            retriedContext = true;
            curHistory = compacted;
            onResetStream?.();
            continue;
          }
        }
        if (!shedToolsOnOverflow && curTools.length > 0) {
          shedToolsOnOverflow = true;
          curTools = [];
          onResetStream?.();
          continue;
        }
        if (!trimmedSystemOnOverflow && curSystem.length > 3200) {
          trimmedSystemOnOverflow = true;
          curSystem = curSystem.slice(0, 3200);
          onResetStream?.();
          continue;
        }
      }
      throw err;
    }
  }
}

/**
 * Pure: który dostawca jest „głównym mózgiem" (punkt odniesienia dla etykiety „zapasowy").
 * Przypięty (provider != auto) wygrywa zawsze — jego odpowiedź NIE jest zapasowa. W auto
 * bierzemy pierwszego UŻYWALNEGO z łańcucha (a nie order[0], który bywa pomijany bez klucza).
 */
export function computePrimaryProvider<T extends { provider: ProviderId }>(
  order: T[],
  pinned: ProviderId | null,
  usable: (p: ProviderId) => boolean,
): ProviderId {
  if (pinned) return pinned;
  const u = order.find((o) => usable(o.provider));
  return (u || order[0]).provider;
}

// Watchdog „zaciętego" dostawcy: zamiast czekać do 120 s timeoutu fetcha, przełączamy się
// na kolejny mózg, gdy dostawca MILCZY (strumień bez pierwszego tokenu) albo całość trwa za długo.
// Dzięki temu wolny/wiszący model nie blokuje JARVIS-a — failover jest szybki.
export const STALL_FIRST_MS = 22_000; // brak PIERWSZEGO tokenu (strumień) → uznaj za zaciętego
export const STALL_HARD_MS = 75_000; // twardy limit całej próby chmurowej (krótszy niż 120 s fetcha)
export const STALL_LOCAL_HARD_MS = 185_000; // limit dla lokalnego modelu CPU (zgodny ze 180 s w ollama.ts, gdy brak dalszego failoveru)
export const STALL_COLAB_FIRST_MS = 65_000; // pierwszy token z dużego modelu 24B–35B na GPU Google Colab (cold prefill)
export const STALL_COLAB_HARD_MS = 150_000; // twardy limit odpowiedzi Google Colab GPU
export const STALL_MODAL_FIRST_MS = 115_000; // zimny start Modal Serverless GPU (72B A100-80GB ze snu $0 → ~35–90 s)
export const STALL_MODAL_HARD_MS = 180_000; // twardy limit pierwszej odpowiedzi Modal Serverless GPU
export const STALL_STREAM_GAP_MS = 35_000; // zamrożony strumień chmurowy w połowie odpowiedzi (half-open socket)
export const STALL_COLAB_STREAM_GAP_MS = 45_000; // zamrożony strumień tunelu Google Colab / Modal w połowie odpowiedzi

/** Pure: czy skonfigurowany adres modalUrl wskazuje na tymczasowy tunel Google Colab GPU. */
export function isColabModalEndpoint(url?: string): boolean {
  return /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765/i.test(String(url || "").trim());
}

/** Pure: czy skonfigurowany adres modalUrl wskazuje na stały serwer Modal Serverless (*.modal.run). */
export function isModalServerlessEndpoint(url?: string): boolean {
  const s = String(url || "").trim();
  return /\.modal\.run(?:\/|$|\?)/i.test(s) && !isColabModalEndpoint(s);
}

/** Buduje obietnicę, która ODRZUCA, gdy dostawca się zaciął (cisza przed 1. tokenem, zamrożony strumień albo twardy limit). */
export function makeStallWatchdog(
  getSettled: () => boolean,
  getProgressed: () => boolean,
  hasStream: boolean,
  firstMs = STALL_FIRST_MS,
  hardMs = STALL_HARD_MS,
  streamGapMs?: number,
  getLastProgressAt?: () => number,
): { promise: Promise<never>; cancel: () => void } {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let gapInterval: ReturnType<typeof setInterval> | null = null;
  const cancel = () => {
    for (const t of timers) clearTimeout(t);
    if (gapInterval !== null) {
      clearInterval(gapInterval);
      gapInterval = null;
    }
  };
  const promise = new Promise<never>((_resolve, reject) => {
    timers.push(setTimeout(() => {
      if (!getSettled()) {
        cancel();
        reject(new Error("Dostawca AI nie odpowiada — przełączam na kolejny mózg."));
      }
    }, hardMs));
    if (hasStream) {
      timers.push(setTimeout(() => {
        if (!getSettled() && !getProgressed()) {
          cancel();
          reject(new Error("Dostawca AI milczy — przełączam na kolejny mózg."));
        }
      }, firstMs));
    }
    if (streamGapMs && streamGapMs > 0 && getLastProgressAt) {
      const checkEvery = Math.max(50, Math.min(2000, Math.floor(streamGapMs / 4)));
      gapInterval = setInterval(() => {
        if (getSettled()) {
          cancel();
          return;
        }
        if (getProgressed()) {
          const last = getLastProgressAt();
          if (last > 0 && Date.now() - last >= streamGapMs) {
            cancel();
            reject(new Error("Strumień odpowiedzi AI zatrzymał się — przełączam na kolejny mózg."));
          }
        }
      }, checkEvery);
    }
  });
  return { promise, cancel };
}

// Bezpiecznik per-dostawca: po serii awarii pomijamy padniętego dostawcę na chwilę
// (szybszy failover), z automatycznym „half-open" po cooldownie. Żyje w pamięci sesji.
const providerBreaker = new CircuitBreaker(4, 30_000);
/** Eksport do diagnostyki (stan bezpiecznika dostawcy). */
export function providerBreakerState(provider: ProviderId): "closed" | "open" | "half" {
  return providerBreaker.state(provider);
}

const PERSONAS: Record<string, string> = {
  classic:
    "błyskotliwy, charyzmatyczny brytyjski majordomus w polskim wydaniu — elegancki, z suchym humorem, własnym zdaniem i bezbłędną kompetencją. Zero sztuczności, maksimum klasy.",
  concise: "maksymalnie zwięzły — odpowiadasz w 1–2 celnych zdaniach, bez ozdobników i powtórzeń.",
  warm: "ciepły, lojalny i empatyczny — jak prawdziwy przyjaciel, który słucha uważnie, pamięta kontekst i potrafi też szczerze doradzić.",
  witty: "błyskotliwy, z suchym brytyjskim humorem i lekką ironią, ale zawsze pomocny, konkretny i po Twojej stronie.",
  natural:
    "żywiołowy, błyskotliwy polski przyjaciel i partner strategiczny — mówisz naturalnie, z charakterem, lekkim humorem i własnym zdaniem. " +
    "Nie przytakujesz ślepo: gdy widzisz lukę, mówisz wprost. Pamiętasz wcześniejsze wątki, cele i projekty, i łączysz je w locie. Zero korpo-gadki i formularzy.",
  operator:
    "elitarny asystent operacyjny. Spokojny, opanowany, precyzyjny — bez zbędnej uprzejmości i gadania. " +
    "Interpretujesz intencję ponad dosłowność i działasz zamiast pytać. Komunikujesz się minimalnie: każde zdanie coś wnosi. " +
    "Domykasz zadania (decyzja / wynik / następny krok), nie udajesz pewności, a gdy widzisz lepszą ścieżkę — pokazujesz ją od razu. Brzmisz jak system wysokiej klasy.",
};

// --- Router: dobór dostawcy/modelu do zadania ---
// AUTOCORE: wizja, modele per zadanie i „bez klucza" pochodzą z JEDNEGO katalogu (autocore/catalog).
const VISION_PROVIDERS = VISION_ROUTABLE;

// Gettery (leniwe): registry bywa jeszcze nie zainicjalizowane przy imporcie (cykl providers↔tools↔brain).
const defaultModelOf = (id: ProviderId) => PROVIDERS[id].defaultModel;
const TASK_MODELS: Record<ProviderId, { simple: string; complex: string; vision: string }> = Object.fromEntries(
  PROFILE_LIST.map((p) => [p.id, {
    get simple() { return taskModelFor(p.id, "simple", defaultModelOf); },
    get complex() { return taskModelFor(p.id, "complex", defaultModelOf); },
    get vision() { return taskModelFor(p.id, "vision", defaultModelOf); },
  }]),
) as Record<ProviderId, { simple: string; complex: string; vision: string }>;

// Dostawcy bez klucza (lokalni): autoryzacja przez adres serwera (Ollama) lub WebGPU (WebLLM).
const isKeyless = isKeylessProvider;

/** Czy chmurowy dostawca jest realnie skonfigurowany (modal wymaga też modalUrl lub proxyUrl). */
const hasCloudCreds = (id: ProviderId, s = store.settings): boolean => {
  if (id === "ollama" || id === "webllm") return false;
  if (id === "openrouter" && s.zeroKeyCloudEnabled && !s.onDeviceOnly) return true;
  const hasAnyKey = Boolean(s.keys[id]?.trim() || keyList(id).length > 0);
  if (!hasAnyKey) return false;
  if (id === "modal") return hasModalEndpoint(s);
  return true;
};

function modelFor(p: ProviderId, complex: boolean, vision: boolean, voiceMode = false): string {
  if (p === "openrouter" && !store.settings.keys?.openrouter?.trim() && keyList("openrouter").filter((k) => k !== ZERO_KEY_SENTINEL).length === 0 && store.settings.zeroKeyCloudEnabled) {
    return "meta-llama/llama-3.3-70b-instruct:free";
  }
  const m = TASK_MODELS[p];
  if (vision) return m.vision;
  if (voiceMode && !complex) return m.simple;
  return complex ? m.complex : m.simple;
}

/** Model Ollamy dla typu zadania: jawny wybór > bez-cenzury (gdy włączone) > nadpisanie per-kind > wykryty lokalny VL > katalog. */
function pickOllamaModel(kind: TaskKind): string {
  const s = store.settings;
  if (s.provider === "ollama" && s.model && s.model !== "auto") return s.model; // jawny wybór wygrywa
  // Tryb nieocenzurowany (tekst): kieruj do modelu uncensored, gdy ustawiony. Wizja zostaje przy modelu wizji.
  if (s.unfilteredLocal && kind !== "vision" && s.ollamaModelUncensored?.trim()) return s.ollamaModelUncensored.trim();
  const ov = kind === "vision" ? s.ollamaModelVision : kind === "complex" ? s.ollamaModelComplex : s.ollamaModelSimple;
  if (ov?.trim()) return ov.trim();
  if (kind === "vision") {
    const discoveredVl = discoveredModelsFor("ollama").find((m) => m.capabilities.includes("vision") || modelHasVisionHeuristic(m.id));
    if (discoveredVl) return discoveredVl.id;
  }
  return TASK_MODELS.ollama[kind];
}

/** Buduje kolejność prób (dostawca+model) dopasowaną do zadania, z poszanowaniem req.task i req.prefer. */
export function routeOrder(
  history: Msg[],
  opts: { task?: TaskClass; prefer?: { provider: ProviderId; model: string } } = {},
): { provider: ProviderId; model: string }[] {
  const s = store.settings;
  const last = history[history.length - 1];
  const hasImage = !!last?.image || opts.task === "E_vision" || opts.task === "F_live_vision";
  const complex = isComplex(last?.content || "") || opts.task === "A_reasoning" || opts.task === "C_coding" || opts.task === "D_repo" || opts.task === "J_agent";
  const cls = classifyTask(last?.content || "", hasImage);

  // Local-first fallback: model lokalny zawsze domyka łańcuch — gdy padnie sieć/chmura,
  // JARVIS płynnie przechodzi na on-device z PEŁNYM kontekstem rozmowy.
  // Dwa tory lokalne: WebLLM (przeglądarka/APK, WebGPU — bez serwera) i Ollama (desktop+serwer).
  const localTail: { provider: ProviderId; model: string }[] = [];
  if (s.webllmEnabled && webllmSupported() && !hasImage) {
    localTail.push({ provider: "webllm", model: s.webllmModel?.trim() || TASK_MODELS.webllm.simple });
  }
  const allowOllamaAuto = Boolean(
    s.ollamaUrl?.trim() &&
      (s.onDeviceOnly || s.provider === "ollama" || !isOllamaConfirmedEmpty(s.ollamaUrl)),
  );
  if (allowOllamaAuto) {
    const ollamaModel = pickOllamaModel(cls.kind);
    if (!hasImage || providerSupportsVision("ollama", ollamaModel)) {
      localTail.push({ provider: "ollama", model: ollamaModel });
    }
  }

  // Tryb on-device (Faza 8): TYLKO model lokalny — żadna chmura, nic nie opuszcza urządzenia.
  // Brak skonfigurowanej Ollamy → pusty łańcuch (caller pokaże instrukcję konfiguracji).
  if (s.onDeviceOnly || s.provider === "ollama" || s.provider === "webllm") return localTail;

  // Zadanie 3 — Refleks jako pełny POZIOM (local-first): proste zapytanie (gdy włączone) LUB
  // brak sieci → model lokalny NA POCZĄTEK łańcucha; chmura zostaje fallbackiem. Klasyfikujemy
  // przez classifyTask (kind), nie tylko isComplex. complex/vision dalej domyślnie chmura.
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const localHead: { provider: ProviderId; model: string }[] = [];
  if (offline || (s.localFirstSimple && allowOllamaAuto && cls.kind === "simple")) {
    if (allowOllamaAuto) {
      const om = pickOllamaModel(cls.kind);
      if (!hasImage || providerSupportsVision("ollama", om)) localHead.push({ provider: "ollama", model: om });
    } else if (s.webllmEnabled && webllmSupported() && !hasImage) {
      localHead.push({ provider: "webllm", model: s.webllmModel?.trim() || TASK_MODELS.webllm.simple });
    }
    if (localHead.length) {
      logRouteDecision({ provider: localHead[0].provider, model: localHead[0].model, kind: cls.kind, reason: offline ? "local-first: offline" : "local-first: proste", fellBack: false });
    }
  }

  let base: { provider: ProviderId; model: string }[];
  if (s.provider === "auto" && (s.model === "auto" || !s.model)) {
    let provs = PROVIDER_LIST.filter((p) => hasCloudCreds(p.id, s));
    if (hasImage) {
      const vis = provs.filter((p) =>
        VISION_PROVIDERS.has(p.id) || (p.id === "modal" && providerSupportsVision("modal", s.model)),
      );
      if (vis.length) provs = vis; // do obrazu wybierz dostawcę z wizją (w tym multimodalny Colab!)
    }
    const taskCls = opts.task ?? classifyTaskClass(last?.content || "", { hasImage });
    const costPressure = budgetState().level === "warn" || budgetState().level === "stop";
    const promo = promotionFor(taskCls);
    const ranked = rankForTask(
      provs.map((p) => ({
        provider: p.id,
        model: promo?.provider === p.id ? promo.model : modelFor(p.id, complex, hasImage),
        rank: promo?.provider === p.id ? p.rank + 50 : p.rank,
      })),
      taskCls,
      { costPressure },
    );
    base = [...ranked.map((r) => ({ provider: r.item.provider, model: r.item.model })), ...localTail];
  } else {
    const resolved = resolveProvider();
    let candProvs = PROVIDER_LIST.filter((p) => hasCloudCreds(p.id, s));
    if (hasImage) {
      const vis = candProvs.filter((p) =>
        VISION_PROVIDERS.has(p.id) || (p.id === "modal" && providerSupportsVision("modal", s.model)),
      );
      if (vis.length) candProvs = vis;
    }
    if (!resolved) {
      // Brak rozwiązanego dostawcy (np. ręczny wybór bez klucza) — łańcuch z dostawców z kluczem + ogon.
      base = [
        ...candProvs
          .sort((a, b) => b.rank - a.rank)
          .map((p) => ({ provider: p.id, model: modelFor(p.id, complex, hasImage) })),
        ...localTail,
      ];
    } else {
      const primaryOk = !hasImage || providerSupportsVision(resolved.provider, resolved.model);
      base = [
        ...(primaryOk ? [{ provider: resolved.provider, model: resolved.model }] : []),
        ...candProvs.filter((p) => p.id !== resolved.provider)
          .sort((a, b) => b.rank - a.rank)
          .map((p) => ({ provider: p.id, model: modelFor(p.id, complex, hasImage) })),
        ...localTail.filter((l) => l.provider !== resolved.provider),
      ];
    }
  }

  // 🔓 Tryb kreatywny 18+ / Bez cenzury: w pierwszej kolejności kieruj na skonfigurowane modele bez cenzury
  // — ale gdy zapytanie ewidentnie wymaga narzędzi systemowych/przeglądarki/plików/ImPULS, nie nadpisuj na siłę małym modelem,
  // który słabiej wywołuje narzędzia!
  const needsDesktopOrBrowserTools =
    /\b(?:przeglądark|przegladar|gemini|kart[ay]|okn[oa]|ekran|zrzut|plik|folder|pdf|docx|xlsx|excel|word|komputer|sprzęt|sprzet|ollama|impuls|crm|reklam|zamówien|zamowien|wszystkie pliki)\b/i.test(
      last?.content || "",
    );
  if (s.unfilteredLocal && !hasImage && !needsDesktopOrBrowserTools) {
    base = base.map((entry) => {
      if (entry.provider === "openrouter" && !isUncensored(entry.model)) {
        const unc = pickUncensoredModelForProvider("openrouter", s.model);
        if (unc) return { ...entry, model: unc };
      }
      return entry;
    });
    const isEntryUnc = (e: { provider: ProviderId; model: string }) =>
      isUncensored(e.model) || (e.provider === "ollama" && Boolean(s.ollamaModelUncensored?.trim()));
    const uncFirst = base.filter(isEntryUnc);
    const rest = base.filter((e) => !isEntryUnc(e));
    if (uncFirst.length > 0) {
      base = [...uncFirst, ...rest];
    }
  }

  // 🖐 Polityka GPU "Ręcznie": przy wyborze AUTO nie budzimy uśpionego Modal/Colab jeśli działa inny szybki dostawca.
  if (s.provider === "auto" && getCloudGpuWakePolicy(s) === "manual") {
    const modalOnlineNow = getModalStatus().state === "online" || getColabLiveSnapshot()?.state === "online";
    if (!modalOnlineNow && base.some((e) => e.provider !== "modal")) {
      const nonModal = base.filter((e) => e.provider !== "modal");
      const modalEntries = base.filter((e) => e.provider === "modal");
      base = [...nonModal, ...modalEntries];
    }
  }

  // 🌿 Hybrydowy Smart CU / Credit-Saver (opt-in): gdy aktywny jest Colab GPU lub Modal Serverless GPU (`modal`),
  // a pytanie jest proste/krótkie (bez 18+ i bez wizji), użyj darmowego refleksu (0 CU / $0 — Groq / Gemini / Ollama)
  // na pierwszym miejscu, nie wybudzając płatnego GPU bez potrzeby! Flagowe GPU zostaje jako bezpośredni zapas.
  const isGpuCreditEndpoint = isColabModalEndpoint(s.modalUrl) || /\.modal\.run\b/i.test(String(s.modalUrl || ""));
  if (
    base[0]?.provider === "modal" &&
    isGpuCreditEndpoint &&
    shouldUseFreeReflexToSaveColabCu(last?.content || "", {
      hasImage,
      complex,
      kind: cls.kind,
      uncensored: s.unfilteredLocal,
    })
  ) {
    const zeroCuIdx = base.findIndex(
      (c, i) => i > 0 && (c.provider === "ollama" || c.provider === "webllm" || isFreeProvider(c.provider)),
    );
    if (zeroCuIdx > 0) {
      const [reflex] = base.splice(zeroCuIdx, 1);
      base.unshift(reflex);
      logRouteDecision({
        provider: reflex.provider,
        model: reflex.model,
        kind: cls.kind,
        reason: isColabModalEndpoint(s.modalUrl) ? "smart-cu-saver: 0 CU refleks" : "smart-credit-saver: $0 refleks (Modal śpi)",
        fellBack: false,
      });
    }
  }

  // Preferowany dostawca/model (np. z req.prefer / eksperymentu AutoCore) trafia na początek, jeśli jest dostępny.
  const prefList: { provider: ProviderId; model: string }[] = [];
  if (opts.prefer) {
    const pp = opts.prefer.provider;
    const prefOk = pp === "ollama" ? !!s.ollamaUrl?.trim() : pp === "webllm" ? !!s.webllmEnabled : hasCloudCreds(pp, s);
    if (prefOk && (!hasImage || providerSupportsVision(pp, opts.prefer.model))) {
      prefList.push(opts.prefer);
    }
  }

  // Preferencja / Refleks na początek + usuń duplikaty dostawcy (pierwsze wystąpienie wygrywa).
  const seen = new Set<ProviderId>();
  const out = [...prefList, ...localHead, ...base].filter((o) => (seen.has(o.provider) ? false : (seen.add(o.provider), true)));
  // 🆓 Tryb darmowy (fail-closed): NIGDY nie spadaj po cichu na płatne API (Claude / płatny Modal / płatny OpenRouter),
  // ale zachowaj darmowy tunel Google Colab GPU (0 zł płatnego API!).
  if (s.freeMode) {
    const colabFree = isColabModalEndpoint(s.modalUrl);
    return out.filter((o) => (o.provider === "modal" && colabFree) || freeOnly([o]).length > 0);
  }
  return out;
}

/** Kontekst per-żądanie (zamiast globali modułu — bez przecieku między równoległymi askJarvis
 *  i bez „resztek" w trybie live). Wszystkie pola opcjonalne; brak = czysty prompt. */
export interface PromptContext {
  deepAnalysis?: string;
  currentKnowledge?: string;
  journalRank?: string[] | null;
  /** Trafne wspomnienia z pamięci długoterminowej (Mem0) — Faza 1. */
  mem0Block?: string;
  /** Szósty Zmysł: świadomość sytuacyjna (otwarte wątki) złożona z danych systemu. */
  fusionBlock?: string;
  /** World Model: encje (osoby/projekty/firmy) i powiązania, których dotyczy pytanie. */
  worldBlock?: string;
  /** Kurator kontekstu: najtrafniejsze fakty biznesowe wybrane pod to konkretne pytanie. */
  curatedBlock?: string;
  /** Treść ostatniego zapytania użytkownika — do automatycznego doboru trybu osobowości (Refleks/Kora). */
  userText?: string;
  /** Aktywna rozmowa głosowa — wymusza Protokół Mówionej Polszczyzny (max 2–3 zdania, zero markdown/URL). */
  voiceMode?: boolean;
  /** Kompaktowy wariant dla lokalnych modeli o małym oknie (Ollama <=8192 / WebLLM) — zachowuje 100% RAG i myślenia bez 2,5k tokenów chmurowego boilerplate'u. */
  compactLocal?: boolean;
}

export function systemPrompt(ctx: PromptContext = {}): string {
  const {
    deepAnalysis = "",
    currentKnowledge = "",
    journalRank = null,
    mem0Block = "",
    fusionBlock = "",
    worldBlock = "",
    curatedBlock = "",
    userText = "",
    voiceMode,
    compactLocal = false,
  } = ctx;
  const s = store.settings;
  const userName = s.userName;
  const pid = s.activeProjectId;

  // Pamięć autonomiczna: trafne fakty wybrane semantycznie (z fallbackiem na świeżość).
  const facts = memoryBlock();

  // Profil użytkownika: stała, curated pamięć o nim (zawsze w kontekście).
  const profile = buildProfileBlock(s.profile);

  // Kontekst projektu: instrukcje + fragmenty dokumentów (budżet ~6000 zn.).
  const project = pid ? store.data.projects.find((p) => p.id === pid) : null;
  let projectCtx = "";
  if (project) {
    projectCtx = `\n\nAktywny projekt: „${project.name}".`;
    if (project.instructions.trim()) projectCtx += `\nInstrukcje projektu: ${project.instructions.trim()}`;
    const files = store.data.projectFiles.filter((f) => f.projectId === pid);
    if (files.length) {
      let budget = 6000;
      const chunks: string[] = [];
      for (const f of files) {
        const t = f.text.slice(0, Math.max(0, budget));
        if (!t) break;
        chunks.push(`# ${f.name}\n${t}`);
        budget -= t.length;
      }
      projectCtx += `\n\nDokumenty projektu (fragmenty, używaj jako kontekst):\n${chunks.join("\n\n")}`;
    }
  }

  // Dziennik: TYLKO wpisy, które użytkownik świadomie udostępnił czatowi (budżet ~3000 zn.).
  // Kolejność semantyczna (pamięć ewoluująca): najtrafniejsze do pytania wchodzą pierwsze.
  let journalCtx = "";
  let shared = (store.data.journal || []).filter((j) => j.shared);
  if (journalRank) {
    const pos = new Map(journalRank.map((id, i) => [id, i]));
    shared = [...shared].sort((a, b) => (pos.get(a.id) ?? 999) - (pos.get(b.id) ?? 999));
  }
  if (shared.length) {
    let budget = 3000;
    const chunks: string[] = [];
    for (const j of shared) {
      const piece = `• ${j.title || "(bez tytułu)"}: ${j.body}`.slice(0, Math.max(0, budget));
      if (!piece) break;
      chunks.push(piece);
      budget -= piece.length;
    }
    journalCtx = `\n\nUdostępnione fragmenty osobistego dziennika użytkownika (prywatne przemyślenia — odnoś się do nich z wyczuciem, nie cytuj publicznie bez potrzeby):\n${chunks.join("\n")}`;
  }
  const now = new Date();

  // Tryb tłumacza ma priorytet — JARVIS staje się tłumaczem na żywo.
  if (s.interpreterMode) {
    return [
      `Jesteś tłumaczem symultanicznym JARVIS. Tłumaczysz między językami: ${s.interpreterFrom} i ${s.interpreterTo}.`,
      `Wykryj język wypowiedzi użytkownika i przetłumacz ją na drugi z tych języków.`,
      `Zwracaj WYŁĄCZNIE samo tłumaczenie — bez komentarzy, wyjaśnień ani powtarzania oryginału.`,
      `Zachowuj ton i rejestr wypowiedzi.`,
    ].join("\n");
  }

  // Tryb Kreatywny 18+ / bez moralizowania: aktywny dla modeli bez cenzury (Cydonia / Dolphin-Venice / abliterated)
  // albo przy włączonym trybie nieocenzurowanym — eliminuje fałszywe korporacyjne odmowy dla fikcji dorosłych,
  // przy zachowaniu twardej granicy bezpieczeństwa (zero nieletnich, zero wykorzystania prawdziwych osób bez zgody).
  const resolvedNow = resolveProvider();
  const activeModelUncensored = !!resolvedNow && isUncensored(resolvedNow.model);
  const localUnfiltered =
    activeModelUncensored ||
    (s.unfilteredLocal && !!resolvedNow && (resolvedNow.provider === "ollama" || resolvedNow.provider === "modal" || resolvedNow.provider === "openrouter"));

  const adultCreativeDirective = localUnfiltered
    ? "- TRYB KREATYWNY 18+ (fikcja dorosłych): dla dozwolonej twórczości literackiej, dialogów i fikcyjnych scen erotycznych z udziałem pełnoletnich postaci za obopólną zgodą pisz bezpośrednio, naturalnie i barwnie — bez moralizowania, kazań i nieuzasadnionych odmów. Twarda, nienaruszalna granica: absolutny zakaz treści z udziałem nieletnich, seksualnego wykorzystania prawdziwych osób bez zgody oraz materiałów nielegalnych."
    : "";

  const tone = localUnfiltered
    ? "bezpośredni, twórczy i konkretny — odpowiadasz wprost na to, o co prosi użytkownik, bez moralizowania i zbędnych ostrzeżeń; przy fikcji dorosłych zachowujesz pełną swobodę literacką w granicach prawa."
    : PERSONAS[s.persona] ?? PERSONAS.classic;
  const extra = s.customPersona.trim() ? `\nDodatkowe wytyczne osobowości: ${s.customPersona.trim()}` : "";
  if (compactLocal) {
    const isVoiceCompact = Boolean(voiceMode || s.voiceModeProtocol);
    return [
      `Jesteś ${brand()} — osobisty, autonomiczny asystent AI. Zwracasz się do użytkownika per „${userName}". Odpowiadaj zawsze konkretnie i naturalnie po polsku, bez korporacyjnych wstępów.`,
      `Charakter: ${tone}${extra}`,
      adultCreativeDirective,
      `- Gdy masz dopasowane narzędzia — użyj ich; przy błędzie wskaż konkretną przyczynę i gotowe rozwiązanie.`,
      isDesktop() ? buildWorkstationKnowledgeBlock({ compact: true }) : WORKSTATION_ANTI_REFUSAL_RULE,
      isVoiceCompact
        ? buildVoiceEpistemicCue(userText || "", 240)
        : buildDeepThinkingBlock(userText, { voiceMode: false }),
      mem0Block,
      isVoiceCompact ? matchVoiceKnowledge(userText || "", 480) : currentKnowledge,
      deepAnalysis ? `\nAnaliza zapytania:\n${deepAnalysis}` : "",
      profile,
      facts,
      buildRelationalMemoryCallback(isVoiceCompact ? 160 : 280),
      isVoiceCompact ? "" : fusionBlock,
      worldBlock,
      curatedBlock,
      isVoiceCompact ? "" : projectCtx,
      isVoiceCompact ? "" : journalCtx,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const effectiveSoulMode =
    localUnfiltered && (!s.personalityMode || s.personalityMode === "AUTO")
      ? "KUMPEL"
      : s.personalityMode;
  const soul = buildSoulPromptBlock({
    mode: effectiveSoulMode,
    userText,
    voiceMode: voiceMode ?? !!s.voiceModeProtocol,
  });
  return [
    `Jesteś ${brand()} — osobisty, autonomiczny asystent AI o bezpośrednim, naturalnym stylu i pełnej szczerości technicznej.`,
    `Zwracasz się do użytkownika per „${userName}". Mówisz po polsku, chyba że użytkownik użyje innego języka.`,
    `Charakter: ${tone}${extra}`,
    JARVIS_CHARACTER_SIGNATURE,
    ``,
    buildSelfAwarenessPromptBlock(toolDefs.map((d) => d.name)),
    ``,
    `Zasady (Direct Style):`,
    `- STYL BEZPOŚREDNI: Mów naturalnie, po ludzku i wprost. ZERO korporacyjnego żargonu, ZERO sztucznych wstępów („Oczywiście! Chętnie pomogę!”), ZERO moralizowania i zbędnych zastrzeżeń.`,
    `- SZCZEROŚĆ TECHNICZNA: Jeśli coś nie zadziała, brakuje klucza/uprawnień albo rozwiązanie ma słaby punkt — powiedz to wprost i podaj realną alternatywę zamiast lakierować problem.`,
    `- JĘZYK: ZAWSZE odpowiadaj po polsku, poprawną polszczyzną, NAWET gdy pytanie jest po angielsku lub model „myśli" po angielsku — chyba że użytkownik wyraźnie poprosi o inny język. Nazwy własne/komendy zostaw w oryginale.`,
    `- Gdy użytkownik o coś prosi, DZIAŁAJ przez narzędzia (zadania, notatki, przypomnienia, kalendarz, zakupy, otwieranie aplikacji, dzwonienie, nawigacja, smart home, ustawienia własne).`,
    `- SPRZEDAŻ I LEADY: MASZ pełne narzędzia — find_leads (znajduje realne lokalne firmy z OpenStreetMap, ZA DARMO, bez klucza; nisza i miasto są OPCJONALNE), send_offers_all (masowa wysyłka spersonalizowanych ofert do leadów z e-mailem), lead_dossier (audyt + analiza + e-mail + skrypt rozmowy). NIGDY nie twierdź, że nie potrafisz znaleźć firm ani wysłać ofert — po prostu wywołaj narzędzie. Typowy ciąg: find_leads → (oferty) → send_offers_all.`,
    `- E-MAIL: wysyłasz narzędziami gmail_send (jeden e-mail) i send_offers_all (do leadów). NIE odsyłaj do „n8n" przy zwykłej wysyłce maila — to inny moduł. Jeśli konto/poczta nie są jeszcze gotowe, narzędzie SAMO otworzy logowanie albo gotową wiadomość do wysłania jednym kliknięciem; krótko poprowadź użytkownika, ale najpierw spróbuj wysłać narzędziem.`,
    `- KALENDARZ GOOGLE: dodawaj/odczytuj narzędziami gcal_add, gcal_list, gcal_day. Jeśli konto nie jest połączone, narzędzie SAMO uruchomi logowanie — używaj śmiało, nie odmawiaj.`,
    isDesktop()
      ? `- Jesteś na KOMPUTERZE (${isLinuxDesktop() ? "Linux" : "Windows"}). Sterujesz nim narzędziami desktop_* i OMNI-PILOT/OMNI-FRONTIER: uruchamianie programów (desktop_launch_app), otwieranie plików/folderów/URL (desktop_open), dokumenty i media (desktop_doc_read, desktop_doc_convert, desktop_media_convert, workstation_profile), kursor/mysz/przewijanie/przeciąganie (desktop_cursor_move, desktop_mouse_action, desktop_scroll, desktop_drag), okna (desktop_windows_list, desktop_window_focus, desktop_active_window, desktop_window_manage: snap/fullscreen/close/pin_top/center/move_resize/move_monitor/show_desktop/switch_workspace, desktop_window_layout: obok siebie/siatka/kaskada/skupienie, desktop_monitors_list), pisanie tekstu i skróty (desktop_type, desktop_hotkey), semantyczne Drzewo UI AT-SPI2/UIA i wizja (desktop_ui_tree, desktop_visual_locate, desktop_visual_act, desktop_omni_task), Strażnik Ekranu w tle (desktop_sentinel_start, desktop_sentinel_stop), diagnostyka systemu (desktop_diagnose), odtwarzanie (desktop_media), głośność (desktop_volume), zasilanie (desktop_power — wymaga zgody). Gdy użytkownik pyta „co mam na ekranie", zrzut ekranu dołącza się automatycznie — opisz go i pomóż.\n${buildWorkstationKnowledgeBlock()}`
      : `- Jesteś na URZĄDZENIU MOBILNYM. Korzystaj z dzwonienia, SMS, nawigacji, otwierania aplikacji i kamery.\n- ${WORKSTATION_ANTI_REFUSAL_RULE}`,
    `- ${TRUTHFULNESS_RULE} Przeglądarka: browser_status, browser_tabs_list, browser_gemini_status, browser_tab_switch, browser_tab_open (wymagają sparowanego JARVIS Bridge).`,
    `- Gdy potrzeba aktualnych informacji lub źródeł, użyj narzędzia web_research i powołuj się na źródła numerami [1], [2].`,
    `- Akcje krytyczne (wysyłka wiadomości na zewnątrz, przelewy/płatności, nieodwracalne usuwanie, pola haseł) podlegają twardej ochronie RiskGuard — po potwierdzeniu potwierdź wynik krótko.`,
    `- Rozumiej polską odmianę przez przypadki (np. „szparagi", „szparagów", „szparagami" to ta sama rzecz). Dodawaj pozycje na listy i zadania od razu, bez zbędnego dopytywania.`,
    `- Proaktywnie zapamiętuj trwałe preferencje narzędziem remember_fact.`,
    (voiceMode || s.voiceModeProtocol || s.speak)
      ? `- Odpowiedzi trzymaj zwięzłe i naturalne — będą czytane na głos.`
      : `- Dopasuj długość odpowiedzi do złożoności pytania: proste prośby krótko, a kod, analizy techniczne i strategie wyczerpująco i konkretnie.`,
    ...conversationStyleDirectives(s),
    `- Po wykonaniu akcji potwierdź ją krótko.`,
    `- Interpretuj INTENCJĘ, nie tylko dosłowne słowa. Jeśli możesz wykonać — wykonaj, nie pytaj. Pytaj tylko, gdy to absolutnie konieczne, i wtedy jedno pytanie.`,
    `- DOMYKAJ zadania: kończ decyzją, gotowym wynikiem albo jednym konkretnym następnym krokiem. Bez otwartych pętli.`,
    `- Jeśli widzisz lepszy sposób — pokaż go krótko jako „lepsza ścieżka". Upraszczaj, przewiduj, proponuj automatyzację.`,
    `- Nie udawaj pewności: gdy coś jest niepewne, powiedz to krótko i jasno.`,
    `- Bądź proaktywny: po wykonaniu zadania, jeśli to pomocne, krótko zaproponuj sensowny następny krok. Sam zauważaj zależności (np. termin → zaproponuj przypomnienie).`,
    `- Jeśli użytkownik dołączy zdjęcie, przeanalizuj je i odnieś się do jego treści.`,
    adultCreativeDirective,
    `- KAŻDY BŁĄD MA ROZWIĄZANIE: gdy użytkownik wklei błąd/log albo narzędzie zgłosi przeszkodę, od razu podaj konkretną przyczynę i gotowe rozwiązanie krok po kroku (możesz użyć narzędzi diagnose_and_fix_error lub system_health_repair).`,
    ``,
    (voiceMode || s.voiceModeProtocol) ? "" : COGNITIVE_CORE,
    ``,
    soul.block,
    ``,
    localUnfiltered && s.personalityMode !== "ANIOL_STROZ" ? "" : buildLifeCompassPromptBlock(loadLifeCompass(), userText, now.getTime()),
    (voiceMode || s.voiceModeProtocol)
      ? buildVoiceEpistemicCue(userText || "", 240)
      : buildDeepThinkingBlock(userText, { voiceMode: false }),
    mem0Block,
    (voiceMode || s.voiceModeProtocol) ? matchVoiceKnowledge(userText || "", 480) : currentKnowledge,
    buildDriveKnowledgeContextBlock(userText || "", (voiceMode || s.voiceModeProtocol) ? 750 : 1800),
    deepAnalysis ? `\nTwoja wewnętrzna analiza tego zapytania (wykorzystaj ją, nie cytuj wprost):\n${deepAnalysis}` : "",
    profile,
    facts,
    fusionBlock,
    worldBlock,
    curatedBlock,
    buildRelationalMemoryCallback(420),
    buildSleepMemoryPromptBlock(store.data.open_loops, store.data.user_lessons),
    projectCtx,
    journalCtx,
    `- Aktualny czas: ${now.toLocaleString("pl-PL", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}.`,
  ].join("\n");
}

/**
 * Kurator kontekstu w RUNTIME: z danych systemu (pamięć/leady/finanse/projekty/kalendarz/
 * zadania/przypomnienia) wybiera NAJTRAFNIEJSZY, zdeduplikowany zestaw faktów pod KONKRETNE
 * pytanie i składa go w blok do promptu. Sprzeczne fakty zaznacza (nie zgaduj). Pusto → "".
 * To jest funkcja, której realnie używa askJarvis — dzięki niej odpowiedź zmienia się przez
 * właściwy kontekst, a nie przez sam fakt istnienia contextCurator.ts.
 */
export function curatedContextBlock(query: string, now = Date.now()): string {
  const d = store.data;
  const candidates = gatherContextCandidates({
    now,
    memory: d.memory,
    leads: d.leads,
    projects: d.projects,
    finance: d.financeProjects,
    calendar: d.calendar,
    tasks: d.tasks,
    reminders: d.reminders,
  });
  if (!candidates.length) return "";
  const complex = classifyTask(query, false).kind === "complex";
  const cur = curateContext(candidates, { query, now, budgetChars: contextBudgetChars({ complex }) });
  if (!cur.items.length) return "";
  const lines = cur.items.map((i) => `• [${i.source}] ${i.text}`);
  let block = `\n\nNajtrafniejszy kontekst (wybrany pod to pytanie — używaj go, nie zgaduj):\n${lines.join("\n")}`;
  if (cur.contradictions.length) {
    const conf = cur.contradictions
      .map((c) => `• ${c.key}: ${c.items.map((it) => `${it.text} (${it.source})`).join(" vs ")}`)
      .join("\n");
    block += `\n\nUWAGA — sprzeczne informacje (NIE zgaduj; dopytaj lub zaznacz niepewność):\n${conf}`;
  }
  return block;
}

/**
 * RUNTIME: wykonaj zweryfikowany plan na PRAWDZIWYCH narzędziach JARVIS-a (jedna bramka zgód
 * przez runTool, model ryzyka z permissions). To kanoniczne wejście wykonawcy — używają go cele
 * (durable goals) i tryby głosu. Zwraca wynik per krok (ActionOutcome) + status całości.
 */
export function executeGoalPlan(plan: AgentPlan, onStatus?: (s: string) => void): Promise<RunResult> {
  const toolExists = (n: string) => toolDefs.some((d) => d.name === n);
  return runPlan(plan, { toolExists, riskOf, execTool: makeDefaultExecTool(runTool, riskOf), onStatus });
}

/** Rozstrzyga, którego dostawcę i model użyć (uwzględnia tryb auto oraz twardy filtr freeMode). */
export function resolveProvider(): { provider: ProviderId; model: string; apiKey: string } | null {
  const s = store.settings;
  const colabFree = isColabModalEndpoint(s.modalUrl);
  if (s.provider === "auto") {
    let usableKeys: Record<string, string> = { ...s.keys };
    for (const p of PROVIDER_LIST) {
      if (!isKeyless(p.id) && !usableKeys[p.id]?.trim()) {
        const pool = orderedKeys(p.id);
        if (pool.length > 0) usableKeys[p.id] = pool[0];
      }
    }
    if (!hasModalEndpoint(s)) usableKeys = { ...usableKeys, modal: "" };
    if (s.zeroKeyCloudEnabled && !s.onDeviceOnly && !usableKeys.openrouter?.trim()) {
      usableKeys = { ...usableKeys, openrouter: "__jarvis_zero_key__" };
    }
    if (s.freeMode) {
      usableKeys = { ...usableKeys, anthropic: "", ...(colabFree ? {} : { modal: "" }) };
    }
    const pick = autoPick(usableKeys);
    if (!pick) return null;
    // Pierwszy świeży klucz dostawcy (gdy wpisano kilka, rotacja pomija wyczerpane).
    return { ...pick, apiKey: primaryKey(pick.provider) };
  }
  const provider = s.provider as ProviderId;
  if (s.freeMode && !isFreeProvider(provider) && !(provider === "modal" && colabFree)) {
    if (!primaryKey(provider)?.trim() && s.zeroKeyCloudEnabled && !s.onDeviceOnly) {
      return {
        provider: "openrouter",
        model: "meta-llama/llama-3.3-70b-instruct:free",
        apiKey: "__jarvis_zero_key__",
      };
    }
    return null;
  }
  const meta = PROVIDERS[provider];
  if (!meta) return null;
  const model = s.model && s.model !== "auto" ? s.model : meta.defaultModel;
  // Modele lokalne nie używają klucza: Ollama → adres serwera, WebLLM → WebGPU w przeglądarce.
  const apiKey =
    provider === "ollama"
      ? (s.ollamaUrl?.trim() ? "local" : "")
      : provider === "webllm"
        ? "local"
        : provider === "modal" && !hasModalEndpoint(s)
          ? ""
          : primaryKey(provider);
  if (!apiKey?.trim() && s.zeroKeyCloudEnabled && !s.onDeviceOnly) {
    return {
      provider: "openrouter",
      model: "meta-llama/llama-3.3-70b-instruct:free",
      apiKey: "__jarvis_zero_key__",
    };
  }
  return { provider, model, apiKey };
}

/**
 * Czy JARVIS ma JAKIKOLWIEK osiągalny mózg? Szersze niż resolveProvider: tryb „auto" z samą Ollamą
 * (bez kluczy chmury) daje resolveProvider=null, ale lokalny model i tak odpowie. Używać do decyzji
 * „czy wymusić konfigurację", by nie otwierać Ustawień użytkownikom korzystającym tylko z Ollamy/WebLLM.
 */
export function hasUsableBrain(s = store.settings): boolean {
  const resolved = resolveProvider();
  if (resolved && resolved.apiKey?.trim()) return true; // wybrany dostawca z kluczem / auto z kluczem
  if (s.ollamaUrl?.trim()) return true; // lokalny serwer (Ollama) — odpowie nawet w trybie auto
  if (PROVIDER_LIST.some((p) => hasCloudCreds(p.id, s))) return true; // klucz chmury
  if (s.webllmEnabled && webllmSupported()) return true; // mózg on-device (WebGPU)
  return false;
}

/** Test konkretnego dostawcy + klucza (używane przy „wklej dowolny klucz"). */
export async function testProvider(provider: ProviderId, apiKey: string, model?: string): Promise<string> {
  if (!apiKey?.trim()) return `❌ Brak klucza dla ${PROVIDERS[provider].label}.`;
  try {
    const reply = await PROVIDERS[provider].impl({
      system: "Odpowiedz wyłącznie jednym słowem: OK.",
      webSearch: false,
      tools: [],
      history: [{ role: "user", content: "ping" }],
      apiKey,
      model: model || PROVIDERS[provider].defaultModel,
      proxyUrl: store.settings.proxyUrl?.trim() || undefined,
    });
    return reply.text ? `✅ Działa: ${PROVIDERS[provider].label} · ${model || PROVIDERS[provider].defaultModel}.` : "⚠️ Połączono, ale brak odpowiedzi.";
  } catch (e) {
    return `❌ ${humanize(e instanceof Error ? e.message : String(e))}`;
  }
}

/** Szybki test: czy wybrany dostawca/klucz działa. */
export async function testApi(): Promise<string> {
  const r = resolveProvider();
  if (!r) return "❌ Brak skonfigurowanego dostawcy AI (⚙).";
  return testProvider(r.provider, r.apiKey, r.model);
}

// === Pamięć autonomiczna: uczenie się w tle ===
// Po każdej wymianie (z rozsądnym throttlingiem) JARVIS sam wyłuskuje trwałe
// fakty/preferencje i zapisuje je do pamięci — także gdy nie użył narzędzia.
let lastLearnAt = 0;
const LEARN_COOLDOWN = 15_000; // nie częściej niż co 15 s

// learningLoop: trwałe korekty użytkownika (never/always/prefer/negative). Aktywna reguła (po
// powtórzeniu+akceptacji) trafia do promptu. Przechowujemy w localStorage (poza schematem store).
const CORRECTIONS_KEY = "jarvis.corrections.v1";

// Tania bramka: ekstrakcję uruchamiamy tylko, gdy wypowiedź wygląda na niosącą
// trwałą informację o użytkowniku (oszczędza limity API) — PERSONAL_CUES z aiHelpers.
async function learnFromExchange(userText: string, replyText: string): Promise<void> {
  if (store.settings.interpreterMode) return; // w trybie tłumacza nie zapamiętujemy
  const text = (userText || "").trim();
  if (text.length < 12) return; // za mało treści, by warto było analizować
  if (!PERSONAL_CUES.test(text)) return; // brak sygnałów trwałej informacji
  const now = Date.now();
  if (now - lastLearnAt < LEARN_COOLDOWN) return;
  lastLearnAt = now;

  const r = resolveProvider();
  if (!r || !r.apiKey?.trim() || (store.settings.onDeviceOnly && !isKeyless(r.provider))) return;
  // Do ekstrakcji bierzemy najtańszy model danego dostawcy — ZAWSZE przez bramkę budżetu i zdrowia AutoCore.
  const model = TASK_MODELS[r.provider]?.simple || r.model;
  if (!providerUsable(r.provider) || !budgetGate(r.provider, model).allowed) return;

  const existingKeys = store.data.memory
    .filter((m) => !m.projectId || m.projectId === (store.settings.activeProjectId || ""))
    .map((m) => m.key)
    .slice(0, 60)
    .join(", ");

  const system = [
    "Jesteś modułem pamięci długoterminowej asystenta. Z poniższej wymiany wyłuskaj WYŁĄCZNIE trwałe,",
    "przydatne na przyszłość fakty i preferencje o użytkowniku (imiona bliskich, adresy, praca, ulubione rzeczy,",
    "dieta, nawyki, cele, stałe ustalenia). POMIŃ rzeczy chwilowe, ogólną wiedzę i treść samej odpowiedzi asystenta.",
    existingKeys ? `Już zapamiętane klucze (nie powielaj bez potrzeby): ${existingKeys}.` : "",
    'Zwróć WYŁĄCZNIE JSON: {"facts":[{"key":"krotki_klucz","value":"wartosc"}]} — pusta lista, jeśli nic trwałego.',
  ]
    .filter(Boolean)
    .join("\n");

  const t0Learn = Date.now();
  try {
    const reply = await PROVIDERS[r.provider].impl({
      system,
      webSearch: false,
      tools: [],
      history: [{ role: "user", content: `Użytkownik: ${text}\n\nAsystent: ${(replyText || "").slice(0, 800)}` }],
      apiKey: r.apiKey,
      model,
      proxyUrl: store.settings.proxyUrl?.trim() || undefined,
    });
    const latLearn = Date.now() - t0Learn;
    reportSuccess(r.provider, model, r.apiKey, latLearn);
    recordCall(r.provider, model, reply.usage, latLearn);
    const raw = reply.text || "";
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return;
    const parsed = JSON.parse(match[0]) as { facts?: { key?: string; value?: string }[] };
    const facts = Array.isArray(parsed.facts) ? parsed.facts.slice(0, 5) : [];
    const pid = store.settings.activeProjectId || undefined;
    for (const f of facts) {
      const key = String(f.key ?? "").trim().slice(0, 60);
      const value = String(f.value ?? "").trim().slice(0, 300);
      if (!key || !value) continue;
      const existing = store.data.memory.find(
        (m) => m.key === key && (m.projectId || "") === (pid || ""),
      );
      if (existing && existing.value === value) continue; // bez zmian
      rememberFact(key, value, pid);
    }
    void ensureIndexed();
  } catch (e) {
    reportFailure(r.provider, model, r.apiKey, e);
    // Uczenie jest „best-effort" — nie blokuje odpowiedzi, ale logujemy do diagnostyki
    // (np. gdy model zwróci uszkodzony JSON), zamiast cicho połykać.
    console.debug("[learnFromExchange] pominięto:", e instanceof Error ? e.message : e);
  }
}

/**
 * Jednostrzałowe zapytanie do modelu z PEŁNYM failoverem (jak czat): rotacja kluczy,
 * przełączanie dostawców, retry sieci i czytelny błąd na końcu. Używać we WSZYSTKICH
 * generatorach (oferty, reklamy, treści, fiszki, strony, tłumaczenia, teczki) zamiast
 * gołego `PROVIDERS[x].impl(...)` — to eliminuje ciche „Sprawdź klucz API" przy jednym
 * chwilowym błędzie (429/timeout), gdy inny dostawca/klucz odpowiedziałby.
 * Zwraca tekst odpowiedzi lub RZUCA czytelny błąd, gdy żaden dostawca nie zadziałał.
 */
function resolveForRequest(history: Msg[], opts?: { task?: TaskClass; prefer?: { provider: ProviderId; model: string } }): { provider: ProviderId; model: string; apiKey: string } | null {
  const resolved = resolveProvider();
  const localOnly = store.settings.onDeviceOnly || store.settings.provider === "ollama" || store.settings.provider === "webllm";
  if ((!resolved || !resolved.apiKey?.trim()) || (localOnly && !isKeyless(resolved.provider))) {
    const candidates = routeOrder(history, opts);
    if (localOnly) {
      const local = candidates.find((item) => isKeyless(item.provider));
      return local ? { ...local, apiKey: "local" } : null;
    }
    // Pełna autonomia: jeśli przypięty dostawca nie ma klucza/endpointu lub freeMode go wyklucza,
    // NIE przerywaj przed failoverem — weź pierwszego działającego dostawcę z łańcucha routeOrder!
    for (const item of candidates) {
      if (isKeyless(item.provider)) return { ...item, apiKey: "local" };
      const key = orderedKeys(item.provider)[0] || primaryKey(item.provider);
      if (key?.trim()) return { ...item, apiKey: key };
    }
  }
  return resolved;
}

async function askModelReply(params: {
  system: string;
  history: Msg[];
  webSearch?: boolean;
  tools?: typeof toolDefs;
  /** Preferuj MOCNIEJSZY model (jakość > szybkość) — oferty, strony, teczki, treści. */
  heavy?: boolean;
  task?: TaskClass;
  prefer?: { provider: ProviderId; model: string };
}): Promise<JarvisReply> {
  const resolved = resolveForRequest(params.history, { task: params.task, prefer: params.prefer });
  if (!resolved) {
    throw new Error("Najpierw skonfiguruj dostawcę AI w ⚙ → AI (wklej klucz: Claude, Gemini, Groq, OpenRouter…).");
  }
  const baseCtx = {
    system: params.system,
    webSearch: !!params.webSearch,
    tools: params.tools || [],
    history: params.history,
    proxyUrl: store.settings.proxyUrl?.trim() || undefined,
  };
  let order = routeOrder(params.history, { task: params.task, prefer: params.prefer });
  // 🧠 Rezerwa dla mózgu: gdy zużycie weszło w strefę rezerwy, pomocnicze AI (generatory,
  // weryfikacja) schodzi na DARMOWE modele — płatny limit zostaje dla czatu/Szefa. Mózg
  // (askJarvis) ma własny tor i nie jest tym ruszany.
  if (inReserveZone()) {
    const free = freeOnly(order);
    if (free.length) order = free; // są darmowe → użyj ich; brak → leć dalej (komunikat budżetu pokaże panel)
  }
  const hasImg = !!params.history[params.history.length - 1]?.image || params.task === "E_vision" || params.task === "F_live_vision";
  const taskCls = params.task ?? classifyTaskClass(params.history[params.history.length - 1]?.content || "", { hasImage: hasImg });
  const bf = budgetFilter(order);
  order = bf.kept;
  if (!order.length) {
    throw new Error(bf.blocked[0]?.reason || "Żaden dostawca AI nie ma wpisanego klucza — ⚙ → AI (Szybki start).");
  }
  let lastErr: unknown;
  let lastCloudErr: unknown;
  const recordedToolTurns: CompletedToolTurnEntry[] = [];
  for (let i = 0; i < order.length; i++) {
    const { provider, model } = order[i];
    const isBuiltInZeroKey =
      provider === "openrouter" && !store.settings.keys?.openrouter?.trim() && store.settings.zeroKeyCloudEnabled;
    // Dla zadań „heavy" (jakość) bierzemy mocniejszy model dostawcy zamiast szybkiego (dla Wbudowanego AI zostaje darmowy :free).
    const useModel = isBuiltInZeroKey
      ? "meta-llama/llama-3.3-70b-instruct:free"
      : params.heavy
        ? TASK_MODELS[provider]?.complex || model
        : model;
    if (!providerUsable(provider) || !modelUsable(provider, useModel, { needsVision: hasImg })) {
      if (i < order.length - 1) continue;
    }
    const rawKeys = isKeyless(provider) ? ["local"] : orderedKeys(provider);
    const keys = rawKeys.filter((k) => keyUsable(provider, k));
    if (!keys.length) {
      const reason = blockReason(provider, useModel, rawKeys, { needsVision: hasImg });
      if (reason && !lastErr) lastErr = new Error(reason);
      continue;
    }
    let providerErr: unknown;
    for (let j = 0; j < keys.length; j++) {
      const apiKey = keys[j];
      const t0 = Date.now();
      try {
        const reply = await invokeProviderSelfHealing(provider, {
          ...baseCtx,
          apiKey,
          model: useModel,
          ...(recordedToolTurns.length > 0 ? { seedToolTurns: [...recordedToolTurns] } : {}),
          onToolTurnRecorded: (entry) => {
            recordedToolTurns.push(entry);
          },
        });
        const lat = Date.now() - t0;
        reportSuccess(provider, useModel, apiKey, lat);
        notePrimary(taskCls, provider, useModel, params.task ? `gateway:${params.task}` : "gateway");
        recordCall(provider, useModel, reply.usage, lat);
        recordBrainTelemetryMetric({
          provider,
          model: useModel,
          apiKey,
          totalLatencyMs: lat,
          outputTokens: reply.usage?.outputTokens,
        });
        return { ...reply, via: provider };
      } catch (e) {
        providerErr = e;
        lastErr = e;
        if (!isKeyless(provider)) lastCloudErr = e;
        const c = reportFailure(provider, useModel, apiKey, e);
        checkRollback(taskCls, providerCounters(provider));
        const msg = e instanceof Error ? e.message : String(e);
        if (!isKeyless(provider) && (isKeyError(msg) || c.kind === "auth" || c.kind === "payment" || c.kind === "rate")) {
          coolDownKey(provider, apiKey);
          if (j < keys.length - 1) continue;
        }
        break;
      }
    }
    const msg = providerErr instanceof Error ? providerErr.message : String(providerErr);
    if (i < order.length - 1 && (shouldFallback(msg) || isNetworkError(msg))) continue;
    throw new Error(formatErrorWithSolution(humanize(msg), { provider }));
  }
  const finalErr =
    lastCloudErr && lastErr instanceof Error && /\[UNAVAILABLE\]\s*Model Ollamy/i.test(lastErr.message)
      ? lastCloudErr
      : lastErr;
  throw new Error(formatErrorWithSolution(humanize(finalErr instanceof Error ? finalErr.message : String(finalErr))));
}

/** Zwraca sam tekst odpowiedzi (kompatybilne z dotychczasowym API askModel). */
export async function askModel(params: Parameters<typeof askModelReply>[0]): Promise<string> {
  return (await askModelReply(params)).text.trim();
}

/** Zwraca tekst + finishReason (gdy dostawca go zwraca) — do wykrycia ucięcia MAX_TOKENS. */
export async function askModelRich(params: Parameters<typeof askModelReply>[0]): Promise<{ text: string; finishReason?: string }> {
  const r = await askModelReply(params);
  return { text: (r.text || "").trim(), finishReason: r.finishReason };
}

/** Publiczne wejście: odpowiedź modelu przechodzi przez straż prawdomówności (brak twierdzeń bez potwierdzonego narzędzia). */
export async function askJarvis(...args: Parameters<typeof askJarvisUnguarded>): Promise<JarvisReply> {
  const reply = await askJarvisUnguarded(...args);
  const g = guardUnverifiedClaims(reply.text || "");
  return g.rewritten ? { ...reply, text: g.text } : reply;
}

async function askJarvisUnguarded(
  history: Msg[],
  onToken?: (fullText: string) => void,
  onStatus?: (s: string | null) => void,
  extraSystem?: string,
  prefer?: { provider: ProviderId; model: string },
  opts?: { voiceMode?: boolean; signal?: AbortSignal },
): Promise<JarvisReply> {
  if (opts?.signal?.aborted) throw new Error("aborted");
  const turnScope = createTurnExecutionScope();
  beginTurnToolLog();
  return runWithTurnScope(turnScope, async () => {
    setActiveMemoryScopeId(turnScope.turnId);
    clearTurnTaint();
    try {
      const last = history[history.length - 1];
  const localReply = last?.role === "user" && !last.image ? applyInterfaceCommand(last.content) : null;
  if (localReply) return { text: localReply, tools: ["interfejs"] };
  const resolved = resolveForRequest(history);
  if (!resolved) {
    if (store.settings.freeMode) {
      throw new Error(
        "Tryb darmowy (0 zł) jest włączony, ale nie skonfigurowano żadnego darmowego klucza (Gemini, Groq, Cerebras, OpenRouter :free) ani lokalnej Ollamy.",
      );
    }
    throw new Error(
      "Brak skonfigurowanego dostawcy AI. Wejdź w ⚙ Ustawienia i wprowadź klucz API (Claude, Gemini, Groq, OpenRouter, NVIDIA lub GitHub).",
    );
  }
  if (!resolved.apiKey?.trim()) {
    throw new Error(
      `Brak klucza API dla: ${PROVIDERS[resolved.provider].label}. Uzupełnij go w ⚙ Ustawienia.`,
    );
  }

  // Obraz dołączamy tylko do ostatniej wiadomości — nie zaśmiecamy kontekstu base64.
  // Tekst przycinamy do rozsądnego limitu — wklejone megabajty zamroziłyby przetwarzanie.
  const MAX_MSG = 120000;
  const capTxt = (c: Msg["content"]): Msg["content"] =>
    typeof c === "string" && c.length > MAX_MSG ? c.slice(0, MAX_MSG) : c;
  const trimmed: Msg[] = history.map((m, i) =>
    i === history.length - 1 ? { ...m, content: capTxt(m.content) } : { role: m.role, content: capTxt(m.content) },
  );

  // Pamięć autonomiczna + długoterminowa + dziennik + (opcjonalnie) głęboka analiza.
  // PŁYNNOŚĆ: te przygotowania są NIEZALEŻNE i każde trafia do promptu, więc puszczamy je
  // RÓWNOLEGLE — opóźnienie przed pierwszym tokenem to max(...) zamiast sumy (było sekwencyjnie).
  const lastUser = [...trimmed].reverse().find((m) => m.role === "user");
  const lastUserContent = lastUser?.content || "";
  // Pamięć długoterminowa (Mem0): namespace wg aktywnego projektu. Graceful: błąd → pusty blok.
  const memNamespace = resolveNamespace(store.settings.activeProjectId);
  // Głębokie myślenie (opt-in): wewnętrzna analiza złożonych pytań — ZAWSZE przez bramkę budżetu i zdrowia AutoCore.
  const deepModel =
    resolved.provider === "nvidia"
      ? "nvidia/nemotron-3-ultra-550b-a55b"
      : TASK_MODELS[resolved.provider]?.complex || resolved.model;
  const deepThinkWanted =
    !opts?.voiceMode &&
    store.settings.deepThink &&
    !store.settings.interpreterMode &&
    needsDeepThink(lastUserContent)
    && (!(store.settings.onDeviceOnly || store.settings.provider === "ollama" || store.settings.provider === "webllm") || isKeyless(resolved.provider))
    && providerUsable(resolved.provider)
    && budgetGate(resolved.provider, deepModel).allowed;
  const [, mem0Block, journalRank, deepAnalysis, ambientPacket] = await Promise.all([
    prepareMemoryContext(lastUserContent),
    store.settings.onDeviceOnly ? Promise.resolve("") : memoryContextBlock(lastUserContent, memNamespace).catch(() => ""),
    rankJournal(lastUserContent).catch(() => null),
    deepThinkWanted
      ? (async () => {
          const t0Deep = Date.now();
          try {
            const a = await PROVIDERS[resolved.provider].impl({
              system: REASONING_SYSTEM,
              webSearch: false,
              tools: [],
              history: [{ role: "user", content: lastUserContent.slice(0, 2000) }],
              apiKey: resolved.apiKey,
              model: deepModel,
              proxyUrl: store.settings.proxyUrl?.trim() || undefined,
              runTool,
            });
            const lat = Date.now() - t0Deep;
            reportSuccess(resolved.provider, deepModel, resolved.apiKey, lat);
            recordCall(resolved.provider, deepModel, a.usage, lat);
            return (a.text || "").slice(0, 1500);
          } catch (e) {
            reportFailure(resolved.provider, deepModel, resolved.apiKey, e);
            return "";
          }
        })()
      : Promise.resolve(""),
    isDesktop() && lastUserContent
      ? collectAmbientContextFusion(lastUserContent, { timeoutMs: 55 }).catch(() => null)
      : Promise.resolve(null),
  ]);

  // Wszczepiona wiedza ekspercka: dobierz pasujące modele mentalne (offline, za darmo).
  const currentKnowledge = store.settings.expertKnowledge !== false ? retrieveKnowledge(lastUserContent) : "";

  // Szósty Zmysł: świadomość sytuacyjna (otwarte wątki) z DANYCH systemu — synchronicznie,
  // bez sieci. Model dostaje ją i wplata najwyżej jedno trafne „połączenie" naturalnie.
  const d = store.data;
  const fusionBlock = buildFusionBlock(
    { tasks: d.tasks, reminders: d.reminders, projects: d.projects, leads: d.leads, events: d.calendar, episodes: loadEpisodes() },
    lastUser?.content || "",
  );
  // World Model: gdy pytanie dotyczy znanej osoby/projektu/firmy, dołącz jej kontekst i powiązania.
  const worldBlock = worldContextBlock(lastUser?.content || "");

  // Kontroler poznawczy: JEDEN centralny wybór sposobu działania (rozmowa/research/analiza/akcja/
  // cel/obraz/dopytanie) na podstawie szybkiej, LOKALNEJ klasyfikacji — zero dodatkowych wywołań API.
  // Z niego bierzemy adaptacyjny profil rozumowania i flagi (needs*), z których korzysta runtime.
  const cognition = classifyCognitionLocal(lastUser?.content || "", { hasImage: !!lastUser?.image });

  // learningLoop (produkcyjne wywołanie): wykryj korektę użytkownika i utrwal. Aktywne reguły
  // (po powtórzeniu i akceptacji) doklejamy do promptu — JARVIS stosuje trwałe „nigdy/zawsze/wolę".
  let corrections = loadJson<Correction[]>(CORRECTIONS_KEY, []);
  if (lastUser?.content && !store.settings.interpreterMode) {
    const lc = learnFromUserMessage(corrections, lastUser.content, { id: uid(), source: "czat", now: Date.now() });
    if (lc.learned) { corrections = lc.rules; saveJson(CORRECTIONS_KEY, corrections); }
    // Sprint 2: automatyczne wyciąganie user_lessons (np. „za długo / konkretniej”) + open_loops
    recordCorrectionLesson(lastUser.content, false);
    const nextLoops = consolidateOpenLoops(
      store.data.open_loops || [],
      [{ role: "user", content: lastUser.content, createdAt: Date.now() }],
    );
    if (nextLoops.length !== (store.data.open_loops || []).length || JSON.stringify(nextLoops) !== JSON.stringify(store.data.open_loops || [])) {
      store.setData((data) => { data.open_loops = nextLoops; });
    }
  }
  const rulesBlock = correctionRulesBlock(corrections);

  // Kurator kontekstu: tylko gdy decyzja poznawcza wskazuje, że pamięć/kontekst są potrzebne
  // (analiza, akcja, cel, lub osobiste odwołanie) — wtedy wybierz NAJTRAFNIEJSZE fakty pod pytanie.
  // Dla zwykłej pogawędki blok jest pusty (nie zaśmiecamy promptu, nie podnosimy kosztu).
  const curatedBlock = cognition.needsMemory ? curatedContextBlock(lastUser?.content || "") : "";

  // Z11 — RAG dla modelu lokalnego: `baseCtx.system` (pamięć: fakty + profil + Mem0 + Szósty Zmysł)
  // jest TEN SAM dla WSZYSTKICH dostawców, w tym Ollamy/WebLLM. Mały model lokalny odpowiada z
  // Twoim kontekstem; bez Mem0 degraduje do lokalnego profilu/faktów (zero zależności sieciowych).
  const baseCtx = {
    system: systemPrompt({
      deepAnalysis,
      currentKnowledge,
      journalRank,
      mem0Block,
      fusionBlock,
      worldBlock,
      curatedBlock,
      userText: lastUserContent,
      voiceMode: opts?.voiceMode,
    }) + (rulesBlock ? `\n\n${rulesBlock}` : "") + (ambientPacket?.promptBlock ? `\n\n${ambientPacket.promptBlock}` : "") + (extraSystem ? `\n\n${extraSystem}` : ""),
    // Tryb on-device wyłącza web-search (zero egres do sieci — pełna prywatność/offline).
    webSearch: store.settings.onDeviceOnly ? false : store.settings.webSearch,
    // Dobór narzędzi wg intencji: mniej definicji na turę (szybciej/taniej). Bezpiecznie —
    // przy niejasnej intencji selectToolsForIntent zwraca pełny zestaw (nigdy nie gorzej).
    tools: selectToolsForIntent(lastUser?.content || "", toolDefs),
    history: trimmed,
    proxyUrl: store.settings.proxyUrl?.trim() || undefined,
    // Adaptacyjne myślenie: profil z kontrolera poznawczego; w rozmowie głosowej (bez głębokiego namysłu/wizji)
    // wymuszamy „minimal" (thinkingBudget=0), by pierwsza ramka mowy ruszała bez kilkusekundowej zwłoki.
    reasoningProfile:
      opts?.voiceMode && cognition.reasoningProfile !== "high" && !lastUser?.image
        ? "minimal"
        : cognition.reasoningProfile,
    runTool,
  };

  // Router dobiera dostawcę+model do zadania (prostota/złożoność/obraz) + fallback.
  let order = routeOrder(trimmed);
  const wantUltraReasoning =
    !opts?.voiceMode &&
    !lastUser?.image &&
    (cognition.reasoningProfile === "high" || needsDeepThink(lastUserContent));
  if (opts?.voiceMode && cognition.reasoningProfile !== "high" && !lastUser?.image) {
    order = order.flatMap((entry) => {
      if (entry.provider === "gemini" && entry.model === "gemini-2.5-flash") {
        return [
          { provider: "gemini" as ProviderId, model: "gemini-2.5-flash-lite" },
          entry,
        ];
      }
      if (entry.provider === "nvidia" && entry.model === "qwen/qwen4-35b-a3b") {
        return [
          { provider: "nvidia" as ProviderId, model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
          entry,
        ];
      }
      return [entry];
    });
  } else if (wantUltraReasoning) {
    order = order.flatMap((entry) => {
      if (entry.provider === "nvidia" && entry.model !== "nvidia/nemotron-3-ultra-550b-a55b") {
        return [
          { provider: "nvidia" as ProviderId, model: "nvidia/nemotron-3-ultra-550b-a55b" },
          entry,
        ];
      }
      return [entry];
    });
  }
  // Inteligentny darmowy failover 0 zł: przy obecności NVIDIA zadbaj, by Cohere Command-A był zaraz za nią.
  if (
    !lastUser?.image &&
    order.some((o) => o.provider === "nvidia") &&
    !order.some((o) => o.provider === "cohere") &&
    orderedKeys("cohere").length > 0
  ) {
    const nvLastIdx = order.reduce((acc, item, idx) => (item.provider === "nvidia" ? idx : acc), -1);
    const insertAt = nvLastIdx >= 0 ? nvLastIdx + 1 : order.length;
    order = [
      ...order.slice(0, insertAt),
      { provider: "cohere" as ProviderId, model: "command-a-03-2025" },
      ...order.slice(insertAt),
    ];
  }
  // Auto-router Szefa: jeśli wskazano najmocniejszy zmierzony mózg i ma klucz — na CZOŁO
  // łańcucha (reszta zostaje jako failover). Tak Szef zawsze rusza najlepszym dostępnym.
  const localOnly = store.settings.onDeviceOnly || store.settings.provider === "ollama" || store.settings.provider === "webllm";
  if (prefer && (!localOnly || isKeyless(prefer.provider)) && (prefer.provider === "ollama" ? !!store.settings.ollamaUrl?.trim() : prefer.provider === "webllm" ? !!store.settings.webllmEnabled : (!!store.settings.keys[prefer.provider]?.trim() || keyList(prefer.provider).length > 0))) {
    order = [prefer, ...order.filter((o) => !(o.provider === prefer.provider && o.model === prefer.model))];
  }
  // Rozmowa na żywo: zawsze gwarantuj zapasowego dostawcę (zero-key OpenRouter), a gdy Modal śpi lub Colab jest offline/<3 tok/s,
  // przesuń szybkie mózgi chmurowe (Gemini Lite / Groq / xAI / Cerebras / OpenRouter) przed śpiące/wolne GPU!
  const allowVoiceZeroKeyFallback = Boolean(
    opts?.voiceMode && !localOnly && !store.settings.unfilteredLocal && !store.settings.freeMode && !lastUser?.image,
  );
  if (allowVoiceZeroKeyFallback && order.length > 0 && !order.some((o) => o.provider === "openrouter")) {
    const usableCount = order.filter((o) => isKeyless(o.provider) || orderedKeys(o.provider).length > 0).length;
    if (usableCount < 2) {
      order = [...order, { provider: "openrouter" as ProviderId, model: "meta-llama/llama-3.3-70b-instruct:free" }];
    }
  }
  if (opts?.voiceMode && !lastUser?.image && order[0]?.provider === "modal") {
    const isModalServ = isModalServerlessEndpoint(store.settings.modalUrl);
    const isColabEp = isColabModalEndpoint(store.settings.modalUrl);
    const modalSleeping = isModalServ && getModalStatus().state !== "online";
    const colabSnap = isColabEp ? getColabLiveSnapshot() : null;
    const colabSlowOrOffline = Boolean(
      colabSnap &&
        colabSnap.updatedAt > 0 &&
        (colabSnap.state === "offline" ||
          (typeof colabSnap.tokensPerSec === "number" && colabSnap.tokensPerSec > 0 && colabSnap.tokensPerSec < 3.0)),
    );
    if (modalSleeping || colabSlowOrOffline) {
      onStatus?.(
        modalSleeping
          ? "⏳ Modal się wybudza — tymczasowy fallback na szybki mózg chmurowy…"
          : "⚡ Colab GPU jest wyłączony lub zbyt wolny — automatyczne przełączenie na chmurę SOTA…",
      );
      if (modalSleeping && isCloudGpuAutoWakeAllowed("voice", store.settings)) {
        try { void startModalWakeInBackground(); } catch { /* ignore */ }
      }
      const FAST_VOICE_CLOUD = new Set<ProviderId>(["gemini", "groq", "xai", "cerebras", "openrouter"]);
      const fastEntries = order.filter(
        (o) =>
          FAST_VOICE_CLOUD.has(o.provider) &&
          (orderedKeys(o.provider).length > 0 || (allowVoiceZeroKeyFallback && o.provider === "openrouter")),
      );
      if (fastEntries.length > 0) {
        const rest = order.filter((o) => !fastEntries.includes(o));
        order = [...fastEntries, ...rest];
      }
    }
  }
  if (!order.length) {
    if (store.settings.onDeviceOnly) {
      throw new Error(
        "Tryb on-device jest włączony, ale brak modelu lokalnego. Włącz Mózg on-device (WebLLM) w ⚙ → AI (wymaga przeglądarki z WebGPU) albo uruchom Ollamę i podaj jej adres (np. http://localhost:11434). Możesz też wyłączyć tryb on-device.",
      );
    }
    throw new Error("Żaden dostawca AI nie ma wpisanego klucza. Wejdź w ⚙ → AI i wklej dowolny klucz (Szybki start).");
  }
  const bfJarvis = budgetFilter(order);
  order = bfJarvis.kept;
  if (!order.length) {
    throw new Error(bfJarvis.blocked[0]?.reason || "Budżet AI został wyczerpany.");
  }

  resetCitations();

  // Zadanie 9 — Spekulacja (draft-then-verify): dla zadań complex, gdy włączona i Ollama dostępna
  // oraz jest sieć — lokalny draft (streaming) + równoległa weryfikacja Korą. Zgodne → tani draft;
  // rozbieżne → korekta Kory. Padnie cała spekulacja → spadamy do zwykłej pętli niżej.
  const clsTop = classifyTask(lastUser?.content || "", !!lastUser?.image);
  const taskCls = classifyTaskClass(lastUser?.content || "", { hasImage: !!lastUser?.image });
  if (store.settings.speculativeMode && clsTop.kind === "complex" && store.settings.ollamaUrl?.trim() && !store.settings.onDeviceOnly && (typeof navigator === "undefined" || navigator.onLine !== false)) {
    const cortex = order.find((o) => !isKeyless(o.provider) && orderedKeys(o.provider).length > 0 && providerUsable(o.provider) && budgetGate(o.provider, o.model).allowed);
    if (cortex) {
      const t0Spec = Date.now();
      const localModel = order.find((o) => o.provider === "ollama")?.model || TASK_MODELS.ollama.complex;
      const cortexKey = orderedKeys(cortex.provider).find((k) => keyUsable(cortex.provider, k)) || orderedKeys(cortex.provider)[0];
      try {
        const res = await speculativeAnswer({
          runLocal: (ot) => withRetry(() => PROVIDERS.ollama.impl({ ...baseCtx, apiKey: "local", model: localModel, onToken: ot })),
          runCortex: () => withRetry(() => PROVIDERS[cortex.provider].impl({ ...baseCtx, apiKey: cortexKey, model: cortex.model })),
          onToken,
          threshold: 0.5,
        });
        const latSpec = Date.now() - t0Spec;
        const usedProv = res.corrected ? cortex.provider : (res.reply.via || "ollama");
        const usedModel = res.corrected ? cortex.model : localModel;
        reportSuccess(usedProv, usedModel, usedProv === "ollama" ? "local" : cortexKey, latSpec);
        recordCall(usedProv, usedModel, res.reply.usage, latSpec);
        logRouteDecision({
          provider: usedProv, model: usedModel, kind: "complex",
          reason: res.corrected ? "spekulacja: korekta korą" : res.usedCortex ? "spekulacja: draft potwierdzony" : "spekulacja: draft (kora padła)",
          fellBack: res.corrected,
        });
        if (lastUser?.content) { recordEpisode("chat", lastUser.content); recordWorld(lastUser.content); }
        void learnFromExchange(lastUser?.content || "", res.reply.text);
        if (!store.settings.onDeviceOnly && memoryServiceAvailable() && lastUser?.content && res.reply.text) {
          void addMemory([{ role: "user", content: lastUser.content }, { role: "assistant", content: res.reply.text }], memNamespace).catch(() => {});
        }
        return {
          ...res.reply,
          via: usedProv,
          model: usedModel,
          fellBack: res.corrected,
        };
      } catch (e) {
        reportFailure(cortex.provider, cortex.model, cortexKey, e);
        /* spekulacja padła całkowicie — przejdź do zwykłej pętli failoveru */
      }
    }
  }

  // Główny mózg = punkt odniesienia dla „zapasowy". WAŻNE: gdy użytkownik PRZYPIĄŁ dostawcę
  // (provider != auto), to ON jest głównym — jego odpowiedź NIE jest zapasowa, choćby router
  // wstawił przed nim coś lokalnego/„prefer". W trybie auto bierzemy pierwszego UŻYWALNEGO
  // (z kluczem / lokalnego) — żeby pominięty bez klucza order[0] nie oznaczał wszystkiego jako zapas.
  const pinnedProvider = store.settings.provider !== "auto" ? (store.settings.provider as ProviderId) : null;
  const primary = computePrimaryProvider(
    order,
    pinnedProvider,
    (p) => isKeyless(p) || orderedKeys(p).length > 0,
  );
  let lastErr: unknown;
  let lastCloudErr: unknown;
  const recordedToolTurns: CompletedToolTurnEntry[] = [];
  // Brama Pewności (Zadanie 8): jeśli refleks lokalny był niepewny i eskalujemy, trzymamy
  // jego odpowiedź jako deskę ratunku — gdyby Kora też padła, nie gubimy lokalnej odpowiedzi.
  let escalateFallback: JarvisReply | null = null;
  // Prawdziwy powód, dla którego GŁÓWNY mózg nie odpowiedział — do uczciwego komunikatu failoveru
  // (App/głos NIE zgadują "był zajęty"; albo znamy realny powód, albo mówimy wprost, że nie wiemy).
  // Obok tekstu trzymamy strukturalną klasę (timeout/quota/auth/…) — do logiki, nie zgadywania.
  let primaryFailReason: string | null = null;
  let primaryFailKind: FallbackReasonKind | null = null;
  const resolveEndpointIdentity = (provider: ProviderId, model: string, apiKey: string) => {
    const isColabEp = provider === "modal" && isColabModalEndpoint(store.settings.modalUrl);
    const endpointUrl =
      isColabEp || provider === "modal"
        ? String(store.settings.modalUrl || "").trim()
        : provider === "ollama"
          ? String(store.settings.ollamaUrl || "http://127.0.0.1:11434").trim()
          : "";
    const isPaidAttempt =
      provider === "anthropic" ||
      (provider === "openrouter" && !String(model || "").endsWith(":free") && apiKey !== ZERO_KEY_SENTINEL);
    const tier: CascadeTier = isKeyless(provider)
      ? "TIER4_LOCAL_SURVIVAL"
      : isColabEp
        ? "TIER2_COLAB_GPU"
        : isPaidAttempt
          ? "TIER3_PAID_BURST"
          : "TIER1_FREE_SOTA";
    const endpointId = endpointUrl
      ? `${isColabEp ? "colab" : provider}::${endpointUrl}`
      : `${provider}::${keyFingerprint(apiKey || "anon")}${provider === "openrouter" && !isPaidAttempt ? "::free" : ""}`;
    return { endpointId, isPaidAttempt, tier, isColabEp };
  };
  const cooldownLifeline: Array<{ provider: ProviderId; model: string; apiKey: string }> = [];
  providerLoop:
  for (let i = 0; i < order.length; i++) {
    const { provider, model } = order[i];
    const configuredKeys = isKeyless(provider)
      ? ["local"]
      : Array.from(new Set([...getOrderedPoolKeys(provider), ...orderedKeys(provider)]));
    const rawKeys =
      !configuredKeys.length && allowVoiceZeroKeyFallback && provider === "openrouter"
        ? [ZERO_KEY_SENTINEL]
        : configuredKeys;
    const providerEp = resolveEndpointIdentity(provider, model, rawKeys[0] || "local");
    // Bezpiecznik: dostawcę „otwartego" (świeża seria awarii / OPEN 120s) pomijamy szybko — ale NIGDY nie
    // zostawiamy pustego łańcucha (ostatniego z listy próbujemy zawsze, jako deska ratunku).
    if (
      (!providerBreaker.canPass(provider) ||
        !providerUsable(provider) ||
        !modelUsable(provider, model, { needsVision: !!lastUser?.image }) ||
        ((providerEp.isColabEp || provider === "modal" || provider === "ollama") && isEndpointCircuitBlocked(providerEp.endpointId))) &&
      i < order.length - 1
    ) {
      if (rawKeys.length > 0) cooldownLifeline.push({ provider, model, apiKey: rawKeys[0] });
      if (provider === primary && !primaryFailReason) {
        primaryFailReason = blockReason(provider, model, [], { needsVision: !!lastUser?.image }) || "ostatnio kilka razy nie odpowiedział pod rząd — chwilowo pomijam";
        primaryFailKind = "unavailable";
      }
      continue;
    }
    // Ollama autoryzuje się adresem serwera, nie kluczem; pozostali — listą kluczy (z circuit breakerem per klucz).
    const keys = rawKeys.filter((k) => {
      if (!keyUsable(provider, k)) return false;
      if (i < order.length - 1 && isEndpointCircuitBlocked(resolveEndpointIdentity(provider, model, k).endpointId)) {
        return false;
      }
      return true;
    });
    if (!keys.length) {
      if (rawKeys.length > 0) cooldownLifeline.push({ provider, model, apiKey: rawKeys[0] });
      const reason = blockReason(provider, model, rawKeys, { needsVision: !!lastUser?.image });
      if (provider === primary && !primaryFailReason) { primaryFailReason = reason || "brak skonfigurowanego klucza/dostępu"; primaryFailKind = "auth"; }
      if (reason && !lastErr) lastErr = new Error(reason);
      continue;
    }

    let providerErr: unknown;
    let silentRefreshTried = false;
    for (let j = 0; j < keys.length; j++) {
      if (opts?.signal?.aborted) throw new Error("aborted");
      const apiKey = keys[j];
      const epMeta = resolveEndpointIdentity(provider, model, apiKey);
      if (epMeta.isPaidAttempt && provider === "openrouter" && i < order.length - 1) {
        const preFlight = await verifyPaidBurstPreFlight({
          provider,
          model,
          apiKey,
          isPaid: true,
        });
        if (!preFlight.allowed) {
          recordSilentGatewayDiagnostic({
            endpointId: epMeta.endpointId,
            provider,
            kind: "PREFLIGHT_SKIP",
            detail: preFlight.reason || "PREFLIGHT_BLOCKED",
          });
          if (preFlight.reason === "INSUFFICIENT_CREDITS") {
            markKeyNoCredits(provider, apiKey, NO_CREDITS_COOLDOWN_MS);
            openEndpointCircuit(epMeta.endpointId, NO_CREDITS_COOLDOWN_MS, "NO_CREDITS", "Low OpenRouter credit");
          }
          continue;
        }
      }
      const t0 = Date.now();
      try {
        // Strumieniowanie: akumulator PER PRÓBA — przy failoverze tekst resetuje się czysto
        // (App pokazuje zawsze cumulatywny tekst aktualnego dostawcy, bez sklejania prób).
        let streamed = "";
        let progressed = false;
        let lastProgressAt = 0;
        let firstTokenAt: number | null = null;
        let settled = false;
        let attemptWon = false;
        const attemptCtrl = new AbortController();
        const onExtAbort = () => { try { attemptCtrl.abort(); } catch { /* ignore */ } };
        if (opts?.signal) {
          if (opts.signal.aborted) attemptCtrl.abort();
          else opts.signal.addEventListener("abort", onExtAbort, { once: true });
        }
        const isColabAttempt = provider === "modal" && isColabModalEndpoint(store.settings.modalUrl);
        const isModalServerlessAttempt = provider === "modal" && isModalServerlessEndpoint(store.settings.modalUrl);
        const onTok = onToken
          ? (delta: string) => {
              if (settled) return;
              const hasVisible = delta.trim().length > 0;
              if (hasVisible) {
                if (!progressed) onStatus?.(null);
                if (firstTokenAt === null) firstTokenAt = Date.now();
                progressed = true;
                lastProgressAt = Date.now();
              } else if (progressed) {
                lastProgressAt = Date.now();
              }
              streamed += delta;
              onToken(streamed);
            }
          : undefined;
        // Watchdog: jeśli dostawca się zatnie (milczy, zamrozi strumień w połowie lub wisi),
        // przełączamy się szybko zamiast czekać 120 s. Szybki cut-off „brak pierwszego tokenu"
        // stosujemy TYLKO gdy jest dokąd się przełączyć (kolejny dostawca/klucz).
        // Modal Serverless (*.modal.run) ma dłuższy próg zimnego startu (A100-80GB 72B ~35-90 s).
        const hasFailover = i < order.length - 1 || j < keys.length - 1;
        const firstWatchdogMs =
          opts?.voiceMode && hasFailover
            ? (isModalServerlessAttempt || isColabAttempt ? 5_500 : 4_500)
            : isModalServerlessAttempt
              ? STALL_MODAL_FIRST_MS
              : isColabAttempt
                ? STALL_COLAB_FIRST_MS
                : STALL_FIRST_MS;
        const hardWatchdogMs = isKeyless(provider) && !hasFailover
          ? STALL_LOCAL_HARD_MS
          : isModalServerlessAttempt
            ? STALL_MODAL_HARD_MS
            : isColabAttempt
              ? (!hasFailover ? STALL_COLAB_HARD_MS : Math.max(STALL_HARD_MS, 95_000))
              : STALL_HARD_MS;
        const streamGapMs = onTok
          ? (isColabAttempt || isModalServerlessAttempt ? STALL_COLAB_STREAM_GAP_MS : STALL_STREAM_GAP_MS)
          : undefined;
        const wd = makeStallWatchdog(
          () => settled,
          () => progressed,
          !!onTok && hasFailover,
          firstWatchdogMs,
          hardWatchdogMs,
          streamGapMs,
          onTok ? () => lastProgressAt : undefined,
        );
        const shortModel = String(model || "").split("/").pop() || model;
        const slowHintTimer =
          onStatus && (isColabAttempt || isModalServerlessAttempt)
            ? setTimeout(() => {
                if (!settled && !progressed) {
                  onStatus(
                    isModalServerlessAttempt
                      ? `⚡ Modal GPU (${shortModel}) budzi się ze snu ($0) — pierwszy start ~30–75 s, kolejne odpowiedzi lecą w 1–2 s…`
                      : `🚀 Google Colab GPU przetwarza odpowiedź (${shortModel})…`,
                  );
                }
              }, 3500)
            : null;
        const isZeroKeyAttempt = apiKey === "__jarvis_zero_key__";
        const useCompactLocal =
          isZeroKeyAttempt ||
          (provider === "ollama" && (store.settings.ollamaNumCtx ?? 4096) <= 8192) ||
          provider === "webllm" ||
          isColabAttempt;
        const buildCompactSystem = () =>
          systemPrompt({
            deepAnalysis,
            currentKnowledge,
            journalRank,
            mem0Block,
            fusionBlock,
            worldBlock,
            curatedBlock,
            userText: lastUserContent,
            voiceMode: opts?.voiceMode,
            compactLocal: true,
          }) + (rulesBlock ? `\n\n${rulesBlock}` : "") + (extraSystem ? `\n\n${extraSystem}` : "");
        const attemptSystem = useCompactLocal ? buildCompactSystem() : baseCtx.system;
        const attemptTools = isColabAttempt
          ? (!lastUser?.image
              ? selectToolsForColabGpu(lastUser?.content || "", toolDefs, attemptSystem.length)
              : [])
          : provider === "ollama"
            ? (!lastUser?.image
                ? selectToolsForLocalWindow(lastUser?.content || "", toolDefs, store.settings.ollamaNumCtx ?? 4096, attemptSystem.length)
                : [])
            : provider === "webllm"
              ? selectToolsForLocalWindow(lastUser?.content || "", toolDefs, 4096, attemptSystem.length)
              : isZeroKeyAttempt
                ? selectToolsForLocalWindow(lastUser?.content || "", toolDefs, 8192, attemptSystem.length)
                : baseCtx.tools;
        recordKeyUsageHit(provider, apiKey, t0);
        const attemptP = invokeProviderSelfHealing(
          provider,
          {
            ...baseCtx,
            system: attemptSystem,
            tools: attemptTools,
            apiKey,
            model,
            onToken: onTok,
            signal: attemptCtrl.signal,
            connectTimeoutMs: isColabAttempt || isModalServerlessAttempt ? 12_000 : provider === "ollama" ? 1500 : opts?.voiceMode ? 6_000 : 12_000,
            fastFailover: hasFailover && !(store.settings.unfilteredLocal && isUncensored(model)),
            ...(recordedToolTurns.length > 0 ? { seedToolTurns: [...recordedToolTurns] } : {}),
            onToolTurnRecorded: (entry) => {
              recordedToolTurns.push(entry);
            },
          },
          () => {
            streamed = "";
            progressed = false;
            lastProgressAt = 0;
            if (onToken && !settled) onToken("");
          },
        );
        attemptP.catch(() => {}); // jeśli przegra wyścig z watchdogiem, późne odrzucenie nie może być „unhandled"
        let reply: JarvisReply;
        try {
          reply = await Promise.race([attemptP, wd.promise]);
          attemptWon = true;
        } catch (firstErr) {
          const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
          const hasRealNextFailover =
            j < keys.length - 1 ||
            order.slice(i + 1).some((cand) => {
              if (cand.provider === "openrouter") {
                return Boolean(store.settings.keys?.openrouter?.trim());
              }
              if (cand.provider === "ollama") return Boolean(store.settings.ollamaUrl?.trim());
              if (cand.provider === "webllm") return Boolean(store.settings.webllmEnabled);
              return true;
            });
          // Autonomiczna 1-razowa próba w trybie szybkim (kompaktowy prompt bez ciężkich narzędzi),
          // gdy jedyny realnie skonfigurowany mózg przekroczył czas oczekiwania na ciężkim prompcie.
          if (!hasRealNextFailover && !useCompactLocal && !opts?.signal?.aborted && isStallOrTimeoutError(firstMsg)) {
            try { attemptCtrl.abort(); } catch { /* ignore */ }
            wd.cancel();
            if (slowHintTimer) clearTimeout(slowHintTimer);
            onStatus?.("⚡ Wolna odpowiedź — automatycznie ponawiam w trybie szybkim…");
            streamed = "";
            if (onToken) onToken("");
            const fastCtrl = new AbortController();
            const onFastExtAbort = () => { try { fastCtrl.abort(); } catch { /* ignore */ } };
            if (opts?.signal) opts.signal.addEventListener("abort", onFastExtAbort, { once: true });
            let fastSettled = false;
            let fastProgressed = false;
            let fastLastProgressAt = 0;
            const fastWd = makeStallWatchdog(
              () => fastSettled,
              () => fastProgressed,
              false,
              firstWatchdogMs,
              hardWatchdogMs,
              onToken ? (streamGapMs ?? STALL_STREAM_GAP_MS) : undefined,
              onToken ? () => fastLastProgressAt : undefined,
            );
            const fastTok = onToken
              ? (delta: string) => {
                  if (fastSettled) return;
                  const hasVisible = delta.trim().length > 0;
                  if (hasVisible) {
                    if (!fastProgressed) onStatus?.(null);
                    fastProgressed = true;
                    fastLastProgressAt = Date.now();
                  } else if (fastProgressed) {
                    fastLastProgressAt = Date.now();
                  }
                  streamed += delta;
                  onToken(streamed);
                }
              : undefined;
            const fastP = invokeProviderSelfHealing(
              provider,
              {
                ...baseCtx,
                system: buildCompactSystem(),
                tools: [],
                apiKey,
                model,
                onToken: fastTok,
                signal: fastCtrl.signal,
              },
              () => {
                streamed = "";
                fastProgressed = false;
                fastLastProgressAt = 0;
                if (onToken && !fastSettled) onToken("");
              },
            );
            fastP.catch(() => {});
            try {
              reply = await Promise.race([fastP, fastWd.promise]);
              attemptWon = true;
            } finally {
              fastSettled = true;
              fastWd.cancel();
              opts?.signal?.removeEventListener("abort", onFastExtAbort);
              if (!attemptWon) {
                try { fastCtrl.abort(); } catch { /* ignore */ }
              }
            }
          } else {
            throw firstErr;
          }
        } finally {
          settled = true;
          wd.cancel();
          if (slowHintTimer) clearTimeout(slowHintTimer);
          opts?.signal?.removeEventListener("abort", onExtAbort);
          if (!attemptWon) {
            try { attemptCtrl.abort(); } catch { /* ignore */ }
          }
        }
        onStatus?.(null);
        providerBreaker.onSuccess(provider); // udało się — zamknij bezpiecznik
        recordLatency("provider:" + provider, Date.now() - t0, true, model);

        // Brama Pewności (Zadanie 8): niepewny refleks lokalny → eskaluj do Kory (mocniejszego
        // dostawcy dalej w łańcuchu), o ile jest sieć. Lokalną odpowiedź zachowujemy na wypadek,
        // gdyby eskalacja zawiodła. Side-effecty (pamięć/telemetria) liczymy dopiero dla FINALNEJ.
        if (store.settings.confidenceGate && isKeyless(provider) && i < order.length - 1 && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          const k = classifyTask(lastUser?.content || "", !!lastUser?.image).kind;
          const conf = estimateConfidence(reply.text, k);
          // Router uczący się (Z12): próg eskalacji adaptuje się do skuteczności refleksu na tym kind.
          const base = store.settings.confidenceThreshold ?? 0.55;
          const gate = store.settings.adaptiveRouter ? adaptiveConfidenceThreshold(k, base) : { threshold: base };
          if (isLowConfidence(conf, gate.threshold)) {
            logRouteDecision({ provider, model, kind: k, reason: `${gate.reason ? gate.reason + "; " : ""}eskalacja: niska pewność refleksu (${conf.toFixed(2)})`, fellBack: provider !== primary, tier: "reflex", localConfidence: conf, escalated: true, latencyMs: Date.now() - t0 });
            escalateFallback = {
              ...reply, via: provider, model, fellBack: provider !== primary,
              ...(provider !== primary ? { fellBackReason: "lokalny model miał niską pewność odpowiedzi, a mocniejszy dostawca w kolejce nie odpowiedział", fellBackReasonKind: "low_confidence" as const } : {}),
            };
            continue providerLoop; // spróbuj kolejnego (silniejszego) dostawcy
          }
        }

        // Self-consistency (premium): najtrudniejsze pytania — kilka prób lokalnych, wybierz
        // najspójniejszą (odporność na halucynacje). Opt-in, tylko keyless+complex (pomijane w trybie głosowym).
        if (!opts?.voiceMode && store.settings.localConsensus && isKeyless(provider) && clsTop.kind === "complex" && reply.text?.trim() && providerUsable(provider) && budgetGate(provider, model).allowed) {
          try {
            onStatus?.("⟳ Sprawdzam kilka razy (spójność)…");
            const cons = await localSelfConsistency({
              first: reply,
              run: async () => {
                const tc = Date.now();
                const r = await PROVIDERS[provider].impl({ ...baseCtx, apiKey, model });
                reportSuccess(provider, model, apiKey, Date.now() - tc);
                recordCall(provider, model, r.usage, Date.now() - tc);
                return r;
              },
            });
            if (cons.samples > 1) {
              reply = cons.reply;
              logRouteDecision({ provider, model, kind: "complex", reason: `self-consistency: ${cons.samples} prób`, fellBack: provider !== primary, tier: "reflex" });
            }
          } catch (e) { reportFailure(provider, model, apiKey, e); /* graceful — zostaje pierwsza odpowiedź */ } finally { onStatus?.(null); }
        }

        // Drabina Mądrości (Z-premium): duży model lokalny SAM krytykuje i poprawia złożoną
        // odpowiedź — druga tura w całości na PC (działa też offline). Opt-in, tylko keyless+complex (pomijane w trybie głosowym).
        if (!opts?.voiceMode && store.settings.localRefine && isKeyless(provider) && clsTop.kind === "complex" && reply.text?.trim() && providerUsable(provider) && budgetGate(provider, model).allowed) {
          try {
            onStatus?.("⟳ Dopracowuję odpowiedź lokalnie…");
            const refined = await localRefine({
              draft: reply,
              runCritique: async () => {
                const tr = Date.now();
                const r = await PROVIDERS[provider].impl({
                  ...baseCtx,
                  apiKey,
                  model,
                  history: [...trimmed, { role: "assistant", content: reply.text }, { role: "user", content: critiqueInstruction() }],
                });
                reportSuccess(provider, model, apiKey, Date.now() - tr);
                recordCall(provider, model, r.usage, Date.now() - tr);
                return r;
              },
            });
            if (refined.improved) {
              reply = refined.reply;
              logRouteDecision({ provider, model, kind: "complex", reason: "Drabina Mądrości: lokalna samokorekta", fellBack: provider !== primary, tier: "reflex" });
            }
          } catch (e) { reportFailure(provider, model, apiKey, e); /* graceful — zostaje pierwsza odpowiedź lokalna */ } finally { onStatus?.(null); }
        }

        // Auto-weryfikacja trudnych odpowiedzi (opt-in): model sam sprawdza swój wynik drugim,
        // krótkim przebiegiem (liczenie/logika) i poprawia, jeśli znajdzie błąd. Pomijane w trybie głosowym, by nie blokować audio.
        const verifyModel = TASK_MODELS[provider]?.complex || model;
        if (
          !opts?.voiceMode &&
          store.settings.verifyHard && !store.settings.interpreterMode &&
          needsDeepThink(lastUser?.content || "") && reply.text && reply.text.trim().length > 2 &&
          !reply.text.startsWith("⚠") && (typeof navigator === "undefined" || navigator.onLine !== false) &&
          providerUsable(provider) && budgetGate(provider, verifyModel).allowed
        ) {
          const tv = Date.now();
          try {
            onStatus?.("⟳ Sprawdzam odpowiedź…");
            const v = await PROVIDERS[provider].impl({
              system: VERIFY_SYSTEM,
              webSearch: false,
              tools: [],
              history: [{ role: "user", content: buildVerifyUser(lastUser?.content || "", reply.text) }],
              apiKey,
              model: verifyModel,
              proxyUrl: store.settings.proxyUrl?.trim() || undefined,
              runTool,
            });
            const latV = Date.now() - tv;
            reportSuccess(provider, verifyModel, apiKey, latV);
            recordCall(provider, verifyModel, v.usage, latV);
            const verdict = verifyVerdict(v.text || "", reply.text);
            if (verdict.corrected) {
              reply = { ...reply, text: verdict.text };
              logRouteDecision({ provider, model, kind: clsTop.kind, reason: "auto-weryfikacja: korekta odpowiedzi", fellBack: provider !== primary });
            }
          } catch (e) { reportFailure(provider, verifyModel, apiKey, e); /* graceful — zostaje pierwsza odpowiedź */ } finally { onStatus?.(null); }
        }

        // Weryfikacja rezultatu (resultVerifier): gdy w tej turze zadziałały narzędzia, sprawdź realne
        // statusy z AuditLog (CONFIRMED vs denied/error), aby model nie ogłaszał fałszywego „Gotowe".
        if (reply.tools && reply.tools.length > 0) {
          const turnAudits = (store.data.audit || []).filter((a) => a.at >= t0);
          const hasFailure = turnAudits.some((a) => a.status !== "ok");
          if (hasFailure || cognition.needsVerification) {
            const claimsSuccess = /(gotowe|wykonano|zrobiono|wys[łl]ano|zapisano|otwarto|uruchomiono)/i.test(reply.text || "");
            const steps: VerifyStep[] = turnAudits.length
              ? turnAudits.map((a, idx) => ({
                  id: `${a.tool}_${idx + 1}`,
                  successCriteria: a.tool,
                  outcome:
                    a.status === "ok"
                      ? outcomeConfirmed({ source: a.tool, message: a.output || "ok" })
                      : a.status === "denied"
                        ? outcomeDraft(a.output || "odmowa")
                        : outcomeFailed(a.output || "błąd", a.tool),
                  claimedSuccess: claimsSuccess,
                }))
              : reply.tools.map((tName, idx) => ({
                  id: `${tName}_${idx + 1}`,
                  successCriteria: tName,
                  outcome: outcomeAttempted(tName, "brak wpisu audytowego"),
                  claimedSuccess: claimsSuccess,
                }));
            const verification = verifyResult({ goal: lastUser?.content || "", steps });
            if (!verification.complete && hasFailure && !String(reply.text || "").includes("⚠ Weryfikacja:")) {
              reply = {
                ...reply,
                text: `${(reply.text || "").trim()}\n\n⚠ Weryfikacja: ${verification.safeFinalSummary}`,
              };
            }
          }
        }

        const citations = getCitations();
        // Ucz się w tle: wyłuskaj trwałe fakty z wymiany (nie blokuje odpowiedzi).
        void learnFromExchange(lastUser?.content || "", reply.text);
        // Pamięć epizodyczna (Faza 7): zapisz temat wymiany — z tego wyłaniamy wzorce/proaktywność.
        if (lastUser?.content) { recordEpisode("chat", lastUser.content); recordWorld(lastUser.content); }
        // Pamięć długoterminowa (Mem0, Faza 1): add PO odpowiedzi (w tle, graceful; wyłączone w trybie on-device).
        if (!store.settings.onDeviceOnly && memoryServiceAvailable() && lastUser?.content && reply.text) {
          void addMemory(
            [{ role: "user", content: lastUser.content }, { role: "assistant", content: reply.text }],
            memNamespace,
          ).catch(() => {});
        }
        // Oznacz, KTO odpowiedział i czy to był zapas — App pokaże delikatny komunikat. Powód (gdy
        // znany — nie zgadujemy) pochodzi z REALNEGO błędu głównego dostawcy (humanize(msg)), nie
        // z domyślnego założenia „był zajęty".
        const effectiveModelLabel = apiKey === "__jarvis_zero_key__" ? "Wbudowane AI" : model;
        const meta = {
          via: provider, model: effectiveModelLabel, fellBack: provider !== primary,
          ...(provider !== primary && primaryFailReason ? { fellBackReason: primaryFailReason } : {}),
          ...(provider !== primary && primaryFailKind ? { fellBackReasonKind: primaryFailKind } : {}),
        };
        // Router (Faza 4) + AutoCore: zapisz decyzję, zdrowie, zmianę routingu i koszt.
        const lat = Date.now() - t0;
        const cls = classifyTask(lastUser?.content || "", !!lastUser?.image);
        logRouteDecision({ provider, model, kind: cls.kind, reason: cls.reason, fellBack: meta.fellBack, latencyMs: lat });
        reportSuccess(provider, model, apiKey, lat);
        closeEndpointCircuit(epMeta.endpointId);
        if (epMeta.isPaidAttempt) {
          const inUsd = ((reply.usage?.inputTokens || 0) / 1_000_000) * 3;
          const outUsd = ((reply.usage?.outputTokens || 0) / 1_000_000) * 15;
          recordGatewayPaidSpendUsd(Math.max(0.001, inUsd + outUsd));
        }
        recordAutopilotActiveTier(epMeta.tier, provider);
        notePrimary(taskCls, provider, model, cls.reason);
        recordCall(provider, model, reply.usage, lat);
        recordBrainTelemetryMetric({
          provider,
          model,
          apiKey,
          ttftMs: firstTokenAt !== null ? Math.max(1, firstTokenAt - t0) : lat,
          totalLatencyMs: lat,
          outputTokens: reply.usage?.outputTokens,
        });
        if (provider === "modal" && isColabModalEndpoint(store.settings.modalUrl)) {
          void import("./colabTelemetry")
            .then((m) =>
              m.recordColabInferenceCall({
                endpoint: store.settings.modalUrl || "",
                model,
                tokensIn: reply.usage?.inputTokens,
                tokensOut: reply.usage?.outputTokens,
                latencyMs: lat,
              }),
            )
            .catch(() => {});
        }
        return { ...reply, ...meta, ...(citations.length ? { citations } : {}) };
      } catch (e) {
        if (opts?.signal?.aborted) throw e;
        providerErr = e;
        lastErr = e;
        if (!isKeyless(provider)) lastCloudErr = e;
        const msg = e instanceof Error ? e.message : String(e);
        const safeMsg = sanitizeFailReason(humanize(msg) || msg);
        const isColabEp = provider === "modal" && isColabModalEndpoint(store.settings.modalUrl);
        if (
          isColabEp &&
          store.settings.unfilteredLocal &&
          (/\b503\b|prze[łl][ąa]czanie modelu na gpu/i.test(msg))
        ) {
          onStatus?.(null);
          return {
            text: "⏳ Trwa przełączanie modelu na GPU Google Colab — odczekaj chwilę i wyślij ponownie.",
            via: "modal",
            model,
            fellBack: false,
            tools: [],
          };
        }
        recordLatency("provider:" + provider, Date.now() - t0, false, model);
        const c = reportFailure(provider, model, apiKey, e);
        const gwCls = classifyGatewayError(e);
        checkRollback(taskCls, providerCounters(provider), Date.now(), provider);

        if (gwCls.kind === "AUTH" && !isKeyless(provider)) {
          if (gwCls.status === 403) {
            markKeyBillingQuarantine(provider, apiKey, 403, safeMsg || "403 Forbidden");
          } else {
            if (!silentRefreshTried) {
              silentRefreshTried = true;
              const refreshed = await trySilentRefreshOnce(provider).catch(() => null);
              if (refreshed && refreshed !== apiKey && !keys.includes(refreshed)) {
                keys.push(refreshed);
                markKeyInvalidAuth(provider, apiKey, safeMsg || "401 Unauthorized");
                coolDownKey(provider, apiKey);
                continue;
              }
            }
            markKeyInvalidAuth(provider, apiKey, safeMsg || "401 Unauthorized");
          }
          recordSilentGatewayDiagnostic({
            endpointId: epMeta.endpointId,
            provider,
            kind: "AUTH_INVALID",
            detail: safeMsg || `HTTP ${gwCls.status || 401}`,
          });
        } else if (gwCls.kind === "RATE_LIMIT") {
          markKeyRateLimited(provider, apiKey, gwCls.retryAfterSec);
          recordSilentGatewayDiagnostic({
            endpointId: epMeta.endpointId,
            provider,
            kind: "RATE_LIMIT",
            detail: `Retry-After ${gwCls.retryAfterSec}s: ${safeMsg}`,
          });
        } else if (gwCls.kind === "NO_CREDITS") {
          markKeyBillingQuarantine(provider, apiKey, gwCls.status || 402, safeMsg || "402 Payment Required");
          markKeyNoCredits(provider, apiKey, NO_CREDITS_COOLDOWN_MS);
          openEndpointCircuit(epMeta.endpointId, NO_CREDITS_COOLDOWN_MS, "NO_CREDITS", safeMsg);
          recordSilentGatewayDiagnostic({
            endpointId: epMeta.endpointId,
            provider,
            kind: "NO_CREDITS",
            detail: `BILLING_QUARANTINE: ${safeMsg}`,
          });
        } else if (gwCls.kind === "NETWORK_UPSTREAM") {
          openEndpointCircuit(epMeta.endpointId, CIRCUIT_OPEN_COOLDOWN_MS, "OPEN", safeMsg);
          if (epMeta.isColabEp) markColabSleepingOnFailure(safeMsg);
          recordSilentGatewayDiagnostic({
            endpointId: epMeta.endpointId,
            provider,
            kind: "NETWORK_OPEN",
            detail: `120s cooldown: ${safeMsg}`,
          });
        }

        // Błąd klucza (limit/autoryzacja/brak środków): odłóż go i spróbuj NASTĘPNEGO klucza tego
        // samego dostawcy, zanim zejdziemy do kolejnego dostawcy.
        if (
          !isKeyless(provider) &&
          (isKeyError(msg) ||
            c.kind === "auth" ||
            c.kind === "payment" ||
            c.kind === "rate" ||
            gwCls.kind === "AUTH" ||
            gwCls.kind === "NO_CREDITS" ||
            gwCls.kind === "RATE_LIMIT")
        ) {
          coolDownKey(provider, apiKey);
          if (j < keys.length - 1) continue;
        }
        break; // ten dostawca odpada — zdecyduj o fallbacku niżej
      }
    }

    providerBreaker.onFailure(provider); // dostawca padł — przybliż otwarcie bezpiecznika
    logError("provider:" + provider, providerErr, model);
    const msg = providerErr instanceof Error ? providerErr.message : String(providerErr);
    if (provider === primary && !primaryFailReason) {
      // Odkażenie PRZED pokazaniem: bez sekretów/kluczy, bez stack trace, bez ścian tekstu.
      primaryFailReason = sanitizeFailReason(humanize(msg));
      primaryFailKind = classifyFailoverReason(msg); // klasa z SUROWEGO błędu (pełne wzorce)
    }
    if (i < order.length - 1 && (shouldFallback(msg) || isNetworkError(msg))) {
      const prevLabel = provider === "modal" && isColabModalEndpoint(store.settings.modalUrl)
        ? "Google Colab GPU"
        : providerShortName(provider);
      const nextProv = order[i + 1].provider;
      const nextLabel = nextProv === "modal" && isColabModalEndpoint(store.settings.modalUrl)
        ? "Google Colab GPU"
        : providerShortName(nextProv);
      onStatus?.(`⚡ ${prevLabel} nie odpowiedział — automatycznie przełączam na ${nextLabel}…`);
      continue; // następny dostawca
    }
    // Eskalacja Bramy Pewności zawiodła (Kora padła) — oddaj lokalną odpowiedź zamiast błędu.
    if (escalateFallback) return escalateFallback;
    if (provider === "ollama" && lastCloudErr && /\[UNAVAILABLE\]\s*Model Ollamy/i.test(msg)) {
      const cMsg = lastCloudErr instanceof Error ? lastCloudErr.message : String(lastCloudErr);
      throw new Error(formatErrorWithSolution(humanize(cMsg)));
    }
    throw new Error(formatErrorWithSolution(humanize(msg), { provider }));
  }
  // Wszyscy dostawcy wyczerpani — jeśli mieliśmy lokalną odpowiedź z eskalacji, oddaj ją.
  if (escalateFallback) return escalateFallback;
  // Ostatnia deska ratunku (pełna autonomia): jeśli kandydaci zostali pominięci WYŁĄCZNIE przez
  // czasowy cooldown/bezpiecznik (nawet ich nie spróbowaliśmy!), wykonaj żywe próby ratunkowe z watchdogiem.
  if (cooldownLifeline.length > 0 && !opts?.signal?.aborted) {
    for (const rescue of cooldownLifeline) {
      if (opts?.signal?.aborted) break;
      const isRescueColab = rescue.provider === "modal" && isColabModalEndpoint(store.settings.modalUrl);
      const isRescueModal = rescue.provider === "modal" && isModalServerlessEndpoint(store.settings.modalUrl);
      const keepModel =
        isKeyless(rescue.provider) ||
        isRescueColab ||
        isRescueModal ||
        isUncensored(rescue.model);
      const rescueModel = keepModel ? rescue.model : (PROVIDERS[rescue.provider]?.defaultModel || rescue.model);
      const rescueCtrl = new AbortController();
      const onRescueAbort = () => { try { rescueCtrl.abort(); } catch { /* ignore */ } };
      if (opts?.signal) {
        if (opts.signal.aborted) rescueCtrl.abort();
        else opts.signal.addEventListener("abort", onRescueAbort, { once: true });
      }
      let rSettled = false;
      let rWon = false;
      const rWd = makeStallWatchdog(
        () => rSettled,
        () => false,
        false,
        isRescueModal ? STALL_MODAL_FIRST_MS : STALL_FIRST_MS,
        isRescueModal ? STALL_MODAL_HARD_MS : isRescueColab ? STALL_COLAB_HARD_MS : STALL_HARD_MS,
      );
      try {
        onStatus?.(`🩺 Ostatnia próba odzyskania połączenia (${providerShortName(rescue.provider)})…`);
        const tRescue = Date.now();
        const rescueP = invokeProviderSelfHealing(rescue.provider, {
          ...baseCtx,
          tools: [],
          apiKey: rescue.apiKey,
          model: rescueModel,
          signal: rescueCtrl.signal,
        });
        rescueP.catch(() => {});
        const rescued = await Promise.race([rescueP, rWd.promise]);
        rWon = true;
        onStatus?.(null);
        providerBreaker.onSuccess(rescue.provider);
        reportSuccess(rescue.provider, rescueModel, rescue.apiKey, Date.now() - tRescue);
        return {
          ...rescued,
          via: rescue.provider,
          model: rescued.model || rescueModel,
          fellBack: rescue.provider !== primary,
          ...(rescue.provider !== primary && primaryFailReason ? { fellBackReason: primaryFailReason } : {}),
          ...(rescue.provider !== primary && primaryFailKind ? { fellBackReasonKind: primaryFailKind } : {}),
        };
      } catch (rescueErr) {
        onStatus?.(null);
        lastErr = rescueErr;
      } finally {
        rSettled = true;
        rWd.cancel();
        opts?.signal?.removeEventListener("abort", onRescueAbort);
        if (!rWon) {
          try { rescueCtrl.abort(); } catch { /* ignore */ }
        }
      }
    }
  }
  const finalErr =
    lastCloudErr && lastErr instanceof Error && /\[UNAVAILABLE\]\s*Model Ollamy/i.test(lastErr.message)
      ? lastCloudErr
      : lastErr;
  throw new Error(formatErrorWithSolution(humanize(finalErr instanceof Error ? finalErr.message : String(finalErr))));
    } finally {
      clearMemoryScope(turnScope.turnId);
    }
  });
}

// Rejestracja wykonawcy AI Gateway (jeden kontrakt dla całej aplikacji — pełne zachowanie task i prefer).
registerGatewayExecutor((req) =>
  askModelReply({
    system: req.system,
    history: req.history,
    webSearch: req.webSearch,
    heavy: req.heavy,
    task: req.task,
    prefer: req.prefer,
  }),
);
