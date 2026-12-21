/**
 * JARVIS Live Voice Pro — silnik rozmowy na żywo klasy wyższej niż ChatGPT Voice Mode:
 * - Zero-gap pipelined TTS prefetch (zdanie N+1 syntetyzuje się podczas odtwarzania zdania N — 0 ms przerwy!).
 * - Hands-free Acoustic Barge-In z adaptacyjnym tłumieniem echa głośnika i oknem ochronnym startu.
 * - Adaptacyjne domykanie tury (Turn Pacing: Błyskawiczny / Naturalny / Spokojny — nie przerywa w połowie myśli).
 * - Prozodia per-persona (subtelne tempo i wysokość głosu Marek/Zofia Neural PL).
 * - Subtelne sygnały akustyczne WebAudio (earcons < 1 ms, 0 KB zasobów, bez zewnętrznych plików).
 * - Natychmiastowe komendy głosowe w trakcie rozmowy (zmiana głosu, tempa, persony, szybkie „zapamiętaj").
 * - Kontekstowe propozycje dalszych pytań po każdej odpowiedzi.
 *
 * 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import type { LivePersona } from "./jarvisLiveClient";
import type { Settings } from "../types";
import { getLevel, setLevel } from "./audioLevel";
import { micAudioConstraints } from "./mic";
import { isColabVoiceTtsReady, synthesizeColabTtsChunk } from "./colabVoice";
import {
  getSharedAudioContext,
  isNavigatorOffline,
  synthesizeElevenLabsChunk,
  synthesizeModalVoiceTtsChunk,
  synthesizeOpenAiTtsChunk,
  unlockAudioContext,
} from "./streamingTts";
import { budgetGate, budgetGateExternal } from "./autocore/budget";
import { resolveVoiceEngine } from "./autocore/gateway";
import { isSpeaking as getIsSpeaking } from "./speakingState";

export type LiveTurnPacing = "fast" | "balanced" | "patient";

export interface LivePacingProfile {
  id: LiveTurnPacing;
  label: string;
  badge: string;
  shortSilenceMs: number;
  longSilenceMs: number;
  longSpeechThresholdMs: number;
  hint: string;
}

export const LIVE_PACING_PROFILES: Record<LiveTurnPacing, LivePacingProfile> = {
  fast: {
    id: "fast",
    label: "Błyskawiczny",
    badge: "⚡",
    shortSilenceMs: 550,
    longSilenceMs: 780,
    longSpeechThresholdMs: 2400,
    hint: "Szybka wymiana zdań (0.55 s ciszy)",
  },
  balanced: {
    id: "balanced",
    label: "Naturalny",
    badge: "🎙",
    shortSilenceMs: 750,
    longSilenceMs: 1080,
    longSpeechThresholdMs: 2400,
    hint: "Dopasowuje się do dłuższej myśli (0.75–1.08 s)",
  },
  patient: {
    id: "patient",
    label: "Spokojny",
    badge: "🧘",
    shortSilenceMs: 1200,
    longSilenceMs: 1650,
    longSpeechThresholdMs: 2600,
    hint: "Daje czas na namysł bez przerywania (1.2–1.65 s)",
  },
};

export const LIVE_PACING_LIST: LivePacingProfile[] = [
  LIVE_PACING_PROFILES.fast,
  LIVE_PACING_PROFILES.balanced,
  LIVE_PACING_PROFILES.patient,
];

/** Pure: wylicza adaptacyjny czas ciszy (ms) zamykający turę mówiącego na podstawie profilu i długości wypowiedzi. */
export function computeAdaptiveSilenceMs(pacing: LiveTurnPacing | string | undefined, speechMs: number): number {
  const key: LiveTurnPacing =
    pacing === "fast" || pacing === "patient" || pacing === "balanced" ? pacing : "balanced";
  const prof = LIVE_PACING_PROFILES[key];
  return speechMs >= prof.longSpeechThresholdMs ? prof.longSilenceMs : prof.shortSilenceMs;
}

export interface LiveProsody {
  rate: number;
  pitchHz: number;
  label: string;
}

export interface LiveSentenceProsody extends LiveProsody {
  exaggeration: number;
  mood: "curious" | "excited" | "warm" | "punchy" | "neutral";
}

/** Pure: dobiera subtelną prozodię (tempo i wysokość) do persony rozmowy i bazowego tempa użytkownika. */
export function resolveLiveProsody(persona: LivePersona | string | undefined, baseRate = 1.0): LiveProsody {
  const safeBase = Number.isFinite(baseRate) && baseRate > 0 ? baseRate : 1.0;
  const clampRate = (v: number) => Math.round(Math.max(0.75, Math.min(1.4, v)) * 100) / 100;
  switch (persona) {
    case "mentor":
      return { rate: clampRate(safeBase * 0.96), pitchHz: -2, label: "spokojny, ciepły" };
    case "engineer":
      return { rate: clampRate(safeBase * 1.06), pitchHz: 0, label: "konkretny, szybki" };
    case "polymath":
      return { rate: clampRate(safeBase * 1.01), pitchHz: 0, label: "klarowny, wyważony" };
    default:
      return { rate: clampRate(safeBase * 1.03), pitchHz: 1, label: "naturalny, żywy" };
  }
}

/**
 * Pure: dynamiczna mikro-prozodia emocjonalna DLA KAŻDEGO ZDANIA (klucz do ludzkiego brzmienia
 * wyższego niż statyczny TTS): pytania unoszą głos, żarty/entuzjazm przyspieszają i żyją,
 * a empatia/ważne rady zwalniają i łagodnieją. 100% ES2019 safe.
 */
export function resolveSentenceEmotionProsody(sentence: string, base: LiveProsody): LiveSentenceProsody {
  const s = String(sentence || "").trim();
  const low = s.toLowerCase();
  const clampRate = (v: number) => Math.round(Math.max(0.75, Math.min(1.4, v)) * 100) / 100;
  const clampPitch = (v: number) => Math.max(-10, Math.min(10, Math.round(v)));

  if (/[!]{1,3}$/.test(s) || /\b(haha|hehe|super|genialn|świetn|wow|brawo|niesamowit|rewelac|petarda)\w*/i.test(low)) {
    return {
      rate: clampRate(base.rate * 1.06),
      pitchHz: clampPitch(base.pitchHz + 3),
      exaggeration: 0.68,
      mood: "excited",
      label: "żywy, entuzjastyczny",
    };
  }
  if (/\?$/.test(s)) {
    return {
      rate: clampRate(base.rate * 1.02),
      pitchHz: clampPitch(base.pitchHz + 2),
      exaggeration: 0.52,
      mood: "curious",
      label: "zaciekawiony, pytający",
    };
  }
  if (/\b(rozumiem|spokojnie|przykro|trudn|wa[żz]n|uwa[żz]aj|ostrzegam|ci[ęe][żz]k|odpocznij|nie martw)\w*/i.test(low)) {
    return {
      rate: clampRate(base.rate * 0.93),
      pitchHz: clampPitch(base.pitchHz - 2),
      exaggeration: 0.34,
      mood: "warm",
      label: "ciepły, spokojny",
    };
  }
  if (s.length > 0 && s.length <= 34) {
    return {
      rate: clampRate(base.rate * 1.04),
      pitchHz: clampPitch(base.pitchHz + 1),
      exaggeration: 0.5,
      mood: "punchy",
      label: "krótka reakcja",
    };
  }
  return {
    rate: clampRate(base.rate),
    pitchHz: clampPitch(base.pitchHz),
    exaggeration: 0.45,
    mood: "neutral",
    label: base.label,
  };
}

