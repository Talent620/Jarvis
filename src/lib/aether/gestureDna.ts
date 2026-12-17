/**
 * JARVIS AETHER OMNIVERSE — Gesture DNA & Ritual Engine (Etap A2).
 *
 * Przechowuje gesty i rytuały jako czyste struktury danych (keyframes + metadane),
 * wspiera kompozycję z języka naturalnego („zrób go wolniej”, „połącz go z ukłonem”,
 * „nazwij go powitanie”) oraz trwały zapis w istniejącym World Brain za świadomą zgodą.
 * 100% ES2019 safe.
 */
import type { GestureDefinition, GestureKeyframe, RitualDefinition } from "./types";

export const BUILTIN_GESTURES: Record<string, GestureDefinition> = {
  WAVE: {
    id: "gesture_wave",
    name: "Machanie powitalne",
    version: 1,
    durationMs: 1400,
    tags: ["powitanie", "wave", "hello"],
    description: "Uniesienie prawej dłoni na wysokość barku z dwukrotnym płynnym ruchem powitalnym.",
    keyframes: [
      { atMs: 0, rightHandTarget: { x: 0.28, y: 0.88, z: 0.18 }, rightCurl: 0.35, headYaw: 0 },
      { atMs: 350, rightHandTarget: { x: 0.38, y: 1.32, z: 0.24 }, rightCurl: 0.08, browLift: 0.22 },
      { atMs: 700, rightHandTarget: { x: 0.45, y: 1.36, z: 0.24 }, rightCurl: 0.06, headYaw: 0.05 },
      { atMs: 1050, rightHandTarget: { x: 0.34, y: 1.33, z: 0.24 }, rightCurl: 0.08, headYaw: -0.04 },
      { atMs: 1400, rightHandTarget: { x: 0.28, y: 0.88, z: 0.18 }, rightCurl: 0.3, headYaw: 0 },
    ],
  },
  THUMBS_UP: {
    id: "gesture_thumbs_up",
    name: "Kciuk w górę",
    version: 1,
    durationMs: 1100,
    tags: ["ok", "sukces", "kciuk", "thumbs_up"],
    description: "Aprobujący gest prawej dłoni z uniesionym kciukiem i lekkim skinieniem głowy.",
    keyframes: [
      { atMs: 0, rightHandTarget: { x: 0.28, y: 0.88, z: 0.18 }, thumbsUpRight: true },
      { atMs: 420, rightHandTarget: { x: 0.31, y: 1.15, z: 0.34 }, thumbsUpRight: true, headPitch: -0.08, browLift: 0.25 },
      { atMs: 850, rightHandTarget: { x: 0.31, y: 1.15, z: 0.34 }, thumbsUpRight: true, headPitch: 0 },
      { atMs: 1100, rightHandTarget: { x: 0.28, y: 0.88, z: 0.18 }, thumbsUpRight: false },
    ],
  },
  POINT: {
    id: "gesture_point",
    name: "Wskazanie precyzyjne",
    version: 1,
    durationMs: 1200,
    tags: ["wskaż", "pokaż", "point"],
    description: "Wyprostowanie prawego palca wskazującego w kierunku celu przy wsparciu wzroku.",
    keyframes: [
      { atMs: 0, rightHandTarget: { x: 0.28, y: 0.9, z: 0.2 }, pointIndexRight: true },
      { atMs: 500, rightHandTarget: { x: 0.35, y: 1.12, z: 0.44 }, pointIndexRight: true, browLift: 0.15 },
      { atMs: 1200, rightHandTarget: { x: 0.35, y: 1.12, z: 0.44 }, pointIndexRight: true },
    ],
  },
  BOW: {
    id: "gesture_bow",
    name: "Ukłon dworski",
    version: 1,
    durationMs: 1300,
    tags: ["ukłon", "bow", "szacunek"],
    description: "Płynny skłon głowy i tułowia połączony z otwarciem lewej dłoni.",
    keyframes: [
      { atMs: 0, headPitch: 0, torsoTwist: 0, leftHandTarget: { x: -0.27, y: 0.86, z: 0.16 } },
      { atMs: 600, headPitch: -0.24, torsoTwist: 0.08, leftHandTarget: { x: -0.18, y: 1.0, z: 0.25 }, leftCurl: 0.12 },
      { atMs: 1300, headPitch: 0, torsoTwist: 0, leftHandTarget: { x: -0.27, y: 0.86, z: 0.16 } },
    ],
  },
  HOLO_PRESENT: {
    id: "gesture_holo_present",
    name: "Prezentacja Holo Hands",
    version: 1,
    durationMs: 1200,
    tags: ["holo", "prezentacja", "warsztat"],
    description: "Uniesienie dłoni prezentacyjnej w pozycji projekcji obiektu na kotwicy RightHandHoloAnchor.",
    keyframes: [
      { atMs: 0, rightHandTarget: { x: 0.28, y: 0.88, z: 0.18 }, rightCurl: 0.2 },
      { atMs: 550, rightHandTarget: { x: 0.26, y: 1.06, z: 0.36 }, rightCurl: 0.08, leftHandTarget: { x: -0.24, y: 0.96, z: 0.28 } },
      { atMs: 1200, rightHandTarget: { x: 0.26, y: 1.06, z: 0.36 }, rightCurl: 0.08 },
    ],
  },
};

