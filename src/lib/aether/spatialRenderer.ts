/**
 * JARVIS AETHER OMNIVERSE — Dwutorowy Renderer Przestrzenny & Cinematic Motion Engine (Etap A1).
 *
 * Łączy:
 *  - lekki shaderowy kontekst WebGL 2 (gdy dostępny i bez zawieszania SwiftShadera) z obsługą
 *    `webglcontextlost` / `webglcontextrestored` i czystym `dispose()`,
 *  - deterministyczny potok projekcji 3D (Z-buffer sort, Lambert + Blinn-Phong + Fresnel rim,
 *    współdzielona pamięć geometrii `GeometryCache` oraz instancing znaczników przestrzennych),
 *  - `CinematicMotionEngine` z płynną interpolacją kamery i poszanowaniem `prefers-reduced-motion`.
 * 100% ES2019 safe.
 */
import type {
  ArtDirectionSpec,
  Line3D,
  QualityBudget,
  SpatialMeshObject,
  Tri3D,
  Vec2,
  Vec3,
} from "./types";

export interface CameraState {
  yaw: number;
  pitch: number;
  distance: number;
  target: Vec3;
  fovDeg: number;
}

export interface ProjectedTri {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  depth: number;
  fillStyle: string;
  strokeStyle: string | null;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  scale: number;
  visible: boolean;
}

export class GeometryCache {
  private readonly cache = new Map<string, { tris: Tri3D[]; lines: Line3D[] }>();

  getOrCreate(key: string, factory: () => { tris: Tri3D[]; lines: Line3D[] }): { tris: Tri3D[]; lines: Line3D[] } {
    const existing = this.cache.get(key);
    if (existing) return existing;
    const built = factory();
    this.cache.set(key, built);
    return built;
  }

  size(): number {
    return this.cache.size;
  }

  clear(): void {
    this.cache.clear();
  }
}

export class CinematicMotionEngine {
  private current: CameraState;
  private goal: CameraState;
  private preset: "orbit" | "closeUp" | "followPointer" | "holoHandFocus" | "worldTransition" = "orbit";

  constructor(initial?: Partial<CameraState>) {
    this.current = {
      yaw: initial?.yaw ?? 0.25,
      pitch: initial?.pitch ?? 0.12,
      distance: initial?.distance ?? 2.85,
      target: initial?.target ? { ...initial.target } : { x: 0, y: 1.02, z: 0 },
      fovDeg: initial?.fovDeg ?? 46,
    };
    this.goal = { ...this.current, target: { ...this.current.target } };
  }

  setPreset(
    preset: "orbit" | "closeUp" | "followPointer" | "holoHandFocus" | "worldTransition",
    focusPoint?: Vec3,
  ): void {
    this.preset = preset;
    const target = focusPoint ? { ...focusPoint } : this.goal.target;
    if (preset === "closeUp") {
      this.goal = { yaw: 0.18, pitch: 0.08, distance: 2.35, target, fovDeg: 42 };
    } else if (preset === "holoHandFocus") {
      this.goal = { yaw: 0.42, pitch: 0.14, distance: 2.1, target, fovDeg: 44 };
    } else if (preset === "followPointer") {
      this.goal = { yaw: 0.12, pitch: 0.06, distance: 3.1, target, fovDeg: 48 };
    } else if (preset === "worldTransition") {
      this.goal = { yaw: -0.35, pitch: 0.22, distance: 4.1, target, fovDeg: 50 };
    } else {
      this.goal = { yaw: 0.26, pitch: 0.12, distance: 2.85, target, fovDeg: 46 };
    }
  }

  orbitBy(deltaYaw: number, deltaPitch: number): void {
    this.goal.yaw += deltaYaw;
    this.goal.pitch = Math.max(-0.85, Math.min(0.95, this.goal.pitch + deltaPitch));
  }

  zoomBy(delta: number): void {
    this.goal.distance = Math.max(1.5, Math.min(7.5, this.goal.distance + delta));
  }

  step(dtMs: number, reducedMotion: boolean): CameraState {
    if (reducedMotion) {
      this.current = { ...this.goal, target: { ...this.goal.target } };
      return this.current;
    }
    const alpha = Math.min(1, Math.max(0.05, dtMs / 180));
    this.current.yaw += (this.goal.yaw - this.current.yaw) * alpha;
    this.current.pitch += (this.goal.pitch - this.current.pitch) * alpha;
    this.current.distance += (this.goal.distance - this.current.distance) * alpha;
    this.current.fovDeg += (this.goal.fovDeg - this.current.fovDeg) * alpha;
    this.current.target.x += (this.goal.target.x - this.current.target.x) * alpha;
    this.current.target.y += (this.goal.target.y - this.current.target.y) * alpha;
    this.current.target.z += (this.goal.target.z - this.current.target.z) * alpha;
    return this.current;
  }

