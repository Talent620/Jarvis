/**
 * JARVIS AETHER OMNIVERSE — Performance Engine & Auto-LOD (Etap A1).
 *
 * Wykrywa rzeczywiste możliwości sprzętu (WebGPU / WebGL 2 / SwiftShader / Intel HD 2500 / GTX),
 * zarządza 5 progami jakości (ULTRA -> HIGH -> BALANCED -> PERFORMANCE -> CORE),
 * reaguje na spadki FPS oraz utratę/odzyskanie kontekstu WebGL bez zawieszania aplikacji.
 * 100% ES2019 safe.
 */
import type { HardwareCapabilitiesSnapshot, QualityBudget, QualityTier } from "./types";

export const QUALITY_BUDGETS: Record<QualityTier, QualityBudget> = {
  ULTRA: {
    tier: "ULTRA",
    maxTriangles: 2600,
    arcSegments: 40,
    enableRimLight: true,
    enableParticles: true,
    targetFps: 60,
    label: "ULTRA · Pełna geometria + rim",
  },
  HIGH: {
    tier: "HIGH",
    maxTriangles: 1600,
    arcSegments: 28,
    enableRimLight: true,
    enableParticles: true,
    targetFps: 45,
    label: "HIGH · Zbalansowana precyzja",
  },
  BALANCED: {
    tier: "BALANCED",
    maxTriangles: 950,
    arcSegments: 20,
    enableRimLight: true,
    enableParticles: false,
    targetFps: 30,
    label: "BALANCED · Optymalny pod iGPU",
  },
  PERFORMANCE: {
    tier: "PERFORMANCE",
    maxTriangles: 520,
    arcSegments: 14,
    enableRimLight: false,
    enableParticles: false,
    targetFps: 24,
    label: "PERFORMANCE · Tryb SwiftShader / iGPU",
  },
  CORE: {
    tier: "CORE",
    maxTriangles: 220,
    arcSegments: 10,
    enableRimLight: false,
    enableParticles: false,
    targetFps: 20,
    label: "CORE · Lekka forma awaryjna",
  },
};

const TIER_ORDER: QualityTier[] = ["ULTRA", "HIGH", "BALANCED", "PERFORMANCE", "CORE"];

function probeRendererIdentity(): {
  rendererKind: HardwareCapabilitiesSnapshot["rendererKind"];
  vendor: string;
  rendererName: string;
  isSoftwareRenderer: boolean;
} {
  if (typeof navigator !== "undefined" && (navigator as unknown as { gpu?: unknown }).gpu) {
    // WebGPU wykryty jako dostępny adapter; w dalszym kroku sprawdzamy też nazwę z WebGL2.
  }
  if (
    typeof document === "undefined" ||
    (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || ""))
  ) {
    return {
      rendererKind: "headless",
      vendor: "Headless Node/jsdom",
      rendererName: "Analytical Canvas / Headless",
      isSoftwareRenderer: true,
    };
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") || canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) {
      return {
        rendererKind: "canvas2d",
        vendor: "Browser Canvas2D",
        rendererName: "Software 2D Context",
        isSoftwareRenderer: true,
      };
    }
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || "WebGL") : "WebGL";
    const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "WebGL2") : "WebGL2";
    const lower = rendererName.toLowerCase();
    const isSoft =
      lower.indexOf("swiftshader") >= 0 ||
      lower.indexOf("llvmpipe") >= 0 ||
      lower.indexOf("software") >= 0 ||
      lower.indexOf("hd graphics 2500") >= 0;

    const extLose = gl.getExtension("WEBGL_lose_context");
    if (extLose && typeof extLose.loseContext === "function") {
      // Nie tracimy kontekstu na starcie, pozwalamy GC posprzątać lekki canvas sondujący.
    }

    const hasWebGpu = typeof navigator !== "undefined" && Boolean((navigator as unknown as { gpu?: unknown }).gpu);
    return {
      rendererKind: hasWebGpu && !isSoft ? "webgpu" : "webgl2",
      vendor,
      rendererName,
      isSoftwareRenderer: isSoft,
    };
  } catch {
    return {
      rendererKind: "canvas2d",
      vendor: "Fallback",
      rendererName: "Canvas2D Safe Fallback",
      isSoftwareRenderer: true,
    };
  }
}

export function recommendTierForHardware(hw: {
  isSoftwareRenderer: boolean;
  rendererName: string;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
}): QualityTier {
  const lower = String(hw.rendererName || "").toLowerCase();
  if (
    lower.indexOf("swiftshader") >= 0 ||
    lower.indexOf("llvmpipe") >= 0 ||
    lower.indexOf("hd graphics 2500") >= 0 ||
    lower.indexOf("ivb gt1") >= 0
  ) {
    return "CORE";
  }
  if (hw.isSoftwareRenderer) {
    return "CORE";
  }
  if (lower.indexOf("gtx") >= 0 || lower.indexOf("rtx") >= 0 || lower.indexOf("radeon rx") >= 0) {
    return hw.hardwareConcurrency >= 6 && (hw.deviceMemoryGb === null || hw.deviceMemoryGb >= 8) ? "ULTRA" : "HIGH";
  }
  if (hw.deviceMemoryGb !== null && hw.deviceMemoryGb <= 4) {
    return "PERFORMANCE";
  }
  return "BALANCED";
}

