/**
 * JARVIS AETHER OMNIVERSE — Coordinate Mapping Engine (Etap A4).
 *
 * Przelicza współrzędne pomiędzy wszystkimi układami:
 * `dom` -> `viewport` -> `browser_window` -> `desktop_physical` -> `display_dip` -> `overlay_local` -> `scene_3d`.
 * Uwzględnia `devicePixelRatio`, `scaleFactor`, `browserZoom`, `scrollX/Y` oraz offsety wielu monitorów.
 * Oznacza współrzędne jako `reliable: false`, gdy brakuje wiarygodnych metadanych lub wartości są NaN/ujemne.
 * 100% ES2019 safe.
 */
import type { CoordinateSpace, Vec2, Vec3 } from "./types";

export interface BrowserDomRectInput {
  x: number;
  y: number;
  width: number;
  height: number;
  scrollX?: number;
  scrollY?: number;
  viewportX?: number;
  viewportY?: number;
  winScreenX?: number;
  winScreenY?: number;
  chromeOffsetX?: number;
  chromeOffsetY?: number;
  devicePixelRatio?: number;
  browserZoom?: number;
  coordSpace?: CoordinateSpace;
}

export interface DisplayDescriptor {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

export interface MappedTargetCoordinates {
  reliable: boolean;
  reason?: string;
  viewportRect: { x: number; y: number; width: number; height: number };
  desktopDipRect: { x: number; y: number; width: number; height: number };
  desktopPhysicalRect: { x: number; y: number; width: number; height: number };
  overlayLocalCenter: Vec2;
  overlayDisplayId: number;
  scene3DApprox: Vec3;
}

function finiteOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Przelicza prostokąt elementu z DOM/Viewport lub Desktopu na wszystkie wymagane układy współrzędnych.
 */
export function mapTargetCoordinates(
  input: BrowserDomRectInput,
  displays: DisplayDescriptor[] = [{ id: 0, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }],
): MappedTargetCoordinates {
  const list = displays.length > 0 ? displays : [{ id: 0, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }];
  const w = finiteOr(input.width, 0);
  const h = finiteOr(input.height, 0);
  const rawX = finiteOr(input.x, NaN);
  const rawY = finiteOr(input.y, NaN);

  if (!Number.isFinite(rawX) || !Number.isFinite(rawY) || w <= 0 || h <= 0) {
    return {
      reliable: false,
      reason: "Niewiarygodne lub puste współrzędne elementu.",
      viewportRect: { x: 0, y: 0, width: 0, height: 0 },
      desktopDipRect: { x: 0, y: 0, width: 0, height: 0 },
      desktopPhysicalRect: { x: 0, y: 0, width: 0, height: 0 },
      overlayLocalCenter: { x: 0, y: 0 },
      overlayDisplayId: list[0].id,
      scene3DApprox: { x: 0, y: 1.05, z: 0.35 },
    };
  }

  const dpr = Math.max(0.5, finiteOr(input.devicePixelRatio, 1));
  const zoom = Math.max(0.25, finiteOr(input.browserZoom, 1));
  const space: CoordinateSpace = input.coordSpace || "viewport";

  let vpX = rawX;
  let vpY = rawY;
  const vpW = w * zoom;
  const vpH = h * zoom;

  if (space === "dom") {
    vpX = rawX - finiteOr(input.scrollX, 0);
    vpY = rawY - finiteOr(input.scrollY, 0);
  }

  let dipX: number;
  let dipY: number;
  let dipW = vpW;
  let dipH = vpH;

  if (space === "desktop_physical") {
    const sf = Math.max(0.5, list[0].scaleFactor || 1);
    dipX = rawX / sf;
    dipY = rawY / sf;
    dipW = w / sf;
    dipH = h / sf;
  } else if (space === "display_dip" || space === "overlay_local") {
    dipX = rawX;
    dipY = rawY;
    dipW = w;
    dipH = h;
  } else {
    // DOM / viewport / browser_window -> desktop DIP
    const hasWin = Number.isFinite(Number(input.winScreenX)) && Number.isFinite(Number(input.winScreenY));
    if (!hasWin) {
      return {
        reliable: false,
        reason: "Brak pozycji okna przeglądarki na pulpicie (winScreenX/winScreenY) — nie zgaduję współrzędnych ekranu.",
        viewportRect: { x: Math.round(vpX), y: Math.round(vpY), width: Math.round(vpW), height: Math.round(vpH) },
        desktopDipRect: { x: 0, y: 0, width: 0, height: 0 },
        desktopPhysicalRect: { x: 0, y: 0, width: 0, height: 0 },
        overlayLocalCenter: { x: 0, y: 0 },
        overlayDisplayId: list[0].id,
        scene3DApprox: { x: 0, y: 1.05, z: 0.35 },
      };
    }
    const winX = finiteOr(input.winScreenX, 0);
    const winY = finiteOr(input.winScreenY, 0);
    const chromeX = finiteOr(input.chromeOffsetX, 0);
    const chromeY = finiteOr(input.chromeOffsetY, 0);
    dipX = winX + chromeX + vpX * zoom;
    dipY = winY + chromeY + vpY * zoom;
  }

  const centerDipX = dipX + dipW * 0.5;
  const centerDipY = dipY + dipH * 0.5;

  // Wybór docelowego monitora (z obsługą ujemnych offsetów multi-monitor)
  let chosen = list[0];
  let bestDist = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    const b = d.bounds;
    if (centerDipX >= b.x && centerDipX < b.x + b.width && centerDipY >= b.y && centerDipY < b.y + b.height) {
      chosen = d;
      bestDist = 0;
      break;
    }
    const dist = Math.hypot(centerDipX - (b.x + b.width * 0.5), centerDipY - (b.y + b.height * 0.5));
    if (dist < bestDist) {
      bestDist = dist;
      chosen = d;
    }
  }

  const scaleFactor = Math.max(0.5, chosen.scaleFactor || dpr);
  const localX = Math.round(centerDipX - chosen.bounds.x);
  const localY = Math.round(centerDipY - chosen.bounds.y);

  // Odwzorowanie na znormalizowaną przestrzeń 3D przed postacią SYNTH
  const normX = (localX / Math.max(1, chosen.bounds.width)) * 2 - 1;
  const normY = 1 - (localY / Math.max(1, chosen.bounds.height)) * 2;
  const scene3DApprox: Vec3 = {
    x: Math.round(normX * 0.65 * 1000) / 1000,
    y: Math.round((1.08 + normY * 0.35) * 1000) / 1000,
    z: 0.42,
  };

  return {
    reliable: true,
    viewportRect: { x: Math.round(vpX), y: Math.round(vpY), width: Math.round(vpW), height: Math.round(vpH) },
    desktopDipRect: { x: Math.round(dipX), y: Math.round(dipY), width: Math.round(dipW), height: Math.round(dipH) },
    desktopPhysicalRect: {
      x: Math.round(dipX * scaleFactor),
      y: Math.round(dipY * scaleFactor),
      width: Math.round(dipW * scaleFactor),
      height: Math.round(dipH * scaleFactor),
    },
    overlayLocalCenter: { x: localX, y: localY },
    overlayDisplayId: chosen.id,
    scene3DApprox,
  };
}
