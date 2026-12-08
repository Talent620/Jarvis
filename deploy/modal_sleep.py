"""JARVIS Nocny Sen (Sleep-Time Compute) — lekki Modal Cron (CPU-only, zero kosztu GPU).

Uruchamiany codziennie o 03:00 UTC:
- pobiera zsynchronizowany stan (opcjonalnie z proxy /sync) lub przyjmuje payload przez endpoint,
- konsoliduje `open_loops` i `user_lessons`,
- przygotowuje max 30-sekundowy poranny briefing głosowy TYLKO jeśli są realnie pilne sprawy.

Deploy:
    modal deploy deploy/modal_sleep.py
"""

from __future__ import annotations

import datetime as dt
import hmac
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

import modal

APP_NAME = "jarvis-sleep"
app = modal.App(APP_NAME)
image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]>=0.115.0")

OPEN_LOOP_RE = re.compile(
    r"(musz[ęe]|obieca[łl]em|obieca[łl]am|pami[ęe]taj[, ]+[żz]eby|wy[śs]l[ęe]|oddzwoni[ęe]|wr[óo][ćc]my do)\s+(.{6,140})",
    re.IGNORECASE,
)
CLOSE_LOOP_RE = re.compile(r"(za[łl]atwione|zrobione|wys[łl]a[łl]em|wys[łl]ane|oddzwoni[łl]em)", re.IGNORECASE)
HIGH_PRIO_RE = re.compile(r"(pilne|natychmiast|dzisiaj|dzi[śs]|jutro|faktur|umow|klient|termin)", re.IGNORECASE)


def sleep_consolidate_payload(data: dict[str, Any], now_ms: int | None = None) -> dict[str, Any]:
    """Pure nocturnal consolidation matching src/lib/sleepCompute.ts and proxy/lib/cron.js."""
    now_ms = now_ms if now_ms is not None else int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)
    date_label = dt.datetime.fromtimestamp(now_ms / 1000, tz=dt.timezone.utc).strftime("%Y-%m-%d")
    messages = data.get("recentMessages") or []

    loops: dict[str, dict[str, Any]] = {}
    for item in data.get("open_loops") or []:
        topic = str(item.get("topic") or "").strip()
        if topic:
            loops[topic.lower()[:64]] = dict(item)

    for m in messages:
        if not isinstance(m, dict) or m.get("role") != "user":
            continue
        content = str(m.get("content") or "")
        if CLOSE_LOOP_RE.search(content):
            words = [w for w in re.split(r"\W+", content.lower()) if len(w) >= 4]
            for loop in loops.values():
                if loop.get("status") == "open" and any(w in str(loop.get("topic", "")).lower() for w in words):
                    loop["status"] = "closed"
                    loop["updatedAt"] = now_ms
        match = OPEN_LOOP_RE.search(content)
        if match:
            topic = re.split(r"[.!?\n]", match.group(2))[0].strip()[:60]
            if len(topic) >= 5 and topic.lower() not in loops:
                loops[topic.lower()] = {
                    "id": f"loop_{now_ms}_{len(loops)}",
                    "topic": topic,
                    "promise": f"{match.group(1).strip()} {topic}",
                    "priority": "high" if HIGH_PRIO_RE.search(content) else "medium",
                    "status": "open",
                    "createdAt": now_ms,
                    "updatedAt": now_ms,
                }

    open_loops = list(loops.values())[:40]
    urgent_items = [l["topic"] for l in open_loops if l.get("status") == "open" and l.get("priority") == "high"]
    urgent = len(urgent_items) > 0
    spoken = (
        f"Dzień dobry, masz {len(urgent_items)} pilne sprawy na dziś. Najważniejsze to {', '.join(urgent_items[:3])}. Od czego zaczynamy?"
        if urgent
        else None
    )
    return {
        "date": date_label,
        "consolidatedAt": now_ms,
        "open_loops": open_loops,
        "urgent": urgent,
        "spokenBriefing": spoken,
    }


def _verify_google_access_token(bearer_token: str) -> dict[str, Any] | None:
    """Verify Google OAuth access_token with Google's tokeninfo / userinfo endpoints."""
    tok = (bearer_token or "").strip()
    if not tok or len(tok) < 12 or any(ch.isspace() for ch in tok):
        return None

    info: dict[str, Any] | None = None
    ti_url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({"access_token": tok})
    try:
        with urllib.request.urlopen(urllib.request.Request(ti_url), timeout=8) as resp:
            if resp.status == 200:
                info = json.loads(resp.read().decode("utf-8"))
    except Exception:
        info = None

    if not info or not info.get("email"):
        try:
            ui_req = urllib.request.Request(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {tok}"},
            )
            with urllib.request.urlopen(ui_req, timeout=8) as resp:
                if resp.status == 200:
                    ui = json.loads(resp.read().decode("utf-8"))
                    info = {**(info or {}), **ui}
        except Exception:
            if not info:
                return None

    return info


