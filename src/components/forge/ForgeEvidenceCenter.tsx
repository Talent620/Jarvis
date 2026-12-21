/**
 * ForgeEvidenceCenter — Centrum Dowodów i Testów (Drabina Dowodowa JSONL + Execution Replay).
 * Zachowuje pełną kompatybilność wszystkich data-testid `ots-*`. 100% ES2019 safe.
 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Filter, Layers } from "lucide-react";
import type { ForgeTraceBundle } from "../../lib/omni/omniClient";
import { LADDER_STAGES } from "./forgeTypes";

export interface ForgeEvidenceCenterProps {
  traces: ForgeTraceBundle[];
  selectedTraceId: string;
  onSelectTraceId: (id: string) => void;
  activeTraceBundle: ForgeTraceBundle | null;
  selectedLadderId: string;
  onSelectLadderId: (id: string) => void;
  errorsOnlyFilter: boolean;
  onToggleErrorsOnly: () => void;
  filteredExecutionEntries: ForgeTraceBundle["execution"];
  hasExecutionFailure: boolean;
}

export default function ForgeEvidenceCenter({
  traces,
  selectedTraceId,
  onSelectTraceId,
  activeTraceBundle,
  selectedLadderId,
  onSelectLadderId,
  errorsOnlyFilter,
  onToggleErrorsOnly,
  filteredExecutionEntries,
  hasExecutionFailure,
}: ForgeEvidenceCenterProps) {
  const [replayIndex, setReplayIndex] = useState<number>(-1);

  useEffect(() => {
    setReplayIndex(-1);
  }, [selectedTraceId, selectedLadderId, errorsOnlyFilter]);

  const visibleEntries = replayIndex >= 0 && filteredExecutionEntries[replayIndex]
    ? [filteredExecutionEntries[replayIndex]]
    : filteredExecutionEntries;

  return (
    <section className="ots-surface-card" aria-label="Drabina Dowodowa" data-testid="ots-zone-a-ladder">
      <div className="ots-zone-head">
        <div>
          <div className="ots-zone-kicker">EVIDENCE & TEST CENTER · DRABINA DOWODOWA</div>
          <div className="fmf-section-title">
            {activeTraceBundle
              ? <>Ślad <code className="ots-tabular">{activeTraceBundle.traceId}</code></>
              : "Wybierz ślad Flight Recordera (routing.jsonl + execution.jsonl)"}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {traces.length > 0 && (
            <select
              aria-label="Wybierz traceId"
              value={selectedTraceId}
              onChange={(e) => onSelectTraceId(e.target.value)}
              className="ots-tabular"
              style={{
                height: 34,
                fontSize: 12.5,
                background: "var(--smw-bg-root)",
                color: "var(--smw-text-primary)",
                border: "1px solid var(--smw-border-strong)",
                borderRadius: 6,
                padding: "0 8px",
              }}
            >
              {traces.map((tr) => (
                <option key={tr.traceId} value={tr.traceId}>
                  {tr.traceId}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className={`ots-ribbon-btn${errorsOnlyFilter ? " is-active" : ""}`}
            onClick={onToggleErrorsOnly}
            data-testid="ots-trace-errors-filter"
          >
            <Filter size={13} aria-hidden="true" />
            <span>Tylko błędy</span>
          </button>
        </div>
      </div>

      <div className="ots-ladder-strip">
        {LADDER_STAGES.map((stage, idx) => {
          const isSelected = selectedLadderId === stage.id;
          let statusLabel = "WAITING";
          let statusClass = "";
          if (activeTraceBundle) {
            if (hasExecutionFailure && stage.id === "werdykt") {
              statusLabel = "FAIL";
              statusClass = "is-fail";
            } else if (activeTraceBundle.execution.length > 0 || activeTraceBundle.routing.length > 0) {
              statusLabel = "PASS";
              statusClass = "is-pass";
            } else {
              statusLabel = "SKIPPED";
              statusClass = "is-warn";
            }
          }
          return (
            <button
              key={stage.id}
              type="button"
              className={`ots-ladder-node ${statusClass}${isSelected ? " is-selected" : ""}`}
              onClick={() => onSelectLadderId(stage.id)}
              data-testid={`ots-ladder-node-${stage.id}`}
            >
              <span className="ots-tabular" style={{ fontSize: 12, color: "var(--smw-text-secondary)" }}>
                0{idx + 1} · {statusLabel}
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>{stage.label}</span>
            </button>
          );
        })}
      </div>

      {filteredExecutionEntries.length > 1 && (
        <div className="smw-replay-bar" aria-label="Odtwarzanie kroków wykonania">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
            <Layers size={14} aria-hidden="true" />
            <span>
              Execution Replay:{" "}
              {replayIndex >= 0
                ? `Krok ${replayIndex + 1} z ${filteredExecutionEntries.length}`
                : `Wszystkie (${filteredExecutionEntries.length})`}
            </span>
          </span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 30, padding: "4px 9px", fontSize: 12 }}
              onClick={() => setReplayIndex((cur) => (cur <= 0 ? 0 : cur - 1))}
            >
              <ChevronLeft size={13} aria-hidden="true" />
              <span>Poprzedni</span>
            </button>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 30, padding: "4px 9px", fontSize: 12 }}
              onClick={() => setReplayIndex((cur) => Math.min(filteredExecutionEntries.length - 1, cur < 0 ? 0 : cur + 1))}
            >
              <span>Następny</span>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
            {replayIndex >= 0 && (
              <button
                type="button"
                className="fmf-btn"
                style={{ minHeight: 30, padding: "4px 9px", fontSize: 12 }}
                onClick={() => setReplayIndex(-1)}
              >
                Pokaż wszystkie
              </button>
            )}
          </div>
        </div>
      )}

      <div className="ots-trace-inspector" data-testid="ots-trace-inspector">
        {!activeTraceBundle ? (
          <div className="muted" style={{ fontSize: 13 }}>
            Kliknięcie etapu pokaże skorelowane wpisy <code>routing.jsonl</code> i <code>execution.jsonl</code> po wspólnym <code>traceId</code>.
          </div>
        ) : (
          <>
            {activeTraceBundle.routing.map((r, i) => (
              <div key={`r-${r.traceId}-${i}`} className="ots-bento-item" style={{ padding: "8px 10px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 12.5 }}>
                  <span className="ots-tabular">
                    <strong style={{ color: "#68b5e8" }}>[ROUTING]</strong> {r.provider}/{r.model} · {r.privacyTier}
                  </span>
                  <span className="ots-tabular muted">
                    limit: {r.limitState} · TTFT {r.ttftMs} ms
                    {r.switchReason ? ` · powód: ${r.switchReason}` : ""}
                  </span>
                </div>
              </div>
            ))}
            {visibleEntries.length === 0 ? (
              <div className="muted" style={{ fontSize: 12.5 }}>
                Brak wpisów <code>execution.jsonl</code> pasujących do wybranego filtra.
              </div>
            ) : (
              visibleEntries.map((ex, i) => (
                <div key={`x-${ex.traceId}-${i}`} className="ots-bento-item" style={{ padding: "8px 10px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 12.5 }}>
                    <span className="ots-tabular">
                      <strong style={{ color: ex.exitCode === 0 ? "#32d989" : "#e06b6b" }}>[EXECUTION:{ex.step}]</strong>{" "}
                      exitCode={ex.exitCode} · {ex.durationMs} ms
                    </span>
                    {ex.verificationArtifact && (
                      <span className="ots-pill is-cyan ots-tabular">{ex.verificationArtifact}</span>
                    )}
                  </div>
                  {ex.stderr && (
                    <pre className="ots-diff-viewer" style={{ maxHeight: 110, color: "#f5aaaa" }}>
                      {ex.stderr}
                    </pre>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}