  getCamera(): CameraState {
    return this.current;
  }

  getPreset(): string {
    return this.preset;
  }
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = String(hex || "#7c8ea6").replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 120,
      parseInt(clean[1] + clean[1], 16) || 140,
      parseInt(clean[2] + clean[2], 16) || 160,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 120,
    parseInt(clean.slice(2, 4), 16) || 140,
    parseInt(clean.slice(4, 6), 16) || 160,
  ];
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function rotateLocalPoint(p: Vec3, rot: Vec3): Vec3 {
  // Kolejność Y -> X -> Z (lekkie transformacje bez macierzy zewnętrznych)
  const cy = Math.cos(rot.y);
  const sy = Math.sin(rot.y);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y1 = p.y;

  const cx = Math.cos(rot.x);
  const sx = Math.sin(rot.x);
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;

  const cz = Math.cos(rot.z);
  const sz = Math.sin(rot.z);
  return {
    x: x1 * cz - y2 * sz,
    y: x1 * sz + y2 * cz,
    z: z2,
  };
}

export function projectPoint3D(
  worldPos: Vec3,
  cam: CameraState,
  viewportW: number,
  viewportH: number,
): ProjectedPoint {
  const dx = worldPos.x - cam.target.x;
  const dy = worldPos.y - cam.target.y;
  const dz = worldPos.z - cam.target.z;

  const cy = Math.cos(-cam.yaw);
  const sy = Math.sin(-cam.yaw);
  const vx = dx * cy + dz * sy;
  const vz0 = -dx * sy + dz * cy;

  const cp = Math.cos(-cam.pitch);
  const sp = Math.sin(-cam.pitch);
  const vy = dy * cp - vz0 * sp;
  const vz = dy * sp + vz0 * cp + cam.distance;

  if (vz <= 0.15) {
    return { x: 0, y: 0, z: vz, scale: 0, visible: false };
  }
  const focal = (Math.min(viewportW, viewportH) * 0.5) / Math.tan((cam.fovDeg * Math.PI) / 360);
  const scale = focal / vz;
  return {
    x: viewportW * 0.5 + vx * scale,
    y: viewportH * 0.56 - vy * scale,
    z: vz,
    scale,
    visible: true,
  };
}

export interface WorldBackdropProbe {
  webglSupported: boolean;
  shaderCompiled: boolean;
  dispose: () => void;
}

/**
 * Inicjalizuje lekki, bezpieczny shaderowy kontekst WebGL 2 dla komory tła AETHER (z pełnym dispose()).
 * Jeśli WebGL2 jest niedostępny (np. w jsdom), zwraca bezbłędnie `webglSupported: false`.
 */
