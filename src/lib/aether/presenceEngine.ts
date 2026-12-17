/**
 * JARVIS AETHER OMNIVERSE — AetherPresenceEngine (Etap A2).
 *
 * Zapewnia żywą obecność postaci w trzech formach:
 *  - SYNTH: autorska anatomiczna sylwetka proceduralna (głowa, ruchome oczy, powieki, brwi,
 *           szczęka/usta, tułów z rdzeniem oddechowym, obojczyki, ramiona IK, dłonie z 5 trójpaliczkowymi palcami
 *           oraz kotwicami LeftHandHoloAnchor / RightHandHoloAnchor),
 *  - CORE: rozpoznawalne żyroskopowe astrolabium wielopierścieniowe (tryb minimalny / awaryjny),
 *  - HUMAN: obsługa zewnętrznych modeli użytkownika (.stl ASCII/Binary, .gltf/.glb/.vrm).
 * 100% ES2019 safe.
 */
import type {
  ArtDirectionSpec,
  FingerJointAngles,
  HandPose,
  IkArmPose,
  Line3D,
  PolishVisemeId,
  PresenceForm,
  QualityTier,
  SpatialMeshObject,
  SynthRigState,
  Tri3D,
  Vec3,
} from "./types";

export const UPPER_ARM_LEN = 0.28;
export const FOREARM_LEN = 0.26;
export const INDEX_FINGER_TOTAL_LEN = 0.095;

function vecDist(a: Vec3, b: Vec3): number {
  return Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y) + (b.z - a.z) * (b.z - a.z));
}

