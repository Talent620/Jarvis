import { useMemo, useState } from "react";
import { diagnoseError, executeRemedyAction, type DiagnoseContext, type ErrorCode, type RemedyActionId } from "../lib/errorDoctor";
import { connectAnything } from "../lib/autoSetup";
import { activateBuiltInAiOneClick } from "../lib/readinessGate";

const SHOW_INLINE_CONNECT_CODES = new Set<ErrorCode>([
  "ai_no_brain",
  "ai_gemini_auth",
  "ai_invalid_key",
  "ai_quota_or_billing",
  "ai_on_device_blocked",
  "colab_unreachable",
  "ollama_unreachable",
]);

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
  const [quickInput, setQuickInput] = useState<string>("");
  const [quickBusy, setQuickBusy] = useState<boolean>(false);

  const diagnosis = useMemo(() => diagnoseError(errorText, context), [errorText, context]);
  const showInlineConnect = !compact && SHOW_INLINE_CONNECT_CODES.has(diagnosis.code);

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
    if (busyId || quickBusy) return;
    setBusyId(id);
    try {
      const msg = await executeRemedyAction(id, { onRetry, onTrimAndRetry });
      setOutcome(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleOneClickBuiltIn = async () => {
    if (quickBusy || busyId) return;
    setQuickBusy(true);
    setOutcome("⏳ Włączam wbudowane AI i sprawdzam połączenie na żywo…");
    try {
      const res = await activateBuiltInAiOneClick();
      setOutcome(res.message);
      if (res.ok && onRetry) {
        setTimeout(() => onRetry(), 250);
      }
    } finally {
      setQuickBusy(false);
    }
  };

  const handleInlineConnect = async () => {
    const raw = quickInput.trim();
    if (!raw || quickBusy || busyId) return;
    setQuickBusy(true);
    setOutcome("⏳ Rozpoznaję i podłączam serwer…");
    try {
      const res = await connectAnything(raw);
      setOutcome(res.message);
      if (res.ok) {
        setQuickInput("");
        if (onRetry) {
          setTimeout(() => onRetry(), 250);
        }
      }
    } finally {
      setQuickBusy(false);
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

      {showInlineConnect && (
        <div style={{ marginTop: 9, display: "grid", gap: 6 }}>
          <button
            type="button"
            className="btn primary"
            disabled={quickBusy || busyId !== null}
            style={{ width: "100%", minHeight: 44, marginTop: 0, fontSize: 12.5, fontWeight: 700 }}
            onClick={() => void handleOneClickBuiltIn()}
          >
            {quickBusy ? "⏳ Uruchamiam i sprawdzam…" : onRetry ? "⚡ Włącz wbudowane AI (1 klik) i ponów" : "⚡ Włącz wbudowane AI (1 klik · bez kluczy)"}
          </button>
          <details>
            <summary style={{ cursor: "pointer", fontSize: 11.5, color: "var(--text-dim)" }}>
              Zaawansowane: wklej link parowania serwera ▾
            </summary>
            <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              <input
                type="text"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void handleInlineConnect(); }}
                placeholder="jarvis-ubuntu://, jarvis-modal:// lub jarvis-colab://"
                aria-label="Zaawansowane podłączenie linku serwera"
                style={{
                  flex: "1 1 200px",
                  minWidth: 0,
                  padding: "8px 10px",
                  borderRadius: 9,
                  border: "1px solid rgba(108, 231, 255, 0.35)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 12.5,
                }}
              />
              <button
                type="button"
                className="chip on"
                disabled={quickBusy || busyId !== null || !quickInput.trim()}
                style={{ minHeight: 38, padding: "6px 12px", fontSize: 12.5 }}
                onClick={() => void handleInlineConnect()}
              >
                {quickBusy ? "⏳ Łączę…" : "⚡ Połącz"}
              </button>
            </div>
          </details>
        </div>
      )}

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
              disabled={busyId !== null || quickBusy}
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
