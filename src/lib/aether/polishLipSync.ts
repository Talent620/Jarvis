/**
 * JARVIS AETHER OMNIVERSE — Polski Lip-Sync i Fonemizacja Kontekstowa (Etap A2).
 *
 * Priorytet zgodny z wymaganiami:
 *  1. Rzeczywiste znaczniki fonemów / wyrównania (jeśli dostarczone przez TTS/Piper),
 *  2. Kontekstowa fonemizacja języka polskiego (wieloznaki `dzi`, `dź`, `dż`, `sz`, `cz`, `rz`, `ch`,
 *     zmiękczenia `si`, `ci`, `zi`, `ni`, nosówki `ą`, `ę`, `ó`, `u`, `ł`, `w`, zbitki spółgłoskowe),
 *  3. Korekta amplitudą/energią odtwarzanego audio (RMS) w synchronizacji z zegarem audio + barge-in.
 * 100% ES2019 safe.
 */
import type { PolishVisemeId, VisemeEvent } from "./types";

export interface LipSyncTimeline {
  text: string;
  source: "external_alignment" | "polish_phonemizer";
  totalDurationMs: number;
  events: VisemeEvent[];
}

export interface SampledLipState {
  viseme: PolishVisemeId;
  phoneme: string;
  jawOpen: number;
  lipRound: number;
  lipWide: number;
}

const VISEME_SHAPES: Record<PolishVisemeId, { jawOpen: number; lipRound: number; lipWide: number }> = {
  SIL: { jawOpen: 0.02, lipRound: 0, lipWide: 0.1 },
  AA: { jawOpen: 0.85, lipRound: 0.1, lipWide: 0.45 },
  EE: { jawOpen: 0.45, lipRound: 0.05, lipWide: 0.85 },
  OO_UU: { jawOpen: 0.42, lipRound: 0.92, lipWide: 0.05 },
  NASAL_ON: { jawOpen: 0.56, lipRound: 0.72, lipWide: 0.15 },
  NASAL_EN: { jawOpen: 0.52, lipRound: 0.25, lipWide: 0.62 },
  BILABIAL_MBP: { jawOpen: 0.0, lipRound: 0.15, lipWide: 0.2 },
  LABIODENTAL_FW: { jawOpen: 0.18, lipRound: 0.25, lipWide: 0.35 },
  ALVEOLAR_SZCZ: { jawOpen: 0.24, lipRound: 0.55, lipWide: 0.28 },
  DENTAL_TDN: { jawOpen: 0.26, lipRound: 0.12, lipWide: 0.55 },
  PALATAL_SCZ: { jawOpen: 0.3, lipRound: 0.22, lipWide: 0.75 },
  VELAR_KGCH: { jawOpen: 0.38, lipRound: 0.18, lipWide: 0.4 },
};

interface PhonemeToken {
  phoneme: string;
  viseme: PolishVisemeId;
  durationMs: number;
}

/**
 * Konwertuje polski tekst na sekwencję fonemów i wizemów z obsługą wieloznaków,
 * zmiękczeń i zbitek spółgłoskowych.
 */
export function phonemizePolishText(text: string): PhonemeToken[] {
  const clean = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  const tokens: PhonemeToken[] = [];
  let i = 0;

  while (i < clean.length) {
    const c1 = clean[i];
    const c2 = clean.slice(i, i + 2);
    const c3 = clean.slice(i, i + 3);

    if (c1 === " ") {
      tokens.push({ phoneme: "_", viseme: "SIL", durationMs: 55 });
      i += 1;
      continue;
    }
    if (c1 === "," || c1 === ";" || c1 === ":") {
      tokens.push({ phoneme: ",", viseme: "SIL", durationMs: 140 });
      i += 1;
      continue;
    }
    if (c1 === "." || c1 === "!" || c1 === "?") {
      tokens.push({ phoneme: ".", viseme: "SIL", durationMs: 230 });
      i += 1;
      continue;
    }

    // Trójznak `dzi` (zmiękczone dź przed samogłoską)
    if (c3 === "dzi") {
      tokens.push({ phoneme: "dź", viseme: "PALATAL_SCZ", durationMs: 85 });
      i += 3;
      continue;
    }
    // Dwuznaki
    if (c2 === "dż" || c2 === "sz" || c2 === "cz" || c2 === "rz") {
      tokens.push({ phoneme: c2, viseme: "ALVEOLAR_SZCZ", durationMs: 85 });
      i += 2;
      continue;
    }
    if (c2 === "dź" || c2 === "si" || c2 === "ci" || c2 === "zi" || c2 === "ni") {
      tokens.push({ phoneme: c2, viseme: "PALATAL_SCZ", durationMs: 80 });
      i += 2;
      continue;
    }
    if (c2 === "dz") {
      tokens.push({ phoneme: "dz", viseme: "DENTAL_TDN", durationMs: 75 });
      i += 2;
      continue;
    }
    if (c2 === "ch") {
      tokens.push({ phoneme: "ch", viseme: "VELAR_KGCH", durationMs: 75 });
      i += 2;
      continue;
    }

    // Pojedyncze głoski polskie
    if (c1 === "a") {
      tokens.push({ phoneme: "a", viseme: "AA", durationMs: 105 });
    } else if (c1 === "ą") {
      tokens.push({ phoneme: "ą", viseme: "NASAL_ON", durationMs: 120 });
    } else if (c1 === "e" || c1 === "i" || c1 === "y") {
      tokens.push({ phoneme: c1, viseme: "EE", durationMs: 95 });
    } else if (c1 === "ę") {
      tokens.push({ phoneme: "ę", viseme: "NASAL_EN", durationMs: 110 });
    } else if (c1 === "o" || c1 === "ó" || c1 === "u") {
      tokens.push({ phoneme: c1, viseme: "OO_UU", durationMs: 105 });
    } else if (c1 === "ł") {
      // Polskie "ł" wargowo-miękkopodniebienne [w] -> zaokrąglenie warg
      tokens.push({ phoneme: "ł", viseme: "OO_UU", durationMs: 75 });
    } else if (c1 === "w" || c1 === "f") {
      tokens.push({ phoneme: c1, viseme: "LABIODENTAL_FW", durationMs: 70 });
    } else if (c1 === "m" || c1 === "b" || c1 === "p") {
      tokens.push({ phoneme: c1, viseme: "BILABIAL_MBP", durationMs: 72 });
    } else if (c1 === "ś" || c1 === "ć" || c1 === "ź" || c1 === "ń" || c1 === "j") {
      tokens.push({ phoneme: c1, viseme: "PALATAL_SCZ", durationMs: 74 });
    } else if (c1 === "ż") {
      tokens.push({ phoneme: "ż", viseme: "ALVEOLAR_SZCZ", durationMs: 80 });
    } else if (c1 === "k" || c1 === "g" || c1 === "h") {
      tokens.push({ phoneme: c1, viseme: "VELAR_KGCH", durationMs: 70 });
    } else if (c1 === "s" || c1 === "z" || c1 === "c" || c1 === "t" || c1 === "d" || c1 === "n" || c1 === "l" || c1 === "r") {
      tokens.push({ phoneme: c1, viseme: "DENTAL_TDN", durationMs: 65 });
    }

    i += 1;
  }

  return tokens;
}

