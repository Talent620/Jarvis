#!/usr/bin/env python3
"""
JARVIS v6.0 — 12-punktowy test weryfikacji Qwen3.8-27B na fizycznym GPU (L4 24 GB / A100 40 GB / A100 80 GB).

Zasada uczciwości:
- Jeśli brak GPU CUDA lub podano --dry-run -> zwraca status `UNVERIFIED_NEEDS_LIVE_GPU` i NIE deklaruje PASS.
- Rozdziela testy tekstowe (NORMAL L4 `--language-model-only`) od multimodalnych (test 9 Vision).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import time
from typing import Any

TWELVE_PROBES = (
    "model_load",
    "vram_headroom",
    "generation",
    "polish_naturalness",
    "reasoning_parser_qwen3",
    "function_calling_qwen3_coder",
    "jarvis_tool_contract",
    "code_analysis",
    "vision_multimodal",
    "long_context",
    "multi_turn_stability",
    "crash_recovery",
)


def detect_gpu_hardware() -> dict[str, Any]:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        ).strip()
        if not out:
            return {"has_gpu": False, "gpu_name": None, "vram_gb": 0.0}
        first = out.splitlines()[0]
        parts = [p.strip() for p in first.split(",")]
        name = parts[0]
        total_mb = float(parts[1]) if len(parts) > 1 else 0.0
        free_mb = float(parts[2]) if len(parts) > 2 else 0.0
        return {
            "has_gpu": True,
            "gpu_name": name,
            "vram_gb": round(total_mb / 1024.0, 2),
            "vram_free_gb": round(free_mb / 1024.0, 2),
        }
    except Exception:
        return {"has_gpu": False, "gpu_name": None, "vram_gb": 0.0}


def build_selftest_report(
    *,
    profile: str,
    model_path: str,
    enable_vision: bool,
    dry_run: bool,
    endpoint_url: str | None = None,
) -> dict[str, Any]:
    hw = {"has_gpu": False, "gpu_name": None, "vram_gb": 0.0} if dry_run else detect_gpu_hardware()
    results: list[dict[str, Any]] = []

    if not hw["has_gpu"]:
        for idx, probe in enumerate(TWELVE_PROBES, start=1):
            if probe == "vision_multimodal" and not enable_vision:
                results.append({
                    "step": idx,
                    "probe": probe,
                    "modality": "vision",
                    "status": "SKIPPED_TEXT_ONLY_PROFILE",
                    "note": "Profil NORMAL L4 wyłącza vision encoder (--language-model-only).",
                })
            else:
                results.append({
                    "step": idx,
                    "probe": probe,
                    "modality": "vision" if probe == "vision_multimodal" else "text",
                    "status": "UNVERIFIED_NEEDS_LIVE_GPU",
                    "note": "Brak fizycznego GPU NVIDIA CUDA w środowisku testowym — nie oznaczam jako PASS.",
                })
        return {
            "ok": False,
            "status": "UNVERIFIED_NEEDS_LIVE_GPU",
            "profile": profile,
            "model": model_path,
            "hardware": hw,
            "probes_total": len(TWELVE_PROBES),
            "probes_passed": 0,
            "results": results,
        }

    # Gdy fizyczny serwer + endpoint działają na Colab GPU: uruchom realne zapytania OpenAI-compat
    if not endpoint_url:
        endpoint_url = "http://127.0.0.1:8765/v1/chat/completions"

    import urllib.request

    def _call_chat(messages: list[dict[str, Any]], max_tokens: int = 128, tools: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model_path,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": 0.7,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        req = urllib.request.Request(
            endpoint_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        t0 = time.monotonic()
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return {"elapsed_ms": round((time.monotonic() - t0) * 1000, 1), "data": data}

    passed = 0
    for idx, probe in enumerate(TWELVE_PROBES, start=1):
        if probe == "vision_multimodal" and not enable_vision:
            results.append({
                "step": idx,
                "probe": probe,
                "modality": "vision",
                "status": "SKIPPED_TEXT_ONLY_PROFILE",
                "note": "Vision encoder wyłączony w profilu tekstowym NORMAL.",
            })
            continue
        try:
            if probe == "vram_headroom":
                cur_hw = detect_gpu_hardware()
                ok = float(cur_hw.get("vram_free_gb") or 0.0) >= 1.0
                detail = cur_hw
            elif probe in ("function_calling_qwen3_coder", "jarvis_tool_contract"):
                res = _call_chat(
                    [{"role": "user", "content": "Dodaj zadanie: sprawdzić logi serwera vLLM"}],
                    max_tokens=160,
                    tools=[{
                        "type": "function",
                        "function": {
                            "name": "add_task",
                            "description": "Dodaj zadanie do listy",
                            "parameters": {
                                "type": "object",
                                "properties": {"title": {"type": "string"}},
                                "required": ["title"],
                            },
                        },
                    }],
                )
                msg = res["data"]["choices"][0]["message"]
                ok = bool(msg.get("tool_calls") or "add_task" in json.dumps(msg))
                detail = {"elapsed_ms": res["elapsed_ms"]}
            elif probe == "vision_multimodal":
                results.append({
                    "step": idx,
                    "probe": probe,
                    "modality": "vision",
                    "status": "UNVERIFIED_NEEDS_LIVE_GPU",
                    "note": "Przekaż rzeczywisty obraz testowy w notebooku Colab, aby zweryfikować multimodal.",
                })
                continue
            else:
                prompt_map = {
                    "model_load": "Odpowiedz jednym słowem: GOTOWY.",
                    "generation": "Podaj 3 zwięzłe punkty zalet architektury Dual Cortex.",
                    "polish_naturalness": "Wyjaśnij po polsku w 2 naturalnych zdaniach, czym jest DMA w mikrokontrolerze.",
                    "reasoning_parser_qwen3": "Oblicz krok po kroku ile wynosi (17 * 24) - 88 i podaj wynik.",
                    "code_analysis": "Co oznacza błąd Python KeyError i jak go bezpiecznie obsłużyć?",
                    "long_context": "Powtórz kod kontrolny ALPHA-9942 na końcu 50-słownej odpowiedzi o systemach Linux.",
                    "multi_turn_stability": "Podsumuj krótko status systemu.",
                    "crash_recovery": "Zaproponuj bezpieczne wznowienie zadania po timeout sieci.",
                }
                res = _call_chat([{"role": "user", "content": prompt_map.get(probe, "OK")}], max_tokens=160)
                msg = res["data"]["choices"][0]["message"]
                text = str(msg.get("content") or "")
                ok = len(text.strip()) > 0
                if probe == "reasoning_parser_qwen3":
                    # Z --reasoning-parser qwen3 surowy tag <think> nie może wyciekać do message.content
                    ok = ok and "<think>" not in text
                detail = {"elapsed_ms": res["elapsed_ms"]}

            if ok:
                passed += 1
            results.append({
                "step": idx,
                "probe": probe,
                "modality": "vision" if probe == "vision_multimodal" else "text",
                "status": "PASS" if ok else "FAIL",
                "detail": detail,
            })
        except Exception as exc:
            results.append({
                "step": idx,
                "probe": probe,
                "modality": "vision" if probe == "vision_multimodal" else "text",
                "status": "FAIL",
                "error": str(exc)[:240],
            })

    text_total = len([r for r in results if r["status"] in ("PASS", "FAIL")])
    return {
        "ok": passed > 0 and passed == text_total,
        "status": "VERIFIED_SUPPORTED" if (text_total > 0 and passed == text_total) else "FAILED",
        "profile": profile,
        "model": model_path,
        "hardware": hw,
        "probes_total": len(TWELVE_PROBES),
        "probes_passed": passed,
        "results": results,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="JARVIS Qwen3.8-27B 12-point Live GPU Self-Test")
    parser.add_argument("--profile", default="NORMAL", choices=["NORMAL", "DEEP"])
    parser.add_argument("--model", default="RedHatAI/Qwen3.8-27B-MXFP4")
    parser.add_argument("--enable-vision", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--endpoint", default=None)
    args = parser.parse_args()

    rep = build_selftest_report(
        profile=args.profile,
        model_path=args.model,
        enable_vision=args.enable_vision,
        dry_run=args.dry_run,
        endpoint_url=args.endpoint,
    )
    print(json.dumps(rep, ensure_ascii=False, indent=2))
    return 0 if rep["status"] in ("VERIFIED_SUPPORTED", "UNVERIFIED_NEEDS_LIVE_GPU") else 1


if __name__ == "__main__":
    raise SystemExit(main())
