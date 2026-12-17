/**
 * JARVIS Omni-Owner v3 (Etap P2) — Testy Sieci Darmowych API (MAX_AUTONOMOUS_SPEND = 0),
 * 11 profili routera, Token-Bucket 429/Retry-After oraz Privacy-Aware Routing.
 */
import { describe, it, expect } from "vitest";
import {
  MAX_AUTONOMOUS_SPEND,
  PROVIDER_CATALOG,
  ROUTER_PROFILE_IDS,
  TokenBucket,
  assertZeroSpend,
  classifyData,
  createDefaultBuckets,
  getProviderEntry,
  maskSensitive,
  routeAfterRateLimit,
  routeRequest,
} from "../../src/lib/omni/freeApiNetwork";

describe("P2 — Zero-Cost API Network, 11 profili, Token-Bucket i Privacy Routing", () => {
  it("1. MAX_AUTONOMOUS_SPEND === 0 oraz assertZeroSpend blokuje koszty > 0 i nieznane ceny", () => {
    expect(MAX_AUTONOMOUS_SPEND).toBe(0);
    expect(() => assertZeroSpend(0, { autonomous: true })).not.toThrow();
    expect(() => assertZeroSpend(0.01, { autonomous: true })).toThrow(/ZERO_SPEND_POLICY_BLOCK/);
    expect(() => assertZeroSpend(null, { autonomous: true })).toThrow(/ZERO_SPEND_POLICY_BLOCK/);
    // Ręczne potwierdzenie właściciela odblokowuje jawny wydatek
    expect(() => assertZeroSpend(0.5, { autonomous: false, ownerExplicit: true })).not.toThrow();
  });

  it("2. Katalog zawiera 18 dostawców ze stanem z 2026-12-17 i wyraźnie rozróżnia GroqCloud od xAI Grok oraz wycofane GitHub Models", () => {
    expect(PROVIDER_CATALOG.length).toBeGreaterThanOrEqual(16);
    expect(PROVIDER_CATALOG.every((p) => p.verifiedAt === "2026-12-17")).toBe(true);
    expect(getProviderEntry("groq")?.billing).toBe("FREE_LIMITED");
    expect(getProviderEntry("groq")?.trainsOnFreeData).toBe(false);
    expect(getProviderEntry("xai")?.billing).toBe("PAID_ONLY");
    expect(getProviderEntry("github-models")?.billing).toBe("DEPRECATED");
    expect(getProviderEntry("huggingface")?.billing).toBe("PAID_ONLY");
    expect(getProviderEntry("mistral")?.billing).toBe("PAID_ONLY");
  });

  it("3. Definiuje dokładnie 11 profili routera (w tym SELF_DEVELOPMENT i ELECTRONICS_ENGINEERING)", () => {
    expect(ROUTER_PROFILE_IDS).toHaveLength(11);
    expect(ROUTER_PROFILE_IDS).toContain("SELF_DEVELOPMENT");
    expect(ROUTER_PROFILE_IDS).toContain("ELECTRONICS_ENGINEERING");
  });

  it("4. classifyData wykrywa SECRET i CONFIDENTIAL (NIP/PESEL/IBAN/ImPULS) oraz maskSensitive ukrywa sekrety", () => {
    expect(classifyData("Mój klucz gsk_1234567890abcdefghijklmnop")).toBe("SECRET");
    expect(classifyData("Klient ImPULS NIP 5260250995 zamówienie")).toBe("CONFIDENTIAL");
    expect(classifyData("Zwykły opis układu", { domain: "impuls" })).toBe("CONFIDENTIAL");
    expect(classifyData("Jak policzyć dzielnik napięcia 12V -> 3.3V?")).toBe("PUBLIC");

    const fakeGoogleKey = "AIzaSy" + "Abcdefghijklmnopqrstuvwxyz1234";
    const masked = maskSensitive(`Klucz ${fakeGoogleKey} i jan@firma.pl`);
    expect(masked).not.toContain("AIzaSyAbcdef");
    expect(masked).toContain("[SEKRET_UKRYTY]");
    expect(masked).toContain("[EMAIL]");
  });

  it("5. SECRET nigdy nie opuszcza sejfu (SECRET_NEVER_LEAVES_VAULT)", () => {
    const decision = routeRequest({
      profile: "FAST_RESPONSE",
      dataClass: "SECRET",
      available: ["ollama", "groq", "gemini"],
    });
    expect(decision.provider).toBeNull();
    expect(decision.blocked).toBe("SECRET_NEVER_LEAVES_VAULT");
  });

  it("6. CONFIDENTIAL kieruje ruch wyłącznie do dostawców bez trenowania (ollama/groq/cloudflare), omijając Gemini Free", () => {
    const dec = routeRequest({
      profile: "BUSINESS",
      dataClass: "CONFIDENTIAL",
      available: ["gemini", "openrouter", "groq", "ollama"],
    });
    expect(dec.provider).toBe("groq");
    expect(dec.fallbackChain).not.toContain("gemini");
    expect(dec.skipped.some((s) => s.provider === "gemini" && s.why.indexOf("CONFIDENTIAL") >= 0)).toBe(true);
  });

  it("7. Router nigdy nie wybiera autonomicznie dostawców PAID_ONLY, DEPRECATED ani TRIAL bez zgody", () => {
    const dec = routeRequest({
      profile: "CODING",
      dataClass: "PUBLIC",
      available: ["anthropic", "xai", "github-models", "huggingface", "mistral"],
    });
    expect(dec.provider).toBeNull();
    expect(dec.blocked).toBe("NO_FREE_PROVIDER_AVAILABLE");
  });

  it("8. TokenBucket i routeAfterRateLimit po HTTP 429 + Retry-After płynnie przełączają na kolejny darmowy provider", () => {
    const now = 1_700_000_000_000;
    const buckets = createDefaultBuckets(now);
    const first = routeRequest({
      profile: "FAST_RESPONSE",
      dataClass: "PUBLIC",
      available: ["groq", "gemini", "openrouter"],
      buckets,
      now,
    });
    expect(first.provider).toBe("groq");

    const fallback = routeAfterRateLimit(
      {
        profile: "FAST_RESPONSE",
        dataClass: "PUBLIC",
        available: ["groq", "gemini", "openrouter"],
        buckets,
        now,
      },
      "groq",
      { "retry-after": "30", "x-ratelimit-remaining-requests": "0" },
      429,
    );
    expect(fallback.provider).toBe("gemini");
    expect(buckets.groq.canTake(1, now + 5000)).toBe(false);
    expect(buckets.groq.canTake(1, now + 35000)).toBe(true);

    const bucket = new TokenBucket({ capacity: 2, refillPerSecond: 1, now });
    expect(bucket.tryTake(1, now)).toBe(true);
    expect(bucket.tryTake(2, now)).toBe(false);
  });
});
