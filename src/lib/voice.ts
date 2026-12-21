import type { Settings } from "../types";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { setLevel } from "./audioLevel";
import { isMainVaultHandle, primaryKey } from "./keys";
import { bridgeJsonPost, shouldUseElectronMainBridge } from "./providers/electronBridge";
import { fetchTimeout } from "./http";
import { WhisperListener } from "./whisperListener";
import { synthLocal, localTtsUsable } from "./localTts";
import { desktop } from "./desktop";
import { logError } from "./errorLog";
import { budgetGate, budgetGateExternal } from "./autocore/budget";
import { keyUsable } from "./autocore/health";
import { reportOutcome, resolveService, resolveVoiceEngine } from "./autocore/gateway";
import {
  getSharedAudioContext,
  isNavigatorOffline,
  registerAndroidAudioUnlock,
  streamingTtsQueue,
  synthesizeElevenLabsChunk,
  synthesizeModalVoiceTtsChunk,
  synthesizeOpenAiTtsChunk,
  unlockAudioContext,
} from "./streamingTts";
import {
  bumpSpeakToken,
  claimSpeakTurn,
  getSpeakToken,
  isSpeaking as getIsSpeaking,
  releaseSpeakTurn,
  resetSpeakingState,
} from "./speakingState";
import { isColabVoiceTtsReady, synthesizeColabTtsChunk } from "./colabVoice";
import { getColabStatus } from "./colabConnect";
import { setSynapticVoiceDucking } from "./omni/synapticSoundscape";

registerAndroidAudioUnlock();

// Natywny silnik mowy Androida (pewniejszy niż Web Speech w WebView).
export interface NativeVoiceInfo { name: string; lang: string; quality?: number; network?: boolean }
interface NativeTtsPlugin {
  speak(o: { text: string; pitch: number; rate: number; lang: string; voice?: string }): Promise<void>;
  listVoices(): Promise<{ voices: NativeVoiceInfo[] }>;
  stop(): Promise<void>;
}
const NativeTTS = registerPlugin<NativeTtsPlugin>("NativeTTS");

/**
 * Oczyść tekst PRZED wypowiedzeniem, żeby TTS nie czytał na głos znaczników i symboli (markdown,
 * emoji, linki, kod) — model czasem je wstawi mimo instrukcji, a czytnik mówiłby wtedy „gwiazdka
 * gwiazdka", literował URL-e itd. Czysta i testowalna. Świadomie BEZ flagi /u i lookbehind/lookahead
 * astralnego — stary WebView (Samsung S9) by się wywalił; emoji zdejmujemy przez pary surogatów.
 */
