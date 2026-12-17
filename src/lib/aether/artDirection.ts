/**
 * JARVIS AETHER OMNIVERSE — Premium Visual Director (Etap A1).
 *
 * 3 autorskie warianty art direction (bez kopiowania Iron Mana i krzykliwego cyberpunku):
 *  1. ASTRAL_BRONZE_OBSIDIAN — monumentalny obsydian + szczotkowany brąz/tytan + światło platynowo-cyjanowe (Zwycięzca R&D).
 *  2. CELESTIAL_QUARTZ — architektura obserwatorium z matowego kwarcu, grafitu i chłodnego złota.
 *  3. ABYSSAL_BIOLUM — głęboki atrament oceaniczny z organicznymi strukturami i subtelną bioluminescencją.
 * 100% ES2019 safe.
 */
import type { ArtDirectionId, ArtDirectionSpec, HardwareCapabilitiesSnapshot } from "./types";

export const ART_DIRECTIONS: Record<ArtDirectionId, ArtDirectionSpec> = {
  ASTRAL_BRONZE_OBSIDIAN: {
    id: "ASTRAL_BRONZE_OBSIDIAN",
    name: "Astral Bronze & Obsidian",
    tagline: "Monumentalna pracownia z ciemnego obsydianu, anodyzowanego brązu i chłodnej platyny.",
    bgTop: "#06080e",
    bgBottom: "#0e131e",
    obsidianSurface: "#121722",
    metalPrimary: "#b8956a",
    metalSecondary: "#4b5568",
    fresnelRim: "#7de2d1",
    holoAccent: "#56cfe1",
    holoSecondary: "#d4af7a",
    keyLightDir: { x: 0.48, y: 0.68, z: 0.55 },
    fillLightDir: { x: -0.6, y: 0.2, z: 0.4 },
    fogDensity: 0.14,
    gridColor: "rgba(184, 149, 106, 0.14)",
    typographyStyle: "Architectural Sans + Tabular Technical Mono",
    gpuCostScore: 0.88,
    clarityScore: 0.96,
    originalityScore: 0.95,
    rationale:
      "Najwyższy kontrast między sylwetką SYNTH ze szczotkowanego tytanu/brązu a siatkami holograficznymi przy zerowym narzucie rozmyć GPU (pełna wydajność na SwiftShader i iGPU).",
  },
  CELESTIAL_QUARTZ: {
    id: "CELESTIAL_QUARTZ",
    name: "Celestial Quartz Observatory",
    tagline: "Precyzyjna komora planetarna z matowego kwarcu, łupku i czystej bieli optycznej.",
    bgTop: "#0a0e16",
    bgBottom: "#172030",
    obsidianSurface: "#1b2434",
    metalPrimary: "#c9d2e0",
    metalSecondary: "#63728a",
    fresnelRim: "#e9c46a",
    holoAccent: "#a8dadc",
    holoSecondary: "#e9c46a",
    keyLightDir: { x: -0.45, y: 0.72, z: 0.52 },
    fillLightDir: { x: 0.55, y: 0.15, z: 0.45 },
    fogDensity: 0.18,
    gridColor: "rgba(201, 210, 224, 0.15)",
    typographyStyle: "Editorial Geometric + Crisp Instrument Labels",
    gpuCostScore: 0.82,
    clarityScore: 0.91,
    originalityScore: 0.89,
    rationale:
      "Doskonała czytelność techniczna schematów PCB i modeli STL, nieznacznie jaśniejsze tło zmniejsza jednak separację słabszych refleksów.",
  },
  ABYSSAL_BIOLUM: {
    id: "ABYSSAL_BIOLUM",
    name: "Abyssal Bioluminescence",
    tagline: "Głęboka przestrzeń głębinowa z organicznymi membranami i światłem szmaragdowo-morskim.",
    bgTop: "#03070b",
    bgBottom: "#071720",
    obsidianSurface: "#0b1e28",
    metalPrimary: "#6f8e9a",
    metalSecondary: "#28414e",
    fresnelRim: "#48cae4",
    holoAccent: "#64dfdf",
    holoSecondary: "#80ffdb",
    keyLightDir: { x: 0.35, y: 0.78, z: 0.51 },
    fillLightDir: { x: -0.5, y: -0.1, z: 0.6 },
    fogDensity: 0.22,
    gridColor: "rgba(100, 223, 223, 0.12)",
    typographyStyle: "Organic Flow Sans + Precision Telemetry",
    gpuCostScore: 0.76,
    clarityScore: 0.86,
    originalityScore: 0.92,
    rationale:
      "Silny klimat organiczny, ale przy większej gęstości mgły i nakładaniu półprzezroczystości wymaga wyższych budżetów wypełniania pikseli.",
  },
};

export interface ArtDirectionEvaluation {
  winner: ArtDirectionId;
  ranking: Array<{
    id: ArtDirectionId;
    totalScore: number;
    gpuCostScore: number;
    clarityScore: number;
    originalityScore: number;
  }>;
  reason: string;
}

/**
 * Porównuje wszystkie 3 prototypy wizualne w kontekście realnego profilu sprzętowego.
 */
export function evaluateArtDirections(hw?: HardwareCapabilitiesSnapshot | null): ArtDirectionEvaluation {
  const isSoft = hw ? hw.isSoftwareRenderer : true;
  const ids: ArtDirectionId[] = ["ASTRAL_BRONZE_OBSIDIAN", "CELESTIAL_QUARTZ", "ABYSSAL_BIOLUM"];
  const ranking = ids
    .map((id) => {
      const spec = ART_DIRECTIONS[id];
      const perfWeight = isSoft ? 0.45 : 0.28;
      const clarityWeight = 0.35;
      const origWeight = 1 - perfWeight - clarityWeight;
      const totalScore = Math.round(
        (spec.gpuCostScore * perfWeight + spec.clarityScore * clarityWeight + spec.originalityScore * origWeight) * 1000,
      ) / 1000;
      return {
        id,
        totalScore,
        gpuCostScore: spec.gpuCostScore,
        clarityScore: spec.clarityScore,
        originalityScore: spec.originalityScore,
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);

  const winner = ranking[0].id;
  return {
    winner,
    ranking,
    reason: ART_DIRECTIONS[winner].rationale,
  };
}

export function getArtDirection(id?: ArtDirectionId | null): ArtDirectionSpec {
  if (id && ART_DIRECTIONS[id]) return ART_DIRECTIONS[id];
  return ART_DIRECTIONS.ASTRAL_BRONZE_OBSIDIAN;
}
