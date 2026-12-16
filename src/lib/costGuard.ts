/**
 * JARVIS 7.0 — Cost Guard (Kontrola budżetu tokenów, czasu i równoległości agentów)
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { selectModelForProfile, type ModelProfile } from "./modelHub";

export interface AgentBudgetLimits {
  maxTotalTokens: number;
  maxEstimatedUsd: number;
  maxDurationMs: number;
  maxParallelAgents: number;
  maxToolCalls: number;
}

export const DEFAULT_AGENT_BUDGET: AgentBudgetLimits = {
  maxTotalTokens: 60000,
  maxEstimatedUsd: 0.5,
  maxDurationMs: 120000,
  maxParallelAgents: 3, // bez przeciążania 8 GB RAM / i5-3570S
  maxToolCalls: 40,
};

export interface BudgetUsageSnapshot {
  totalTokens: number;
  estimatedUsd: number;
  elapsedMs: number;
  toolCalls: number;
}

export type PricingStatus = "FREE_LOCAL" | "KNOWN_PAID" | "UNKNOWN_PRICING";

export interface TeamPlanCostEstimate {
  nodeCount: number;
  estimatedTokens: number;
  estimatedUsd: number | null;
  pricingStatus: PricingStatus;
  summary: string;
  withinBudget: boolean;
}

export function estimateTeamPlanCost(
  nodes: { profile: ModelProfile; estTokens?: number }[],
  limits: AgentBudgetLimits = DEFAULT_AGENT_BUDGET,
): TeamPlanCostEstimate {
  let totalTokens = 0;
  let totalUsd = 0;
  let unknownPricing = false;
  let anyPaid = false;

  for (let i = 0; i < nodes.length; i++) {
    const tokens = nodes[i].estTokens || 1800;
    totalTokens += tokens;
    const sel = selectModelForProfile(nodes[i].profile);
    if (!sel.pricingKnown || sel.estimatedUsdPer1kTokens === null) {
      unknownPricing = true;
    } else if (sel.estimatedUsdPer1kTokens > 0) {
      anyPaid = true;
      totalUsd += (tokens / 1000) * sel.estimatedUsdPer1kTokens;
    }
  }

  const pricingStatus: PricingStatus = unknownPricing
    ? "UNKNOWN_PRICING"
    : anyPaid
      ? "KNOWN_PAID"
      : "FREE_LOCAL";

  const roundedUsd = unknownPricing ? null : Math.round(totalUsd * 10000) / 10000;
  const withinBudget =
    totalTokens <= limits.maxTotalTokens &&
    (roundedUsd === null || roundedUsd <= limits.maxEstimatedUsd);

  const summary =
    pricingStatus === "FREE_LOCAL"
      ? `Szacunek: ~${totalTokens} tok · $0.00 (lokalnie / darmowe API)`
      : pricingStatus === "KNOWN_PAID"
        ? `Szacunek: ~${totalTokens} tok · ~$${roundedUsd?.toFixed(4)} USD (limit $${limits.maxEstimatedUsd.toFixed(2)})`
        : `Szacunek: ~${totalTokens} tok · brak pełnych danych cennikowych dla wybranego providera`;

  return {
    nodeCount: nodes.length,
    estimatedTokens: totalTokens,
    estimatedUsd: roundedUsd,
    pricingStatus,
    summary,
    withinBudget,
  };
}

export function enforceBudgetTick(usage: BudgetUsageSnapshot, limits: AgentBudgetLimits): void {
  if (usage.totalTokens > limits.maxTotalTokens) {
    throw new Error(`BUDGET_EXCEEDED: przekroczono limit tokenów (${usage.totalTokens}/${limits.maxTotalTokens}).`);
  }
  if (usage.estimatedUsd > limits.maxEstimatedUsd) {
    throw new Error(`BUDGET_EXCEEDED: przekroczono limit kosztu ($${usage.estimatedUsd.toFixed(4)}/$${limits.maxEstimatedUsd.toFixed(2)}).`);
  }
  if (usage.elapsedMs > limits.maxDurationMs) {
    throw new Error(`BUDGET_EXCEEDED: przekroczono limit czasu (${Math.round(usage.elapsedMs / 1000)}s).`);
  }
  if (usage.toolCalls > limits.maxToolCalls) {
    throw new Error(`BUDGET_EXCEEDED: przekroczono limit wywołań narzędzi (${usage.toolCalls}/${limits.maxToolCalls}).`);
  }
}
