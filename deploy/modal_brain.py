"""JARVIS Modal Brain 2.0 (2026) — Zero-Click Serverless vLLM with GPU Snapshots & Scale-to-Zero ($0 idle).

Curated flagship presets (select via MODAL_BRAIN_PRESET or override via MODAL_BRAIN_MODEL / MODAL_BRAIN_GPU):
  - dolphin-24b-uncensored     : dphn/Dolphin-Mistral-24B-Venice-Edition     (L4, 4-bit, 0 cenzury, top rozmowy PL)
  - cydonia-24b-uncensored     : TheDrummer/Cydonia-24B-v4.3                 (L4, 4-bit, 18+ kreatywny, 0 odmów)
  - qwen3-32b-awq              : Qwen/Qwen3-32B-AWQ                          (L4, AWQ, domyślny agent + tool-calling)
  - qwen3.6-35b-moe-uncensored : huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated (A100-40GB, MoE 80-120 tok/s, 0 cenzury)
  - qwen3-32b-uncensored       : huihui-ai/Qwen3-32B-abliterated             (A100-40GB, 4-bit, kod + wiedza 0 cenzury)
  - llama3.3-70b-uncensored    : huihui-ai/Llama-3.3-70B-Instruct-abliterated (A100-80GB, 4-bit, gigant 70B 0 cenzury)
  - euryale-70b-uncensored     : Sao10K/L3.3-70B-Euryale-v2.3                (A100-80GB, 4-bit, król rozmów 70B 18+)
  - qwen2.5-72b-awq            : Qwen/Qwen2.5-72B-Instruct-AWQ               (A100-80GB, AWQ, gigant 72B + narzędzia)

Deploy (scale-to-zero po 60 s ciszy => $0 na postoju, $30/mies. darmowych kredytów Modal Starter):
    modal secret create jarvis-vllm VLLM_API_KEY="jvllm_$(openssl rand -hex 24)"
    MODAL_BRAIN_PRESET="dolphin-24b-uncensored" modal deploy deploy/modal_brain.py
"""

import os
import subprocess

import modal

APP_NAME = "jarvis-brain"

MODAL_BRAIN_PRESETS: dict[str, dict[str, str | int | None]] = {
    "qwen2.5-72b-awq": {
        "model": "Qwen/Qwen2.5-72B-Instruct-AWQ",
        "gpu": "A100-80GB",
        "quant": "awq",
        "tool_parser": "hermes",
        "max_len": 32768,
    },
    "qwen3-32b-awq": {
        "model": "Qwen/Qwen3-32B-AWQ",
        "gpu": "L4",
        "quant": "awq",
        "tool_parser": "hermes",
        "max_len": 24576,
    },
    "dolphin-24b-uncensored": {
        "model": "dphn/Dolphin-Mistral-24B-Venice-Edition",
        "gpu": "L4",
        "quant": "bitsandbytes",
        "tool_parser": None,
        "max_len": 24576,
    },
    "cydonia-24b-uncensored": {
        "model": "TheDrummer/Cydonia-24B-v4.3",
        "gpu": "L4",
        "quant": "bitsandbytes",
        "tool_parser": None,
        "max_len": 24576,
    },
    "mistral-small-3.2-24b-uncensored": {
        "model": "huihui-ai/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated",
        "gpu": "L4",
        "quant": "bitsandbytes",
        "tool_parser": None,
        "max_len": 24576,
    },
    "qwen3.6-35b-moe-uncensored": {
        "model": "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
        "gpu": "A100-40GB",
        "quant": "bitsandbytes",
        "tool_parser": "hermes",
        "max_len": 32768,
    },
    "qwen3-32b-uncensored": {
        "model": "huihui-ai/Qwen3-32B-abliterated",
        "gpu": "A100-40GB",
        "quant": "bitsandbytes",
        "tool_parser": "hermes",
        "max_len": 32768,
    },
    "llama3.3-70b-uncensored": {
        "model": "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
        "gpu": "A100-80GB",
        "quant": "bitsandbytes",
        "tool_parser": None,
        "max_len": 32768,
    },
    "euryale-70b-uncensored": {
        "model": "Sao10K/L3.3-70B-Euryale-v2.3",
        "gpu": "A100-80GB",
        "quant": "bitsandbytes",
        "tool_parser": None,
        "max_len": 32768,
    },
}

PRESET_KEY = (os.environ.get("MODAL_BRAIN_PRESET") or "qwen2.5-72b-awq").strip().lower()
ACTIVE_PRESET = MODAL_BRAIN_PRESETS.get(PRESET_KEY, MODAL_BRAIN_PRESETS["qwen2.5-72b-awq"])

