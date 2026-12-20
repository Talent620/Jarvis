/**
 * JARVIS UnifiedLLMGateway — Lokalna bramka AI z Circuit Breakerem i Zero-Crash Policy
 *
 * Cała aplikacja rozmawia z jednym abstrakcyjnym interfejsem, niezależnie od aktualnego backendu:
 *  - connectTimeout: max 1500 ms dla serwerów zdalnych/Colab/Ollama, max 3000 ms dla chmury API.
 *  - Błąd sieciowy (`ECONNREFUSED`, `ETIMEDOUT`, `502`, `503`, `504`) -> endpoint oznaczony jako
 *    `OPEN (COOLDOWN)` na 120 sekund, natychmiastowe przekierowanie (< 50 ms) do kolejnego kandydata.
 *  - `401 Unauthorized` / `403 Forbidden`: 1x próba cichego odświeżenia tokenu w tle (`SilentTokenRefresher`);
 *    jeśli się nie uda -> `INVALID_AUTH`, cichy odkażony log i przejście na kolejnego dostawcę.
 *  - `429 Too Many Requests`: rotacja na kolejny klucz / poziom niżej w kaskadzie z cooldownem wg
 *    `Retry-After` (domyślnie 60 s).
 *  - `402 Payment Required` / brak środków: stan `NO_CREDITS` (30 min cooldown + okresowy probe w tle)
 *    i bezszwowe przełączenie na inny zasób bez crasha.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — zero lookbehind i zero `\p{...}`.
 */

import { store } from "./store";
import { PROVIDERS } from "./providers/registry";
import { sanitizeFailReason, humanize } from "./aiHelpers";
import { coolDownKey } from "./keys";
import { reportFailure, reportSuccess, retryAfterOf, statusOf } from "./autocore/health";
import { recordGeminiRateLimit } from "./globalCostLedger";
import {
  markKeyBillingQuarantine,
  markKeyInvalidAuth,
  markKeyNoCredits,
  markKeyRateLimited,
  markKeyRecovered,
  recordKeyUsageHit,
  trySilentRefreshOnce,
} from "./credentialVault";
import { markColabSleepingOnFailure } from "./colabZeroTouchDiscovery";
import {
  buildFrontierCascade,
  recordGatewayPaidSpendUsd,
  verifyPaidBurstPreFlight,
  type CascadeCandidate,
  type CascadeTier,
} from "./frontierCascadeRouter";
import { recordAutopilotActiveTier } from "./autopilotStatus";
import type { TaskClass } from "./autocore/router";
import type { AskCtx, JarvisReply, Msg, ProviderId } from "./providers/types";
import type { ToolDef } from "./tools";

export type EndpointCircuitState = "CLOSED" | "OPEN" | "NO_CREDITS" | "INVALID_AUTH";

export interface EndpointBreakerRecord {
  endpointId: string;
  state: EndpointCircuitState;
  until: number;
  lastError?: string;
  updatedAt: number;
}

export interface SilentGatewayLogEntry {
  at: number;
  endpointId: string;
  provider: ProviderId;
  kind: "NETWORK_OPEN" | "AUTH_INVALID" | "RATE_LIMIT" | "NO_CREDITS" | "PREFLIGHT_SKIP";
  detail: string;
}

export interface GatewayCallRequest {
  system: string;
  history: Msg[];
  webSearch?: boolean;
  tools?: ToolDef[];
  task?: TaskClass;
  criticalReasoning?: boolean;
  fastAuxiliary?: boolean;
  needsVision?: boolean;
  signal?: AbortSignal;
  onToken?: (delta: string) => void;
  onStatus?: (status: string) => void;
  runTool?: (name: string, input: unknown) => Promise<string>;
  /** Opcjonalny wstrzyknięty wykonawca + fetch do testów Chaos i izolacji E2E. */
  invoker?: (candidate: CascadeCandidate, ctx: AskCtx) => Promise<JarvisReply>;
  fetchImpl?: typeof fetch;
  now?: number;
}

export interface GatewayExecutionResult {
  reply: JarvisReply;
  tier: CascadeTier;
  endpointId: string;
  attempts: number;
  failoverMs: number;
  reroutes: Array<{ from: string; reason: string; status?: number }>;
}

export const CIRCUIT_OPEN_COOLDOWN_MS = 120_000; // 120 s
export const NO_CREDITS_COOLDOWN_MS = 30 * 60_000; // 30 min
export const DEFAULT_RETRY_AFTER_SEC = 60;

