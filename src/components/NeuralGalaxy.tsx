import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, ExternalLink, MessageSquare, Orbit, Pause, Play, Plus, RotateCcw, Search, ZoomIn, ZoomOut } from "lucide-react";
import Modal from "./Modal";
import { store, uid } from "../lib/store";
import { rememberFact } from "../lib/memory";
import { toast } from "../lib/toast";
import {
  GALAXY_DOMAINS,
  buildGalaxyGraph,
  filterGalaxyGraph,
  hitTestGalaxyNode,
  projectNode3D,
  type GalaxyDomain,
  type GalaxyNode,
  type ProjectedGalaxyNode,
} from "../lib/neuralGalaxy";
import { detectLowPower, readDeviceHints } from "../lib/performanceProfile";

export interface NeuralGalaxyProps {
  embedded?: boolean;
  onAsk?: (prompt: string) => void;
  onOpenScreen?: (screenId: string) => void;
  onClose?: () => void;
}

const FILTER_DOMAINS: Array<{ id: GalaxyDomain | "all"; label: string }> = [
  { id: "all", label: "Wszystko" },
  { id: "tasks", label: "Zadania" },
  { id: "projects", label: "Projekty" },
  { id: "clients", label: "Klienci" },
  { id: "finance", label: "Finanse" },
  { id: "memory", label: "Pamięć" },
  { id: "world", label: "Świat" },
];

// Deterministyczne gwiazdy głębi 3D dla paralaksy tła (bez migotania i bez losowania co klatkę)
const DEPTH_STARS = Array.from({ length: 28 }, (_, i) => {
  const phi = Math.acos(1 - (2 * (i + 0.5)) / 28);
  const theta = Math.PI * (1 + Math.sqrt(5)) * i;
  const dist = 1.15 + ((i * 7) % 5) * 0.12;
  return {
    x: Math.sin(phi) * Math.cos(theta) * dist,
    y: Math.cos(phi) * dist * 0.72,
    z: Math.sin(phi) * Math.sin(theta) * dist,
    size: i % 4 === 0 ? 1.6 : 1.1,
  };
});

function isLightBackdrop(): boolean {
  if (typeof document === "undefined") return false;
  const cls = document.body.classList;
  return cls.contains("theme-light") || cls.contains("theme-editorial") || cls.contains("theme-xp");
}

