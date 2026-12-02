"""JARVIS Modal Voice — low-latency Polish streaming STT + TTS microservice with barge-in.

Verified models:
  - STT: faster-whisper "large-v3-turbo" (based on openai/whisper-large-v3-turbo, native Polish + VAD)
  - TTS: ResembleAI/chatterbox (Chatterbox Multilingual, language_id="pl") with configurable engine
         override (MODAL_TTS_MODEL / MODAL_TTS_ENGINE, e.g. chatterbox or agnostic/Qwen3-TTS-Polish)

Deploy (no region pinning, memory snapshots enabled, scaledown_window=60):
    modal deploy deploy/modal_voice.py

Endpoints (Bearer VLLM_API_KEY from secret 'jarvis-vllm'):
  - GET  /health
  - POST /v1/stt      (multipart 'file' or raw audio bytes, ?language=pl) -> {text, language, latency_ms}
  - POST /v1/tts      ({text, language: "pl", exaggeration: 0.45})        -> streaming audio/wav
  - WS   /v1/duplex   (binary PCM/webm frames + JSON {"type":"barge_in"} cancellation)
"""

import asyncio
import hmac
import io
import os
import tempfile
import time
import wave

import modal

APP_NAME = "jarvis-voice"
GPU_SPEC = os.environ.get("MODAL_VOICE_GPU", "L4")
STT_MODEL_ID = os.environ.get("MODAL_STT_MODEL", "large-v3-turbo")
# auto = ultraszybki Edge Neural PL (Marek/Zofia ~200 ms, z prozodię rate/pitch) + Chatterbox emocjonalny GPU na żądanie/fallback
TTS_ENGINE = os.environ.get("MODAL_TTS_ENGINE", "auto").strip().lower()
DEFAULT_EDGE_VOICE = os.environ.get("MODAL_EDGE_VOICE", "pl-PL-MarekNeural").strip()
SCALEDOWN_WINDOW_SECONDS = int(os.environ.get("MODAL_SCALEDOWN_SECONDS", "60"))
TIMEOUT_SECONDS = 600
MAX_AUDIO_BYTES = int(os.environ.get("MODAL_MAX_AUDIO_BYTES", str(25 * 1024 * 1024)))
MAX_TTS_CHARS = int(os.environ.get("MODAL_MAX_TTS_CHARS", "4000"))

_voice_pkgs = [
    "fastapi[standard]>=0.115.0",
    "python-multipart>=0.0.12",
    "faster-whisper>=1.1.0",
    "nvidia-cublas-cu12",
    "nvidia-cudnn-cu12",
    "edge-tts>=6.1.12",
    "numpy>=1.26.0",
    "huggingface_hub[hf_transfer]>=0.28.0",
]
if TTS_ENGINE == "chatterbox":
    _voice_pkgs.append("chatterbox-tts>=0.1.3")

voice_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install(*_voice_pkgs)
    .env(
        {
            "HF_HUB_ENABLE_HF_TRANSFER": "1",
            "LD_LIBRARY_PATH": "/usr/local/lib/python3.12/site-packages/nvidia/cudnn/lib:/usr/local/lib/python3.12/site-packages/nvidia/cublas/lib",
            "MODAL_TTS_ENGINE": TTS_ENGINE,
            "MODAL_STT_MODEL": STT_MODEL_ID,
            "MODAL_EDGE_VOICE": DEFAULT_EDGE_VOICE,
        }
    )
)

hf_cache_vol = modal.Volume.from_name("jarvis-hf-cache", create_if_missing=True)
app = modal.App(APP_NAME)


def _ensure_nvidia_shared_libs() -> None:
    import ctypes
    import glob
    import site

    dirs: list[str] = []
    for base in site.getsitepackages():
        for sub in ("nvidia/cublas/lib", "nvidia/cudnn/lib", "nvidia/cuda_runtime/lib"):
            cand = os.path.join(base, sub)
            if os.path.isdir(cand):
                dirs.append(cand)
    if dirs:
        cur = os.environ.get("LD_LIBRARY_PATH", "")
        os.environ["LD_LIBRARY_PATH"] = ":".join(dirs + ([cur] if cur else []))
        for d in dirs:
            for pattern in ("libcublas.so*", "libcublasLt.so*", "libcudnn*.so*"):
                for so_path in sorted(glob.glob(os.path.join(d, pattern))):
                    try:
                        ctypes.CDLL(so_path, mode=ctypes.RTLD_GLOBAL)
                    except Exception:
                        pass