const breakers = new Map<string, EndpointBreakerRecord>();
const silentDiagnostics: SilentGatewayLogEntry[] = [];
const backgroundCreditTimers = new Map<string, ReturnType<typeof setTimeout>>();
const activeGatewayAbortControllers = new Set<AbortController>();

/**
 * Przerywa wszystkie aktywnie trwające żądania w UnifiedLLMGateway (np. na sygnał Duplex Voice Barge-In).
 */
export function abortActiveUnifiedGatewayCalls(reason = "barge_in"): number {
  let aborted = 0;
  activeGatewayAbortControllers.forEach((ctrl) => {
    if (!ctrl.signal.aborted) {
      try {
        (ctrl as AbortController & { abort: (r?: unknown) => void }).abort(reason);
      } catch {
        ctrl.abort();
      }
      aborted += 1;
    }
  });
  activeGatewayAbortControllers.clear();
  return aborted;
}

let activeBadgeState: { tier: CascadeTier; provider?: ProviderId } = { tier: "TIER1_FREE_SOTA" };

export function recordSilentGatewayDiagnostic(entry: Omit<SilentGatewayLogEntry, "at">): void {
  silentDiagnostics.push({
    ...entry,
    detail: sanitizeFailReason(entry.detail),
    at: Date.now(),
  });
  if (silentDiagnostics.length > 60) {
    silentDiagnostics.splice(0, silentDiagnostics.length - 60);
  }
}

export function getSilentGatewayDiagnostics(): SilentGatewayLogEntry[] {
  return [...silentDiagnostics];
}

export function getEndpointBreakerState(endpointId: string, now = Date.now()): EndpointBreakerRecord | null {
  const rec = breakers.get(endpointId);
  if (!rec) return null;
  if (rec.until <= now && rec.state !== "INVALID_AUTH") {
    breakers.delete(endpointId);
    return null;
  }
  return rec;
}

export function isEndpointCircuitBlocked(endpointId: string, now = Date.now()): boolean {
  const rec = getEndpointBreakerState(endpointId, now);
  return Boolean(rec && rec.until > now);
}

export function openEndpointCircuit(
  endpointId: string,
  durationMs: number,
  state: EndpointCircuitState,
  lastError?: string,
  now = Date.now(),
): void {
  breakers.set(endpointId, {
    endpointId,
    state,
    until: state === "INVALID_AUTH" ? Number.MAX_SAFE_INTEGER : now + durationMs,
    lastError: lastError ? sanitizeFailReason(lastError) : undefined,
    updatedAt: now,
  });
}

export function closeEndpointCircuit(endpointId: string): void {
  breakers.delete(endpointId);
}

export type ClassifiedGatewayFailure =
  | { kind: "AUTH"; status: number }
  | { kind: "RATE_LIMIT"; status: number; retryAfterSec: number }
  | { kind: "NO_CREDITS"; status: number }
  | { kind: "NETWORK_UPSTREAM"; status?: number }
  | { kind: "UNKNOWN_FATAL"; status?: number };

/**
 * Czysta klasyfikacja błędu odpowiedzi modelu pod politykę Circuit Breakera.
 */
export function classifyGatewayError(err: unknown, now = Date.now()): ClassifiedGatewayFailure {
  const status = statusOf(err);
  const msg = err instanceof Error ? err.message : String(err || "");
  const code = String((err as { code?: unknown })?.code || "");

  if (status === 402 || /payment required|insufficient.{0,12}(?:credit|fund|balance)|credit balance|brak środków/i.test(msg)) {
    return { kind: "NO_CREDITS", status: status || 402 };
  }
  if (status === 401 || status === 403 || /unauthorized|forbidden|invalid.?api.?key|api key not valid|invalid authentication/i.test(msg)) {
    return { kind: "AUTH", status: status || 401 };
  }
  if (status === 429 || /rate.?limit|too many requests|quota exceeded/i.test(msg)) {
    const ra = retryAfterOf(err, now);
    const retryAfterSec = ra !== undefined && ra > 0 ? Math.ceil(ra) : DEFAULT_RETRY_AFTER_SEC;
    return { kind: "RATE_LIMIT", status: status || 429, retryAfterSec };
  }
  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 520 ||
    status === 521 ||
    status === 522 ||
    status === 523 ||
    status === 524 ||
    status === 529 ||
    status === 530 ||
    /^(?:ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|EAI_AGAIN)$/i.test(code) ||
    /\b(?:ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|502|503|504|52\d|530)\b|connect timeout|stream stalled|failed to fetch|load failed|fetch failed|network|cloudflare|tunnel|overloaded|service unavailable|bad gateway|gateway timeout|milczy|przekroczono czas/i.test(msg)
  ) {
    return { kind: "NETWORK_UPSTREAM", ...(status ? { status } : {}) };
  }
  return { kind: "UNKNOWN_FATAL", ...(status ? { status } : {}) };
}

