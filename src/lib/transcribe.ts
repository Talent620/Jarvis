import { primaryKey } from "./keys";
import { fetchTimeout } from "./http";
import { store } from "./store";
import { transcribeLocal, localSttUsable } from "./localWhisper";
import { isColabVoiceAsrReady, transcribeWithColabWhisper } from "./colabVoice";
import { normalizeModalVoiceUrl, transcribeModalStt } from "./modalVoice";

// Transkrypcja audio: 1) szybki Whisper na podłączonym Google Colab GPU (0 zł, bez klucza Groq),
// 2) Modal Voice Whisper large-v3-turbo (stały URL, scale-to-zero, bez klucza Groq),
// 3) on-device Whisper (Transformers.js) jeśli włączone localStt,
// 4) Groq Whisper (whisper-large-v3-turbo) — darmowy tier.

// Mapowanie kodu języka (pl) → nazwa oczekiwana przez Whisper (polish).
const WHISPER_LANG: Record<string, string> = { pl: "polish", en: "english", de: "german", es: "spanish", fr: "french", uk: "ukrainian", ru: "russian" };

export async function transcribeAudio(blob: Blob, lang = "pl"): Promise<{ text: string } | { error: string }> {
  // 0) Podłączony Google Colab GPU Whisper (najszybszy, 0 zł, bez dodatkowych kluczy)
  if (isColabVoiceAsrReady()) {
    const colab = await transcribeWithColabWhisper(blob, lang);
    if (colab && colab.text) return { text: colab.text };
  }

  // 0.5) Modal Voice Whisper large-v3-turbo (stały URL bez klikania Colaba)
  if (normalizeModalVoiceUrl(store.settings.modalVoiceUrl || "")) {
    try {
      const mv = await transcribeModalStt(blob, { language: lang.slice(0, 2) || "pl" });
      if (mv && mv.text) return { text: mv.text };
    } catch {
      /* fallback do on-device / Groq poniżej */
    }
  }

  // 1) On-device (opcja): prywatnie, bez klucza/limitu.
  if (store.settings.localStt && localSttUsable()) {
    const local = await transcribeLocal(blob, WHISPER_LANG[lang.slice(0, 2)] || "polish");
    if (local && local.trim()) return { text: local.trim() };
    // null/puste → fallback do chmury poniżej
  }

  const { resolveService, reportOutcome } = await import("./autocore/gateway");
  const svc = resolveService("stt");
  const key = svc.provider === "groq" ? svc.apiKey : primaryKey("groq");
  if (!key) {
    return {
      error: store.settings.localStt
        ? "Transkrypcja on-device niedostępna (brak WebGPU/sieci przy pierwszym pobraniu), a brak klucza Groq jako zapasu — dodaj klucz Groq w ⚙ → AI."
        : "Transkrypcja używa Groq (darmowy) — dodaj klucz Groq w ⚙ → AI.",
    };
  }
  if (svc.provider === "groq" && !svc.allowed && svc.reason) {
    return { error: svc.reason };
  }
  const t0 = Date.now();
  try {
    const form = new FormData();
    form.append("file", blob, "nagranie.webm");
    form.append("model", "whisper-large-v3-turbo");
    form.append("language", lang);
    form.append("response_format", "json");
    const res = await fetchTimeout("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
    }, 60000);
    const d = await res.json().catch(() => null);
    if (!res.ok || !d) {
      const msg = d?.error?.message || `Błąd transkrypcji (${res.status}).`;
      reportOutcome("groq", "whisper-large-v3-turbo", key, false, { error: Object.assign(new Error(msg), { status: res.status }) });
      return { error: msg };
    }
    const estSec = Math.max(10, Math.round((blob.size || 0) / 4000));
    reportOutcome("groq", "whisper-large-v3-turbo", key, true, { latencyMs: Date.now() - t0, units: estSec });
    return { text: (d.text || "").trim() };
  } catch (e) {
    reportOutcome("groq", "whisper-large-v3-turbo", key, false, { error: e });
    return { error: `Błąd połączenia: ${e instanceof Error ? e.message : e}` };
  }
}

export const transcribeSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof (window as any).MediaRecorder !== "undefined";
