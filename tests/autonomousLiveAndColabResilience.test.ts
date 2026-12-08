// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { store } from "../src/lib/store";
import {
  _resetModalControlForTest,
  activateModalServerlessForLive,
  connectModalFromInput,
  getModalStatus,
  hasConfiguredModalServerless,
  resolveEffectiveModalServerlessConfig,
  wakeModalGpu,
} from "../src/lib/modalControl";
import { clearModalServerlessBackup, saveModalServerlessBackup } from "../src/lib/modalVoice";
import { connectColabFromInput, disconnectColab } from "../src/lib/colabConnect";
import { PROVIDERS } from "../src/lib/providers/registry";
import { clearColabTelemetry, setColabBudgetConfig } from "../src/lib/colabTelemetry";
import {
  COLAB_MCP_ENDPOINT,
  importGoogleTokenJsonToSettings,
  resetColabAutoRuntimeCacheForTests,
  startAndConnectColabAuto,
} from "../src/lib/colabAutoLauncher";

const REPO_ROOT = path.resolve(process.cwd());
const origSettings = { ...store.settings };
const origFetch = globalThis.fetch;

function makeJsonResp(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Autonomous Live Voice, Modal 72B Coexistence & Self-Healing Headless Colab", () => {
  beforeEach(() => {
    localStorage.clear();
    clearModalServerlessBackup();
    clearColabTelemetry();
    _resetModalControlForTest();
    resetColabAutoRuntimeCacheForTests();
    store.setSettings({
      ...origSettings,
      provider: "auto",
      model: "auto",
      modalUrl: "",
      modalVoiceUrl: "",
      keys: { ...origSettings.keys, modal: "" },
      colabOAuthClientId: "",
      colabOAuthClientSecret: "",
      colabOAuthRefreshToken: "",
      colabOAuthAccessToken: "",
      colabQuotaProject: "",
      colabActiveRuntimeName: "",
      colabActiveSessionName: "",
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    await disconnectColab().catch(() => {});
    clearModalServerlessBackup();
    clearColabTelemetry();
    _resetModalControlForTest();
    resetColabAutoRuntimeCacheForTests();
    store.setSettings({ ...origSettings });
  });

  it("keeps Modal 72B discoverable, wakeable, and 1-click activatable even after Colab overwrites modalUrl", async () => {
    const modalBrain = "https://demo--jarvis-brain-serve.modal.run/v1";
    const modalVoice = "https://demo--jarvis-voice-web.modal.run";
    const modalSecret = "jvllm_demo_resilience_1234";
    const colabTunnel = "https://temp-colab-session.trycloudflare.com";

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("demo--jarvis-brain-serve.modal.run/v1/models")) {
        return makeJsonResp({ data: [{ id: "Qwen/Qwen2.5-72B-Instruct-AWQ" }] });
      }
      if (url.includes("demo--jarvis-voice-web.modal.run/health")) {
        return makeJsonResp({ ok: true });
      }
      if (url === `${colabTunnel}/health`) {
        return makeJsonResp({
          ok: true,
          gpu: "NVIDIA A100-SXM4-40GB",
          vram_gb: 40,
          model: "Qwen/Qwen3-32B-AWQ",
          engine: "vllm",
        });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const mRes = await connectModalFromInput(
      `jarvis-modal://pair?url=${encodeURIComponent(modalBrain)}&voice=${encodeURIComponent(modalVoice)}&token=${modalSecret}&model=Qwen%2FQwen2.5-72B-Instruct-AWQ`,
      { backgroundWake: false },
    );
    expect(mRes.ok).toBe(true);
    expect(store.settings.modalUrl).toBe(modalBrain);

    // Connecting Colab temporarily overwrites store.settings.modalUrl with trycloudflare.com
    const cRes = await connectColabFromInput(`jarvis-colab://temp-colab-session.trycloudflare.com?token=jcolab_tmp_999`);
    expect(cRes.ok).toBe(true);
    expect(store.settings.modalUrl).toBe(`${colabTunnel}/v1`);

    // Modal 72B remains visible and wakeable via resolveEffectiveModalServerlessConfig
    expect(hasConfiguredModalServerless()).toBe(true);
    const eff = resolveEffectiveModalServerlessConfig();
    expect(eff.fromBackup).toBe(true);
    expect(eff.brainUrl).toBe(modalBrain);
    expect(eff.token).toBe(modalSecret);

    const stBeforeWake = getModalStatus();
    expect(stBeforeWake.state).not.toBe("unconfigured");
    expect(stBeforeWake.brainUrl).toBe(modalBrain);

    _resetModalControlForTest();
    const woken = await wakeModalGpu();
    expect(woken.state).toBe("online");
    expect(woken.brainUrl).toBe(modalBrain);
    expect(woken.activeModel).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");

    // 1-click activation restores *.modal.run + jvllm_ token immediately
    const activated = activateModalServerlessForLive();
    expect(activated.ok).toBe(true);
    expect(store.settings.modalUrl).toBe(modalBrain);
    expect(store.settings.keys.modal).toBe(modalSecret);
    expect(store.settings.model).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
  });

  it("askModal seamlessly fails over from a dead Colab tunnel to the Modal 72B backup endpoint", async () => {
    const modalBackupUrl = "https://demo--jarvis-brain-serve.modal.run/v1";
    const modalBackupKey = "jvllm_backup_key_999";

    saveModalServerlessBackup({
      modalUrl: modalBackupUrl,
      modalKey: modalBackupKey,
      model: "Qwen/Qwen2.5-72B-Instruct-AWQ",
    });
    store.setSettings({
      provider: "modal",
      modalUrl: "https://dead-tunnel.trycloudflare.com/v1",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      keys: { ...store.settings.keys, modal: "jcolab_dead_tok" },
    });

    const calledUrls: string[] = [];
    let seenAuth = "";
    let seenModel = "";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("dead-tunnel.trycloudflare.com")) {
        throw new TypeError("Failed to fetch");
      }
      if (url === `${modalBackupUrl}/chat/completions`) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        seenAuth = hdrs.authorization || hdrs.Authorization || "";
        const body = JSON.parse(String(init?.body || "{}")) as { model?: string; stream?: boolean };
        seenModel = String(body.model || "");
        if (body.stream) {
          const sse = [
            'data: {"id":"1","choices":[{"delta":{"content":"Dzień dobry "}}]}',
            "",
            'data: {"id":"1","choices":[{"delta":{"content":"z Modala 72B!"}}]}',
            "",
            "data: [DONE]",
            "",
          ].join("\n");
          return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
        }
        return makeJsonResp({
          choices: [{ message: { role: "assistant", content: "Dzień dobry z Modala 72B!" } }],
        });
      }
      return makeJsonResp({ error: "unexpected" }, 404);
    }) as typeof fetch;

    const deltas: string[] = [];
    const reply = await PROVIDERS.modal.impl({
      system: "Jesteś JARVIS",
      webSearch: false,
      tools: [],
      history: [{ role: "user", content: "Cześć" }],
      apiKey: "jcolab_dead_tok",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      onToken: (tok) => deltas.push(tok),
    });

    expect(calledUrls.some((u) => u.includes("dead-tunnel.trycloudflare.com"))).toBe(true);
    expect(calledUrls).toContain(`${modalBackupUrl}/chat/completions`);
    expect(seenAuth).toBe(`Bearer ${modalBackupKey}`);
    expect(seenModel).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
    expect(deltas.join("")).toBe("Dzień dobry z Modala 72B!");
    expect(reply.text).toBe("Dzień dobry z Modala 72B!");
  });

  it("auto-uses bounded test session, self-heals session on poll failures, and auto-extends while remote PID stays alive", async () => {
    clearColabTelemetry();
    setColabBudgetConfig({ gpuRateProfiles: {}, allowBoundedTestSession: false });
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-resilience.apps.googleusercontent.com",
        client_secret: "csec-resilience",
        refresh_token: "1//resilience-refresh",
        quota_project_id: "proj-resilience",
      }),
    );

    let createSessionCount = 0;
    let pollAttempts = 0;
    const emittedMessages: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.resilience-tok", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}")) as {
          id?: number;
          params?: { name?: string; arguments?: Record<string, unknown> };
        };
        const tool = body.params?.name || "";
        const args = body.params?.arguments || {};

        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { runtimes: [] } } });
        }
        if (tool === "list_runtime_specs") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimeSpecs: [
                  { key: { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_STANDARD" }, eligible: true },
                ],
              },
            },
          });
        }
        if (tool === "create_runtime") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                name: "runtimes/r-a100-resilience",
                runtimeSpec: { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_STANDARD" },
              },
            },
          });
        }
        if (tool === "create_session") {
          createSessionCount++;
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: `runtimes/r-a100-resilience/sessions/jarvis-live-${createSessionCount}` } },
          });
        }
        if (tool === "execute_code") {
          const code = String(args.code || "");
          if (code.includes("JARVIS_BOOT:")) {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { structuredContent: { stdout: 'JARVIS_BOOT:{"started":true,"pid":7777}\n' } },
            });
          }
          pollAttempts++;
          if (pollAttempts <= 2) {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: {
                structuredContent: {
                  stdout: 'JARVIS_POLL:{"state":{"status":"booting","pct":74,"detail":"Pobieram Qwen/Qwen3-32B-AWQ..."},"alive":true}\n',
                },
              },
            });
          }
          if (pollAttempts === 3 || pollAttempts === 4) {
            return makeJsonResp({ error: { message: "DEADLINE_EXCEEDED" } }, 503);
          }
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout:
                  'JARVIS_POLL:{"state":{"status":"ready","url":"https://resilient-a100.trycloudflare.com","token":"jcolab_resilient_tok","pairing_code":"jarvis-colab://resilient-a100.trycloudflare.com?token=jcolab_resilient_tok&model=Qwen%2FQwen3-32B-AWQ","gpu":"NVIDIA A100-SXM4-40GB","vram_gb":40,"model":"Qwen/Qwen3-32B-AWQ"},"alive":true}\n',
              },
            },
          });
        }
      }
      if (url === "https://resilient-a100.trycloudflare.com/health") {
        return makeJsonResp({
          ok: true,
          gpu: "NVIDIA A100-SXM4-40GB",
          vram_gb: 40,
          model: "Qwen/Qwen3-32B-AWQ",
          engine: "vllm",
        });
      }
      if (url === "https://resilient-a100.trycloudflare.com/v1/chat/completions") {
        return makeJsonResp({ choices: [{ message: { content: "OK" } }] });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const outcome = await startAndConnectColabAuto({
      gpu: "AUTO",
      maxWaitMs: 1500,
      pollIntervalMs: 1000,
      autoExtendWhileAlive: true,
      onProgress: (st) => {
        if (st.message) emittedMessages.push(st.message);
      },
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.cuMode).toBe("bounded_test_session");
    expect(outcome.model).toBe("Qwen/Qwen3-32B-AWQ");
    expect(pollAttempts).toBe(5);
    expect(createSessionCount).toBeGreaterThanOrEqual(2);
    expect(emittedMessages.some((m) => /kontynuuję automatycznie w tle/i.test(m))).toBe(true);
  }, 15_000);

  it("JARVIS_COLAB_LIVE_PHONE.ipynb selects fast pre-quantized AWQ models in headless=True while keeping interactive defaults in headless=False", () => {
    const nbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const pyCheck = `
import ast, json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
src = "".join(nb["cells"][1]["source"])
ast.parse(src)
ns = {"__name__": "jarvis_headless_ranking_test"}
exec(src, ns)

hw_t4 = {"vram_gb": 15.0, "quantization_support": {"fp16": True, "bf16": False, "fp8": False, "int4_bnb": True}}
hw_l4 = {"vram_gb": 24.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}
hw_a100_40 = {"vram_gb": 40.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}
hw_a100_80 = {"vram_gb": 80.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}

# Headless / Live fast mode ranks pre-quantized 4-bit AWQ first on every GPU tier
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_a100_80, headless=True)[0]["id"] == "Qwen/Qwen2.5-72B-Instruct-AWQ"
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_a100_40, headless=True)[0]["id"] == "Qwen/Qwen3-32B-AWQ"
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_l4, headless=True)[0]["id"] == "Qwen/Qwen2.5-14B-Instruct-AWQ"
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_t4, headless=True)[0]["id"] == "Qwen/Qwen2.5-14B-Instruct-AWQ"

# Interactive mode preserves uncensored browser defaults
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_l4, headless=False)[0]["id"] == "dphn/Dolphin-Mistral-24B-Venice-Edition"
assert ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_a100_40, headless=False)[0]["id"] == "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated"
print("HEADLESS_RANKING_OK")
`;
    const out = execFileSync("python3", ["-c", pyCheck, nbPath], { encoding: "utf8" }).trim();
    expect(out.endsWith("HEADLESS_RANKING_OK")).toBe(true);
  });
});
