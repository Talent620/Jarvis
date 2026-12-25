import { useEffect, useState } from "react";
import {
  cancelGraceWindow,
  confirmGraceWindowNow,
  subscribeGraceWindow,
  type GraceWindowItem,
} from "../lib/graceWindow";
import { desktop } from "../lib/desktop";

/**
 * Dyskretny, nieblokujący pasek Okna Łaski (Grace Window 10 s) w prawym dolnym rogu.
 * Nie kradnie fokusu i nie wymaga kliknięcia — klikasz tylko wtedy, gdy chcesz przerwać.
 */
export default function GraceWindowBar() {
  const [items, setItems] = useState<GraceWindowItem[]>([]);

  useEffect(() => {
    return subscribeGraceWindow((next) => {
      setItems(next);
      try {
        void desktop()?.whisperHudSyncGrace?.(
          next.length
            ? next.map((it) => ({
                id: it.id,
                tool: it.tool,
                label: it.label,
                summary: it.summary,
                remainingMs: it.remainingMs,
                totalMs: it.totalMs,
              }))
            : null,
        );
      } catch {
        /* ignore */
      }
    });
  }, []);

  if (!items.length) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        right: 18,
        bottom: 48,
        zIndex: 9990,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxWidth: 340,
        width: "calc(100vw - 36px)",
        pointerEvents: "none",
      }}
    >
      {items.map((it) => {
        const secs = Math.max(0, Math.ceil(it.remainingMs / 1000));
        const pct = Math.max(0, Math.min(100, (it.remainingMs / Math.max(1, it.totalMs)) * 100));
        return (
          <div
            key={it.id}
            style={{
              pointerEvents: "auto",
              background: "rgba(9, 17, 33, 0.96)",
              border: "1px solid rgba(245, 158, 11, 0.65)",
              borderRadius: 12,
              padding: "10px 12px",
              boxShadow: "0 12px 30px rgba(0, 0, 0, 0.45)",
              color: "#f8fafc",
              fontSize: 12.5,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <strong style={{ color: "#fde68a" }}>⏳ {it.label} za {secs} s…</strong>
              <span style={{ color: "#94a3b8", fontSize: 11 }}>{it.tool}</span>
            </div>
            {it.summary && (
              <div
                style={{
                  color: "#cbd5e1",
                  fontSize: 11.5,
                  marginBottom: 8,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {it.summary}
              </div>
            )}
            <div
              style={{
                height: 4,
                borderRadius: 4,
                background: "rgba(148, 163, 184, 0.2)",
                overflow: "hidden",
                marginBottom: 8,
              }}
            >
              <div
                style={{
                  height: "100%",
                  width: `${pct}%`,
                  background: "linear-gradient(90deg, #f59e0b, #ef4444)",
                  transition: "width 0.2s linear",
                }}
              />
            </div>
            <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => confirmGraceWindowNow(it.id)}
                style={{
                  padding: "4px 10px",
                  fontSize: 11.5,
                  borderRadius: 7,
                  border: "1px solid rgba(45, 212, 191, 0.45)",
                  background: "rgba(13, 148, 136, 0.2)",
                  color: "#5eead4",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                Wyślij teraz
              </button>
              <button
                type="button"
                onClick={() => cancelGraceWindow(it.id)}
                style={{
                  padding: "4px 10px",
                  fontSize: 11.5,
                  borderRadius: 7,
                  border: "1px solid rgba(239, 68, 68, 0.7)",
                  background: "rgba(239, 68, 68, 0.22)",
                  color: "#fecaca",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                Zatrzymaj
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
