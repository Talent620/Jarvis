// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askJarvis } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import type { ProviderId } from "../src/lib/providers/types";
import { store } from "../src/lib/store";
import { fetchWithConnectTimeout } from "../src/lib/http";
import { resetHealth } from "../src/lib/autocore/health";
import {
  checkExpiringTokensNow,
  getDetectedEnvKeysSummary,
  getOrderedPoolKeys,
  registerRefreshableToken,
  resetCredentialVaultForTests,
  syncCredentialVaultConfigSync,
} from "../src/lib/credentialVault";
import {
  COLAB_HEARTBEAT_TTL_MS,
  getColabZeroTouchSnapshot,
  refreshColabZeroTouchDiscovery,
  resetColabDiscoveryForTests,
} from "../src/lib/colabZeroTouchDiscovery";
import {
  buildFrontierCascade,
  clearOpenRouterAuthKeyCache,
  recordGatewayPaidSpendUsd,
  verifyPaidBurstPreFlight,
} from "../src/lib/frontierCascadeRouter";
import {
  executeWithUnifiedGateway,
  getEndpointBreakerState,
  getSilentGatewayDiagnostics,
  isEndpointCircuitBlocked,
  resetUnifiedGatewayForTests,
} from "../src/lib/unifiedLlmGateway";
import {
  computeAutopilotBadge,
  recordAutopilotActiveTier,
  resetAutopilotStatusForTests,
} from "../src/lib/autopilotStatus";
import { resetSystemDoctorForTests, runSystemDoctor } from "../src/lib/systemDoctor";
import { discoverPrivateVaultAndKaggleFromDrive, syncKeysFromGoogleAccount } from "../src/lib/colabAutoLauncher";
import { connectAnything } from "../src/lib/autoSetup";
import { applyUbuntuPairUri } from "../src/lib/ubuntuQrPair";
import { resetKaggleProviderForTests } from "../src/lib/kaggleProvider";
import { setKaggleHttpTransportForTests } from "../src/lib/kaggleRestClient";

const noKeys = {
  anthropic: "",
  gemini: "",
  groq: "",
  cerebras: "",
  mistral: "",
  openrouter: "",
  nvidia: "",
  github: "",
  modal: "",
  xai: "",
};

const origImpls: Record<string, unknown> = {};

beforeEach(() => {
  for (const id of Object.keys(PROVIDERS)) {
    origImpls[id] = (PROVIDERS as Record<string, { impl: unknown }>)[id].impl;
  }
  if (typeof localStorage !== "undefined") localStorage.clear();
  resetHealth();
  resetCredentialVaultForTests();
  resetColabDiscoveryForTests();
  clearOpenRouterAuthKeyCache();
  resetUnifiedGatewayForTests();
  resetAutopilotStatusForTests();
  resetSystemDoctorForTests();
  resetKaggleProviderForTests();
  setKaggleHttpTransportForTests(null);
  store.setSettings({
    provider: "auto",
    model: "auto",
    keys: { ...noKeys },
    studioKeys: "",
    modalUrl: "",
    ollamaUrl: "",
    liveVoiceUrl: "",
    liveVoiceToken: "",
    colabOAuthAccessToken: "",
    colabOAuthRefreshToken: "",
    colabOAuthClientId: "",
    colabQuotaProject: "",
    kaggleApiToken: "",
    kaggleUsername: "",
    webllmEnabled: false,
    onDeviceOnly: false,
    freeMode: false,
    zeroKeyCloudEnabled: false,
    deepThink: false,
    interpreterMode: false,
    expertKnowledge: false,
    webSearch: false,
    councilMode: false,
  });
});

