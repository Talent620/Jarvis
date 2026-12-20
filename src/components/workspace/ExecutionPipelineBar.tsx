/**
 * JARVIS Adaptive Command Center — Pasek Przepływu Wykonania
 *
 * Pokazuje czytelny dla człowieka cykl pracy JARVIS-a:
 * POLECENIE → ANALIZA → PLAN → WYKONANIE → WERYFIKACJA → REZULTAT
 * Domyślnie kompaktowy, bez zalewania technikami — szczegóły dostępne po rozwinięciu.
 */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Clock, Cpu, Wrench } from "lucide-react";
import type { ChatMessage } from "../../types";
import { explainErrorForHuman } from "../../lib/moduleHelpCatalog";

export interface ExecutionPipelineBarProps {
  messages: ChatMessage[];
  busy: boolean;
  stepText?: string;
  activeTools?: string[];
  hasPlanMode?: boolean;
  onOpenDiagnostics?: () => void;
  onOpenHelp?: () => void;
}

const STAGES: Array<{ id: string; label: string }> = [
  { id: "cmd", label: "POLECENIE" },
  { id: "analyze", label: "ANALIZA" },
  { id: "plan", label: "PLAN" },
  { id: "exec", label: "WYKONANIE" },
  { id: "verify", label: "WERYFIKACJA" },
  { id: "result", label: "REZULTAT" },
];

