import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Clock, Loader2, RefreshCw, SkipForward, AlertTriangle, Wrench } from "lucide-react";
import type { MultiStepPhase, MultiStepRunSnapshot, MultiStepStatus } from "../lib/multiStepEngine";

const PHASE_LABEL: Record<MultiStepPhase, string> = {
  planning: "Planuję etapy…",
  executing: "Wykonuję z narzędziami…",
  verifying: "Weryfikuję wynik kroku…",
  reflecting: "Auto-korekta (ponawiam inaczej)…",
  synthesizing: "Składam raport końcowy…",
  completed: "Ukończono pomyślnie",
  partial: "Ukończono częściowo",
  paused: "Wstrzymano — checkpoint zapisany",
  stopped: "Zatrzymano przez użytkownika",
};

function stepIcon(status: MultiStepStatus) {
  if (status === "done") return <CheckCircle2 size={14} className="ms-ico is-done" />;
  if (status === "retried") return <RefreshCw size={14} className="ms-ico is-retried" />;
  if (status === "failed") return <AlertTriangle size={14} className="ms-ico is-failed" />;
  if (status === "skipped") return <SkipForward size={14} className="ms-ico is-skipped" />;
  if (status === "running") return <Loader2 size={14} className="ms-ico is-running spin" />;
  return <Clock size={14} className="ms-ico is-pending" />;
}

export default function MultiStepCard({
  run,
  defaultExpanded,
}: {
  run: MultiStepRunSnapshot;
  defaultExpanded?: boolean;
}) {
  const isFinished = run.phase === "completed" || run.phase === "partial" || run.phase === "stopped";
  const [expanded, setExpanded] = useState(defaultExpanded ?? !isFinished);

  const total = Math.max(1, run.steps.length);
  const doneCount = run.steps.filter((s) => s.status === "done" || s.status === "retried").length;
  const pct = run.steps.length === 0 ? 12 : Math.min(100, Math.round(((doneCount + (run.phase === "completed" ? 0 : 0.25)) / total) * 100));

  return (
    <div className={`multistep-card phase-${run.phase}`}>
      <button
        type="button"
        className="multistep-head"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <div className="multistep-head-left">
          <span className="multistep-badge">⚡ Wieloetapowo</span>
          <span className="multistep-phase">{PHASE_LABEL[run.phase]}</span>
        </div>
        <div className="multistep-head-right">
          <span className="multistep-counter num-tab">
            {doneCount}/{run.steps.length || "?"}
          </span>
          {run.totalToolsUsed > 0 && (
            <span className="multistep-tools-count" title="Liczba użytych narzędzi">
              <Wrench size={11} /> {run.totalToolsUsed}
            </span>
          )}
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </div>
      </button>

      <div className="multistep-progress-track">
        <div className="multistep-progress-fill" style={{ width: `${pct}%` }} />
      </div>

      {expanded && (
        <div className="multistep-body">
          {run.planSummary && <div className="multistep-summary">{run.planSummary}</div>}
          <div className="multistep-steps">
            {run.steps.map((step) => (
              <div key={step.id} className={`multistep-step status-${step.status}`}>
                <div className="multistep-step-row">
                  {stepIcon(step.status)}
                  <div className="multistep-step-title">
                    <span className="multistep-step-num">Krok {step.index}.</span> {step.title}
                  </div>
                  {step.durationMs != null && (
                    <span className="multistep-step-dur num-tab">
                      {(step.durationMs / 1000).toFixed(1)} s
                    </span>
                  )}
                </div>
                {step.why && <div className="multistep-step-why">{step.why}</div>}
                {step.toolsUsed.length > 0 && (
                  <div className="multistep-step-tools">
                    {step.toolsUsed.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {step.recoveryNote && <div className="multistep-step-note">🔁 {step.recoveryNote}</div>}
                {step.error && <div className="multistep-step-err">⚠ {step.error}</div>}
                {step.evidence && (
                  <details className="multistep-evidence">
                    <summary>Dowód kroku ({step.evidence.length} zn.)</summary>
                    <div className="multistep-evidence-text">{step.evidence}</div>
                  </details>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
