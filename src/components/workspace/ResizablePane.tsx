import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useRef } from "react";
import { clampPane } from "../../lib/workspaceState";

export interface ResizablePaneProps {
  side: "left" | "right" | "bottom";
  size: number;
  minSize?: number;
  maxSize?: number;
  collapsed: boolean;
  label: string;
  onResize: (nextSize: number) => void;
  onToggleCollapse: () => void;
  children: ReactNode;
}

export default function ResizablePane({
  side,
  size,
  minSize,
  maxSize,
  collapsed,
  label,
  onResize,
  onToggleCollapse,
  children,
}: ResizablePaneProps) {
  const min = minSize ?? (side === "left" ? 180 : side === "right" ? 220 : 120);
  const max = maxSize ?? (side === "left" ? 460 : side === "right" ? 540 : 400);
  const isVertical = side === "bottom";
  const orientation = isVertical ? "horizontal" : "vertical";
  const safeSize = clampPane(size, min, max);

  const rafRef = useRef<number>(0);
  const dragRef = useRef<{ startPos: number; startSize: number } | null>(null);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    try {
      target.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = {
      startPos: isVertical ? e.clientY : e.clientX,
      startSize: safeSize,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const { startPos, startSize } = dragRef.current;
    const pos = isVertical ? e.clientY : e.clientX;
    const delta = side === "left" ? pos - startPos : startPos - pos;
    const next = clampPane(startSize + delta, min, max);

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (typeof requestAnimationFrame === "function") {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        onResize(next);
      });
    } else {
      onResize(next);
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = 16;
    if (!isVertical) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onResize(clampPane(safeSize + (side === "left" ? -step : step), min, max));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onResize(clampPane(safeSize + (side === "left" ? step : -step), min, max));
      } else if (e.key === "Home") {
        e.preventDefault();
        onResize(min);
      } else if (e.key === "End") {
        e.preventDefault();
        onResize(max);
      }
    } else {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onResize(clampPane(safeSize + step, min, max));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onResize(clampPane(safeSize - step, min, max));
      } else if (e.key === "Home") {
        e.preventDefault();
        onResize(min);
      } else if (e.key === "End") {
        e.preventDefault();
        onResize(max);
      }
    }
  };

  const styleSize = collapsed
    ? undefined
    : isVertical
      ? { height: `${safeSize}px` }
      : { width: `${safeSize}px`, flexBasis: `${safeSize}px` };

  const paneEl = collapsed ? null : (
    <aside
      className={`ows-pane ows-pane-${side}`}
      style={styleSize}
      aria-label={label}
    >
      {children}
    </aside>
  );

  const splitterEl = (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-valuenow={collapsed ? 0 : safeSize}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-label={`Zmień rozmiar: ${label} (dwuklik zwija)`}
      title={`Przeciągnij, aby zmienić rozmiar: ${label} (dwuklik zwija/rozwija)`}
      className={`ows-splitter ows-splitter-${side}${collapsed ? " is-collapsed" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onToggleCollapse}
      onKeyDown={onKeyDown}
    />
  );

  if (side === "left") {
    return (
      <>
        {paneEl}
        {splitterEl}
      </>
    );
  }
  return (
    <>
      {splitterEl}
      {paneEl}
    </>
  );
}
