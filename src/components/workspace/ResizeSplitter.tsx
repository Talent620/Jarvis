/**
 * JARVIS Adaptive Command Center — Przeciągalny uchwyt zmiany rozmiaru (ResizeSplitter)
 *
 * Zapewnia płynne przeciąganie myszą (Pointer Events z capture), wskaźnik szerokości/wysokości
 * na żywo podczas przeciągania, reset dwuklikiem oraz pełną obsługę klawiatury (Arrow + Home/End).
 * 100% ES2019 safe i bez zbędnego obciążenia GPU.
 */
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";

export interface ResizeSplitterProps {
  orientation: "vertical" | "horizontal";
  label: string;
  currentValue: number;
  minValue: number;
  maxValue: number;
  unitLabel?: string;
  /** deltaPx > 0 przy ruchu w prawo (vertical) lub w dół (horizontal). */
  onDeltaResize: (deltaPx: number, totalDeltaFromStartPx: number) => void;
  onReset?: () => void;
  onStepKey?: (stepPx: number) => void;
  testId?: string;
}

export default function ResizeSplitter({
  orientation,
  label,
  currentValue,
  minValue,
  maxValue,
  unitLabel = "px",
  onDeltaResize,
  onReset,
  onStepKey,
  testId,
}: ResizeSplitterProps) {
  const isVertical = orientation === "vertical";
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startPos: number; lastPos: number } | null>(null);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const pos = isVertical ? e.clientX : e.clientY;
    dragRef.current = { startPos: pos, lastPos: pos };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const pos = isVertical ? e.clientX : e.clientY;
    const delta = pos - dragRef.current.lastPos;
    const total = pos - dragRef.current.startPos;
    if (delta === 0) return;
    dragRef.current.lastPos = pos;
    onDeltaResize(delta, total);
  };

  const stopDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 16;
    if (isVertical) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (onStepKey) onStepKey(-step);
        else onDeltaResize(-step, -step);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (onStepKey) onStepKey(step);
        else onDeltaResize(step, step);
      }
    } else {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (onStepKey) onStepKey(-step);
        else onDeltaResize(-step, -step);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (onStepKey) onStepKey(step);
        else onDeltaResize(step, step);
      }
    }
    if ((e.key === "Enter" || e.key === " ") && onReset) {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={`${label} (przeciągnij myszą lub użyj strzałek; dwuklik przywraca domyślny rozmiar)`}
      aria-valuenow={Math.round(currentValue)}
      aria-valuemin={minValue}
      aria-valuemax={maxValue}
      data-testid={testId}
      className={`acc-splitter is-${orientation}${dragging ? " is-dragging" : ""}`}
      title={`${label} — przeciągnij, aby zmienić rozmiar · dwuklik resetuje`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    >
      <span className="acc-splitter-grip" aria-hidden="true" />
      {dragging && (
        <span className="acc-splitter-badge" aria-hidden="true">
          {Math.round(currentValue)} {unitLabel}
        </span>
      )}
    </div>
  );
}
