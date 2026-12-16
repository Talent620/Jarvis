import { useMemo } from "react";

export interface DagGraphNode {
  id: string;
  title: string;
  status: string;
  role?: string;
  deps: string[];
  evidence?: string;
  error?: string;
}

interface PositionedNode {
  node: DagGraphNode;
  layer: number;
  row: number;
  x: number;
  y: number;
}

const NODE_W = 196;
const NODE_H = 66;
const GAP_X = 48;
const GAP_Y = 20;
const PAD = 16;

function statusColor(status: string): { border: string; badge: string } {
  const s = status.toUpperCase();
  if (s === "CONFIRMED" || s === "COMPLETED" || s === "DONE" || s === "PASS") {
    return { border: "rgba(34, 211, 168, 0.7)", badge: "is-ok" };
  }
  if (s === "RUNNING" || s === "ATTEMPTED" || s === "ACTIVE") {
    return { border: "var(--oss-accent)", badge: "is-accent" };
  }
  if (s === "FAILED" || s === "ERROR" || s === "CANCELLED") {
    return { border: "rgba(255, 107, 122, 0.75)", badge: "is-danger" };
  }
  if (s === "PAUSED" || s === "WAITING" || s === "BLOCKED" || s === "RETRYING") {
    return { border: "rgba(245, 185, 66, 0.7)", badge: "is-warn" };
  }
  return { border: "var(--oss-line-strong)", badge: "" };
}

export default function TaskDagGraph({
  nodes,
  selectedId,
  onSelect,
  emptyLabel = "Brak kroków w grafie zależności DAG.",
}: {
  nodes: DagGraphNode[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  emptyLabel?: string;
}) {
  const layout = useMemo(() => {
    if (!nodes || nodes.length === 0) {
      return { placed: [] as PositionedNode[], edges: [] as { from: PositionedNode; to: PositionedNode }[], width: 320, height: 120 };
    }

    const byId = new Map<string, DagGraphNode>();
    for (let i = 0; i < nodes.length; i++) byId.set(nodes[i].id, nodes[i]);

    const layers = new Map<string, number>();
    const visiting = new Set<string>();

    function computeLayer(id: string): number {
      if (layers.has(id)) return layers.get(id)!;
      if (visiting.has(id)) return 0; // ochrona przed cyklem
      visiting.add(id);
      const n = byId.get(id);
      let maxDep = -1;
      if (n && Array.isArray(n.deps)) {
        for (let i = 0; i < n.deps.length; i++) {
          if (byId.has(n.deps[i])) {
            maxDep = Math.max(maxDep, computeLayer(n.deps[i]));
          }
        }
      }
      visiting.delete(id);
      const lvl = maxDep + 1;
      layers.set(id, lvl);
      return lvl;
    }

    for (let i = 0; i < nodes.length; i++) computeLayer(nodes[i].id);

    const perLayerCount = new Map<number, number>();
    const placed: PositionedNode[] = [];
    const placedById = new Map<string, PositionedNode>();

    let maxLayer = 0;
    let maxRow = 0;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const layer = layers.get(n.id) || 0;
      const row = perLayerCount.get(layer) || 0;
      perLayerCount.set(layer, row + 1);
      maxLayer = Math.max(maxLayer, layer);
      maxRow = Math.max(maxRow, row);
      const p: PositionedNode = {
        node: n,
        layer,
        row,
        x: PAD + layer * (NODE_W + GAP_X),
        y: PAD + row * (NODE_H + GAP_Y),
      };
      placed.push(p);
      placedById.set(n.id, p);
    }

    const edges: { from: PositionedNode; to: PositionedNode }[] = [];
    for (let i = 0; i < placed.length; i++) {
      const target = placed[i];
      const deps = target.node.deps || [];
      for (let j = 0; j < deps.length; j++) {
        const src = placedById.get(deps[j]);
        if (src) edges.push({ from: src, to: target });
      }
    }

    return {
      placed,
      edges,
      width: Math.max(360, PAD * 2 + (maxLayer + 1) * NODE_W + maxLayer * GAP_X),
      height: Math.max(110, PAD * 2 + (maxRow + 1) * NODE_H + maxRow * GAP_Y),
    };
  }, [nodes]);

  if (nodes.length === 0) {
    return (
      <div className="ows-dag-box">
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>{emptyLabel}</p>
      </div>
    );
  }

  return (
    <div className="ows-dag-box" aria-label="Graf zależności DAG">
      <div style={{ position: "relative", width: layout.width, height: layout.height, minWidth: "100%" }}>
        <svg
          width={layout.width}
          height={layout.height}
          style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
          aria-hidden="true"
        >
          <defs>
            <marker id="dag-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,1 L7,4 L0,7 Z" fill="rgba(56, 212, 232, 0.72)" />
            </marker>
          </defs>
          {layout.edges.map((e, idx) => {
            const x1 = e.from.x + NODE_W;
            const y1 = e.from.y + NODE_H / 2;
            const x2 = e.to.x;
            const y2 = e.to.y + NODE_H / 2;
            const cx = (x1 + x2) / 2;
            return (
              <path
                key={`${e.from.node.id}-${e.to.node.id}-${idx}`}
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke="rgba(56, 212, 232, 0.52)"
                strokeWidth="1.6"
                markerEnd="url(#dag-arrow)"
              />
            );
          })}
        </svg>

        {layout.placed.map(({ node, x, y }) => {
          const tone = statusColor(node.status);
          const isSelected = selectedId === node.id;
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => onSelect?.(node.id)}
              style={{
                position: "absolute",
                left: x,
                top: y,
                width: NODE_W,
                height: NODE_H,
                padding: "7px 9px",
                textAlign: "left",
                borderRadius: 8,
                border: `1.5px solid ${isSelected ? "var(--oss-accent)" : tone.border}`,
                background: isSelected ? "var(--oss-accent-dim)" : "var(--oss-surface)",
                color: "var(--oss-text)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                cursor: onSelect ? "pointer" : "default",
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, width: "100%" }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--oss-text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {node.role || node.id}
                </span>
                <span className={`ows-badge ${tone.badge}`} style={{ fontSize: 9.5, padding: "1px 5px" }}>
                  {node.status}
                </span>
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 600, lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {node.title}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
