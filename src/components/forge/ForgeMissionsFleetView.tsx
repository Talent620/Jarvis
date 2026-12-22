/**
 * ForgeMissionsFleetView — widoki Mission Control (z Compare Runs i Timeline)
 * oraz Agent Fleet (wyłącznie realne dane z silników CLI, misji i kolejki worktree).
 * 100% ES2019 safe.
 */
import { useState } from "react";
import type {
  ForgeCliHarnessInfo,
  ForgeDaemonJob,
  ForgeHarnessRunResponse,
  ForgeNonstopQueueStatus,
  ForgeNonstopQueueTask,
  ForgeRunState,
  ForgeSaveTaskNotebookPayload,
  ForgeWeakPointsSnapshot,
} from "../../lib/forgeClient";
import { normalizeMissionStatus, STEP_ICON } from "./forgeTypes";
import ForgeWeakPointsTabs from "./ForgeWeakPointsTabs";

function taskTierClass(tier?: string, status?: string): string {
  if (tier === "VERIFIED_COMMITTED_GREEN") return "is-green-verified";
  if (tier === "VERIFIED_GREEN" || status === "COMPLETED") return "is-green-built";
  if (tier === "WORKTREE_READY_GREEN" || status === "READY_TO_APPLY") return "is-green-growing";
  if (tier === "RUNNING_CYAN" || status === "RUNNING") return "is-cyan";
  if (tier === "WAITING_QUOTA_AMBER" || status === "WAITING_QUOTA") return "is-warn";
  if (tier === "SKIPPED_RED" || status === "SKIPPED_SAFE") return "is-danger";
  return "is-slate";
}

export interface ForgeMissionsViewProps {
  runs: ForgeRunState[];
  activeRun: ForgeRunState | null;
  onSelectRun: (run: ForgeRunState) => void;
  onRequestRollback: (run: ForgeRunState) => void;
  daemonJobs: ForgeDaemonJob[];
  onViewDaemonDiff: (job: ForgeDaemonJob) => void;
  onRequestApplyJob: (jobId: string) => void;
  onDiscardJob: (jobId: string) => void;
  missionsSubTab?: "list" | "weakpoints";
  onChangeMissionsSubTab?: (tab: "list" | "weakpoints") => void;
  connected?: boolean;
  weakPointsSnapshot?: ForgeWeakPointsSnapshot | null;
  weakPointsBusy?: boolean;
  onRefreshWeakPoints?: () => void;
  onAnalyzeWeakPoints?: () => void;
  onToggleWeakPointsAuto?: (enabled: boolean) => void;
  onProposeWeakPointIdea?: (payload: {
    titlePl: string;
    rationalePl: string;
    targetFiles: string[];
    verifyTestFile: string;
  }) => Promise<boolean>;
  nonstopQueueStatus?: ForgeNonstopQueueStatus | null;
  onSaveTaskNotebook?: (payload: ForgeSaveTaskNotebookPayload) => Promise<boolean>;
}