def _normalize_audio_to_wav16k(raw: bytes) -> tuple[bytes, str]:
    """Konwertuje dowolny format audio (MP3, MP4/AAC z Androida, WebM, OGG, WAV) do 16 kHz mono WAV przez ffmpeg."""
    import subprocess

    try:
        proc = subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", "pipe:0", "-ar", "16000", "-ac", "1", "-f", "wav", "pipe:1"],
            input=raw,
            capture_output=True,
            timeout=30,
            check=False,
        )
        if proc.returncode == 0 and len(proc.stdout) > 44:
            return proc.stdout, ".wav"
    except Exception as exc:
        print(f"[jarvis-voice] ffmpeg normalize warning: {exc}")
    return raw, ".webm"


def _check_auth(auth_header: str | None) -> bool:
    expected = (os.environ.get("VLLM_API_KEY") or "").strip()
    if not expected:
        return False
    raw = (auth_header or "").strip()
    if raw.lower().startswith("bearer "):
        raw = raw[7:].strip()
    if not raw:
        return False
    return hmac.compare_digest(raw.encode("utf-8"), expected.encode("utf-8"))


async def _stream_edge_tts_mp3(
    text: str,
    voice: str = DEFAULT_EDGE_VOICE,
    speed: float = 1.0,
    pitch_hz: int = 0,
):
    import edge_tts

    clamped_speed = max(0.75, min(1.4, float(speed or 1.0)))
    rate_pct = int(round((clamped_speed - 1.0) * 100))
    rate_str = f"{rate_pct:+d}%"
    clamped_pitch = max(-12, min(12, int(round(pitch_hz or 0))))
    pitch_str = f"{clamped_pitch:+d}Hz"
    resolved_voice = voice if voice in ("pl-PL-MarekNeural", "pl-PL-ZofiaNeural") else DEFAULT_EDGE_VOICE
    comm = edge_tts.Communicate(text=text, voice=resolved_voice, rate=rate_str, pitch=pitch_str)
    async for chunk in comm.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            yield chunk["data"]


