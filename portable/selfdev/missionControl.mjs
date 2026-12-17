/**
 * JARVIS Portable Omni-Owner Edition — Self-Dev Mission Control (Etap P6).
 *
 * Orkiestruje misje samorozwoju z twardą ochroną PROTECTED_KERNEL_PATHS,
 * kontrolą budżetu Token Miser, Circuit Breakerem oraz rejestrem wydań.
 */

import { assertSelfDevPathsAllowed } from "./protectedPaths.mjs";
import { createTokenMiser } from "./tokenMiser.mjs";
import { createCircuitBreaker } from "./circuitBreaker.mjs";
import { createReleaseRegistry } from "./releases.mjs";

export function createMissionControl({
  root,
  maxTokensPerMission = 16000,
  maxRetriesPerStep = 2,
  maxConsecutiveFailures = 3,
} = {}) {
  const tokenMiser = createTokenMiser({ maxTokensPerMission, maxRetriesPerStep, costLimitUsd: 0 });
  const breaker = createCircuitBreaker({ maxConsecutiveFailures });
  const releases = root ? createReleaseRegistry(root) : null;
  const missions = new Map();
  let seq = 0;

  function createMission({ title, targetPaths = [], ring = "R2_AUTONOMOUS_SAFE", ownerApproved = false }) {
    const attempt = breaker.allowAttempt();
    if (!attempt.allowed) {
      const err = new Error(`Self-Dev zablokowany przez Circuit Breaker (${attempt.state}): ${attempt.reason}`);
      err.code = "CIRCUIT_BREAKER_OPEN";
      throw err;
    }
    assertSelfDevPathsAllowed(targetPaths, { ring, ownerApproved });
    seq += 1;
    const id = `mission-${seq}-${Date.now()}`;
    const m = {
      id,
      title: String(title || "Bez nazwy").trim(),
      targetPaths: targetPaths.slice(),
      ring,
      status: "ACTIVE",
      steps: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    missions.set(id, m);
    return { ...m, tokenState: tokenMiser.getState(id), breaker: breaker.status() };
  }

  function advanceMission(missionId, { stepName, tokensUsed = 0, success = true, error = "", retry = false } = {}) {
    const m = missions.get(missionId);
    if (!m) {
      const err = new Error(`Misja ${missionId} nie istnieje.`);
      err.code = "MISSION_NOT_FOUND";
      throw err;
    }
    if (m.status !== "ACTIVE") {
      const err = new Error(`Misja ${missionId} ma status ${m.status}.`);
      err.code = "MISSION_NOT_ACTIVE";
      throw err;
    }

    const tokenState = tokenMiser.recordUsage(missionId, { tokens: tokensUsed, stepId: stepName, retry });
    let breakerState;
    if (success) {
      breakerState = breaker.recordSuccess();
    } else {
      breakerState = breaker.recordFailure(error || `Awaria kroku ${stepName}`);
      if (breakerState.state === "OPEN") {
        m.status = "PAUSED_BY_BREAKER";
      }
    }
    m.steps.push({
      stepName: String(stepName || "step"),
      tokensUsed,
      success: Boolean(success),
      error: error || null,
      ts: new Date().toISOString(),
    });
    m.updatedAt = new Date().toISOString();
    return { ...m, tokenState, breaker: breakerState };
  }

  function completeMission(missionId, { version, commitSha, artifacts = [] } = {}) {
    const m = missions.get(missionId);
    if (!m) return null;
    m.status = "COMPLETED";
    m.updatedAt = new Date().toISOString();
    let releaseState = null;
    if (releases && version) {
      releaseState = releases.recordRelease({ version, commitSha, label: m.title, artifacts });
    }
    return { ...m, releaseState };
  }

  function abortMission(missionId, reason = "owner_abort") {
    const m = missions.get(missionId);
    if (!m) return null;
    m.status = "ABORTED";
    m.abortReason = reason;
    m.updatedAt = new Date().toISOString();
    return m;
  }

  function listMissions() {
    return [...missions.values()].map((m) => ({
      ...m,
      tokenState: tokenMiser.getState(m.id),
    }));
  }

  return {
    createMission,
    advanceMission,
    completeMission,
    abortMission,
    listMissions,
    breakerStatus: () => breaker.status(),
    resetBreaker: (opts) => breaker.forceReset(opts),
    releases,
    tokenMiser,
  };
}
