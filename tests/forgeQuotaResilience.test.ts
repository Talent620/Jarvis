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
    const upd = pool.setRuntimeKey("groq", "gsk_FakePoolTestKey1234567890"); // secret-scan-allow
    expect(upd.ok).toBe(true);
    expect(upd.keyPoolSize).toBe(1);
    pool.close();
  });
});