export function cleanForSpeech(raw: string): string {
  let t = raw || "";
  t = t.replace(/```[\s\S]*?```/g, " "); // bloki kodu — pomiń (nieczytelne na głos)
  t = t.replace(/`([^`]*)`/g, "$1"); // kod inline → sama treść
  t = t.replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1"); // [tekst](url) / ![alt](url) → tekst
  t = t.replace(/https?:\/\/\S+/gi, "link").replace(/\bwww\.\S+/gi, "link"); // URL-e → „link" (nie literujemy)
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, ""); // nagłówki
  t = t.replace(/^\s{0,3}>\s?/gm, ""); // cytaty
  t = t.replace(/^\s{0,3}[-*+]\s+/gm, ""); // punktory
  t = t.replace(/^\s{0,3}\d+[.)]\s+/gm, ""); // listy numerowane
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1"); // pogrubienie/kursywa
  t = t.replace(/__([^_]+)__/g, "$1").replace(/~~([^~]+)~~/g, "$1"); // podkreślenie/przekreślenie
  // Emoji/symbole: astralne (pary surogatów) + zakresy BMP (strzałki, dingbaty, technical, ™, FE0F).
  // Bez flagi /u — stary WebView S9 by się wywalił. Wielokropek (…) i myślnik (—) celowo zostają.
  t = t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "");
  t = t.replace(/[\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF\u2122]/g, ""); // strzałki/symbole/dingbaty/™ (BMP)
  t = t.replace(/\uFE0F/g, "").replace(/\u20E3/g, ""); // selektor wariantu emoji + keycap (osobno — znaki łączące)
  // Nowe linie → naturalne pauzy: linia bez końcowej interpunkcji dostaje kropkę, reszta → spacja.
  t = t.replace(/\s*\n+\s*/g, "\n").replace(/([^.!?…:])\n/g, "$1. ").replace(/\n/g, " ");
  t = t.replace(/\.{3,}/g, "…").replace(/[ \t]{2,}/g, " ").replace(/\s+([.,!?…])/g, "$1");
  return t.trim();
}

/**
 * Ukształtuj tekst pod NATURALNĄ wymowę PO oczyszczeniu (cleanForSpeech). Rozwija skróty i symbole,
 * które silniki TTS literują albo czytają dziwnie (np. „np." → „na przykład", „%" → „procent").
 * Świadomie pomijamy skróty zależne od odmiany (godz./tys./zł), bo zła forma brzmi gorzej niż skrót.
 * Czysta i testowalna — działa na KAŻDYM silniku (systemowym, premium), bez SSML.
 */
const SPEECH_ABBR: [RegExp, string][] = [
  [/\bnp\./gi, "na przykład"],
  [/\bitp\./gi, "i tym podobne"],
  [/\bitd\./gi, "i tak dalej"],
  [/\btzn\./gi, "to znaczy"],
  [/\bm\.in\./gi, "między innymi"],
  [/\bok\./gi, "około"],
  [/\bnr\b/gi, "numer"],
  [/\bul\./gi, "ulica"],
];
export function speechShape(raw: string): string {
  let t = raw || "";
  for (const [re, w] of SPEECH_ABBR) t = t.replace(re, w);
  // Jednostki SI i techniczne pod naturalną polską wymowę (np. 4.7 kΩ, 100 nF, 3.3 V, 24 GB, 120 ms)
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*k(?:Ω|Ohm)(?![a-zA-Z])/gi, "$1 kilooma");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*M(?:Ω|Ohm)(?![a-zA-Z])/g, "$1 megaoma");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*(?:Ω|Ohm)(?![a-zA-Z])/gi, "$1 oma");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*(?:µ|μ|u)F\b/g, "$1 mikrofarada");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*nF\b/g, "$1 nanofarada");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*pF\b/g, "$1 pikofarada");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*mA\b/g, "$1 miliampera");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*mV\b/g, "$1 miliwolta");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*V\b/g, "$1 wolta");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*GHz\b/g, "$1 gigaherca");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*MHz\b/g, "$1 megaherca");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*kHz\b/g, "$1 kiloherca");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*km\/h\b/gi, "$1 kilometrów na godzinę");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*ms\b/g, "$1 milisekund");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*GB\b/g, "$1 gigabajtów");
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*MB\b/g, "$1 megabajtów");
  t = t.replace(/(\d)\s*%/g, "$1 procent").replace(/%/g, " procent"); // procenty
  t = t.replace(/(\d)\s*°\s*C/gi, "$1 stopni"); // temperatura
  t = t.replace(/(\d)\.(\d)/g, "$1,$2"); // polski przecinek dziesiętny (3.3 → 3,3)
  t = t.replace(/\s*≈\s*/g, " około ");
  t = t.replace(/\s*→\s*/g, ", co daje ");
  t = t.replace(/ & /g, " i "); // ampersand
  return t.replace(/\s{2,}/g, " ").trim();
}

/** Lista dostępnych głosów do wyboru w ustawieniach — natywne (Android) albo przeglądarkowe.
 *  Android ma własny silnik (NativeTTS); iOS i web używają Web Speech (WKWebView/przeglądarka). */
export async function listSpeechVoices(): Promise<NativeVoiceInfo[]> {
  if (Capacitor.getPlatform?.() === "android") {
    try {
      const r = await NativeTTS.listVoices();
      const list = (r?.voices || []).filter((v) => v.name);
      if (list.length) return list;
    } catch {
      /* spadnij do Web Speech */
    }
  }
  const voices = cachedVoices.length ? cachedVoices : await loadVoices();
  return voices.map((v) => ({ name: v.name, lang: v.lang }));
}

/** Pure: ocena jakości głosu (im wyżej, tym lepiej). Preferuje wysoką jakość, sieciowy/Google. */
export function voiceQualityScore(v: NativeVoiceInfo): number {
  return (
    (v.quality || 0) +
    (v.network ? 50 : 0) + // głosy sieciowe Google brzmią naturalniej
    (/google/i.test(v.name) ? 30 : 0) +
    (/-x-|local/i.test(v.name) ? 5 : 0)
  );
}

/** Pure: wskaż „najlepszy" polski głos z listy (najwyższa jakość). Zwraca nazwę albo "" gdy brak PL. */
export function bestPlVoiceName(voices: NativeVoiceInfo[]): string {
  const pl = voices.filter((v) => /^pl/i.test(v.lang || ""));
  if (!pl.length) return "";
  return [...pl].sort((a, b) => voiceQualityScore(b) - voiceQualityScore(a))[0].name;
}

export interface VoiceGuardResult { changed: boolean; from: string; to: string; reason: "ok" | "missing" | "none" }
/**
 * Voice Guardian (start aplikacji): sprawdź, czy PRZYPIĘTY głos (voiceName) nadal istnieje
 * w silniku. Jeśli zniknął (aktualizacja systemu, usunięcie pakietu) — wybierz najlepszy
 * polski zamiennik i zapisz go. Czysty wynik (decyzję o zapisie podejmuje caller).
 */
export async function checkPinnedVoice(): Promise<VoiceGuardResult> {
  const { store } = await import("./store");
  const pinned = store.settings.voiceName?.trim();
  if (!pinned) return { changed: false, from: "", to: "", reason: "ok" };
  const voices = await listSpeechVoices();
  if (!voices.length) return { changed: false, from: pinned, to: pinned, reason: "ok" }; // lista pusta — nie ruszaj
  if (voices.some((v) => v.name === pinned)) return { changed: false, from: pinned, to: pinned, reason: "ok" };
  const replacement = bestPlVoiceName(voices);
  return { changed: !!replacement, from: pinned, to: replacement, reason: replacement ? "missing" : "none" };
}

// --- Synteza mowy (TTS) ---

let cachedVoices: SpeechSynthesisVoice[] = [];

export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
  const synth = window.speechSynthesis;
    const got = synth?.getVoices() ?? [];
    if (got.length) {
      cachedVoices = got;
      resolve(got);
      return;
    }
    if (!synth) {
      resolve([]);
      return;
    }
    let settled = false;
    const finish = (v: SpeechSynthesisVoice[]) => {
      if (settled) return;
      settled = true;
      synth.onvoiceschanged = null; // nie zostawiaj wiszącego handlera na globalnym synth
      clearTimeout(timer);
      resolve(v);
    };
    synth.onvoiceschanged = () => {
      cachedVoices = synth.getVoices();
      finish(cachedVoices);
    };
    // Fallback, gdyby zdarzenie nie wystąpiło.
    const timer = setTimeout(() => finish(cachedVoices.length ? cachedVoices : synth.getVoices()), 500);
  });
}

// Heurystyka wyboru najbardziej „JARVIS-owego” głosu: brytyjski, męski.
const JARVIS_HINTS = ["daniel", "george", "ryan", "arthur", "uk english male", "google uk english male"];

function pickVoice(settings: Settings): SpeechSynthesisVoice | undefined {
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis?.getVoices() ?? [];
  if (!voices.length) return undefined;
  if (settings.voiceName) {
    const exact = voices.find((v) => v.name === settings.voiceName);
    if (exact) return exact;
  }
  // Odpowiedzi są PO POLSKU — domyślnie wybierz najlepszy POLSKI głos, by czytał poprawnie
  // (angielski głos mówiący po polsku brzmi fatalnie). Najlepszy głos JARVIS-a = naturalny PL.
  const pl = voices.filter((v) => v.lang.toLowerCase().startsWith("pl"));
  if (pl.length) {
    const PL_PREF = ["zofia", "marek", "krzysztof", "adam", "paulina", "google", "microsoft", "natural"];
    for (const h of PL_PREF) { const v = pl.find((x) => x.name.toLowerCase().includes(h)); if (v) return v; }
    return pl[0];
  }
  // Brak polskiego głosu w systemie → klasyczny głos JARVIS-a (angielski) jako fallback.
  for (const hint of JARVIS_HINTS) {
    const v = voices.find((x) => x.name.toLowerCase().includes(hint));
    if (v) return v;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) || voices[0];
}

let currentAudio: HTMLAudioElement | null = null;
let levelCtx: AudioContext | null = null;
let levelRaf = 0;

/** Krzywa zniekształcenia (waveshaper) — im większy „amount", tym ostrzejszy charkot. Czyste. */
export function makeDistortionCurve(amount: number, n = 8192): Float32Array {
  const curve = new Float32Array(n);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

// Łańcuch „Kapitan Bomba": podbite niskie (klatka piersiowa), ścięte wysokie, mocne zniekształcenie
// (charkot/agresja) + makeup gain. Wraz z niższym playbackRate daje głęboki, brutalny, zniekształcony
// głos — najbliżej kreskówki, jak da się z TTS. Zwraca węzeł wyjściowy do podłączenia dalej.
function kapitanFxChain(ctx: AudioContext, src: AudioNode): AudioNode {
  // 1) Highpass — utnij dudnienie/rumble, żeby zniekształcenie nie zamieniło się w błotnistą breję.
  const highPass = ctx.createBiquadFilter(); highPass.type = "highpass"; highPass.frequency.value = 90;
  // 2) Lowshelf — klatka piersiowa (groźny, niski fundament).
  const lowShelf = ctx.createBiquadFilter(); lowShelf.type = "lowshelf"; lowShelf.frequency.value = 180; lowShelf.gain.value = 8;
  // 3) Drive — napędź waveshaper mocniej, by charkot był SPÓJNY niezależnie od głośności wejścia.
  const drive = ctx.createGain(); drive.gain.value = 1.7;
  const shaper = ctx.createWaveShaper(); (shaper as { curve: Float32Array | null }).curve = makeDistortionCurve(20); shaper.oversample = "4x";
  // 4) Presence peak ~1.5 kHz — słowa PRZEBIJAJĄ się przez zniekształcenie (wyraźniej, nie tylko głośniej).
  const presence = ctx.createBiquadFilter(); presence.type = "peaking"; presence.frequency.value = 1500; presence.Q.value = 1; presence.gain.value = 6;
  // 5) Lowpass — zostaw bite, ale bez piszczących wysokich.
  const lowpass = ctx.createBiquadFilter(); lowpass.type = "lowpass"; lowpass.frequency.value = 3400;
  const out = ctx.createGain(); out.gain.value = 0.82; // makeup + zapas na clipping
  src.connect(highPass); highPass.connect(lowShelf); lowShelf.connect(drive); drive.connect(shaper); shaper.connect(presence); presence.connect(lowpass); lowpass.connect(out);
  return out;
}

// Odtwórz URL audio i napędzaj poziom głośności (orb „mówi" w rytm dźwięku).
// Web Audio jest opcjonalne — przy jakimkolwiek błędzie zwykłe odtwarzanie działa.
// fx="kapitan" → przepuść przez efekt zniekształcenia (głos Kapitana Bomby) i zaniż wysokość.
async function playUrlWithLevel(url: string, fx?: boolean): Promise<void> {
  await playUrlEnded(url, fx);
}

async function playFromResponse(res: Response, fx?: boolean): Promise<boolean> {
  if (!res.ok) return false;
  const blob = await res.blob();
  return playUrlEnded(URL.createObjectURL(blob), fx);
}

export function isSpeaking(): boolean {
  return getIsSpeaking();
}
// Jawne przerwanie bieżącego odtwarzania (ustawiane przez playUrlEnded).
// Pewniejsze niż zdarzenie „pause", które bywa odpalane także przy końcu utworu.
let interruptPlayback: (() => void) | null = null;

/** Podziel tekst na krótkie kawałki na granicach zdań (do szybkiego startu głosu). */
export function splitForSpeech(text: string, max = 200): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+[.!?…]+|\S[^.!?…]*$/g) || [clean];
  const out: string[] = [];
  let buf = "";
  const push = () => { if (buf.trim()) out.push(buf.trim()); buf = ""; };
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if ((buf + " " + s).trim().length <= max) { buf = (buf ? buf + " " : "") + s; continue; }
    push();
    if (s.length <= max) { buf = s; continue; }
    // Bardzo długie zdanie → twardy podział, ostatni fragment zostaje w buforze.
    const parts = s.match(new RegExp(`.{1,${max}}(\\s|$)`, "g")) || [s];
    for (let i = 0; i < parts.length - 1; i++) out.push(parts[i].trim());
    buf = parts[parts.length - 1].trim();
  }
  push();
  return out;
}

/** Odtwórz URL i rozwiąż, gdy SKOŃCZY (albo przerwano). Napędza poziom orba, odblokowuje AudioContext na Androidzie i chroni przed zawieszeniem audio. */
function playUrlEnded(url: string, fx?: boolean, signal?: AbortSignal, maxFallbackMs = 45_000): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      URL.revokeObjectURL(url);
      resolve(false);
      return;
    }
    void unlockAudioContext();
    const audio = new Audio(url);
    currentAudio = audio;
    if (fx) audio.playbackRate = 0.84;
    let done = false;
    let srcNode: MediaElementAudioSourceNode | null = null;
    let fxOut: AudioNode | null = null;
    let analyserNode: AnalyserNode | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = () => finish(false);
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (maxTimer !== null) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      signal?.removeEventListener("abort", onAbort);
      interruptPlayback = null;
      try { audio.pause(); } catch { /* ignore */ }
      if (currentAudio === audio) currentAudio = null;
      try { srcNode?.disconnect(); } catch { /* ignore */ }
      try { fxOut?.disconnect(); } catch { /* ignore */ }
      try { analyserNode?.disconnect(); } catch { /* ignore */ }
      URL.revokeObjectURL(url);
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(levelRaf);
      setLevel(0);
      resolve(ok);
    };
    const armCeiling = (ms: number) => {
      if (maxTimer !== null) clearTimeout(maxTimer);
      maxTimer = setTimeout(() => finish(false), Math.max(50, ms));
    };
    armCeiling(maxFallbackMs);
    audio.onloadedmetadata = () => {
      if (!done && Number.isFinite(audio.duration) && audio.duration > 0) {
        const rate = audio.playbackRate > 0 ? audio.playbackRate : 1;
        const dynamicMs = Math.min(120_000, Math.max(12_000, Math.ceil((audio.duration / rate) * 1000) + 8_000));
        armCeiling(dynamicMs);
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    interruptPlayback = () => finish(false); // wywoła to stopSpeaking()
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    try {
      levelCtx = getSharedAudioContext() || levelCtx || new (window.AudioContext || (window as any).webkitAudioContext)();
      const ctx = levelCtx;
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      if (ctx.state === "running") {
        srcNode = ctx.createMediaElementSource(audio);
        const head: AudioNode = fx ? kapitanFxChain(ctx, srcNode) : srcNode;
        fxOut = head;
        const analyser = ctx.createAnalyser();
        analyserNode = analyser;
        analyser.fftSize = 256;
        head.connect(ctx.destination);
        head.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (done) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) { const c = (v - 128) / 128; sum += c * c; }
          setLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.2));
          levelRaf = requestAnimationFrame(tick);
        };
        tick();
      }
      if (!srcNode && typeof requestAnimationFrame === "function") {
        let envPhase = 0.5;
        const tickEnv = () => {
          if (done) return;
          if (!audio.paused && !audio.ended) {
            envPhase += 0.22;
            const v = 0.28 + 0.36 * Math.abs(Math.sin(envPhase)) * (0.65 + 0.35 * Math.sin(envPhase * 2.3));
            setLevel(Math.min(1, v));
          } else {
            setLevel(0);
          }
          levelRaf = requestAnimationFrame(tickEnv);
        };
        tickEnv();
      }
    } catch {
      /* bez wizualizacji */
    }
    // play() bywa odrzucane (autoplay/urządzenie) — łap też wyjątek synchroniczny,
    // żeby nie zostawić nieobsłużonej obietnicy i czysto zakończyć odtwarzanie.
    try {
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => finish(false));
    } catch {
      finish(false);
    }
  });
}

// Pakuje surowe PCM16 (z Gemini TTS) w nagłówek WAV, by dało się odtworzyć.
function pcmToWavUrl(b64: string, sampleRate: number): string {
  const bin = atob(b64);
  const len = bin.length;
  const buffer = new ArrayBuffer(44 + len);
  const view = new DataView(buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + len, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, len, true);
  for (let i = 0; i < len; i++) view.setUint8(44 + i, bin.charCodeAt(i));
  return URL.createObjectURL(new Blob([view], { type: "audio/wav" }));
}

// Darmowy głos wysokiej jakości przez Gemini TTS (wymaga klucza Gemini).
// Wielojęzyczny i naturalny — mówi w języku tekstu (też ukraiński/polski),
// działa na każdej platformie (chmura), więc świetny do Trybu Tłumacza.
export async function geminiSpeak(text: string, voiceName?: string, inheritedToken?: number): Promise<boolean> {
  const key = primaryKey("gemini");
  if (!key || !text.trim()) return false;
  if (!keyUsable("gemini", key) || !budgetGate("gemini", "gemini-2.5-flash-preview-tts").allowed) return false;
  const voice = voiceName?.trim() || "Charon";
  const chunks = splitForSpeech(text);
  if (!chunks.length) return false;
  const { store } = await import("./store");
  const ownsTurn = inheritedToken === undefined;
  const token = ownsTurn ? (bumpSpeakToken(), claimSpeakTurn()) : inheritedToken;

  // Synteza JEDNEGO kawałka → URL audio (albo null). Bez odtwarzania.
  const synth = async (chunk: string): Promise<string | null> => {
    const t0 = Date.now();
    try {
      const ttsUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent";
      const bodyStr = JSON.stringify({
        contents: [{ parts: [{ text: chunk }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      });
      let d: any;
      if (shouldUseElectronMainBridge(ttsUrl, key, store.settings.proxyUrl)) {
        const bRes = await bridgeJsonPost({
          url: ttsUrl,
          apiKey: key,
          headers: isMainVaultHandle(key)
            ? { "content-type": "application/json" }
            : { "content-type": "application/json", "x-goog-api-key": key.trim() },
          body: bodyStr,
          timeoutMs: 6500,
        });
        if (!bRes.ok) {
          reportOutcome("gemini", "gemini-2.5-flash-preview-tts", key, false, { error: Object.assign(new Error(`Gemini TTS (${bRes.status})`), { status: bRes.status }) });
          return null;
        }
        d = bRes.json;
      } else {
        const res = await fetchTimeout(
          ttsUrl,
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": key.trim() },
            body: bodyStr,
          },
          6500,
        );
        if (!res.ok) {
          reportOutcome("gemini", "gemini-2.5-flash-preview-tts", key, false, { error: Object.assign(new Error(`Gemini TTS (${res.status})`), { status: res.status }) });
          return null;
        }
        d = await res.json();
      }
      const part = (d?.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData);
      const b64 = part?.inlineData?.data;
      if (!b64) return null;
      reportOutcome("gemini", "gemini-2.5-flash-preview-tts", key, true, { latencyMs: Date.now() - t0, units: chunk.length });
      const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType || "")?.[1]) || 24000;
      return pcmToWavUrl(b64, rate);
    } catch (e) {
      reportOutcome("gemini", "gemini-2.5-flash-preview-tts", key, false, { error: e });
      return null;
    }
  };

  try {
    // Potok: czytaj bieżący kawałek, a kolejny generuj W TLE — głos startuje
    // po wygenerowaniu pierwszego krótkiego zdania, nie całej odpowiedzi.
    let next: Promise<string | null> = synth(chunks[0]);
    for (let i = 0; i < chunks.length; i++) {
      const url = await next;
      if (token !== getSpeakToken()) {
        if (url) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }
        return true; // przerwano (stopSpeaking)
      }
      if (i === 0 && !url) return false; // pierwszy kawałek padł → fallback (głos systemowy), bez zbędnej syntezy
      next = i + 1 < chunks.length ? synth(chunks[i + 1]) : Promise.resolve(null);
      if (url) {
        const ok = await playUrlEnded(url);
        if (token !== getSpeakToken()) {
          void next.then((u) => { if (u) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } } });
          return true; // przerwane odtwarzanie (stop/barge-in)
        }
        if (!ok) {
          void next.then((u) => { if (u) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } } });
          return i > 0; // błąd odtwarzania / blokada autoplay na 1. kawałku → natychmiastowy fallback na NativeTTS
        }
      }
    }
    return true;
  } finally {
    if (ownsTurn) releaseSpeakTurn(token);
  }
}

// Głosy premium Gemini TTS — kilka naturalnych, z czytelnymi opisami.
export const TTS_VOICES: { id: string; label: string }[] = [
  { id: "Aoede", label: "Aoede — kobiecy, ciepły" },
  { id: "Kore", label: "Kore — kobiecy, wyrazisty" },
  { id: "Leda", label: "Leda — kobiecy, młody" },
  { id: "Callirrhoe", label: "Callirrhoe — kobiecy, łagodny" },
  { id: "Charon", label: "Charon — męski, spokojny" },
  { id: "Puck", label: "Puck — męski, żywy" },
  { id: "Orus", label: "Orus — męski, głęboki" },
];

async function geminiTts(text: string, settings: Settings, inheritedToken?: number): Promise<boolean> {
  return geminiSpeak(text, settings.geminiVoice?.trim() || "Charon", inheritedToken);
}

function resolveModalVoiceKey(raw?: string): string | undefined {
  const parts = String(raw || "")
    .split(/[\r\n,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts.find((p) => /^jvllm_/i.test(p)) || parts[0];
}

export type VoiceMode = "system" | "gemini" | "eleven" | "openai" | "modal" | "fish" | "local";

/**
 * Pure: JEDNO źródło prawdy o silniku głosu — deleguje do AutoCore `resolveVoiceEngine(s)`.
 */
export function resolveVoiceMode(s: Settings): VoiceMode {
  return resolveVoiceEngine(s);
}

/**
 * Pure: czytelna etykieta tego, co NAPRAWDĘ zabrzmi (uwzględnia brak klucza → spadek do systemowego).
 * Dzięki temu w Ustawieniach widać jednym rzutem oka aktualny głos — koniec zgadywania.
 */
export function activeVoiceLabel(s: Settings): string {
  if (!s.speak) return "🔇 wyłączony";
  const mode = resolveVoiceMode(s);
  if (mode === "local") return "🧠 lokalny (offline)";
  if (mode === "fish" && s.fishAudioApiKey && s.fishAudioVoiceId) return "🐟 Fish Audio (premium)";
  if (mode === "eleven" && s.elevenLabsApiKey && s.elevenLabsVoiceId) {
    return `🎙 ElevenLabs (${s.elevenLabsModel === "eleven_multilingual_v2" ? "Multilingual v2" : "Flash v2.5"})`;
  }
  if (mode === "openai" && s.openaiTtsApiKey?.trim()) {
    return `⚡ OpenAI TTS (${s.openaiTtsModel || "gpt-4o-mini-tts"} · ${s.openaiTtsVoice || "onyx"})`;
  }
  if (mode === "modal" && s.modalVoiceUrl?.trim()) {
    return "⚡ Modal Voice PL (Marek/Zofia)";
  }
  if (mode === "gemini" && s.keys?.gemini?.trim()) return `🎙 Gemini TTS (${s.geminiVoice || "Charon"})`;
  if (mode === "system" && isColabVoiceTtsReady()) {
    const v = getColabStatus().ttsVoice || "Marek";
    return `🚀 Colab Neural PL (${/zofia/i.test(v) ? "Zofia" : "Marek"})`;
  }
  if (mode === "system" && s.modalVoiceUrl?.trim()) {
    return "⚡ Modal Voice PL (auto)";
  }
  // system albo premium bez klucza → realnie zabrzmi głos systemowy (PL).
  return s.voiceName?.trim() ? `🇵🇱 ${s.voiceName}${s.voicePinned ? " · przypięty" : ""}` : "🇵🇱 polski systemowy (auto)";
}

export type VoiceFallbackDecision = "play_system" | "notify";

/**
 * Pure: co zrobić po nieudanym premium/local głosie. Domyślna polityka „ask" NIE zmienia głosu po cichu —
 * zwraca „notify" (UI zapyta). „system" albo jednorazowa zgoda (systemOverride) → „play_system".
 * Gdy premium się nie wysypał (np. tryb systemowy od początku) → zawsze „play_system".
 */
export function voiceFallbackDecision(opts: { policy?: "ask" | "system"; premiumFailed: boolean; systemOverride?: boolean }): VoiceFallbackDecision {
  if (!opts.premiumFailed) return "play_system";
  if (opts.systemOverride) return "play_system";
  return (opts.policy ?? "ask") === "system" ? "play_system" : "notify";
}

// Notifier: gdy wybrany głos padł, a polityka to „ask" — UI pokazuje komunikat (Ponów / Systemowy raz).
export interface VoiceUnavailableInfo {
  engine: VoiceMode;
  label: string;
  /** Ponów tym samym (wybranym) głosem. */
  retry: () => void;
  /** Użyj systemowego TYLKO teraz (nie zmienia przypiętego głosu). */
  useSystemOnce: () => void;
}
let voiceUnavailableHandler: ((info: VoiceUnavailableInfo) => void) | null = null;
export function setVoiceUnavailableHandler(fn: ((info: VoiceUnavailableInfo) => void) | null): void {
  voiceUnavailableHandler = fn;
}

export async function speak(text: string, settings: Settings, opts: { systemOverride?: boolean } = {}): Promise<void> {
  if (!settings.speak) return;
  const originalText = text; // do ewentualnego „Ponów" tym samym głosem (bez podwójnego czyszczenia)
  text = speechShape(cleanForSpeech(text)); // czyść znaczniki + rozwiń skróty/symbole pod naturalną wymowę
  if (!text.trim()) return;
  stopSpeaking();
  const myToken = claimSpeakTurn(); // bieżąca „tura mówienia"; nowszy speak()/stop unieważni
  setSynapticVoiceDucking(true);
  const fx = settings.voiceFx === "kapitan"; // efekt zniekształcenia (głos Kapitana Bomby) na audio buforowym
  const offline = isNavigatorOffline();
  const playBlob = (blob: Blob, signal: AbortSignal) => playUrlEnded(URL.createObjectURL(blob), fx, signal);
  try {
  // JEDEN jednoznaczny wybór silnika (voiceMode) — koniec „walki flag". Każdy premium tor
  // przy braku sieci/klucza spada automatycznie na natywny TTS offline.
  const mode = resolveVoiceMode(settings);
  const modalVoiceKey = resolveModalVoiceKey(settings.keys?.modal);
  // Czy wybrano PREMIUM/LOCAL z kluczem i mamy sieć? Gdy brak sieci/klucza → cichy fallback na natywny TTS.
  const premiumWithKey =
    !offline && (
      (mode === "fish" && !!settings.fishAudioApiKey && !!settings.fishAudioVoiceId) ||
      (mode === "eleven" && !!settings.elevenLabsApiKey && !!settings.elevenLabsVoiceId) ||
      (mode === "openai" && !!settings.openaiTtsApiKey?.trim()) ||
      (mode === "modal" && !!settings.modalVoiceUrl?.trim()) ||
      (mode === "gemini" && !!primaryKey("gemini")) ||
      (mode === "local" && localTtsUsable())
    );
  // Głos on-device (Kokoro) — prywatnie, bez chmury. Opcja; przy niepowodzeniu fallback niżej.
  if (mode === "local" && localTtsUsable()) {
    try {
      const blob = await synthLocal(text);
      if (myToken !== getSpeakToken()) return; // nowsza tura przejęła w czasie syntezy
      if (blob) { await playUrlWithLevel(URL.createObjectURL(blob), fx); return; }
    } catch {
      /* fallback do głosów chmurowych/systemowych niżej */
    }
  }

  // Premium głos przez Fish Audio — przez AutoCore budgetGateExternal + wycena znaków.
  if (!offline && mode === "fish" && settings.fishAudioApiKey && settings.fishAudioVoiceId && budgetGateExternal("fish").allowed) {
    const t0 = Date.now();
    try {
      const res = await fetchTimeout("https://api.fish.audio/v1/tts", {
        method: "POST",
        headers: {
          authorization: `Bearer ${settings.fishAudioApiKey}`,
          "content-type": "application/json",
          model: "s1",
        },
        body: JSON.stringify({ text, reference_id: settings.fishAudioVoiceId, format: "mp3" }),
      }, 6500);
      if (myToken !== getSpeakToken()) return; // nowsza tura przejęła w czasie pobierania
      if (await playFromResponse(res, fx)) {
        reportOutcome("fish", "fish-s1", settings.fishAudioApiKey, true, { latencyMs: Date.now() - t0, units: text.length });
        return;
      }
      reportOutcome("fish", "fish-s1", settings.fishAudioApiKey, false, { error: new Error(`Fish TTS (${res.status})`) });
    } catch (e) {
      reportOutcome("fish", "fish-s1", settings.fishAudioApiKey, false, { error: e });
      /* fallback niżej */
    }
  }

  // Streaming TTS zdanie-po-zdaniu: ElevenLabs Flash v2.5 / Multilingual v2 — przez AutoCore budgetGateExternal + wycena znaków.
  if (!offline && mode === "eleven" && settings.elevenLabsApiKey && settings.elevenLabsVoiceId && budgetGateExternal("elevenlabs").allowed) {
    const t0 = Date.now();
    const modelId = settings.elevenLabsModel || "eleven_flash_v2_5";
    const ok = await streamingTtsQueue.speak(
      text,
      (sentence, signal) =>
        synthesizeElevenLabsChunk(sentence, {
          apiKey: settings.elevenLabsApiKey,
          voiceId: settings.elevenLabsVoiceId,
          modelId,
          stability: settings.elevenStability,
          style: settings.elevenStyle,
          signal,
        }),
      playBlob,
    );
    reportOutcome("elevenlabs", modelId, settings.elevenLabsApiKey, ok, { latencyMs: Date.now() - t0, units: text.length });
    if (ok || myToken !== getSpeakToken()) return;
  }

  // Streaming TTS zdanie-po-zdaniu: OpenAI TTS — przez AutoCore budgetGateExternal + wycena znaków.
  if (!offline && mode === "openai" && settings.openaiTtsApiKey?.trim() && budgetGateExternal("openai-tts").allowed) {
    const t0 = Date.now();
    const model = settings.openaiTtsModel || "gpt-4o-mini-tts";
    const ok = await streamingTtsQueue.speak(
      text,
      (sentence, signal) =>
        synthesizeOpenAiTtsChunk(sentence, {
          apiKey: settings.openaiTtsApiKey || "",
          model,
          voice: settings.openaiTtsVoice || "onyx",
          speed: settings.voiceRate,
          signal,
        }),
      playBlob,
    );
    reportOutcome("openai-tts", model, settings.openaiTtsApiKey, ok, { latencyMs: Date.now() - t0, units: text.length });
    if (ok || myToken !== getSpeakToken()) return;
  }

  // Naturalny polski głos neuronowy na podłączonym Google Colab GPU (0 zł, bez dodatkowych kluczy; tryb system/gemini/modal)
  if (!offline && !opts.systemOverride && (mode === "system" || mode === "gemini" || mode === "modal") && isColabVoiceTtsReady()) {
    const ok = await streamingTtsQueue.speak(
      text,
      (sentence, signal) => synthesizeColabTtsChunk(sentence, { speed: settings.voiceRate, signal }),
      playBlob,
    );
    if (ok || myToken !== getSpeakToken()) return;
  }

  // Streaming TTS zdanie-po-zdaniu: własny serwer Modal Voice — działa w trybie „modal",
  // przy aktywnym dostawcy „modal" z URL *.modal.run, oraz w „system" gdy podpięto Modal Voice PL (bez Colaba).
  const modalVoiceUrlTrimmed = String(settings.modalVoiceUrl || "").trim();
  const modalPreferredSpeak =
    !settings.onDeviceOnly &&
    settings.provider === "modal" &&
    /\.modal\.run/i.test(modalVoiceUrlTrimmed) &&
    settings.voiceMode !== "local";
  if (
    !offline &&
    !opts.systemOverride &&
    modalVoiceUrlTrimmed &&
    (Boolean(modalVoiceKey) || modalPreferredSpeak) &&
    (mode === "modal" || (mode === "local" && modalPreferredSpeak) || (mode === "system" && !isColabVoiceTtsReady())) &&
    budgetGate("modal", "modal-voice").allowed
  ) {
    const t0 = Date.now();
    const ok = await streamingTtsQueue.speak(
      text,
      (sentence, signal) =>
        synthesizeModalVoiceTtsChunk(sentence, {
          modalVoiceUrl: settings.modalVoiceUrl || "",
          apiKey: modalVoiceKey,
          language: "pl",
          signal,
        }),
      playBlob,
    );
    reportOutcome("modal", "modal-voice", modalVoiceKey || "modal", ok, { latencyMs: Date.now() - t0 });
    if (ok || myToken !== getSpeakToken()) return;
  }

  // Darmowy, wysokiej jakości głos przez Gemini TTS (gdy wybrany, online i jest klucz).
  const ttsSvc = resolveService("tts");
  if (!offline && !opts.systemOverride && mode === "gemini" && ttsSvc.allowed && primaryKey("gemini")) {
    if (await geminiTts(text, settings, myToken)) return;
  }

  // Wybrany głos (premium/local) NIE zabrzmiał. Gdy polityka nie jest jawnie ustawiona na „ask",
  // przechodzimy automatycznie na niezawodny natywny TTS Androida/systemu, zamiast milczeć.
  if (myToken === getSpeakToken() && voiceFallbackDecision({ policy: settings.voiceFallbackPolicy ?? "system", premiumFailed: premiumWithKey, systemOverride: opts.systemOverride }) === "notify") {
    voiceUnavailableHandler?.({
      engine: mode,
      label: activeVoiceLabel(settings),
      retry: () => void speak(originalText, settings),
      useSystemOnce: () => void speak(originalText, settings, { systemOverride: true }),
    });
    return;
  }

  // Android: natywny silnik TTS (WebView Androida często nie ma Web Speech) + WYBRANY głos
  // (bez tego silnik bierze domyślny „translatorowy", który się zmienia). iOS i web mają
  // sprawne Web Speech (WKWebView/przeglądarka) — używają pickVoice niżej.
  if (Capacitor.getPlatform?.() === "android") {
    try {
      await speakNativeWithTimeout({ text, pitch: settings.voicePitch, rate: settings.voiceRate, lang: "pl-PL", voice: settings.voiceName?.trim() || "" });
      return;
    } catch (e) {
      logError("tts", e, "native"); // zarejestruj błąd TTS — Voice Agent go pokaże
      /* fallback do Web Speech */
    }
  }

  // Desktop Neural PL (Edge Neural pl-PL-MarekNeural / lokalny fallback eSpeak-NG w /dev/shm)
  const desk = desktop();
  if (desk && typeof desk.neuralTtsSynth === "function" && mode !== "local") {
    try {
      const rateDelta = Math.round(((settings.voiceRate || 1) - 1) * 100);
      const res = await desk.neuralTtsSynth({
        text,
        voice: settings.colabTtsVoice || "pl-PL-MarekNeural",
        ratePct: Math.max(-35, Math.min(45, rateDelta)),
      });
      if (myToken !== getSpeakToken()) return;
      if (res?.ok && res.audioBase64) {
        const bin = atob(res.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: res.mimeType || "audio/mpeg" });
        await playUrlEnded(URL.createObjectURL(blob), fx);
        return;
      }
    } catch {
      /* fallback do Web Speech poniżej */
    }
  }

  const synth = window.speechSynthesis;
  if (!synth) return;
  // Na Androidzie lista głosów bywa pusta przy starcie — poczekaj na nią.
  if (!cachedVoices.length) await loadVoices();
  if (myToken !== getSpeakToken()) return;
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(settings);
  if (v) u.voice = v;
  u.pitch = settings.voicePitch;
  u.rate = settings.voiceRate;
  u.lang = v?.lang || "pl-PL";
  try {
    synth.resume();
  } catch {
    /* ignore */
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const maxWaitMs = Math.min(45_000, Math.max(4_000, text.length * 120));
    const timer = setTimeout(() => done(), maxWaitMs);
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (interruptPlayback === done) interruptPlayback = null;
      resolve();
    };
    interruptPlayback = done;
    u.onend = () => done();
    u.onerror = () => done();
    try {
      synth.speak(u);
    } catch {
      done();
    }
  });
  } finally {
    // Zmniejsz licznik mówienia TYLKO, jeśli ta tura wciąż „posiada" mówienie (myToken aktualny).
    releaseSpeakTurn(myToken);
    if (!getIsSpeaking()) setSynapticVoiceDucking(false);
  }
}

async function speakNativeWithTimeout(
  opts: { text: string; pitch: number; rate: number; lang: string; voice?: string },
): Promise<void> {
  const rate = opts.rate > 0 ? opts.rate : 1;
  const maxWaitMs = Math.min(60_000, Math.max(8_000, Math.ceil((opts.text.length * 140) / rate)));
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      NativeTTS.speak(opts),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          NativeTTS.stop().catch(() => {});
          resolve();
        }, maxWaitMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function stopSpeaking(): void {
  resetSpeakingState(); // przerwij trwające potokowe czytanie i odblokuj nasłuch
  setSynapticVoiceDucking(false);
  streamingTtsQueue.cancel(); // natychmiast przerwij kolejkę streaming TTS i in-flight fetch (barge-in)
  interruptPlayback?.(); // natychmiast rozwiąż bieżące odtwarzanie kawałka
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
  if (Capacitor.isNativePlatform()) NativeTTS.stop().catch(() => {});
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(levelRaf);
  setLevel(0);
}

/**
 * Przeczytaj tekst w KONKRETNYM języku (kod typu „uk-UA", „pl-PL") — dla Trybu
 * Tłumacza, niezależnie od głosu JARVIS-a. Na urządzeniu używa natywnego TTS,
 * w przeglądarce/desktopie dobiera głos pasujący do języka.
 */
export async function speakLang(text: string, ttsLang: string, opts?: { voice?: string; premium?: boolean }): Promise<void> {
  if (!text.trim()) return;
  stopSpeaking();
  const myToken = claimSpeakTurn();
  try {
    // Głos PREMIUM (Gemini TTS) — naturalny, wielojęzyczny, działa wszędzie.
    // Idealny do tłumacza: ukraiński/polski brzmią jak żywy człowiek.
    if (opts?.premium !== false && primaryKey("gemini")) {
      if (await geminiSpeak(text, opts?.voice, myToken)) return;
    }
    if (Capacitor.getPlatform?.() === "android") {
      try {
        await speakNativeWithTimeout({ text, pitch: 1, rate: 1, lang: ttsLang });
        return;
      } catch {
        /* fallback do Web Speech */
      }
    }
  const synth = window.speechSynthesis;
    if (!synth) return;
    if (!cachedVoices.length) await loadVoices();
    if (myToken !== getSpeakToken()) return;
    const u = new SpeechSynthesisUtterance(text);
    const pref = ttsLang.slice(0, 2).toLowerCase();
    const v = cachedVoices.find((x) => x.lang.toLowerCase() === ttsLang.toLowerCase())
      || cachedVoices.find((x) => x.lang.toLowerCase().startsWith(pref));
    if (v) u.voice = v;
    u.lang = v?.lang || ttsLang;
    try { synth.resume(); } catch { /* ignore */ }
    await new Promise<void>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => done(), Math.min(45_000, Math.max(4_000, text.length * 120)));
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (interruptPlayback === done) interruptPlayback = null;
        resolve();
      };
      interruptPlayback = done;
      u.onend = () => done();
      u.onerror = () => done();
      try { synth.speak(u); } catch { done(); }
    });
  } finally {
    releaseSpeakTurn(myToken);
  }
}

// --- Rozpoznawanie mowy (STT) ---

// Minimalne typy Web Speech API (brak ich w domyślnym lib.dom).
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
}

export function createRecognition(): SpeechRecognitionLike | null {
  const Ctor =
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}
export type { SpeechRecognitionLike };

// Czy działamy w aplikacji desktopowej (Electron / Windows .exe). Tam wbudowane
// rozpoznawanie mowy przeglądarki (webkitSpeechRecognition) NIE działa — Chromium
// w Electronie nie ma klucza do serwerów mowy Google'a (mikrofon zapala się i gaśnie).
export const isDesktop = (): boolean =>
  typeof window !== "undefined" && !!(window as any).jarvisDesktop;

// Czy działamy w natywnej powłoce Capacitora (Android/iOS APK). W tamtejszym WebView
// webkitSpeechRecognition zwykle ISTNIEJE, ale NIE transkrybuje (brak serwerów mowy
// Google'a — dokładnie jak w Electronie) → mikrofon „słucha" w nieskończoność. Dlatego
// na natywnym traktujemy nasłuch jak na desktopie: nagrywamy i transkrybujemy Whisperem.
export const isNativeApp = (): boolean => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

// Czy da się nagrywać audio (potrzebne dla silnika Whisper na desktopie/Androidzie).
const canRecordAudio = (): boolean =>
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia &&
  typeof (window as any).MediaRecorder !== "undefined";

const webSpeechExists = (): boolean =>
  Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

/**
 * Czy nasłuch powinien iść torem nagrywanym (Whisper/Groq albo lokalny Whisper) zamiast Web Speech:
 *  - desktop (Electron) → ZAWSZE (Web Speech tam jest martwe),
 *  - natywny Android/iOS → ZAWSZE (Web Speech NIE działa w WebView APK — wcześniej bez klucza
 *    Groq spadaliśmy do Web Speech, które milczy → Tryb Słuchawki „nie działał". Teraz zawsze
 *    nagrywamy, a warstwa transkrypcji wybiera: lokalny Whisper → Groq → czytelny błąd-podpowiedź).
 *  - przeglądarka/web → Web Speech (tam realnie działa).
 */
export const usesRecordedStt = (): boolean =>
  canRecordAudio() && (isDesktop() || isNativeApp());

// „Obsługa mowy": desktop = nagrywanie; natywny = nagrywanie LUB Web Speech;
// przeglądarka/telefon-web = natywne Web Speech.
export const isSpeechSupported = (): boolean =>
  isDesktop()
    ? canRecordAudio()
    : isNativeApp()
      ? canRecordAudio() || webSpeechExists()
      : webSpeechExists();

export interface ListenCallbacks {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onWake?: () => void;
  onEnd?: () => void;
  onError?: (msg: string) => void;
  wakeWord?: boolean;
  // Tryb ciągły (hands-free): po każdej wypowiedzi NIE kończ nasłuchu — słuchaj dalej.
  // Dotyczy toru nagrywanego (Whisper) bez słowa-klucza, np. „Ciągła" w Słuchawkach.
  continuous?: boolean;
}

// Wspólny interfejs nasłuchu — Web Speech (Listener) i Whisper (WhisperListener)
// są wymienne, więc reszta aplikacji nie musi wiedzieć, który silnik działa.
export interface VoiceListener {
  start(lang?: string): void;
  stop(): void;
  readonly listening: boolean;
}

/**
 * Rozpoznawanie mowy. W trybie wakeWord nasłuchuje ciągle słowa „Jarvis”
 * i dopiero potem przekazuje komendę. W trybie zwykłym łapie jedną wypowiedź.
 */
export class Listener {
  private rec: SpeechRecognitionLike | null = null;
  private active = false;
  private cb: ListenCallbacks;
  // Anty-storm: zlicz puste, natychmiastowe restarty (utrata mic/sieci) → backoff i poddanie się.
  private restarts = 0;
  private gotResult = false;
  private restartTimer: number | null = null;

  constructor(cb: ListenCallbacks) {
    this.cb = cb;
  }

  start(lang = "pl-PL") {
    if (this.active) return;
    this.rec = createRecognition();
    if (!this.rec) return;
    this.active = true;
    this.rec.lang = lang;
    this.rec.continuous = Boolean(this.cb.wakeWord);
    this.rec.interimResults = true;

    let armed = !this.cb.wakeWord; // bez wakeWord od razu zbieramy komendę

    this.rec.onresult = (e: any) => {
      this.gotResult = true; // produktywna sesja — zeruje licznik anty-stormu w onend
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const transcript = r[0].transcript as string;
        if (r.isFinal) {
          const clean = transcript.trim();
          if (!armed) {
            if (/d[zż]+[ae]rwis|jarvis|dżarwis/i.test(clean)) {
              armed = true;
              this.cb.onWake?.();
            }
          } else if (clean) {
            const command = clean.replace(/^.*?(jarvis|dżarwis)[\s,:-]*/i, "").trim() || clean;
            this.cb.onFinal(command);
            if (this.cb.wakeWord) armed = false; // wróć do nasłuchu słowa-klucza
          }
        } else {
          interim += transcript;
        }
      }
      if (interim && armed) this.cb.onInterim?.(interim);
    };

    this.rec.onerror = () => {
      /* np. brak mowy — restart obsłuży onend */
    };

    this.rec.onend = () => {
      if (this.active && this.cb.wakeWord) {
        // Sesja produktywna (był wynik) → restart natychmiast i zeruj licznik.
        // Pusta, natychmiastowa (utrata mic/sieci) → backoff; po 8 z rzędu poddaj się,
        // by nie pętlić w kółko obciążając CPU/silnik mowy.
        if (this.gotResult) this.restarts = 0;
        else this.restarts++;
        if (this.restarts > 8) {
          this.active = false;
          this.cb.onEnd?.();
          return;
        }
        const delay = this.gotResult ? 0 : Math.min(5000, 150 * 2 ** this.restarts);
        this.gotResult = false;
        this.restartTimer = window.setTimeout(() => {
          if (!this.active) return;
          try { this.rec?.start(); } catch { /* ignore */ }
        }, delay);
        return;
      }
      this.active = false;
      this.cb.onEnd?.();
    };

    try {
      this.rec.start();
    } catch {
      this.active = false;
    }
  }

  stop() {
    this.active = false;
    this.restarts = 0;
    if (this.restartTimer != null) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
  }

  get listening() {
    return this.active;
  }
}

/**
 * Tworzy nasłuch dopasowany do platformy:
 *  - desktop (Electron/.exe) oraz natywny Android/iOS z kluczem Groq → WhisperListener
 *    (Groq Whisper), bo Web Speech w tych WebView nie transkrybuje,
 *  - przeglądarka/telefon-web (i natywny bez Groq) → Listener (natywne Web Speech).
 * Dzięki temu mikrofon na Windowsie i w APK wreszcie działa (nie wisi „Słucham…").
 */
export function createListener(cb: ListenCallbacks): VoiceListener {
  if (usesRecordedStt()) return new WhisperListener(cb);
  return new Listener(cb);
}
