/**
 * JARVIS FORGE — Project Omega 2147: Unified Infinity Router.
 *
 * Scala `provider-registry.mjs`, `quota-engine.mjs`, `providers.mjs`, `model-catalog-router.mjs`
 * oraz `cli-harnesses.mjs` pod 4 twardymi, fail-closed trybami:
 *   - `FREE_LOCK`    (0,00 PLN — wyłącznie `local` + zweryfikowane `free_api`, OpenRouter `:free`)
 *   - `LOCAL_ONLY`   (0 bajtów poza komputer / LAN — twarda blokada chmury i sieci)
 *   - `SUBSCRIPTION` (oficjalne subskrypcje CLI/OAuth + `local`)
 *   - `HYBRID`       (darmowa baza + eskalacja do płatnych wyłącznie w zatwierdzonym budżecie)
 */
import {
  INFINITY_MODE_META,
  INFINITY_MODES,
  infinityModeToCostPolicy,
  isAllowedInInfinityMode,
} from "./provider-registry.mjs";
import { routeForgeModelByComplexity } from "./model-catalog-router.mjs";

/** Wylicz exponential backoff z full jitter (ochrona przed burzą ponowień po 429/5xx). */
export function computeBackoffWithJitterMs(attempt = 0, baseMs = 600, maxMs = 20_000, randFn = Math.random) {
  const safeAttempt = Math.max(0, Math.min(10, Number(attempt) || 0));
  const ceiling = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const r = Math.max(0, Math.min(1, Number(randFn()) || 0.5));
  return Math.round(ceiling * (0.25 + r * 0.75));
}

export function createInfinityRouter({
  initialMode = "FREE_LOCK",
  providerPool = null,
  quotaEngine = null,
  getHarnesses = () => [],
} = {}) {
  let activeMode = INFINITY_MODES.includes(String(initialMode || "").toUpperCase())
    ? String(initialMode).toUpperCase()
    : "FREE_LOCK";

  const circuitState = new Map(); // providerId -> { failures, openedUntilMs }
  const CIRCUIT_THRESHOLD = 4;
  const CIRCUIT_OPEN_MS = 45_000;

  function getMode() {
    return activeMode;
  }

  function setMode(nextMode) {
    const norm = String(nextMode || "").trim().toUpperCase();
    if (!INFINITY_MODES.includes(norm)) {
      return { ok: false, error: `Nieznany tryb Infinity Mode "${nextMode}". Dozwolone: ${INFINITY_MODES.join(", ")}.` };
    }
    activeMode = norm;
    return {
      ok: true,
      mode: activeMode,
      meta: INFINITY_MODE_META[activeMode],
      costPolicy: infinityModeToCostPolicy(activeMode),
    };
  }

  function isCircuitOpen(providerId, nowMs = Date.now()) {
    const st = circuitState.get(String(providerId || "").toLowerCase());
    if (!st) return false;
    if (st.openedUntilMs > nowMs) return true;
    if (st.openedUntilMs > 0) {
      circuitState.set(String(providerId || "").toLowerCase(), { failures: 0, openedUntilMs: 0 });
    }
    return false;
  }

  function recordProviderHealth(providerId, ok, nowMs = Date.now()) {
    const pid = String(providerId || "").toLowerCase();
    if (!pid) return;
    if (ok) {
      circuitState.delete(pid);
      return;
    }
    const prev = circuitState.get(pid) || { failures: 0, openedUntilMs: 0 };
    const failures = prev.failures + 1;
    circuitState.set(pid, {
      failures,
      openedUntilMs: failures >= CIRCUIT_THRESHOLD ? nowMs + CIRCUIT_OPEN_MS : 0,
    });
  }

  function assertActionAllowed({
    providerId = null,
    costTier = null,
    modelId = null,
    harnessId = null,
    isExternalNetworkTool = false,
    userApprovedPaid = false,
    modeOverride = null,
  } = {}) {
    const mode = modeOverride ? String(modeOverride).toUpperCase() : activeMode;
    if (mode === "LOCAL_ONLY" && isExternalNetworkTool) {
      return { ok: false, reason: "Tryb LOCAL_ONLY blokuje zewnętrzne narzędzia sieciowe (0 bajtów na zewnątrz)." };
    }
    return isAllowedInInfinityMode({
      mode,
      providerId,
      costTier,
      modelId,
      harnessId,
      userApprovedPaid,
    });
  }

  function routeMission({
    goal = "",
    repoPrivacyPolicy = "eea_safe_free",
    providersStatus = [],
    repoIndex = null,
    memory = null,
  } = {}) {
    const effectivePrivacy = activeMode === "LOCAL_ONLY" ? "private_client_repo" : repoPrivacyPolicy;
    const preferZeroCost = activeMode === "FREE_LOCK" || activeMode === "LOCAL_ONLY";
    const routed = routeForgeModelByComplexity({
      goal,
      preferZeroCost,
      repoPrivacyPolicy: effectivePrivacy,
      harnessesStatus: getHarnesses(),
      providersStatus,
      repoIndex,
      memory,
    });
    return {
      ...routed,
      infinityMode: activeMode,
      costPolicy: infinityModeToCostPolicy(activeMode),
    };
  }

  function buildHudSnapshot({
    providersTelemetry = [],
    privacyPolicy = "eea_safe_free",
    sandboxStatus = null,
    activeModelLabel = null,
  } = {}) {
    const meta = INFINITY_MODE_META[activeMode];
    const readyList = providersTelemetry.filter((p) => p && p.enabled !== false && p.status === "ready");
    const pinnedReady = readyList.find((p) => p.pinned);
    const primary = pinnedReady || readyList[0] || providersTelemetry[0] || null;
    const engineRef = quotaEngine || providerPool?.quotaEngine || null;
    const sessionCostPln = (activeMode === "FREE_LOCK" || activeMode === "LOCAL_ONLY" || activeMode === "SUBSCRIPTION")
      ? 0
      : (engineRef ? engineRef.getTotalSessionCostPln() : 0);

    return {
      ok: true,
      infinityMode: activeMode,
      modeLabelPl: meta.labelPl,
      costPolicy: meta.legacyCostPolicy,
      activeModel: activeModelLabel || primary?.lastModel || primary?.label || "Auto (0,00 PLN)",
      activeProviderId: primary?.id || null,
      primaryFuel: primary
        ? {
          providerId: primary.id,
          label: primary.label,
          status: primary.status,
          remainingPct: primary.remainingPct ?? null,
          reliability: primary.reliability || "NIEZNANA",
          momentary: primary.momentary || null,
          daily: primary.daily || null,
          warsawReset: primary.warsawReset || null,
          sessionCalls: primary.sessionCalls || 0,
          cooldownRemainingSec: primary.cooldownRemainingSec || 0,
        }
        : null,
      sessionCostPln,
      privacyPolicy,
      sandboxStatus: sandboxStatus || { supported: false, mode: "policy_only_degraded" },
      storageKind: engineRef?.storageKind || "memory",
      providers: providersTelemetry,
      readyCount: readyList.length,
      generatedAt: new Date().toISOString(),
    };
  }

  return {
    getMode,
    setMode,
    assertActionAllowed,
    routeMission,
    buildHudSnapshot,
    isCircuitOpen,
    recordProviderHealth,
    computeBackoffWithJitterMs,
  };
}
