/**
 * JARVIS Colab Voice — ludzki polski głos neuronowy TTS (/v1/audio/speech) oraz szybki
 * Whisper ASR (/v1/audio/transcriptions) działające na tym samym tunelu Google Colab GPU
 * (0 zł dodatkowych kluczy API, zero ElevenLabs/Groq do rozmowy głosowej).
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { store } from "./store";
import { primaryKey } from "./keys";
import { getColabBaseUrl, getColabStatus, isColabConfigured } from "./colabConnect";

function colabAuthToken(): string {
  const direct = String(store.settings.keys?.modal || "").trim().split(/[\r\n,]+/)[0]?.trim() || "";
  return direct || primaryKey("modal") || "";
}

/** Czy podłączony Google Colab GPU obsługuje naturalny polski głos neuronowy TTS. */
export function isColabVoiceTtsReady(): boolean {
  if (!isColabConfigured()) return false;
  const st = getColabStatus();
  if (st.state === "offline") return false;
  // Zanim pierwszy /health odpowie po starcie aplikacji (state === "disconnected" / "checking"),
  // traktuj skonfigurowany tunel Colab optymistycznie (chyba że /health jawnie zgłosił voiceTts: false).
  return st.voiceTts !== false;
}

/** Czy podłączony Google Colab GPU obsługuje szybkie rozpoznawanie mowy Whisper ASR. */
export function isColabVoiceAsrReady(): boolean {
  if (!isColabConfigured()) return false;
  const st = getColabStatus();
  if (st.state === "offline") return false;
  return st.voiceAsr !== false;
}

/** Syntetyzuj pojedyncze zdanie polskim głosem neuronowym z Google Colab GPU (/v1/audio/speech). */
export async function synthesizeColabTtsChunk(
  text: string,
  opts: { voice?: string; speed?: number; pitchHz?: number; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Blob | null> {
  const clean = String(text || "").trim();
  if (!clean || !isColabConfigured()) return null;
  const base = getColabBaseUrl();
  const token = colabAuthToken();
  if (!base || !token) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 18_000);
  const onOuterAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onOuterAbort, { once: true });

  try {
    const st = getColabStatus();
    const resolvedVoice = opts.voice || store.settings.colabTtsVoice || st.ttsVoice || "pl-PL-MarekNeural";
    const payload: Record<string, unknown> = {
      input: clean,
      voice: resolvedVoice,
      speed: typeof opts.speed === "number" ? opts.speed : store.settings.voiceRate || 1.0,
      response_format: "mp3",
    };
    if (typeof opts.pitchHz === "number" && Number.isFinite(opts.pitchHz) && opts.pitchHz !== 0) {
      payload.pitch_hz = Math.max(-12, Math.min(12, Math.round(opts.pitchHz)));
    }
    const res = await fetch(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Colab-Token": token,
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 128 ? blob : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onOuterAbort);
  }
}

function extFromAudioMime(mime?: string): string {
  const m = String(mime || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "mp4";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("wav")) return "wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  return "webm";
}

/** Transkrybuj nagranie mowy przez faster-whisper na Twoim Google Colab GPU (/v1/audio/transcriptions). */
export async function transcribeWithColabWhisper(
  blob: Blob,
  lang = "pl",
  timeoutMs = 40_000,
): Promise<{ text: string; latencyMs?: number; engine?: string } | null> {
  if (!isColabConfigured() || !blob || blob.size < 256) return null;
  const base = getColabBaseUrl();
  const token = colabAuthToken();
  if (!base || !token) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const ext = extFromAudioMime(blob.type);
    const form = new FormData();
    form.append("file", blob, `nagranie.${ext}`);
    form.append("language", lang.slice(0, 2) || "pl");
    const res = await fetch(`${base}/v1/audio/transcriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Colab-Token": token,
      },
      body: form,
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      text?: string;
      latency_ms?: number;
      engine?: string;
    } | null;
    if (!data || typeof data.text !== "string") return null;
    return {
      text: data.text.trim(),
      latencyMs: typeof data.latency_ms === "number" ? data.latency_ms : undefined,
      engine: data.engine,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