export function NeuralGalaxyCanvas({ embedded = false, onAsk, onOpenScreen, onClose }: NeuralGalaxyProps) {
  const [dataVer, setDataVer] = useState(0);
  const [domain, setDomain] = useState<GalaxyDomain | "all">("all");
  const [query, setQuery] = useState("");
  const [quickDraft, setQuickDraft] = useState("");
  const [quickKind, setQuickKind] = useState<"task" | "memory">("task");
  const [selectedId, setSelectedId] = useState<string>("core");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const lowPower = useMemo(() => detectLowPower(readDeviceHints()), []);
  const [autoSpin, setAutoSpin] = useState(!lowPower);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef({ yaw: 0.45, pitch: 0.24, zoom: 1.04 });
  const velRef = useRef({ yaw: 0, pitch: 0 });
  const inViewRef = useRef(true);
  const dragRef = useRef<{ active: boolean; x: number; y: number; moved: boolean }>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
  });
  const projectedRef = useRef<ProjectedGalaxyNode[]>([]);
  const pulseRef = useRef(0);

  useEffect(() => store.subscribe(() => setDataVer((v) => v + 1)), []);

  const graph = useMemo(() => {
    void dataVer;
    return buildGalaxyGraph(store.data, Date.now());
  }, [dataVer]);

  const view = useMemo(() => filterGalaxyGraph(graph, { domain, query }), [graph, domain, query]);

  const selectedNode: GalaxyNode | null = useMemo(() => {
    const found = view.nodes.find((n) => n.id === selectedId);
    return found || view.nodes[0] || null;
  }, [view.nodes, selectedId]);

  const handleQuickCapture = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickDraft.trim();
    if (!clean) return;
    if (quickKind === "task") {
      const id = uid();
      store.setData((d) => {
        d.tasks.unshift({
          id,
          title: clean,
          done: false,
          priority: false,
          projectId: store.settings.activeProjectId || undefined,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      });
      setSelectedId(`task:${id}`);
      toast("Dodano zadanie do Galaktyki 3D ✓");
    } else {
      const key = clean.slice(0, 36).replace(/\s+/g, "_").toLowerCase() || `fakt_${Date.now()}`;
      rememberFact(key, clean, store.settings.activeProjectId || undefined);
      toast("Zapisano wspomnienie w Galaktyce 3D ✓");
    }
    setQuickDraft("");
  };

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const rect = stage.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const light = isLightBackdrop();
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.min(w, h) * 0.46;
    const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 1.15);
    if (light) {
      bgGrad.addColorStop(0, "rgba(14, 165, 233, 0.09)");
      bgGrad.addColorStop(0.6, "rgba(15, 23, 42, 0.02)");
      bgGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
    } else {
      bgGrad.addColorStop(0, "rgba(56, 189, 248, 0.11)");
      bgGrad.addColorStop(0.55, "rgba(15, 23, 42, 0.04)");
      bgGrad.addColorStop(1, "rgba(7, 11, 20, 0)");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtelne punkty głębi 3D z paralaksą obrotu
    const cosY = Math.cos(camRef.current.yaw * 0.55);
    const sinY = Math.sin(camRef.current.yaw * 0.55);
    const cosP = Math.cos(camRef.current.pitch * 0.55);
    const sinP = Math.sin(camRef.current.pitch * 0.55);
    ctx.fillStyle = light ? "rgba(15, 23, 42, 0.16)" : "rgba(186, 214, 247, 0.24)";
    for (let i = 0; i < DEPTH_STARS.length; i++) {
      const s = DEPTH_STARS[i];
      const rx = s.x * cosY - s.z * sinY;
      const rz1 = s.x * sinY + s.z * cosY;
      const ry = s.y * cosP - rz1 * sinP;
      const rz = s.y * sinP + rz1 * cosP;
      const persp = 2.6 / Math.max(0.9, 2.8 - rz);
      const sx = cx + rx * maxR * persp * 0.85;
      const sy = cy + ry * maxR * persp * 0.85;
      if (sx > 4 && sx < w - 4 && sy > 4 && sy < h - 4) {
        ctx.beginPath();
        ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Dwa delikatne pierścienie orbitalne
    const tilt = Math.max(0.24, Math.abs(Math.sin(camRef.current.pitch)) * 0.65 + 0.25);
    ctx.strokeStyle = light ? "rgba(15, 23, 42, 0.08)" : "rgba(148, 178, 214, 0.11)";
    ctx.lineWidth = 1;
    [0.58, 0.88].forEach((factor) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, maxR * factor * camRef.current.zoom, maxR * factor * tilt * camRef.current.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    });

    const projected = view.nodes.map((node) =>
      projectNode3D(node, {
        yaw: camRef.current.yaw,
        pitch: camRef.current.pitch,
        zoom: camRef.current.zoom,
        width: w,
        height: h,
      }),
    );

    const byId = new Map<string, ProjectedGalaxyNode>();
    for (let i = 0; i < projected.length; i++) byId.set(projected[i].node.id, projected[i]);

    const sorted = [...projected].sort((a, b) => a.zDepth - b.zDepth);
    projectedRef.current = sorted;

    const activeId = selectedNode?.id || "core";

    for (let i = 0; i < view.edges.length; i++) {
      const e = view.edges[i];
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (!a || !b) continue;

      const highlighted = e.from === activeId || e.to === activeId || e.from === hoveredId || e.to === hoveredId;
      ctx.beginPath();
      ctx.moveTo(a.screenX, a.screenY);
      ctx.lineTo(b.screenX, b.screenY);

      if (highlighted) {
        const domColor = GALAXY_DOMAINS[b.node.domain === "core" ? a.node.domain : b.node.domain].color;
        ctx.strokeStyle = domColor;
        ctx.globalAlpha = light ? 0.65 : 0.72;
        ctx.lineWidth = e.kind === "project" || e.kind === "relation" ? 1.8 : 1.3;
      } else {
        ctx.strokeStyle = light ? "#334155" : "#94a3b8";
        ctx.globalAlpha = e.kind === "orbital" ? (light ? 0.14 : 0.15) : (light ? 0.24 : 0.28);
        ctx.lineWidth = e.kind === "orbital" ? 0.85 : 1.05;
      }
      if (e.kind === "semantic") {
        ctx.setLineDash([3, 4]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    const pulse = (Math.sin(pulseRef.current) + 1) * 0.5;
    interface LabelCandidate {
      p: ProjectedGalaxyNode;
      r: number;
      isSelected: boolean;
      isHovered: boolean;
      rank: number;
    }
    const labelCandidates: LabelCandidate[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const meta = GALAXY_DOMAINS[p.node.domain];
      const isSelected = p.node.id === activeId;
      const isHovered = p.node.id === hoveredId;
      const r = Math.max(4, p.node.radius * p.scale * (isSelected ? 1.18 : isHovered ? 1.1 : 1));

      if (p.node.domain === "core" || isSelected || p.node.priority === "urgent") {
        const ringR = r + 5 + (p.node.priority === "urgent" || p.node.domain === "core" ? pulse * 4.5 : 2);
        ctx.beginPath();
        ctx.arc(p.screenX, p.screenY, ringR, 0, Math.PI * 2);
        ctx.fillStyle = meta.glow;
        ctx.globalAlpha = isSelected ? 0.55 : 0.34;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(p.screenX, p.screenY, r, 0, Math.PI * 2);
      ctx.fillStyle = meta.color;
      ctx.globalAlpha = p.alpha;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.screenX - r * 0.28, p.screenY - r * 0.28, Math.max(1.5, r * 0.32), 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = p.alpha * 0.6;
      ctx.fill();

      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(p.screenX, p.screenY, r + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = light ? "#0f172a" : "#edf2f7";
        ctx.globalAlpha = isSelected ? 0.9 : 0.55;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      const showLabel =
        isSelected ||
        isHovered ||
        p.node.domain === "core" ||
        p.node.priority !== "normal" ||
        sorted.length <= 16 ||
        p.zDepth > 0.15;

      if (showLabel) {
        const rank = (isSelected ? 100 : 0) + (isHovered ? 80 : 0) + (p.node.domain === "core" ? 60 : 0) + p.zDepth * 10;
        labelCandidates.push({ p, r, isSelected, isHovered, rank });
      }
    }

    labelCandidates.sort((a, b) => b.rank - a.rank);
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const maxChars = w < 380 ? 15 : 22;

    for (let i = 0; i < labelCandidates.length; i++) {
      const c = labelCandidates[i];
      const { p, r, isSelected, isHovered } = c;
      ctx.font = `${isSelected || p.node.domain === "core" ? "600 11.5px" : "500 11px"} Inter, system-ui, sans-serif`;
      const rawTitle = p.node.title;
      const label = rawTitle.length > maxChars && !isSelected ? `${rawTitle.slice(0, maxChars - 1)}…` : rawTitle;
      const textW = ctx.measureText(label).width;
      const padX = 6;
      const bw = textW + padX * 2;
      const bh = 18;
      const lx = Math.max(bw * 0.5 + 6, Math.min(w - bw * 0.5 - 6, p.screenX));

      const tryYs = [p.screenY + r + 5, p.screenY - r - bh - 5, p.screenY + r + 24];
      let chosenY: number | null = null;
      for (let t = 0; t < tryYs.length; t++) {
        const y = Math.max(28, Math.min(h - bh - 6, tryYs[t]));
        const box = { x1: lx - bw * 0.5 - 2, y1: y - 2, x2: lx + bw * 0.5 + 2, y2: y + bh + 2 };
        const collides = placed.some(
          (o) => !(box.x2 < o.x1 || box.x1 > o.x2 || box.y2 < o.y1 || box.y1 > o.y2),
        );
        if (!collides) {
          chosenY = y;
          placed.push(box);
          break;
        }
      }
      if (chosenY === null && !(isSelected || isHovered || p.node.domain === "core")) continue;
      const ly = chosenY ?? Math.max(28, Math.min(h - bh - 6, p.screenY + r + 5));

      ctx.globalAlpha = isSelected || isHovered ? 1 : Math.min(0.95, p.alpha * 0.96);
      const bx = lx - bw * 0.5;
      const by = ly - 1;
      ctx.fillStyle = light ? "rgba(255, 253, 249, 0.94)" : "rgba(7, 11, 20, 0.84)";
      ctx.strokeStyle = light ? "rgba(16, 35, 50, 0.16)" : "rgba(148, 178, 214, 0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = light ? "#102332" : "#edf2f7";
      ctx.fillText(label, lx, by + bh * 0.5 + 0.5);
    }

    ctx.restore();
  }, [view, selectedNode, hoveredId]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (inViewRef.current) {
        if (!dragRef.current.active) {
          if (Math.abs(velRef.current.yaw) > 0.0002 || Math.abs(velRef.current.pitch) > 0.0002) {
            camRef.current.yaw += velRef.current.yaw;
            camRef.current.pitch = Math.max(-1.25, Math.min(1.25, camRef.current.pitch + velRef.current.pitch));
            velRef.current.yaw *= 0.92;
            velRef.current.pitch *= 0.92;
          } else if (autoSpin) {
            camRef.current.yaw += dt * 0.22;
          }
        }
        pulseRef.current += dt * 2.4;
        drawFrame();
      }
      const hasInertia = Math.abs(velRef.current.yaw) > 0.0002 || Math.abs(velRef.current.pitch) > 0.0002;
      if ((autoSpin || hasInertia) && !lowPower) {
        raf = requestAnimationFrame(tick);
      }
    };

    drawFrame();
    if (autoSpin && !lowPower) {
      raf = requestAnimationFrame(tick);
    }

    const onResize = () => drawFrame();
    window.addEventListener("resize", onResize);
    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      mo = new MutationObserver(() => drawFrame());
      mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined" && stageRef.current) {
      io = new IntersectionObserver(
        ([entry]) => {
          inViewRef.current = entry ? entry.isIntersecting : true;
        },
        { threshold: 0.02 },
      );
      io.observe(stageRef.current);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      mo?.disconnect();
      io?.disconnect();
    };
  }, [autoSpin, lowPower, drawFrame]);

  const toCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    velRef.current = { yaw: 0, pitch: 0 };
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.x;
      const dy = e.clientY - dragRef.current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
      dragRef.current.x = e.clientX;
      dragRef.current.y = e.clientY;
      const dyaw = dx * 0.0085;
      const dpitch = dy * 0.0075;
      camRef.current.yaw += dyaw;
      camRef.current.pitch = Math.max(-1.25, Math.min(1.25, camRef.current.pitch + dpitch));
      velRef.current = { yaw: dyaw * 0.65, pitch: dpitch * 0.65 };
      drawFrame();
      return;
    }
    const pt = toCanvasPoint(e.clientX, e.clientY);
    const hit = hitTestGalaxyNode(projectedRef.current, pt.x, pt.y);
    const nextHover = hit ? hit.node.id : null;
    if (nextHover !== hoveredId) {
      setHoveredId(nextHover);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      velRef.current = { yaw: 0, pitch: 0 };
      const pt = toCanvasPoint(e.clientX, e.clientY);
      const hit = hitTestGalaxyNode(projectedRef.current, pt.x, pt.y);
      if (hit) {
        setSelectedId(hit.node.id);
      }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.09 : 0.09;
    camRef.current.zoom = Math.max(0.65, Math.min(1.85, camRef.current.zoom + delta));
    drawFrame();
  };

  const adjustZoom = (delta: number) => {
    camRef.current.zoom = Math.max(0.65, Math.min(1.85, camRef.current.zoom + delta));
    drawFrame();
  };

  const resetCamera = () => {
    camRef.current = { yaw: 0.45, pitch: 0.24, zoom: 1.04 };
    velRef.current = { yaw: 0, pitch: 0 };
    drawFrame();
  };

  const activeMeta = selectedNode ? GALAXY_DOMAINS[selectedNode.domain] : GALAXY_DOMAINS.core;

  return (
    <div className={`galaxy-shell${embedded ? " is-embedded" : ""}`}>
      <div className="galaxy-toolbar">
        <div className="galaxy-search-wrap">
          <Search size={14} strokeWidth={2} aria-hidden="true" />
          <input
            type="search"
            className="galaxy-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj w Galaktyce wiedzy…"
            aria-label="Szukaj w Galaktyce 3D"
          />
        </div>
        <div className="galaxy-cam-btns" role="group" aria-label="Sterowanie kamerą 3D">
          <button type="button" className="galaxy-cam-btn" onClick={() => adjustZoom(0.16)} title="Przybliż" aria-label="Przybliż">
            <ZoomIn size={15} />
          </button>
          <button type="button" className="galaxy-cam-btn" onClick={() => adjustZoom(-0.16)} title="Oddal" aria-label="Oddal">
            <ZoomOut size={15} />
          </button>
          <button type="button" className="galaxy-cam-btn" onClick={resetCamera} title="Wyśrodkuj widok" aria-label="Wyśrodkuj widok">
            <RotateCcw size={15} />
          </button>
          <button
            type="button"
            className={`galaxy-cam-btn${autoSpin ? " on" : ""}`}
            onClick={() => setAutoSpin((v) => !v)}
            title={autoSpin ? "Wstrzymaj obrót" : "Wznów delikatny obrót 3D"}
            aria-label={autoSpin ? "Wstrzymaj obrót 3D" : "Włącz obrót 3D"}
          >
            {autoSpin ? <Pause size={15} /> : <Play size={15} />}
          </button>
        </div>
      </div>

      <div className="galaxy-filters" role="tablist" aria-label="Filtruj domeny Galaktyki 3D">
        {FILTER_DOMAINS.map((f) => {
          const count = f.id === "all" ? graph.stats.totalNodes : graph.stats.byDomain[f.id];
          const color = f.id === "all" ? "var(--cyan)" : GALAXY_DOMAINS[f.id].color;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={domain === f.id}
              className={`galaxy-filter-chip${domain === f.id ? " on" : ""}`}
              onClick={() => setDomain(f.id)}
            >
              <span className="galaxy-dot" style={{ background: color }} aria-hidden="true" />
              <span>{f.label}</span>
              <span className="galaxy-count num-tab">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="galaxy-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="galaxy-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
          aria-label="Interaktywna mapa 3D Neural Galaxy — przeciągnij, aby obrócić; kliknij węzeł, aby zobaczyć szczegóły"
        />
        <div className="galaxy-hud-badge">
          <Compass size={13} aria-hidden="true" />
          <span>
            {graph.isBlueprint
              ? "Mapa startowa · dodaj węzeł poniżej lub przeciągnij 3D"
              : `${view.nodes.length} węzłów · ${view.edges.length} połączeń`}
          </span>
        </div>
        {view.nodes.length === 0 && (
          <div className="galaxy-empty-overlay">
            Brak dopasowań dla „{query.trim()}”. Wyczyść wyszukiwanie, aby zobaczyć cały graf.
          </div>
        )}
      </div>

      {/* Błyskawiczne dodawanie myśli lub zadania wprost do konstelacji 3D */}
      <form className="galaxy-quick-capture" onSubmit={handleQuickCapture}>
        <button
          type="button"
          className="galaxy-kind-toggle"
          onClick={() => setQuickKind((k) => (k === "task" ? "memory" : "task"))}
          title="Przełącz typ dodawanego węzła: Zadanie albo Pamięć"
        >
          {quickKind === "task" ? "Zadanie" : "Pamięć"}
        </button>
        <input
          type="text"
          value={quickDraft}
          onChange={(e) => setQuickDraft(e.target.value)}
          placeholder={quickKind === "task" ? "Dodaj zadanie do Galaktyki 3D…" : "Zapisz myśl / fakt w Galaktyce 3D…"}
          aria-label="Dodaj nowy węzeł do Galaktyki 3D"
        />
        <button
          type="submit"
          className="btn primary"
          disabled={!quickDraft.trim()}
          style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "0 12px", fontSize: 12 }}
        >
          <Plus size={14} /> Dodaj
        </button>
      </form>

      {view.nodes.length > 0 && (
        <div className="galaxy-node-strip" aria-label="Lista węzłów w widoku">
          {view.nodes.slice(0, 12).map((n) => (
            <button
              key={n.id}
              type="button"
              className={`galaxy-node-pill${selectedNode?.id === n.id ? " on" : ""}`}
              onClick={() => setSelectedId(n.id)}
            >
              <span className="galaxy-dot" style={{ background: GALAXY_DOMAINS[n.domain].color }} aria-hidden="true" />
              <span>{n.title}</span>
            </button>
          ))}
        </div>
      )}

      {selectedNode && (
        <div className="galaxy-inspector">
          <div className="galaxy-inspector-head">
            <span className="galaxy-domain-tag" style={{ color: activeMeta.color, borderColor: activeMeta.color }}>
              {activeMeta.label}
            </span>
            {selectedNode.priority === "urgent" && (
              <span className="galaxy-priority-tag">PILNE</span>
            )}
            <span className="muted" style={{ fontSize: 11.5 }}>{selectedNode.subtitle}</span>
          </div>
          <div className="galaxy-inspector-title">{selectedNode.title}</div>
          <p className="galaxy-inspector-detail muted">{selectedNode.detail}</p>
          <div className="galaxy-inspector-actions">
            {onAsk && (
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                onClick={() => {
                  onAsk(selectedNode.askPrompt);
                  if (!embedded) onClose?.();
                }}
              >
                <MessageSquare size={15} aria-hidden="true" /> Zapytaj JARVIS-a
              </button>
            )}
            {onOpenScreen && (
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                onClick={() => {
                  onOpenScreen(selectedNode.targetScreen);
                  if (!embedded) onClose?.();
                }}
              >
                <ExternalLink size={15} aria-hidden="true" /> Otwórz moduł
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function NeuralGalaxy({
  onClose,
  onAsk,
  onOpenScreen,
}: {
  onClose: () => void;
  onAsk?: (prompt: string) => void;
  onOpenScreen?: (screenId: string) => void;
}) {
  return (
    <Modal
      title={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Orbit size={18} strokeWidth={1.9} />
          <span>Galaktyka 3D — Mapa Twojego Świata</span>
        </span>
      }
      ariaLabel="Galaktyka 3D"
      className="panel-xl"
      onClose={onClose}
      foot={
        <button type="button" className="btn" onClick={onClose}>
          Zamknij
        </button>
      }
    >
      <NeuralGalaxyCanvas onAsk={onAsk} onOpenScreen={onOpenScreen} onClose={onClose} />
    </Modal>
  );
}