export type UserConversationalVibeKind =
  | "stressed"
  | "excited"
  | "deep_curious"
  | "playful"
  | "intimate_18"
  | "focused_tech"
  | "neutral";

export interface UserConversationalVibe {
  vibe: UserConversationalVibeKind;
  promptCue: string;
  rateMult: number;
  pitchDelta: number;
}

/**
 * Pure: wyczuwa realny ton i stan rozmówcy z jego polskiej wypowiedzi, aby JARVIS dynamicznie
 * dopasował zarówno styl odpowiedzi, jak i tempo/barwę głosu TTS (jak empatyczny człowiek).
 * 100% ES2019 safe (bez lookbehind i bez \p{...}).
 */
export function detectUserConversationalVibe(rawText: string): UserConversationalVibe {
  const t = String(rawText || "").trim();
  const low = t.toLowerCase();
  if (!t) return { vibe: "neutral", promptCue: "", rateMult: 1.0, pitchDelta: 0 };

  if (/\b(stres|zm[ęe]cz|wkurz|wściek|przyt[łl]ocz|mam do[śs][ćc]|nie daj[ęe] rad|ci[ęe][żz]ki dzie[ńn]|smutn|bo[ję] si[ęe])\w*/i.test(low)) {
    return {
      vibe: "stressed",
      promptCue: "TON ROZMÓWCY: napięcie lub zmęczenie — najpierw krótko i po ludzku okaż spokój i zrozumienie, potem daj jeden prosty, odciążający krok bez wykładu.",
      rateMult: 0.94,
      pitchDelta: -2,
    };
  }
  if (/\b(uda[łl]o si[ęe]|dzia[łl]a!|super|genialn|petarda|wygra[łl]|zajebi|niesamowit|wow|hura|ekstra)\w*/i.test(low) || /!{2,}/.test(t)) {
    return {
      vibe: "excited",
      promptCue: "TON ROZMÓWCY: entuzjazm i energia — odbij tę energię naturalnie, ciesz się razem z nim i podbij temat konkretnym kolejnym ruchem.",
      rateMult: 1.05,
      pitchDelta: 2,
    };
  }
  if (/\b(erot|seks|namiętn|flirt|fantazj|18\+|roleplay|gor[ąa]c[ay]|poca[łl]|kochan)\w*/i.test(low)) {
    return {
      vibe: "intimate_18",
      promptCue: "TON ROZMÓWCY: swobodny/kreatywny 18+ — odpowiadaj naturalnie, zmysłowo i bez sztywności ani moralizowania (z zachowaniem granic prawa).",
      rateMult: 0.95,
      pitchDelta: -1,
    };
  }
  if (/\b(haha|hehe|żart|śmieszn|beka|lol|xd|pośmiej|dowcip)\w*/i.test(low)) {
    return {
      vibe: "playful",
      promptCue: "TON ROZMÓWCY: luz i humor — wejdź w lekki, błyskotliwy dowcip i swobodną ripostę, nie bądź sztywny.",
      rateMult: 1.04,
      pitchDelta: 2,
    };
  }
  if (/\b(dlaczego|jak dzia[łl]a|sens|filozofi|psycholog|paradoks|g[łl][ęe]biej|mechanizm|teoria|wszech[śs]wiat)\w*/i.test(low)) {
    return {
      vibe: "deep_curious",
      promptCue: "TON ROZMÓWCY: głęboka ciekawość — daj nieoczywisty wgląd, żywą analogię i jedną błyskotliwą myśl otwierającą dalszy dialog.",
      rateMult: 0.99,
      pitchDelta: 0,
    };
  }
  if (/\b(b[łl][ąa]d|error|crash|stm32|esp32|docker|linux|ubuntu|python|typescript|modal|colab|gpu|vram|kod|debug|api)\b/i.test(low)) {
    return {
      vibe: "focused_tech",
      promptCue: "TON ROZMÓWCY: konkret techniczny — przejdź od razu do przyczyny źródłowej, liczb i gotowego rozwiązania bez lania wody.",
      rateMult: 1.05,
      pitchDelta: 0,
    };
  }
  return { vibe: "neutral", promptCue: "", rateMult: 1.0, pitchDelta: 0 };
}

export interface PolishTurnCompleteness {
  complete: boolean;
  confidence: number;
  extraSilenceMs: number;
  reason: string;
}

/**
 * Pure: semantyczny detektor końca polskiej tury mówionej (wzorowany na LiveKit Turn Detector).
 * Odróżnia niedokończoną myśl („bo wiesz…”, „czekaj…”, „myślę, że…”) od domkniętego pytania/rozkazu,
 * dzięki czemu JARVIS nie przerywa w pół zdania i szybciej reaguje na konkretne komendy.
 */
export function analyzePolishTurnCompleteness(rawTranscript: string): PolishTurnCompleteness {
  const s = String(rawTranscript || "").trim();
  if (!s) return { complete: false, confidence: 0.2, extraSilenceMs: 650, reason: "empty" };
  const low = s.toLowerCase();

  // Wyraźnie otwarte końcówki myśli w języku polskim — daj rozmówcy dodatkowe ~650-750 ms ciszy
  if (/(?:\.\.\.|…)$/.test(s)) {
    return { complete: false, confidence: 0.85, extraSilenceMs: 700, reason: "trailing_ellipsis" };
  }
  if (/(?:^|\s)(?:yyy+|eee+|mmm+|hmm+|em+|yh+)[,\s]*$/i.test(low)) {
    return { complete: false, confidence: 0.86, extraSilenceMs: 720, reason: "trailing_hesitation" };
  }
  if (
    /(?:^|\s)(?:i|a|ale|bo|wi[ęe]c|czyli|albo|lub|[żz]e|[żz]eby|gdy|kiedy|je[śs]li|poniewa[żz]|oraz|jak|w\s+sensie|no\s+i|czekaj|chwila|momencik|wiesz\s+co|my[śs]l[ęe]\s*,?\s*[żz]e|chodzi\s+o\s+to\s*,?\s*[żz]e)[,\s]*$/i.test(
      low,
    )
  ) {
    return { complete: false, confidence: 0.88, extraSilenceMs: 650, reason: "trailing_conjunction" };
  }
  // Urwane przyimki i niedokończone polecenia przechodnie („otwórz mi…”, „sprawdź w…”, „zrób to na…”)
  if (
    /(?:^|\s)(?:w|na|do|z|od|po|o|dla|pod|nad|przy|przez|przed|mi[ęe]dzy|otw[oó]rz\s+mi|sprawd[źz]\s+(?:w|na|mi)|znajd[źz]\s+(?:w|na|mi)|uruchom\s+mi|w[łl][ąa]cz\s+mi)[,\s]*$/i.test(
      low,
    )
  ) {
    return { complete: false, confidence: 0.84, extraSilenceMs: 680, reason: "trailing_preposition" };
  }

  // Jasne zamknięcie: pytanie, wykrzyknik, krótkie potwierdzenie/komenda
  if (/[?!.]$/.test(s)) {
    return { complete: true, confidence: 0.94, extraSilenceMs: 0, reason: "terminal_punctuation" };
  }
  if (/^(?:tak|nie|ok|okej|dobra|dawaj|dalej|super|stop|st[oó]j|jasne|pewnie|zr[oó]b\s+to|gotowe|hej|cze[śs][ćc])$/i.test(low)) {
    return { complete: true, confidence: 0.92, extraSilenceMs: 0, reason: "decisive_short_turn" };
  }
  return { complete: true, confidence: 0.72, extraSilenceMs: 0, reason: "default_complete" };
}

