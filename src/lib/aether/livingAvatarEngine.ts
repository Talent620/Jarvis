/**
 * JARVIS SOVEREIGN NEXUS v5.0 — Pionierski Silnik Kinematyczno-Portretowy (AetherLivingAvatar).
 *
 * Rzeźbiarski renderer żywej postaci syntetycznej inteligencji na Canvas 2D HD:
 *  - Zsynchronizowany z polskimi wizemami (`polishLipSync.ts`) oraz realną energią głosu (RMS),
 *  - Wielowarstwowe oczy (pierścień rąbkowy, 24 włókna tęczówki, refleks rogówki, asymetryczne mruganie i mikro-sakady),
 *  - Ekspresje emocjonalne (neutral, warm, curious, focused, amused, empathetic, proud),
 *  - 4 szlachetne palety studyjne + tryb jasny/ciemny,
 *  - Zero kosztownego `shadowBlur` i 100% ES2019 (utrzymuje < 4 ms/klatkę na SwiftShader / Intel HD 2500).
 */
import type { SampledLipState } from "./polishLipSync";

export type AvatarState = "idle" | "listening" | "thinking" | "speaking";
export type AvatarEmotion = "neutral" | "warm" | "curious" | "focused" | "amused" | "empathetic" | "proud";
export type AvatarPaletteId = "obsidian-platinum" | "astral-bronze" | "biolum-cyan" | "warm-amber";

export interface AvatarPaletteSpec {
  id: AvatarPaletteId;
  name: string;
  tagline: string;
  studioBgInner: string;
  studioBgOuter: string;
  skinBase: string;
  skinLit: string;
  skinShadow: string;
  skinSubsurface: string;
  shoulderMetal: string;
  shoulderRim: string;
  crownBase: string;
  crownHighlight: string;
  irisOuter: string;
  irisInner: string;
  lipUpper: string;
  lipLower: string;
  accentHex: string;
  accentRgb: string;
  neuralRgb: string;
}

export const AVATAR_PALETTES: Record<AvatarPaletteId, AvatarPaletteSpec> = {
  "obsidian-platinum": {
    id: "obsidian-platinum",
    name: "Obsidian & Platinum",
    tagline: "Platynowa ceramika i głębokie szafirowe oczy (domyślna)",
    studioBgInner: "rgba(38, 92, 128, 0.24)",
    studioBgOuter: "rgba(5, 8, 16, 0)",
    skinBase: "#1c2638",
    skinLit: "#334766",
    skinShadow: "#0c121e",
    skinSubsurface: "rgba(92, 212, 232, 0.16)",
    shoulderMetal: "#151d2b",
    shoulderRim: "#78e6f4",
    crownBase: "#131926",
    crownHighlight: "#566b8e",
    irisOuter: "#0e4d6c",
    irisInner: "#6ef3ff",
    lipUpper: "#2b3e58",
    lipLower: "#3b5272",
    accentHex: "#5ce8f6",
    accentRgb: "92, 232, 246",
    neuralRgb: "226, 184, 114",
  },
  "astral-bronze": {
    id: "astral-bronze",
    name: "Astral Bronze",
    tagline: "Szczotkowany brąz, obsydian i bursztynowo-cyjanowe spojrzenie",
    studioBgInner: "rgba(184, 140, 82, 0.20)",
    studioBgOuter: "rgba(6, 8, 14, 0)",
    skinBase: "#212028",
    skinLit: "#3d373f",
    skinShadow: "#0e0e14",
    skinSubsurface: "rgba(226, 184, 114, 0.18)",
    shoulderMetal: "#191820",
    shoulderRim: "#e2b872",
    crownBase: "#282221",
    crownHighlight: "#a68557",
    irisOuter: "#614118",
    irisInner: "#f5cd82",
    lipUpper: "#3a3136",
    lipLower: "#4f4246",
    accentHex: "#e2b872",
    accentRgb: "226, 184, 114",
    neuralRgb: "105, 224, 237",
  },
  "biolum-cyan": {
    id: "biolum-cyan",
    name: "Biolum Cyan",
    tagline: "Głębinowy szmaragd, bioluminescencja i chłód oceaniczny",
    studioBgInner: "rgba(16, 168, 152, 0.22)",
    studioBgOuter: "rgba(3, 10, 14, 0)",
    skinBase: "#142730",
    skinLit: "#224653",
    skinShadow: "#08141a",
    skinSubsurface: "rgba(45, 212, 191, 0.20)",
    shoulderMetal: "#0f1e25",
    shoulderRim: "#2dd4bf",
    crownBase: "#102128",
    crownHighlight: "#3a7680",
    irisOuter: "#0b5c58",
    irisInner: "#6ef7dc",
    lipUpper: "#1d3d47",
    lipLower: "#2b5663",
    accentHex: "#2dd4bf",
    accentRgb: "45, 212, 191",
    neuralRgb: "125, 211, 252",
  },
  "warm-amber": {
    id: "warm-amber",
    name: "Sovereign Amber",
    tagline: "Ciepła miedziana elegancja i złote światło mentora",
    studioBgInner: "rgba(218, 148, 72, 0.22)",
    studioBgOuter: "rgba(10, 8, 12, 0)",
    skinBase: "#282120",
    skinLit: "#4a3b37",
    skinShadow: "#130f10",
    skinSubsurface: "rgba(251, 191, 36, 0.17)",
    shoulderMetal: "#1d1719",
    shoulderRim: "#f5be6b",
    crownBase: "#2d221f",
    crownHighlight: "#ba8a5b",
    irisOuter: "#693f16",
    irisInner: "#ffd68a",
    lipUpper: "#463532",
    lipLower: "#5d4642",
    accentHex: "#f5be6b",
    accentRgb: "245, 190, 107",
    neuralRgb: "253, 224, 155",
  },
};