MODEL_NAME = (os.environ.get("MODAL_BRAIN_MODEL") or str(ACTIVE_PRESET["model"])).strip()
_raw_gpu = (os.environ.get("MODAL_BRAIN_GPU") or "").strip()
GPU_SPEC = str(ACTIVE_PRESET["gpu"]) if (not _raw_gpu or _raw_gpu.lower() == "auto") else _raw_gpu
VLLM_PORT = 8000
MAX_MODEL_LEN = int(os.environ.get("MODAL_BRAIN_MAX_LEN") or str(ACTIVE_PRESET["max_len"]))
GPU_MEMORY_UTILIZATION = float(os.environ.get("MODAL_BRAIN_GPU_MEM", "0.92"))
SCALEDOWN_WINDOW_SECONDS = int(os.environ.get("MODAL_SCALEDOWN_SECONDS", "60"))
TIMEOUT_SECONDS = 900

vllm_base_image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "vllm>=0.8.5",
        "bitsandbytes>=0.45.0",
        "huggingface_hub[hf_transfer]>=0.28.0",
    )
    .env(
        {
            "HF_HUB_ENABLE_HF_TRANSFER": "1",
            "VLLM_USAGE_SOURCE": "production-docker-image",
            "VLLM_USE_V1": "1",
        }
    )
)

# Przekazujemy wybrany preset i model do kontenera chmurowego (lekka warstwa metadanych env bez przebudowy pip)
vllm_image = vllm_base_image.env(
    {
        "MODAL_BRAIN_PRESET": PRESET_KEY,
        "MODAL_BRAIN_MODEL": MODEL_NAME,
        "MODAL_BRAIN_GPU": GPU_SPEC,
        "MODAL_BRAIN_MAX_LEN": str(MAX_MODEL_LEN),
    }
)

hf_cache_vol = modal.Volume.from_name("jarvis-hf-cache", create_if_missing=True)
vllm_cache_vol = modal.Volume.from_name("jarvis-vllm-cache", create_if_missing=True)

app = modal.App(APP_NAME)


def _resolve_quant(model: str) -> str:
    low = model.lower()
    if "awq" in low:
        return "awq"
    if "fp8" in low:
        return "fp8"
    if "gptq" in low:
        return "gptq"
    return str(ACTIVE_PRESET.get("quant") or "bitsandbytes")


def _resolve_tool_parser(model: str) -> str | None:
    low = model.lower()
    if any(k in low for k in ("dolphin", "cydonia", "euryale", "rocinante", "lumimaid")):
        return None
    if "qwen" in low or "hermes" in low:
        return "hermes"
    tp = ACTIVE_PRESET.get("tool_parser")
    return str(tp) if tp else None


@app.function(
    image=vllm_image,
    gpu=GPU_SPEC,
    scaledown_window=SCALEDOWN_WINDOW_SECONDS,
    timeout=TIMEOUT_SECONDS,
    enable_memory_snapshot=True,
    experimental_options={"enable_gpu_snapshot": True},
    secrets=[modal.Secret.from_name("jarvis-vllm")],
    volumes={
        "/root/.cache/huggingface": hf_cache_vol,
        "/root/.cache/vllm": vllm_cache_vol,
    },
)
@modal.concurrent(max_inputs=32)
@modal.web_server(port=VLLM_PORT, startup_timeout=TIMEOUT_SECONDS)
def serve():
    api_key = (os.environ.get("VLLM_API_KEY") or "").strip()
    if not api_key:
        raise RuntimeError(
            "Brak zmiennej VLLM_API_KEY w sekrecie Modal 'jarvis-vllm'. "
            "Utwórz go: modal secret create jarvis-vllm VLLM_API_KEY=..."
        )

    model = (os.environ.get("MODAL_BRAIN_MODEL") or MODEL_NAME).strip()
    quant = _resolve_quant(model)
    tool_parser = _resolve_tool_parser(model)
    enforce_eager = (os.environ.get("MODAL_ENFORCE_EAGER") or "1").strip() != "0"

    cmd = [
        "vllm",
        "serve",
        model,
        "--host",
        "0.0.0.0",
        "--port",
        str(VLLM_PORT),
        "--served-model-name",
        model,
        "--max-model-len",
        str(MAX_MODEL_LEN),
        "--gpu-memory-utilization",
        str(GPU_MEMORY_UTILIZATION),
        "--api-key",
        api_key,
        "--uvicorn-log-level",
        "info",
    ]
    if enforce_eager:
        cmd.append("--enforce-eager")
    if quant == "awq":
        cmd.extend(["--dtype", "half"])
    elif quant == "bitsandbytes":
        cmd.extend(["--quantization", "bitsandbytes", "--load-format", "bitsandbytes", "--dtype", "bfloat16"])
    if tool_parser:
        cmd.extend(["--enable-auto-tool-choice", "--tool-call-parser", tool_parser])
    if ("qwen3" in model.lower() and "2507" not in model.lower()) or "deepseek-r1" in model.lower():
        cmd.extend(["--reasoning-parser", "deepseek_r1"])

    print(f"[jarvis-brain] Starting vLLM ({model}, preset={PRESET_KEY}, quant={quant}) on {GPU_SPEC}, port {VLLM_PORT}")
    subprocess.Popen(cmd)

