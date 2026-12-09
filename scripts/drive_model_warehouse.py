#!/usr/bin/env python3
"""
JARVIS — Centralny Magazyn Modeli AI na Google Drive (/MyDrive/JARVIS_AI_MODELS/).

Bezpieczny, wznawialny i weryfikowany sumami SHA256 menedżer modeli dla Google Colab (L4 22.49 GB / A100 40 GB):
- Preferuje oficjalne repozytoria SafeTensors i GGUF (trust_remote_code=False — nigdy nie wykonuje kodu z repo modelu).
- Odzyskuje już pobrane modele z lokalnego cache Hugging Face bez ponownego pobierania duplikatów.
- Pobiera sekwencyjnie z ograniczoną równoległością (max_workers=2), chroniąc przed błędami I/O Google Drive.
- Zapisuje manifest.json i checksums.json atomowo po każdym modelu.
- Nigdy nie usuwa oryginalnego cache, dopóki kopia na Google Drive nie przejdzie pełnej weryfikacji SHA256.
- Nie zapisuje tokenów HF w kodzie ani w manifeście (wyłącznie Colab Secrets / zmienna środowiskowa HF_TOKEN).
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any

WAREHOUSE_SCHEMA_VERSION = 1
DEFAULT_WAREHOUSE_ROOT = "/content/drive/MyDrive/JARVIS_AI_MODELS"

WAREHOUSE_CATEGORIES = (
    "general_chat",
    "coding",
    "image_generation",
    "video",
)

WAREHOUSE_SUBDIRS = (
    "general_chat",
    "coding",
    "image_generation",
    "video",
    "configs",
    "logs",
)

GPU_PROFILES: dict[str, dict[str, Any]] = {
    "L4": {
        "id": "L4",
        "label": "NVIDIA L4 (22.49 GB VRAM)",
        "vram_gb": 22.49,
        "bf16": True,
        "usable_vram_gb": 20.2,
    },
    "A100": {
        "id": "A100",
        "label": "NVIDIA A100 (40 GB VRAM)",
        "vram_gb": 40.0,
        "bf16": True,
        "usable_vram_gb": 36.8,
    },
}

# Zweryfikowany katalog modeli (oficjalne repozytoria SafeTensors / GGUF, Apache-2.0, dopasowane do L4 / A100).
WAREHOUSE_CATALOG: list[dict[str, Any]] = [
    {
        "id": "general_chat_dolphin_24b",
        "category": "general_chat",
        "display_name": "Dolphin Mistral 24B Venice Edition (v1.2)",
        "model_id": "dphn/Dolphin-Mistral-24B-Venice-Edition",
        "repo_id": "dphn/Dolphin-Mistral-24B-Venice-Edition",
        "format": "safetensors",
        "quant_format": "int4_bnb (runtime 4-bit NF4) / BF16 weights",
        "license": "Apache-2.0",
        "est_disk_gb": 48.0,
        "est_vram_gb": 15.6,
        "recommended_gpu": "L4",
        "supported_gpus": ["L4", "A100"],
        "capabilities": ["chat", "vision_v1_2", "tool_calling_mistral", "131k_context"],
        "include_patterns": ["*.safetensors", "*.json", "*.jinja", "*.txt"],
        "notes": "Wersja v1.2 (commit 337ce04): Vision (do 10 obrazów), kontekst 131k i ulepszony tool calling Mistral. Na L4 22.49 GB ładowany w 4-bit NF4 (~15.6 GB VRAM).",
    },
    {
        "id": "coding_qwen3_coder_next_a100",
        "category": "coding",
        "display_name": "Qwen3-Coder-Next 80B-A3B (UD-IQ3_XXS GGUF — A100)",
        "model_id": "Qwen/Qwen3-Coder-Next",
        "repo_id": "unsloth/Qwen3-Coder-Next-GGUF",
        "format": "gguf",
        "quant_format": "UD-IQ3_XXS (3-bit Dynamic GGUF)",
        "license": "Apache-2.0",
        "est_disk_gb": 28.5,
        "est_vram_gb": 31.0,
        "recommended_gpu": "A100",
        "supported_gpus": ["A100"],
        "capabilities": ["coding", "agentic_coding", "tool_calling", "256k_context"],
        "include_patterns": ["*UD-IQ3_XXS*.gguf", "README.md", "config.json"],
        "notes": "Pełne BF16 zajmuje 159 GB, a Q4_K_M 48.5 GB (za dużo na A100 40 GB). 3-bit UD-IQ3_XXS (28.5 GB) zachowuje jakość bliską BF16 i zostawia ~9 GB na KV-cache na A100 40 GB.",
    },
    {
        "id": "coding_qwen3_coder_30b_l4",
        "category": "coding",
        "display_name": "Qwen3-Coder 30B-A3B Instruct (IQ4_XS GGUF — L4/A100)",
        "model_id": "Qwen/Qwen3-Coder-30B-A3B-Instruct",
        "repo_id": "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF",
        "format": "gguf",
        "quant_format": "IQ4_XS (4-bit GGUF)",
        "license": "Apache-2.0",
        "est_disk_gb": 16.4,
        "est_vram_gb": 18.2,
        "recommended_gpu": "L4",
        "supported_gpus": ["L4", "A100"],
        "capabilities": ["coding", "agentic_coding", "tool_calling", "256k_context"],
        "include_patterns": ["*IQ4_XS*.gguf", "README.md"],
        "notes": "Najlepszy model kodujący mieszczący się w pełni w L4 22.49 GB VRAM (30.5B MoE, tylko 3.3B aktywnych na token -> bardzo szybki).",
    },
    {
        "id": "image_flux2_klein_4b",
        "category": "image_generation",
        "display_name": "FLUX.2 [klein] 4B (T2I + I2I + Multi-Reference)",
        "model_id": "black-forest-labs/FLUX.2-klein-4B",
        "repo_id": "black-forest-labs/FLUX.2-klein-4B",
        "format": "diffusers",
        "quant_format": "BF16 SafeTensors (4-step distilled)",
        "license": "Apache-2.0",
        "est_disk_gb": 15.0,
        "est_vram_gb": 13.0,
        "recommended_gpu": "L4",
        "supported_gpus": ["L4", "A100"],
        "capabilities": ["t2i", "i2i", "multi_reference", "4_step_fast"],
        "include_patterns": [
            "model_index.json",
            "scheduler/*",
            "text_encoder/*",
            "tokenizer/*",
            "transformer/*",
            "vae/*",
            "LICENSE*",
        ],
        "notes": "Oficjalny model Black Forest Labs na licencji Apache 2.0: jeden pipeline Flux2KleinPipeline do generowania z tekstu, edycji i wielu obrazów referencyjnych (~13 GB VRAM, działa na L4 i A100).",
    },
    {
        "id": "video_wan22_ti2v_5b",
        "category": "video",
        "display_name": "Wan2.2 TI2V-5B Diffusers (720P @ 24fps T2V + I2V)",
        "model_id": "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
        "repo_id": "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
        "format": "diffusers",
        "quant_format": "BF16 SafeTensors (high-compression 16x16x4 VAE)",
        "license": "Apache-2.0",
        "est_disk_gb": 21.0,
        "est_vram_gb": 24.0,
        "recommended_gpu": "A100",
        "supported_gpus": ["A100"],
        "capabilities": ["t2v", "i2v", "720p_24fps"],
        "include_patterns": [
            "model_index.json",
            "scheduler/*",
            "text_encoder/*",
            "tokenizer/*",
            "transformer/*",
            "vae/*",
            "LICENSE*",
        ],
        "notes": "Oficjalne Wan-AI/Wan2.2-TI2V-5B-Diffusers (Apache 2.0): text-to-video i image-to-video 720p@24fps. Optymalnie działa na A100 40 GB (~30-90 s / klip 5s, z CPU offload mieści się też poniżej 20 GB VRAM).",
    },
]


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def safe_slug(repo_id: str) -> str:
    return repo_id.strip().replace("/", "__").replace(" ", "_")


def ensure_warehouse_layout(root: str | Path = DEFAULT_WAREHOUSE_ROOT) -> dict[str, Path]:
    """Tworzy pełną strukturę katalogów /MyDrive/JARVIS_AI_MODELS/ wraz z configs/ i logs/."""
    base = Path(root)
    base.mkdir(parents=True, exist_ok=True)
    dirs: dict[str, Path] = {"root": base}
    for sub in WAREHOUSE_SUBDIRS:
        p = base / sub
        p.mkdir(parents=True, exist_ok=True)
        dirs[sub] = p

    gpu_cfg_path = dirs["configs"] / "gpu_profiles.json"
    if not gpu_cfg_path.exists():
        _atomic_write_json(gpu_cfg_path, GPU_PROFILES)

    manifest_path = base / "manifest.json"
    if not manifest_path.exists():
        _atomic_write_json(
            manifest_path,
            {
                "schema_version": WAREHOUSE_SCHEMA_VERSION,
                "warehouse_root": str(base),
                "updated_at": utc_now_iso(),
                "models": {},
            },
        )

    checksums_path = base / "checksums.json"
    if not checksums_path.exists():
        _atomic_write_json(
            checksums_path,
            {
                "schema_version": WAREHOUSE_SCHEMA_VERSION,
                "updated_at": utc_now_iso(),
                "files": {},
            },
        )
    return dirs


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


def append_warehouse_log(root: str | Path, message: str) -> None:
    log_path = Path(root) / "logs" / "warehouse.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as fh:
        fh.write(f"[{utc_now_iso()}] {message}\n")


def load_manifest(root: str | Path = DEFAULT_WAREHOUSE_ROOT) -> dict[str, Any]:
    ensure_warehouse_layout(root)
    path = Path(root) / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8"))


def save_manifest(root: str | Path, manifest: dict[str, Any]) -> None:
    manifest["schema_version"] = WAREHOUSE_SCHEMA_VERSION
    manifest["warehouse_root"] = str(Path(root))
    manifest["updated_at"] = utc_now_iso()
    _atomic_write_json(Path(root) / "manifest.json", manifest)


def load_checksums(root: str | Path = DEFAULT_WAREHOUSE_ROOT) -> dict[str, Any]:
    ensure_warehouse_layout(root)
    path = Path(root) / "checksums.json"
    return json.loads(path.read_text(encoding="utf-8"))


def save_checksums(root: str | Path, checksums: dict[str, Any]) -> None:
    checksums["schema_version"] = WAREHOUSE_SCHEMA_VERSION
    checksums["updated_at"] = utc_now_iso()
    _atomic_write_json(Path(root) / "checksums.json", checksums)


def check_free_space_gb(root: str | Path = DEFAULT_WAREHOUSE_ROOT) -> dict[str, float]:
    target = Path(root)
    probe = target if target.exists() else target.parent
    usage = shutil.disk_usage(probe)
    gib = 1024.0 ** 3
    return {
        "total_gb": round(usage.total / gib, 2),
        "used_gb": round(usage.used / gib, 2),
        "free_gb": round(usage.free / gib, 2),
    }


def compute_file_sha256(path: str | Path, chunk_size: int = 8 * 1024 * 1024) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            buf = fh.read(chunk_size)
            if not buf:
                break
            h.update(buf)
    return h.hexdigest()


def copy_file_resumable(src: Path, dst: Path, chunk_size: int = 4 * 1024 * 1024) -> int:
    """
    Kopiuje plik sekwencyjnie przez plik tymczasowy .part z możliwością wznowienia po przerwaniu
    (bezpieczne dla FUSE Google Drive — brak uszkodzonych plików docelowych).
    """
    dst.parent.mkdir(parents=True, exist_ok=True)
    src_size = src.stat().st_size
    if dst.exists() and dst.stat().st_size == src_size:
        return src_size

    part = dst.with_name(dst.name + ".part")
    offset = 0
    if part.exists():
        p_size = part.stat().st_size
        if 0 < p_size <= src_size:
            offset = p_size
        else:
            part.unlink()

    mode = "r+b" if offset > 0 else "wb"
    with open(src, "rb") as rf, open(part, mode) as wf:
        if offset > 0:
            rf.seek(offset)
            wf.seek(offset)
        while True:
            buf = rf.read(chunk_size)
            if not buf:
                break
            wf.write(buf)
        wf.flush()
        os.fsync(wf.fileno())

    os.replace(part, dst)
    return src_size


def model_target_dir(root: str | Path, entry: dict[str, Any]) -> Path:
    return Path(root) / entry["category"] / safe_slug(entry["repo_id"])


def select_models_for_gpu(gpu_profile: str = "A100") -> list[dict[str, Any]]:
    """
    Wybiera po jednym najlepszym modelu z każdej kategorii dopasowanym do wskazanego GPU (L4 22.49 GB lub A100 40 GB).
    """
    prof = str(gpu_profile or "A100").strip().upper()
    if prof not in GPU_PROFILES:
        prof = "L4"
    vram_limit = float(GPU_PROFILES[prof]["vram_gb"])
    chosen: list[dict[str, Any]] = []
    for cat in WAREHOUSE_CATEGORIES:
        cands = [m for m in WAREHOUSE_CATALOG if m["category"] == cat]
        fitting = [m for m in cands if prof in m["supported_gpus"] and float(m["est_vram_gb"]) <= vram_limit]
        if fitting:
            # Preferuj model rekomendowany wprost dla tego GPU, potem najwyższy jakościowo (największy mieszczący się)
            fitting.sort(key=lambda x: (x["recommended_gpu"] == prof, float(x["est_vram_gb"])), reverse=True)
            chosen.append(fitting[0])
    return chosen


def find_existing_hf_snapshot(repo_id: str, hf_cache_dir: str | Path) -> tuple[Path | None, str]:
    """Wyszukuje istniejący snapshot Hugging Face w cache (hub/models--org--repo/snapshots/<sha>)."""
    base = Path(hf_cache_dir)
    folder_name = "models--" + repo_id.replace("/", "--")
    candidates = [
        base / "hub" / folder_name / "snapshots",
        base / folder_name / "snapshots",
    ]
    for snap_root in candidates:
        if not snap_root.is_dir():
            continue
        snaps = sorted(
            [p for p in snap_root.iterdir() if p.is_dir()],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for snap in snaps:
            files = [f for f in snap.rglob("*") if f.is_file() and not f.name.endswith(".part")]
            if files:
                return snap, snap.name
    return None, ""


def _matches_patterns(rel_path: str, patterns: list[str] | None) -> bool:
    if not patterns:
        return True
    from fnmatch import fnmatch

    rel_norm = rel_path.replace("\\", "/")
    base_name = os.path.basename(rel_norm)
    return any(fnmatch(rel_norm, pat) or fnmatch(base_name, pat) for pat in patterns)


def register_verified_directory(
    root: str | Path,
    entry: dict[str, Any],
    target_dir: Path,
    revision: str = "local",
) -> dict[str, Any]:
    """Liczy SHA256 wszystkich plików modelu na Drive i zapisuje atomowo manifest.json + checksums.json."""
    ensure_warehouse_layout(root)
    base = Path(root)
    manifest = load_manifest(base)
    checksums = load_checksums(base)

    files_meta: list[dict[str, Any]] = []
    total_bytes = 0
    for fpath in sorted(p for p in target_dir.rglob("*") if p.is_file() and not p.name.endswith(".part")):
        rel_model = fpath.relative_to(target_dir).as_posix()
        rel_warehouse = fpath.relative_to(base).as_posix()
        size_b = fpath.stat().st_size
        sha = compute_file_sha256(fpath)
        total_bytes += size_b
        files_meta.append({
            "file": rel_model,
            "warehouse_relpath": rel_warehouse,
            "size_bytes": size_b,
            "sha256": sha,
        })
        checksums["files"][rel_warehouse] = {
            "sha256": sha,
            "size_bytes": size_b,
            "model_id": entry["model_id"],
            "verified_at": utc_now_iso(),
        }

    # Zbiorcza suma kontrolna całego modelu (deterministyczny SHA256 po posortowanej liście plik:sha)
    bundle_h = hashlib.sha256()
    for fm in files_meta:
        bundle_h.update(f"{fm['file']}:{fm['sha256']}\n".encode("utf-8"))
    bundle_sha = bundle_h.hexdigest()

    record = {
        "id": entry["id"],
        "category": entry["category"],
        "display_name": entry["display_name"],
        "model_id": entry["model_id"],
        "repo_id": entry["repo_id"],
        "revision": revision or "unknown",
        "drive_path": str(target_dir),
        "drive_relpath": target_dir.relative_to(base).as_posix(),
        "files": files_meta,
        "file_count": len(files_meta),
        "size_bytes": total_bytes,
        "size_gb": round(total_bytes / (1024.0 ** 3), 3),
        "license": entry.get("license", "UNKNOWN"),
        "sha256": bundle_sha,
        "recommended_gpu": entry.get("recommended_gpu", "L4"),
        "supported_gpus": entry.get("supported_gpus", ["L4", "A100"]),
        "quant_format": entry.get("quant_format", ""),
        "format": entry.get("format", "safetensors"),
        "downloaded_at": utc_now_iso(),
        "status": "verified" if files_meta else "empty",
    }
    manifest["models"][entry["id"]] = record
    save_checksums(base, checksums)
    save_manifest(base, manifest)
    append_warehouse_log(base, f"VERIFIED {entry['id']} ({entry['repo_id']}@{record['revision']}) files={len(files_meta)} bytes={total_bytes}")
    return record


def verify_model_integrity(root: str | Path, model_key: str) -> dict[str, Any]:
    """Weryfikuje poprawność zapisanych plików modelu względem manifest.json i checksums.json (SHA256)."""
    base = Path(root)
    manifest = load_manifest(base)
    checksums = load_checksums(base)
    rec = manifest.get("models", {}).get(model_key)
    if not rec:
        return {"ok": False, "status": "missing", "errors": [f"Brak wpisu {model_key} w manifest.json"]}

    files = rec.get("files") or []
    if not files:
        return {"ok": False, "status": "empty", "errors": ["Wpis w manifeście nie zawiera żadnych plików."]}

    errors: list[str] = []
    verified_count = 0
    for fm in files:
        rel_w = fm.get("warehouse_relpath") or ""
        fp = base / rel_w
        if not fp.is_file():
            errors.append(f"Brak pliku: {rel_w}")
            continue
        actual_size = fp.stat().st_size
        if actual_size != int(fm.get("size_bytes", -1)):
            errors.append(f"Rozmiar niezgodny dla {rel_w}: {actual_size} != {fm.get('size_bytes')}")
            continue
        actual_sha = compute_file_sha256(fp)
        expected_sha = fm.get("sha256")
        cs_sha = (checksums.get("files", {}).get(rel_w) or {}).get("sha256")
        if actual_sha != expected_sha or (cs_sha and actual_sha != cs_sha):
            errors.append(f"Niezgodny SHA256 dla {rel_w}")
            continue
        verified_count += 1

    ok = len(errors) == 0 and verified_count == len(files)
    return {
        "ok": ok,
        "status": "verified" if ok else "corrupted",
        "verified_files": verified_count,
        "total_files": len(files),
        "errors": errors,
    }


def recover_from_hf_cache(
    root: str | Path,
    entry: dict[str, Any],
    hf_cache_dir: str | Path,
) -> dict[str, Any]:
    """
    Odzyskuje już pobrany model z lokalnego cache Hugging Face na Google Drive bez ponownego pobierania z sieci.
    NIGDY nie usuwa źródłowego cache przed pełną weryfikacją SHA256 kopii na Drive.
    """
    ensure_warehouse_layout(root)
    base = Path(root)
    target_dir = model_target_dir(base, entry)

    # Jeśli kopia na Drive jest już zweryfikowana -> zero duplikatów!
    existing_check = verify_model_integrity(base, entry["id"])
    if existing_check["ok"]:
        return {
            "recovered": False,
            "skipped_already_verified": True,
            "record": load_manifest(base)["models"][entry["id"]],
        }

    snap_dir, rev = find_existing_hf_snapshot(entry["repo_id"], hf_cache_dir)
    if snap_dir is None:
        return {"recovered": False, "skipped_already_verified": False, "reason": "not_in_hf_cache"}

    patterns = entry.get("include_patterns")
    copied = 0
    for src_file in sorted(p for p in snap_dir.rglob("*") if p.is_file() and not p.name.endswith(".part")):
        rel = src_file.relative_to(snap_dir).as_posix()
        if not _matches_patterns(rel, patterns):
            continue
        dst_file = target_dir / rel
        copy_file_resumable(src_file, dst_file)
        copied += 1

    if copied == 0:
        return {"recovered": False, "skipped_already_verified": False, "reason": "no_matching_files_in_cache"}

    record = register_verified_directory(base, entry, target_dir, revision=rev)
    check = verify_model_integrity(base, entry["id"])
    if not check["ok"]:
        raise RuntimeError(f"Weryfikacja SHA256 po kopiowaniu z cache nie powiodła się: {check['errors']}")
    return {"recovered": True, "skipped_already_verified": False, "record": record}


def sync_model_to_warehouse(
    root: str | Path,
    entry: dict[str, Any],
    hf_cache_dir: str | Path | None = None,
    hf_token: str | None = None,
    max_workers: int = 2,
    min_free_margin_gb: float = 4.0,
) -> dict[str, Any]:
    """
    Kompletny, sekwencyjny i wznawialny transfer pojedynczego modelu:
    1) Jeśli już zweryfikowany na Drive -> pomiń (0 transferu).
    2) Jeśli jest w cache HF -> odzyskaj z cache na Drive + zweryfikuj SHA256.
    3) Sprawdź wolne miejsce -> pobierz z Hugging Face (throttled max_workers=2, SafeTensors/GGUF) -> zweryfikuj SHA256 -> zapisz manifest.
    """
    ensure_warehouse_layout(root)
    base = Path(root)
    target_dir = model_target_dir(base, entry)

    # 1. Już zweryfikowany na Drive?
    check = verify_model_integrity(base, entry["id"])
    if check["ok"]:
        append_warehouse_log(base, f"SKIP {entry['id']} — już zweryfikowany na Drive.")
        return {"action": "skipped_verified", "record": load_manifest(base)["models"][entry["id"]]}

    # 2. Odzyskaj z istniejącego cache HF
    if hf_cache_dir:
        rec = recover_from_hf_cache(base, entry, hf_cache_dir)
        if rec.get("recovered"):
            return {"action": "recovered_from_cache", "record": rec["record"]}

    # 3. Sprawdź miejsce przed pobieraniem z sieci
    space = check_free_space_gb(base)
    needed = float(entry.get("est_disk_gb") or 10.0) + float(min_free_margin_gb)
    if space["free_gb"] < needed:
        msg = (
            f"Za mało wolnego miejsca na Google Drive dla {entry['repo_id']}: "
            f"wolne {space['free_gb']} GB, wymagane ~{needed:.1f} GB (z marginesem {min_free_margin_gb} GB)."
        )
        append_warehouse_log(base, f"SPACE_ERROR {entry['id']}: {msg}")
        return {"action": "insufficient_space", "error": msg, "free_gb": space["free_gb"], "needed_gb": needed}

    # 4. Pobierz z Hugging Face z ograniczoną równoległością i obsługą wznowienia
    from huggingface_hub import HfApi, snapshot_download  # type: ignore

    api = HfApi(token=hf_token)
    info = api.model_info(entry["repo_id"], token=hf_token)
    rev_sha = str(getattr(info, "sha", "") or "main")

    t0 = time.perf_counter()
    target_dir.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        repo_id=entry["repo_id"],
        revision=rev_sha,
        local_dir=str(target_dir),
        allow_patterns=entry.get("include_patterns"),
        ignore_patterns=["*.bin", "*.pt", "*.pth", "*.onnx", "*.msgpack", "*.h5"],
        token=hf_token,
        max_workers=max(1, min(2, int(max_workers))),
    )
    elapsed_s = round(time.perf_counter() - t0, 1)
    record = register_verified_directory(base, entry, target_dir, revision=rev_sha)
    post_check = verify_model_integrity(base, entry["id"])
    if not post_check["ok"]:
        raise RuntimeError(f"Błąd weryfikacji SHA256 po pobraniu {entry['repo_id']}: {post_check['errors']}")
    append_warehouse_log(base, f"DOWNLOADED {entry['id']} w {elapsed_s}s ({record['size_gb']} GB)")
    return {"action": "downloaded", "elapsed_s": elapsed_s, "record": record}


def resolve_best_model_source(
    model_or_repo_id: str,
    warehouse_root: str | Path = DEFAULT_WAREHOUSE_ROOT,
    hf_cache_dir: str | Path | None = None,
) -> dict[str, Any]:
    """
    Automatyczny 3-poziomowy loader bez potrzeby GPU:
    1) Zweryfikowana kopia na Google Drive (/MyDrive/JARVIS_AI_MODELS/manifest.json)
    2) Istniejący lokalny cache Hugging Face Colaba
    3) Jednorazowe pobranie z Hugging Face Hub
    """
    target = str(model_or_repo_id or "").strip()
    base = Path(warehouse_root)
    manifest_file = base / "manifest.json"
    if manifest_file.is_file():
        try:
            manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
            for key, rec in (manifest.get("models") or {}).items():
                if rec.get("model_id") == target or rec.get("repo_id") == target or key == target:
                    check = verify_model_integrity(base, key)
                    if check["ok"]:
                        return {
                            "source": "google_drive",
                            "path": str(Path(base) / rec["drive_relpath"]),
                            "revision": rec.get("revision", ""),
                            "verified": True,
                            "record": rec,
                        }
        except Exception:
            pass

    if hf_cache_dir:
        snap, rev = find_existing_hf_snapshot(target, hf_cache_dir)
        if snap is not None:
            return {
                "source": "colab_hf_cache",
                "path": str(snap),
                "revision": rev,
                "verified": False,
            }

    return {
        "source": "huggingface_hub",
        "path": target,
        "revision": "main",
        "verified": False,
    }


def summarize_warehouse_for_api(
    warehouse_root: str | Path = DEFAULT_WAREHOUSE_ROOT,
    active_model_id: str = "",
    gpu_name: str = "NVIDIA L4",
    vram_gb: float = 22.49,
) -> dict[str, Any]:
    """Zwraca zwięzły status magazynu Drive dla endpointu GET /api/warehouse i interfejsu JARVIS."""
    base = Path(warehouse_root)
    mounted = base.exists() and (base / "manifest.json").is_file()
    manifest = json.loads((base / "manifest.json").read_text(encoding="utf-8")) if mounted else {"models": {}}
    models_map = manifest.get("models") or {}
    space = check_free_space_gb(base) if base.exists() else {"total_gb": 0.0, "used_gb": 0.0, "free_gb": 0.0}
    gpu_prof = "A100" if float(vram_gb or 0) >= 36.0 else "L4"

    items = []
    for spec in WAREHOUSE_CATALOG:
        rec = models_map.get(spec["id"])
        downloaded = bool(rec and rec.get("status") == "verified" and Path(base / rec.get("drive_relpath", "")).exists())
        items.append({
            "id": spec["id"],
            "category": spec["category"],
            "display_name": spec["display_name"],
            "model_id": spec["model_id"],
            "repo_id": spec["repo_id"],
            "format": spec["format"],
            "quant_format": spec["quant_format"],
            "license": spec["license"],
            "est_disk_gb": spec["est_disk_gb"],
            "actual_size_gb": rec.get("size_gb") if rec else None,
            "est_vram_gb": spec["est_vram_gb"],
            "recommended_gpu": spec["recommended_gpu"],
            "supported_gpus": spec["supported_gpus"],
            "fits_current_gpu": float(spec["est_vram_gb"]) <= float(vram_gb or 0) * 0.94,
            "downloaded": downloaded,
            "status": rec.get("status") if rec else "not_downloaded",
            "revision": rec.get("revision") if rec else None,
            "sha256": rec.get("sha256") if rec else None,
            "drive_path": f"/MyDrive/JARVIS_AI_MODELS/{spec['category']}/{safe_slug(spec['repo_id'])}",
            "active": active_model_id in (spec["model_id"], spec["repo_id"]),
            "capabilities": spec["capabilities"],
            "notes": spec["notes"],
        })

    return {
        "ok": True,
        "mounted": mounted,
        "warehouse_root": str(base),
        "gpu": gpu_name,
        "vram_gb": vram_gb,
        "gpu_profile": gpu_prof,
        "free_gb": space["free_gb"],
        "total_gb": space["total_gb"],
        "models": items,
    }


def resolve_qwen38_local_stage_or_cache(
    variant_key: str,
    drive_models_root: str | Path = "/content/drive/MyDrive/JARVIS_MODELS",
    local_stage_root: str | Path = "/content/JARVIS_MODELS",
) -> dict[str, Any]:
    """Deleguje staging Qwen3.8-27B (MyDrive/JARVIS_MODELS/Qwen3.8-27B/ -> /content/JARVIS_MODELS/Qwen3.8-27B/) bez serwowania z Drive FUSE."""
    import importlib.util

    cache_mod_path = Path(__file__).with_name("qwen_drive_cache.py")
    spec = importlib.util.spec_from_file_location("qwen_drive_cache", str(cache_mod_path))
    if spec is None or spec.loader is None:
        return {"ok": False, "error": "Brak modułu qwen_drive_cache.py"}
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.stage_model_to_local_disk(variant_key, drive_models_root, local_stage_root)


if __name__ == "__main__":
    print(json.dumps(summarize_warehouse_for_api(DEFAULT_WAREHOUSE_ROOT), indent=2, ensure_ascii=False))