function scheduleBackgroundCreditProbe(
  candidate: CascadeCandidate,
  fetchImpl: typeof fetch,
): void {
  if (candidate.provider !== "openrouter") return;
  if (backgroundCreditTimers.has(candidate.endpointId)) return;
  const timer = setTimeout(() => {
    backgroundCreditTimers.delete(candidate.endpointId);
    void verifyPaidBurstPreFlight(candidate, fetchImpl).then((pf) => {
      if (pf.allowed) {
        closeEndpointCircuit(candidate.endpointId);
        markKeyRecovered(candidate.provider, candidate.apiKey);
      }
    }).catch(() => {});
  }, 5 * 60_000);
  const t = timer as unknown as { unref?: () => void };
  if (typeof t?.unref === "function") t.unref();
  backgroundCreditTimers.set(candidate.endpointId, timer);
}

export function getLastGatewayActiveState(): { tier: CascadeTier; provider?: ProviderId } {
  return { ...activeBadgeState };
}

/**
 * Główna metoda bramki UnifiedLLMGateway: wykonuje zapytanie w kaskadzie z zachowaniem
 * SOTA Quality Floor, szybkiego failoveru (< 50 ms po błędzie), cichego odświeżania 401 i zero-crash policy.
 */
export async function executeWithUnifiedGateway(
  req: GatewayCallRequest,
): Promise<GatewayExecutionResult> {
  const now = req.now ?? Date.now();
  const fetchImpl = req.fetchImpl ?? fetch;
  const reroutes: Array<{ from: string; reason: string; status?: number }> = [];
  let lastFailoverStart = 0;
  let measuredFailoverMs = 0;
  let attempts = 0;

  const candidates = buildFrontierCascade({
    history: req.history,
    task: req.task,
    criticalReasoning: req.criticalReasoning,
    fastAuxiliary: req.fastAuxiliary,
    needsVision: req.needsVision,
    now,
    isEndpointBlockedFn: (eid, t) => isEndpointCircuitBlocked(eid, t),
  });

  if (!candidates.length) {
    throw new Error("Brak skonfigurowanych zasobów AI (online ani lokalnej Ollamy).");
  }

  const callCtrl = new AbortController();
  const onExternalAbort = () => {
    if (!callCtrl.signal.aborted) callCtrl.abort();
  };
  if (req.signal) {
    if (req.signal.aborted) {
      throw new Error("aborted");
    }
    req.signal.addEventListener("abort", onExternalAbort, { once: true });
  }
  activeGatewayAbortControllers.add(callCtrl);

  let lastError: unknown = null;
  let firstFailedLabel = "";

  try {
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (callCtrl.signal.aborted || req.signal?.aborted) throw new Error("aborted");

    if (lastFailoverStart > 0 && measuredFailoverMs === 0) {
      measuredFailoverMs = Date.now() - lastFailoverStart;
    }

    // Pre-Flight Credit & Budget Guard przed płatnym ruchem (Tier 3)
    if (candidate.isPaid) {
      const preFlight = await verifyPaidBurstPreFlight(candidate, fetchImpl, now);
      if (!preFlight.allowed) {
        if (preFlight.reason === "INSUFFICIENT_CREDITS") {
          openEndpointCircuit(candidate.endpointId, NO_CREDITS_COOLDOWN_MS, "NO_CREDITS", "Low OpenRouter credit", now);
          markKeyNoCredits(candidate.provider, candidate.apiKey, NO_CREDITS_COOLDOWN_MS, now);
          scheduleBackgroundCreditProbe(candidate, fetchImpl);
        }
        recordSilentGatewayDiagnostic({
          endpointId: candidate.endpointId,
          provider: candidate.provider,
          kind: "PREFLIGHT_SKIP",
          detail: preFlight.reason || "PREFLIGHT_BLOCKED",
        });
        reroutes.push({ from: candidate.label, reason: preFlight.reason || "PREFLIGHT_BLOCKED" });
        continue;
      }
    }

    const executeCandidate = async (activeKey: string): Promise<JarvisReply> => {
      attempts += 1;
      const ctx: AskCtx = {
        apiKey: activeKey,
        model: candidate.model,
        system: req.system,
        webSearch: Boolean(req.webSearch),
        tools: req.tools || [],
        history: req.history,
        proxyUrl: candidate.tier === "TIER2_COLAB_GPU" || candidate.tier === "TIER4_LOCAL_SURVIVAL"
          ? undefined
          : store.settings.proxyUrl?.trim() || undefined,
        onToken: req.onToken,
        signal: callCtrl.signal,
        runTool: req.runTool,
        connectTimeoutMs: candidate.connectTimeoutMs,
        fastFailover: candidates.length > 1,
      };
      if (req.invoker) {
        return req.invoker(candidate, ctx);
      }
      return PROVIDERS[candidate.provider].impl(ctx);
    };

    const tCall = Date.now();
    try {
      recordKeyUsageHit(candidate.provider, candidate.apiKey, tCall);
      const reply = await executeCandidate(candidate.apiKey);
      reportSuccess(candidate.provider, candidate.model, candidate.apiKey, Date.now() - tCall, tCall);
      closeEndpointCircuit(candidate.endpointId);
      if (candidate.isPaid) {
        const inUsd = ((reply.usage?.inputTokens || 0) / 1_000_000) * 3;
        const outUsd = ((reply.usage?.outputTokens || 0) / 1_000_000) * 15;
        recordGatewayPaidSpendUsd(Math.max(0.001, inUsd + outUsd), tCall);
      }
      activeBadgeState = { tier: candidate.tier, provider: candidate.provider };
      recordAutopilotActiveTier(candidate.tier, candidate.provider);
      return {
        reply: {
          ...reply,
          via: candidate.provider,
          model: reply.model || candidate.model,
          fellBack: reroutes.length > 0,
          ...(reroutes.length > 0
            ? {
                fellBackReason: firstFailedLabel
                  ? `${firstFailedLabel}: ${reroutes[0].reason}`
                  : reroutes[0].reason,
              }
            : {}),
        },
        tier: candidate.tier,
        endpointId: candidate.endpointId,
        attempts,
        failoverMs: measuredFailoverMs,
        reroutes,
      };
    } catch (err) {
      if (callCtrl.signal.aborted || req.signal?.aborted) throw err;
      const errNow = Date.now();
      const cls = classifyGatewayError(err, errNow);
      const msg = err instanceof Error ? err.message : String(err || "");
      const safeReason = sanitizeFailReason(humanize(msg) || cls.kind);
      if (!firstFailedLabel) firstFailedLabel = candidate.label;
      lastError = err;

      if (cls.kind === "AUTH") {
        // 1x ciche odświeżenie tokenu w tle zanim wykluczymy klucz
        const refreshed = await trySilentRefreshOnce(candidate.provider).catch(() => null);
        if (refreshed && refreshed !== candidate.apiKey) {
          try {
            const retriedReply = await executeCandidate(refreshed);
            reportSuccess(candidate.provider, candidate.model, refreshed, Date.now() - tCall);
            closeEndpointCircuit(candidate.endpointId);
            activeBadgeState = { tier: candidate.tier, provider: candidate.provider };
            recordAutopilotActiveTier(candidate.tier, candidate.provider);
            return {
              reply: {
                ...retriedReply,
                via: candidate.provider,
                model: retriedReply.model || candidate.model,
                fellBack: reroutes.length > 0,
              },
              tier: candidate.tier,
              endpointId: candidate.endpointId,
              attempts,
              failoverMs: measuredFailoverMs,
              reroutes,
            };
          } catch (retryErr) {
            lastError = retryErr;
          }
        }
        if (cls.status === 403) {
          markKeyBillingQuarantine(candidate.provider, candidate.apiKey, 403, safeReason, errNow);
        } else {
          markKeyInvalidAuth(candidate.provider, candidate.apiKey, safeReason);
        }
        reportFailure(candidate.provider, candidate.model, candidate.apiKey, err, errNow);
        openEndpointCircuit(candidate.endpointId, CIRCUIT_OPEN_COOLDOWN_MS, "INVALID_AUTH", safeReason, errNow);
        recordSilentGatewayDiagnostic({
          endpointId: candidate.endpointId,
          provider: candidate.provider,
          kind: "AUTH_INVALID",
          detail: safeReason,
        });
        reroutes.push({ from: candidate.label, reason: safeReason, status: cls.status });
        lastFailoverStart = Date.now();
        req.onStatus?.(`⚡ Odświeżam ścieżkę (${candidate.label}) → kolejny SOTA…`);
        continue;
      }

      if (cls.kind === "RATE_LIMIT") {
        if (candidate.provider === "gemini") {
          recordGeminiRateLimit();
        }
        markKeyRateLimited(candidate.provider, candidate.apiKey, cls.retryAfterSec, errNow);
        coolDownKey(candidate.provider, candidate.apiKey);
        reportFailure(candidate.provider, candidate.model, candidate.apiKey, err, errNow);
        recordSilentGatewayDiagnostic({
          endpointId: candidate.endpointId,
          provider: candidate.provider,
          kind: "RATE_LIMIT",
          detail: `Retry-After ${cls.retryAfterSec}s: ${safeReason}`,
        });
        reroutes.push({ from: candidate.label, reason: safeReason, status: cls.status });
        lastFailoverStart = Date.now();
        req.onStatus?.(`⚡ Limit zapytań (${candidate.label}) → rotuję klucz / kolejny SOTA…`);
        continue;
      }

      if (cls.kind === "NO_CREDITS") {
        markKeyBillingQuarantine(candidate.provider, candidate.apiKey, cls.status || 402, safeReason, errNow);
        markKeyNoCredits(candidate.provider, candidate.apiKey, NO_CREDITS_COOLDOWN_MS, errNow);
        openEndpointCircuit(candidate.endpointId, NO_CREDITS_COOLDOWN_MS, "NO_CREDITS", safeReason, errNow);
        reportFailure(candidate.provider, candidate.model, candidate.apiKey, err, errNow);
        scheduleBackgroundCreditProbe(candidate, fetchImpl);
        recordSilentGatewayDiagnostic({
          endpointId: candidate.endpointId,
          provider: candidate.provider,
          kind: "NO_CREDITS",
          detail: `30m cooldown: ${safeReason}`,
        });
        reroutes.push({ from: candidate.label, reason: safeReason, status: cls.status });
        lastFailoverStart = Date.now();
        req.onStatus?.(`⚡ Brak środków (${candidate.label}) → przełączam na dostępny zasób…`);
        continue;
      }

      if (cls.kind === "NETWORK_UPSTREAM") {
        openEndpointCircuit(candidate.endpointId, CIRCUIT_OPEN_COOLDOWN_MS, "OPEN", safeReason, errNow);
        reportFailure(candidate.provider, candidate.model, candidate.apiKey, err, errNow);
        if (candidate.tier === "TIER2_COLAB_GPU") {
          markColabSleepingOnFailure(safeReason, errNow);
        }
        recordSilentGatewayDiagnostic({
          endpointId: candidate.endpointId,
          provider: candidate.provider,
          kind: "NETWORK_OPEN",
          detail: `120s cooldown: ${safeReason}`,
        });
        reroutes.push({ from: candidate.label, reason: safeReason, status: cls.status });
        lastFailoverStart = Date.now();
        req.onStatus?.(`⚡ ${candidate.label} nie odpowiedział — natychmiast przełączam…`);
        continue;
      }

      // Nieznany błąd nienależący do sieci/auth/rate/credits: rzuć wprost przy ostatnim lub krytycznym błędzie żądania
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Wszystkie zasoby AI są chwilowo niedostępne.");
  } finally {
    activeGatewayAbortControllers.delete(callCtrl);
    if (req.signal) {
      try {
        req.signal.removeEventListener("abort", onExternalAbort);
      } catch {
        /* ignore */
      }
    }
  }
}

export function resetUnifiedGatewayForTests(): void {
  breakers.clear();
  silentDiagnostics.length = 0;
  for (const t of backgroundCreditTimers.values()) clearTimeout(t);
  backgroundCreditTimers.clear();
  abortActiveUnifiedGatewayCalls("reset_tests");
  activeBadgeState = { tier: "TIER1_FREE_SOTA" };
}