@app.cls(
    image=voice_image,
    gpu=GPU_SPEC,
    scaledown_window=SCALEDOWN_WINDOW_SECONDS,
    timeout=TIMEOUT_SECONDS,
    secrets=[modal.Secret.from_name("jarvis-vllm")],
    volumes={"/root/.cache/huggingface": hf_cache_vol},
)
@modal.concurrent(max_inputs=8)
class VoiceService:
    @modal.enter()
    def load_models(self):
        from faster_whisper import WhisperModel

        _ensure_nvidia_shared_libs()
        self.stt_device = "cuda"
        try:
            self.stt = WhisperModel(STT_MODEL_ID, device="cuda", compute_type="float16")
        except Exception as exc:
            print(f"[jarvis-voice] Whisper CUDA init warning ({exc}) — switching to CPU int8")
            self.stt_device = "cpu"
            self.stt = WhisperModel("small", device="cpu", compute_type="int8")

        self.tts = None
        if TTS_ENGINE == "chatterbox":
            try:
                from chatterbox.mtl_tts import ChatterboxMultilingualTTS

                self.tts = ChatterboxMultilingualTTS.from_pretrained(device="cuda")
            except Exception as exc:
                print(f"[jarvis-voice] Chatterbox load warning (Edge Neural PL fallback active): {exc}")

    def _transcribe_bytes(self, raw: bytes, language: str = "pl") -> dict:
        from faster_whisper import WhisperModel

        t0 = time.perf_counter()
        pl_prompt = "Naturalna polska rozmowa głosowa z JARVIS-em: zadania, pomysły, technologia, kod, codzienność."
        norm_bytes, ext = _normalize_audio_to_wav16k(raw)
        prompt_arg = pl_prompt if (language or "pl").lower().startswith("pl") else None

        def _run_once(use_vad: bool) -> tuple[str, str]:
            segments, info = self.stt.transcribe(
                tmp.name,
                language=language or "pl",
                vad_filter=use_vad,
                beam_size=1,
                condition_on_previous_text=False,
                initial_prompt=prompt_arg,
            )
            joined = " ".join(seg.text.strip() for seg in segments).strip()
            return joined, getattr(info, "language", language or "pl")

        with tempfile.NamedTemporaryFile(suffix=ext, delete=True) as tmp:
            tmp.write(norm_bytes)
            tmp.flush()
            try:
                text, det_lang = _run_once(use_vad=True)
            except Exception as exc1:
                print(f"[jarvis-voice] Whisper retry without VAD/CUDA ({exc1})")
                try:
                    text, det_lang = _run_once(use_vad=False)
                except Exception as exc2:
                    if getattr(self, "stt_device", "cuda") != "cpu":
                        print(f"[jarvis-voice] Switching Whisper to CPU int8 ({exc2})")
                        self.stt_device = "cpu"
                        self.stt = WhisperModel("small", device="cpu", compute_type="int8")
                        text, det_lang = _run_once(use_vad=False)
                    else:
                        raise
        return {
            "text": text,
            "language": det_lang,
            "latency_ms": int((time.perf_counter() - t0) * 1000),
        }

    def _synthesize_wav_chunks(self, text: str, language: str = "pl", exaggeration: float = 0.45):
        import numpy as np

        if self.tts is None:
            from chatterbox.mtl_tts import ChatterboxMultilingualTTS

            self.tts = ChatterboxMultilingualTTS.from_pretrained(device="cuda")

        # Dzielimy wypowiedź na zdania, by pierwszy pakiet audio ruszył jak najszybciej
        # (niskie opóźnienie + natychmiastowy barge-in po przerwaniu połączenia przez klienta).
        parts = [p.strip() for p in text.replace("!", "!|").replace("?", "?|").replace(". ", ".|").split("|") if p.strip()]
        if not parts:
            parts = [text.strip()]

        sample_rate = int(getattr(self.tts, "sr", 24000))
        pcm_blocks = []
        for sentence in parts:
            wav_tensor = self.tts.generate(
                sentence,
                language_id=(language or "pl")[:2].lower(),
                exaggeration=float(exaggeration),
            )
            arr = wav_tensor.squeeze().detach().cpu().numpy()
            pcm16 = np.clip(arr * 32767.0, -32768, 32767).astype(np.int16)
            pcm_blocks.append(pcm16.tobytes())

        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            for block in pcm_blocks:
                wf.writeframes(block)
        buf.seek(0)
        while True:
            chunk = buf.read(16384)
            if not chunk:
                break
            yield chunk

    @modal.asgi_app()
    def web(self):
        from fastapi import FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
        from fastapi.middleware.cors import CORSMiddleware
        from fastapi.responses import StreamingResponse

        api = FastAPI(title="JARVIS Modal Voice")
        allowed_origins = [o.strip() for o in os.environ.get("MODAL_ALLOWED_ORIGINS", "*").split(",") if o.strip()]
        api.add_middleware(
            CORSMiddleware,
            allow_origins=allowed_origins or ["*"],
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
        )

        @api.get("/health")
        async def health():
            return {
                "ok": True,
                "stt": STT_MODEL_ID,
                "stt_device": getattr(self, "stt_device", "cuda"),
                "tts": TTS_ENGINE,
                "chatterbox_ready": self.tts is not None,
                "edge_tts_ready": True,
                "default_voice": DEFAULT_EDGE_VOICE,
                "gpu": GPU_SPEC,
            }

        async def _handle_stt(request: Request, language: str, authorization: str | None):
            if not _check_auth(authorization):
                raise HTTPException(status_code=401, detail="Invalid or missing VLLM_API_KEY")
            cl = int(request.headers.get("content-length") or 0)
            if cl > MAX_AUDIO_BYTES:
                raise HTTPException(status_code=413, detail="Audio payload exceeds maximum size")
            ct = (request.headers.get("content-type") or "").lower()
            if "multipart/form-data" in ct:
                form = await request.form()
                upload = form.get("file")
                if upload is None:
                    raise HTTPException(status_code=400, detail="Missing 'file' upload")
                form_lang = str(form.get("language") or language or "pl")
                raw = await upload.read(MAX_AUDIO_BYTES + 1)
                language = form_lang
            else:
                raw = await request.body()
            if len(raw) > MAX_AUDIO_BYTES:
                raise HTTPException(status_code=413, detail="Audio payload exceeds maximum size")
            if not raw:
                raise HTTPException(status_code=400, detail="Empty audio payload")
            try:
                return await asyncio.to_thread(self._transcribe_bytes, raw, language)
            except Exception as exc:
                raise HTTPException(status_code=500, detail=f"STT transcription failed: {exc}") from exc

        @api.post("/v1/stt")
        async def stt_endpoint(
            request: Request,
            language: str = "pl",
            authorization: str | None = Header(default=None),
        ):
            return await _handle_stt(request, language, authorization)

        @api.post("/v1/audio/transcriptions")
        async def openai_stt_endpoint(
            request: Request,
            language: str = "pl",
            authorization: str | None = Header(default=None),
        ):
            return await _handle_stt(request, language, authorization)

        async def _handle_tts(request: Request, authorization: str | None):
            if not _check_auth(authorization):
                raise HTTPException(status_code=401, detail="Invalid or missing VLLM_API_KEY")
            body = await request.json()
            text = str(body.get("text") or body.get("input") or "").strip()[:MAX_TTS_CHARS]
            if not text:
                raise HTTPException(status_code=400, detail="Missing 'text'")
            language = str(body.get("language") or "pl")
            voice = str(body.get("voice") or DEFAULT_EDGE_VOICE).strip()
            speed = float(body.get("speed") or 1.0)
            pitch_hz = int(round(float(body.get("pitch_hz") or 0)))
            exaggeration = min(1.0, max(0.0, float(body.get("exaggeration", 0.45))))
            req_engine = str(body.get("engine") or TTS_ENGINE).strip().lower()

            # Tryb ultra-niskiego opóźnienia (Edge Neural PL) lub gdy Chatterbox jest niedostępny:
            use_edge = (
                req_engine == "edge"
                or (req_engine == "auto" and (voice.startswith("pl-PL-") or self.tts is None))
            )
            if use_edge:
                return StreamingResponse(
                    _stream_edge_tts_mp3(text, voice=voice, speed=speed, pitch_hz=pitch_hz),
                    media_type="audio/mpeg",
                )
            return StreamingResponse(
                self._synthesize_wav_chunks(text, language=language, exaggeration=exaggeration),
                media_type="audio/wav",
            )

        @api.post("/v1/tts")
        async def tts_endpoint(
            request: Request,
            authorization: str | None = Header(default=None),
        ):
            return await _handle_tts(request, authorization)

        @api.post("/v1/audio/speech")
        async def openai_tts_endpoint(
            request: Request,
            authorization: str | None = Header(default=None),
        ):
            return await _handle_tts(request, authorization)

        @api.websocket("/v1/duplex")
        async def duplex_ws(ws: WebSocket):
            token = ws.headers.get("authorization") or ws.query_params.get("token")
            if not _check_auth(token):
                await ws.close(code=4401)
                return
            await ws.accept()
            audio_buf = bytearray()
            try:
                while True:
                    msg = await ws.receive()
                    if msg.get("bytes"):
                        if len(audio_buf) + len(msg["bytes"]) > MAX_AUDIO_BYTES:
                            audio_buf.clear()
                            await ws.send_json({"type": "error", "detail": "Audio buffer limit exceeded"})
                            continue
                        audio_buf.extend(msg["bytes"])
                    elif msg.get("text"):
                        import json

                        data = json.loads(msg["text"])
                        kind = data.get("type")
                        if kind == "barge_in":
                            audio_buf.clear()
                            await ws.send_json({"type": "barge_in_ack"})
                        elif kind == "commit" and audio_buf:
                            payload = bytes(audio_buf)
                            audio_buf.clear()
                            res = await asyncio.to_thread(self._transcribe_bytes, payload, data.get("language", "pl"))
                            await ws.send_json({"type": "transcript", **res})
            except WebSocketDisconnect:
                return

        return api