export default function ExecutionPipelineBar({
  messages,
  busy,
  stepText,
  activeTools,
  hasPlanMode,
  onOpenDiagnostics,
  onOpenHelp,
}: ExecutionPipelineBarProps) {
  const [expanded, setExpanded] = useState(false);

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const isError = Boolean(lastAssistant?.text && lastAssistant.text.indexOf("⚠") === 0);

  let activeIdx = -1;
  if (busy) {
    const lowStep = String(stepText || "").toLowerCase();
    if (lowStep.indexOf("plan") >= 0) activeIdx = 2;
    else if (lowStep.indexOf("weryfik") >= 0 || lowStep.indexOf("sprawdz") >= 0) activeIdx = 4;
    else if ((activeTools && activeTools.length > 0) || lowStep.indexOf("narzędz") >= 0 || lowStep.indexOf("wykon") >= 0) activeIdx = 3;
    else activeIdx = 1;
  } else if (lastAssistant) {
    activeIdx = 5;
  } else if (lastUser) {
    activeIdx = 0;
  }

  const toolsUsed = (activeTools && activeTools.length > 0 ? activeTools : lastAssistant?.tools) || [];
  const multiStep = lastAssistant?.multiStepRun;
  const errHuman = isError && lastAssistant?.text ? explainErrorForHuman(lastAssistant.text) : null;
  const compactIdle = !busy && !isError && !hasPlanMode && !expanded;

  if (compactIdle) {
    return (
      <section
        className="acc-pipeline is-compact-idle"
        aria-label="Przepływ operacji JARVIS"
        data-testid="execution-pipeline-bar"
      >
        <div className="acc-pipeline-top">
          <div className="acc-pipeline-meta is-compact-row">
            {activeIdx === 5 ? (
              <span className="acc-pipe-status is-ok">
                <CheckCircle2 size={11} aria-hidden="true" />
                <span>Ukończono</span>
              </span>
            ) : (
              <span className="acc-pipe-idle">Gotowy — wpisz polecenie poniżej</span>
            )}
            <button
              type="button"
              className="acc-pipe-toggle"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
              data-testid="pipeline-details-toggle"
            >
              <span>Szczegóły przepływu</span>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`acc-pipeline${busy ? " is-busy" : ""}${isError ? " is-error" : ""}`}
      aria-label="Przepływ operacji JARVIS"
      data-testid="execution-pipeline-bar"
    >
      <div className="acc-pipeline-top">
        <div className="acc-pipeline-steps" role="list" aria-label="Etapy przetwarzania polecenia">
          {STAGES.map((st, idx) => {
            const done = activeIdx > idx || (!busy && activeIdx === 5 && !isError);
            const current = activeIdx === idx;
            const errHere = isError && idx === 5;
            return (
              <span
                key={st.id}
                role="listitem"
                className={`acc-pipe-step${done ? " is-done" : ""}${current ? " is-current" : ""}${errHere ? " is-err" : ""}`}
              >
                {idx > 0 && <ChevronRight size={11} className="acc-pipe-arrow" aria-hidden="true" />}
                <span className="acc-pipe-dot" aria-hidden="true" />
                <span>{st.label}</span>
              </span>
            );
          })}
        </div>

        <div className="acc-pipeline-meta">
          {busy && stepText && (
            <span className="acc-pipe-status">
              <Clock size={12} aria-hidden="true" />
              <span>{stepText}</span>
            </span>
          )}
          {!busy && activeIdx === -1 && (
            <span className="acc-pipe-idle">Gotowy — wpisz polecenie poniżej</span>
          )}
          {!busy && activeIdx === 5 && !isError && (
            <span className="acc-pipe-status is-ok">
              <CheckCircle2 size={12} aria-hidden="true" />
              <span>Ukończono</span>
            </span>
          )}
          {isError && (
            <span className="acc-pipe-status is-err">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>Wymaga uwagi</span>
            </span>
          )}
          {hasPlanMode && <span className="acc-pipe-tag">Tryb Plan</span>}
          <button
            type="button"
            className="acc-pipe-toggle"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            data-testid="pipeline-details-toggle"
          >
            <span>Szczegóły</span>
            <ChevronDown size={13} className={expanded ? "is-rotated" : ""} aria-hidden="true" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="acc-pipeline-details" data-testid="pipeline-details-body">
          <div className="acc-pipe-grid">
            <div className="acc-pipe-box">
              <span className="acc-pipe-box-kicker">Ostatnie polecenie</span>
              <p>{lastUser?.text ? (lastUser.text.length > 140 ? `${lastUser.text.slice(0, 137)}…` : lastUser.text) : "Brak poleceń w tej rozmowie."}</p>
            </div>
            <div className="acc-pipe-box">
              <span className="acc-pipe-box-kicker">
                <Cpu size={11} aria-hidden="true" /> Model &amp; Routing
              </span>
              <p>{lastAssistant?.via || lastAssistant?.model || (busy ? "Trwa dobór lub wykonanie modelu…" : "Oczekuje na zapytanie")}</p>
            </div>
            <div className="acc-pipe-box">
              <span className="acc-pipe-box-kicker">
                <Wrench size={11} aria-hidden="true" /> Użyte narzędzia ({toolsUsed.length})
              </span>
              <p>{toolsUsed.length > 0 ? toolsUsed.join(", ") : "Bez wywołań narzędzi zewnętrznych."}</p>
            </div>
          </div>

          {multiStep && Array.isArray(multiStep.steps) && multiStep.steps.length > 0 && (
            <div className="acc-pipe-multistep">
              <strong>Kroki planu ({multiStep.steps.length}):</strong>
              <div className="acc-pipe-step-chips">
                {multiStep.steps.map((s, idx) => (
                  <span key={`ms-${idx}`} className="acc-pipe-tag">
                    {idx + 1}. {s.title || s.toolHint || "Krok"} ({s.status || "ok"})
                  </span>
                ))}
              </div>
            </div>
          )}

          {errHuman && (
            <div className="acc-pipe-error-help">
              <div>
                <strong>Wyjaśnienie:</strong> {errHuman.summary}
              </div>
              <div>
                <strong>Co zrobić:</strong> {errHuman.remedy}
              </div>
              <div className="acc-pipe-error-actions">
                {onOpenDiagnostics && (
                  <button type="button" className="acc-pill-btn" onClick={onOpenDiagnostics}>
                    Otwórz Diagnostykę
                  </button>
                )}
                {onOpenHelp && (
                  <button type="button" className="acc-pill-btn" onClick={onOpenHelp}>
                    Jak używać?
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
