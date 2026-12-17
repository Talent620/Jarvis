/**
 * JARVIS Portable Omni-Owner Edition — Token Miser (Etap P6).
 *
 * Egzekwuje budżet tokenów i limit powtórzeń na misję Self-Dev oraz generuje
 * zwięzłe okna kontekstu pliku (zamiast ładowania całych dużych plików).
 */

export function createTokenMiser({
  maxTokensPerMission = 16000,
  maxRetriesPerStep = 2,
  costLimitUsd = 0,
} = {}) {
  const usage = new Map();

  function getState(missionId) {
    let s = usage.get(missionId);
    if (!s) {
      s = {
        missionId,
        tokensUsed: 0,
        usdSpent: 0,
        retriesByStep: {},
      };
      usage.set(missionId, s);
    }
    return s;
  }

  function recordUsage(missionId, { tokens = 0, usd = 0, stepId, retry = false } = {}) {
    const s = getState(missionId);
    const nextTokens = s.tokensUsed + Math.max(0, Number(tokens) || 0);
    const nextUsd = s.usdSpent + Math.max(0, Number(usd) || 0);
    const nextRetries = retry && stepId ? (s.retriesByStep[stepId] || 0) + 1 : 0;

    if (retry && stepId && nextRetries > maxRetriesPerStep) {
      const err = new Error(`Przekroczono limit powtórzeń kroku ${stepId} (${maxRetriesPerStep}).`);
      err.code = "STEP_RETRY_LIMIT_EXCEEDED";
      throw err;
    }
    if (nextUsd > costLimitUsd) {
      const err = new Error(`Przekroczono limit wydatku autonomicznego (${costLimitUsd} USD).`);
      err.code = "AUTONOMOUS_SPEND_BLOCKED";
      throw err;
    }
    if (nextTokens > maxTokensPerMission) {
      const err = new Error(`Przekroczono budżet tokenów misji (${nextTokens} / ${maxTokensPerMission}).`);
      err.code = "TOKEN_BUDGET_EXCEEDED";
      throw err;
    }

    s.tokensUsed = nextTokens;
    s.usdSpent = nextUsd;
    if (retry && stepId) s.retriesByStep[stepId] = nextRetries;
    return { ...s, remainingTokens: maxTokensPerMission - s.tokensUsed };
  }

  function assertWithinBudget(missionId, estimatedNextTokens = 0) {
    const s = getState(missionId);
    if (s.tokensUsed + Math.max(0, estimatedNextTokens) > maxTokensPerMission) {
      const err = new Error(`Brak budżetu tokenów na kolejny krok (${s.tokensUsed} + ${estimatedNextTokens} > ${maxTokensPerMission}).`);
      err.code = "TOKEN_BUDGET_EXCEEDED";
      throw err;
    }
    return true;
  }

  /** Wycina zwięzłe okno linii ±radius wokół linii `focusLine` dla oszczędności tokenów. */
  function buildCompactWindow(text, focusLine = 1, radius = 20) {
    const lines = String(text || "").split(/\r?\n/);
    const start = Math.max(0, focusLine - 1 - radius);
    const end = Math.min(lines.length, focusLine - 1 + radius + 1);
    return lines
      .slice(start, end)
      .map((l, idx) => `${start + idx + 1}: ${l}`)
      .join("\n");
  }

  return {
    getState,
    recordUsage,
    assertWithinBudget,
    buildCompactWindow,
    limits: { maxTokensPerMission, maxRetriesPerStep, costLimitUsd },
  };
}
