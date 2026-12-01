import { useMemo, useState } from "react";
import { diagnoseError, executeRemedyAction, type DiagnoseContext, type RemedyActionId } from "../lib/errorDoctor";

export default function ErrorRemedyCard({
  errorText,
  context,
  onRetry,
  onTrimAndRetry,
  compact = false,
}: {
  errorText: string;
  context?: DiagnoseContext;
  onRetry?: () => void;
  onTrimAndRetry?: () => void;
  compact?: boolean;
}) {
  const [busyId, setBusyId] = useState<RemedyActionId | null>(null);
  const [outcome, setOutcome] = useState<string>("");

  const diagnosis = useMemo(() => diagnoseError(errorText, context), [errorText, context]);

  const visibleActions = useMemo(
    () =>
      diagnosis.actions.filter((a) => {
        if (a.id === "retry" && !onRetry) return false;
        if (a.id === "trim_and_retry" && !onTrimAndRetry && !onRetry) return false;
        return true;
      }),
    [diagnosis.actions, onRetry, onTrimAndRetry],
  );

  const handleAction = async (id: RemedyActionId) => {
    if (busyId) return;
    setBusyId(id);
    try {
      const msg = await executeRemedyAction(id, { onRetry, onTrimAndRetry });
      setOutcome(msg);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="region"
      aria-label="Natychmiastowe rozwiązanie problemu"
      style={{
        marginTop: compact ? 8 : 10,
        padding: compact ? "10px 12px" : "11px 13px",
        borderRadius: 12,
        border: "1px solid rgba(108, 231, 255, 0.28)",
        background: "rgba(108, 231, 255, 0.06)",
        textAlign: "left",
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <div style={{ fontWeight: 700, color: "var(--cyan)", display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
        <span>🩺 Diagnoza:</span>
        <span>{diagnosis.title}</span>
      </div>
      {diagnosis.cause && diagnosis.cause !== diagnosis.title && (
        <div style={{ marginTop: 4, color: "var(--text-dim)", fontSize: 12.5 }}>
          {diagnosis.cause}
        </div>
      )}
      <div style={{ marginTop: 6, color: "var(--text)" }}>
        <b>💡 Rozwiązanie:</b> {diagnosis.solution}
      </div>

      {diagnosis.steps.length > 0 && !compact && (
        <details style={{ marginTop: 7 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--text-dim)" }}>
            Szczegóły i kroki ({diagnosis.steps.length})
          </summary>
          <ol style={{ margin: "6px 0 2px 18px", padding: 0, fontSize: 12.5, color: "var(--text-dim)" }}>
            {diagnosis.steps.map((s, idx) => (
              <li key={idx} style={{ marginBottom: 3 }}>
                {s}
              </li>
            ))}
          </ol>
          {diagnosis.commands && diagnosis.commands.length > 0 && (
            <pre
              style={{
                marginTop: 6,
                padding: "6px 8px",
                borderRadius: 8,
                background: "var(--bg)",
                border: "1px solid var(--line)",
                fontSize: 11.5,
                overflowX: "auto",
              }}
            >
              {diagnosis.commands.join("\n")}
            </pre>
          )}
        </details>
      )}

      {visibleActions.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 9 }}>
          {visibleActions.map((act) => (
            <button
              key={act.id}
              type="button"
              className={act.primary ? "chip on" : "chip"}
              disabled={busyId !== null}
              style={{ minHeight: 44, padding: "6px 12px", fontSize: 12.5 }}
              onClick={() => {
                void handleAction(act.id);
              }}
            >
              {busyId === act.id ? "⏳ Naprawiam…" : `${act.icon} ${act.label}`}
            </button>
          ))}
        </div>
      )}

      {outcome && (
        <div style={{ marginTop: 7, fontSize: 12, color: "var(--cyan)" }} aria-live="polite">
          {outcome}
        </div>
      )}
    </div>
  );
}