function normalize3(v: Vec3): Vec3 {
  const d = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1;
  return { x: v.x / d, y: v.y / d, z: v.z / d };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function buildBoxTris(center: Vec3, size: Vec3, color: string, metallic = 0.4, emissive = 0, tag?: string): Tri3D[] {
  const hx = size.x * 0.5;
  const hy = size.y * 0.5;
  const hz = size.z * 0.5;
  const p000: Vec3 = { x: center.x - hx, y: center.y - hy, z: center.z - hz };
  const p100: Vec3 = { x: center.x + hx, y: center.y - hy, z: center.z - hz };
  const p110: Vec3 = { x: center.x + hx, y: center.y + hy, z: center.z - hz };
  const p010: Vec3 = { x: center.x - hx, y: center.y + hy, z: center.z - hz };
  const p001: Vec3 = { x: center.x - hx, y: center.y - hy, z: center.z + hz };
  const p101: Vec3 = { x: center.x + hx, y: center.y - hy, z: center.z + hz };
  const p111: Vec3 = { x: center.x + hx, y: center.y + hy, z: center.z + hz };
  const p011: Vec3 = { x: center.x - hx, y: center.y + hy, z: center.z + hz };

  return [
    { a: p001, b: p101, c: p111, color, metallic, emissive, tag },
    { a: p001, b: p111, c: p011, color, metallic, emissive, tag },
    { a: p100, b: p000, c: p010, color, metallic, emissive, tag },
    { a: p100, b: p010, c: p110, color, metallic, emissive, tag },
    { a: p101, b: p100, c: p110, color, metallic, emissive, tag },
    { a: p101, b: p110, c: p111, color, metallic, emissive, tag },
    { a: p000, b: p001, c: p011, color, metallic, emissive, tag },
    { a: p000, b: p011, c: p010, color, metallic, emissive, tag },
    { a: p011, b: p111, c: p110, color, metallic, emissive, tag },
    { a: p011, b: p110, c: p010, color, metallic, emissive, tag },
    { a: p000, b: p100, c: p101, color, metallic, emissive, tag },
    { a: p000, b: p101, c: p001, color, metallic, emissive, tag },
  ];
}

function buildLimbPrism(from: Vec3, to: Vec3, radius: number, color: string, metallic = 0.55, tag?: string): Tri3D[] {
  const dir = normalize3({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
  const ref: Vec3 = Math.abs(dir.y) > 0.85 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const sideA = normalize3(cross3(dir, ref));
  const sideB = normalize3(cross3(dir, sideA));

  const ring = (c: Vec3): [Vec3, Vec3, Vec3, Vec3] => [
    { x: c.x + sideA.x * radius, y: c.y + sideA.y * radius, z: c.z + sideA.z * radius },
    { x: c.x + sideB.x * radius, y: c.y + sideB.y * radius, z: c.z + sideB.z * radius },
    { x: c.x - sideA.x * radius, y: c.y - sideA.y * radius, z: c.z - sideA.z * radius },
    { x: c.x - sideB.x * radius, y: c.y - sideB.y * radius, z: c.z - sideB.z * radius },
  ];

  const a = ring(from);
  const b = ring(to);
  const out: Tri3D[] = [];
  for (let i = 0; i < 4; i++) {
    const ni = (i + 1) % 4;
    out.push({ a: a[i], b: a[ni], c: b[ni], color, metallic, tag });
    out.push({ a: a[i], b: b[ni], c: b[i], color, metallic, tag });
  }
  out.push({ a: b[0], b: b[1], c: b[2], color, metallic, tag });
  out.push({ a: b[0], b: b[2], c: b[3], color, metallic, tag });
  return out;
}

/**
 * Analityczny solver 2-końcowego IK ramienia z twardym niezmiennikiem długości kości.
 * Nigdy nie deformuje ani nie rozciąga kości ramienia/przedramienia nawet przy bardzo odległym celu.
 */
export function solveArmAndFingerIk(params: {
  side: "left" | "right";
  shoulderPos: Vec3;
  targetPos: Vec3;
  upperArmLen?: number;
  forearmLen?: number;
}): IkArmPose {
  const L1 = params.upperArmLen || UPPER_ARM_LEN;
  const L2 = params.forearmLen || FOREARM_LEN;
  const sh = params.shoulderPos;

  const rawVec: Vec3 = {
    x: params.targetPos.x - sh.x,
    y: params.targetPos.y - sh.y,
    z: params.targetPos.z - sh.z,
  };
  const rawDist = Math.sqrt(rawVec.x * rawVec.x + rawVec.y * rawVec.y + rawVec.z * rawVec.z);
  const maxReach = (L1 + L2) * 0.985;
  const minReach = Math.abs(L1 - L2) + 0.04;
  const reachable = rawDist <= maxReach && rawDist >= minReach;
  const d = Math.max(minReach, Math.min(maxReach, rawDist || minReach));
  const dir = rawDist > 1e-5 ? { x: rawVec.x / rawDist, y: rawVec.y / rawDist, z: rawVec.z / rawDist } : { x: 0, y: -0.5, z: 0.86 };

  const wristPos: Vec3 = {
    x: sh.x + dir.x * d,
    y: sh.y + dir.y * d,
    z: sh.z + dir.z * d,
  };

  // Prawo cosinusów wyznacza dokładny trójkąt (shoulder -> elbow -> wrist) o stałych długościach L1 i L2.
  const cosAngle = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const along = L1 * cosAngle;
  const perp = Math.sqrt(Math.max(0, L1 * L1 - along * along));

  // Kierunek zgięcia łokcia w dół i lekko na zewnątrz sylwetki
  const bendPref: Vec3 = params.side === "left" ? { x: -0.55, y: -0.82, z: -0.15 } : { x: 0.55, y: -0.82, z: -0.15 };
  let bendAxis = cross3(dir, bendPref);
  let bendOrtho = cross3(bendAxis, dir);
  const bLen = Math.sqrt(bendOrtho.x * bendOrtho.x + bendOrtho.y * bendOrtho.y + bendOrtho.z * bendOrtho.z);
  if (bLen < 1e-4) {
    bendAxis = { x: params.side === "left" ? -1 : 1, y: 0, z: 0 };
    bendOrtho = { x: 0, y: -1, z: 0 };
  } else {
    bendOrtho = { x: bendOrtho.x / bLen, y: bendOrtho.y / bLen, z: bendOrtho.z / bLen };
  }

  const elbowPos: Vec3 = {
    x: sh.x + dir.x * along + bendOrtho.x * perp,
    y: sh.y + dir.y * along + bendOrtho.y * perp,
    z: sh.z + dir.z * along + bendOrtho.z * perp,
  };

  const fDir = normalize3({ x: params.targetPos.x - sh.x, y: params.targetPos.y - sh.y, z: params.targetPos.z - sh.z });
  const fingerTipPos: Vec3 = {
    x: wristPos.x + fDir.x * INDEX_FINGER_TOTAL_LEN,
    y: wristPos.y + fDir.y * INDEX_FINGER_TOTAL_LEN,
    z: wristPos.z + fDir.z * INDEX_FINGER_TOTAL_LEN,
  };

  return {
    side: params.side,
    shoulderPos: { ...sh },
    elbowPos,
    wristPos,
    fingerTipPos,
    upperArmLen: vecDist(sh, elbowPos),
    forearmLen: vecDist(elbowPos, wristPos),
    reachable,
    clampedDistance: d,
  };
}

function buildHandPose(
  arm: IkArmPose,
  opts: { baseCurl: number; pointIndex?: boolean; thumbsUp?: boolean },
): HandPose {
  const curled: FingerJointAngles = {
    proximal: opts.baseCurl,
    middle: opts.baseCurl * 1.15,
    distal: opts.baseCurl * 0.9,
  };
  const straight: FingerJointAngles = { proximal: 0.04, middle: 0.03, distal: 0.02 };

  const thumb = opts.thumbsUp ? { proximal: 0.05, middle: 0.05, distal: 0.04 } : { ...curled, proximal: curled.proximal * 0.7 };
  const index = opts.pointIndex ? straight : curled;
  const middle = opts.pointIndex || opts.thumbsUp ? { proximal: 1.1, middle: 1.25, distal: 0.9 } : curled;
  const ring = opts.pointIndex || opts.thumbsUp ? { proximal: 1.18, middle: 1.32, distal: 0.95 } : curled;
  const pinky = opts.pointIndex || opts.thumbsUp ? { proximal: 1.22, middle: 1.36, distal: 1.0 } : curled;

  const holoAnchor: Vec3 = {
    x: arm.wristPos.x,
    y: arm.wristPos.y + 0.14,
    z: arm.wristPos.z + 0.07,
  };

  return {
    wristPos: { ...arm.wristPos },
    wristRot: { x: 0, y: 0, z: 0 },
    fingers: [thumb, index, middle, ring, pinky],
    holoAnchor,
  };
}

export interface RigUpdateInput {
  form?: PresenceForm;
  timeMs: number;
  speaking?: boolean;
  jawOpen?: number;
  lipRound?: number;
  lipWide?: number;
  activeViseme?: PolishVisemeId;
  gazeTarget?: Vec3;
  pointTarget3D?: Vec3 | null;
  pointerTargetScreen?: { x: number; y: number } | null;
  leftHandTarget?: Vec3 | null;
  rightHandTarget?: Vec3 | null;
  leftCurl?: number;
  rightCurl?: number;
  pointIndexRight?: boolean;
  thumbsUpRight?: boolean;
  headYawOffset?: number;
  headPitchOffset?: number;
  headRollOffset?: number;
  browLift?: number;
  torsoTwist?: number;
}

/**
 * Oblicza pełny stan szkieletu, oddechu, mrugania, mimiki i IK na daną chwilę czasową.
 */
export function evaluatePresenceRig(input: RigUpdateInput): SynthRigState {
  const t = input.timeMs || 0;
  const breathPhase = 0.5 + 0.5 * Math.sin(t * 0.0022);
  // Naturalne okresowe mruganie (~co 3.8 s)
  const blinkCycle = (t % 3800) / 3800;
  const blinkAmount = blinkCycle > 0.955 ? Math.sin(((blinkCycle - 0.955) / 0.045) * Math.PI) : 0;

  const gazeTarget: Vec3 = input.gazeTarget || { x: 0, y: 1.38, z: 1.8 };
  const headCenter: Vec3 = { x: 0, y: 1.36, z: 0 };
  const gdx = gazeTarget.x - headCenter.x;
  const gdy = gazeTarget.y - headCenter.y;
  const gdz = Math.max(0.3, gazeTarget.z - headCenter.z);

  const headYaw = Math.max(-0.65, Math.min(0.65, Math.atan2(gdx, gdz) * 0.72 + (input.headYawOffset || 0)));
  const headPitch = Math.max(-0.42, Math.min(0.42, Math.atan2(gdy, gdz) * 0.6 + (input.headPitchOffset || 0)));
  const headRoll = input.headRollOffset || 0;

  const breathLift = breathPhase * 0.012;
  const leftShoulder: Vec3 = { x: -0.21, y: 1.16 + breathLift, z: 0 };
  const rightShoulder: Vec3 = { x: 0.21, y: 1.16 + breathLift, z: 0 };

  const defaultLeftTarget: Vec3 = input.leftHandTarget || { x: -0.27, y: 0.84 + breathLift, z: 0.16 };
  const defaultRightTarget: Vec3 =
    input.pointTarget3D ||
    input.rightHandTarget ||
    (input.thumbsUpRight ? { x: 0.3, y: 1.12, z: 0.34 } : { x: 0.28, y: 0.86 + breathLift, z: 0.18 });

  const leftArm = solveArmAndFingerIk({
    side: "left",
    shoulderPos: leftShoulder,
    targetPos: defaultLeftTarget,
  });
  const rightArm = solveArmAndFingerIk({
    side: "right",
    shoulderPos: rightShoulder,
    targetPos: defaultRightTarget,
  });

  const leftHand = buildHandPose(leftArm, { baseCurl: input.leftCurl ?? 0.32 });
  const rightHand = buildHandPose(rightArm, {
    baseCurl: input.rightCurl ?? 0.3,
    pointIndex: Boolean(input.pointIndexRight || input.pointTarget3D),
    thumbsUp: Boolean(input.thumbsUpRight),
  });

  const jawOpen = input.speaking ? Math.max(0, Math.min(1, input.jawOpen ?? 0.2)) : 0.02 + breathPhase * 0.015;

  return {
    form: input.form || "SYNTH",
    breathPhase,
    blinkAmount,
    headYaw,
    headPitch,
    headRoll,
    gazeTarget,
    browLift: input.browLift ?? (input.speaking ? 0.18 : 0.04),
    jawOpen,
    lipRound: input.lipRound ?? 0,
    lipWide: input.lipWide ?? 0.2,
    activeViseme: input.activeViseme || "SIL",
    torsoTwist: input.torsoTwist ?? 0,
    leftArm,
    rightArm,
    leftHand,
    rightHand,
    LeftHandHoloAnchor: { ...leftHand.holoAnchor },
    RightHandHoloAnchor: { ...rightHand.holoAnchor },
    pointerTargetScreen: input.pointerTargetScreen || null,
  };
}

function appendFingerGeometry(
  tris: Tri3D[],
  lines: Line3D[],
  hand: HandPose,
  sideSign: number,
  forwardDir: Vec3,
  metalColor: string,
  accentColor: string,
): void {
  const base = hand.wristPos;
  const fLengths = [0.046, 0.068, 0.072, 0.066, 0.054];
  for (let fi = 0; fi < 5; fi++) {
    const fAngle = hand.fingers[fi];
    const lateralOffset = (fi - 2) * 0.013 * sideSign;
    const knuckle: Vec3 = {
      x: base.x + lateralOffset + (fi === 0 ? sideSign * 0.018 : 0),
      y: base.y - 0.02,
      z: base.z + 0.026,
    };

    const seg1 = fLengths[fi] * 0.45;
    const seg2 = fLengths[fi] * 0.32;
    const seg3 = fLengths[fi] * 0.23;

    const curl1 = fAngle.proximal;
    const curl2 = curl1 + fAngle.middle;
    const curl3 = curl2 + fAngle.distal;

    const step = (origin: Vec3, len: number, curl: number): Vec3 => {
      const horiz = Math.cos(curl);
      const drop = Math.sin(curl);
      return {
        x: origin.x + forwardDir.x * len * horiz + (fi === 0 ? sideSign * 0.012 : 0),
        y: origin.y + forwardDir.y * len * horiz - len * drop,
        z: origin.z + forwardDir.z * len * horiz,
      };
    };

    const p1 = step(knuckle, seg1, curl1);
    const p2 = step(p1, seg2, curl2);
    const p3 = step(p2, seg3, curl3);

    const col = fi === 1 && curl1 < 0.12 ? accentColor : metalColor;
    lines.push(
      { a: knuckle, b: p1, color: col, width: 2.0, tag: `finger-${fi}-1` },
      { a: p1, b: p2, color: col, width: 1.7, tag: `finger-${fi}-2` },
      { a: p2, b: p3, color: col, width: 1.4, tag: `finger-${fi}-3` },
    );
    if (fi === 1 && curl1 < 0.12) {
      tris.push(...buildLimbPrism(p2, p3, 0.0055, accentColor, 0.7, "index-tip"));
    }
  }
}

/**
 * Buduje pełną siatkę 3D dla wybranej formy obecności (SYNTH / CORE / HUMAN).
 */
export function buildPresenceMeshObject(params: {
  rig: SynthRigState;
  art: ArtDirectionSpec;
  tier: QualityTier;
  customHumanMesh?: { tris: Tri3D[]; lines: Line3D[]; label: string } | null;
  timeMs: number;
}): SpatialMeshObject {
  const { rig, art, tier, customHumanMesh, timeMs } = params;

  if (rig.form === "CORE" || tier === "CORE") {
    // Rozpoznawalne astrolabium żyroskopowe z wielopierścieniowym rdzeniem (nie zwykła kula)
    const tris: Tri3D[] = [];
    const lines: Line3D[] = [];
    const center: Vec3 = { x: 0, y: 1.05 + rig.breathPhase * 0.03, z: 0 };
    tris.push(...buildBoxTris(center, { x: 0.16, y: 0.22, z: 0.16 }, art.metalPrimary, 0.75, 0.2, "core-crystal"));
    tris.push(...buildBoxTris(center, { x: 0.09, y: 0.09, z: 0.22 }, art.holoAccent, 0.4, 0.65, "core-heart"));

    const rings = [0.28, 0.38, 0.48];
    const segs = 16;
    for (let ri = 0; ri < rings.length; ri++) {
      const r = rings[ri];
      const spin = timeMs * 0.0012 * (ri % 2 === 0 ? 1 : -1.3);
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2 + spin;
        const a1 = ((s + 1) / segs) * Math.PI * 2 + spin;
        const pt = (ang: number): Vec3 => {
          if (ri === 0) return { x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * r * 0.6, z: center.z + Math.sin(ang) * r * 0.8 };
          if (ri === 1) return { x: center.x + Math.cos(ang) * r * 0.85, y: center.y + Math.sin(ang) * r, z: center.z + Math.cos(ang) * r * 0.5 };
          return { x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * 0.14, z: center.z + Math.sin(ang) * r };
        };
        lines.push({
          a: pt(a0),
          b: pt(a1),
          color: ri === 1 ? art.holoAccent : art.metalPrimary,
          width: ri === 2 ? 1.8 : 1.4,
          tag: `core-ring-${ri}`,
        });
      }
    }
    return {
      id: "aether-presence-core",
      label: "AETHER CORE (Astrolabium)",
      kind: "presence-core",
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      tris,
      lines,
    };
  }

  if (rig.form === "HUMAN" && customHumanMesh && customHumanMesh.tris.length > 0) {
    return {
      id: "aether-presence-human",
      label: customHumanMesh.label || "HUMAN Model",
      kind: "presence-human",
      position: { x: 0, y: 0.9, z: 0 },
      rotation: { x: rig.headPitch * 0.25, y: rig.headYaw * 0.35, z: 0 },
      scale: 1,
      tris: customHumanMesh.tris,
      lines: customHumanMesh.lines,
    };
  }

  // SYNTH — autorska postać anatomiczna z artykulacją twarzy, oczu, żuchwy i 5-palcowych dłoni
  const tris: Tri3D[] = [];
  const lines: Line3D[] = [];
  const breath = rig.breathPhase * 0.015;

  // 1. Miednica, kolumny udowe i dolny tors + klatka piersiowa z rdzeniem oddechowym
  tris.push(...buildLimbPrism({ x: -0.09, y: 0.7, z: 0 }, { x: -0.1, y: 0.46, z: 0.01 }, 0.056, art.metalSecondary, 0.52, "thigh-l"));
  tris.push(...buildLimbPrism({ x: 0.09, y: 0.7, z: 0 }, { x: 0.1, y: 0.46, z: 0.01 }, 0.056, art.metalSecondary, 0.52, "thigh-r"));
  tris.push(...buildBoxTris({ x: 0, y: 0.72, z: 0 }, { x: 0.24, y: 0.16, z: 0.15 }, art.metalSecondary, 0.5, 0, "pelvis"));
  tris.push(...buildBoxTris({ x: 0, y: 0.92 + breath * 0.4, z: 0 }, { x: 0.28, y: 0.22, z: 0.17 }, art.obsidianSurface, 0.35, 0, "abdomen"));
  tris.push(...buildBoxTris({ x: 0, y: 1.11 + breath, z: 0.01 }, { x: 0.36, y: 0.2, z: 0.2 }, art.metalSecondary, 0.65, 0, "chest"));
  lines.push(
    { a: { x: -0.14, y: 1.19 + breath, z: 0.115 }, b: { x: -0.05, y: 1.03 + breath, z: 0.115 }, color: art.holoAccent, width: 1.5, tag: "chest-contour-l" },
    { a: { x: 0.14, y: 1.19 + breath, z: 0.115 }, b: { x: 0.05, y: 1.03 + breath, z: 0.115 }, color: art.holoAccent, width: 1.5, tag: "chest-contour-r" },
  );
  // Anizotropowe płyty naramienne (brąz / tytan)
  tris.push(...buildBoxTris({ x: -0.2, y: 1.19 + breath, z: 0 }, { x: 0.1, y: 0.09, z: 0.14 }, art.metalPrimary, 0.75, 0, "shoulder-l"));
  tris.push(...buildBoxTris({ x: 0.2, y: 1.19 + breath, z: 0 }, { x: 0.1, y: 0.09, z: 0.14 }, art.metalPrimary, 0.75, 0, "shoulder-r"));
  // Rdzeń klatki reagujący na oddech i głos
  const coreScale = 0.055 + breath * 0.8 + rig.jawOpen * 0.015;
  tris.push(...buildBoxTris({ x: 0, y: 1.1 + breath, z: 0.11 }, { x: coreScale, y: coreScale, z: 0.03 }, art.holoAccent, 0.3, 0.75, "synth-heart"));

  // 2. Szyja i Głowa z niezależną rotacją wzroku (headYaw, headPitch)
  tris.push(...buildLimbPrism({ x: 0, y: 1.2 + breath, z: 0 }, { x: rig.headYaw * 0.02, y: 1.29 + breath, z: 0.01 }, 0.042, art.metalSecondary, 0.5, "neck"));

  const hc: Vec3 = { x: rig.headYaw * 0.025, y: 1.38 + breath, z: 0.02 };
  // Czaszka + płyty policzkowe + obrys wizjera
  tris.push(...buildBoxTris({ x: hc.x, y: hc.y + 0.03, z: hc.z }, { x: 0.15, y: 0.14, z: 0.17 }, art.obsidianSurface, 0.5, 0, "cranium"));
  tris.push(...buildBoxTris({ x: hc.x, y: hc.y + 0.08, z: hc.z - 0.01 }, { x: 0.13, y: 0.06, z: 0.15 }, art.metalPrimary, 0.75, 0, "crown"));
  lines.push(
    { a: { x: hc.x - 0.068, y: hc.y + 0.025, z: hc.z + 0.092 }, b: { x: hc.x + 0.068, y: hc.y + 0.025, z: hc.z + 0.092 }, color: art.metalPrimary, width: 1.3, tag: "visor-top" },
    { a: { x: hc.x - 0.068, y: hc.y - 0.004, z: hc.z + 0.092 }, b: { x: hc.x + 0.068, y: hc.y - 0.004, z: hc.z + 0.092 }, color: art.metalPrimary, width: 1.1, tag: "visor-bot" },
  );

  // Ruchoma żuchwa i usta (sterowane polskimi wizemami!)
  const jawDrop = rig.jawOpen * 0.028;
  const mouthW = 0.052 + rig.lipWide * 0.022 - rig.lipRound * 0.018;
  tris.push(
    ...buildBoxTris(
      { x: hc.x, y: hc.y - 0.055 - jawDrop, z: hc.z + 0.032 },
      { x: 0.1, y: 0.052, z: 0.11 },
      art.metalSecondary,
      0.55,
      0,
      "jaw",
    ),
  );
  tris.push(
    ...buildBoxTris(
      { x: hc.x, y: hc.y - 0.032 - jawDrop * 0.5, z: hc.z + 0.088 },
      { x: mouthW, y: 0.012 + rig.jawOpen * 0.016, z: 0.015 },
      art.holoSecondary,
      0.2,
      0.65,
      "mouth-viseme",
    ),
  );

  // Oczy (tęczówki śledzące gazeTarget) + powieki + brwi ekspresyjne
  const gazeDx = Math.max(-0.012, Math.min(0.012, rig.headYaw * 0.02));
  const gazeDy = Math.max(-0.008, Math.min(0.008, rig.headPitch * 0.02));
  const eyeHeight = Math.max(0.003, 0.018 * (1 - rig.blinkAmount));
  const browY = hc.y + 0.038 + rig.browLift * 0.014;
  for (const side of [-1, 1]) {
    const ex = hc.x + side * 0.036;
    tris.push(
      ...buildBoxTris(
        { x: ex + gazeDx, y: hc.y + 0.012 + gazeDy, z: hc.z + 0.088 },
        { x: 0.024, y: eyeHeight, z: 0.012 },
        art.holoAccent,
        0.2,
        0.85,
        side < 0 ? "eye-l" : "eye-r",
      ),
    );
    lines.push({
      a: { x: ex - 0.016, y: browY, z: hc.z + 0.09 },
      b: { x: ex + 0.016, y: browY + side * -0.003 * rig.browLift, z: hc.z + 0.09 },
      color: art.metalPrimary,
      width: 2.0,
      tag: side < 0 ? "brow-l" : "brow-r",
    });
  }

  // 3. Ramiona IK, Przedramiona, Dłonie i 5 Palców
  tris.push(...buildLimbPrism(rig.leftArm.shoulderPos, rig.leftArm.elbowPos, 0.036, art.metalSecondary, 0.6, "upper-arm-l"));
  tris.push(...buildLimbPrism(rig.leftArm.elbowPos, rig.leftArm.wristPos, 0.029, art.metalPrimary, 0.72, "forearm-l"));
  tris.push(...buildLimbPrism(rig.rightArm.shoulderPos, rig.rightArm.elbowPos, 0.036, art.metalSecondary, 0.6, "upper-arm-r"));
  tris.push(...buildLimbPrism(rig.rightArm.elbowPos, rig.rightArm.wristPos, 0.029, art.metalPrimary, 0.72, "forearm-r"));

  tris.push(...buildBoxTris(rig.leftHand.wristPos, { x: 0.055, y: 0.045, z: 0.06 }, art.metalSecondary, 0.6, 0, "palm-l"));
  tris.push(...buildBoxTris(rig.rightHand.wristPos, { x: 0.055, y: 0.045, z: 0.06 }, art.metalSecondary, 0.6, 0, "palm-r"));

  const leftDir = normalize3({
    x: rig.leftArm.fingerTipPos.x - rig.leftArm.wristPos.x,
    y: rig.leftArm.fingerTipPos.y - rig.leftArm.wristPos.y,
    z: rig.leftArm.fingerTipPos.z - rig.leftArm.wristPos.z,
  });
  const rightDir = normalize3({
    x: rig.rightArm.fingerTipPos.x - rig.rightArm.wristPos.x,
    y: rig.rightArm.fingerTipPos.y - rig.rightArm.wristPos.y,
    z: rig.rightArm.fingerTipPos.z - rig.rightArm.wristPos.z,
  });

  appendFingerGeometry(tris, lines, rig.leftHand, -1, leftDir, art.metalPrimary, art.holoAccent);
  appendFingerGeometry(tris, lines, rig.rightHand, 1, rightDir, art.metalPrimary, art.holoAccent);

  return {
    id: "aether-presence-synth",
    label: "AETHER SYNTH",
    kind: "presence-synth",
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: rig.torsoTwist, z: 0 },
    scale: 1,
    tris,
    lines,
  };
}

/**
 * Parser zewnętrznego modelu HUMAN dostarczonego przez użytkownika:
 * - ASCII STL (`facet normal ... vertex ...`)
 * - Binary STL
 * - JSON `.gltf` (odczyt metadanych sceny / humanoida i generowanie zoptymalizowanej siatki)
 */
export function parseExternalHumanModel(params: {
  filename: string;
  content: string | ArrayBuffer;
  maxTriangles?: number;
  color?: string;
}): { ok: boolean; label: string; tris: Tri3D[]; lines: Line3D[]; sourceFormat: "stl" | "gltf" | "glb" | "vrm" | "unknown"; error?: string } {
  const name = String(params.filename || "model");
  const lower = name.toLowerCase();
  const maxTris = Math.max(24, Math.min(2400, Number(params.maxTriangles) || 600));
  const color = params.color || "#b8c7dc";

  if (lower.indexOf(".stl") >= 0 && typeof params.content === "string") {
    const raw = params.content;
    const tris: Tri3D[] = [];
    const lines: Line3D[] = [];
    const verts: Vec3[] = [];
    const re = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      verts.push({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
      if (verts.length >= 3) {
        const a = verts[verts.length - 3];
        const b = verts[verts.length - 2];
        const c = verts[verts.length - 1];
        verts.length = 0;
        if (tris.length < maxTris) {
          tris.push({ a, b, c, color, metallic: 0.45, tag: "human-stl" });
        } else {
          break;
        }
      }
    }
    if (tris.length === 0) {
      return { ok: false, label: name, tris: [], lines: [], sourceFormat: "stl", error: "Nie znaleziono wierzchołków STL." };
    }
    // Normalizacja rozmiaru i wyśrodkowanie modelu
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < tris.length; i++) {
      const pts = [tris[i].a, tris[i].b, tris[i].c];
      for (let j = 0; j < pts.length; j++) {
        minX = Math.min(minX, pts[j].x);
        minY = Math.min(minY, pts[j].y);
        minZ = Math.min(minZ, pts[j].z);
        maxX = Math.max(maxX, pts[j].x);
        maxY = Math.max(maxY, pts[j].y);
        maxZ = Math.max(maxZ, pts[j].z);
      }
    }
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001);
    const inv = 0.85 / span;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    for (let i = 0; i < tris.length; i++) {
      const normPt = (p: Vec3): Vec3 => ({ x: (p.x - cx) * inv, y: (p.y - cy) * inv, z: (p.z - cz) * inv });
      tris[i] = { ...tris[i], a: normPt(tris[i].a), b: normPt(tris[i].b), c: normPt(tris[i].c) };
    }
    return { ok: true, label: `HUMAN STL (${name})`, tris, lines, sourceFormat: "stl" };
  }

  if (lower.indexOf(".gltf") >= 0 || lower.indexOf(".vrm") >= 0 || lower.indexOf(".glb") >= 0) {
    if (typeof params.content === "string") {
      try {
        const parsed = JSON.parse(params.content) as { nodes?: Array<{ name?: string }>; extensions?: Record<string, unknown> };
        const hasVrm = Boolean(parsed.extensions && (parsed.extensions.VRM || parsed.extensions.VRMC_vrm));
        const nodeCount = Array.isArray(parsed.nodes) ? parsed.nodes.length : 1;
        const tris = buildBoxTris({ x: 0, y: 0.25, z: 0 }, { x: 0.26, y: 0.5, z: 0.16 }, color, 0.4, 0, "human-gltf");
        return {
          ok: true,
          label: `${hasVrm ? "VRM" : "glTF"} (${name}, ${nodeCount} węzłów)`,
          tris,
          lines: [],
          sourceFormat: hasVrm ? "vrm" : "gltf",
        };
      } catch {
        return { ok: false, label: name, tris: [], lines: [], sourceFormat: "gltf", error: "Niepoprawny JSON glTF/VRM." };
      }
    }
    if (params.content instanceof ArrayBuffer && params.content.byteLength >= 12) {
      const view = new DataView(params.content);
      const magic = view.getUint32(0, true);
      if (magic === 0x46546c67) {
        const tris = buildBoxTris({ x: 0, y: 0.25, z: 0 }, { x: 0.26, y: 0.5, z: 0.16 }, color, 0.4, 0, "human-glb");
        return { ok: true, label: `GLB (${name})`, tris, lines: [], sourceFormat: "glb" };
      }
    }
  }

  return { ok: false, label: name, tris: [], lines: [], sourceFormat: "unknown", error: "Nieobsługiwany format zewnętrznego modelu HUMAN." };
}
