import { useState } from "react";
import {
  activateBuiltInAiOneClick,
  verifyActiveBrainLive,
  type ReadinessSnapshot,
  type StepState,
} from "../lib/readinessGate";
import { connectAnything, looksLikeConnectInput } from "../lib/autoSetup";
import { toast } from "../lib/toast";

function stepBadgeStyle(state: StepState): { bg: string; border: string; color: string; symbol: string } {
  if (state === "ok") {
    return {
      bg: "rgba(34, 197, 94, 0.18)",
      border: "1px solid rgba(34, 197, 94, 0.65)",
      color: "#4ade80",
      symbol: "✓",
    };
  }
  if (state === "active") {
    return {
      bg: "rgba(56, 189, 248, 0.18)",
      border: "1px solid rgba(56, 189, 248, 0.7)",
      color: "#7dd3fc",
      symbol: "⏳",
    };
  }
  if (state === "blocked") {
    return {
      bg: "rgba(250, 204, 21, 0.16)",
      border: "1px solid rgba(250, 204, 21, 0.65)",
      color: "#fde047",
      symbol: "!",
    };
  }
  return {
    bg: "rgba(148, 163, 184, 0.08)",
    border: "1px solid rgba(148, 163, 184, 0.25)",
    color: "#94a3b8",
    symbol: "🔒",
  };
}

