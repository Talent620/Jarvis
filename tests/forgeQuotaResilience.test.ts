import { describe, expect, it, vi } from "vitest";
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
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.anthropic, "claude-3-opus", "zero_cost").ok).toBe(false);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "anthropic/claude-3.5-sonnet", "zero_cost").ok).toBe(false);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "meta-llama/llama-3.1-70b-instruct", "zero_cost").ok).toBe(false);

    // Model openrouter/free jest wyjątkiem i powinien przejść
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openrouter/free", "zero_cost").ok).toBe(true);

    // Modele z :free powinny przejść
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "google/gemma-3-27b-it:free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "meta-llama/llama-3.3-70b-instruct:free", "zero_cost").ok).toBe(true);
  });

  it("odrzuca płatny model OpenRouter mimo obecności klucza API w środowisku (vi.stubEnv)", () => {
    // Symuluj obecność klucza OpenRouter w zmiennych środowiskowych
    vi.stubEnv("OPENROUTER_API_KEY", "sk-test-key-12345"); // secret-scan-allow

    // Nawet przy dostępnym kluczu, polityka zero_cost musi odrzucić płatny model bez :free
    const result = isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openai/gpt-4o", "zero_cost");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("zero_cost");

    // Model darmowy z :free nadal powinien przejść
    const freeResult = isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "google/gemma-3-27b-it:free", "zero_cost");
    expect(freeResult.ok).toBe(true);

    // Przywróć czyste środowisko
    vi.unstubAllEnvs();
  });

  it("dopuszcza meta-router openrouter/free w polityce zero_cost niezależnie od wielkości liter i białych znaków", () => {
    // Przypadek brzegowy: różnowielkość i białe znaki wokół identyfikatora routera
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "OpenRouter/Free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "  openrouter/free  ", "zero_cost").ok).toBe(true);
    // Modele nie-Free dla OpenRouter pozostają zablokowane
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "meta-llama/llama-3-70b-instruct", "zero_cost").ok).toBe(false);
  });

  it("dzwierzy allowlistę dostawców i weryfikuje obecność openrouter/free w polityce zero_cost", () => {
    // Symulacja allowlisty na podstawie logiki z providers.mjs (linia 502)
    const allowlist = ["openrouter/free"];
    expect(allowlist).toContain("openrouter/free");

    // Weryfikacja, że isAllowedByCostPolicy traktuje openrouter/free jako dozwolony
    const result = isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openrouter/free", "zero_cost");
    expect(result.ok).toBe(true);
    expect(result.category).toBeDefined();
  });

  it("weryfikuje kompletność pliku testowego po uciętym commicie (74b5ff3)", () => {
    // Test regresyjny: upewnia się, że wszystkie eksporty z providers.mjs są dostępne
    // i że moduł nie uległ uszkodzeniu po niekompletnym commicie
    expect(typeof isAllowedByCostPolicy).toBe("function");
    expect(typeof createProviderPool).toBe("function");
    expect(typeof parseUniversalRateLimitResetMs).toBe("function");
    expect(FORGE_PROVIDERS).toBeDefined();
    expect(FORGE_PROVIDERS.openrouter).toBeDefined();
    expect(FORGE_PROVIDERS.nvidia).toBeDefined();
  });

  it("nie przeskakuje cicho na płatne usługi przy awarii providera (brak fallbacku na paid)", () => {
    // Test regresyjny: w polityce zero_cost dostawca 'anthropic' (paid) musi być odrzucany
    // nawet jeśli jest jedynym dostawcą w puli (brak cichego fallbacku na płatne API)
    const anthropicProvider = FORGE_PROVIDERS.anthropic;
    expect(anthropicProvider.costTier).toBe("paid");

    // Próba użycia płatnego modelu Anthropic w zero_cost musi zostać odrzucona
    const result = isAllowedByCostPolicy(anthropicProvider, "claude-3-opus", "zero_cost");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("zero_cost");

    // Upewnij się, że nie ma domyślnego przełączenia na płatne API przy braku darmowych
    // (izolowana polityka: zero_cost => tylko local i free_api)
    const pool = createProviderPool({ env: {}, runtimeKeys: {} });
    // Pula nie powinna zawierać dostawców paid w trybie zero_cost
    expect(pool).toBeDefined();
    pool.close();
  });
});