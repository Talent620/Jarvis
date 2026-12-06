#!/usr/bin/env python3
"""
JARVIS LIVE — Importer wyników benchmarku z Google Colab Pro+ (`benchmark_report.json`).

Automatycznie waliduje `benchmark_report.json` wygenerowany przez `JARVIS_LIVE_COLAB.ipynb`,
tworzy kopię zapasową dotychczasowego `config/voice_profiles.json` i aktualizuje profile
FAST / SMART / DEEP, konfigurację ASR/TTS/VAD oraz metryki opóźnień bez zapisywania
jakichkolwiek sekretów lub tokenów API w repozytorium.

Użycie:
    python3 scripts/apply_colab_benchmark.py benchmark_report.json
    python3 scripts/apply_colab_benchmark.py /sciezka/benchmark_report.json --dry-run
    python3 scripts/apply_colab_benchmark.py report.json --config config/voice_profiles.json
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = REPO_ROOT / "config" / "voice_profiles.json"

SECRET_PATTERNS = [
    re.compile(r"sk-[A-Za-z0-9_-]{16,}"),
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"gsk_[A-Za-z0-9_-]{16,}"),
    re.compile(r"hf_[A-Za-z0-9_-]{16,}"),
    re.compile(r"ghp_[A-Za-z0-9_-]{16,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9._-]{16,}", re.IGNORECASE),
]

ALLOWED_MODES = ("FAST", "SMART", "DEEP")


def contains_secret(value: Any) -> bool:
    """Wykryj znane wzorce sekretów/tokenów, aby nigdy nie trafiły do config/voice_profiles.json."""
    text = json.dumps(value, ensure_ascii=False)
    return any(pat.search(text) for pat in SECRET_PATTERNS)


def validate_benchmark_report(report: dict[str, Any]) -> list[str]:
    """Waliduj strukturę benchmark_report.json i zwróć listę błędów (pusta = OK)."""
    errors: list[str] = []
    if not isinstance(report, dict):
        return ["Raport musi być obiektem JSON."]

    if contains_secret(report):
        errors.append("Wykryto potencjalny klucz API/token w benchmark_report.json — odrzucono ze względów bezpieczeństwa.")

    if "executed_models_count" in report and int(report.get("executed_models_count") or 0) <= 0:
        errors.append("Raport ma executed_models_count == 0 (nie uruchomiono żadnego modelu) — nie nadpisuję profili.")

    selected = report.get("selected_profiles")
    if not isinstance(selected, dict):
        errors.append("Brak sekcji 'selected_profiles' (wymagane klucze: FAST, SMART, DEEP).")
    else:
        for mode in ALLOWED_MODES:
            entry = selected.get(mode)
            if not isinstance(entry, dict):
                errors.append(f"Brak profilu '{mode}' w 'selected_profiles'.")
                continue
            if entry.get("benchmark_executed") is False:
                errors.append(f"Profil '{mode}' ma benchmark_executed=False — nie można zaimportować nieuruchomionego benchmarku.")
            if not str(entry.get("model") or "").strip():
                errors.append(f"Profil '{mode}' nie określa nazwy modelu ('model').")

    budget = report.get("cu_budget") or {}
    if isinstance(budget, dict):
        limit = budget.get("limit_cu", 10)
        spent = budget.get("estimated_session_cu")
        if isinstance(limit, (int, float)) and limit <= 0:
            errors.append("Niepoprawny limit CU w 'cu_budget.limit_cu'.")
        if isinstance(spent, (int, float)) and spent < 0:
            errors.append("Ujemna wartość 'cu_budget.estimated_session_cu'.")
        if budget.get("measured_session_cu") is not None:
            errors.append("Runtime zgłosił nieoczekiwane zmierzone CU; nie importuję danych bez wiarygodnego źródła pomiaru.")

    return errors


def _safe_float(val: Any, default: float | None = None) -> float | None:
    if val is None or val == "":
        return default
    try:
        num = float(val)
        return round(num, 2) if num == num else default
    except (TypeError, ValueError):
        return default


def _safe_int(val: Any, default: int) -> int:
    try:
        num = int(val)
        return num if num > 0 else default
    except (TypeError, ValueError):
        return default


def merge_benchmark_into_profiles(
    current: dict[str, Any],
    report: dict[str, Any],
    keep_local_fallback: bool = True,
) -> tuple[dict[str, Any], list[str]]:
    """Zastosuj zwycięskie modele i metryki z benchmark_report.json do voice_profiles.json."""
    updated = json.loads(json.dumps(current))
    changes: list[str] = []

    now_iso = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    updated["updated_at"] = now_iso
    updated["source"] = "colab_benchmark"

    hw = report.get("hardware") or {}
    budget = report.get("cu_budget") or {}
    selected = report.get("selected_profiles") or {}

    # Aktualizacja profili FAST / SMART / DEEP
    profiles = updated.setdefault("profiles", {})
    for mode in ALLOWED_MODES:
        rec = selected.get(mode) or {}
        prof = profiles.setdefault(mode, {})
        prev_model = prof.get("model")
        new_model = str(rec.get("model") or prev_model or "").strip()
        new_provider = str(rec.get("provider") or prof.get("provider") or "ollama").strip().lower()
        new_endpoint = str(rec.get("endpoint") or prof.get("endpoint") or "http://127.0.0.1:11434").strip()

        # Zachowaj lokalny fallback Ollama na wypadek wyłączenia sesji Colab / chmury
        if keep_local_fallback:
            if not prof.get("fallback_provider"):
                prof["fallback_provider"] = "ollama"
            if not prof.get("fallback_model"):
                prof["fallback_model"] = prev_model or "qwen3:4b-instruct-2507-q4_K_M"

        prof["provider"] = new_provider
        prof["endpoint"] = new_endpoint
        prof["model"] = new_model
        if "num_ctx" in rec:
            prof["num_ctx"] = _safe_int(rec.get("num_ctx"), int(prof.get("num_ctx") or 4096))
        if "num_predict" in rec:
            prof["num_predict"] = _safe_int(rec.get("num_predict"), int(prof.get("num_predict") or 256))
        if "temperature" in rec and _safe_float(rec.get("temperature")) is not None:
            prof["temperature"] = _safe_float(rec.get("temperature"))
        if "vram_gb" in rec and _safe_float(rec.get("vram_gb")) is not None:
            prof["estimated_vram_gb"] = _safe_float(rec.get("vram_gb"))
        if "ram_gb" in rec and _safe_float(rec.get("ram_gb")) is not None:
            prof["estimated_ram_gb"] = _safe_float(rec.get("ram_gb"))

        metrics = rec.get("metrics") or {}
        prof["benchmark_metrics"] = {
            "ttft_ms": _safe_float(metrics.get("ttft_ms")),
            "tok_per_s": _safe_float(metrics.get("tok_per_s")),
            "polish_score": _safe_float(metrics.get("polish_score")),
            "tool_score": _safe_float(metrics.get("tool_score")),
            "directness_score": _safe_float(metrics.get("directness_score")),
            "unjustified_refusal_rate_pct": _safe_float(metrics.get("unjustified_refusal_rate_pct")),
            "composite_score": _safe_float(metrics.get("composite_score")),
            "alignment_profile": rec.get("alignment_profile"),
            "architecture": rec.get("architecture"),
            "total_params_b": _safe_float(rec.get("total_params_b")),
            "active_params_b": _safe_float(rec.get("active_params_b")),
            "quantization": rec.get("quantization"),
            "license": rec.get("license"),
        }
        changes.append(
            f"{mode}: {prev_model} -> {new_model} ({new_provider}, TTFT={prof['benchmark_metrics']['ttft_ms']}ms, "
            f"tok/s={prof['benchmark_metrics']['tok_per_s']})"
        )

    # Aktualizacja ASR z benchmarku (jeśli obecna)
    asr_winner = report.get("selected_asr") or {}
    if isinstance(asr_winner, dict) and asr_winner.get("model"):
        asr_cfg = updated.setdefault("asr", {})
        asr_cfg["model"] = str(asr_winner["model"]).strip()
        if asr_winner.get("engine"):
            asr_cfg["benchmark_engine"] = str(asr_winner["engine"]).strip()
        if _safe_float(asr_winner.get("latency_ms")) is not None:
            asr_cfg["benchmark_latency_ms"] = _safe_float(asr_winner.get("latency_ms"))
        changes.append(f"ASR: model={asr_cfg['model']} (latency={asr_cfg.get('benchmark_latency_ms')}ms)")

    # Aktualizacja TTS z benchmarku (jeśli obecna)
    tts_winner = report.get("selected_tts") or {}
    if isinstance(tts_winner, dict) and tts_winner.get("engine"):
        tts_cfg = updated.setdefault("tts", {})
        tts_cfg["benchmark_engine"] = str(tts_winner["engine"]).strip()
        if tts_winner.get("voice"):
            tts_cfg["benchmark_voice"] = str(tts_winner["voice"]).strip()
        if _safe_float(tts_winner.get("first_chunk_ms")) is not None:
            tts_cfg["benchmark_first_chunk_ms"] = _safe_float(tts_winner.get("first_chunk_ms"))
        changes.append(
            f"TTS: engine={tts_cfg['benchmark_engine']} (first_chunk={tts_cfg.get('benchmark_first_chunk_ms')}ms)"
        )

    # Metadane sesji Colab (bez tokenów!)
    s2s_eval = report.get("s2s_evaluation") or {}
    updated["colab_benchmark"] = {
        "imported": True,
        "report_timestamp": report.get("generated_at") or now_iso,
        "gpu_name": hw.get("gpu_name"),
        "gpu_vram_gb": _safe_float(hw.get("vram_gb")),
        "cu_spent_estimated": _safe_float(budget.get("estimated_session_cu")),
        "cu_measurement": "estimated" if _safe_float(budget.get("estimated_session_cu")) is not None else "unknown",
        "cu_balance_cu": _safe_float(budget.get("account_balance_cu")),
        "cu_budget_limit": _safe_float(budget.get("limit_cu"), 10.0),
        "s2s_recommendation": s2s_eval.get("recommendation") or "pipeline_with_colab_models",
        "s2s_summary": s2s_eval.get("summary") or "",
        "interactive_endpoint_url": "",
    }
    return updated, changes


def atomic_write_json(target: Path, payload: dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + f".tmp.{os.getpid()}")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, target)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Importuje benchmark_report.json z Google Colab Pro+ do Jarvisa.")
    parser.add_argument("report", type=Path, help="Ścieżka do pliku benchmark_report.json")
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG,
        help=f"Docelowy plik profili (domyślnie: {DEFAULT_CONFIG})",
    )
    parser.add_argument("--dry-run", action="store_true", help="Tylko sprawdź i wypisz zmiany bez zapisu.")
    parser.add_argument(
        "--no-keep-local-fallback",
        action="store_true",
        help="Nie wymuszaj zachowania lokalnego fallbacku Ollama.",
    )
    args = parser.parse_args(argv)

    if not args.report.exists():
        print(f"❌ Nie znaleziono pliku raportu: {args.report}", file=sys.stderr)
        return 2

    try:
        report = json.loads(args.report.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"❌ Nieprawidłowy JSON w {args.report}: {exc}", file=sys.stderr)
        return 2

    errors = validate_benchmark_report(report)
    if errors:
        print("❌ Walidacja benchmark_report.json nie powiodła się:", file=sys.stderr)
        for err in errors:
            print(f"   - {err}", file=sys.stderr)
        return 1

    if args.config.exists():
        current = json.loads(args.config.read_text(encoding="utf-8"))
    else:
        current = {"schema_version": "1.0.0", "active_mode": "auto", "profiles": {}}

    merged, changes = merge_benchmark_into_profiles(
        current,
        report,
        keep_local_fallback=not args.no_keep_local_fallback,
    )

    print("✅ Walidacja benchmark_report.json zakończona powodzeniem.")
    for line in changes:
        print(f"   • {line}")

    if args.dry_run:
        print("ℹ️  Tryb --dry-run: nie zapisano zmian na dysku.")
        return 0

    if args.config.exists():
        backup = args.config.with_suffix(".json.bak")
        shutil.copy2(args.config, backup)
        print(f"💾 Utworzono kopię zapasową: {backup}")

    atomic_write_json(args.config, merged)
    print(f"🚀 Zaktualizowano profile głosowe Jarvisa: {args.config}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
