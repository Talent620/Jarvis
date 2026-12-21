/**
 * ForgeCodeReviewStudio — profesjonalny przegląd zmian (lista plików, statystyki +add/-del,
 * powiązane testy, Live-Patch Hot-Swap, Worktree Apply i Rollback). 100% ES2019 safe.
 */
import { RotateCcw, Sparkles } from "lucide-react";
import type { ForgeDaemonJob, ForgeRunState } from "../../lib/forgeClient";
import DiffSyntaxView, { computeDiffStats } from "./DiffSyntaxView";

export interface ForgeCodeReviewStudioProps {
  activeRun: ForgeRunState | null;
  daemonJobs: ForgeDaemonJob[];
  selectedFilePath: string;
  onSelectFile: (path: string) => void;
  diffOverride: {
    label: string;
    content: string;
    worktreePath?: string;
    files?: Array<{ path: string; content: string }>;
    patchMode?: "HOT_SWAP_READY" | "READY_TO_APPLY";
    daemonJobId?: string;
  } | null;
  displayedDiffText: string;
  watchdogClassification: string;
  applyingPatch: boolean;
  activeBusy: boolean;
  onSelectDaemonDiff: (job: ForgeDaemonJob) => void;
  onApplyHotSwap: () => void;
  onRequestApplyDaemonJob: (jobId: string) => void;
  onRequestRollback: () => void;
}

function actionLabelPl(action: string): string {
  const a = String(action || "").toLowerCase();
  if (a.indexOf("add") !== -1 || a.indexOf("create") !== -1 || a.indexOf("new") !== -1) return "NOWY";
  if (a.indexOf("del") !== -1 || a.indexOf("rem") !== -1) return "USUNIĘTY";
  return "ZMIENIONY";
}

export default function ForgeCodeReviewStudio({
  activeRun,
  daemonJobs,
  selectedFilePath,
  onSelectFile,
  diffOverride,
  displayedDiffText,
  watchdogClassification,
  applyingPatch,
  activeBusy,
  onSelectDaemonDiff,
  onApplyHotSwap,
  onRequestApplyDaemonJob,
  onRequestRollback,
}: ForgeCodeReviewStudioProps) {
  const diffStats = computeDiffStats(displayedDiffText);
  const modifiedFiles = activeRun?.modifiedFiles || [];
  const readyJobs = daemonJobs.filter((j) => j.status === "READY_TO_APPLY" && Boolean(j.diff));
  const passedTests = activeRun ? activeRun.testResults.filter((t) => t.ok).length : 0;
  const totalTests = activeRun ? activeRun.testResults.length : 0;

  return (
    <section className="ots-surface-card" aria-label="Inspektor Live-Patch i Diff Viewer" data-testid="ots-zone-b-diff">
      <div className="ots-zone-head">
        <div>
          <div className="ots-zone-kicker">CHANGES & CODE REVIEW STUDIO · LIVE-PATCH & DIFF</div>
          <div className="fmf-section-title">
            {diffOverride?.label || selectedFilePath || (activeRun ? `Misja: ${activeRun.id}` : "Brak wybranej łatki")}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="ots-pill is-emerald ots-tabular" data-testid="ots-diff-line-counter">
            +{diffStats.added} / -{diffStats.removed} linii
          </span>
          {activeRun && (
            <span className={`fmf-badge ${passedTests === totalTests && totalTests > 0 ? "is-ok" : "is-cyan"}`}>
              Testy: {passedTests}/{totalTests}
            </span>
          )}
          <span className="ots-pill is-amber ots-tabular" title="Status Boot Watchdoga dla tej łatki">
            Watchdog: {watchdogClassification}
          </span>
        </div>
      </div>

      <div className="smw-review-grid">
        <div className="smw-file-list" aria-label="Lista zmienionych plików">
          <div className="muted" style={{ fontWeight: 700, fontSize: 12 }}>
            Pliki aktywnej misji ({modifiedFiles.length})
          </div>
          {modifiedFiles.length === 0 && readyJobs.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Brak zmienionych plików. Wybierz misję, łatkę worktree albo okazję z Centrum Ewolucji.
            </p>
          ) : (
            <>
              {modifiedFiles.map((f) => {
                const st = actionLabelPl(f.action);
                const badgeCls = st === "NOWY" ? "is-ok" : st === "USUNIĘTY" ? "is-danger" : "is-cyan";
                return (
                  <button
                    key={f.path}
                    type="button"
                    className={`smw-file-row${selectedFilePath === f.path && !diffOverride ? " is-active" : ""}`}
                    onClick={() => onSelectFile(f.path)}
                    title={f.path}
                  >
                    <span className="smw-quick-btn-label">{f.path}</span>
                    <span className={`fmf-badge ${badgeCls}`}>{st}</span>
                  </button>
                );
              })}
              {readyJobs.length > 0 && (
                <>
                  <div className="muted" style={{ fontWeight: 700, fontSize: 12, marginTop: 8 }}>
                    Gotowe łatki Worktree ({readyJobs.length})
                  </div>
                  {readyJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      className={`smw-file-row${diffOverride?.daemonJobId === job.id ? " is-active" : ""}`}
                      onClick={() => onSelectDaemonDiff(job)}
                    >
                      <span className="smw-quick-btn-label">{job.goal}</span>
                      <span className="fmf-badge is-ok">{job.changedFiles.length} pl.</span>
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </div>

        <div style={{ minWidth: 0, display: "grid", gap: 10 }}>
          <DiffSyntaxView content={displayedDiffText} />

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="ots-ribbon-btn is-active"
              disabled={!diffOverride?.worktreePath || !diffOverride.files?.length || applyingPatch}
              onClick={onApplyHotSwap}
              data-testid="ots-apply-hot-swap-btn"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>{applyingPatch ? "Aplikowanie…" : "Zastosuj na żywo (Hot-Swap)"}</span>
            </button>
            {diffOverride?.daemonJobId && (
              <button
                type="button"
                className="fmf-btn fmf-btn-primary"
                onClick={() => onRequestApplyDaemonJob(diffOverride.daemonJobId!)}
              >
                ✅ Zastosuj łatkę Worktree
              </button>
            )}
            <button
              type="button"
              className="ots-ribbon-btn"
              disabled={!diffOverride && (!activeRun || activeBusy || activeRun.modifiedFiles.length === 0 || Boolean(activeRun.rolledBackAt))}
              onClick={onRequestRollback}
              data-testid="ots-rollback-patch-btn"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Cofnij zmianę</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
