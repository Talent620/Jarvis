import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { store } from "../src/lib/store";
import { checkActiveColabHealth, connectColabFromInput, disconnectColab } from "../src/lib/colabConnect";
import { probeColabHealth } from "../src/lib/jarvisLiveClient";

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
# T4 AUTO prefers FP16-native models (e.g. Qwen3-14B) over Gemma 3 to avoid FP16 NaN/slowdown
t4_pick = ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", t4)[0]
assert not ns["is_gemma3_model_id"](t4_pick["id"]), t4_pick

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
});
