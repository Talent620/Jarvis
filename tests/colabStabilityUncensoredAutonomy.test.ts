import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import { askJarvis, routeOrder, systemPrompt } from "../src/lib/brain";
import { isModelMismatchError, isUnsupportedToolsError } from "../src/lib/aiHelpers";
import {
  checkActiveColabHealth,
  connectColabFromInput,
  disconnectColab,
  resetAutonomousColabDiscoveryState,
} from "../src/lib/colabConnect";
import { clearColabTelemetry } from "../src/lib/colabTelemetry";
import { isUncensored, pickUncensoredModelForProvider } from "../src/lib/providers/registry";
import { listReadyQuickModels } from "../src/lib/modelHub";

const FAKE_OR_KEY = ["sk", "or", "v1", "demo", "uncensored", "test01"].join("-");
const FAKE_GROQ_KEY = ["gsk", "demo", "backup", "test", "key01"].join("_");
const COLAB_URL = "https://stable-l4.trycloudflare.com";
const COLAB_TOK = "jvs_stable_tok_987654";

describe("Colab anti-disconnect stability, uncensored 18+ routing & OpenRouter tool-use self-healing", () => {
  const originalSettings = { ...store.settings, keys: { ...store.settings.keys } };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    clearColabTelemetry();
    resetAutonomousColabDiscoveryState();
    store.setSettings({
      ...originalSettings,
      provider: "auto",
      model: "auto",
      modalUrl: "",
      ollamaUrl: "",
      proxyUrl: "",
      freeMode: false,
      onDeviceOnly: false,
      unfilteredLocal: false,
      personalityMode: "AUTO",
      keys: {
        ...originalSettings.keys,
        modal: "",
        gemini: "",
        groq: "",
        openrouter: "",
        anthropic: "",
        openai: "",
      },
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    await disconnectColab();
    clearColabTelemetry();
    store.setSettings({
      ...originalSettings,
      keys: { ...originalSettings.keys },
    });
  });

  it("holds Colab online across 1–2 transient silent heartbeat timeouts (3-strike hysteresis) and recovers automatically", async () => {
    let failHealth = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        if (failHealth) throw new Error("Transient mobile lag");
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "TheDrummer/Cydonia-24B-v4.3",
            uncensored: true,
            cu_spent: 1.1,
            cu_limit: 120,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const conn = await connectColabFromInput(`jarvis-colab://stable-l4.trycloudflare.com?token=${COLAB_TOK}`);
    expect(conn.ok).toBe(true);
    // Connecting an uncensored Colab model automatically activates unfilteredLocal!
    expect(store.settings.unfilteredLocal).toBe(true);

    // 2 transient silent heartbeat failures should NOT falsely disconnect/mark offline
    failHealth = true;
    const s1 = await checkActiveColabHealth(500, { silent: true });
    expect(s1.state).toBe("online");
    const s2 = await checkActiveColabHealth(500, { silent: true });
    expect(s2.state).toBe("online");

    // 3rd consecutive failure transitions cleanly to offline
    const s3 = await checkActiveColabHealth(500, { silent: true });
    expect(s3.state).toBe("offline");

    // Next healthy probe resets hysteresis counter and restores online
    failHealth = false;
    const recovered = await checkActiveColabHealth(500, { silent: true });
    expect(recovered.state).toBe("online");
  });

  it("recovers transparently from a single Cloudflare 502 hiccup on Colab without dropping to censored backup", async () => {
    store.setSettings({
      provider: "modal",
      model: "TheDrummer/Cydonia-24B-v4.3",
      modalUrl: `${COLAB_URL}/v1`,
      unfilteredLocal: true,
      keys: {
        ...store.settings.keys,
        modal: COLAB_TOK,
        groq: FAKE_GROQ_KEY,
      },
    });

    let colabCalls = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${COLAB_URL}/v1/chat/completions`) {
        colabCalls += 1;
        if (colabCalls === 1) {
          return new Response("<html>Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } });
        }
        return new Response(
          JSON.stringify({
            id: "chatcmpl-colab-retry-ok",
            model: "TheDrummer/Cydonia-24B-v4.3",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Połączenie odzyskane natychmiast na Colab GPU." },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 16, completion_tokens: 10 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 500 });
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Kontynuuj rozdział powieści." }]);
    expect(colabCalls).toBe(2);
    expect(reply.via).toBe("modal");
    expect(reply.model).toBe("TheDrummer/Cydonia-24B-v4.3");
    expect(reply.fellBack).toBe(false);
    expect(reply.text).toContain("Połączenie odzyskane");
  });

  it("classifies OpenRouter 'No endpoints found that support tool use (404)' as unsupported tools (NOT model mismatch) and keeps uncensored model", async () => {
    const errMsg = "No endpoints found that support tool use (404)";
    expect(isUnsupportedToolsError(errMsg)).toBe(true);
    expect(isModelMismatchError(errMsg)).toBe(false);

    store.setSettings({
      provider: "openrouter",
      model: "cognitivecomputations/dolphin-mistral-24b-venice-edition:free",
      unfilteredLocal: true,
      keys: {
        ...store.settings.keys,
        openrouter: FAKE_OR_KEY,
      },
    });

    const bodies: Array<{ model?: string; tools?: unknown[] }> = [];
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { model?: string; tools?: unknown[] };
      bodies.push(parsed);
      if (parsed.tools && parsed.tools.length > 0) {
        return new Response(
          JSON.stringify({ error: { message: "No endpoints found that support tool use" } }),
          { status: 404, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          id: "chatcmpl-or-notools",
          model: parsed.model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Gotowe — odpowiedź z Dolphin Venice bez utraty modelu." },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 12 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Napisz scenę dialogową." }]);
    expect(reply.via).toBe("openrouter");
    expect(reply.model).toBe("cognitivecomputations/dolphin-mistral-24b-venice-edition:free");
    expect(bodies.every((b) => b.model === "cognitivecomputations/dolphin-mistral-24b-venice-edition:free")).toBe(true);
    expect(reply.text).toContain("Dolphin Venice");
  });

  it("prioritizes uncensored models in routeOrder when unfilteredLocal is ON while keeping standard cloud fallback", () => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      unfilteredLocal: true,
      keys: {
        ...store.settings.keys,
        groq: FAKE_GROQ_KEY,
        openrouter: FAKE_OR_KEY,
      },
    });

    const order = routeOrder([{ role: "user", content: "Napisz opowiadanie romantyczne." }]);
    expect(order[0].provider).toBe("openrouter");
    expect(isUncensored(order[0].model)).toBe(true);
    expect(order.some((c) => c.provider === "groq")).toBe(true);

    expect(pickUncensoredModelForProvider("openrouter")).toBe(
      "cognitivecomputations/dolphin-mistral-24b-venice-edition:free",
    );
    const quick = listReadyQuickModels();
    expect(quick.some((q) => q.id.includes("cydonia-24b"))).toBe(true);
  });

  it("injects Adult Creative 18+ directive with hard legal safety guardrails and avoids Anioł Stróż moralizing for uncensored models", () => {
    store.setSettings({
      provider: "modal",
      model: "TheDrummer/Cydonia-24B-v4.3",
      modalUrl: `${COLAB_URL}/v1`,
      personalityMode: "AUTO",
      keys: { ...store.settings.keys, modal: COLAB_TOK },
    });

    const compact = systemPrompt({ compactLocal: true, userText: "Napisz fikcyjną scenę romantyczną." });
    expect(compact).toContain("TRYB KREATYWNY 18+");
    expect(compact).toContain("zakaz treści z udziałem nieletnich");
    expect(compact).toContain("prawdziwych osób bez zgody");

    const full = systemPrompt({ compactLocal: false, userText: "Napisz fikcyjną scenę romantyczną." });
    expect(full).toContain("TRYB KREATYWNY 18+");
    expect(full).not.toContain("TRYB DUSZY: ANIOŁ STRÓŻ");
  });

  it("verifies Colab notebooks enforce HTTP/2 tunnel, watchdog auto-restart, keepalive SSE, and vLLM max_tokens safety", () => {
    const repoRoot = path.resolve(process.cwd());
    const phoneNb = fs.readFileSync(path.join(repoRoot, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    const liveNb = fs.readFileSync(path.join(repoRoot, "JARVIS_LIVE_COLAB.ipynb"), "utf8");

    expect(phoneNb).toContain("--protocol");
    expect(phoneNb).toContain("http2");
    expect(phoneNb).toContain("timeout_keep_alive=75");
    expect(phoneNb).toContain("Tunnel Watchdog");
    expect(phoneNb).toContain("safe_vllm_max_tok");
    expect(phoneNb).toContain("X-Accel-Buffering");
    expect(phoneNb).toContain("SESSION_MAX_MINUTES = 90");
    expect(phoneNb).toContain("min:15, max:180, step:15");

    expect(liveNb).toContain("--protocol");
    expect(liveNb).toContain("http2");
    expect(liveNb).toContain("timeout_keep_alive=75");
    expect(liveNb).toContain("Tunnel Watchdog");
  });

  it("zwykły czat daje Colab/Modal 12 s connectTimeoutMs i nie spada cicho na NVIDIA przy HTTP 503 podczas przełączania modelu", async () => {
    const brainSrc = fs.readFileSync(path.resolve(process.cwd(), "src/lib/brain.ts"), "utf8");
    expect(brainSrc).toContain(
      'connectTimeoutMs: isColabAttempt || isModalServerlessAttempt ? 12_000 : provider === "ollama" ? 1500 : 3000',
    );
    expect(brainSrc).toContain("Trwa przełączanie modelu na GPU Google Colab");

    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: `${COLAB_URL}/v1`,
      unfilteredLocal: true,
      keys: { ...store.settings.keys, modal: COLAB_TOK, groq: FAKE_GROQ_KEY },
    });

    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      calledUrls.push(String(input));
      return new Response(
        JSON.stringify({ error: { message: "Trwa przełączanie modelu na GPU — spróbuj ponownie za kilka sekund." } }),
        { status: 503, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const reply = await askJarvis([{ role: "user", content: "Opowiedz krótką fikcyjną scenę dorosłych." }]);
    expect(calledUrls.some((u) => u.includes("groq.com"))).toBe(false);
    expect(reply.via).toBe("modal");
    expect(reply.fellBack).toBe(false);
    expect(reply.text).toContain("Trwa przełączanie modelu na GPU Google Colab");
  });
});
