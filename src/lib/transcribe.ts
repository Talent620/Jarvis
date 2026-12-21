import { isMainVaultHandle, primaryKey } from "./keys";
import { desktop } from "./desktop";
import { fetchTimeout } from "./http";
import { store } from "./store";
import { transcribeLocal, localSttUsable, decodeTo16kMono } from "./localWhisper";
import { isColabVoiceAsrReady, transcribeWithColabWhisper } from "./colabVoice";
import { normalizeModalVoiceUrl, transcribeModalStt } from "./modalVoice";
import { bridgeJsonPost, shouldUseElectronMainBridge } from "./providers/electronBridge";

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

function arrayBufferToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    let s = "";
    for (let j = 0; j < sub.length; j++) s += String.fromCharCode(sub[j]);
    parts.push(s);
  }
  return btoa(parts.join(""));
}

/** Pure (ES2019): koduje próbki mono Float32 [-1..1] do 16-bitowego RIFF/WAVE base64 dla NVIDIA Omni Audio. */
export function encodeFloat32ToWavBase64(samples: Float32Array, sampleRate = 16000): string {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeAscii = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  let pos = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(pos, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
    pos += 2;
  }
  return arrayBufferToBase64(new Uint8Array(buf));
}

async function transcribeWithNvidiaOmniAudio(blob: Blob, lang = "pl"): Promise<string | null> {
  const nvKey = primaryKey("nvidia");
  if (!nvKey || !blob || blob.size < 256) return null;
  try {
    const pcm = await decodeTo16kMono(blob);
    if (!pcm || pcm.length < 1600) return null;
    const wavB64 = encodeFloat32ToWavBase64(pcm, 16000);
    const url = "https://integrate.api.nvidia.com/v1/chat/completions";
    const langName = lang.slice(0, 2) === "pl" ? "polskim" : lang;
    const payload = JSON.stringify({
      model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
      max_tokens: 180,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Przepisz dokładnie na tekst wypowiedź głosową w języku ${langName}. Zwróć WYŁĄCZNIE sam przepisany tekst bez komentarzy i cudzysłowów. Jeśli na nagraniu jest cisza lub szum bez słów, zwróć pusty ciąg.`,
            },
            {
              type: "input_audio",
              input_audio: { data: wavB64, format: "wav" },
            },
          ],
        },
      ],
    });
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${nvKey}`,
    };
    if (shouldUseElectronMainBridge(url, nvKey, store.settings.proxyUrl)) {
      const bHeaders: Record<string, string> = isMainVaultHandle(nvKey)
        ? { "Content-Type": "application/json" }
        : headers;
      const bRes = await bridgeJsonPost({
        url,
        apiKey: nvKey,
        headers: bHeaders,
        body: payload,
        timeoutMs: 25_000,
      });
      if (!bRes.ok || !bRes.json) return null;
      const content = bRes.json?.choices?.[0]?.message?.content;
      return typeof content === "string" ? content.trim() : null;
    }
    const res = await fetchTimeout(url, { method: "POST", headers, body: payload }, 25_000);
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) return null;
    const content = json?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content.trim() : null;
  } catch {
    return null;
  }
}