export default function ReadinessGate({
  snapshot,
  onOpenQrPair,
  onOpenTasks,
  onOpenSettings,
}: {
  snapshot: ReadinessSnapshot;
  onOpenQrPair?: () => void;
  onOpenTasks?: () => void;
  onOpenSettings?: () => void;
}) {
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  const handleActivateBuiltIn = async () => {
    setActionBusy(true);
    setStatusMsg("⏳ Włączam wbudowane AI i sprawdzam połączenie na żywo…");
    try {
      const res = await activateBuiltInAiOneClick();
      setStatusMsg(res.ok ? "" : res.message);
      toast(res.message);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Nie udało się połączyć z AI.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetryVerify = async () => {
    setActionBusy(true);
    setStatusMsg("⏳ Ponawiam budzenie i sprawdzanie serwera…");
    try {
      const ok = await verifyActiveBrainLive({ force: true });
      setStatusMsg(ok ? "" : "Serwer nadal nie odpowiedział — możesz kliknąć „Włącz wbudowane AI” powyżej.");
      if (ok) toast("✅ Połączenie potwierdzone — JARVIS jest gotowy!");
    } catch {
      setStatusMsg("Nie udało się sprawdzić serwera — spróbuj wbudowanego AI powyżej.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleClipboardConnect = async () => {
    setActionBusy(true);
    setStatusMsg("⏳ Sprawdzam schowek…");
    try {
      const clip = (await navigator.clipboard?.readText?.())?.trim() || "";
      if (!clip || !looksLikeConnectInput(clip)) {
        setActionBusy(false);
        setStatusMsg("W schowku nie ma skopiowanego linku parowania — użyj przycisku „Włącz wbudowane AI” albo zeskanuj kod QR.");
        return;
      }
      const conn = await connectAnything(clip);
      if (conn.ok) {
        setStatusMsg("⏳ Sprawdzam gotowość sparowanego serwera…");
        await verifyActiveBrainLive({ force: true });
        toast("✅ Sparowano i sprawdzono gotowość!");
      } else {
        setStatusMsg("Nie udało się sparować ze schowka — użyj przycisku „Włącz wbudowane AI”.");
      }
    } catch {
      setStatusMsg("Brak dostępu do schowka — użyj przycisku „Włącz wbudowane AI” lub kodu QR.");
    } finally {
      setActionBusy(false);
    }
  };

  const isWorking = snapshot.stage === "waking" || snapshot.stage === "verifying" || actionBusy;

  return (
    <section
      className="readiness-gate-card"
      aria-label="Etapy gotowości systemu JARVIS"
      style={{
        width: "100%",
        maxWidth: 460,
        margin: "10px auto 14px",
        padding: "16px 15px",
        borderRadius: 16,
        border: isWorking
          ? "1px solid rgba(56, 189, 248, 0.42)"
          : "1px solid rgba(250, 204, 21, 0.38)",
        background: "linear-gradient(180deg, rgba(15, 23, 42, 0.92), rgba(9, 13, 24, 0.96))",
        boxShadow: "0 14px 36px rgba(0, 0, 0, 0.35)",
        textAlign: "left",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: isWorking ? "#7dd3fc" : "#fde047",
          }}
        >
          {isWorking ? "⏳ Trwa przygotowanie systemu" : "🔒 Czat czeka na gotowość"}
        </span>
        <span className="num-tab" style={{ fontSize: 11.5, color: "#94a3b8", fontWeight: 600 }}>
          {snapshot.progressPct}%
        </span>
      </div>

      <h2 style={{ fontSize: 17.5, fontWeight: 700, margin: "0 0 6px", lineHeight: 1.3 }}>
        {snapshot.headline}
      </h2>
      <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45, margin: "0 0 12px" }}>
        {snapshot.explanation}
      </p>

      {/* Pasek postępu etapów */}
      <div
        style={{
          width: "100%",
          height: 6,
          borderRadius: 99,
          background: "rgba(148, 163, 184, 0.16)",
          overflow: "hidden",
          marginBottom: 14,
        }}
        aria-hidden="true"
      >
        <div
          style={{
            width: `${Math.max(10, Math.min(100, snapshot.progressPct))}%`,
            height: "100%",
            borderRadius: 99,
            background: isWorking
              ? "linear-gradient(90deg, #38bdf8, #22c55e)"
              : "linear-gradient(90deg, #f59e0b, #38bdf8)",
            transition: "width 0.35s ease",
          }}
        />
      </div>

      {/* 4 jawne etapy odblokowania */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
        {snapshot.steps.map((st) => {
          const badge = stepBadgeStyle(st.state);
          return (
            <div
              key={st.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 10px",
                borderRadius: 11,
                background: st.state === "active" ? "rgba(56, 189, 248, 0.08)" : "rgba(255, 255, 255, 0.025)",
                border: st.state === "active" ? "1px solid rgba(56, 189, 248, 0.28)" : "1px solid rgba(255, 255, 255, 0.05)",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 999,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 12,
                  fontWeight: 700,
                  flexShrink: 0,
                  background: badge.bg,
                  border: badge.border,
                  color: badge.color,
                }}
              >
                {badge.symbol}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: st.state === "pending" ? "#94a3b8" : "var(--text)" }}>
                  Etap {st.num}: {st.title}
                </div>
                <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.3 }}>
                  {st.detail}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Główne przyciski akcji — ZERO ręcznego wpisywania kluczy API */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {snapshot.stage === "unconfigured" && (
          <button
            type="button"
            className="btn primary"
            disabled={actionBusy}
            style={{ width: "100%", minHeight: 48, marginTop: 0, fontSize: 13.5, fontWeight: 700 }}
            onClick={() => void handleActivateBuiltIn()}
          >
            {actionBusy ? "⏳ Sprawdzam i uruchamiam…" : "⚡ Włącz wbudowane AI (1 klik · bez kluczy)"}
          </button>
        )}

        {snapshot.stage === "action_needed" && (
          <>
            {snapshot.canSwitchToInstantAi && (
              <button
                type="button"
                className="btn primary"
                disabled={actionBusy}
                style={{ width: "100%", minHeight: 48, marginTop: 0, fontSize: 13.5, fontWeight: 700 }}
                onClick={() => void handleActivateBuiltIn()}
              >
                {actionBusy ? "⏳ Przełączam i sprawdzam…" : "⚡ Przełącz na wbudowane AI (działa od razu)"}
              </button>
            )}
            <button
              type="button"
              className={snapshot.canSwitchToInstantAi ? "btn" : "btn primary"}
              disabled={actionBusy}
              style={{ width: "100%", minHeight: 44, marginTop: 0, fontSize: 12.5 }}
              onClick={() => void handleRetryVerify()}
            >
              {actionBusy ? "⏳ Sprawdzam…" : "🔄 Spróbuj ponownie połączyć wybrany serwer"}
            </button>
          </>
        )}

        {(snapshot.stage === "waking" || snapshot.stage === "verifying") && snapshot.canSwitchToInstantAi && (
          <button
            type="button"
            className="btn"
            disabled={actionBusy}
            style={{ width: "100%", minHeight: 44, marginTop: 0, fontSize: 12 }}
            onClick={() => void handleActivateBuiltIn()}
          >
            ⚡ Nie chcę czekać — włącz teraz szybkie wbudowane AI
          </button>
        )}

        {(snapshot.stage === "unconfigured" || snapshot.stage === "action_needed") && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {onOpenQrPair && (
              <button
                type="button"
                className="btn"
                disabled={actionBusy}
                style={{ flex: 1, minWidth: 140, minHeight: 44, marginTop: 0, fontSize: 12 }}
                onClick={onOpenQrPair}
              >
                📷 Sparuj kodem QR
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={actionBusy}
              style={{ flex: 1, minWidth: 140, minHeight: 44, marginTop: 0, fontSize: 12 }}
              onClick={() => void handleClipboardConnect()}
            >
              📋 Połącz ze schowka
            </button>
          </div>
        )}
      </div>

      {statusMsg && (
        <p className="muted" style={{ fontSize: 12, marginTop: 10, marginBottom: 0, lineHeight: 1.4 }}>
          {statusMsg}
        </p>
      )}

      {/* Jasna informacja, które funkcje działają bez AI */}
      <div
        style={{
          marginTop: 12,
          paddingTop: 10,
          borderTop: "1px solid rgba(255, 255, 255, 0.07)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <span className="muted" style={{ fontSize: 11.5 }}>
          Dostępne od razu bez AI:
        </span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {onOpenTasks && (
            <button
              type="button"
              className="chip"
              style={{ minHeight: 36, fontSize: 11.5 }}
              onClick={onOpenTasks}
            >
              ✅ Zadania
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="chip"
              style={{ minHeight: 36, fontSize: 11.5 }}
              onClick={onOpenSettings}
            >
              ⚙ Ustawienia serwerów
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