export const BUILTIN_RITUALS: RitualDefinition[] = [
  {
    id: "ritual_hello",
    trigger: "HELLO",
    gestureIds: ["gesture_wave"],
    worldHint: "THE_PRESENCE_CHAMBER",
    spokenLine: "Witaj. Komora AETHER jest gotowa do pracy.",
  },
  {
    id: "ritual_goodbye",
    trigger: "GOODBYE",
    gestureIds: ["gesture_bow"],
    spokenLine: "Do zobaczenia. Zapisuję stan przestrzeni roboczej.",
  },
  {
    id: "ritual_success",
    trigger: "SUCCESS",
    gestureIds: ["gesture_thumbs_up"],
    spokenLine: "Zadanie zweryfikowane pomyślnie.",
  },
  {
    id: "ritual_focus",
    trigger: "FOCUS",
    gestureIds: ["gesture_point"],
    worldHint: "THE_CODE_REALM",
  },
  {
    id: "ritual_confirmation",
    trigger: "CONFIRMATION",
    gestureIds: ["gesture_thumbs_up"],
  },
  {
    id: "ritual_demonstration",
    trigger: "DEMONSTRATION",
    gestureIds: ["gesture_holo_present"],
    worldHint: "THE_HOLO_WORKSHOP",
  },
];

/** Skaluje tempo gestu („zrób go wolniej” -> factor > 1, „szybciej” -> factor < 1). */
export function scaleGestureSpeed(gesture: GestureDefinition, factor: number): GestureDefinition {
  const safeFactor = Math.max(0.4, Math.min(3.0, Number(factor) || 1));
  return {
    ...gesture,
    version: gesture.version + 1,
    durationMs: Math.round(gesture.durationMs * safeFactor),
    keyframes: gesture.keyframes.map((kf) => ({
      ...kf,
      atMs: Math.round(kf.atMs * safeFactor),
    })),
  };
}

/** Łączy dwa gesty sekwencyjnie w jeden złożony gest (np. machanie + ukłon). */
export function combineGestures(first: GestureDefinition, second: GestureDefinition, newName: string): GestureDefinition {
  const offsetMs = first.durationMs;
  const shiftedSecond: GestureKeyframe[] = second.keyframes.map((kf) => ({
    ...kf,
    atMs: kf.atMs + offsetMs,
  }));
  return {
    id: `gesture_${Date.now().toString(36)}`,
    name: newName || `${first.name} + ${second.name}`,
    version: 1,
    durationMs: first.durationMs + second.durationMs,
    tags: [...first.tags, ...second.tags],
    description: `Złożenie gestów: ${first.name} -> ${second.name}`,
    keyframes: [...first.keyframes, ...shiftedSecond],
  };
}

function lerpNum(a: number | undefined, b: number | undefined, t: number, fallback: number): number {
  const va = typeof a === "number" ? a : fallback;
  const vb = typeof b === "number" ? b : va;
  return va + (vb - va) * t;
}

