import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { store } from "../src/lib/store";
import { askJarvis, routeOrder } from "../src/lib/brain";
import { connectColabFromInput, disconnectColab } from "../src/lib/colabConnect";
import { clearColabTelemetry, setColabBudgetConfig } from "../src/lib/colabTelemetry";
import { budgetGate } from "../src/lib/autocore/budget";
import { formatReplyProvenance, formatReplyProviderLabel, isColabEndpointUrl } from "../src/lib/providerNames";
import { detectEmotionalWeather, POLISH_CRISIS_HELPLINES } from "../src/lib/lifeCompass";
// @ts-expect-error ESM proxy provider security helper
import { openaiHostAllowed } from "../proxy/lib/providers.js";
// @ts-expect-error ESM Ubuntu live-voice server & LLM router
import { createLiveVoiceServer } from "../live-voice/server.mjs";
// @ts-expect-error ESM Ubuntu live-voice streaming LLM
import { streamVoiceLlm } from "../live-voice/llm.mjs";

const COLAB_URL = "https://audit-colab-route.trycloudflare.com";
const COLAB_TOKEN = "jvs_audit_tok_1234567890";
const COLAB_MODEL = "dphn/Dolphin-Mistral-24B-Venice-Edition";
const PROXY_URL = "https://jarvis-proxy.example.workers.dev";

function resetState() {
  clearColabTelemetry();
  setColabBudgetConfig({
    totalPoolCu: 1200,
    sessionLimitCu: 50,
    dailyLimitCu: 120,
    monthlyLimitCu: 1200,
    smartCuSaver: false,
    autoDisconnectOnLimit: true,
    activeAccountLabel: "Konto 1",
  });
  store.setSettings({
    provider: "auto",
    model: "auto",
    modalUrl: "",
    proxyUrl: "",
    ollamaUrl: "",
    webllmEnabled: false,
    onDeviceOnly: false,
    freeMode: false,
    localFirstSimple: false,
    speculativeMode: false,
    aiMonthlyBudgetUsd: 0,
    keys: {
      gemini: "",
      groq: "",
      openai: "",
      anthropic: "",
      openrouter: "",
      modal: "",
    },
  });
}

