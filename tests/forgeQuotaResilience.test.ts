import { describe, expect, it } from "vitest";
import {
  createProviderPool,
  FORGE_PROVIDERS,
  isAllowedByCostPolicy,
  parseUniversalRateLimitResetMs,
} from "../forge/providers.mjs";

describe("Odporność routera darmowych modeli i limitów 0,00 PLN", () => {
  it("wymusza politykę zero_cost dla płatnych modeli OpenRouter i udostępnia :free", () => {
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openrouter/free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openai/gpt-4o", "zero_cost").ok).toBe(false);
    expect(FORGE_PROVIDERS.nvidia.costTier).toBe("free_api");
  });

  it("poprawnie parsuje Retry-After i obsługuje setRuntimeKey bez błędu", () => {
    const now = 1_800_000_000_000;
    const parsed = parseUniversalRateLimitResetMs({ retryAfter: "30", nowMs: now });
    expect(parsed.waitMs).toBe(30_000);

    const pool = createProviderPool({ env: {}, runtimeKeys: {} });
    const upd = pool.setRuntimeKey("groq", "[REDACTED:groq]"); // secret-scan-allow
    expect(upd.ok).toBe(true);
    expect(upd.keyPoolSize).toBe(1);
    pool.close();
  });

  it("twardo odrzuca modele OpenRouter bez sufiksu :free w polityce zero_cost", () => {
    // Modele bez :free powinny zostać odrzucone
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openai/gpt-4o", "zero_cost").ok).toBe(false);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "anthropic/claude-3.5-sonnet", "zero_cost").ok).toBe(false);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "meta-llama/llama-3.1-70b-instruct", "zero_cost").ok).toBe(false);

    // Model openrouter/free jest wyjątkiem i powinien przejść
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openrouter/free", "zero_cost").ok).toBe(true);

    // Modele z :free powinny przejść
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "google/gemma-3-27b-it:free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "meta-llama/llama-3.3-70b-instruct:free", "zero_cost").ok).toBe(true);
  });
});