afterEach(() => {
  for (const id of Object.keys(PROVIDERS)) {
    (PROVIDERS as Record<string, { impl: unknown }>)[id].impl = origImpls[id];
  }
  setKaggleHttpTransportForTests(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Chaos & Failover Suite — Zero-Touch Autonomous AI Gateway", () => {
  it("1. Martwy tunel Colab / ETIMEDOUT -> Circuit Breaker OPEN (120 s), SLEEPING i failover < 50 ms", async () => {
    const now = Date.now();
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: { GROQ_API_KEY: "demo-groq-1" },
    });

    // Odkryty Colab zgłasza się jako ONLINE przed testem awarii
    const colabUrl = "https://dead-colab-node.trycloudflare.com";
    const hb = {
      status: "ONLINE",
      tunnel_url: colabUrl,
      model: "qwen2.5-coder:14b",
      gpu: "Tesla T4",
      last_seen: new Date(now).toISOString(),
    };
    const probeOkFetch = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: "qwen2.5-coder:14b" }] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    const disc = await refreshColabZeroTouchDiscovery({
      heartbeatJson: hb,
      fetchImpl: probeOkFetch as unknown as typeof fetch,
      now,
    });
    expect(disc.state).toBe("ONLINE");

    // Symuluj, że Colab był jedynym szybkim celem lub Colab padł na ECONNREFUSED podczas kolejki z Groq fallbackiem
    let colabCalls = 0;
    let groqCalls = 0;
    store.setSettings({
      modalUrl: `${colabUrl}/v1`,
      keys: { ...noKeys, modal: "colab-demo-tok" },
    });
    const res1 = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Sprawdź status GPU" }],
      invoker: async (candidate) => {
        if (candidate.provider === "modal") {
          colabCalls += 1;
          const err = new Error("connect ECONNREFUSED / ETIMEDOUT") as Error & { code?: string };
          err.code = "ECONNREFUSED";
          throw err;
        }
        groqCalls += 1;
        return { text: "OK z chmury Groq bez czekania!", tools: [] };
      },
      now,
    });

    // Groq mógł zostać wywołany w Tier 1 jako pierwszy gdy miał klucz; sprawdź bezpośredni Colab -> Groq scenariusz bez Tier 1:
    expect(res1.reply.text).toBe("OK z chmury Groq bez czekania!");
    expect(groqCalls).toBe(1);

    // Teraz symulujemy czystą kaskadę: Colab ONLINE + brak klucza Tier 1 + Ollama fallback (Colab pada ETIMEDOUT!)
    resetCredentialVaultForTests();
    resetUnifiedGatewayForTests();
    resetColabDiscoveryForTests();
    store.setSettings({
      ollamaUrl: "http://127.0.0.1:11434",
      modalUrl: `${colabUrl}/v1`,
      keys: { ...noKeys, modal: "colab-demo-tok" },
    });
    await refreshColabZeroTouchDiscovery({
      heartbeatJson: hb,
      fetchImpl: probeOkFetch as unknown as typeof fetch,
      now,
    });

    colabCalls = 0;
    let ollamaCalls = 0;
    const tFail0 = performance.now();
    const resColabDead = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Cześć" }],
      invoker: async (candidate) => {
        if (candidate.tier === "TIER2_COLAB_GPU") {
          colabCalls += 1;
          const err = new Error("Connect timeout (1500 ms)") as Error & { code?: string };
          err.code = "ETIMEDOUT";
          throw err;
        }
        ollamaCalls += 1;
        return { text: "Przełączono bezszwowo na fallback.", tools: [] };
      },
      now,
    });
    const totalFailMs = performance.now() - tFail0;

    expect(colabCalls).toBe(1);
    expect(ollamaCalls).toBe(1);
    expect(resColabDead.reply.text).toBe("Przełączono bezszwowo na fallback.");
    expect(resColabDead.reply.fellBack).toBe(true);
    expect(resColabDead.failoverMs).toBeLessThan(50);
    expect(totalFailMs).toBeLessThan(50);

    // Circuit Breaker OPEN na 120 sekund + Colab SLEEPING -> kolejne wywołanie omija Colab w 0 ms!
    const colabEid = `colab::${colabUrl}/v1`;
    const breaker = getEndpointBreakerState(colabEid, now + 1000);
    expect(breaker?.state).toBe("OPEN");
    expect(breaker && breaker.until - now).toBeGreaterThanOrEqual(119_000);
    expect(isEndpointCircuitBlocked(colabEid, now + 60_000)).toBe(true);
    expect(isEndpointCircuitBlocked(colabEid, now + 125_000)).toBe(false);
    expect(getColabZeroTouchSnapshot(now + 1000).state).toBe("SLEEPING");

    const res2 = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Kolejne pytanie" }],
      invoker: async (candidate) => {
        if (candidate.tier === "TIER2_COLAB_GPU") {
          colabCalls += 1;
        }
        return { text: "Natychmiast z bezpiecznego endpointu!", tools: [] };
      },
      now: now + 5000,
    });
    expect(colabCalls).toBe(1); // martwy Colab pominięty w 0 ms!
    expect(res2.reply.text).toBe("Natychmiast z bezpiecznego endpointu!");
  });

  it("1b. Integracja askJarvis: dead Colab 503 -> natychmiastowe przełączenie (< 50 ms) i cichy Circuit Breaker", async () => {
    store.setSettings({
      provider: "modal",
      modalUrl: "https://dead-colab-brain.trycloudflare.com/v1",
      keys: { ...noKeys, modal: "colab-demo-tok", gemini: "gem-backup-1" },
    });
    let tModalFail = 0;
    let tGeminiStart = 0;
    (PROVIDERS.modal as { impl: unknown }).impl = async () => {
      tModalFail = performance.now();
      throw new Error("503 Bad Gateway tunnel dead");
    };
    (PROVIDERS.gemini as { impl: unknown }).impl = async () => {
      tGeminiStart = performance.now();
      return {
        text: "Odpowiedź z Gemini SOTA po błędzie Colab.",
        tools: [],
      };
    };

    const reply = await askJarvis([{ role: "user", content: "Hej JARVIS" }]);
    const rerouteMs = tGeminiStart - tModalFail;

    expect(reply.via).toBe("gemini");
    expect(reply.fellBack).toBe(true);
    expect(reply.text).toContain("Gemini SOTA");
    expect(rerouteMs).toBeGreaterThanOrEqual(0);
    expect(rerouteMs).toBeLessThan(50);
    expect(getEndpointBreakerState("colab::https://dead-colab-brain.trycloudflare.com/v1")?.state).toBe("OPEN");
  });

  it("1c. fetchWithConnectTimeout przerywa wiszące połączenie przed nagłówkami (ETIMEDOUT)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          }),
      ),
    );
    const p = fetchWithConnectTimeout("https://hung.example.invalid/v1/chat", { method: "POST" }, 40);
    const assertion = expect(p).rejects.toMatchObject({ code: "ETIMEDOUT" });
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
  });

  it("2. Wygasły token / 401 -> 1x ciche odświeżenie w tle bez błędu; przy trwałym 403 -> INVALID_AUTH i failover", async () => {
    // A: Sukces po 1x cichym odświeżeniu tokenu (zero błędów po stronie użytkownika)
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: { GEMINI_API_KEY: "expired-gem-tok" },
    });
    registerRefreshableToken("gemini", {
      provider: "gemini",
      getToken: () => ({ token: "expired-gem-tok", expiresAtMs: Date.now() + 60_000 }),
      refresh: async () => ({ token: "fresh-gem-tok", expiresAtMs: Date.now() + 3600_000 }),
    });

    // Sprawdź także proaktywne odświeżanie (exp - 300s)
    const expCheck = await checkExpiringTokensNow(Date.now());
    expect(expCheck.refreshed).toContain("gemini");

    const seenKeys: string[] = [];
    const okReply = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Test 401 auto-refresh" }],
      invoker: async (_c, ctx) => {
        seenKeys.push(ctx.apiKey);
        if (ctx.apiKey === "expired-gem-tok") {
          const err = new Error("401 Unauthorized") as Error & { status?: number };
          err.status = 401;
          throw err;
        }
        return { text: "Odświeżono po cichu!", tools: [] };
      },
    });
    expect(seenKeys).toEqual(["expired-gem-tok", "fresh-gem-tok"]);
    expect(okReply.reply.text).toBe("Odświeżono po cichu!");

    // B: Gdy odświeżenie zawiedzie -> INVALID_AUTH z odkażonym logiem i natychmiastowy failover na Groq
    resetUnifiedGatewayForTests();
    resetCredentialVaultForTests();
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: {
        GEMINI_API_KEY: "bad-gem-token-403",
        GROQ_API_KEY: "good-groq-tok",
      },
    });
    registerRefreshableToken("gemini", {
      provider: "gemini",
      getToken: () => ({ token: "bad-gem-token-403", expiresAtMs: Date.now() + 60_000 }),
      refresh: async () => null,
    });

    const failOverReply = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Test 403 failover" }],
      invoker: async (candidate) => {
        if (candidate.provider === "gemini") {
          const err = new Error("403 Forbidden bad-gem-token-403") as Error & { status?: number };
          err.status = 403;
          throw err;
        }
        return { text: "Bezszwowe przełączenie na Groq!", tools: [] };
      },
    });

    expect(failOverReply.reply.text).toBe("Bezszwowe przełączenie na Groq!");
    expect(failOverReply.reply.via).toBe("groq");
    expect(failOverReply.reply.fellBack).toBe(true);
    expect(getOrderedPoolKeys("gemini")).toEqual([]); // zły klucz wycofany z puli
    const diags = getSilentGatewayDiagnostics();
    expect(diags.some((d) => d.kind === "AUTH_INVALID")).toBe(true);
    expect(JSON.stringify(diags)).not.toContain("bad-gem-token-403");
  });

  it("3. 429 Quota + Retry-After rotacja kluczy GEMINI_API_KEYS oraz 402 + OpenRouter /api/v1/auth/key Pre-Flight & Budget Guard", async () => {
    // A: Multi-key pool GEMINI_API_KEYS + 429 z Retry-After -> rotuje do klucza #2 i OpenRouter :free
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: {
        GEMINI_API_KEYS: "gem-pool-1,gem-pool-2",
        OPENROUTER_API_KEY: "or-pool-key",
      },
    });

    const tried: string[] = [];
    const r429 = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Napisz kod Pythona" }],
      invoker: async (candidate) => {
        tried.push(`${candidate.provider}:${candidate.model}:${candidate.apiKey}`);
        if (candidate.provider === "gemini" && candidate.apiKey === "gem-pool-1") {
          const err = new Error("429 Too Many Requests") as Error & { status?: number; retryAfter?: number };
          err.status = 429;
          err.retryAfter = 90;
          throw err;
        }
        return { text: "Odpowiedź z drugiego klucza!", tools: [] };
      },
    });
    expect(r429.reply.text).toBe("Odpowiedź z drugiego klucza!");
    expect(tried[0]).toContain("gem-pool-1");
    expect(tried[1]).toContain("gem-pool-2");
    expect(getOrderedPoolKeys("gemini")).toEqual(["gem-pool-2"]); // gem-pool-1 na cooldownie 90s!

    // B: OpenRouter Paid Burst (/api/v1/auth/key <= 0.05) + 60 s cache + fallback na Tier 4 Ollama
    resetUnifiedGatewayForTests();
    resetCredentialVaultForTests();
    clearOpenRouterAuthKeyCache();
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: {
        OPENROUTER_API_KEY: "or-empty-key",
        OLLAMA_URL: "http://127.0.0.1:11434",
        MAX_DAILY_BUDGET_USD: "2.00",
      },
    });

    const authCalls: string[] = [];
    const mockFetch = vi.fn(async (url: string) => {
      authCalls.push(url);
      return new Response(JSON.stringify({ data: { limit_remaining: 0.02, usage: 4.98 } }), { status: 200 });
    });

    const paidCand = buildFrontierCascade({
      history: [{ role: "user", content: "Krytyczna decyzja" }],
      criticalReasoning: true,
    }).find((c) => c.tier === "TIER3_PAID_BURST")!;
    expect(paidCand).toBeDefined();

    const pf1 = await verifyPaidBurstPreFlight(paidCand, mockFetch as unknown as typeof fetch, 1000);
    expect(pf1.allowed).toBe(false);
    expect(pf1.reason).toBe("INSUFFICIENT_CREDITS");
    expect(pf1.cached).toBeUndefined();
    const pf2 = await verifyPaidBurstPreFlight(paidCand, mockFetch as unknown as typeof fetch, 20_000);
    expect(pf2.allowed).toBe(false);
    expect(pf2.cached).toBe(true);
    expect(authCalls).toHaveLength(1); // cache 60 s zadziałał!

    // Teraz executeWithUnifiedGateway pomija płatny Tier 3 bez wywołania chat/completions, gdy :free zawiedzie 402
    clearOpenRouterAuthKeyCache();
    let paidInvoked = 0;
    const rLowCredits = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Analiza" }],
      fetchImpl: mockFetch as unknown as typeof fetch,
      invoker: async (candidate) => {
        if (candidate.isPaid) {
          paidInvoked += 1;
          return { text: "Płatny nie powinien zostać wywołany!", tools: [] };
        }
        if (candidate.tier === "TIER1_FREE_SOTA") {
          const err = new Error("402 Payment Required insufficient credits") as Error & { status?: number };
          err.status = 402;
          throw err;
        }
        return { text: "Ocalało z Ollamy po 402!", tools: [] };
      },
    });
    expect(paidInvoked).toBe(0);
    expect(rLowCredits.reply.text).toBe("Ocalało z Ollamy po 402!");
    expect(getEndpointBreakerState("openrouter::free")?.state).toBe("NO_CREDITS");

    // C: Dzienny budżet MAX_DAILY_BUDGET_USD blokuje Tier 3 po przekroczeniu $2.00
    clearOpenRouterAuthKeyCache();
    recordGatewayPaidSpendUsd(2.05);
    const pfBudget = await verifyPaidBurstPreFlight(
      { ...paidCand, apiKey: "or-budget-key" },
      mockFetch as unknown as typeof fetch,
    );
    expect(pfBudget.allowed).toBe(false);
    expect(pfBudget.reason).toBe("MAX_DAILY_BUDGET_EXCEEDED");
  });

  it("4. Całkowity brak internetu -> lokalny Ollama Offline Mode + wszystkie 4 warianty badge Autopilota", async () => {
    syncCredentialVaultConfigSync({
      includeProcessEnv: false,
      envOverride: {
        GEMINI_API_KEY: "gem-online-key",
        OLLAMA_URL: "http://127.0.0.1:11434",
      },
    });

    // Badgowanie: SOTA Free
    expect(computeAutopilotBadge({ online: true }).text).toBe("🟢 Autopilot: SOTA Free (Gemini)");

    // Badgowanie: Colab Connected
    expect(computeAutopilotBadge({ online: true, tier: "TIER2_COLAB_GPU" }).text).toBe(
      "🟢 Autopilot: Colab GPU Connected",
    );

    // Badgowanie: Paid Burst ($0.12 today)
    expect(computeAutopilotBadge({ online: true, tier: "TIER3_PAID_BURST", spentTodayUsd: 0.12 }).text).toBe(
      "🟡 Autopilot: SOTA Paid Burst ($0.12 today)",
    );

    // Całkowity brak sieci -> Ollama survival + badge Local Offline Mode
    vi.stubGlobal("navigator", { onLine: false });
    const offlineReply = await executeWithUnifiedGateway({
      system: "JARVIS",
      history: [{ role: "user", content: "Pomóż offline" }],
      invoker: async (candidate) => {
        expect(candidate.provider).toBe("ollama");
        expect(candidate.tier).toBe("TIER4_LOCAL_SURVIVAL");
        return { text: "Działam w trybie lokalnym offline!", tools: [] };
      },
    });
    expect(offlineReply.reply.text).toBe("Działam w trybie lokalnym offline!");
    expect(offlineReply.tier).toBe("TIER4_LOCAL_SURVIVAL");
    recordAutopilotActiveTier("TIER4_LOCAL_SURVIVAL", "ollama");
    expect(computeAutopilotBadge({ online: false }).text).toBe("🟠 Autopilot: Local Offline Mode");
  });

  it("5. SystemDoctor (< 500 ms) naprawia uszkodzony JSON / wygasłe blokady i ColabZeroTouchDiscovery respektuje 90 s TTL + 1500 ms ping", async () => {
    localStorage.setItem("jarvis.lock.v1", "{corrupted_json");
    localStorage.setItem("jarvis.autocore.health.v1", "not-json!!!");
    localStorage.setItem("jarvis.colab.bootPendingUntil", String(Date.now() - 5000));
    localStorage.setItem("jarvis.colab.oauthExp.v1", String(Date.now() - 5000));

    const t0 = performance.now();
    const report = await runSystemDoctor({
      includeProcessEnv: false,
      envOverride: { GEMINI_API_KEY: "gem-doc-key" },
      probeFn: async () => false,
    });
    const elapsed = performance.now() - t0;

    expect(report.ok).toBe(true);
    expect(elapsed).toBeLessThan(500);
    expect(report.deadSessionsCleaned).toBeGreaterThanOrEqual(3);
    expect(localStorage.getItem("jarvis.lock.v1")).toBeNull();
    expect(localStorage.getItem("jarvis.colab.bootPendingUntil")).toBeNull();
    expect(getDetectedEnvKeysSummary(false).items.find((i) => i.name === "GEMINI_API_KEY")?.active).toBe(true);

    // Colab heartbeat > 90s -> 0 ms SLEEPING (zero fetch)
    const fetchSpy = vi.fn();
    const now = 1_700_000_000_000;
    const staleSnap = await refreshColabZeroTouchDiscovery({
      heartbeatJson: {
        status: "ONLINE",
        tunnel_url: "https://stale-colab.trycloudflare.com",
        last_seen: new Date(now - (COLAB_HEARTBEAT_TTL_MS + 5_000)).toISOString(),
      },
      fetchImpl: fetchSpy as unknown as typeof fetch,
      now,
    });
    expect(staleSnap.state).toBe("SLEEPING");
    expect(staleSnap.reason).toBe("heartbeat_stale_gt_90s");
    expect(fetchSpy).not.toHaveBeenCalled();

    // Colab heartbeat świeży, ale ping wolniejszy niż 1500 ms -> SLEEPING
    const slowFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new Error("AbortError"));
            return;
          }
          const timer = setTimeout(() => {
            resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }));
          }, 1600);
          init?.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(new Error("AbortError"));
            },
            { once: true },
          );
        }),
    );
    vi.useFakeTimers();
    const slowPromise = refreshColabZeroTouchDiscovery({
      heartbeatJson: {
        status: "ONLINE",
        tunnel_url: "https://slow-colab.trycloudflare.com",
        last_seen: new Date(Date.now() - 5000).toISOString(),
      },
      fetchImpl: slowFetch as unknown as typeof fetch,
      now: Date.now(),
    });
    await vi.advanceTimersByTimeAsync(1600);
    const slowSnap = await slowPromise;
    expect(slowSnap.state).toBe("SLEEPING");
  });

  it("6. Google Drive private vault (jarvis-vault.json + kaggle.json + colab_heartbeat.json) zasila Colab, Kaggle i darmowe SOTA", async () => {
    store.setSettings({
      colabOAuthAccessToken: "ya29.test_drive_token_1234",
    });
    const nowIso = new Date().toISOString();
    const driveFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/v1/google-sync")) {
        return new Response(JSON.stringify({ ok: true, keys: {}, quotaProject: "jarvis-drive-proj" }), { status: 200 });
      }
      if (url.includes("googleapis.com/drive/v3/files?")) {
        return new Response(
          JSON.stringify({
            files: [
              { id: "file-vault", name: "jarvis-vault.json" },
              { id: "file-kaggle", name: "kaggle.json" },
              { id: "file-hb", name: "colab_heartbeat.json" },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/files/file-vault?alt=media")) {
        return new Response(
          JSON.stringify({
            gemini: "demo-gemini-vault-key-1",
            cerebras: "demo-cerebras-vault-key-1",
            mistral: "demo-mistral-vault-key-1",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/files/file-kaggle?alt=media")) {
        return new Response(
          JSON.stringify({
            username: "artur_kaggle_drive",
            key: "kg_test_key_from_drive_01",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/files/file-hb?alt=media")) {
        return new Response(
          JSON.stringify({
            status: "ONLINE",
            tunnel_url: "https://drive-colab-test.trycloudflare.com",
            model: "Qwen/Qwen2.5-14B-Instruct",
            gpu: "T4",
            last_seen: nowIso,
          }),
          { status: 200 },
        );
      }
      if (url.includes("drive-colab-test.trycloudflare.com/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: "Qwen/Qwen2.5-14B-Instruct" }] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const directVault = await discoverPrivateVaultAndKaggleFromDrive("ya29.test_drive_token_1234", driveFetch as unknown as typeof fetch);
    expect(directVault.keys.gemini).toBe("demo-gemini-vault-key-1");
    expect(directVault.keys.cerebras).toBe("demo-cerebras-vault-key-1");
    expect(directVault.keys.mistral).toBe("demo-mistral-vault-key-1");
    expect(directVault.kaggleUsername).toBe("artur_kaggle_drive");
    expect(directVault.heartbeatOnline).toBe(true);

    const syncRes = await syncKeysFromGoogleAccount({
      silent: true,
      force: true,
      fetchImpl: driveFetch as unknown as typeof fetch,
    });
    expect(syncRes.ok).toBe(true);
    expect(store.settings.keys.gemini).toContain("demo-gemini-vault-key-1");
    expect(store.settings.keys.cerebras).toContain("demo-cerebras-vault-key-1");
    expect(store.settings.keys.mistral).toContain("demo-mistral-vault-key-1");
    expect(store.settings.kaggleUsername).toBe("artur_kaggle_drive");
    expect(store.settings.kaggleApiToken).toContain("kg_test_key_from_drive_01");
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);
    expect(getColabZeroTouchSnapshot().state).toBe("ONLINE");
  });

  it("7. refreshColabZeroTouchDiscovery odczytuje colab_heartbeat.json bezpośrednio przez Google Drive API (Android APK + Ubuntu)", async () => {
    store.setSettings({
      colabOAuthAccessToken: "ya29.test_hb_drive_token_02",
    });
    const nowIso = new Date().toISOString();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("googleapis.com/drive/v3/files?q=")) {
        return new Response(JSON.stringify({ files: [{ id: "hb-drive-id", name: "colab_heartbeat.json" }] }), { status: 200 });
      }
      if (url.includes("/files/hb-drive-id?alt=media")) {
        return new Response(
          JSON.stringify({
            status: "ONLINE",
            tunnel_url: "https://apk-colab-drive.trycloudflare.com",
            model: "Qwen/Qwen2.5-14B-Instruct",
            last_seen: nowIso,
          }),
          { status: 200 },
        );
      }
      if (url.includes("apk-colab-drive.trycloudflare.com/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: "Qwen/Qwen2.5-14B-Instruct" }] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const snap = await refreshColabZeroTouchDiscovery({ fetchImpl: fetchMock as unknown as typeof fetch });
    expect(snap.state).toBe("ONLINE");
    expect(snap.endpointUrl).toContain("apk-colab-drive.trycloudflare.com/v1");
  });

  it("8. connectAnything rozpoznaje KGAT_, kaggle.json, Google ya29. oraz wielowierszowy blok .env", async () => {
    setKaggleHttpTransportForTests(async (opts) => {
      const u = store.settings.kaggleUsername || "test_kaggle_user";
      return { status: 200, url: opts.url, headers: {}, data: [{ ref: `${u}/demo-kernel` }] };
    });

    const kaggleRes = await connectAnything("KGAT_test1234567890");
    expect(kaggleRes.ok).toBe(true);
    expect(kaggleRes.kind).toBe("kaggle");
    expect(store.settings.kaggleApiToken).toBe("KGAT_test1234567890");

    const envRes = await connectAnything(
      [
        "# plik ~/.config/jarvis/.env",
        "GEMINI_API_KEY=demo-gemini-env-1",
        "CEREBRAS_API_KEY=demo-cerebras-env-1",
        "MISTRAL_API_KEY=demo-mistral-env-1",
        "KAGGLE_USERNAME=env_kaggle_user",
        "KAGGLE_API_TOKEN=KGAT_test_env_987654",
      ].join("\n"),
    );
    expect(envRes.ok).toBe(true);
    expect(envRes.kind).toBe("api_key");
    expect(store.settings.keys.gemini).toBe("demo-gemini-env-1");
    expect(store.settings.keys.cerebras).toBe("demo-cerebras-env-1");
    expect(store.settings.keys.mistral).toBe("demo-mistral-env-1");
    expect(store.settings.kaggleUsername).toBe("env_kaggle_user");
    expect(store.settings.kaggleApiToken).toBe("KGAT_test_env_987654");
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);

    const googleRes = await connectAnything("ya29.test_pasted_google_session_1");
    expect(googleRes.ok).toBe(true);
    expect(googleRes.kind).toBe("colab");
    expect(store.settings.colabOAuthAccessToken).toBe("ya29.test_pasted_google_session_1");
  });

  it("9. applyUbuntuPairUri pobiera Colab OAuth, Kaggle T4x2 i klucze API przez POST /api/credentials/export-for-mobile", async () => {
    setKaggleHttpTransportForTests(async (opts) => ({
      status: 200,
      url: opts.url,
      headers: {},
      data: [{ ref: "ubuntu_kaggle/demo-kernel" }],
    }));

    const fetchStub = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/health")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/kaggle/status")) {
        return new Response(
          JSON.stringify({
            ok: true,
            installed: true,
            authenticated: true,
            authMethod: "kaggle_json",
            username: "ubuntu_kaggle",
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/credentials/export-for-mobile")) {
        expect(init?.method).toBe("POST");
        const hdrs = (init?.headers || {}) as Record<string, string>;
        expect(hdrs["X-Jarvis-Confirm-Sync"]).toBe("1");
        return new Response(
          JSON.stringify({
            ok: true,
            colabToken: {
              clientId: "test-client-id.apps.googleusercontent.com",
              clientSecret: "test-client-sec",
              refreshToken: "1//test-refresh-ubuntu-sync",
              quotaProject: "jarvis-ubuntu-proj",
              source: "colab-cli",
            },
            kaggle: {
              username: "ubuntu_kaggle",
              credentialPayload: JSON.stringify({ username: "ubuntu_kaggle", key: "kg_ubuntu_sync_key_1" }),
            },
            envKeys: {
              gemini: "demo-gemini-qr-sync",
              cerebras: "demo-cerebras-qr-sync",
              mistral: "demo-mistral-qr-sync",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchStub);

    const paired = await applyUbuntuPairUri("jarvis-ubuntu://pair?host=192.168.1.44&live=3230&token=ubtok123&name=AsusPC");
    expect(paired.ok).toBe(true);
    expect(store.settings.colabOAuthRefreshToken).toBe("1//test-refresh-ubuntu-sync");
    expect(store.settings.colabOAuthClientId).toBe("test-client-id.apps.googleusercontent.com");
    expect(store.settings.colabQuotaProject).toBe("jarvis-ubuntu-proj");
    expect(store.settings.kaggleUsername).toBe("ubuntu_kaggle");
    expect(store.settings.kaggleApiToken).toContain("kg_ubuntu_sync_key_1");
    expect(store.settings.keys.gemini).toBe("demo-gemini-qr-sync");
    expect(store.settings.keys.cerebras).toBe("demo-cerebras-qr-sync");
    expect(store.settings.keys.mistral).toBe("demo-mistral-qr-sync");
    expect(store.settings.zeroKeyCloudEnabled).toBe(true);
  });
});