describe("Colab routing audit, provenance transparency & Android/Ubuntu/Colab integration", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetState();
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    await disconnectColab();
  });

  it("Android/Web -> Colab: calls Colab tunnel directly even when proxyUrl is configured (no HTTP 403 silent failover to Gemini)", async () => {
    store.setSettings({
      provider: "modal",
      model: COLAB_MODEL,
      modalUrl: `${COLAB_URL}/v1`,
      proxyUrl: PROXY_URL,
      keys: {
        ...store.settings.keys,
        modal: COLAB_TOKEN,
        gemini: "AIzaFakeGeminiBackup123",
      },
    });

    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.startsWith(PROXY_URL)) {
        // Real proxy rejects trycloudflare.com with 403!
        return new Response(JSON.stringify({ error: "Host niedozwolony: audit-colab-route.trycloudflare.com" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === `${COLAB_URL}/v1/chat/completions`) {
        return new Response(
          JSON.stringify({
            id: "chatcmpl-colab-1",
            model: COLAB_MODEL,
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Odpowiedź bezpośrednio z Google Colab GPU." },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 18, completion_tokens: 12 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Napisz krótkie opowiadanie przygodowe." }]);

    expect(requestedUrls).toEqual([`${COLAB_URL}/v1/chat/completions`]);
    expect(requestedUrls.some((u) => u.startsWith(PROXY_URL))).toBe(false);
    expect(reply.via).toBe("modal");
    expect(reply.model).toBe(COLAB_MODEL);
    expect(reply.fellBack).toBe(false);
    expect(reply.fellBackReason).toBeUndefined();
    expect(formatReplyProvenance(reply, store.settings.modalUrl)).toBe(
      `via Google Colab GPU · ${COLAB_MODEL}`,
    );
  });

  it("Android/Web fallback transparency: when Colab returns 503, fallback reply exposes actual provider, model, fellBack=true & fellBackReason", async () => {
    store.setSettings({
      provider: "modal",
      model: COLAB_MODEL,
      modalUrl: `${COLAB_URL}/v1`,
      keys: {
        ...store.settings.keys,
        modal: COLAB_TOKEN,
        groq: "gsk_fake_backup_key_123456",
      },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(COLAB_URL)) {
        return new Response(JSON.stringify({ error: { message: "Colab switching model" } }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("api.groq.com")) {
        return new Response(
          JSON.stringify({
            id: "chatcmpl-groq-fb",
            model: "moonshotai/kimi-k2-instruct",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Odpowiedź z zapasowego Groq." },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 15, completion_tokens: 9 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Napisz krótkie podsumowanie architektury." }]);

    expect(reply.via).toBe("groq");
    expect(reply.model).toBeTruthy();
    expect(reply.fellBack).toBe(true);
    expect(reply.fellBackReason).toBeTruthy();
    const label = formatReplyProvenance(reply, store.settings.modalUrl);
    expect(label).toContain("via Groq");
    expect(label).toContain(String(reply.model));
    expect(label).toContain("↪ zapasowy");
  });

  it("Colab connect clears stale onDeviceOnly and Colab CU endpoint is not blocked by cloud USD budgetGate", async () => {
    store.setSettings({
      onDeviceOnly: true,
      aiMonthlyBudgetUsd: 5,
      ollamaUrl: "http://127.0.0.1:11434",
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${COLAB_URL}/health`) {
        return new Response(
          JSON.stringify({ ok: true, gpu: "NVIDIA L4", vram_gb: 22.5, model: COLAB_MODEL, uncensored: true }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const conn = await connectColabFromInput(
      `jarvis-colab://${COLAB_URL.replace(/^https?:\/\//, "")}?token=${COLAB_TOKEN}&model=${encodeURIComponent(COLAB_MODEL)}`,
    );
    expect(conn.ok).toBe(true);
    expect(store.settings.onDeviceOnly).toBe(false);
    expect(isColabEndpointUrl(store.settings.modalUrl)).toBe(true);
    expect(formatReplyProviderLabel("modal", store.settings.modalUrl)).toBe("Google Colab GPU");
    expect(budgetGate("modal", COLAB_MODEL).allowed).toBe(true);

    const order = routeOrder([{ role: "user", content: "Opowiedz historię o wyprawie w góry." }]);
    expect(order[0]?.provider).toBe("modal");
    expect(order[0]?.model).toBe(COLAB_MODEL);
  });

  it("Ubuntu live-voice server + streamVoiceLlm: routes to connected Colab and exposes exact provider/model/fallback metadata", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-audit-"));
    const srv = createLiveVoiceServer({
      port: 0,
      host: "127.0.0.1",
      dbPath: path.join(tmpDir, "mem.db"),
      token: "ubuntu_live_tok_test",
      colabHealthProbe: async () => ({
        ok: true,
        data: { gpu: "NVIDIA L4", vram_gb: 22.5, model: COLAB_MODEL, cu_spent: 0.4, cu_limit: 50 },
      }),
    });

    try {
      const info = await srv.start();
      const base = `http://127.0.0.1:${info.port}`;
      const connRes = await fetch(`${base}/api/colab/connect`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-live-token": "ubuntu_live_tok_test",
        },
        body: JSON.stringify({
          pairing: `jarvis-colab://${COLAB_URL.replace(/^https?:\/\//, "")}?token=${COLAB_TOKEN}&model=${encodeURIComponent(COLAB_MODEL)}`,
        }),
      });
      const connJson = (await connRes.json()) as { ok: boolean; colab?: { connected: boolean; model: string } };
      expect(connRes.status).toBe(200);
      expect(connJson.ok).toBe(true);
      expect(connJson.colab?.connected).toBe(true);
      expect(connJson.colab?.model).toBe(COLAB_MODEL);

      // 1) Normal Colab response via streamVoiceLlm
      const okTurn = await streamVoiceLlm({
        messages: [{ role: "user", content: "Cześć, opowiedz ciekawostkę." }],
        profile: { provider: "openai_compatible", endpoint: `${COLAB_URL}/v1`, model: COLAB_MODEL, apiKey: COLAB_TOKEN },
        customStreamProvider: async ({ onDelta }: { onDelta: (d: string) => void }) => {
          onDelta("Odpowiedź prosto z Colaba.");
          return { outputTokens: 6 };
        },
      });
      expect(okTurn.provider).toBe("openai_compatible");
      expect(okTurn.model).toBe(COLAB_MODEL);
      expect(okTurn.fellBack).toBe(false);
      expect(okTurn.fallbackReason).toBeNull();

      // 2) Colab error -> fallback to local Ollama exposes fellBack=true + fallbackReason + fallback model
      const fbTurn = await streamVoiceLlm({
        messages: [{ role: "user", content: "Cześć, opowiedz ciekawostkę." }],
        profile: {
          provider: "openai_compatible",
          endpoint: `${COLAB_URL}/v1`,
          model: COLAB_MODEL,
          apiKey: COLAB_TOKEN,
          fallback_provider: "ollama",
          fallback_model: "qwen3:4b-instruct-2507-q4_K_M",
        },
        customStreamProvider: async ({ profile, onDelta }: { profile: { provider: string }; onDelta: (d: string) => void }) => {
          if (profile.provider === "openai_compatible") throw new Error("OpenAI-compat HTTP 502: tunnel reset");
          onDelta("Odpowiedź z lokalnej Ollamy.");
          return { outputTokens: 5 };
        },
      });
      expect(fbTurn.provider).toBe("ollama");
      expect(fbTurn.model).toBe("qwen3:4b-instruct-2507-q4_K_M");
      expect(fbTurn.fellBack).toBe(true);
      expect(fbTurn.fallbackReason).toContain("502");
    } finally {
      await srv.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("preserves existing safety & security boundaries intact (proxy SSRF allowlist & Guardian/Crisis Shield)", () => {
    // Proxy /openai allowlist must STILL block arbitrary / non-allowlisted hosts
    expect(openaiHostAllowed("evil.example.com")).toBe(false);
    expect(openaiHostAllowed("audit-colab-route.trycloudflare.com")).toBe(false);
    expect(openaiHostAllowed("api.groq.com")).toBe(true);

    // Guardian emotional support & Crisis Shield helpline remain intact
    const weather = detectEmotionalWeather("wszystko się wali, nie daję rady");
    expect(weather.weather).toBe("storm");
    expect(weather.needsGuardian).toBe(true);
    expect(POLISH_CRISIS_HELPLINES).toContain("116 123");
  });
});
