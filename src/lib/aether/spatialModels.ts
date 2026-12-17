/**
 * JARVIS AETHER OMNIVERSE — Parametryczna Biblioteka Modeli Przestrzennych (Etap A3).
 *
 * Zapewnia 13 technicznych modeli 3D bez potrzeby dostarczania ręcznych plików .glb:
 * `TO-220`, `MOSFET`, `NE555`, `Diode`, `Heatsink`, `DC_Motor` (z animacją wirnika i pola B),
 * `Relay`, `PCB`, `LiIon_Cell`, `CPU`, `GPU`, `RAM`, `PSU`,
 * plus konwerter siatek z istniejącego generatora STL z P5 (`stlGenerator.ts`).
 * 100% ES2019 safe.
 */
import { generateWaterproofEnclosureStl, type EnclosureSpec } from "../omni/stlGenerator";
import type { ArtDirectionSpec, Line3D, SpatialMeshObject, Tri3D, Vec3 } from "./types";

function boxTris(center: Vec3, size: Vec3, color: string, metallic = 0.5, emissive = 0, tag?: string): Tri3D[] {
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

export const PARAMETRIC_MODEL_CATALOG = [
  "TO-220",
  "MOSFET",
  "NE555",
  "Diode",
  "Heatsink",
  "DC_Motor",
  "Relay",
  "PCB",
  "LiIon_Cell",
  "CPU",
  "GPU",
  "RAM",
  "PSU",
] as const;

export type ParametricModelKind = (typeof PARAMETRIC_MODEL_CATALOG)[number];

/**
 * Tworzy parametryczny model techniczny 3D z wyprowadzonymi pozycjami pinów i rozkładem części.
 */
export function buildParametricModel(params: {
  id: string;
  kind: string;
  label?: string;
  position: Vec3;
  rotation?: Vec3;
  scale?: number;
  exploded?: number;
  timeMs?: number;
  art: ArtDirectionSpec;
}): SpatialMeshObject {
  const k = params.kind;
  const ex = Math.max(0, Math.min(1, Number(params.exploded) || 0));
  const t = Number(params.timeMs) || 0;
  const tris: Tri3D[] = [];
  const lines: Line3D[] = [];
  const pins: NonNullable<SpatialMeshObject["pins"]> = [];
  const parts: NonNullable<SpatialMeshObject["parts"]> = [];

  if (k === "MOSFET" || k === "TO-220") {
    // Obudowa TO-220 z wkładką chłodzącą i precyzyjnymi pinami G, D, S
    tris.push(...boxTris({ x: 0, y: 0.08 + ex * 0.04, z: -0.015 }, { x: 0.1, y: 0.09, z: 0.016 }, "#c0c7d1", 0.85, 0, "tab"));
    tris.push(...boxTris({ x: 0, y: 0.02, z: 0 }, { x: 0.1, y: 0.09, z: 0.044 }, "#1e2430", 0.25, 0, "epoxy-body"));
    const pinDefs: Array<{ id: string; label: string; x: number; role: string }> = [
      { id: "G", label: "G (Gate · Bramka)", x: -0.032, role: "gate" },
      { id: "D", label: "D (Drain · Dren)", x: 0, role: "drain" },
      { id: "S", label: "S (Source · Źródło)", x: 0.032, role: "source" },
    ];
    for (let i = 0; i < pinDefs.length; i++) {
      const p = pinDefs[i];
      tris.push(...boxTris({ x: p.x, y: -0.075, z: 0 }, { x: 0.011, y: 0.1, z: 0.01 }, "#d4af7a", 0.9, 0.15, `pin-${p.id}`));
      pins.push({ id: p.id, label: p.label, localPos: { x: p.x, y: -0.11, z: 0.01 }, role: p.role });
    }
    parts.push(
      { id: "tab", label: "Wkładka radiatora (D)", explodeOffset: { x: 0, y: 0.05, z: -0.02 } },
      { id: "body", label: "Korpus TO-220", explodeOffset: { x: 0, y: 0, z: 0 } },
    );
  } else if (k === "DC_Motor") {
    // Stojan (bieguny N i S), wirnik obracający się w czasie, komutator, szczotki i linie pola B
    const rotorAngle = t * 0.004;
    const statorSpread = ex * 0.14;
    // Biegun N (lewy) i S (prawy)
    tris.push(...boxTris({ x: -0.13 - statorSpread, y: 0, z: 0 }, { x: 0.06, y: 0.18, z: 0.16 }, "#c94a4a", 0.45, 0.1, "stator-n"));
    tris.push(...boxTris({ x: 0.13 + statorSpread, y: 0, z: 0 }, { x: 0.06, y: 0.18, z: 0.16 }, "#3b82f6", 0.45, 0.1, "stator-s"));
    // Wirnik obracający się wokół osi Z
    const rCos = Math.cos(rotorAngle) * 0.075;
    const rSin = Math.sin(rotorAngle) * 0.075;
    tris.push(...boxTris({ x: 0, y: 0, z: 0 }, { x: 0.08, y: 0.08, z: 0.13 }, params.art.metalPrimary, 0.8, 0, "rotor-core"));
    lines.push(
      { a: { x: -rCos, y: -rSin, z: 0.075 }, b: { x: rCos, y: rSin, z: 0.075 }, color: "#f59e0b", width: 2.8, tag: "coil-loop" },
      { a: { x: -rCos, y: -rSin, z: -0.075 }, b: { x: rCos, y: rSin, z: -0.075 }, color: "#f59e0b", width: 2.8, tag: "coil-loop-back" },
    );
    // Komutator i szczotki węglowe (wysunięte na osi +Z w widoku rozstrzelonym)
    const commZ = 0.11 + ex * 0.09;
    tris.push(...boxTris({ x: 0, y: 0, z: commZ }, { x: 0.055, y: 0.055, z: 0.04 }, "#d4af7a", 0.85, 0.1, "commutator"));
    tris.push(...boxTris({ x: -0.048, y: 0, z: commZ }, { x: 0.025, y: 0.024, z: 0.032 }, "#2b303a", 0.2, 0, "brush-l"));
    tris.push(...boxTris({ x: 0.048, y: 0, z: commZ }, { x: 0.025, y: 0.024, z: 0.032 }, "#2b303a", 0.2, 0, "brush-r"));
    // Wektory pola magnetycznego N -> S
    for (const fy of [-0.05, 0, 0.05]) {
      lines.push({ a: { x: -0.09, y: fy, z: 0 }, b: { x: 0.09, y: fy, z: 0 }, color: params.art.holoAccent, width: 1.2, alpha: 0.65, tag: "b-field" });
    }
    pins.push(
      { id: "POS", label: "Szczotka +", localPos: { x: -0.06, y: 0, z: commZ } },
      { id: "NEG", label: "Szczotka -", localPos: { x: 0.06, y: 0, z: commZ } },
      { id: "SHAFT", label: "Wał wirnika", localPos: { x: 0, y: 0, z: -0.11 } },
    );
    parts.push(
      { id: "stator", label: "Stojan magnetyczny (N / S)", explodeOffset: { x: 0.14, y: 0, z: 0 } },
      { id: "rotor", label: "Wirnik (uzwojenie)", explodeOffset: { x: 0, y: 0, z: 0 } },
      { id: "commutator", label: "Komutator + Szczotki", explodeOffset: { x: 0, y: 0, z: 0.09 } },
    );
  } else if (k === "NE555" || k === "CPU") {
    const w = k === "CPU" ? 0.14 : 0.09;
    tris.push(...boxTris({ x: 0, y: 0.015, z: 0 }, { x: w, y: 0.026, z: w * 0.85 }, k === "CPU" ? "#263244" : "#181d26", 0.45, 0, "ic-pkg"));
    if (k === "CPU") {
      tris.push(...boxTris({ x: 0, y: 0.032 + ex * 0.04, z: 0 }, { x: w * 0.78, y: 0.012, z: w * 0.65 }, "#b8c2d1", 0.88, 0, "ihs"));
    }
    for (let p = 0; p < 4; p++) {
      const px = (p - 1.5) * (w * 0.22);
      pins.push({ id: `P${p + 1}`, label: `Pin ${p + 1}`, localPos: { x: px, y: -0.01, z: w * 0.45 } });
      lines.push({ a: { x: px, y: 0.005, z: w * 0.4 }, b: { x: px, y: -0.02, z: w * 0.48 }, color: "#d4af7a", width: 1.8 });
    }
  } else if (k === "Diode") {
    tris.push(...boxTris({ x: 0, y: 0, z: 0 }, { x: 0.11, y: 0.038, z: 0.038 }, "#1c222e", 0.3, 0, "diode-body"));
    tris.push(...boxTris({ x: 0.035, y: 0, z: 0 }, { x: 0.016, y: 0.041, z: 0.041 }, "#cbd5e1", 0.75, 0.2, "cathode-band"));
    lines.push(
      { a: { x: -0.055, y: 0, z: 0 }, b: { x: -0.1, y: 0, z: 0 }, color: "#d4af7a", width: 2 },
      { a: { x: 0.055, y: 0, z: 0 }, b: { x: 0.1, y: 0, z: 0 }, color: "#d4af7a", width: 2 },
    );
    pins.push({ id: "A", label: "Anoda (A)", localPos: { x: -0.1, y: 0, z: 0 } }, { id: "K", label: "Katoda (K)", localPos: { x: 0.1, y: 0, z: 0 } });
  } else if (k === "Heatsink") {
    tris.push(...boxTris({ x: 0, y: -0.03, z: 0 }, { x: 0.18, y: 0.018, z: 0.14 }, params.art.metalSecondary, 0.75, 0, "hs-base"));
    for (let f = -3; f <= 3; f++) {
      tris.push(...boxTris({ x: f * 0.024, y: 0.025 + ex * 0.02, z: 0 }, { x: 0.008, y: 0.09, z: 0.14 }, params.art.metalPrimary, 0.85, 0, `fin-${f}`));
    }
  } else if (k === "PCB") {
    tris.push(...boxTris({ x: 0, y: 0, z: 0 }, { x: 0.24, y: 0.016, z: 0.16 }, "#134e4a", 0.35, 0, "pcb-board"));
    tris.push(...boxTris({ x: -0.05, y: 0.022 + ex * 0.03, z: -0.02 }, { x: 0.055, y: 0.024, z: 0.04 }, "#1e293b", 0.4, 0, "ne555-ic"));
    tris.push(...boxTris({ x: 0.05, y: 0.032 + ex * 0.04, z: 0.01 }, { x: 0.045, y: 0.045, z: 0.03 }, params.art.metalPrimary, 0.75, 0, "q1-mosfet"));
    lines.push({ a: { x: -0.05, y: 0.012, z: -0.02 }, b: { x: 0.05, y: 0.012, z: 0.01 }, color: params.art.holoAccent, width: 1.8 });
    pins.push({ id: "VIN", label: "Zasilanie 12V", localPos: { x: -0.1, y: 0.02, z: 0.06 } }, { id: "OUT", label: "Wyjście PWM", localPos: { x: 0.1, y: 0.02, z: 0.06 } });
  } else if (k === "Relay" || k === "LiIon_Cell" || k === "GPU" || k === "RAM" || k === "PSU") {
    const colorMap: Record<string, string> = {
      Relay: "#2563eb",
      LiIon_Cell: "#0891b2",
      GPU: "#334155",
      RAM: "#0f766e",
      PSU: "#1f2937",
    };
    const dimMap: Record<string, Vec3> = {
      Relay: { x: 0.12, y: 0.09, z: 0.09 },
      LiIon_Cell: { x: 0.07, y: 0.19, z: 0.07 },
      GPU: { x: 0.28, y: 0.055, z: 0.13 },
      RAM: { x: 0.24, y: 0.075, z: 0.016 },
      PSU: { x: 0.2, y: 0.12, z: 0.17 },
    };
    const dim = dimMap[k] || { x: 0.14, y: 0.1, z: 0.12 };
    tris.push(...boxTris({ x: 0, y: 0, z: 0 }, dim, colorMap[k] || params.art.metalSecondary, 0.55, 0.05, `model-${k}`));
    pins.push({ id: "MAIN", label: `${k} Terminal`, localPos: { x: 0, y: dim.y * 0.55, z: 0 } });
  } else {
    tris.push(...boxTris({ x: 0, y: 0, z: 0 }, { x: 0.14, y: 0.14, z: 0.14 }, params.art.metalPrimary, 0.6, 0, "generic"));
  }

  return {
    id: params.id,
    label: params.label || k,
    kind: k,
    position: { ...params.position },
    rotation: params.rotation ? { ...params.rotation } : { x: 0.15, y: 0.35, z: 0 },
    scale: params.scale || 1,
    tris,
    lines,
    pins,
    parts,
  };
}

/**
 * Integracja z istniejącym generatorem obudów STL z Etapu P5 (`src/lib/omni/stlGenerator.ts`):
 * generuje domkniętą siatkę obudowy STL dla PCB i zamienia ją na obiekt przestrzenny AETHER.
 */
export function buildStlEnclosureSpatialObject(params: {
  id: string;
  spec: EnclosureSpec;
  position: Vec3;
  art: ArtDirectionSpec;
  maxTriangles?: number;
}): { object: SpatialMeshObject; filename: string; triangleCount: number; isWatertight: boolean } {
  const generated = generateWaterproofEnclosureStl(params.spec);
  const maxTris = Math.max(24, Math.min(800, Number(params.maxTriangles) || 360));
  const tris: Tri3D[] = [];
  const verts: Vec3[] = [];
  const re = /vertex\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)/g;
  let m: RegExpExecArray | null;
  const normScale = 0.0028;

  while ((m = re.exec(generated.stlText)) !== null) {
    verts.push({
      x: (Number(m[1]) - generated.outerDimsMm.width * 0.5) * normScale,
      y: (Number(m[3]) - generated.outerDimsMm.height * 0.5) * normScale,
      z: (Number(m[2]) - generated.outerDimsMm.depth * 0.5) * normScale,
    });
    if (verts.length >= 3) {
      tris.push({
        a: verts[0],
        b: verts[1],
        c: verts[2],
        color: params.art.metalSecondary,
        metallic: 0.4,
        tag: "p5-stl-enclosure",
      });
      verts.length = 0;
      if (tris.length >= maxTris) break;
    }
  }

  return {
    object: {
      id: params.id,
      label: `Obudowa STL (${generated.filename})`,
      kind: "STL_ENCLOSURE",
      position: { ...params.position },
      rotation: { x: 0.28, y: 0.45, z: 0 },
      scale: 1,
      tris,
      lines: [],
    },
    filename: generated.filename,
    triangleCount: generated.triangleCount,
    isWatertight: generated.watertightAudit.isWatertight,
  };
}