def _is_owner_verified(info: dict[str, Any] | None, owner_emails_raw: str) -> bool:
    if not info:
        return False
    verified_flag = info.get("email_verified")
    if str(verified_flag).strip().lower() != "true" and verified_flag is not True:
        return False
    token_email = str(info.get("email") or "").strip().lower()
    if not token_email or "@" not in token_email:
        return False
    allowed = [e.strip().lower() for e in (owner_emails_raw or "").split(",") if e.strip()]
    if not allowed:
        return False
    matched = False
    for expected in allowed:
        if hmac.compare_digest(token_email.encode("utf-8"), expected.encode("utf-8")):
            matched = True
    return matched


@app.function(image=image, schedule=modal.Cron("0 3 * * *"), scaledown_window=60, timeout=120)
def nightly_sleep_cron() -> dict[str, Any]:
    """Scheduled 03:00 UTC health/consolidation heartbeat."""
    return sleep_consolidate_payload({})


@app.function(
    image=image,
    secrets=[modal.Secret.from_name("jarvis-vllm")],
    scaledown_window=60,
    timeout=30,
)
@modal.asgi_app()
def sync_web():
    from fastapi import FastAPI, Header, HTTPException
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse

    api = FastAPI(title="JARVIS Google Key Sync (CPU)")
    api.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @api.get("/health")
    async def health():
        return {"ok": True, "service": "jarvis-google-sync"}

    async def _handle_google_sync(authorization: str | None = None):
        raw_auth = (authorization or "").strip()
        if not raw_auth.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Missing Google OAuth Bearer token")
        access_token = raw_auth[7:].strip()
        info = _verify_google_access_token(access_token)
        if not info:
            raise HTTPException(status_code=401, detail="Invalid or expired Google OAuth token")

        owner_emails = (os.environ.get("GOOGLE_OWNER_EMAIL") or "").strip()
        if not _is_owner_verified(info, owner_emails):
            raise HTTPException(status_code=403, detail="Google account not authorized for this workspace")

        vllm_key = (os.environ.get("VLLM_API_KEY") or "").strip()
        if not vllm_key:
            raise HTTPException(status_code=500, detail="Modal secret jarvis-vllm missing VLLM_API_KEY")

        keys: dict[str, str] = {"modal": vllm_key}
        for env_name, key_id in (
            ("GEMINI_API_KEYS", "gemini"),
            ("GEMINI_API_KEY", "gemini"),
            ("XAI_API_KEY", "xai"),
            ("ANTHROPIC_API_KEY", "anthropic"),
            ("OPENROUTER_API_KEY", "openrouter"),
            ("GROQ_API_KEY", "groq"),
            ("CEREBRAS_API_KEY", "cerebras"),
            ("MISTRAL_API_KEY", "mistral"),
            ("NVIDIA_API_KEY", "nvidia"),
            ("TOGETHER_API_KEY", "together"),
            ("GITHUB_MODELS_TOKEN", "github"),
            ("KAGGLE_API_TOKEN", "kaggle"),
            ("KAGGLE_KEY", "kaggle"),
            ("KAGGLE_USERNAME", "kaggleUsername"),
        ):
            val = (os.environ.get(env_name) or "").strip()
            if val and key_id not in keys:
                keys[key_id] = val.replace("\\n", "\n")

        modal_url = (
            os.environ.get("MODAL_BRAIN_URL") or "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1"
        ).strip()
        modal_voice_url = (
            os.environ.get("MODAL_VOICE_URL") or "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run"
        ).strip()
        quota_project = (os.environ.get("GOOGLE_QUOTA_PROJECT") or "quantum-flow-497601-p7").strip()

        payload: dict[str, Any] = {
            "ok": True,
            "quotaProject": quota_project,
            "modalUrl": modal_url,
            "modalVoiceUrl": modal_voice_url,
            "modalModel": (os.environ.get("MODAL_BRAIN_MODEL") or "Qwen/Qwen2.5-72B-Instruct-AWQ").strip(),
            "keys": keys,
        }
        return JSONResponse(content=payload, headers={"Cache-Control": "no-store"})

    @api.get("/v1/google-sync")
    async def google_sync_get(authorization: str | None = Header(default=None)):
        return await _handle_google_sync(authorization)

    @api.post("/v1/google-sync")
    async def google_sync_post(authorization: str | None = Header(default=None)):
        return await _handle_google_sync(authorization)

    return api
