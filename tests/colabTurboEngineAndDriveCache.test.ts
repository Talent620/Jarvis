import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { store } from "../src/lib/store";
import {
  checkActiveColabHealth,
  connectColabFromInput,
  disconnectColab,
  readModalServerlessBackup,
} from "../src/lib/colabConnect";
import { probeColabHealth } from "../src/lib/jarvisLiveClient";
import { primaryKey } from "../src/lib/keys";
import { fetchModalTtsAudio } from "../src/lib/modalVoice";
import {
  COLAB_MCP_ENDPOINT,
  importGoogleTokenJsonToSettings,
  rememberWorkingColabConfig,
  resetColabAutoRuntimeCacheForTests,
  startAndConnectColabAuto,
} from "../src/lib/colabAutoLauncher";
import {
  clearColabTelemetry,
  setColabBudgetConfig,
  setColabGpuRateManual,
} from "../src/lib/colabTelemetry";

const COLAB_URL = "https://turbo-vllm-test.trycloudflare.com";
const COLAB_TOKEN = "jvs_turbo_tok_1234567890";

describe("Colab Turbo Engine (vLLM / GGUF llama.cpp -> Transformers fallback) + Google Drive Cache", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      keys: { ...store.settings.keys, modal: "" },
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    await disconnectColab();
  });

  it("probeColabHealth & checkActiveColabHealth parse engine, turbo_active, and drive_cache live", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${COLAB_URL}/health`) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            engine: "vllm",
            turbo_active: true,
            drive_cache: true,
            tokens_per_sec: 78.4,
            cu_spent: 0.35,
            cu_rate_per_hour: 4.82,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const probed = await probeColabHealth(COLAB_URL, COLAB_TOKEN, 3000);
    expect(probed.ok).toBe(true);
    expect(probed.engine).toBe("vllm");
    expect(probed.turboActive).toBe(true);
    expect(probed.driveCache).toBe(true);
    expect(probed.tokensPerSec).toBe(78.4);

    const connected = await connectColabFromInput(
      `jarvis-colab://${COLAB_URL.replace(/^https?:\/\//, "")}?token=${COLAB_TOKEN}`,
    );
    expect(connected.ok).toBe(true);
    expect(connected.status.engine).toBe("vllm");
    expect(connected.status.turboActive).toBe(true);
    expect(connected.status.driveCache).toBe(true);

    const refreshed = await checkActiveColabHealth(3000);
    expect(refreshed.state).toBe("online");
    expect(refreshed.engine).toBe("vllm");
    expect(refreshed.turboActive).toBe(true);
    expect(refreshed.driveCache).toBe(true);
  });

  it("JARVIS_COLAB_LIVE_PHONE.ipynb has valid AST, Turbo engine planner, vLLM cmd builder, GGUF fallback, and Drive Cache (LLM + Whisper)", () => {
    const nbPath = resolve(process.cwd(), "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const nb = JSON.parse(readFileSync(nbPath, "utf8")) as {
      cells: Array<{ cell_type: string; source: string[] | string }>;
    };
    const code = nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source))
      .join("\n");

    expect(code).toContain("INFERENCE_ENGINE = ");
    expect(code).toContain("MOUNT_GOOGLE_DRIVE_CACHE = True");
    expect(code).toContain("def configure_drive_cache_dirs");
    expect(code).toContain("def resolve_turbo_engine_plan");
    expect(code).toContain("def build_vllm_server_cmd");
    expect(code).toContain('download_root=cache_info["whisper_cache"]');
    expect(code).toContain('"turbo_active"');
    expect(code).toContain('"drive_cache"');

    const pyTest = `
import ast, json, os, tempfile
from pathlib import Path

nb = json.load(open(${JSON.stringify(nbPath)}, encoding="utf-8"))
src = "".join(nb["cells"][1]["source"])
cleaned = "\\n".join("" if l.lstrip().startswith(("!", "%")) else l for l in src.splitlines())
tree = ast.parse(cleaned, filename="JARVIS_COLAB_LIVE_PHONE.ipynb")

ns = {}
exec_lines = []
for node in tree.body:
    if isinstance(node, (ast.Import, ast.ImportFrom, ast.Assign, ast.FunctionDef, ast.ClassDef)):
        seg = ast.get_source_segment(cleaned, node)
        if seg and "run_jarvis_phone_colab_server" not in getattr(node, "name", ""):
            exec_lines.append(seg)
exec("\\n\\n".join(exec_lines), ns)

l4 = {"gpu_name": "NVIDIA L4", "vram_gb": 22.5, "quantization_support": {"bf16": True}}
t4 = {"gpu_name": "NVIDIA T4", "vram_gb": 15.0, "quantization_support": {"bf16": False}}
small_gpu = {"gpu_name": "Small 8GB", "vram_gb": 8.0, "quantization_support": {"bf16": False}}

dolphin = next(s for s in ns["PHONE_MODEL_CATALOG"] if "Dolphin-Mistral-24B" in s["id"])
gemma_vis = next(s for s in ns["PHONE_MODEL_CATALOG"] if "gemma-3-27b" in s["id"])

# 1. TURBO_AUTO on L4 -> vLLM primary, transformers fallback
p_l4 = ns["resolve_turbo_engine_plan"]("TURBO_AUTO (vLLM -> fallback Transformers)", dolphin, l4)
assert p_l4["order"] == ["vllm", "transformers"], p_l4
assert p_l4["vllm_dtype"] == "bfloat16" and p_l4["vllm_enforce_eager"] is False, p_l4
cmd_l4 = ns["build_vllm_server_cmd"](dolphin["id"], p_l4)
assert "--quantization" in cmd_l4 and "bitsandbytes" in cmd_l4, cmd_l4
assert "--enforce-eager" not in cmd_l4, cmd_l4

# 2. Vision model adds multimodal image limit to vLLM command
p_vis = ns["resolve_turbo_engine_plan"]("TURBO_AUTO", gemma_vis, l4)
cmd_vis = ns["build_vllm_server_cmd"](gemma_vis["id"], p_vis)
assert "--limit-mm-per-prompt" in cmd_vis and "image=4" in cmd_vis, cmd_vis

# 3. T4 (no bf16) uses half + --enforce-eager for FP16-native models, but skips vLLM half for Gemma 3
p_t4 = ns["resolve_turbo_engine_plan"]("TURBO_AUTO", dolphin, t4)
assert p_t4["vllm_dtype"] == "half" and p_t4["vllm_enforce_eager"] is True, p_t4
gemma12 = next(s for s in ns["PHONE_MODEL_CATALOG"] if "gemma-3-12b" in s["id"])
p_t4_gemma = ns["resolve_turbo_engine_plan"]("TURBO_AUTO", gemma12, t4)
assert p_t4_gemma["order"] == ["transformers"], p_t4_gemma
# T4 AUTO prefers Qwen2.5-14B-Instruct-AWQ (native AWQ, zero <think> delay, never Gemma 3)
t4_pick = ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", t4)[0]
assert t4_pick["id"] == "Qwen/Qwen2.5-14B-Instruct-AWQ", t4_pick
assert not ns["is_gemma3_model_id"](t4_pick["id"]), t4_pick
p_t4_awq = ns["resolve_turbo_engine_plan"]("TURBO_AUTO", t4_pick, t4)
assert p_t4_awq["order"] == ["vllm", "transformers"], p_t4_awq
assert p_t4_awq["vllm_quant"] == "awq", p_t4_awq
assert p_t4_awq["vllm_dtype"] == "half", p_t4_awq
cmd_t4_awq = ns["build_vllm_server_cmd"](t4_pick["id"], p_t4_awq)
assert "--quantization" in cmd_t4_awq and "awq" in cmd_t4_awq, cmd_t4_awq
assert "large-v3-turbo" in src, "Expected Modal-grade Whisper large-v3-turbo on Colab GPU"
assert "_publish_drive_heartbeat" in src, "Expected Drive colab_heartbeat.json publisher in notebook"

# 4. Small GPU (< 12GB) skips vLLM automatically in TURBO_AUTO -> safe transformers fallback
p_sm = ns["resolve_turbo_engine_plan"]("TURBO_AUTO", dolphin, small_gpu)
assert p_sm["order"] == ["transformers"], p_sm

# 5. GGUF mode orders llama_cpp -> vllm -> transformers with matched GGUF repo
p_gguf = ns["resolve_turbo_engine_plan"]("GGUF_LLAMA_CPP (Q4_K_M, ultraszybki start)", dolphin, l4)
assert p_gguf["order"] == ["llama_cpp", "vllm", "transformers"], p_gguf
assert "Dolphin-Mistral-24B" in p_gguf["gguf_repo"], p_gguf

# 6. TRANSFORMERS explicit disables vLLM/GGUF
p_tf = ns["resolve_turbo_engine_plan"]("TRANSFORMERS (klasyczny kompatybilny)", dolphin, l4)
assert p_tf["order"] == ["transformers"], p_tf

# 7. Drive cache directory creation + env vars
with tempfile.TemporaryDirectory() as td:
    ci = ns["configure_drive_cache_dirs"](drive_root=td, mounted=True)
    assert ci["drive_active"] is True
    for k in ("hf_cache", "whisper_cache", "gguf_cache", "vllm_cache"):
        assert Path(ci[k]).is_dir(), k
    assert os.environ.get("HF_HOME") == ci["hf_cache"]
    assert os.environ.get("VLLM_CACHE_ROOT") == ci["vllm_cache"]

print("OK_TURBO_DRIVE_CACHE_VERIFIED")
`;
    const out = execFileSync("python3", ["-c", pyTest], { encoding: "utf8" });
    expect(out).toContain("OK_TURBO_DRIVE_CACHE_VERIFIED");
  });

  it("preserves Modal 72B key without newlines for Modal Voice and restores Modal 72B on disconnectColab", async () => {
    const modalUrl = "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1";
    const modalVoiceUrl = "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run";
    const modalSecret = "jvllm_secret_modal_1";

    store.setSettings({
      provider: "modal",
      model: "Qwen/Qwen2.5-72B-Instruct-AWQ",
      modalUrl,
      modalVoiceUrl,
      keys: { ...store.settings.keys, modal: modalSecret },
    });

    let seenModalTtsAuth = "";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `${COLAB_URL}/health`) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            voice_tts: true,
            voice_asr: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === `${modalVoiceUrl}/v1/tts`) {
        const headers = (init?.headers || {}) as Record<string, string>;
        seenModalTtsAuth = headers.authorization || headers.Authorization || "";
        return new Response(new Uint8Array([82, 73, 70, 70]), {
          status: 200,
          headers: { "content-type": "audio/wav" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const res = await connectColabFromInput(`jarvis-colab://${COLAB_URL.replace("https://", "")}?token=${COLAB_TOKEN}`);
    expect(res.ok).toBe(true);
    expect(primaryKey("modal")).toBe(COLAB_TOKEN);
    expect(primaryKey("modal")).not.toContain("\n");
    expect(store.settings.keys?.modal).toBe(`${COLAB_TOKEN}\n${modalSecret}`);
    expect(readModalServerlessBackup()?.modalKey).toBe(modalSecret);

    const ttsBlob = await fetchModalTtsAudio("Cześć");
    expect(ttsBlob.size).toBe(4);
    expect(seenModalTtsAuth).toBe(`Bearer ${modalSecret}`);
    expect(seenModalTtsAuth).not.toContain("\n");

    await disconnectColab();
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.modalUrl).toBe(modalUrl);
    expect(store.settings.keys?.modal).toBe(modalSecret);
    expect(readModalServerlessBackup()).toBeNull();
    store.setSettings({ modalVoiceUrl: "" });
  });

  it("drops remembered/idle T4 and upgrades to L4 when AUTO runs with eligible L4 runtime specs", async () => {
    resetColabAutoRuntimeCacheForTests();
    clearColabTelemetry();
    setColabBudgetConfig({ gpuRateProfiles: {}, allowBoundedTestSession: false });
    setColabGpuRateManual("L4", 4.8, "test L4 rate");
    rememberWorkingColabConfig({ gpu: "Tesla T4", model: "Qwen/Qwen2.5-14B-Instruct-AWQ" });
    store.setSettings({ colabPreferredGpu: "AUTO", colabPreferredModel: "AUTO (najmocniejszy dopasowany do GPU)" });

    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-upgrade.apps.googleusercontent.com",
        client_secret: "csec-upgrade",
        refresh_token: "1//upgrade-refresh",
        quota_project_id: "proj-upgrade",
      }),
    );

    const deletedRuntimes: string[] = [];
    const createdAccelerators: string[] = [];
    const colabL4Url = "https://upgraded-l4.trycloudflare.com";
    const colabL4Tok = "jcolab_l4_tok_123456";

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "ya29.upgrade-demo", expires_in: 3600 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}")) as {
          id?: number;
          params?: { name?: string; arguments?: Record<string, unknown> };
        };
        const tool = body.params?.name;
        const args = body.params?.arguments || {};

        if (tool === "get_subscription") {
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO_PLUS" } } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (tool === "list_runtimes") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: {
                structuredContent: {
                  runtimes: [
                    {
                      name: "runtimes/r-t4-old",
                      runtimeSpec: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" },
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (tool === "list_runtime_specs") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: {
                structuredContent: {
                  runtimeSpecs: [
                    { key: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" }, eligible: true },
                    { key: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" }, eligible: true },
                  ],
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (tool === "delete_runtime") {
          deletedRuntimes.push(String(args.name || ""));
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { structuredContent: {} } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (tool === "create_runtime") {
          const spec = (args.runtime as { runtimeSpec?: { accelerator?: string } } | undefined)?.runtimeSpec;
          createdAccelerators.push(String(spec?.accelerator || ""));
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: {
                structuredContent: {
                  name: "runtimes/r-l4-upgraded",
                  runtimeSpec: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" },
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (tool === "create_session") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: { structuredContent: { name: "runtimes/r-l4-upgraded/sessions/jarvis-live" } },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (tool === "execute_code") {
          const code = String(args.code || "");
          if (code.includes("JARVIS_BOOT:")) {
            return new Response(
              JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { stdout: 'JARVIS_BOOT:{"started":true,"pid":4242}\n' } } }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: {
                structuredContent: {
                  stdout: `JARVIS_POLL:{"state":{"status":"ready","url":"${colabL4Url}","token":"${colabL4Tok}","pairing_code":"jarvis-colab://upgraded-l4.trycloudflare.com?token=${colabL4Tok}&model=dphn%2FDolphin-Mistral-24B-Venice-Edition","gpu":"NVIDIA L4","vram_gb":24,"model":"dphn/Dolphin-Mistral-24B-Venice-Edition"}}\n`,
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
      }
      if (url === `${colabL4Url}/health`) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 24,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            uncensored: true,
            voice_tts: true,
            voice_asr: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === `${colabL4Url}/v1/chat/completions`) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    try {
      const out = await startAndConnectColabAuto({
        boundedTestSession: true,
        pollIntervalMs: 1000,
        maxWaitMs: 30_000,
      });
      expect(out.ok).toBe(true);
      expect(deletedRuntimes).toContain("runtimes/r-t4-old");
      expect(createdAccelerators).toEqual(["L4"]);
      expect(out.gpu).toMatch(/L4/i);
    } finally {
      clearColabTelemetry();
      setColabBudgetConfig({ gpuRateProfiles: {}, allowBoundedTestSession: false });
      resetColabAutoRuntimeCacheForTests();
      store.setSettings({
        colabOAuthClientId: "",
        colabOAuthClientSecret: "",
        colabOAuthRefreshToken: "",
        colabOAuthAccessToken: "",
        colabQuotaProject: "",
        colabActiveRuntimeName: "",
        colabActiveSessionName: "",
      });
    }
  });
});