/**
 * Wykrywa faktyczne możliwości sprzętu użytkownika (bez zmyślania dokładnego VRAM).
 */
export function detectAetherHardwareCapabilities(override?: Partial<HardwareCapabilitiesSnapshot>): HardwareCapabilitiesSnapshot {
  const probed = probeRendererIdentity();
  const hardwareConcurrency =
    typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
      ? navigator.hardwareConcurrency
      : 4;
  const deviceMemoryGb =
    typeof navigator !== "undefined" && typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === "number"
      ? (navigator as unknown as { deviceMemory: number }).deviceMemory
      : null;

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const base: HardwareCapabilitiesSnapshot = {
    rendererKind: override?.rendererKind || probed.rendererKind,
    vendor: override?.vendor || probed.vendor,
    rendererName: override?.rendererName || probed.rendererName,
    isSoftwareRenderer:
      typeof override?.isSoftwareRenderer === "boolean" ? override.isSoftwareRenderer : probed.isSoftwareRenderer,
    hardwareConcurrency: override?.hardwareConcurrency || hardwareConcurrency,
    deviceMemoryGb: override?.deviceMemoryGb !== undefined ? override.deviceMemoryGb : deviceMemoryGb,
    // Nigdy nie raportujemy VRAM jako dokładnej wartości sprzętowej, jeśli pochodzi z estymacji systemowej.
    vramEstimateMb: override?.vramEstimateMb !== undefined ? override.vramEstimateMb : deviceMemoryGb ? Math.round(deviceMemoryGb * 128) : null,
    vramIsEstimate: true,
    prefersReducedMotion:
      typeof override?.prefersReducedMotion === "boolean" ? override.prefersReducedMotion : prefersReducedMotion,
    recommendedTier: "BALANCED",
  };

  base.recommendedTier = recommendTierForHardware(base);
  return base;
}

/**
 * Kontroler Auto-LOD: monitoruje czas klatki i stan kontekstu WebGL.
 */
export class AutoLodController {
  private tier: QualityTier;
  private readonly initialTier: QualityTier;
  private lockedByContextLoss = false;
  private frameSamples: number[] = [];
  private avgFrameMs = 16.6;
  private contextLostCount = 0;

  constructor(initialTier: QualityTier = "BALANCED") {
    this.tier = initialTier;
    this.initialTier = initialTier;
  }

  getTier(): QualityTier {
    return this.tier;
  }

  getBudget(): QualityBudget {
    return QUALITY_BUDGETS[this.tier];
  }

  getMetrics(): {
    tier: QualityTier;
    avgFrameMs: number;
    estimatedFps: number;
    lockedByContextLoss: boolean;
    contextLostCount: number;
  } {
    const safeMs = Math.max(1, this.avgFrameMs);
    return {
      tier: this.tier,
      avgFrameMs: Math.round(safeMs * 10) / 10,
      estimatedFps: Math.min(120, Math.round(1000 / safeMs)),
      lockedByContextLoss: this.lockedByContextLoss,
      contextLostCount: this.contextLostCount,
    };
  }

  setTierManual(next: QualityTier): QualityTier {
    this.tier = next;
    return this.tier;
  }

  /**
   * Rejestruje czas renderowania pojedynczej klatki i dynamicznie dostosowuje LOD.
   */
  recordFrameTime(frameTimeMs: number): QualityTier {
    const clean = Math.max(1, Math.min(500, Number(frameTimeMs) || 16));
    this.frameSamples.push(clean);
    if (this.frameSamples.length > 16) {
      this.frameSamples.shift();
    }
    let sum = 0;
    for (let i = 0; i < this.frameSamples.length; i++) {
      sum += this.frameSamples[i];
    }
    this.avgFrameMs = sum / this.frameSamples.length;

    if (this.lockedByContextLoss) {
      return this.tier;
    }

    const idx = TIER_ORDER.indexOf(this.tier);
    if (this.frameSamples.length >= 6) {
      if (this.avgFrameMs > 44 && idx < TIER_ORDER.length - 1) {
        this.tier = TIER_ORDER[idx + 1];
        this.frameSamples = [this.avgFrameMs * 0.8];
      } else if (this.avgFrameMs < 15 && idx > 0 && idx > TIER_ORDER.indexOf(this.initialTier)) {
        this.tier = TIER_ORDER[idx - 1];
        this.frameSamples = [this.avgFrameMs];
      }
    }
    return this.tier;
  }

  onContextLost(): QualityTier {
    this.lockedByContextLoss = true;
    this.contextLostCount += 1;
    this.tier = "CORE";
    return this.tier;
  }

  onContextRestored(): QualityTier {
    this.lockedByContextLoss = false;
    this.tier = this.initialTier === "CORE" ? "PERFORMANCE" : this.initialTier;
    this.frameSamples = [];
    return this.tier;
  }
}