export function ForgeMissionsView({
  runs,
  activeRun,
  onSelectRun,
  onRequestRollback,
  daemonJobs,
  onViewDaemonDiff,
  onRequestApplyJob,
  onDiscardJob,
  missionsSubTab = "list",
  onChangeMissionsSubTab,
  connected = false,
  weakPointsSnapshot = null,
  weakPointsBusy = false,
  onRefreshWeakPoints,
  onAnalyzeWeakPoints,
  onToggleWeakPointsAuto,
  onProposeWeakPointIdea,
  nonstopQueueStatus = null,
  onSaveTaskNotebook,
}: ForgeMissionsViewProps) {
  const [editingTaskId, setEditingTaskId] = useState<string>("");
  const [taskNoteDraft, setTaskNoteDraft] = useState<string>("");
  const [taskFilesDraft, setTaskFilesDraft] = useState<string>("");
  const [taskHowDraft, setTaskHowDraft] = useState<string>("");

  const comparePair = runs.slice(0, 2);
  const wpCount = (weakPointsSnapshot?.summary?.openErrors || 0) + (weakPointsSnapshot?.summary?.totalVerifiedIdeas || 0);

  const queueTaskMap = new Map<string, ForgeNonstopQueueTask>();
  if (nonstopQueueStatus?.currentTask) queueTaskMap.set(nonstopQueueStatus.currentTask.id, nonstopQueueStatus.currentTask);
  for (const t of nonstopQueueStatus?.recentTasks || []) queueTaskMap.set(t.id, t);
  for (const t of nonstopQueueStatus?.upcomingTasks || []) {
    if (!queueTaskMap.has(t.id)) queueTaskMap.set(t.id, t);
  }
  const queueTasks = Array.from(queueTaskMap.values());

  const openTaskNb = (t: ForgeNonstopQueueTask) => {
    if (editingTaskId === t.id) {
      setEditingTaskId("");
      return;
    }
    setEditingTaskId(t.id);
    setTaskNoteDraft(t.notebook?.userNotesPl || "");
    setTaskFilesDraft(Array.isArray(t.notebook?.whereFiles) ? t.notebook.whereFiles.join(", ") : (t.targetFiles || []).join(", "));
    setTaskHowDraft(t.notebook?.howItWorksPl || "");
  };

  const handleSaveTaskNb = async (taskId: string) => {
    if (!onSaveTaskNotebook) return;
    const ok = await onSaveTaskNotebook({
      taskId,
      userNotesPl: taskNoteDraft,
      whereFiles: taskFilesDraft,
      howItWorksPl: taskHowDraft,
    });
    if (ok) setEditingTaskId("");
  };

  return (
    <div style={{ display: "grid", gap: 14 }} data-testid="forge-missions-view">
      <div className="fmf-wp-tablist" role="tablist" aria-label="Zakładki zadań Forge">
        <button
          type="button"
          role="tab"
          aria-selected={missionsSubTab === "list"}
          className={`fmf-btn${missionsSubTab === "list" ? " is-active-autonomy" : ""}`}
          onClick={() => onChangeMissionsSubTab && onChangeMissionsSubTab("list")}
          data-testid="forge-missions-list-tab"
        >
          📋 Lista zadań i misji ({runs.length + daemonJobs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={missionsSubTab === "weakpoints"}
          className={`fmf-btn${missionsSubTab === "weakpoints" ? " is-active-autonomy" : ""}`}
          onClick={() => onChangeMissionsSubTab && onChangeMissionsSubTab("weakpoints")}
          data-testid="forge-missions-weakpoints-tab"
        >
          🔍 Słabe punkty i odkrycia AI ({wpCount})
        </button>
      </div>

      {missionsSubTab === "weakpoints" && (
        <ForgeWeakPointsTabs
          connected={connected}
          snapshot={weakPointsSnapshot}
          busy={weakPointsBusy}
          onRefresh={() => onRefreshWeakPoints && onRefreshWeakPoints()}
          onAnalyzeNow={() => onAnalyzeWeakPoints && onAnalyzeWeakPoints()}
          onToggleAutoEnqueue={(en) => onToggleWeakPointsAuto && onToggleWeakPointsAuto(en)}
          onProposeIdea={async (p) => (onProposeWeakPointIdea ? onProposeWeakPointIdea(p) : false)}
        />
      )}

      {missionsSubTab === "list" && (
      <>
      <section className="ots-surface-card" style={{ display: "grid", gap: 12 }}>
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">MISSION CONTROL · HISTORIA I TIMELINE</div>
            <div className="fmf-section-title">Wszystkie misje Autopilota ({runs.length})</div>
          </div>
        </div>
        {runs.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Brak zapisanych misji. Uruchom pierwsze zadanie z widoku „Przegląd”.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {runs.slice(0, 12).map((run) => {
              const st = normalizeMissionStatus(run.status);
              const passed = run.testResults.filter((t) => t.ok).length;
              const isSelected = activeRun?.id === run.id;
              return (
                <div
                  key={run.id}
                  className={`smw-mission-row${isSelected ? " is-selected" : ""}`}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ border: 0, background: "transparent", padding: 0, minHeight: 28, fontWeight: 700, fontSize: 14, textAlign: "left" }}
                      onClick={() => onSelectRun(run)}
                    >
                      {run.goal}
                    </button>
                    <span className={st.badgeClass}>{st.code} · {st.labelPl}</span>
                  </div>
                  <div className="muted ots-tabular" style={{ fontSize: 12.5 }}>
                    ID: {run.id} · Postęp: {run.progressPct}% · Pliki: {run.modifiedFiles.length} · Testy: {passed}/{run.testResults.length}
                    {run.activeExecutor ? ` · ${run.activeExecutor.provider}/${run.activeExecutor.model}` : ""}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onSelectRun(run)}>
                      Otwórz w Workbench
                    </button>
                    {run.modifiedFiles.length > 0 && !run.rolledBackAt && (
                      <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onRequestRollback(run)}>
                        Cofnij zmiany
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {activeRun && activeRun.plan.length > 0 && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 8 }}>
          <div className="ots-zone-kicker">MISSION TIMELINE · {activeRun.id}</div>
          {activeRun.plan.map((s) => (
            <div key={s.id} className="smw-kv-row" style={{ padding: "6px 0", borderBottom: "1px solid var(--smw-border)" }}>
              <span>{STEP_ICON[s.status] || "○"} <strong>{s.id}.</strong> {s.title}</span>
              <span className="fmf-badge is-cyan">{s.role}</span>
            </div>
          ))}
        </section>
      )}

      {comparePair.length === 2 && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
          <div className="ots-zone-kicker">COMPARE RUNS · PORÓWNANIE 2 OSTATNICH PRZEBIEGÓW</div>
          <div className="smw-compare-grid">
            {comparePair.map((r) => {
              const st = normalizeMissionStatus(r.status);
              const passed = r.testResults.filter((t) => t.ok).length;
              return (
                <div key={r.id} className="smw-kv-card">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                    <strong>{r.id}</strong>
                    <span className={st.badgeClass}>{st.code}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>{r.goal}</div>
                  <div className="smw-kv-row">
                    <span className="smw-kv-key">Testy</span>
                    <span className="smw-kv-val">{passed}/{r.testResults.length}</span>
                  </div>
                  <div className="smw-kv-row">
                    <span className="smw-kv-key">Pliki zmienione</span>
                    <span className="smw-kv-val">{r.modifiedFiles.length}</span>
                  </div>
                  <div className="smw-kv-row">
                    <span className="smw-kv-key">Model</span>
                    <span className="smw-kv-val">{r.activeExecutor ? r.activeExecutor.model : "—"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {queueTasks.length > 0 && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 10 }} data-testid="forge-queue-tasks-notebook-section">
          <div className="ots-zone-head">
            <div>
              <div className="ots-zone-kicker">KOLEJKA 24/7 · NOTATNIK ZADAŃ (CO · GDZIE · JAK) I STATUSY ZIELONE</div>
              <div className="fmf-section-title">🤖 Zadania kolejki 24/7 ({queueTasks.length})</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className="fmf-badge is-green-verified">🟢 Z commitem</span>
              <span className="fmf-badge is-green-built">🟩 OK</span>
              <span className="fmf-badge is-green-growing">🌿 Worktree</span>
            </div>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {queueTasks.slice(0, 14).map((t) => {
              const nb = t.notebook;
              const files = (nb?.whereFiles && nb.whereFiles.length > 0) ? nb.whereFiles : (t.targetFiles || []);
              const isOpen = editingTaskId === t.id;
              return (
                <div key={t.id} className="smw-kv-card" style={{ display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{t.title}</strong>
                    <span className={`fmf-badge ${taskTierClass(t.statusBadgeTier, t.status)}`}>
                      {t.statusBadgeLabelPl || t.status}
                    </span>
                  </div>
                  {files.length > 0 && (
                    <div className="fmf-notebook-chips">
                      <span className="muted" style={{ fontSize: 11.5 }}>Gdzie:</span>
                      {files.slice(0, 4).map((fp) => (
                        <span key={fp} className="fmf-badge is-slate" style={{ fontSize: 10.5 }}>{fp}</span>
                      ))}
                    </div>
                  )}
                  {(nb?.whatPl || nb?.howItWorksPl) && (
                    <div className="fmf-checklist-evidence">
                      {nb?.whatPl ? <span><strong>Co:</strong> {nb.whatPl} </span> : null}
                      {nb?.howItWorksPl ? <span>· <strong>Jak:</strong> {nb.howItWorksPl}</span> : null}
                    </div>
                  )}
                  {nb?.alreadyBuiltWarningPl && (
                    <div className="fmf-notebook-shield">🛡 {nb.alreadyBuiltWarningPl}</div>
                  )}
                  {nb?.userNotesPl && (
                    <div className="fmf-notebook-user-note">📝 <strong>Twoja notatka:</strong> {nb.userNotesPl}</div>
                  )}
                  {nb?.supervisorNotesPl && (
                    <div className="fmf-checklist-evidence">🤖 <strong>Nadzorca:</strong> {nb.supervisorNotesPl}</div>
                  )}
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {onSaveTaskNotebook && (
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 30, fontSize: 11.5 }}
                        disabled={!connected}
                        onClick={() => openTaskNb(t)}
                      >
                        {isOpen ? "Zamknij notatnik" : "📓 Notatnik zadania"}
                      </button>
                    )}
                  </div>
                  {isOpen && (
                    <div className="fmf-notebook-item-panel">
                      <label className="fmf-field-label">
                        Notatka dla agenta i Nadzorcy (widoczna przed wykonaniem zadania)
                        <textarea
                          className="fmf-deck-textarea"
                          rows={2}
                          value={taskNoteDraft}
                          onChange={(e) => setTaskNoteDraft(e.target.value)}
                          placeholder="Np. Nie buduj od nowa — rozszerz tylko test regresyjny w tym pliku."
                        />
                      </label>
                      <label className="fmf-field-label">
                        Gdzie (pliki po przecinku)
                        <input
                          type="text"
                          className="fmf-ollama-input"
                          value={taskFilesDraft}
                          onChange={(e) => setTaskFilesDraft(e.target.value)}
                        />
                      </label>
                      <label className="fmf-field-label">
                        Jak działa / kryterium odbioru
                        <input
                          type="text"
                          className="fmf-ollama-input"
                          value={taskHowDraft}
                          onChange={(e) => setTaskHowDraft(e.target.value)}
                        />
                      </label>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="fmf-btn fmf-btn-primary"
                          style={{ minHeight: 32, fontSize: 11.5 }}
                          onClick={() => void handleSaveTaskNb(t.id)}
                        >
                          💾 Zapisz notatnik
                        </button>
                        <button type="button" className="fmf-btn" style={{ minHeight: 32, fontSize: 11.5 }} onClick={() => setEditingTaskId("")}>
                          Anuluj
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {daemonJobs.length > 0 && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 8 }}>
          <div className="ots-zone-kicker">KOLEJKA PRACY W TLE (GIT WORKTREE)</div>
          {daemonJobs.map((job) => (
            <div key={job.id} className="smw-kv-card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <strong>{job.goal}</strong>
                <span className={`fmf-badge ${job.status === "APPLIED" ? "is-green-verified" : job.status === "READY_TO_APPLY" ? "is-green-growing" : job.status === "FAILED" || job.status === "QUARANTINED_SAFE" ? "is-danger" : "is-warn"}`}>
                  {job.status}
                </span>
              </div>
              <div className="muted ots-tabular" style={{ fontSize: 12.5 }}>
                Silnik: {job.activeEngine || job.requestedEngine} · Pliki: {job.changedFiles.length}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {job.diff && (
                  <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onViewDaemonDiff(job)}>
                    Podgląd Diff
                  </button>
                )}
                {job.status === "READY_TO_APPLY" && (
                  <button type="button" className="fmf-btn fmf-btn-primary" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onRequestApplyJob(job.id)}>
                    Zastosuj
                  </button>
                )}
                {(job.status === "READY_TO_APPLY" || job.status === "QUARANTINED_SAFE") && (
                  <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onDiscardJob(job.id)}>
                    Odrzuć
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}
      </>
      )}
    </div>
  );
}

export interface ForgeFleetViewProps {
  harnesses: ForgeCliHarnessInfo[];
  activeRun: ForgeRunState | null;
  daemonJobs: ForgeDaemonJob[];
  harnessRunning: boolean;
  harnessResult: ForgeHarnessRunResponse | null;
  selectedEngine: string;
}

export function ForgeFleetView({
  harnesses,
  activeRun,
  daemonJobs,
  harnessRunning,
  harnessResult,
  selectedEngine,
}: ForgeFleetViewProps) {
  const activeJobs = daemonJobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED");

  return (
    <div style={{ display: "grid", gap: 14 }} data-testid="forge-fleet-view">
      <section className="ots-surface-card" style={{ display: "grid", gap: 12 }}>
        <div className="ots-zone-head">
          <div>
            <div className="ots-zone-kicker">AGENT FLEET · WYŁĄCZNIE RZECZYWISTE SILNIKI I ROLE</div>
            <div className="fmf-section-title">
              Aktywne procesy: {(harnessRunning ? 1 : 0) + activeJobs.length} · Gotowe CLI: {harnesses.filter((h) => h.status === "ready").length}/{harnesses.length}
            </div>
          </div>
        </div>
        {harnesses.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Brak połączenia z serwerem Forge (:3220) — uruchom lub odśwież stan, aby zobaczyć realną dostępność agentów CLI.
          </p>
        ) : (
          <div className="smw-fleet-grid">
            {harnesses.map((h) => {
              const isBusy = (harnessRunning && selectedEngine === h.id)
                || activeJobs.some((j) => (j.activeEngine || j.requestedEngine) === h.id);
              const lastResultMatches = harnessResult && (harnessResult.harnessId === h.id || harnessResult.resolvedEngine === h.id);
              return (
                <article key={h.id} className="smw-fleet-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{h.label}</strong>
                    <span className={`fmf-badge ${isBusy ? "is-warn" : h.status === "ready" ? "is-ok" : "is-cyan"}`}>
                      {isBusy ? "RUNNING" : h.statusLabel}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    {h.version || "brak wersji"} · {h.costLabel} · {h.protocol || "CLI"}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Autoryzacja: {h.authSource}
                  </div>
                  {lastResultMatches && (
                    <span className={`fmf-badge ${harnessResult.ok ? "is-ok" : "is-danger"}`}>
                      Ostatni wynik: {harnessResult.ok ? "OK" : `Błąd (${harnessResult.exitCode ?? -1})`}
                    </span>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {activeRun && (
        <section className="ots-surface-card" style={{ display: "grid", gap: 8 }}>
          <div className="ots-zone-kicker">AKTYWNY WYKONAWCA MISJI ({activeRun.id})</div>
          <div className="smw-kv-card">
            <div className="smw-kv-row">
              <span className="smw-kv-key">Model</span>
              <span className="smw-kv-val">{activeRun.activeExecutor ? `${activeRun.activeExecutor.provider}/${activeRun.activeExecutor.model}` : "automatyczny"}</span>
            </div>
            <div className="smw-kv-row">
              <span className="smw-kv-key">Status</span>
              <span className="smw-kv-val">{activeRun.status}</span>
            </div>
            <div className="smw-kv-row">
              <span className="smw-kv-key">Ostatnia akcja</span>
              <span className="smw-kv-val">{activeRun.recentActions[0]?.text || "—"}</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
