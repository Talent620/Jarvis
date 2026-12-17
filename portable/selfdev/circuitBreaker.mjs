/**
 * JARVIS Portable Omni-Owner Edition — Circuit Breaker dla Self-Dev (Etap P6).
 *
 * Otwiera wyłącznik awaryjny (OPEN) po kolejnych błędach lub powtórzeniu tej samej
 * sygnatury awarii, zapobiegając pętlom zużywania zasobów na USB/CPU.
 */

export const BREAKER_STATES = Object.freeze({
  CLOSED: "CLOSED",
  OPEN: "OPEN",
  HALF_OPEN: "HALF_OPEN",
});

function signatureOf(errText) {
  return String(errText || "unknown")
    .toLowerCase()
    .replace(/\b\d+\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

export function createCircuitBreaker({
  maxConsecutiveFailures = 3,
  maxSameSignature = 2,
  cooldownMs = 30000,
} = {}) {
  let state = BREAKER_STATES.CLOSED;
  let consecutiveFailures = 0;
  let openedAt = 0;
  let lastReason = "";
  const sigCounts = new Map();

  function evaluateState(now = Date.now()) {
    if (state === BREAKER_STATES.OPEN && now - openedAt >= cooldownMs) {
      state = BREAKER_STATES.HALF_OPEN;
    }
    return state;
  }

  function allowAttempt(now = Date.now()) {
    const s = evaluateState(now);
    if (s === BREAKER_STATES.OPEN) {
      return { allowed: false, state: s, reason: lastReason || "Wyłącznik OPEN po serii błędów." };
    }
    return { allowed: true, state: s };
  }

  function recordSuccess() {
    state = BREAKER_STATES.CLOSED;
    consecutiveFailures = 0;
    openedAt = 0;
    lastReason = "";
    sigCounts.clear();
    return status();
  }

  function recordFailure(reason, now = Date.now()) {
    consecutiveFailures += 1;
    const sig = signatureOf(reason);
    const sameCount = (sigCounts.get(sig) || 0) + 1;
    sigCounts.set(sig, sameCount);
    lastReason = String(reason || "Awaria kroku Self-Dev");

    if (
      state === BREAKER_STATES.HALF_OPEN ||
      consecutiveFailures >= maxConsecutiveFailures ||
      sameCount >= maxSameSignature
    ) {
      state = BREAKER_STATES.OPEN;
      openedAt = now;
    }
    return status(now);
  }

  function forceReset({ ownerConfirmed = false } = {}) {
    if (ownerConfirmed !== true) {
      const err = new Error("Ręczny reset Circuit Breakera wymaga potwierdzenia właściciela.");
      err.code = "OWNER_CONFIRMATION_REQUIRED";
      throw err;
    }
    return recordSuccess();
  }

  function status(now = Date.now()) {
    const s = evaluateState(now);
    return {
      state: s,
      consecutiveFailures,
      openedAt: openedAt || null,
      lastReason,
    };
  }

  return { allowAttempt, recordSuccess, recordFailure, forceReset, status };
}
