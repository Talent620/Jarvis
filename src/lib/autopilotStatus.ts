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

function freePairLabel(overrideProvider?: ProviderId | null): string {
  const ordered: Array<[ProviderId, string]> = [
    ["nvidia", "NVIDIA NIM"],
    ["cohere", "Cohere"],
    ["gemini", "Gemini"],
    ["groq", "Groq"],
    ["openrouter", "OpenRouter"],
    ["cerebras", "Cerebras"],
    ["mistral", "Mistral"],
  ];
  const names: string[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const [pid, lbl] = ordered[i];
    if (getOrderedPoolKeys(pid).length > 0) {
      names.push(lbl);
      if (names.length >= 2) break;
    }
  }
  const active = overrideProvider ?? lastProviderOverride;
  if (active && active !== "modal" && active !== "ollama" && active !== "webllm") {
    const activePair = ordered.find((x) => x[0] === active);
    if (activePair) {
      const rest = names.filter((n) => n !== activePair[1]);
      return [activePair[1], ...rest].slice(0, 2).join("/");
    }
  }
  if (names.length === 0) return "Chmura AI";
  return names.join("/");
}

export function computeAutopilotBadge(opts: {
  online?: boolean;
  colab?: ColabRuntimeStatus;
  tier?: CascadeTier | null;
  provider?: ProviderId | null;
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
  const effectiveProvider = opts.provider !== undefined ? opts.provider : lastProviderOverride;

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

  // Nigdy nie pokazuj zielonego "Colab GPU Connected", jeśli ruch ostatnio spadł na chmurę lub inny model!
  const routedToCloudFallback = Boolean(
    effectiveProvider && effectiveProvider !== "modal" && effectiveTier !== "TIER2_COLAB_GPU",
  );
  const explicitlyColabTier = effectiveTier === "TIER2_COLAB_GPU" && (!effectiveProvider || effectiveProvider === "modal");
  const colabActivelyServing = !routedToCloudFallback && (
    explicitlyColabTier ||
    (!effectiveTier && (colab?.state === "online" || zeroTouchColab.state === "ONLINE"))
  );

  if (colabActivelyServing) {
    return {
      icon: "🟢",
      text: "🟢 Autopilot: Colab GPU Connected",
      tier: "TIER2_COLAB_GPU",
      spentTodayUsd,
    };
  }

  return {
    icon: "🟢",
    text: `🟢 Autopilot: SOTA Free (${freePairLabel(effectiveProvider)})`,
    tier: "TIER1_FREE_SOTA",
    spentTodayUsd,
  };
}

export function recordAutopilotActiveTier(tier: CascadeTier, provider?: ProviderId): AutopilotBadgeState {
  lastTierOverride = tier;
  lastProviderOverride = provider ?? null;
  const state = computeAutopilotBadge({ tier, provider });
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
