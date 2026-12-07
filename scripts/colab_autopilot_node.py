#!/usr/bin/env python3
"""
JARVIS Colab Autopilot Node (Tier 2 — Zero-Touch Google Colab GPU)

Jednoplikowy skrypt startowy dla Google Colab:
  1. Wykrywa GPU oraz VRAM przez `nvidia-smi` i dobiera najmocniejszy model SOTA pod dany VRAM.
  2. Uruchamia lokalny serwer inferencji (Ollama na :11434 lub już działający serwer OpenAI/vLLM na :8000).
  3. Podnosi tunel Tailscale (gdy podano `TS_AUTHKEY`) ORAZ/LUB szybki tunel Cloudflare (`cloudflared`).
  4. Wysyła cykliczny heartbeat (`colab_heartbeat.json` z aktualnym URL i znacznikiem `last_seen`) co 25 s
     do Google Drive, opcjonalnego webhooka HTTP lub GitHub Gist, aby JARVIS wykrywał GPU bez ręcznego kopiowania URL.

Bezpieczeństwo: brak zahardcodowanych sekretów; wszystkie tokeny pobierane wyłącznie ze zmiennych środowiskowych
lub Colab userdata (`COLAB_HEARTBEAT_WEBHOOK_URL`, `TS_AUTHKEY`, `GITHUB_TOKEN`, `COLAB_GIST_ID`).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional, Tuple


CLOUDFLARE_RE = re.compile(r"(https://[a-zA-Z0-9-]+\.trycloudflare\.com)")
HEARTBEAT_INTERVAL_SEC = int(os.environ.get("JARVIS_HEARTBEAT_INTERVAL_SEC", "25"))
DRIVE_HEARTBEAT_DEFAULT = "/content/drive/MyDrive/jarvis/colab_heartbeat.json"
DRIVE_HEARTBEAT_JARVIS = "/content/drive/MyDrive/Jarvis/colab_heartbeat.json"
LOCAL_RUNTIME_HEARTBEAT = os.path.join(os.getcwd(), "colab_heartbeat.json")

_running = True
_child_procs: list[subprocess.Popen[Any]] = []
_last_payload: Dict[str, Any] = {}


def _detect_gpu() -> Tuple[str, float]:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        ).strip()
        if out:
            line = out.splitlines()[0]
            parts = [p.strip() for p in line.split(",")]
            gpu_name = parts[0] if parts else "Colab GPU"
            vram_mb = float(parts[1]) if len(parts) > 1 else 0.0
            return gpu_name, round(vram_mb / 1024.0, 1)
    except Exception:
        pass
    return "CPU", 0.0


def _pick_sota_model(vram_gb: float) -> str:
    override = os.environ.get("JARVIS_COLAB_MODEL", "").strip()
    if override:
        return override
    if vram_gb >= 38.0:
        return "qwen2.5-coder:32b"
    if vram_gb >= 21.0:
        return "qwen2.5:32b-instruct-q4_K_M"
    if vram_gb >= 14.0:
        return "qwen2.5-coder:14b"
    return "qwen2.5:7b"


def _http_ok(url: str, timeout: float = 2.0) -> bool:
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def _ensure_ollama_server(model: str) -> int:
    port = int(os.environ.get("JARVIS_LOCAL_LLM_PORT", "11434"))
    if _http_ok(f"http://127.0.0.1:{port}/api/tags"):
        return port
    if _http_ok("http://127.0.0.1:8000/v1/models"):
        return 8000

    if not shutil.which("ollama"):
        subprocess.run(
            ["bash", "-lc", "curl -fsSL https://ollama.com/install.sh | sh"],
            check=False,
        )

    if shutil.which("ollama"):
        env = os.environ.copy()
        env["OLLAMA_HOST"] = f"127.0.0.1:{port}"
        proc = subprocess.Popen(
            ["ollama", "serve"],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        _child_procs.append(proc)
        for _ in range(30):
            if _http_ok(f"http://127.0.0.1:{port}/api/tags"):
                break
            time.sleep(1.0)
        subprocess.run(["ollama", "pull", model], check=False)
        return port

    raise RuntimeError("Nie udało się uruchomić lokalnego serwera modelu (Ollama/vLLM).")


def _ensure_cloudflared(local_port: int) -> Tuple[Optional[str], Optional[subprocess.Popen[str]]]:
    if not shutil.which("cloudflared"):
        arch = "amd64"
        url = f"https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-{arch}"
        dest = "/usr/local/bin/cloudflared"
        try:
            urllib.request.urlretrieve(url, dest)
            os.chmod(dest, 0o755)
        except Exception:
            return None, None

    proc = subprocess.Popen(
        ["cloudflared", "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{local_port}"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        start_new_session=True,
    )
    _child_procs.append(proc)

    deadline = time.time() + 30.0
    assert proc.stdout is not None
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            if proc.poll() is not None:
                break
            time.sleep(0.2)
            continue
        match = CLOUDFLARE_RE.search(line)
        if match:
            return match.group(1), proc
    return None, proc


def _ensure_tailscale(local_port: int) -> Optional[str]:
    auth_key = os.environ.get("TS_AUTHKEY", "").strip()
    if not auth_key:
        return None
    if not shutil.which("tailscale"):
        subprocess.run(["bash", "-lc", "curl -fsSL https://tailscale.com/install.sh | sh"], check=False)
    if shutil.which("tailscaled") and not _http_ok("http://127.0.0.1:41112"):
        proc = subprocess.Popen(["tailscaled", "--tun=userspace-networking"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        _child_procs.append(proc)
        time.sleep(2.0)
    subprocess.run(["tailscale", "up", f"--authkey={auth_key}", "--hostname=jarvis-colab-gpu"], check=False)
    try:
        ip = subprocess.check_output(["tailscale", "ip", "-4"], text=True, timeout=5).strip().splitlines()[0]
        if ip:
            return f"http://{ip}:{local_port}"
    except Exception:
        pass
    return None


def _atomic_write_json(path_str: str, payload: Dict[str, Any]) -> None:
    target = Path(path_str)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".hb-", suffix=".tmp", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _publish_heartbeat(payload: Dict[str, Any]) -> None:
    explicit_hb = (
        os.environ.get("COLAB_HEARTBEAT_PATH", "").strip()
        or os.environ.get("DRIVE_HEARTBEAT_PATH", "").strip()
    )
    drive_root = Path("/content/drive/MyDrive")
    targets = [LOCAL_RUNTIME_HEARTBEAT]
    if explicit_hb and explicit_hb not in targets:
        targets.append(explicit_hb)
    if drive_root.exists():
        for drive_target in (DRIVE_HEARTBEAT_JARVIS, DRIVE_HEARTBEAT_DEFAULT):
            if drive_target == DRIVE_HEARTBEAT_DEFAULT and not (drive_root / "jarvis").exists():
                continue
            if drive_target not in targets:
                targets.append(drive_target)

    for dest in targets:
        try:
            _atomic_write_json(dest, payload)
        except Exception:
            pass

    webhook = os.environ.get("COLAB_HEARTBEAT_WEBHOOK_URL", "").strip()
    if webhook:
        try:
            data = json.dumps(payload).encode("utf-8")
            req = urllib.request.Request(
                webhook,
                data=data,
                method=os.environ.get("COLAB_HEARTBEAT_WEBHOOK_METHOD", "PUT"),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=5):
                pass
        except Exception:
            pass

    gist_id = os.environ.get("COLAB_GIST_ID", "").strip()
    gh_tok = os.environ.get("GITHUB_TOKEN", "").strip()
    if gist_id and gh_tok:
        try:
            body = json.dumps({
                "files": {"colab_heartbeat.json": {"content": json.dumps(payload, indent=2)}},
            }).encode("utf-8")
            req = urllib.request.Request(
                f"https://api.github.com/gists/{gist_id}",
                data=body,
                method="PATCH",
                headers={
                    "Accept": "application/vnd.github+json",
                    "Authorization": f"Bearer {gh_tok}",
                    "Content-Type": "application/json",
                },
            )
            with urllib.request.urlopen(req, timeout=5):
                pass
        except Exception:
            pass


def _shutdown_handler(_signum: int, _frame: Any) -> None:
    global _running
    _running = False
    if _last_payload:
        sleeping = {**_last_payload, "status": "SLEEPING", "last_seen": int(time.time())}
        _publish_heartbeat(sleeping)
    for proc in _child_procs:
        try:
            if proc.poll() is None:
                proc.terminate()
        except Exception:
            pass


def main() -> int:
    global _last_payload
    signal.signal(signal.SIGINT, _shutdown_handler)
    signal.signal(signal.SIGTERM, _shutdown_handler)

    gpu_name, vram_gb = _detect_gpu()
    model = _pick_sota_model(vram_gb)
    print(f"[JARVIS-COLAB] Wykryto GPU: {gpu_name} ({vram_gb} GB VRAM) · Model: {model}", flush=True)

    port = _ensure_ollama_server(model)
    tailscale_url = _ensure_tailscale(port)
    tunnel_url, _cf_proc = _ensure_cloudflared(port)
    print(
        f"[JARVIS-COLAB] Gotowy! Tunnel={tunnel_url or 'brak'} | Tailscale={tailscale_url or 'brak'}",
        flush=True,
    )

    while _running:
        now_sec = int(time.time())
        _last_payload = {
            "tunnel_url": tunnel_url or "",
            "tailscale_url": tailscale_url or "",
            "model": model,
            "gpu": gpu_name,
            "vram_gb": vram_gb,
            "last_seen": now_sec,
            "last_seen_iso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now_sec)),
            "status": "READY" if (tunnel_url or tailscale_url) else "LOCAL_ONLY",
        }
        _publish_heartbeat(_last_payload)
        time.sleep(HEARTBEAT_INTERVAL_SEC)

    return 0


if __name__ == "__main__":
    sys.exit(main())