async function transcribeWithGeminiAudio(blob: Blob, lang = "pl"): Promise<string | null> {
  const geminiKey = primaryKey("gemini");
  if (!geminiKey || !blob || blob.size < 256) return null;
  try {
    const data = await blobToBase64(blob);
    if (!data) return null;
    const rawMime = (blob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
    const langName = lang.slice(0, 2) === "pl" ? "polskim" : lang;
    const baseUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
    const payloadStr = JSON.stringify({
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
    });
    if (shouldUseElectronMainBridge(baseUrl, geminiKey, store.settings.proxyUrl)) {
      const bHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (!isMainVaultHandle(geminiKey)) {
        bHeaders["x-goog-api-key"] = geminiKey;
      }
      const bRes = await bridgeJsonPost({
        url: baseUrl,
        apiKey: geminiKey,
        headers: bHeaders,
        body: payloadStr,
        timeoutMs: 25_000,
      });
      if (!bRes.ok || !bRes.json) return null;
      const parts = bRes.json?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts)
        ? parts.map((p: { text?: string }) => p?.text || "").join(" ").trim()
        : "";
      return text || "";
    }
    const res = await fetchTimeout(
      `${baseUrl}?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payloadStr,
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
  if (onDeviceOnly) {
    return { error: "Tryb tylko lokalny (on-device) aktywny — brak działającego lokalnego Whispera." };
  }

  const { resolveService, reportOutcome } = await import("./autocore/gateway");
  const svc = resolveService("stt");
  const key = svc.provider === "groq" ? svc.apiKey : primaryKey("groq");
  if (!key) {
    // 2) Darmowy fallback NVIDIA Omni Audio (gdy jest klucz NVIDIA w sejfie/env) + Gemini Audio STT
    const nvText = await transcribeWithNvidiaOmniAudio(blob, lang);
    if (nvText !== null) return { text: nvText };
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
    return {
      error: store.settings.localStt
        ? "Transkrypcja on-device niedostępna (brak WebGPU/sieci przy pierwszym pobraniu), a brak klucza Groq/NVIDIA/Gemini jako zapasu — dodaj klucz w ⚙ → Mózg."
        : "Transkrypcja używa Google Colab, NVIDIA Omni, Gemini lub Groq — dodaj klucz NVIDIA/Gemini/Groq lub połącz Colab w ⚙ → Mózg.",
    };
  }
  if (svc.provider === "groq" && !svc.allowed && svc.reason) {
    const nvText = await transcribeWithNvidiaOmniAudio(blob, lang);
    if (nvText !== null) return { text: nvText };
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
    return { error: svc.reason };
  }
  const t0 = Date.now();
  try {
    const groqUrl = "https://api.groq.com/openai/v1/audio/transcriptions";
    const desk = desktop();
    const useBridge = Boolean(desk?.cloudLlmRequest) && !store.settings.proxyUrl?.trim();
    let ok = false;
    let status = 0;
    let d: any = null;
    if (useBridge) {
      const base64 = await blobToBase64(blob);
      const bRes = await desk!.cloudLlmRequest!({
        url: groqUrl,
        method: "POST",
        vaultHandle: isMainVaultHandle(key) ? key : undefined,
        headers: isMainVaultHandle(key) ? {} : { authorization: `Bearer ${key}` },
        multipartAudio: {
          base64,
          filename: "nagranie.webm",
          mimeType: (blob.type || "audio/webm").split(";")[0].trim() || "audio/webm",
          fields: {
            model: "whisper-large-v3-turbo",
            language: lang,
            response_format: "json",
          },
        },
        timeoutMs: 60000,
      });
      ok = Boolean(bRes.ok);
      status = Number(bRes.status || 0);
      if (bRes.bodyText) {
        try { d = JSON.parse(bRes.bodyText); } catch { d = null; }
      }
    } else {
      const form = new FormData();
      form.append("file", blob, "nagranie.webm");
      form.append("model", "whisper-large-v3-turbo");
      form.append("language", lang);
      form.append("response_format", "json");
      const res = await fetchTimeout(groqUrl, {
        method: "POST",
        headers: { authorization: `Bearer ${key}` },
        body: form,
      }, 60000);
      ok = res.ok;
      status = res.status;
      d = await res.json().catch(() => null);
    }
    if (!ok || !d) {
      const msg = d?.error?.message || `Błąd transkrypcji (${status}).`;
      reportOutcome("groq", "whisper-large-v3-turbo", key, false, { error: Object.assign(new Error(msg), { status }) });
      const nvText = await transcribeWithNvidiaOmniAudio(blob, lang);
      if (nvText !== null) return { text: nvText };
      const gemText = await transcribeWithGeminiAudio(blob, lang);
      if (gemText !== null) return { text: gemText };
      return { error: msg };
    }
    const estSec = Math.max(10, Math.round((blob.size || 0) / 4000));
    reportOutcome("groq", "whisper-large-v3-turbo", key, true, { latencyMs: Date.now() - t0, units: estSec });
    return { text: (d.text || "").trim() };
  } catch (e) {
    reportOutcome("groq", "whisper-large-v3-turbo", key, false, { error: e });
    const nvText = await transcribeWithNvidiaOmniAudio(blob, lang);
    if (nvText !== null) return { text: nvText };
    const gemText = await transcribeWithGeminiAudio(blob, lang);
    if (gemText !== null) return { text: gemText };
    return { error: `Błąd połączenia: ${e instanceof Error ? e.message : e}` };
  }
}

export const transcribeSupported = (): boolean =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof (window as any).MediaRecorder !== "undefined";
