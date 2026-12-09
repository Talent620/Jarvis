#!/usr/bin/env python3
"""
JARVIS v6.0 — Trwały Google Drive Model Cache & Lokalny Staging NVMe dla Qwen/Qwen3.8-27B.

Struktura na Google Drive:
  MyDrive/JARVIS_MODELS/Qwen3.8-27B/<variant_key>/<revision>/

Współistnieje czysto z istniejącym /MyDrive/JARVIS_AI_MODELS/ (brak duplikatów wag).
Zasady krytyczne:
  1. NIGDY nie uruchamiaj produkcyjnego vLLM/llama.cpp bezpośrednio z zamontowanego Drive FUSE.
     Zawsze wykonuj staging na lokalny dysk runtime: /content/JARVIS_MODELS/Qwen3.8-27B/.
  2. Pobieranie odbywa się do katalogu tymczasowego (.tmp_*) i jest wznawialne (bez force_download=True).
     Poprzednia działająca wersja pozostaje nienaruszona aż do pełnej walidacji nowej.
  3. Zero sekretów (.env, tokeny OAuth, klucze API) w katalogu cache modeli.
  4. Brak usunięcia plików użytkownika przy braku miejsca — zatrzymanie z komunikatem wymaganego rozmiaru.
  5. Uczciwe pochodzenie sum SHA-256: rozróżnia `upstream_verified` od `local_cache_integrity_only`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any, Callable

DEFAULT_DRIVE_MODELS_ROOT = "/content/drive/MyDrive/JARVIS_MODELS"
DEFAULT_LOCAL_STAGE_ROOT = "/content/JARVIS_MODELS"
QWEN38_FOLDER_NAME = "Qwen3.8-27B"
COPY_CHUNK_BYTES = 8 * 1024 * 1024

FORBIDDEN_SECRET_FILENAME_RE = re.compile(
    r"(?:^\.env(?:\.|$)|token|secret|credentials|client_secret|apikey|api_key|\.pem$|\.key$|\.p12$)",
    re.IGNORECASE,
)

QWEN38_VARIANTS: dict[str, dict[str, Any]] = {
    "qwen38_bf16": {
        "repo_id": "Qwen/Qwen3.8-27B",
        "revision": "37561816e66b5b9153b1b64c10968c18c1e6f4a0",
        "origin": "official",
        "quantization_variant": "BF16",
        "disk_size_bytes": int(51.75 * (1024**3)),
        "engine": "vllm",
        "supported_gpus": ["A100-80GB"],
        "required_files": ["config.json", "tokenizer.json"],
    },
    "qwen38_fp8": {
        "repo_id": "Qwen/Qwen3.8-27B-FP8",
        "revision": "c3a462cc3d38cf351f3b26cbd763469eeb74ef81",
        "origin": "official",
        "quantization_variant": "FP8_BLOCK128",
        "disk_size_bytes": int(28.75 * (1024**3)),
        "engine": "vllm",
        "supported_gpus": ["A100-40GB", "A100-80GB"],
        "required_files": ["config.json", "tokenizer.json"],
    },
    "qwen38_mxfp4": {
        "repo_id": "RedHatAI/Qwen3.8-27B-MXFP4",
        "revision": "827157c687e48f7b7e69002465cad08a7ad6b7e9",
        "origin": "community_quant",
        "quantization_variant": "COMPRESSED_TENSORS_W4A4_MXFP4",
        "disk_size_bytes": int(18.47 * (1024**3)),
        "engine": "vllm",
        "supported_gpus": ["L4-24GB", "A100-40GB", "A100-80GB"],
        "required_files": ["config.json", "tokenizer.json"],
    },
    "qwen38_awq": {
        "repo_id": "nicosuter/Qwen3.8-27B-AWQ",
        "revision": "6918041e51da39125154efd3d987607c5d2bd287",
        "origin": "community_quant",
        "quantization_variant": "AWQ_W4A16_INT8_DELTANET",
        "disk_size_bytes": int(20.07 * (1024**3)),
        "engine": "vllm",
        "supported_gpus": ["A100-40GB", "A100-80GB"],
        "required_files": ["config.json", "tokenizer.json"],
    },
    "qwen38_awq_int4": {
        "repo_id": "cyankiwi/Qwen3.8-27B-AWQ-INT4",
        "revision": "e3a700906e6a73ba4290b1873dc2ba8198527ab5",
        "origin": "community_quant",
        "quantization_variant": "AWQ_INT4",
        "disk_size_bytes": int(19.57 * (1024**3)),
        "engine": "vllm",
        "supported_gpus": ["A100-40GB", "A100-80GB"],
        "required_files": ["config.json", "tokenizer.json"],
    },
    "qwen38_gguf_q4": {
        "repo_id": "unsloth/Qwen3.8-27B-GGUF",
        "revision": "4af51b3542f775b0a8e4b310bfb3f17e01c306c9",
        "origin": "community_quant",
        "quantization_variant": "GGUF_UD_Q4_K_M",
        "disk_size_bytes": int(15.43 * (1024**3)),
        "engine": "llama.cpp",
        "supported_gpus": ["L4-24GB", "A100-40GB", "A100-80GB"],
        "required_files": ["Qwen3.8-27B-UD-Q4_K_M.gguf"],
    },
}


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def is_forbidden_secret_filename(filename: str) -> bool:
    name = os.path.basename(filename or "")
    # `tokenizer.json` / `tokenizer_config.json` do not match `token` only if we exclude tokenizer*:
    low = name.lower()
    if low.startswith("tokenizer"):
        return False
    return bool(FORBIDDEN_SECRET_FILENAME_RE.search(name))


def sanitize_segment(raw: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_.-]+", "_", str(raw or "").strip()).strip("_") or "default"


def qwen38_drive_base(drive_models_root: str | Path = DEFAULT_DRIVE_MODELS_ROOT) -> Path:
    return Path(drive_models_root) / QWEN38_FOLDER_NAME


def qwen38_variant_revision_dir(
    drive_models_root: str | Path,
    variant_key: str,
    revision: str,
) -> Path:
    return qwen38_drive_base(drive_models_root) / sanitize_segment(variant_key) / sanitize_segment(revision)


def qwen38_temp_download_dir(
    drive_models_root: str | Path,
    variant_key: str,
    revision: str,
) -> Path:
    return qwen38_drive_base(drive_models_root) / f".tmp_{sanitize_segment(variant_key)}_{sanitize_segment(revision)}"


def qwen38_local_stage_dir(
    local_stage_root: str | Path,
    variant_key: str,
    revision: str,
) -> Path:
    return Path(local_stage_root) / QWEN38_FOLDER_NAME / sanitize_segment(variant_key) / sanitize_segment(revision)


def compute_file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(COPY_CHUNK_BYTES)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    finally:
        if os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass


def ensure_qwen_cache_layout(drive_models_root: str | Path = DEFAULT_DRIVE_MODELS_ROOT) -> Path:
    base = qwen38_drive_base(drive_models_root)
    base.mkdir(parents=True, exist_ok=True)
    idx_path = base / "versions.json"
    if not idx_path.exists():
        _atomic_write_json(
            idx_path,
            {
                "schema_version": 1,
                "base_model": "Qwen/Qwen3.8-27B",
                "updated_at": utc_now_iso(),
                "active": {},
                "previous_versions": [],
            },
        )
    return base


def check_free_storage(target_path: str | Path, required_bytes: int, safety_factor: float = 1.15) -> dict[str, Any]:
    p = Path(target_path)
    probe = p
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    usage = shutil.disk_usage(probe)
    needed = int(max(0, required_bytes) * safety_factor)
    ok = usage.free >= needed
    return {
        "ok": ok,
        "path": str(p),
        "free_bytes": int(usage.free),
        "total_bytes": int(usage.total),
        "required_bytes": int(required_bytes),
        "required_with_margin_bytes": needed,
        "free_gib": round(usage.free / (1024**3), 2),
        "required_gib": round(needed / (1024**3), 2),
        "error": None if ok else (
            f"Za mało wolnego miejsca w {probe}: dostępne {usage.free / (1024**3):.2f} GiB, "
            f"wymagane {needed / (1024**3):.2f} GiB. Zatrzymano bezpiecznie — nie usunięto żadnych plików użytkownika."
        ),
    }


def scan_for_forbidden_secret_files(directory: Path) -> list[str]:
    found: list[str] = []
    if not directory.exists():
        return found
    for item in sorted(directory.rglob("*")):
        if item.is_file() and is_forbidden_secret_filename(item.name):
            found.append(str(item.relative_to(directory)))
    return found


def _collect_model_files(directory: Path) -> list[Path]:
    files: list[Path] = []
    for p in sorted(directory.rglob("*")):
        if not p.is_file():
            continue
        rel = str(p.relative_to(directory))
        if rel == "manifest.json" or p.name.endswith(".part") or p.name.startswith(".tmp"):
            continue
        if is_forbidden_secret_filename(p.name):
            continue
        files.append(p)
    return files


def verify_cached_revision(revision_dir: str | Path) -> dict[str, Any]:
    rev_dir = Path(revision_dir)
    manifest_path = rev_dir / "manifest.json"
    if not rev_dir.is_dir() or not manifest_path.is_file():
        return {
            "complete": False,
            "valid": False,
            "validation_result": "incomplete",
            "missing_files": ["manifest.json"],
            "corrupt_files": [],
            "total_bytes": 0,
        }

    secret_files = scan_for_forbidden_secret_files(rev_dir)
    if secret_files:
        return {
            "complete": False,
            "valid": False,
            "validation_result": "corrupted",
            "missing_files": [],
            "corrupt_files": secret_files,
            "error": f"Wykryto niedozwolone pliki poświadczeń w cache modelu: {secret_files}",
            "total_bytes": 0,
        }

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        return {
            "complete": False,
            "valid": False,
            "validation_result": "corrupted",
            "missing_files": [],
            "corrupt_files": ["manifest.json"],
            "total_bytes": 0,
        }

    file_sha = manifest.get("file_sha256") or {}
    req_files = manifest.get("required_files") or []
    missing_files: list[str] = []
    corrupt_files: list[str] = []
    total_bytes = 0

    for rel in req_files:
        if not (rev_dir / rel).is_file():
            missing_files.append(rel)

    for rel, expected_sha in file_sha.items():
        fp = rev_dir / rel
        if not fp.is_file():
            if rel not in missing_files:
                missing_files.append(rel)
            continue
        actual_sha = compute_file_sha256(fp)
        if actual_sha != expected_sha:
            corrupt_files.append(rel)
        else:
            total_bytes += fp.stat().st_size

    # Sprawdź obecność co najmniej jednego pliku wag (.safetensors lub .gguf)
    has_weights = any(
        (rel.endswith(".safetensors") or rel.endswith(".gguf"))
        for rel in file_sha.keys()
    )
    if not has_weights:
        missing_files.append("*.safetensors|*.gguf")

    valid = len(missing_files) == 0 and len(corrupt_files) == 0 and bool(manifest.get("ready"))
    status = "valid" if valid else ("corrupted" if corrupt_files else "incomplete")
    return {
        "complete": len(missing_files) == 0 and has_weights,
        "valid": valid,
        "validation_result": status,
        "missing_files": missing_files,
        "corrupt_files": corrupt_files,
        "total_bytes": total_bytes,
        "manifest": manifest,
    }


def default_hf_snapshot_download(repo_id: str, revision: str, tmp_dir: Path) -> Path:
    from huggingface_hub import snapshot_download  # type: ignore

    # Wznawialne pobieranie do jawnego katalogu tymczasowego — nigdy force_download=True.
    snapshot_download(
        repo_id=repo_id,
        revision=revision,
        local_dir=str(tmp_dir),
    )
    return tmp_dir


def _versions_meta_strings() -> tuple[str, str]:
    tf_ver = "unknown"
    vllm_ver = "unknown"
    try:
        import transformers  # type: ignore

        tf_ver = str(getattr(transformers, "__version__", "unknown"))
    except Exception:
        pass
    try:
        import vllm  # type: ignore

        vllm_ver = str(getattr(vllm, "__version__", "unknown"))
    except Exception:
        pass
    return tf_ver, vllm_ver


def prepare_drive_cache(
    variant_key: str,
    drive_models_root: str | Path = DEFAULT_DRIVE_MODELS_ROOT,
    *,
    required_bytes_override: int | None = None,
    downloader_fn: Callable[[str, str, Path], Path | None] | None = None,
    upstream_sha256: dict[str, str] | None = None,
    free_bytes_probe: Callable[[str | Path, int], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Przygotowuje trwały cache na Google Drive (możliwe do wykonania na runtime CPU bez kosztownego GPU!):
      - Jeśli istniejąca rewizja ma poprawny manifest i sumy SHA-256 -> nie pobiera ponownie.
      - Sprawdza wolne miejsce PRZED pobraniem (bez usuwania plików użytkownika).
      - Pobiera do .tmp_* i atomowo promuje po walidacji. Zachowuje poprzednią wersję.
    """
    if variant_key not in QWEN38_VARIANTS:
        raise ValueError(f"Nieznany wariant Qwen3.8: {variant_key}")

    spec = QWEN38_VARIANTS[variant_key]
    repo_id = spec["repo_id"]
    revision = spec["revision"]
    ensure_qwen_cache_layout(drive_models_root)

    target_dir = qwen38_variant_revision_dir(drive_models_root, variant_key, revision)
    existing = verify_cached_revision(target_dir)
    if existing["valid"]:
        return {
            "ok": True,
            "action": "reused_drive_cache",
            "variant_key": variant_key,
            "repo_id": repo_id,
            "revision": revision,
            "drive_dir": str(target_dir),
            "drive_present": True,
            "download_needed": False,
            "bytes_to_download": 0,
            "cache_size_bytes": existing["total_bytes"],
            "complete": True,
            "hf_download_seconds": 0.0,
            "manifest": existing["manifest"],
        }

    req_bytes = int(required_bytes_override if required_bytes_override is not None else spec["disk_size_bytes"])
    storage = (free_bytes_probe or check_free_storage)(drive_models_root, req_bytes)
    if not storage["ok"]:
        return {
            "ok": False,
            "action": "aborted_insufficient_storage",
            "variant_key": variant_key,
            "repo_id": repo_id,
            "revision": revision,
            "drive_dir": str(target_dir),
            "drive_present": target_dir.exists(),
            "download_needed": True,
            "bytes_to_download": req_bytes,
            "cache_size_bytes": 0,
            "complete": False,
            "error": storage["error"],
        }

    tmp_dir = qwen38_temp_download_dir(drive_models_root, variant_key, revision)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    # Usuń ewentualne pliki sekretów, gdyby znalazły się w katalogu tymczasowym
    t0 = time.monotonic()
    dl = downloader_fn or default_hf_snapshot_download
    dl(repo_id, revision, tmp_dir)
    dl_sec = round(max(0.001, time.monotonic() - t0), 3)

    secret_hits = scan_for_forbidden_secret_files(tmp_dir)
    if secret_hits:
        return {
            "ok": False,
            "action": "aborted_secret_detected",
            "variant_key": variant_key,
            "error": f"Odrzucono pobranie — niedozwolone pliki sekretów w katalogu modelu: {secret_hits}",
        }

    files = _collect_model_files(tmp_dir)
    file_sha: dict[str, str] = {}
    total_bytes = 0
    for f in files:
        rel = str(f.relative_to(tmp_dir))
        sha = compute_file_sha256(f)
        if upstream_sha256 and rel in upstream_sha256 and upstream_sha256[rel] != sha:
            return {
                "ok": False,
                "action": "aborted_checksum_mismatch",
                "variant_key": variant_key,
                "error": f"Niezgodna suma SHA-256 z repozytorium dla {rel}.",
            }
        file_sha[rel] = sha
        total_bytes += f.stat().st_size

    req_files = [rf for rf in spec["required_files"] if (tmp_dir / rf).is_file()]
    missing_req = [rf for rf in spec["required_files"] if rf not in req_files]
    has_weights = any(rel.endswith(".safetensors") or rel.endswith(".gguf") for rel in file_sha)
    if missing_req or not has_weights:
        return {
            "ok": False,
            "action": "incomplete_download",
            "variant_key": variant_key,
            "repo_id": repo_id,
            "revision": revision,
            "complete": False,
            "error": f"Niekompletne pobranie w katalogu tymczasowym: brak {missing_req or ['plików wag']}",
        }

    tf_ver, vllm_ver = _versions_meta_strings()
    manifest = {
        "model_id": "Qwen/Qwen3.8-27B",
        "source_repo": repo_id,
        "origin": spec["origin"],
        "revision": revision,
        "quantization_variant": spec["quantization_variant"],
        "total_bytes": total_bytes,
        "required_files": list(spec["required_files"]),
        "file_sha256": file_sha,
        "checksum_provenance": "upstream_verified" if upstream_sha256 else "local_cache_integrity_only",
        "downloaded_at": utc_now_iso(),
        "transformers_version": tf_ver,
        "engine_version": vllm_ver if spec["engine"] == "vllm" else "llama.cpp",
        "validation_result": "valid",
        "ready": True,
    }
    _atomic_write_json(tmp_dir / "manifest.json", manifest)

    # Atomowe przeniesienie po walidacji; nie usuwamy innych/poprzednich rewizji!
    target_dir.parent.mkdir(parents=True, exist_ok=True)
    if target_dir.exists():
        # Poprzedni uszkodzony/niekompletny katalog tej samej rewizji odkładamy na bok przed zastąpieniem
        backup_broken = target_dir.with_name(f".broken_{target_dir.name}_{int(time.time())}")
        shutil.move(str(target_dir), str(backup_broken))
    shutil.move(str(tmp_dir), str(target_dir))

    # Zaktualizuj indeks wersji (zachowując historię poprzednich działających wersji)
    base = qwen38_drive_base(drive_models_root)
    idx_path = base / "versions.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    prev = idx.get("active", {}).get(variant_key)
    if prev and prev.get("revision") != revision:
        hist = idx.setdefault("previous_versions", [])
        hist.append(prev)
    idx.setdefault("active", {})[variant_key] = {
        "repo_id": repo_id,
        "revision": revision,
        "drive_dir": str(target_dir),
        "updated_at": utc_now_iso(),
    }
    idx["updated_at"] = utc_now_iso()
    _atomic_write_json(idx_path, idx)

    return {
        "ok": True,
        "action": "downloaded_to_drive_cache",
        "variant_key": variant_key,
        "repo_id": repo_id,
        "revision": revision,
        "drive_dir": str(target_dir),
        "drive_present": True,
        "download_needed": False,
        "bytes_to_download": 0,
        "cache_size_bytes": total_bytes,
        "complete": True,
        "hf_download_seconds": dl_sec,
        "manifest": manifest,
    }