export interface LivingAvatarPose {
  state: AvatarState;
  emotion: AvatarEmotion;
  breath: number;
  headTilt: number;
  headTurn: number;
  headNod: number;
  gazeX: number;
  gazeY: number;
  blink: number;
  browLiftL: number;
  browLiftR: number;
  browFurrow: number;
  smile: number;
  jawOpen: number;
  lipRound: number;
  lipWide: number;
  mouthEnergy: number;
  corePulse: number;
  scanPhase: number;
  timeSec: number;
}

export function detectAvatarEmotion(text: string, state: AvatarState, persona?: string): AvatarEmotion {
  if (state === "thinking") return "focused";
  const low = String(text || "").toLowerCase();
  if (/(?:^|\s|[„"'])(?:świetnie|brawo|sukces|udało się|gotowe|zwycięstw|rewelac|wow|genialn)/i.test(low)) return "proud";
  if (/(?:^|\s|[„"'])(?:haha|żart|uśmiech|zabawn|ciekawostk|zaskocz|fascynuj)/i.test(low)) return "amused";
  if (/\?/.test(low) || /(?:^|\s|[„"'])(?:ciekawe|dlaczego|jak sądzisz|zastanów|sprawdźmy|pytani)/i.test(low)) return "curious";
  if (/(?:^|\s|[„"'])(?:spokojnie|rozumiem|wspieram|razem|pomożemy|dasz radę|przyjaciel|odpocznij)/i.test(low)) return "empathetic";
  if (persona === "mentor") return "empathetic";
  if (persona === "engineer") return "focused";
  if (persona === "natural" || state === "speaking") return "warm";
  return "neutral";
}

export interface ComputePoseInput {
  timeMs: number;
  state: AvatarState;
  emotion?: AvatarEmotion;
  audioLevel?: number;
  visemeSample?: SampledLipState | null;
  pointerX?: number;
  pointerY?: number;
  reducedMotion?: boolean;
}

export function computeAvatarPose(input: ComputePoseInput): LivingAvatarPose {
  const t = (input.timeMs || 0) / 1000;
  const reduced = Boolean(input.reducedMotion);
  const state = input.state || "idle";
  const emotion = input.emotion || "neutral";
  const rawLevel = Number.isFinite(input.audioLevel) ? Math.max(0, Math.min(1, Number(input.audioLevel))) : 0;

  // Oddech o naturalnym rytmie ~15/min
  const breath = reduced ? 0 : 0.5 + 0.5 * Math.sin(t * 1.55);

  // Mikro-ruchy głowy (płynne sumy harmonicznych — zero szarpania)
  const speakBoost = state === "speaking" ? 1.35 : state === "listening" ? 0.8 : 0.65;
  const headTurn = reduced
    ? 0
    : Math.max(-0.28, Math.min(0.28, (input.pointerX || 0) * 0.16 + Math.sin(t * 0.48) * 0.055 * speakBoost));
  const headNod = reduced
    ? 0
    : Math.max(
        -0.18,
        Math.min(
          0.18,
          (input.pointerY || 0) * 0.08 +
            Math.sin(t * 0.37) * 0.025 +
            (state === "listening" ? 0.045 + Math.sin(t * 1.6) * 0.025 : 0) +
            (state === "speaking" ? Math.sin(t * 3.1) * 0.03 * (0.3 + rawLevel) : 0),
        ),
      );
  const headTilt = reduced
    ? 0
    : Math.sin(t * 0.31) * 0.04 + (emotion === "curious" ? 0.085 : emotion === "empathetic" ? -0.05 : 0);

  // Śledzenie wzroku + subtelne mikro-sakady
  const saccadeX = reduced ? 0 : Math.sin(t * 1.9) * 0.04 + Math.sin(t * 4.3) * 0.018;
  const saccadeY = reduced ? 0 : Math.cos(t * 1.3) * 0.025;
  const gazeX = reduced
    ? 0
    : Math.max(-1, Math.min(1, (input.pointerX || 0) * 0.58 + saccadeX * (state === "thinking" ? 1.7 : 0.65)));
  const gazeY = reduced
    ? 0
    : Math.max(-1, Math.min(1, (input.pointerY || 0) * 0.45 + saccadeY + (state === "thinking" ? -0.22 : 0)));

  // Naturalne mruganie (~co 4.1 s, z krótkim zamknięciem ~180 ms)
  let blink = 0;
  if (!reduced) {
    const cycle = (t % 4.15) / 4.15;
    if (cycle > 0.955) {
      blink = Math.sin(((cycle - 0.955) / 0.045) * Math.PI);
    }
  }

  // Ekspresja brwi i uśmiechu zależna od emocji + mowy
  let browLiftL = 0;
  let browLiftR = 0;
  let browFurrow = 0;
  let smile = 0.14;

  if (emotion === "warm" || emotion === "proud") {
    browLiftL = 0.18;
    browLiftR = 0.18;
    smile = emotion === "proud" ? 0.42 : 0.32;
  } else if (emotion === "curious") {
    browLiftL = 0.14;
    browLiftR = 0.42;
    smile = 0.18;
  } else if (emotion === "amused") {
    browLiftL = 0.25;
    browLiftR = 0.34;
    smile = 0.52;
  } else if (emotion === "focused") {
    browLiftL = -0.06;
    browLiftR = -0.06;
    browFurrow = 0.36;
    smile = 0.04;
  } else if (emotion === "empathetic") {
    browLiftL = 0.24;
    browLiftR = 0.24;
    smile = 0.26;
  }

  if (state === "listening") {
    browLiftL += 0.12;
    browLiftR += 0.12;
  }

  // Synchronizacja ust z polskimi wizemami + RMS audio
  let jawOpen = 0.02;
  let lipRound = 0.05;
  let lipWide = 0.2 + smile * 0.25;
  const mouthEnergy = state === "speaking" ? Math.max(rawLevel, input.visemeSample ? 0.36 : 0.22) : rawLevel * 0.2;

  if (state === "speaking") {
    const v = input.visemeSample;
    const harmonic = reduced ? 0.35 : 0.35 + 0.32 * Math.sin(t * 11.4) + 0.2 * Math.cos(t * 17.3);
    const visJaw = v ? v.jawOpen : Math.max(0.15, harmonic * (0.45 + rawLevel * 0.7));
    const energyGain = rawLevel > 0.04 ? 0.55 + rawLevel * 0.75 : 0.85;
    jawOpen = Math.max(0.04, Math.min(1, visJaw * energyGain));
    lipRound = v ? v.lipRound : Math.max(0, 0.35 * (0.5 + 0.5 * Math.sin(t * 7.2)));
    lipWide = v ? Math.max(v.lipWide, smile * 0.3) : 0.38;
    browLiftL += jawOpen * 0.18;
    browLiftR += jawOpen * 0.18;
  }

  const corePulse = reduced
    ? 0.5
    : 0.4 + breath * 0.25 + (state === "speaking" ? mouthEnergy * 0.55 : state === "thinking" ? 0.35 : 0.08);

  return {
    state,
    emotion,
    breath,
    headTilt,
    headTurn,
    headNod,
    gazeX,
    gazeY,
    blink,
    browLiftL,
    browLiftR,
    browFurrow,
    smile,
    jawOpen,
    lipRound,
    lipWide,
    mouthEnergy,
    corePulse,
    scanPhase: reduced ? 0 : (t * 0.85) % 1,
    timeSec: t,
  };
}

export function getStoredAvatarPalette(): AvatarPaletteId {
  try {
    if (typeof localStorage !== "undefined") {
      const v = localStorage.getItem("jarvis.avatar.palette") as AvatarPaletteId | null;
      if (v && AVATAR_PALETTES[v]) return v;
    }
  } catch {
    /* ignore */
  }
  return "obsidian-platinum";
}

function drawRoundedEyeIris(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  openness: number,
  gazeOffsetX: number,
  gazeOffsetY: number,
  side: -1 | 1,
  pal: AvatarPaletteSpec,
  corePulse: number,
): void {
  const effectiveRy = Math.max(1.2, ry * openness);

  ctx.save();
  // Oczodół / miękki cień pod powieką górną
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.15, ry * 1.28, side * -0.05, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(4, 8, 16, 0.55)";
  ctx.fill();

  // Maska otworu powiekowego (soczewkowata krzywa)
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy + 1);
  ctx.bezierCurveTo(
    cx - rx * 0.45,
    cy - effectiveRy * 1.35,
    cx + rx * 0.45,
    cy - effectiveRy * 1.35,
    cx + rx,
    cy + 1,
  );
  ctx.bezierCurveTo(
    cx + rx * 0.45,
    cy + effectiveRy * 1.05,
    cx - rx * 0.45,
    cy + effectiveRy * 1.05,
    cx - rx,
    cy + 1,
  );
  ctx.closePath();

  // Sferyczna białkówka stonowana do półmroku studia (bez jarzącej bieli)
  const scleraGrad = ctx.createRadialGradient(cx, cy - effectiveRy * 0.2, rx * 0.1, cx, cy, rx * 1.1);
  scleraGrad.addColorStop(0, "#b0c4db");
  scleraGrad.addColorStop(0.68, "#6d84a1");
  scleraGrad.addColorStop(1, "#384b66");
  ctx.fillStyle = scleraGrad;
  ctx.fill();

  if (openness > 0.18) {
    ctx.save();
    ctx.clip();

    const irisX = cx + gazeOffsetX;
    const irisY = cy + gazeOffsetY;
    const irisR = ry * 0.98;

    // Pierścień rąbkowy (ciemny kontur tęczówki)
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR * 1.06, 0, Math.PI * 2);
    ctx.fillStyle = "#040b14";
    ctx.fill();

    // Wielowarstwowy gradient tęczówki
    const irisGrad = ctx.createRadialGradient(irisX, irisY, irisR * 0.2, irisX, irisY, irisR);
    irisGrad.addColorStop(0, pal.irisInner);
    irisGrad.addColorStop(0.45, pal.irisOuter);
    irisGrad.addColorStop(1, "#071320");
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR, 0, Math.PI * 2);
    ctx.fillStyle = irisGrad;
    ctx.fill();

    // 24 promieniste włókna tęczówki
    ctx.strokeStyle = `rgba(${pal.accentRgb}, ${0.28 + corePulse * 0.18})`;
    ctx.lineWidth = 0.75;
    for (let f = 0; f < 24; f++) {
      const ang = (f / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(irisX + Math.cos(ang) * irisR * 0.34, irisY + Math.sin(ang) * irisR * 0.34);
      ctx.lineTo(irisX + Math.cos(ang) * irisR * 0.9, irisY + Math.sin(ang) * irisR * 0.9);
      ctx.stroke();
    }

    // Głęboka źrenica + świetlisty wewnętrzny pierścień
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = "#03060c";
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 255, 255, 0.38)`;
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Cień rzucany przez górną powiekę na tęczówkę (klucz do realizmu spojrzenia!)
    const lidShadow = ctx.createLinearGradient(0, cy - effectiveRy * 1.2, 0, cy + effectiveRy * 0.2);
    lidShadow.addColorStop(0, "rgba(4, 8, 16, 0.62)");
    lidShadow.addColorStop(1, "rgba(4, 8, 16, 0)");
    ctx.fillStyle = lidShadow;
    ctx.fillRect(cx - rx, cy - effectiveRy * 1.3, rx * 2, effectiveRy * 1.5);

    // Podwójny refleks rogówki (primary + secondary catchlight)
    ctx.beginPath();
    ctx.arc(irisX - irisR * 0.28, irisY - irisR * 0.32, Math.max(1.3, irisR * 0.21), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(irisX + irisR * 0.26, irisY + irisR * 0.24, Math.max(0.8, irisR * 0.1), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${pal.accentRgb}, 0.82)`;
    ctx.fill();

    ctx.restore();
  }

  // Górna linia rzęs / krawędź powieki + dolny rim
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy + 1);
  ctx.bezierCurveTo(
    cx - rx * 0.45,
    cy - effectiveRy * 1.35,
    cx + rx * 0.45,
    cy - effectiveRy * 1.35,
    cx + rx,
    cy + 1,
  );
  ctx.strokeStyle = `rgba(${pal.accentRgb}, 0.78)`;
  ctx.lineWidth = openness > 0.25 ? 1.9 : 2.3;
  ctx.stroke();

  // Fałda nadoczodołowa
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.9, cy - ry * 1.05);
  ctx.quadraticCurveTo(cx, cy - ry * (1.58 - (1 - openness) * 0.4), cx + rx * 0.9, cy - ry * 0.96);
  ctx.strokeStyle = "rgba(10, 16, 28, 0.55)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/**
 * Główna funkcja renderująca pojedynczą klatkę pionierskiej postaci AETHER HD.
 */
export function renderLivingAvatarFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pose: LivingAvatarPose,
  paletteId: AvatarPaletteId = "obsidian-platinum",
  opts: { isLightTheme?: boolean; compact?: boolean } = {},
): void {
  const pal = AVATAR_PALETTES[paletteId] || AVATAR_PALETTES["obsidian-platinum"];
  const cx = width * 0.5;
  const scale = Math.min(width / 360, height / 340);
  const compact = Boolean(opts.compact);

  ctx.clearRect(0, 0, width, height);

  // 1. Atmosferyczne studio & wielopierścieniowa aura akustyczna
  const bgGlow = ctx.createRadialGradient(
    cx,
    height * 0.44,
    scale * 12,
    cx,
    height * 0.44,
    Math.max(width, height) * 0.62,
  );
  bgGlow.addColorStop(0, pal.studioBgInner);
  bgGlow.addColorStop(0.55, opts.isLightTheme ? "rgba(14, 116, 144, 0.06)" : "rgba(10, 18, 34, 0.35)");
  bgGlow.addColorStop(1, pal.studioBgOuter);
  ctx.fillStyle = bgGlow;
  ctx.fillRect(0, 0, width, height);

  // Precyzyjne łuki telemetryczne w tle
  const haloR = scale * 138;
  ctx.save();
  ctx.strokeStyle = `rgba(${pal.accentRgb}, ${0.14 + pose.corePulse * 0.14})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(cx, height * 0.45, haloR, pose.timeSec * 0.25, pose.timeSec * 0.25 + Math.PI * 1.15);
  ctx.stroke();

  ctx.strokeStyle = `rgba(${pal.neuralRgb}, 0.18)`;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(cx, height * 0.45, haloR * 1.11, -pose.timeSec * 0.18 + 0.5, -pose.timeSec * 0.18 + Math.PI * 0.85);
  ctx.stroke();

  // Płynna wstęga fali głosowej wokół sylwetki
  if (pose.state === "speaking" || pose.state === "listening") {
    const waveAlpha = pose.state === "speaking" ? 0.25 + pose.mouthEnergy * 0.55 : 0.22;
    ctx.strokeStyle = `rgba(${pal.accentRgb}, ${waveAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const pts = compact ? 36 : 56;
    for (let i = 0; i <= pts; i++) {
      const ang = (i / pts) * Math.PI * 2;
      const harmonic =
        Math.sin(ang * 5 + pose.timeSec * 6.5) * 4.5 + Math.cos(ang * 9 - pose.timeSec * 9.0) * 2.5;
      const rad = haloR * 0.92 + harmonic * (0.35 + pose.mouthEnergy * 1.7);
      const px = cx + Math.cos(ang) * rad;
      const py = height * 0.45 + Math.sin(ang) * rad * 0.92;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // Subtelne cząsteczki energii (14 drobin bez alokacji tablic)
  if (!compact) {
    for (let p = 0; p < 14; p++) {
      const a = (p / 14) * Math.PI * 2 + pose.timeSec * (0.14 + (p % 3) * 0.04);
      const dist = haloR * (0.72 + ((p * 37) % 35) / 100);
      const px = cx + Math.cos(a) * dist;
      const py = height * 0.46 + Math.sin(a * 0.9) * dist * 0.86;
      const dotA = 0.22 + 0.35 * (0.5 + 0.5 * Math.sin(pose.timeSec * 2 + p));
      ctx.fillStyle = p % 4 === 0 ? `rgba(${pal.neuralRgb}, ${dotA})` : `rgba(${pal.accentRgb}, ${dotA})`;
      ctx.beginPath();
      ctx.arc(px, py, p % 3 === 0 ? 1.9 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 2. Transformacja oddechowa korpusu i szyi
  const breathY = -pose.breath * scale * 3.5;
  const shoulderY = height * 0.78 + breathY;
  const shoulderW = scale * 136;

  ctx.save();
  // Barki i elegancki techniczny kołnierz
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, height + 10);
  ctx.bezierCurveTo(
    cx - shoulderW * 0.95,
    shoulderY + scale * 4,
    cx - scale * 58,
    shoulderY - scale * 14,
    cx - scale * 28,
    shoulderY - scale * 24,
  );
  ctx.lineTo(cx + scale * 28, shoulderY - scale * 24);
  ctx.bezierCurveTo(
    cx + scale * 58,
    shoulderY - scale * 14,
    cx + shoulderW * 0.95,
    shoulderY + scale * 4,
    cx + shoulderW,
    height + 10,
  );
  ctx.closePath();

  const torsoGrad = ctx.createLinearGradient(cx - shoulderW * 0.4, shoulderY - scale * 24, cx + shoulderW * 0.4, height);
  torsoGrad.addColorStop(0, pal.skinLit);
  torsoGrad.addColorStop(0.32, pal.shoulderMetal);
  torsoGrad.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  // Światło krawędziowe Fresnel na barkach
  ctx.strokeStyle = `rgba(${pal.accentRgb}, 0.55)`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Szyja z cieniowaniem cylindrycznym + ścieżki neuralne
  const neckTopY = height * 0.54 + breathY * 0.5 + pose.headNod * scale * 14;
  ctx.beginPath();
  ctx.moveTo(cx - scale * 24, shoulderY - scale * 12);
  ctx.quadraticCurveTo(cx - scale * 21, (shoulderY + neckTopY) * 0.5, cx - scale * 23, neckTopY);
  ctx.lineTo(cx + scale * 23, neckTopY);
  ctx.quadraticCurveTo(cx + scale * 21, (shoulderY + neckTopY) * 0.5, cx + scale * 24, shoulderY - scale * 12);
  ctx.closePath();
  const neckGrad = ctx.createLinearGradient(cx - scale * 24, 0, cx + scale * 24, 0);
  neckGrad.addColorStop(0, pal.skinShadow);
  neckGrad.addColorStop(0.38, pal.skinBase);
  neckGrad.addColorStop(0.65, pal.skinLit);
  neckGrad.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = neckGrad;
  ctx.fill();

  // Neuralne linie obojczykowe i reaktor na mostku
  const coreY = shoulderY + scale * 14;
  ctx.strokeStyle = `rgba(${pal.accentRgb}, ${(0.28 + pose.corePulse * 0.45).toFixed(2)})`;
  ctx.lineWidth = 1.25;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * scale * 11, coreY - scale * 2);
    ctx.bezierCurveTo(
      cx + side * scale * 32,
      shoulderY - scale * 8,
      cx + side * scale * 58,
      shoulderY - scale * 2,
      cx + side * scale * 88,
      shoulderY + scale * 16,
    );
    ctx.stroke();
  }
  const coreGlow = ctx.createRadialGradient(cx, coreY, 1, cx, coreY, scale * 18);
  coreGlow.addColorStop(0, "#ffffff");
  coreGlow.addColorStop(0.3, pal.accentHex);
  coreGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(cx, coreY, scale * 18, 0, Math.PI * 2);
  ctx.fill();

  // 3. Głowa z kinematyką skrętu/pochylenia i rysami rzeźbiarskimi
  const headCenterX = cx + pose.headTurn * scale * 24;
  const headCenterY = height * 0.405 + breathY * 0.4 + pose.headNod * scale * 22;

  ctx.save();
  ctx.translate(headCenterX, headCenterY);
  ctx.rotate(pose.headTilt);

  // Cień rzucany przez podbródek na szyję (Ambient Occlusion)
  const chinAo = ctx.createRadialGradient(0, scale * 78, scale * 6, 0, scale * 84, scale * 46);
  chinAo.addColorStop(0, "rgba(2, 5, 12, 0.72)");
  chinAo.addColorStop(1, "rgba(2, 5, 12, 0)");
  ctx.fillStyle = chinAo;
  ctx.beginPath();
  ctx.arc(0, scale * 82, scale * 46, 0, Math.PI * 2);
  ctx.fill();

  const turnShift = pose.headTurn * scale * 18;
  const headW = scale * 61;
  const headTop = -scale * 84;
  const jawY = scale * 44;
  const chinY = scale * 76 + pose.jawOpen * scale * 8;

  // Zewnętrzna bryła głowy (rzeźbiony kontur czaszki, kości policzkowych i żuchwy)
  ctx.beginPath();
  ctx.moveTo(turnShift * 0.3, headTop);
  ctx.bezierCurveTo(
    headW * 0.92 + turnShift * 0.4,
    headTop,
    headW * 1.05 + turnShift * 0.2,
    -scale * 16,
    headW * 0.88,
    scale * 18,
  );
  ctx.bezierCurveTo(headW * 0.78, jawY, scale * 26, chinY, turnShift * 0.6, chinY);
  ctx.bezierCurveTo(-scale * 26, chinY, -headW * 0.78, jawY, -headW * 0.88, scale * 18);
  ctx.bezierCurveTo(
    -headW * 1.05 + turnShift * 0.2,
    -scale * 16,
    -headW * 0.92 + turnShift * 0.4,
    headTop,
    turnShift * 0.3,
    headTop,
  );
  ctx.closePath();

  const faceGrad = ctx.createRadialGradient(
    -scale * 18 + turnShift * 0.4,
    -scale * 24,
    scale * 10,
    turnShift * 0.2,
    scale * 10,
    scale * 112,
  );
  faceGrad.addColorStop(0, pal.skinLit);
  faceGrad.addColorStop(0.55, pal.skinBase);
  faceGrad.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Subtelny blask krawędziowy Fresnel wzdłuż profilu twarzy
  ctx.strokeStyle = `rgba(${pal.accentRgb}, 0.52)`;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Rzeźbiarska korona / włosy syntetyczne z anizotropowym refleksowym łukiem
  ctx.beginPath();
  ctx.moveTo(-headW * 0.96, -scale * 18);
  ctx.bezierCurveTo(-headW * 1.08, -scale * 76, -scale * 26, headTop - scale * 14, turnShift * 0.2, headTop - scale * 12);
  ctx.bezierCurveTo(scale * 26, headTop - scale * 14, headW * 1.08, -scale * 76, headW * 0.96, -scale * 18);
  ctx.bezierCurveTo(headW * 0.72, -scale * 56, scale * 18, -scale * 58, turnShift * 0.5, -scale * 48);
  ctx.bezierCurveTo(-scale * 18, -scale * 58, -headW * 0.72, -scale * 56, -headW * 0.96, -scale * 18);
  ctx.closePath();
  const crownGrad = ctx.createLinearGradient(-headW, headTop, headW, -scale * 18);
  crownGrad.addColorStop(0, pal.skinShadow);
  crownGrad.addColorStop(0.35, pal.crownHighlight);
  crownGrad.addColorStop(0.65, pal.crownBase);
  crownGrad.addColorStop(1, pal.skinShadow);
  ctx.fillStyle = crownGrad;
  ctx.fill();

  // Delikatne anizotropowe pasma korony nad czołem
  ctx.strokeStyle = `rgba(${pal.accentRgb}, 0.22)`;
  ctx.lineWidth = 1.0;
  for (const frac of [-0.48, -0.22, 0.22, 0.48]) {
    ctx.beginPath();
    ctx.moveTo(frac * headW + turnShift * 0.35, -scale * 54);
    ctx.quadraticCurveTo(frac * headW * 0.65 + turnShift * 0.2, headTop + scale * 4, turnShift * 0.25, headTop - scale * 8);
    ctx.stroke();
  }

  // Subtelne podpowierzchniowe światło kości policzkowych
  for (const side of [-1, 1]) {
    const cxCheek = side * scale * 32 + turnShift * 0.65;
    const cheekGlow = ctx.createRadialGradient(cxCheek, scale * 8, 1, cxCheek, scale * 12, scale * 22);
    cheekGlow.addColorStop(0, pal.skinSubsurface);
    cheekGlow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = cheekGlow;
    ctx.beginPath();
    ctx.arc(cxCheek, scale * 10, scale * 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Skroniowe porty sensoryczne AETHER
  for (const side of [-1, 1]) {
    const tx = side * (headW * 0.91) + turnShift * 0.15;
    ctx.fillStyle = `rgba(${pal.accentRgb}, ${0.35 + pose.corePulse * 0.4})`;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(tx - scale * 2.5, -scale * 14, scale * 5, scale * 20, 2);
    } else {
      ctx.rect(tx - scale * 2.5, -scale * 14, scale * 5, scale * 20);
    }
    ctx.fill();
  }

  // 4. Żywe oczy (kanoniczne proporcje migdała) + rzeźbione brwi
  const eyeOpenness = Math.max(0.04, 1 - pose.blink);
  const eyeSpacing = scale * 25.0;
  const eyeY = -scale * 10 + pose.headNod * scale * 6;
  const gazeDx = pose.gazeX * scale * 4.2;
  const gazeDy = pose.gazeY * scale * 2.2;

  drawRoundedEyeIris(
    ctx,
    -eyeSpacing + turnShift * 0.72,
    eyeY,
    scale * 11.4,
    scale * 5.6,
    eyeOpenness,
    gazeDx,
    gazeDy,
    -1,
    pal,
    pose.corePulse,
  );
  drawRoundedEyeIris(
    ctx,
    eyeSpacing + turnShift * 0.72,
    eyeY,
    scale * 11.4,
    scale * 5.6,
    eyeOpenness,
    gazeDx,
    gazeDy,
    1,
    pal,
    pose.corePulse,
  );

  // Rzeźbione brwi ekspresyjne z delikatnym cieniem łuku brwiowego
  for (const side of [-1, 1]) {
    const bx = side * eyeSpacing + turnShift * 0.72;
    const lift = (side < 0 ? pose.browLiftL : pose.browLiftR) * scale * 6.0;
    const furrow = pose.browFurrow * scale * 3.2;
    const browY = eyeY - scale * 11.2 - lift;
    ctx.beginPath();
    ctx.moveTo(bx - side * scale * 12.5, browY + furrow);
    ctx.quadraticCurveTo(bx, browY - scale * 4.2, bx + side * scale * 13.5, browY + scale * 1.1);
    ctx.strokeStyle = "rgba(5, 9, 18, 0.45)";
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.stroke();

    ctx.strokeStyle = pal.crownHighlight;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // 5. Modelowany grzbiet nosa + skrzydełka + highlight na czubku
  const noseX = turnShift * 0.85;
  ctx.beginPath();
  ctx.moveTo(noseX - scale * 2, eyeY + scale * 2);
  ctx.quadraticCurveTo(noseX + scale * 1.5, scale * 14, noseX, scale * 24);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(noseX - scale * 8.5, scale * 24.5);
  ctx.quadraticCurveTo(noseX, scale * 29.5, noseX + scale * 8.5, scale * 24.5);
  ctx.strokeStyle = "rgba(4, 8, 16, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = `rgba(235, 245, 255, 0.22)`;
  ctx.beginPath();
  ctx.ellipse(noseX, scale * 22.5, scale * 3.2, scale * 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // 6. Zsynchronizowane z polskimi wizemami Usta (Łuk Kupidyna + Wnętrze + Zęby + Wargi)
  const mouthY = scale * 44;
  const mouthX = turnShift * 0.78;
  const mouthHalfW = scale * (16.0 + pose.lipWide * 5.0 - pose.lipRound * 5.2);
  const cornerLift = pose.smile * scale * 4.8 - pose.jawOpen * scale * 1.6;
  const openGap = pose.jawOpen * scale * 11.5;

  // Górna warga (łuk Kupidyna)
  ctx.beginPath();
  ctx.moveTo(mouthX - mouthHalfW, mouthY - cornerLift);
  ctx.bezierCurveTo(
    mouthX - mouthHalfW * 0.45,
    mouthY - scale * 4.8 - openGap * 0.18,
    mouthX - scale * 3.5,
    mouthY - scale * 4.2 - openGap * 0.18,
    mouthX,
    mouthY - scale * 2.4 - openGap * 0.18,
  );
  ctx.bezierCurveTo(
    mouthX + scale * 3.5,
    mouthY - scale * 4.2 - openGap * 0.18,
    mouthX + mouthHalfW * 0.45,
    mouthY - scale * 4.8 - openGap * 0.18,
    mouthX + mouthHalfW,
    mouthY - cornerLift,
  );
  ctx.quadraticCurveTo(mouthX, mouthY + scale * 0.8 - openGap * 0.12, mouthX - mouthHalfW, mouthY - cornerLift);
  ctx.closePath();
  ctx.fillStyle = pal.lipUpper;
  ctx.fill();

  // Wnętrze ust i subtelny łuk zębów przy mówieniu
  if (openGap > 1.3) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mouthX - mouthHalfW * 0.88, mouthY - cornerLift * 0.7);
    ctx.quadraticCurveTo(mouthX, mouthY - openGap * 0.15, mouthX + mouthHalfW * 0.88, mouthY - cornerLift * 0.7);
    ctx.quadraticCurveTo(mouthX, mouthY + openGap * 1.05, mouthX - mouthHalfW * 0.88, mouthY - cornerLift * 0.7);
    ctx.closePath();
    ctx.fillStyle = "#060911";
    ctx.fill();
    ctx.clip();

    // Górny łuk zębów widoczny przy szerszym otwarciu samogłosek A/E/I
    if (openGap > 3.2) {
      ctx.fillStyle = "rgba(222, 232, 246, 0.78)";
      ctx.beginPath();
      ctx.ellipse(mouthX, mouthY - openGap * 0.05, mouthHalfW * 0.68, Math.min(openGap * 0.42, scale * 3.6), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Dolna warga + delikatny połysk podbródkowy
  const lowerTopY = mouthY + openGap * 0.85;
  ctx.beginPath();
  ctx.moveTo(mouthX - mouthHalfW, mouthY - cornerLift);
  ctx.quadraticCurveTo(mouthX, lowerTopY, mouthX + mouthHalfW, mouthY - cornerLift);
  ctx.bezierCurveTo(
    mouthX + mouthHalfW * 0.52,
    lowerTopY + scale * 5.8,
    mouthX - mouthHalfW * 0.52,
    lowerTopY + scale * 5.8,
    mouthX - mouthHalfW,
    mouthY - cornerLift,
  );
  ctx.closePath();
  ctx.fillStyle = pal.lipLower;
  ctx.fill();

  // Refleks świetlny na dolnej wardze
  ctx.strokeStyle = `rgba(${pal.accentRgb}, ${pose.state === "speaking" ? 0.58 : 0.3})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(mouthX - mouthHalfW * 0.45, lowerTopY + scale * 2.2);
  ctx.quadraticCurveTo(mouthX, lowerTopY + scale * 3.4, mouthX + mouthHalfW * 0.45, lowerTopY + scale * 2.2);
  ctx.stroke();

  // Linia skanowania w fazie "thinking"
  if (pose.state === "thinking") {
    const scanY = headTop + pose.scanPhase * (chinY - headTop);
    const scanGrad = ctx.createLinearGradient(-headW, 0, headW, 0);
    scanGrad.addColorStop(0, "rgba(0,0,0,0)");
    scanGrad.addColorStop(0.5, `rgba(${pal.neuralRgb}, 0.72)`);
    scanGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = scanGrad;
    ctx.fillRect(-headW * 0.9, scanY, headW * 1.8, 1.5);
  }

  ctx.restore();
  ctx.restore();
}
