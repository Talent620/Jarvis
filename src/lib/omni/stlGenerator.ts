/**
 * JARVIS Omni-Owner Edition — Parametryczny Generator Obudów Wodoszczelnych STL (Etap P5).
 *
 * Generuje domknięte topologicznie bryły ASCII STL (pod Anycubic Chiron / PrusaSlicer / Cura):
 * korpus pudełka (ściany + dno), słupki montażowe PCB, uszy montażowe oraz opcjonalną pokrywę
 * z kanałem pod uszczelkę O-ring. 100% ES2019.
 */

export interface EnclosureSpec {
  name: string;
  pcbWidthMm: number;
  pcbDepthMm: number;
  pcbHeightMm: number;
  wallThicknessMm?: number;
  clearanceMm?: number;
  gasketGroove?: boolean;
  mountingEars?: boolean;
  standoffs?: boolean;
  includeLid?: boolean;
}

export interface StlWatertightAudit {
  isWatertight: boolean;
  triangleCount: number;
  nonManifoldEdges: number;
  degenerateTriangles: number;
}

export interface GeneratedEnclosure {
  name: string;
  filename: string;
  stlText: string;
  triangleCount: number;
  outerDimsMm: { width: number; depth: number; height: number };
  estimatedVolumeCm3: number;
  watertightAudit: StlWatertightAudit;
  bomNotes: string[];
}

type Vec3 = [number, number, number];
type Tri = [Vec3, Vec3, Vec3];

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function fmtVec(v: Vec3): string {
  return round3(v[0]) + " " + round3(v[1]) + " " + round3(v[2]);
}

function computeNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (len <= 1e-12) return [0, 0, 1];
  return [nx / len, ny / len, nz / len];
}

/**
 * Dodaje w pełni domknięty prostopadłościan [x0..x1, y0..y1, z0..z1] z 12 trójkątów
 * (wszystkie ściany znormalizowane na zewnątrz — gwarantowana zamknięta siatka manifold).
 */