/** Próbkuje klatkę pośrednią (interpolacja liniowa) z definicji gestu w czasie `elapsedMs`. */
export function sampleGestureAt(gesture: GestureDefinition, elapsedMs: number): GestureKeyframe {
  const kfs = gesture.keyframes;
  if (!kfs.length) return { atMs: 0 };
  const clamped = Math.max(0, Math.min(gesture.durationMs, elapsedMs));
  if (clamped <= kfs[0].atMs) return kfs[0];
  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i];
    const k1 = kfs[i + 1];
    if (clamped >= k0.atMs && clamped <= k1.atMs) {
      const span = Math.max(1, k1.atMs - k0.atMs);
      const t = (clamped - k0.atMs) / span;
      const lh0 = k0.leftHandTarget;
      const lh1 = k1.leftHandTarget || lh0;
      const rh0 = k0.rightHandTarget;
      const rh1 = k1.rightHandTarget || rh0;
      return {
        atMs: clamped,
        headYaw: lerpNum(k0.headYaw, k1.headYaw, t, 0),
        headPitch: lerpNum(k0.headPitch, k1.headPitch, t, 0),
        headRoll: lerpNum(k0.headRoll, k1.headRoll, t, 0),
        browLift: lerpNum(k0.browLift, k1.browLift, t, 0.05),
        torsoTwist: lerpNum(k0.torsoTwist, k1.torsoTwist, t, 0),
        rightCurl: lerpNum(k0.rightCurl, k1.rightCurl, t, 0.25),
        leftCurl: lerpNum(k0.leftCurl, k1.leftCurl, t, 0.25),
        pointIndexRight: Boolean(t < 0.5 ? k0.pointIndexRight : k1.pointIndexRight),
        thumbsUpRight: Boolean(t < 0.5 ? k0.thumbsUpRight : k1.thumbsUpRight),
        leftHandTarget: lh0 && lh1
          ? {
              x: lh0.x + (lh1.x - lh0.x) * t,
              y: lh0.y + (lh1.y - lh0.y) * t,
              z: lh0.z + (lh1.z - lh0.z) * t,
            }
          : lh0,
        rightHandTarget: rh0 && rh1
          ? {
              x: rh0.x + (rh1.x - rh0.x) * t,
              y: rh0.y + (rh1.y - rh0.y) * t,
              z: rh0.z + (rh1.z - rh0.z) * t,
            }
          : rh0,
      };
    }
  }
  return kfs[kfs.length - 1];
}

export function exportGestureJson(gesture: GestureDefinition): string {
  return JSON.stringify(gesture, null, 2);
}

export function importGestureJson(raw: string): GestureDefinition {
  const parsed = JSON.parse(String(raw || "")) as Partial<GestureDefinition>;
  if (!parsed || typeof parsed.name !== "string" || !Array.isArray(parsed.keyframes) || parsed.keyframes.length === 0) {
    throw new Error("Niepoprawny format definicji gestu JSON.");
  }
  return {
    id: parsed.id || `gesture_imp_${Date.now().toString(36)}`,
    name: parsed.name,
    version: Number(parsed.version) || 1,
    durationMs: Math.max(200, Number(parsed.durationMs) || 1000),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    description: String(parsed.description || parsed.name),
    keyframes: parsed.keyframes,
  };
}

export type GestureVoiceIntent =
  | { type: "PLAY_GESTURE"; gestureKey: keyof typeof BUILTIN_GESTURES }
  | { type: "SLOWER" }
  | { type: "COMBINE_WITH_BOW" }
  | { type: "RENAME"; name: string }
  | { type: "SAVE_GESTURE" }
  | { type: "ASSIGN_RITUAL"; trigger: RitualDefinition["trigger"] };

export function parseGestureAndRitualCommand(text: string): GestureVoiceIntent | null {
  const clean = String(text || "").trim();
  const lower = clean.toLowerCase();
  if (/pomachaj|machaj|hello|powitaj/i.test(lower)) return { type: "PLAY_GESTURE", gestureKey: "WAVE" };
  if (/kciuk\s*w\s*g[oó]r[eę]|pokaż\s+kciuk/i.test(lower)) return { type: "PLAY_GESTURE", gestureKey: "THUMBS_UP" };
  if (/zrób\s+go\s+wolniej|zwolnij\s+gest|wolniej/i.test(lower)) return { type: "SLOWER" };
  if (/połącz\s+go\s+z\s+ukłonem|dodaj\s+ukłon/i.test(lower)) return { type: "COMBINE_WITH_BOW" };
  const renameMatch = /nazwij\s+(?:go|ten\s+gest)\s+([a-ząćęłńóśźż0-9 _-]+)/i.exec(clean);
  if (renameMatch && renameMatch[1]) return { type: "RENAME", name: renameMatch[1].trim() };
  if (/zapisz\s+(?:ten\s+)?gest|zapamiętaj\s+(?:ten\s+)?gest/i.test(lower)) return { type: "SAVE_GESTURE" };
  if (/używaj\s+go\s+podczas\s+powitania|przypisz\s+do\s+powitania/i.test(lower)) {
    return { type: "ASSIGN_RITUAL", trigger: "HELLO" };
  }
  return null;
}