/**
 * Buduje pełną oś czasu lip-syncu (priorytet: rzeczywiste znaczniki czasu z TTS, inaczej fonemizator PL).
 */
export function buildPolishLipSyncTimeline(params: {
  text: string;
  externalMarkers?: Array<{ phoneme: string; startMs: number; endMs: number; viseme?: PolishVisemeId }>;
  speakingRate?: number;
}): LipSyncTimeline {
  const rate = Math.max(0.5, Math.min(2.0, Number(params.speakingRate) || 1.0));
  if (Array.isArray(params.externalMarkers) && params.externalMarkers.length > 0) {
    const events: VisemeEvent[] = params.externalMarkers.map((mk) => {
      const mapped = mk.viseme || (phonemizePolishText(mk.phoneme)[0]?.viseme ?? "AA");
      const sh = VISEME_SHAPES[mapped];
      return {
        viseme: mapped,
        phoneme: mk.phoneme,
        startMs: mk.startMs,
        endMs: mk.endMs,
        jawOpen: sh.jawOpen,
        lipRound: sh.lipRound,
        lipWide: sh.lipWide,
      };
    });
    const lastEnd = events[events.length - 1]?.endMs || 0;
    return {
      text: params.text,
      source: "external_alignment",
      totalDurationMs: lastEnd,
      events,
    };
  }

  const tokens = phonemizePolishText(params.text);
  const events: VisemeEvent[] = [];
  let cursor = 0;

  // Wykrywanie zbitek spółgłoskowych w celu lekkiego wygładzenia tempa
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const isPrevConsonant = i > 0 && tokens[i - 1].viseme !== "AA" && tokens[i - 1].viseme !== "EE" && tokens[i - 1].viseme !== "OO_UU" && tokens[i - 1].viseme !== "SIL";
    const isCurConsonant = tok.viseme !== "AA" && tok.viseme !== "EE" && tok.viseme !== "OO_UU" && tok.viseme !== "SIL";
    const clusterFactor = isPrevConsonant && isCurConsonant ? 0.85 : 1.0;
    const dur = Math.round((tok.durationMs * clusterFactor) / rate);
    const sh = VISEME_SHAPES[tok.viseme];
    events.push({
      viseme: tok.viseme,
      phoneme: tok.phoneme,
      startMs: cursor,
      endMs: cursor + dur,
      jawOpen: sh.jawOpen,
      lipRound: sh.lipRound,
      lipWide: sh.lipWide,
    });
    cursor += dur;
  }

  return {
    text: params.text,
    source: "polish_phonemizer",
    totalDurationMs: cursor,
    events,
  };
}

/**
 * Próbkuje stan ust w oparciu o rzeczywisty zegar odtwarzania audio (`audioClockMs`)
 * oraz opcjonalną energię audio RMS (`rmsEnergy` koryguje wyłącznie amplitudę, nie rozpoznaje fonemów).
 */
export function sampleVisemeAt(
  timeline: LipSyncTimeline | null,
  audioClockMs: number,
  rmsEnergy?: number,
): SampledLipState {
  if (!timeline || timeline.events.length === 0 || audioClockMs < 0 || audioClockMs > timeline.totalDurationMs) {
    return { viseme: "SIL", phoneme: "_", ...VISEME_SHAPES.SIL };
  }

  for (let i = 0; i < timeline.events.length; i++) {
    const ev = timeline.events[i];
    if (audioClockMs >= ev.startMs && audioClockMs <= ev.endMs) {
      const envGain = typeof rmsEnergy === "number" ? Math.max(0.25, Math.min(1.25, 0.45 + rmsEnergy * 1.1)) : 1;
      return {
        viseme: ev.viseme,
        phoneme: ev.phoneme,
        jawOpen: Math.min(1, ev.jawOpen * envGain),
        lipRound: ev.lipRound,
        lipWide: ev.lipWide,
      };
    }
  }
  return { viseme: "SIL", phoneme: "_", ...VISEME_SHAPES.SIL };
}

/** Natychmiastowe zerowanie aparatu mowy podczas barge-in użytkownika. */
export function bargeInReset(): SampledLipState {
  return { viseme: "SIL", phoneme: "_", jawOpen: 0, lipRound: 0, lipWide: 0.1 };
}
