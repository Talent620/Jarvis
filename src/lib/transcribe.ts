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

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== "undefined") {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(reader.error || new Error("Nie udało się odczytać audio."));
      reader.readAsDataURL(blob);
      return;
    }
    blob
      .arrayBuffer()
      .then((buf) => {
        const bytes = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        resolve(btoa(bin));
      })
      .catch(reject);
  });
}

async function transcribeWithGeminiAudio(blob: Blob, lang = "pl"): Promise<string | null> {
  const geminiKey = primaryKey("gemini");
  if (!geminiKey || !blob || blob.size < 256) return null;
  try {
    const data = await blobToBase64(blob);
    if (!data) return null;
    const rawMime = (blob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
    const langName = lang.slice(0, 2) === "pl" ? "polskim" : lang;
    const res = await fetchTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Przepisz dokładnie na tekst wypowiedź głosową w języku ${langName}. Zwróć WYŁĄCZNIE sam przepisany tekst (bez komentarzy i cudzysłowów). Jeśli na nagraniu jest wyłącznie cisza lub szum bez słów, zwróć pusty ciąg.`,
                },
                { inlineData: { mimeType: rawMime, data } },
              ],
            },
          ],
          generationConfig: { temperature: 0 },
        }),
      },
      25_000,
    );
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) return null;
    const parts = json?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts)
      ? parts.map((p: { text?: string }) => p?.text || "").join(" ").trim()
      : "";
    return text || "";
  } catch {
    return null;
  }
}

export async function transcribeAudio(blob: Blob, lang = "pl"): Promise<{ text: string } | { error: string }> {
  const onDeviceOnly = Boolean(store.settings.onDeviceOnly);

  // 0) Podłączony Google Colab GPU Whisper (najszybszy, 0 zł, bez dodatkowych kluczy)
  if (!onDeviceOnly && isColabVoiceAsrReady()) {
    const colab = await transcribeWithColabWhisper(blob, lang);
    if (colab && typeof colab.text === "string" && colab.text.trim()) {
      return { text: colab.text.trim() };
    }
  }

  // 0.5) Modal Voice Whisper large-v3-turbo (stały URL po sparowaniu klucza Modal lub przy aktywnym dostawcy Modal)
  if (
    !onDeviceOnly &&
    normalizeModalVoiceUrl(store.settings.modalVoiceUrl || "") &&
    (store.settings.keys?.modal?.trim() || store.settings.provider === "modal")
  ) {
    try {
      const mv = await transcribeModalStt(blob, { language: lang.slice(0, 2) || "pl" });
      if (mv && mv.text) return { text: mv.text };
    } catch {
      /* fallback do on-device / Groq / Gemini poniżej */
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
    // 2) Darmowy fallback Gemini Audio STT (gdy użytkownik ma klucz Gemini + np. Colab, bez osobnego klucza Groq!)
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
    return {
      error: store.settings.localStt
        ? "Transkrypcja on-device niedostępna (brak WebGPU/sieci przy pierwszym pobraniu), a brak klucza Groq/Gemini jako zapasu — dodaj klucz w ⚙ → Mózg."
        : "Transkrypcja używa Google Colab, Gemini lub Groq (darmowe) — dodaj klucz Gemini/Groq lub połącz Colab w ⚙ → Mózg.",
    };
  }
  if (svc.provider === "groq" && !svc.allowed && svc.reason) {
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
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
      const gemText = await transcribeWithGeminiAudio(blob, lang);
      if (gemText !== null) return { text: gemText };
      return { error: msg };
    }
    const estSec = Math.max(10, Math.round((blob.size || 0) / 4000));
    reportOutcome("groq", "whisper-large-v3-turbo", key, true, { latencyMs: Date.now() - t0, units: estSec });
    return { text: (d.text || "").trim() };
  } catch (e) {
    reportOutcome("groq", "whisper-large-v3-turbo", key, false, { error: e });
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
    return { error: `Błąd połączenia: ${e instanceof Error ? e.message : e}` };
  }
}

export const transcribeSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof (window as any).MediaRecorder !== "undefined";