def _copy_file_atomic(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    part = dst.with_name(f"{dst.name}.part")
    with open(src, "rb") as rf, open(part, "wb") as wf:
        while True:
            buf = rf.read(COPY_CHUNK_BYTES)
            if not buf:
                break
            wf.write(buf)
        wf.flush()
        os.fsync(wf.fileno())
    os.replace(part, dst)


def stage_model_to_local_disk(
    variant_key: str,
    drive_models_root: str | Path = DEFAULT_DRIVE_MODELS_ROOT,
    local_stage_root: str | Path = DEFAULT_LOCAL_STAGE_ROOT,
    *,
    hf_download_seconds_ref: float | None = None,
) -> dict[str, Any]:
    """
    Szybki start kolejnych sesji:
      MOUNT DRIVE -> CHECK MODEL MANIFEST -> CHECK FILE COMPLETENESS -> CHECK STORAGE
      -> STAGE MODEL TO /content/JARVIS_MODELS/Qwen3.8-27B/ -> VERIFY LOCAL COPY
    Nigdy nie zwraca ścieżki Drive FUSE jako katalogu roboczego vLLM!
    """
    if variant_key not in QWEN38_VARIANTS:
        raise ValueError(f"Nieznany wariant Qwen3.8: {variant_key}")

    spec = QWEN38_VARIANTS[variant_key]
    revision = spec["revision"]
    drive_dir = qwen38_variant_revision_dir(drive_models_root, variant_key, revision)
    local_dir = qwen38_local_stage_dir(local_stage_root, variant_key, revision)

    # 1. Sprawdź manifest & kompletność na Drive
    drive_check = verify_cached_revision(drive_dir)
    if not drive_check["valid"]:
        return {
            "ok": False,
            "action": "drive_cache_missing_or_invalid",
            "variant_key": variant_key,
            "repo_id": spec["repo_id"],
            "revision": revision,
            "drive_dir": str(drive_dir),
            "local_stage_dir": str(local_dir),
            "drive_present": drive_dir.exists(),
            "complete": False,
            "validation_result": drive_check["validation_result"],
            "missing_files": drive_check["missing_files"],
            "corrupt_files": drive_check["corrupt_files"],
            "error": drive_check.get("error") or "Cache modelu na Drive niekompletny lub uszkodzony.",
        }

    manifest = drive_check["manifest"]
    needed_bytes = int(manifest.get("total_bytes") or spec["disk_size_bytes"])

    # 2. Jeśli kopia lokalna w /content już jest kompletna i zweryfikowana — zero ponownego kopiowania!
    existing_local = verify_cached_revision(local_dir)
    if existing_local["valid"] and existing_local["manifest"].get("revision") == revision:
        return {
            "ok": True,
            "action": "reused_local_stage",
            "variant_key": variant_key,
            "repo_id": spec["repo_id"],
            "revision": revision,
            "drive_dir": str(drive_dir),
            "local_stage_dir": str(local_dir),
            "drive_present": True,
            "complete": True,
            "cache_size_bytes": existing_local["total_bytes"],
            "drive_copy_seconds": 0.0,
            "hf_download_seconds": hf_download_seconds_ref,
            "recommended_faster_source": "drive_to_content",
        }

    # 3. Sprawdź miejsce na lokalnym dysku runtime (/content) bez usuwania plików
    local_storage = check_free_storage(local_stage_root, needed_bytes)
    if not local_storage["ok"]:
        return {
            "ok": False,
            "action": "aborted_local_disk_full",
            "variant_key": variant_key,
            "drive_dir": str(drive_dir),
            "local_stage_dir": str(local_dir),
            "complete": False,
            "error": local_storage["error"],
        }

    # 4. Kopiuj zweryfikowane pliki sekwencyjnie do /content/JARVIS_MODELS/Qwen3.8-27B/
    t0 = time.monotonic()
    local_dir.mkdir(parents=True, exist_ok=True)
    file_sha: dict[str, str] = manifest.get("file_sha256") or {}
    for rel, expected_sha in file_sha.items():
        src_file = drive_dir / rel
        dst_file = local_dir / rel
        if dst_file.is_file() and compute_file_sha256(dst_file) == expected_sha:
            continue
        _copy_file_atomic(src_file, dst_file)
    _atomic_write_json(local_dir / "manifest.json", manifest)
    copy_sec = round(max(0.001, time.monotonic() - t0), 3)

    # 5. Zweryfikuj lokalną kopię przed startem serwera inferencji
    local_verify = verify_cached_revision(local_dir)
    if not local_verify["valid"]:
        return {
            "ok": False,
            "action": "local_copy_verification_failed",
            "variant_key": variant_key,
            "local_stage_dir": str(local_dir),
            "complete": False,
            "error": f"Kopia lokalna uszkodzona: {local_verify}",
        }

    faster = "drive_to_content"
    if hf_download_seconds_ref is not None and hf_download_seconds_ref > 0 and copy_sec > hf_download_seconds_ref:
        faster = "hf_to_content"

    return {
        "ok": True,
        "action": "staged_drive_to_local",
        "variant_key": variant_key,
        "repo_id": spec["repo_id"],
        "revision": revision,
        "drive_dir": str(drive_dir),
        "local_stage_dir": str(local_dir),
        "drive_present": True,
        "complete": True,
        "cache_size_bytes": local_verify["total_bytes"],
        "drive_copy_seconds": copy_sec,
        "hf_download_seconds": hf_download_seconds_ref,
        "recommended_faster_source": faster,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="JARVIS Qwen3.8-27B Google Drive Cache & Staging")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_prep = sub.add_parser("prepare", help="Przygotuj cache na Google Drive (można uruchomić bez GPU)")
    p_prep.add_argument("--variant", required=True, choices=list(QWEN38_VARIANTS.keys()))
    p_prep.add_argument("--drive-root", default=DEFAULT_DRIVE_MODELS_ROOT)

    p_stage = sub.add_parser("stage", help="Skopiuj zweryfikowany cache z Drive do lokalnego /content/")
    p_stage.add_argument("--variant", required=True, choices=list(QWEN38_VARIANTS.keys()))
    p_stage.add_argument("--drive-root", default=DEFAULT_DRIVE_MODELS_ROOT)
    p_stage.add_argument("--local-root", default=DEFAULT_LOCAL_STAGE_ROOT)

    p_ver = sub.add_parser("verify", help="Zweryfikuj integralność rewizji cache")
    p_ver.add_argument("--dir", required=True)

    args = parser.parse_args()
    if args.cmd == "prepare":
        res = prepare_drive_cache(args.variant, args.drive_root)
    elif args.cmd == "stage":
        res = stage_model_to_local_disk(args.variant, args.drive_root, args.local_root)
    else:
        res = verify_cached_revision(args.dir)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res.get("ok", res.get("valid", False)) else 1


if __name__ == "__main__":
    raise SystemExit(main())
