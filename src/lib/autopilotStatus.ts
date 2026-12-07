/**
 * JARVIS AutopilotStatus — Dyskretny, nieinwazyjny wskaźnik stanu Autopilota w UI:
 *  - `🟢 Autopilot: SOTA Free (Gemini/OpenRouter)`
 *  - `🟢 Autopilot: Colab GPU Connected`
 *  - `🟡 Autopilot: SOTA Paid Burst ($0.12 today)`
 *  - `🟠 Autopilot: Local Offline Mode`
 *
 * Nie zmienia kontraktu `describeActiveBrain()` z `colabConnect.ts`.
 * ES2019 / Chrome 79 (Samsung S9) safe.
 */

import { store } from "./store";
import type { ColabRuntimeStatus } from "./colabConnect";
import { getColabZeroTouchSnapshot } from "./colabZeroTouchDiscovery";
import { getGatewayDailySpendUsd, type CascadeTier } from "./frontierCascadeRouter";
import { getOrderedPoolKeys } from "./credentialVault";
import type { ProviderId } from "./providers/types";

export interface AutopilotBadgeState {
  icon: "🟢" | "🟡" | "🟠";
  text: string;
  tier: CascadeTier;
  spentTodayUsd: number;
}

const listeners = new Set<(state: AutopilotBadgeState) => void>();
let lastTierOverride: CascadeTier | null = null;
let lastProviderOverride: ProviderId | null = null;
let lastKnownColabStatus: ColabRuntimeStatus | null = null;

function freePairLabel(): string {
  const hasGem = getOrderedPoolKeys("gemini").length > 0;
  const hasOr = getOrderedPoolKeys("openrouter").length > 0;
  const hasGroq = getOrderedPoolKeys("groq").length > 0;
  const hasCer = getOrderedPoolKeys("cerebras").length > 0;
  const names: string[] = [];
  if (hasGem) names.push("Gemini");
  if (hasOr) names.push("OpenRouter");
  if (names.length < 2 && hasGroq) names.push("Groq");
  if (names.length < 2 && hasCer) names.push("Cerebras");
  if (names.length === 0) return "Gemini/OpenRouter";
  return names.join("/");
}

export function computeAutopilotBadge(opts: {
  online?: boolean;
  colab?: ColabRuntimeStatus;
  tier?: CascadeTier | null;
  spentTodayUsd?: number;
  now?: number;
} = {}): AutopilotBadgeState {
  const now = opts.now ?? Date.now();
  const s = store.settings;
  const online = opts.online ?? (typeof navigator === "undefined" || navigator.onLine !== false);
  if (opts.colab) lastKnownColabStatus = opts.colab;
  const colab = opts.colab ?? lastKnownColabStatus;
  const zeroTouchColab = getColabZeroTouchSnapshot(now);
  const spentTodayUsd = opts.spentTodayUsd ?? getGatewayDailySpendUsd(now);

  if (!online || s.onDeviceOnly || s.provider === "ollama" || s.provider === "webllm" || opts.tier === "TIER4_LOCAL_SURVIVAL" || lastTierOverride === "TIER4_LOCAL_SURVIVAL") {
    return {
      icon: "🟠",
      text: "🟠 Autopilot: Local Offline Mode",
      tier: "TIER4_LOCAL_SURVIVAL",
      spentTodayUsd,
    };
  }

  const effectiveTier = opts.tier ?? lastTierOverride;
  if (effectiveTier === "TIER3_PAID_BURST") {
    return {
      icon: "🟡",
      text: `🟡 Autopilot: SOTA Paid Burst ($${spentTodayUsd.toFixed(2)} today)`,
      tier: "TIER3_PAID_BURST",
      spentTodayUsd,
    };
  }

  if (
    effectiveTier === "TIER2_COLAB_GPU" ||
    colab?.state === "online" ||
    zeroTouchColab.state === "ONLINE"
  ) {
    return {
      icon: "🟢",
      text: "🟢 Autopilot: Colab GPU Connected",
      tier: "TIER2_COLAB_GPU",
      spentTodayUsd,
    };
  }

  return {
    icon: "🟢",
    text: `🟢 Autopilot: SOTA Free (${freePairLabel()})`,
    tier: "TIER1_FREE_SOTA",
    spentTodayUsd,
  };
}

export function recordAutopilotActiveTier(tier: CascadeTier, provider?: ProviderId): AutopilotBadgeState {
  lastTierOverride = tier;
  lastProviderOverride = provider ?? null;
  const state = computeAutopilotBadge({ tier });
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch {
      /* ignore listener errors */
    }
  });
  return state;
}

export function subscribeAutopilotBadge(fn: (state: AutopilotBadgeState) => void): () => void {
  listeners.add(fn);
  try {
    fn(computeAutopilotBadge());
  } catch {
    /* ignore */
  }
  return () => {
    listeners.delete(fn);
  };
}

export function getLastAutopilotProvider(): ProviderId | null {
  return lastProviderOverride;
}

export function resetAutopilotStatusForTests(): void {
  lastTierOverride = null;
  lastProviderOverride = null;
  lastKnownColabStatus = null;
}