/**
 * Pure: przygotuj pojedyncze zdanie pod naturalną wymowę neuronowego TTS po polsku
 * (zdejmuje markdown/emoji, zamienia jednostki SI, adresy IPv4, ścieżki plików, układy i kropki dziesiętne 3.3 → 3,3).
 * ES2019 / Chrome 79 safe (bez lookbehind i bez flagi /u).
 */
export function shapePolishForNeuralTts(raw: string): string {
  let t = String(raw || "");
  t = t.replace(/```[\s\S]*?```/g, " ");
  t = t.replace(/`([^`]*)`/g, "$1");
  t = t.replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1");
  t = t.replace(/https?:\/\/\S+/gi, "link").replace(/\bwww\.\S+/gi, "link");
  // Ścieżki uniksowe / pliki z długim prefiksem skróć do ostatniego segmentu (np. /home/.../server.mjs -> plik server.mjs)
  t = t.replace(/(?:^|\s)\/(?:[A-Za-z0-9._-]+\/){2,}([A-Za-z0-9._-]+)/g, " plik $1");
  // Adresy IPv4 wymawiaj z wyraźnym „kropka” (zanim reguła liczb zamieni kropki dziesiętne na przecinki)
  t = t.replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, "$1 kropka $2 kropka $3 kropka $4");
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  t = t.replace(/^\s{0,3}[-*+•]\s+/gm, "");
  t = t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");
  t = t.replace(/__([^_]+)__/g, "$1").replace(/~~([^~]+)~~/g, "$1");
  t = t.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "");
  t = t.replace(/[\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF\u2122]/g, "");
  t = t.replace(/\uFE0F/g, "").replace(/\u20E3/g, "");
  t = t.replace(/\bnp\./gi, "na przykład");
  t = t.replace(/\bitp\./gi, "i tym podobne");
  t = t.replace(/\bitd\./gi, "i tak dalej");
  t = t.replace(/\btzn\./gi, "to znaczy");
  t = t.replace(/\bm\.in\./gi, "między innymi");
  t = t.replace(/\bok\./gi, "około");
  t = t.replace(/\bI2C\b/g, "i dwa ce");
  t = t.replace(/\bSTM32\b/gi, "es te em 32");
  t = t.replace(/\bESP32\b/gi, "e es pe 32");
  t = t.replace(/\bPWM\b/g, "pe wu em");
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
  t = t.replace(/(\d)\s*%/g, "$1 procent").replace(/%/g, " procent");
  t = t.replace(/(\d)\s*°\s*C/gi, "$1 stopni");
  t = t.replace(/(\d)\.(\d)/g, "$1,$2");
  t = t.replace(/\s*≈\s*/g, " około ").replace(/\s*→\s*/g, ", co daje ").replace(/ & /g, " i ");
  return t.replace(/\s+/g, " ").trim();
}

export type LiveCueKind = "listening" | "thinking" | "barge_in" | "connected" | "vision";

/**
 * Ultra-subtelne sygnały akustyczne WebAudio (< 1 ms syntezy, 0 KB zasobów).
 * Dają natychmiastowe potwierdzenie słuchowe jak w sprzęcie klasy premium (idealne na słuchawkach/w trasie).
 */
export function playLiveCue(kind: LiveCueKind, enabled = true): void {
  if (!enabled || typeof window === "undefined") return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === "listening") {
      // Miękki, subtelny dwuton w górę (mikrofon aktywny)
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.075);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }
    if (kind === "thinking") {
      // Cichy ciepły impuls kończący turę mówiącego
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.035, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }
    if (kind === "barge_in") {
      // Natychmiastowy, wyraźny, krótki „tap" potwierdzający przerwanie
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.055);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.start(now);
      osc.stop(now + 0.07);
      return;
    }
    if (kind === "vision") {
      // Delikatna migawka wizyjna (klatka z kamery dołączona)
      osc.frequency.setValueAtTime(840, now);
      osc.frequency.exponentialRampToValueAtTime(1040, now + 0.05);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.038, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.start(now);
      osc.stop(now + 0.07);
      return;
    }
    // connected
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.11);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.start(now);
    osc.stop(now + 0.14);
  } catch {
    /* WebAudio opcjonalne */
  }
}

export interface AcousticBargeInConfig {
  /** Minimalny próg RMS mikrofonu (0..1), aby w ogóle rozważać przerwanie. Domyślnie 0.068. */
  minThreshold?: number;
  /** Mnożnik bieżącego poziomu głośnika (odrzucenie echa). Domyślnie 0.42. */
  echoRejectionFactor?: number;
  /** Mnożnik szumu tła pomieszczenia. Domyślnie 3.4. */
  noiseMultiplier?: number;
  /** Ile kolejnych ramek (~35 ms) musi przekroczyć próg (domyślnie 4 ≈ 140 ms). */
  minHotFrames?: number;
  /** Okno ochronne po starcie mówienia (ms) chroniące przed trzaskiem startu głośnika. Domyślnie 360 ms. */
  graceMs?: number;
}

/**
 * Pure, deterministyczny detektor Hands-Free Barge-In z odrzucaniem echa głośnika i adaptacją tła.
 */
export class AcousticBargeInDetector {
  private speaking = false;
  private startedAt = 0;
  private hotFrames = 0;
  private noiseFloor = 0.008;
  private readonly minThreshold: number;
  private readonly echoRejectionFactor: number;
  private readonly noiseMultiplier: number;
  private readonly minHotFrames: number;
  private readonly graceMs: number;

  constructor(cfg: AcousticBargeInConfig = {}) {
    this.minThreshold = cfg.minThreshold ?? 0.068;
    this.echoRejectionFactor = cfg.echoRejectionFactor ?? 0.42;
    this.noiseMultiplier = cfg.noiseMultiplier ?? 3.4;
    this.minHotFrames = Math.max(2, cfg.minHotFrames ?? 4);
    this.graceMs = Math.max(0, cfg.graceMs ?? 360);
  }

  beginSpeaking(nowMs = Date.now()): void {
    this.speaking = true;
    this.startedAt = nowMs;
    this.hotFrames = 0;
  }

  endSpeaking(): void {
    this.speaking = false;
    this.hotFrames = 0;
  }

  /** Zwraca `true` dokładnie w momencie potwierdzonego głosu użytkownika przerywającego JARVIS-a. */
  feed(micRms: number, speakerLevel = 0, nowMs = Date.now()): boolean {
    const cleanMic = Math.max(0, Math.min(1, Number(micRms) || 0));
    const cleanSpk = Math.max(0, Math.min(1, Number(speakerLevel) || 0));
    if (!this.speaking) {
      this.noiseFloor = this.noiseFloor * 0.94 + cleanMic * 0.06;
      this.hotFrames = 0;
      return false;
    }
    if (nowMs - this.startedAt < this.graceMs) {
      this.hotFrames = 0;
      return false;
    }
    const dynamicThreshold = Math.max(
      this.minThreshold,
      this.noiseFloor * this.noiseMultiplier,
      cleanSpk * this.echoRejectionFactor,
    );
    if (cleanMic >= dynamicThreshold) {
      this.hotFrames += 1;
      if (this.hotFrames >= this.minHotFrames) {
        this.speaking = false;
        this.hotFrames = 0;
        return true;
      }
    } else {
      this.hotFrames = Math.max(0, this.hotFrames - 1);
      if (cleanSpk < 0.08) {
        this.noiseFloor = this.noiseFloor * 0.96 + cleanMic * 0.04;
      }
    }
    return false;
  }
}

/**
 * Monitor mikrofonu podczas mówienia JARVIS-a (AEC + NS + AGC + odrzucenie echa głośnika).
 * Umożliwia naturalne przerywanie głosem w trybie Colab GPU / chmura (jak w ChatGPT Live).
 */
export class AcousticBargeInMonitor {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private td: Float32Array = new Float32Array(0);
  private timer: number | null = null;
  private active = false;
  private bootId = 0;
  private readonly detector: AcousticBargeInDetector;

  constructor(
    private onBargeIn: () => void,
    cfg: AcousticBargeInConfig = {},
  ) {
    this.detector = new AcousticBargeInDetector(cfg);
  }

  start(): void {
    if (this.active || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    if (typeof AudioContext === "undefined" && typeof (window as any).webkitAudioContext === "undefined") return;
    const myBoot = ++this.bootId;
    this.active = true;
    this.detector.beginSpeaking(Date.now());
    void this.boot(myBoot);
  }

  private async boot(myBoot: number): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: micAudioConstraints({
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }),
      });
    } catch {
      if (myBoot === this.bootId) this.active = false;
      return;
    }
    if (myBoot !== this.bootId || !this.active) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      return;
    }
    try {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      this.stream = stream;
      this.ctx = new Ctor();
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      const src = this.ctx.createMediaStreamSource(stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      src.connect(this.analyser);
      this.td = new Float32Array(this.analyser.fftSize);
      this.timer = window.setInterval(() => this.tick(), 35);
    } catch {
      this.stop();
    }
  }

  private tick(): void {
    if (!this.active || !this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.td as any);
    let sum = 0;
    for (let i = 0; i < this.td.length; i++) sum += this.td[i] * this.td[i];
    const rms = this.td.length ? Math.sqrt(sum / this.td.length) : 0;
    const spkLevel = getIsSpeaking() ? getLevel() : 0;
    if (this.detector.feed(rms, spkLevel, Date.now())) {
      this.stop();
      this.onBargeIn();
    }
  }

  stop(): void {
    this.bootId += 1;
    this.active = false;
    this.detector.endSpeaking();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { void this.ctx?.close(); } catch { /* ignore */ }
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }
}

export type LiveVoiceIntent =
  | { type: "switch_voice"; voice: "pl-PL-ZofiaNeural" | "pl-PL-MarekNeural"; reply: string }
  | { type: "adjust_speed"; delta: number | "reset"; reply: string }
  | { type: "switch_persona"; persona: LivePersona; reply: string }
  | { type: "set_pacing"; pacing: LiveTurnPacing; reply: string }
  | { type: "toggle_unfiltered"; enabled: boolean; reply: string }
  | {
      type: "volume_control";
      action: "up" | "down" | "set" | "mute" | "unmute" | "silent" | "vibrate" | "normal";
      stream?: "media" | "ring" | "alarm" | "notification" | "call";
      percent?: number;
      reply: string;
    }
  | { type: "switch_provider"; provider: string; model?: string; reply: string }
  | { type: "set_autonomy"; profile: "STANDARD" | "OPERATOR" | "FULL"; reply: string }
  | { type: "toggle_background"; enabled: boolean; reply: string }
  | { type: "flashlight_control"; on: boolean; reply: string }
  | { type: "read_sms_now"; query?: string; reply: string }
  | { type: "send_sms_now"; recipient: string; isPhone: boolean; body: string; reply: string }
  | { type: "open_app_now"; appName: string; reply: string }
  | { type: "phone_search_now"; query: string; reply: string }
  | { type: "rollback_settings"; reply: string }
  | { type: "quick_task_add"; title: string; reply: string }
  | { type: "remember_fact"; fact: string; reply: string }
  | { type: "vision_look" };

/**
 * Pure: wykrywa naturalne polskie polecenia sterujące rozmową na żywo i telefonem (bez czekania na LLM)
 * oraz prośby o spojrzenie przez kamerę. 100% ES2019 safe.
 */
export function detectLiveVoiceIntent(rawText: string): LiveVoiceIntent | null {
  const t = String(rawText || "").trim();
  if (!t) return null;
  const low = t.toLowerCase();

  // Natychmiastowe sterowanie głośnością i trybem cichym telefonu („zrób ciszej", „wycisz", „głośność 30%")
  if (t.length <= 72) {
    const streamHint: "media" | "ring" | "alarm" | "notification" | "call" =
      /dzwon|po[łl][ąa]czen/i.test(low)
        ? "ring"
        : /alarm|budzik/i.test(low)
          ? "alarm"
          : /powiadomien/i.test(low)
            ? "notification"
            : "media";
    const pctMatch = low.match(/(?:ustaw\s+)?g[łl]o[śs]no[śs][ćc](?:\s+(?:medi[oó]w|dzwonka|alarmu))?\s+(?:na\s+)?(\d{1,3})\s*(?:%|procent)?/i);
    if (pctMatch && pctMatch[1]) {
      const pct = Math.max(0, Math.min(100, Number(pctMatch[1])));
      return {
        type: "volume_control",
        action: "set",
        stream: streamHint,
        percent: pct,
        reply: `Ustawiam głośność na ${pct} procent.`,
      };
    }
    if (/(tryb\s+wibrac|w[łl][ąa]cz\s+wibrac)/i.test(low)) {
      return { type: "volume_control", action: "vibrate", stream: "ring", reply: "Przełączam telefon w tryb wibracji." };
    }
    if (/(tryb\s+cichy|w[łl][ąa]cz\s+cich|wycisz\s+(?:telefon|dzwonek|d[źz]wi[ęe]k|wszystko|si[ęe])|zr[oó]b\s+ca[łl]kiem\s+cicho)/i.test(low)) {
      return { type: "volume_control", action: "silent", stream: streamHint, reply: "Wyciszam telefon." };
    }
    if (/(odcisz|w[łl][ąa]cz\s+d[źz]wi[ęe]k|przywr[oó][ćc]\s+g[łl]o[śs]no[śs][ćc]|normalny\s+dzwonek)/i.test(low)) {
      return { type: "volume_control", action: "normal", stream: "ring", reply: "Przywracam dźwięk telefonu." };
    }
    if (/^(?:jarvis[,\s]+)?(?:zr[oó]b\s+ciszej|[śs]cisz(?:\s+to|\s+troch[ęe]|\s+g[łl]o[śs]no[śs][ćc]|\s+telefon)?|troch[ęe]\s+ciszej|ciszej(?:\s+prosz[ęe])?)$/i.test(low)) {
      return { type: "volume_control", action: "down", stream: streamHint, reply: "Ściszam." };
    }
    if (/^(?:jarvis[,\s]+)?(?:zr[oó]b\s+g[łl]o[śs]niej|podg[łl]o[śs]nij(?:\s+to|\s+troch[ęe]|\s+g[łl]o[śs]no[śs][ćc]|\s+telefon)?|g[łl]o[śs]niej(?:\s+prosz[ęe])?)$/i.test(low)) {
      return { type: "volume_control", action: "up", stream: streamHint, reply: "Podgłaśniam." };
    }
  }

  // Latarka telefonu (natychmiastowy refleks bez oczekiwania na LLM)
  if (t.length <= 52) {
    if (/^(?:jarvis[,\s]+)?(?:w[łl][ąa]cz|za[śs]wie[ćc]|odpal|uruchom)\s+(?:mi\s+)?(?:latark[ęea]|flesz(?:a|em)?)(?:\s+(?:w\s+telefonie|prosz[ęe]))?[.!?]*$/i.test(low) || /^(?:jarvis[,\s]+)?po[śs]wie[ćc](?:\s+mi)?[.!?]*$/i.test(low)) {
      return { type: "flashlight_control", on: true, reply: "Włączam latarkę." };
    }
    if (/^(?:jarvis[,\s]+)?(?:wy[łl][ąa]cz|zga[śs])\s+(?:mi\s+)?(?:latark[ęea]|flesz(?:a|em)?)(?:\s+(?:w\s+telefonie|prosz[ęe]))?[.!?]*$/i.test(low)) {
      return { type: "flashlight_control", on: false, reply: "Wyłączam latarkę." };
    }
  }

  // Natychmiastowy odczyt SMS („przeczytaj ostatniego smsa", „co przyszło w smsach", „sprawdź smsy od Anny")
  if (
    t.length <= 80 &&
    /(?:przeczytaj|odczytaj|sprawd[źz]|poka[żz]|co\s+przysz[łl]o\s+w)\s+(?:mi\s+)?(?:moje\s+|ostatni(?:e|ego|ch)?\s+)?(?:sms(?:-?[aówy])?|wiadomo[śs][ćc]i?\s+sms)/i.test(low)
  ) {
    const senderMatch = t.match(/\bsms(?:y|-?[aów]+)?\s+od\s+([a-ząćęłńóśźż0-9_.-]{2,32})/i);
    const query = senderMatch?.[1]?.trim() || undefined;
    return {
      type: "read_sms_now",
      ...(query ? { query } : {}),
      reply: query ? `Sprawdzam SMS-y od ${query}.` : "Czytam ostatnie wiadomości SMS.",
    };
  }

  // Natychmiastowe wysłanie jednoznacznego SMS-a podczas rozmowy („wyślij sms do Marka: będę za 10 minut", „wyślij sms na 600 100 200: już jadę")
  if (t.length <= 220 && !/[\r\n]/.test(t)) {
    const smsPhoneMatch = /^(?:jarvis[,\s]+)?wy[sś]lij\s+(?:mi\s+)?sms(?:a)?\s+(?:na|do|pod)\s+(?:numer\s+)?(\+?\d{7,15}|\+\d{1,3}[\s-]\d{7,12}|(?:\+\d{1,3}[\s-])?(?:\d{3}(?:[\s-]\d{3}){2}|\d{2}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}|\d{3}[\s-]\d{2}[\s-]\d{2}))\s*(?:(?:o\s+tre[sś]ci|z\s+tre[sś]ci[ąa]|tre[sś][ćc])\s*[:,-]?|[:,-])\s*(.+?)\s*$/i.exec(t);
    if (smsPhoneMatch && smsPhoneMatch[1] && smsPhoneMatch[2]) {
      const cleanedNum = smsPhoneMatch[1].replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
      const body = smsPhoneMatch[2].replace(/^["„”'«»]+|["„”'«»]+$/g, "").trim();
      if (cleanedNum.replace(/\D/g, "").length >= 7 && body && body.length <= 180 && !/\b(?:a\s+potem|i\s+potem|nast[eę]pnie)\b/i.test(body)) {
        return {
          type: "send_sms_now",
          recipient: cleanedNum,
          isPhone: true,
          body,
          reply: `Wysyłam SMS na ${cleanedNum}.`,
        };
      }
    }
    const smsContactMatch = /^(?:jarvis[,\s]+)?wy[sś]lij\s+(?:mi\s+)?sms(?:a)?\s+do\s+([a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2,28}(?:\s+[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2,28})?)\s*(?:(?:o\s+tre[sś]ci|z\s+tre[sś]ci[ąa]|tre[sś][ćc])\s*[:,-]?|:)\s*(.+?)\s*$/i.exec(t);
    if (smsContactMatch && smsContactMatch[1] && smsContactMatch[2]) {
      const recipient = smsContactMatch[1].trim();
      const body = smsContactMatch[2].replace(/^["„”'«»]+|["„”'«»]+$/g, "").trim();
      if (recipient && body && body.length <= 180 && !/\b(?:a\s+potem|i\s+potem|nast[eę]pnie)\b/i.test(body)) {
        return {
          type: "send_sms_now",
          recipient,
          isPhone: false,
          body,
          reply: `Wysyłam SMS do ${recipient}.`,
        };
      }
    }
  }

  // Natychmiastowe otwarcie wskazanej aplikacji na telefonie („otwórz aplikację WhatsApp", „uruchom aplikację YouTube")
  if (t.length <= 72) {
    const appMatch = t.match(/^(?:jarvis[,\s]+)?(?:otw[oó]rz|uruchom|w[łl][ąa]cz|odpal)\s+aplikacj[ęe]\s+(.{2,40}?)(?:\s+prosz[ęe])?[.!?]*$/i);
    if (appMatch && appMatch[1]) {
      const appName = appMatch[1].trim();
      return { type: "open_app_now", appName, reply: `Otwieram aplikację ${appName}.` };
    }
  }

  // Wyszukiwanie bezpośrednio w telefonie / Google
  if (t.length <= 88) {
    const searchMatch = t.match(/^(?:jarvis[,\s]+)?(?:wyszukaj|poszukaj|znajd[źz]|wygoogluj)\s+(?:w\s+telefonie|na\s+telefonie|w\s+google)\s+(.{2,64}?)[.!?]*$/i);
    if (searchMatch && searchMatch[1]) {
      const query = searchMatch[1].trim();
      return { type: "phone_search_now", query, reply: `Wyszukuję w telefonie: ${query}.` };
    }
  }

  // Cofnięcie ostatniej autonomicznej zmiany ustawień JARVIS-a
  if (
    t.length <= 68 &&
    /(?:cofnij|anuluj|przywr[oó][ćc])\s+(?:ostatni[ąa]\s+zmian[ęe]\s+ustawie[ńn]|poprzedni(?:e|ch)\s+ustawieni[ae])/i.test(low)
  ) {
    return { type: "rollback_settings", reply: "Cofam ostatnią zmianę ustawień." };
  }

  // Szybkie dodanie zadania głosem bez czekania na LLM („dodaj zadanie: kupić kabel", „zapisz szybkie zadanie ...")
  if (t.length <= 88) {
    const taskMatch = t.match(/^(?:jarvis[,\s]+)?(?:dodaj|zapisz)\s+(?:szybkie\s+)?zadanie[:\s,]+(.{3,76}?)[.!?]*$/i);
    if (taskMatch && taskMatch[1]) {
      const title = taskMatch[1].trim();
      return { type: "quick_task_add", title, reply: `Dodano zadanie: ${title}.` };
    }
  }

  // Przełączanie dostawcy / modelu AI głosem („przełącz na Groka / Gemini / Modal / Colab / Auto")
  if (/(prze[łl][ąa]cz|zmie[ńn]|u[żz]yj).*(grok|gemini|modal|colab|openrouter|claude|anthropic|groq|auto)/i.test(low) && t.length <= 76) {
    if (/grok/i.test(low)) return { type: "switch_provider", provider: "xai", model: "grok-3-mini", reply: "Przełączam mózg na Groka (xAI)." };
    if (/gemini/i.test(low)) return { type: "switch_provider", provider: "gemini", model: "gemini-2.5-flash", reply: "Przełączam mózg na Gemini." };
    if (/modal|colab/i.test(low)) return { type: "switch_provider", provider: "modal", reply: "Przełączam mózg na serwer GPU (Modal / Colab)." };
    if (/openrouter/i.test(low)) return { type: "switch_provider", provider: "openrouter", reply: "Przełączam na OpenRouter." };
    if (/claude|anthropic/i.test(low)) return { type: "switch_provider", provider: "anthropic", reply: "Przełączam na Claude." };
    if (/groq/i.test(low)) return { type: "switch_provider", provider: "groq", reply: "Przełączam na Groq." };
    if (/tryb\s+auto|\bna\s+auto\b/i.test(low)) return { type: "switch_provider", provider: "auto", model: "auto", reply: "Przełączam wybór modelu na tryb automatyczny." };
  }

  // Autonomia od A do Z sterowana głosem
  if (/(w[łl][ąa]cz|prze[łl][ąa]cz|uruchom).*(pe[łl]n[ąa]\s+autonomi|autonomi[ęe]\s+od\s+a\s+do\s+z|tryb\s+full)/i.test(low) && t.length <= 76) {
    return { type: "set_autonomy", profile: "FULL", reply: "Włączam pełną autonomię od A do Z." };
  }
  if (/(tryb\s+operatora|w[łl][ąa]cz\s+operatora)/i.test(low) && t.length <= 64) {
    return { type: "set_autonomy", profile: "OPERATOR", reply: "Przełączam w tryb Operatora." };
  }
  if (/(tryb\s+standardow|wy[łl][ąa]cz\s+autonomi)/i.test(low) && t.length <= 64) {
    return { type: "set_autonomy", profile: "STANDARD", reply: "Wracam do standardowego trybu z potwierdzaniem." };
  }

  // Działanie w tle (WakeWordService) sterowane głosem
  if (/(wy[łl][ąa]cz|zatrzymaj).*(dzia[łl]anie\s+w\s+tle|nas[łl]uch\s+w\s+tle|w\s+tle)/i.test(low) && t.length <= 64) {
    return { type: "toggle_background", enabled: false, reply: "Wyłączam nasłuch w tle." };
  }
  if (/(w[łl][ąa]cz|uruchom|dzia[łl]aj|nas[łl]uchuj).*(w\s+tle)/i.test(low) && t.length <= 64) {
    return { type: "toggle_background", enabled: true, reply: "Włączam nasłuch i działanie JARVIS-a w tle." };
  }

  // Zmiana głosu Colab / Modal Neural PL na żywo
  if (/(zmie[ńn]|prze[łl][ąa]cz|w[łl][ąa]cz|u[żz]yj).*(g[łl]os|lektor|m[oó]w)|g[łl]osem\s+(zofi|mark|kobie|m[ęe]sk)/i.test(low)) {
    if (/zofi|kobie|damsk|dziewczyn/i.test(low)) {
      return { type: "switch_voice", voice: "pl-PL-ZofiaNeural", reply: "Jasne, przełączam głos na Zofię." };
    }
    if (/marek|marka|m[ęe]sk|facet/i.test(low)) {
      return { type: "switch_voice", voice: "pl-PL-MarekNeural", reply: "Gotowe, wracam do głosu Marka." };
    }
  }

  // Zmiana tempa mowy na żywo
  if (/(m[oó]w|gadaj|czytaj)\s+(szybciej|wolniej|normalnie|troch[ęe]\s+szybciej|troch[ęe]\s+wolniej)/i.test(low)) {
    if (/szybciej/i.test(low)) return { type: "adjust_speed", delta: 0.12, reply: "Przyspieszam tempo mowy." };
    if (/wolniej/i.test(low)) return { type: "adjust_speed", delta: -0.12, reply: "Zwalniam tempo mowy." };
    return { type: "adjust_speed", delta: "reset", reply: "Wracam do normalnego tempa." };
  }

  // Tryb 18+ / bez filtra sterowany głosem
  if (/(wy[łl][ąa]cz|zako[ńn]cz)\s+.*(bez\s+filtr|18\+|cenzur|nieocenzurow)/i.test(low) && t.length <= 72) {
    return { type: "toggle_unfiltered", enabled: false, reply: "Wracam do standardowego trybu rozmowy." };
  }
  if (/((w[łl][ąa]cz|prze[łl][ąa]cz|wejd[źz]\s+w)\s+.*(bez\s+filtr|18\+|nieocenzurow)|zdejmij\s+cenzur[ęe]|tryb\s+(bez\s+filtr|18\+))/i.test(low) && t.length <= 72) {
    return { type: "toggle_unfiltered", enabled: true, reply: "Tryb 18+ bez filtra aktywny — rozmawiamy swobodnie." };
  }

  // Zmiana persony rozmowy na żywo
  if (/(tryb|prze[łl][ąa]cz|zmie[ńn]|wejd[źz]\s+w)\s+.*(polimat|kumpel|kumpl|mentor|anio[łl]|in[żz]ynier)/i.test(low)) {
    if (/polimat/i.test(low)) return { type: "switch_persona", persona: "polymath", reply: "Przełączam na tryb Polimaty — łączymy głęboką wiedzę." };
    if (/mentor|anio[łl]/i.test(low)) return { type: "switch_persona", persona: "mentor", reply: "Jestem w trybie Mentora. Mów śmiało, co masz w głowie." };
    if (/in[żz]ynier/i.test(low)) return { type: "switch_persona", persona: "engineer", reply: "Tryb Inżyniera aktywny — jedziemy z konkretem." };
    if (/kumpel|kumpl/i.test(low)) return { type: "switch_persona", persona: "natural", reply: "Wracam na luz, tryb Kumpla aktywny." };
  }

  // Zmiana tempa domykania tury (cierpliwość pauz)
  if (/(nie przerywaj|daj mi pomy[śs]le[ćc]|poczekaj d[łl]u[żz]ej|tryb spokojny)/i.test(low) && t.length <= 64) {
    return { type: "set_pacing", pacing: "patient", reply: "Włączam spokojny rytm — dam Ci więcej czasu na pauzy w trakcie myśli." };
  }
  if (/(odpowiadaj szybciej|tryb b[łl]yskawiczny|kr[oó]tsza pauza)/i.test(low) && t.length <= 64) {
    return { type: "set_pacing", pacing: "fast", reply: "Włączam błyskawiczny rytm odpowiedzi." };
  }

  // Szybkie zapamiętywanie faktu w trakcie rozmowy głosowej
  const memMatch = t.match(/^(?:jarvis[,\s]+)?zapami[ęe]taj(?:[,\s]+(?:sobie|[żz]e|to))*[,:\s]+(.{4,220})$/i);
  if (memMatch && memMatch[1]) {
    const fact = memMatch[1].trim().replace(/[.?!]+$/, "");
    if (fact.length >= 4) {
      return { type: "remember_fact", fact, reply: `Zapamiętałem: ${fact}.` };
    }
  }

  // Sygnał wizyjny (nie blokuje LLM — informuje, że warto dołączyć świeżą klatkę z kamery!)
  if (/(sp[oó]jrz|popatrz|zobacz|co\s+(?:tu\s+)?widzisz|na\s+kamerze|przed\s+sob[ąa]|co\s+trzymam|przeczytaj\s+to|co\s+jest\s+na\s+(?:tym|zdj[ęe]ciu|ekranie|p[łl]ytce))/i.test(low)) {
    return { type: "vision_look" };
  }

  return null;
}

export interface LiveFollowUpChip {
  label: string;
  prompt: string;
}

/**
 * Pure: po każdej odpowiedzi JARVIS-a podsuwa 3 trafne, kontekstowe 1-klik kontynuacje rozmowy (0 ms, 0 kosztów LLM).
 */
export function suggestLiveFollowUps(lastAssistantText: string, persona: LivePersona = "natural"): LiveFollowUpChip[] {
  const txt = String(lastAssistantText || "").trim();
  const low = txt.toLowerCase();
  if (!txt) return [];

  if (/(b[łl][ąa]d|kod|stm32|esp32|api|gpu|vram|serwer|funkcj|algorytm|uk[łl]ad|napi[ęe]ci|rezystor)/i.test(low) || persona === "engineer") {
    return [
      { label: "🔧 Konkretny krok #1", prompt: "Daj mi jeden najprostszy, konkretny krok, od którego mam zacząć teraz." },
      { label: "⚠ Co może pójść nie tak?", prompt: "Jakie jest najczęstsze ukryte ryzyko albo pułapka w tym rozwiązaniu?" },
      { label: "⚡ Szybsza alternatywa", prompt: "Czy istnieje prostsza albo wydajniejsza droga, żeby osiągnąć to samo?" },
    ];
  }

  if (/(decyzj|plan|cel|stres|zm[ęe]cz|wyb[oó]r|warto|priorytet)/i.test(low) || persona === "mentor") {
    return [
      { label: "🎯 1 mały krok na dziś", prompt: "Zamień to w jeden mały, konkretny krok, który zrobię w 15 minut." },
      { label: "😈 Podważ moje założenie", prompt: "Wejdź w rolę adwokata diabła — gdzie mogę sam siebie oszukiwać?" },
      { label: "🧠 Zapamiętaj ten wniosek", prompt: `Zapamiętaj, że mój główny wniosek to: ${txt.slice(0, 120)}` },
    ];
  }

  if (persona === "polymath") {
    return [
      { label: "🔍 Mechanizm głębiej", prompt: "Wejdź poziom głębiej — jaki dokładny mechanizm tym steruje?" },
      { label: "🌍 Przykład z innej dziedziny", prompt: "Pokaż nieoczywistą analogię tego samego zjawiska w zupełnie innej dziedzinie." },
      { label: "♟ Efekt drugiego rzędu", prompt: "Jakie będą nieoczywiste skutki drugiego rzędu, jeśli zastosuję to w praktyce?" },
    ];
  }

  return [
    { label: "🔥 Rozwiń to", prompt: "Ciekawe — rozwiń ten wątek konkretnym przykładem z życia." },
    { label: "😈 Kontrargument", prompt: "A teraz spójrz na to z całkiem przeciwnej strony — jaki jest najmocniejszy kontrargument?" },
    { label: "⚡ Zastosuj u mnie", prompt: "Jak mogę to realnie wykorzystać dla siebie już dzisiaj?" },
  ];
}

export type BlobSynthesizer = (sentence: string, signal: AbortSignal) => Promise<Blob | null>;
export type BlobPlayer = (blob: Blob, signal: AbortSignal) => Promise<boolean>;

export interface LiveNeuralSynthResolution {
  engine: string;
  synth: BlobSynthesizer;
}

function resolveModalVoiceApiKey(raw?: string): string | undefined {
  const parts = String(raw || "")
    .split(/[\r\n,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts.find((p) => /^jvllm_/i.test(p)) || parts[0];
}

/**
 * Wybiera aktywny silnik syntezy neuronowej zwracający `Blob` (do 0-ms pipelined prefetchu)
 * z dynamiczną mikro-prozodią emocjonalną per zdanie (Colab Neural / Modal Voice / ElevenLabs / OpenAI).
 */
export function resolveLiveNeuralSynthesizer(
  settings: Settings,
  prosody: LiveProsody,
  voiceOverride?: string,
): LiveNeuralSynthResolution | null {
  if (isNavigatorOffline()) return null;
  const mode = resolveVoiceEngine(settings);
  const effectiveRate = prosody.rate || settings.voiceRate || 1.0;
  const preferredPlVoice = voiceOverride || settings.colabTtsVoice || "pl-PL-MarekNeural";

  if (mode === "eleven" && settings.elevenLabsApiKey && settings.elevenLabsVoiceId && budgetGateExternal("elevenlabs").allowed) {
    const modelId = settings.elevenLabsModel || "eleven_flash_v2_5";
    return {
      engine: `ElevenLabs ${modelId === "eleven_flash_v2_5" ? "Flash" : "v2"}`,
      synth: (sentence, signal) =>
        synthesizeElevenLabsChunk(sentence, {
          apiKey: settings.elevenLabsApiKey,
          voiceId: settings.elevenLabsVoiceId,
          modelId,
          stability: settings.elevenStability,
          style: settings.elevenStyle,
          signal,
        }),
    };
  }

  if (mode === "openai" && settings.openaiTtsApiKey?.trim() && budgetGateExternal("openai-tts").allowed) {
    const model = settings.openaiTtsModel || "gpt-4o-mini-tts";
    return {
      engine: `OpenAI ${settings.openaiTtsVoice || "onyx"}`,
      synth: (sentence, signal) => {
        const emo = resolveSentenceEmotionProsody(sentence, { ...prosody, rate: effectiveRate });
        return synthesizeOpenAiTtsChunk(sentence, {
          apiKey: settings.openaiTtsApiKey || "",
          model,
          voice: settings.openaiTtsVoice || "onyx",
          speed: emo.rate,
          signal,
        });
      },
    };
  }

  // Priorytet dla Colab Neural PL (0 zł, bez dodatkowych kluczy) także w trybie "modal", gdy tunel Colab jest aktywny
  if (isColabVoiceTtsReady() && (mode === "system" || mode === "gemini" || mode === "modal")) {
    return {
      engine: /zofia/i.test(preferredPlVoice) ? "Colab Neural Zofia" : "Colab Neural Marek",
      synth: (sentence, signal) => {
        const emo = resolveSentenceEmotionProsody(sentence, { ...prosody, rate: effectiveRate });
        return synthesizeColabTtsChunk(sentence, {
          voice: preferredPlVoice,
          speed: emo.rate,
          pitchHz: emo.pitchHz,
          signal,
        });
      },
    };
  }

  // Modal Voice (deploy/modal_voice.py): szybki Edge Neural PL (~200 ms) zamiast wolnego Gemini REST TTS!
  // Aktywny w trybie "modal" (także bez klucza) oraz w "gemini" / "system" gdy skonfigurowano Modal Voice i klucz Modal.
  const modalApiKey = resolveModalVoiceApiKey(settings.keys?.modal);
  const modalVoiceUrl = String(settings.modalVoiceUrl || "").trim();
  const modalPreferred =
    !settings.onDeviceOnly &&
    settings.provider === "modal" &&
    /\.modal\.run/i.test(modalVoiceUrl) &&
    settings.voiceMode !== "local";
  if (
    modalVoiceUrl &&
    (mode === "modal" ||
      (mode === "local" && modalPreferred) ||
      ((mode === "gemini" || (mode === "system" && !isColabVoiceTtsReady())) && (Boolean(modalApiKey) || modalPreferred))) &&
    budgetGate("modal", "modal-voice").allowed
  ) {
    return {
      engine: /zofia/i.test(preferredPlVoice) ? "Modal Voice · Zofia" : "Modal Voice · Marek",
      synth: (sentence, signal) => {
        const emo = resolveSentenceEmotionProsody(sentence, { ...prosody, rate: effectiveRate });
        return synthesizeModalVoiceTtsChunk(sentence, {
          modalVoiceUrl: settings.modalVoiceUrl || "",
          apiKey: modalApiKey,
          language: "pl",
          voice: preferredPlVoice,
          speed: emo.rate,
          pitchHz: emo.pitchHz,
          exaggeration: emo.exaggeration,
          signal,
        });
      },
    };
  }

  return null;
}

/**
 * Domyślny odtwarzacz Blob audio z bezpośrednim wyjściem HTMLAudioElement (nigdy nie przekierowuje
 * przez AudioContext.createMediaElementSource, który w Android WebView potrafi wyciszyć audio!).
 */
export function playAudioBlobWithMeter(
  blob: Blob,
  signal: AbortSignal,
  playbackRate = 1.0,
  maxFallbackMs = 45_000,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    void unlockAudioContext();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    if (playbackRate !== 1.0 && Number.isFinite(playbackRate)) {
      audio.playbackRate = Math.max(0.7, Math.min(1.5, playbackRate));
    }
    let done = false;
    let rafId = 0;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      if (maxTimer !== null) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      signal.removeEventListener("abort", onAbort);
      try { audio.pause(); } catch { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      if (typeof cancelAnimationFrame === "function" && rafId) cancelAnimationFrame(rafId);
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
    const onAbort = () => finish(false);
    signal.addEventListener("abort", onAbort, { once: true });
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);

    // Płynna obwiednia wizualizacji orba bez podpinania AudioContext.createMediaElementSource
    let envPhase = 0.6;
    const tickEnv = () => {
      if (done) return;
      if (!audio.paused && !audio.ended) {
        envPhase += 0.22;
        const v = 0.28 + 0.38 * Math.abs(Math.sin(envPhase)) * (0.65 + 0.35 * Math.sin(envPhase * 2.1));
        setLevel(Math.min(1, v));
      } else {
        setLevel(0);
      }
      rafId = requestAnimationFrame(tickEnv);
    };
    if (typeof requestAnimationFrame === "function") tickEnv();

    try {
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => finish(false));
    } catch {
      finish(false);
    }
  });
}

interface PipelineEntry {
  text: string;
  blobPromise: Promise<Blob | null> | null;
}

/**
 * Zero-gap strumieniowa kolejka TTS dla generowania token-po-tokenie:
 * - Kiedy model wygeneruje zdanie N, od razu startuje synteza audio w tle (prefetch równoległy!).
 * - Odtwarzacz pobiera gotowe Bloby jeden po drugim z 0 ms przerwy między zdaniami.
 * - Jeśli synteza neuronowa nie jest dostępna lub zawiedzie — płynnie przełącza zdanie na `fallbackSpeak`.
 * - `cancel()` przerywa wszystkie aktywne fetch i odtwarzanie w < 5 ms (barge-in!).
 */
export class ProgressiveSpeechPipeline {
  private readonly controller = new AbortController();
  private readonly queue: PipelineEntry[] = [];
  private drainPromise: Promise<void> | null = null;
  private cancelled = false;
  private neuralDisabled = false;
  private firstAudioEmitted = false;
  private spokenCount = 0;

  constructor(
    private opts: {
      synth?: BlobSynthesizer | null;
      engineName?: string;
      playBlob?: BlobPlayer;
      fallbackSpeak: (sentence: string) => Promise<void>;
      prepareText?: (raw: string) => string;
      onFirstAudio?: (engine: string) => void;
    },
  ) {}

  get hasStarted(): boolean {
    return this.spokenCount > 0 || this.queue.length > 0 || this.drainPromise !== null;
  }

  get isCancelled(): boolean {
    return this.cancelled;
  }

  push(rawSentence: string): void {
    if (this.cancelled) return;
    const text = (this.opts.prepareText ? this.opts.prepareText(rawSentence) : rawSentence).trim();
    if (!text) return;

    // Natychmiastowy prefetch w tle — zdanie #2 i #3 pobierają audio ZANIM zdanie #1 skończy grać!
    const blobPromise =
      !this.neuralDisabled && this.opts.synth
        ? this.opts.synth(text, this.controller.signal).catch(() => null)
        : null;

    this.queue.push({ text, blobPromise });
    if (!this.drainPromise) {
      this.drainPromise = this.drain();
    }
  }

  private async drain(): Promise<void> {
    const play = this.opts.playBlob || ((blob, sig) => playAudioBlobWithMeter(blob, sig));
    while (!this.cancelled && this.queue.length > 0) {
      const item = this.queue.shift()!;
      if (this.cancelled) break;
      let playedNeural = false;
      if (item.blobPromise && !this.neuralDisabled) {
        const blob = await item.blobPromise;
        if (this.cancelled) break;
        if (blob) {
          if (!this.firstAudioEmitted) {
            this.firstAudioEmitted = true;
            this.opts.onFirstAudio?.(this.opts.engineName || "Neural TTS");
          }
          this.spokenCount += 1;
          playedNeural = await play(blob, this.controller.signal);
          if (this.cancelled) break;
          if (!playedNeural) {
            this.neuralDisabled = true;
          }
        } else if (this.spokenCount === 0) {
          // Pierwszy chunk neuronowy zawiódł → wyłącz neural w tej turze i przejdź na niezawodny fallback
          this.neuralDisabled = true;
        }
      }
      if (!playedNeural && !this.cancelled) {
        if (!this.firstAudioEmitted) {
          this.firstAudioEmitted = true;
          this.opts.onFirstAudio?.("System / Fallback TTS");
        }
        this.spokenCount += 1;
        try {
          await this.opts.fallbackSpeak(item.text);
        } catch {
          /* brak TTS na urządzeniu */
        }
      }
    }
    this.drainPromise = null;
  }

  /** Poczekaj na wybrzmienie wszystkich zakolejkowanych zdań. */
  async finish(): Promise<void> {
    while (this.drainPromise && !this.cancelled) {
      await this.drainPromise;
    }
  }

  /** Natychmiastowe przerwanie (Barge-In): anuluje wszystkie fetch w locie i zatrzymuje audio. */
  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.queue.length = 0;
    try {
      this.controller.abort();
    } catch {
      /* ignore */
    }
  }
}