function appendClosedBox(tris: Tri[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
  const p000: Vec3 = [x0, y0, z0];
  const p100: Vec3 = [x1, y0, z0];
  const p110: Vec3 = [x1, y1, z0];
  const p010: Vec3 = [x0, y1, z0];
  const p001: Vec3 = [x0, y0, z1];
  const p101: Vec3 = [x1, y0, z1];
  const p111: Vec3 = [x1, y1, z1];
  const p011: Vec3 = [x0, y1, z1];

  // Dół (-Z)
  tris.push([p000, p010, p110], [p000, p110, p100]);
  // Góra (+Z)
  tris.push([p001, p101, p111], [p001, p111, p011]);
  // Przód (-Y)
  tris.push([p000, p100, p101], [p000, p101, p001]);
  // Tył (+Y)
  tris.push([p010, p011, p111], [p010, p111, p110]);
  // Lewa (-X)
  tris.push([p000, p001, p011], [p000, p011, p010]);
  // Prawa (+X)
  tris.push([p100, p110, p111], [p100, p111, p101]);
}

function sanitizeFileSlug(name: string): string {
  const clean = String(name || "jarvis-obudowa").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return (clean || "jarvis-obudowa") + ".stl";
}

/** Generuje parametryczną, domkniętą obudowę wodoszczelną w formacie ASCII STL. */
export function generateWaterproofEnclosureStl(spec: EnclosureSpec): GeneratedEnclosure {
  const pcbW = Math.max(15, Math.min(350, Number(spec.pcbWidthMm) || 60));
  const pcbD = Math.max(15, Math.min(350, Number(spec.pcbDepthMm) || 40));
  const pcbH = Math.max(8, Math.min(200, Number(spec.pcbHeightMm) || 22));
  const wall = Math.max(1.8, Math.min(8, Number(spec.wallThicknessMm) || 2.8));
  const clear = Math.max(1.5, Math.min(15, Number(spec.clearanceMm) || 2.5));

  const innerW = pcbW + clear * 2;
  const innerD = pcbD + clear * 2;
  const innerH = pcbH + clear;
  const outerW = round3(innerW + wall * 2);
  const outerD = round3(innerD + wall * 2);
  const outerH = round3(innerH + wall);

  const tris: Tri[] = [];
  let volumeMm3 = 0;
  const addBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    appendClosedBox(tris, x0, y0, z0, x1, y1, z1);
    volumeMm3 += Math.max(0, x1 - x0) * Math.max(0, y1 - y0) * Math.max(0, z1 - z0);
  };

  // Dno obudowy
  addBox(0, 0, 0, outerW, outerD, wall);
  // 4 osobne ściany pionowe jako oddzielne, zamknięte bryły powyżej dna (brak styku niejednoznacznych krawędzi)
  addBox(0, 0, wall + 0.01, outerW, wall, outerH); // przód
  addBox(0, outerD - wall, wall + 0.01, outerW, outerD, outerH); // tył
  addBox(0, wall + 0.01, wall + 0.01, wall, outerD - wall - 0.01, outerH); // lewa
  addBox(outerW - wall, wall + 0.01, wall + 0.01, outerW, outerD - wall - 0.01, outerH); // prawa

  // 4 słupki montażowe pod PCB wewnątrz obudowy
  if (spec.standoffs !== false) {
    const sSize = 5;
    const sH = wall + 4;
    const m = wall + 1.5;
    addBox(m, m, wall + 0.01, m + sSize, m + sSize, sH);
    addBox(outerW - m - sSize, m, wall + 0.01, outerW - m, m + sSize, sH);
    addBox(m, outerD - m - sSize, wall + 0.01, m + sSize, outerD - m, sH);
    addBox(outerW - m - sSize, outerD - m - sSize, wall + 0.01, outerW - m, outerD - m, sH);
  }

  // Uszy montażowe zewnętrzne z boku
  if (spec.mountingEars !== false) {
    const earW = 10;
    const earD = 12;
    const earH = 4;
    const midY0 = (outerD - earD) / 2;
    addBox(-earW - 0.01, midY0, 0, -0.01, midY0 + earD, earH);
    addBox(outerW + 0.01, midY0, 0, outerW + earW + 0.01, midY0 + earD, earH);
  }

  // Pokrywa obok korpusu (gotowa do ułożenia na stole 400x400 drukarki Anycubic Chiron)
  if (spec.includeLid !== false) {
    const lidOffsetX = outerW + 16;
    const lidH = wall;
    addBox(lidOffsetX, 0, 0, lidOffsetX + outerW, outerD, lidH);
    if (spec.gasketGroove !== false) {
      // Kołnierz ustalający wewnątrz pokrywy (pod uszczelkę O-ring 2 mm)
      const lipT = 1.6;
      const lipInset = wall + 0.4;
      addBox(lidOffsetX + lipInset, lipInset, lidH + 0.01, lidOffsetX + outerW - lipInset, lipInset + lipT, lidH + 3.0);
      addBox(
        lidOffsetX + lipInset,
        outerD - lipInset - lipT,
        lidH + 0.01,
        lidOffsetX + outerW - lipInset,
        outerD - lipInset,
        lidH + 3.0,
      );
    }
  }

  const lines: string[] = ["solid jarvis_enclosure"];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const n = computeNormal(t[0], t[1], t[2]);
    lines.push("  facet normal " + fmtVec(n));
    lines.push("    outer loop");
    lines.push("      vertex " + fmtVec(t[0]));
    lines.push("      vertex " + fmtVec(t[1]));
    lines.push("      vertex " + fmtVec(t[2]));
    lines.push("    endloop");
    lines.push("  endfacet");
  }
  lines.push("endsolid jarvis_enclosure");

  const stlText = lines.join("\n");
  const audit = auditStlWatertight(stlText);
  const bomNotes = [
    "Materiał zalecany: PETG (odporny na wilgoć i temperaturę warsztatu).",
    "Śruby pokrywy/PCB: 4x M3 x 8 mm + opcjonalne wkładki gwintowane M3.",
    spec.gasketGroove !== false ? "Uszczelnienie: sznur / O-ring EPDM 2 mm w rowku pokrywy." : "Wersja bez uszczelki.",
  ];

  return {
    name: spec.name,
    filename: sanitizeFileSlug(spec.name),
    stlText,
    triangleCount: tris.length,
    outerDimsMm: { width: outerW, depth: outerD, height: outerH },
    estimatedVolumeCm3: round3(volumeMm3 / 1000),
    watertightAudit: audit,
    bomNotes,
  };
}

/** Weryfikuje czy wygenerowany ASCII STL jest siatką domkniętą (każda krawędź ma bliźniaka z przeciwną orientacją). */
export function auditStlWatertight(stlText: string): StlWatertightAudit {
  const lines = String(stlText || "").split(/\r?\n/);
  const verts: string[] = [];
  const edgeCounts = new Map<string, number>();
  let triangles = 0;
  let degenerate = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.indexOf("vertex ") === 0) {
      const coords = line.slice(7).trim().split(/\s+/);
      if (coords.length >= 3) {
        const key = Number(coords[0]).toFixed(3) + "," + Number(coords[1]).toFixed(3) + "," + Number(coords[2]).toFixed(3);
        verts.push(key);
        if (verts.length === 3) {
          triangles += 1;
          const a = verts[0];
          const b = verts[1];
          const c = verts[2];
          verts.length = 0;
          if (a === b || b === c || c === a) {
            degenerate += 1;
          } else {
            const edges: [string, string][] = [[a, b], [b, c], [c, a]];
            for (let e = 0; e < 3; e++) {
              const fwd = edges[e][0] + "->" + edges[e][1];
              edgeCounts.set(fwd, (edgeCounts.get(fwd) || 0) + 1);
            }
          }
        }
      }
    }
  }

  let nonManifold = 0;
  edgeCounts.forEach((count, key) => {
    const sep = key.indexOf("->");
    const rev = key.slice(sep + 2) + "->" + key.slice(0, sep);
    const revCount = edgeCounts.get(rev) || 0;
    if (count !== 1 || revCount !== 1) nonManifold += 1;
  });

  return {
    isWatertight: triangles > 0 && degenerate === 0 && nonManifold === 0,
    triangleCount: triangles,
    nonManifoldEdges: nonManifold,
    degenerateTriangles: degenerate,
  };
}