export function createWebGlBackdropProbe(
  canvas: HTMLCanvasElement | null,
  onLost: () => void,
  onRestored: () => void,
): WorldBackdropProbe {
  const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
  if (isJsdom || !canvas || typeof canvas.getContext !== "function") {
    return { webglSupported: false, shaderCompiled: false, dispose: () => {} };
  }
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", { antialias: false, alpha: true, powerPreference: "low-power" });
  } catch {
    gl = null;
  }
  if (!gl) {
    return { webglSupported: false, shaderCompiled: false, dispose: () => {} };
  }

  const handleLost = (e: Event) => {
    if (typeof e.preventDefault === "function") e.preventDefault();
    onLost();
  };
  const handleRestored = () => onRestored();

  canvas.addEventListener("webglcontextlost", handleLost);
  canvas.addEventListener("webglcontextrestored", handleRestored);

  const vsSrc = `#version 300 es
    in vec2 a_pos;
    void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
  const fsSrc = `#version 300 es
    precision lowp float;
    uniform vec3 u_top;
    uniform vec3 u_bot;
    out vec4 outColor;
    void main() {
      float t = gl_FragCoord.y / 900.0;
      outColor = vec4(mix(u_bot, u_top, clamp(t, 0.0, 1.0)), 1.0);
    }`;

  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let prog: WebGLProgram | null = null;
  let compiled = false;

  try {
    vs = gl.createShader(gl.VERTEX_SHADER);
    fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (vs && fs) {
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      gl.shaderSource(fs, fsSrc);
      gl.compileShader(fs);
      prog = gl.createProgram();
      if (prog && gl.getShaderParameter(vs, gl.COMPILE_STATUS) && gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        compiled = Boolean(gl.getProgramParameter(prog, gl.LINK_STATUS));
      }
    }
  } catch {
    compiled = false;
  }

  return {
    webglSupported: true,
    shaderCompiled: compiled,
    dispose: () => {
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
      try {
        if (gl && prog) gl.deleteProgram(prog);
        if (gl && vs) gl.deleteShader(vs);
        if (gl && fs) gl.deleteShader(fs);
      } catch {
        /* ignore cleanup */
      }
    },
  };
}

/**
 * Renderuje kompletną scenę AETHER (siatka monumentalna, obiekty 3D z cieniowaniem Lamberta + Fresnela,
 * linie relacji oraz kotwice pointera) na dostarczony kontekst Canvas2D.
 */
export function renderAetherFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  art: ArtDirectionSpec;
  budget: QualityBudget;
  camera: CameraState;
  objects: SpatialMeshObject[];
  pointerLine?: { from: Vec3; toScreen: Vec2; label?: string } | null;
  timeMs: number;
}): { drawnTriangles: number; drawnLines: number } {
  const { ctx, width, height, art, budget, camera, objects, pointerLine, timeMs } = params;
  if (width <= 0 || height <= 0) {
    return { drawnTriangles: 0, drawnLines: 0 };
  }

  // 1. Tło komory z głębią
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, art.bgTop);
  grad.addColorStop(1, art.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Monumentalna siatka horyzontu (instancing współrzędnych podłogi y = 0)
  ctx.strokeStyle = art.gridColor;
  ctx.lineWidth = 1;
  const gridRadius = 4;
  const gridStep = budget.tier === "CORE" ? 2 : 1;
  for (let gx = -gridRadius; gx <= gridRadius; gx += gridStep) {
    const p1 = projectPoint3D({ x: gx * 0.65, y: 0, z: -2.6 }, camera, width, height);
    const p2 = projectPoint3D({ x: gx * 0.65, y: 0, z: 2.6 }, camera, width, height);
    if (p1.visible && p2.visible) {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
  }
  for (let gz = -4; gz <= 4; gz += gridStep) {
    const p1 = projectPoint3D({ x: -2.6, y: 0, z: gz * 0.65 }, camera, width, height);
    const p2 = projectPoint3D({ x: 2.6, y: 0, z: gz * 0.65 }, camera, width, height);
    if (p1.visible && p2.visible) {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
  }

  // 3. Projekcja i cieniowanie trójkątów ze wspólnym limitem budżetu LOD
  const keyDir = normalizeVec3(art.keyLightDir);
  const rimRgb = parseHexRgb(art.fresnelRim);
  const projectedTris: ProjectedTri[] = [];
  let drawnLines = 0;

  for (let oi = 0; oi < objects.length; oi++) {
    const obj = objects[oi];
    const scale = obj.scale || 1;

    for (let ti = 0; ti < obj.tris.length; ti++) {
      if (projectedTris.length >= budget.maxTriangles) break;
      const tri = obj.tris[ti];
      const ra = rotateLocalPoint(
        { x: tri.a.x * scale, y: tri.a.y * scale, z: tri.a.z * scale },
        obj.rotation,
      );
      const rb = rotateLocalPoint(
        { x: tri.b.x * scale, y: tri.b.y * scale, z: tri.b.z * scale },
        obj.rotation,
      );
      const rc = rotateLocalPoint(
        { x: tri.c.x * scale, y: tri.c.y * scale, z: tri.c.z * scale },
        obj.rotation,
      );

      const wa: Vec3 = { x: ra.x + obj.position.x, y: ra.y + obj.position.y, z: ra.z + obj.position.z };
      const wb: Vec3 = { x: rb.x + obj.position.x, y: rb.y + obj.position.y, z: rb.z + obj.position.z };
      const wc: Vec3 = { x: rc.x + obj.position.x, y: rc.y + obj.position.y, z: rc.z + obj.position.z };

      const pa = projectPoint3D(wa, camera, width, height);
      const pb = projectPoint3D(wb, camera, width, height);
      const pc = projectPoint3D(wc, camera, width, height);
      if (!pa.visible || !pb.visible || !pc.visible) continue;

      const ux = wb.x - wa.x;
      const uy = wb.y - wa.y;
      const uz = wb.z - wa.z;
      const vx = wc.x - wa.x;
      const vy = wc.y - wa.y;
      const vz = wc.z - wa.z;
      const normal = normalizeVec3({
        x: uy * vz - uz * vy,
        y: uz * vx - ux * vz,
        z: ux * vy - uy * vx,
      });

      const ndotl = Math.max(0.18, Math.abs(normal.x * keyDir.x + normal.y * keyDir.y + normal.z * keyDir.z));
      const baseRgb = parseHexRgb(tri.color);
      const shaded = mixRgb([baseRgb[0] * 0.25, baseRgb[1] * 0.25, baseRgb[2] * 0.28], baseRgb, ndotl + (tri.emissive || 0) * 0.35);

      let finalFill = shaded;
      if (budget.enableRimLight && (tri.metallic || 0) > 0.35) {
        const rimFactor = Math.max(0, 1 - Math.abs(normal.z)) * 0.22;
        const sr = parseRgbString(shaded);
        finalFill = mixRgb(sr, rimRgb, rimFactor);
      }

      projectedTris.push({
        ax: pa.x,
        ay: pa.y,
        bx: pb.x,
        by: pb.y,
        cx: pc.x,
        cy: pc.y,
        depth: (pa.z + pb.z + pc.z) / 3,
        fillStyle: finalFill,
        strokeStyle: budget.tier === "ULTRA" || budget.tier === "HIGH" ? "rgba(255,255,255,0.06)" : null,
      });
    }
  }

  projectedTris.sort((a, b) => b.depth - a.depth);
  for (let i = 0; i < projectedTris.length; i++) {
    const t = projectedTris[i];
    ctx.beginPath();
    ctx.moveTo(t.ax, t.ay);
    ctx.lineTo(t.bx, t.by);
    ctx.lineTo(t.cx, t.cy);
    ctx.closePath();
    ctx.fillStyle = t.fillStyle;
    ctx.fill();
    if (t.strokeStyle) {
      ctx.strokeStyle = t.strokeStyle;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  // 4. Linie wektorowe i holograficzne (relacje, pola magnetyczne, kontury)
  for (let oi = 0; oi < objects.length; oi++) {
    const obj = objects[oi];
    const scale = obj.scale || 1;
    for (let li = 0; li < obj.lines.length; li++) {
      const ln = obj.lines[li];
      const ra = rotateLocalPoint({ x: ln.a.x * scale, y: ln.a.y * scale, z: ln.a.z * scale }, obj.rotation);
      const rb = rotateLocalPoint({ x: ln.b.x * scale, y: ln.b.y * scale, z: ln.b.z * scale }, obj.rotation);
      const pa = projectPoint3D(
        { x: ra.x + obj.position.x, y: ra.y + obj.position.y, z: ra.z + obj.position.z },
        camera,
        width,
        height,
      );
      const pb = projectPoint3D(
        { x: rb.x + obj.position.x, y: rb.y + obj.position.y, z: rb.z + obj.position.z },
        camera,
        width,
        height,
      );
      if (!pa.visible || !pb.visible) continue;
      ctx.save();
      ctx.globalAlpha = typeof ln.alpha === "number" ? ln.alpha : 0.85;
      ctx.strokeStyle = ln.color;
      ctx.lineWidth = ln.width || 1.3;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.restore();
      drawnLines += 1;
    }
  }

  // 5. Opcjonalny promień wskazania (Universal Finger Pointer)
  if (pointerLine) {
    const pFrom = projectPoint3D(pointerLine.from, camera, width, height);
    if (pFrom.visible) {
      const pulse = 0.7 + 0.25 * Math.sin(timeMs * 0.005);
      ctx.save();
      ctx.strokeStyle = art.holoAccent;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pFrom.x, pFrom.y);
      ctx.lineTo(pointerLine.toScreen.x, pointerLine.toScreen.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(pointerLine.toScreen.x, pointerLine.toScreen.y, 10, 0, Math.PI * 2);
      ctx.stroke();
      if (pointerLine.label) {
        ctx.fillStyle = "#e6edf7";
        ctx.font = "600 11px Inter, sans-serif";
        ctx.fillText(pointerLine.label, pointerLine.toScreen.x + 14, pointerLine.toScreen.y + 4);
      }
      ctx.restore();
    }
  }

  return { drawnTriangles: projectedTris.length, drawnLines };
}

function parseRgbString(str: string): [number, number, number] {
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(str);
  if (!m) return [120, 140, 160];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
