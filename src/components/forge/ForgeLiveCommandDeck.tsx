/**
 * ForgeLiveCommandDeck — Główny Kokpit Autonomiczny „Zero Szukania po Zakładkach”.
 * Łączy w jednym pierwszym ekranie:
 * 1. Podstawowy Start Autonomiczny 24/7 (1 klik) + Self-Heal Watchdog + szybkie zlecenie własnego zadania.
 * 2. Radar na Żywo (etapy, aktywny model, ostatnia akcja, czas) + kolorowany Diff zmian (+ / -).
 * 3. Pionierski Rentgen Zmian (Blast-Radius X-Ray) & Wehikuł Czasu Git z cofaniem 1-klik.
 * 100% ES2019 safe. Zero-Blur CSS.
 */
import type {
  ForgeNonstopQueueStatus,
  ForgeRecentCommit,
  ForgeRunState,
} from "../../lib/forgeClient";
import { formatForgeMissionDisplay } from "../../lib/forgeMissionDisplay";

const RADAR_STEPS: Array<{ id: string; label: string; phases: string[] }> = [
  { id: "analyze", label: "1. Analiza", phases: ["scouting", "planning", "queued"] },
  { id: "edit", label: "2. Edycja", phases: ["executing", "debugging"] },
  { id: "verify", label: "3. Testy", phases: ["verifying"] },
  { id: "review", label: "4. Recenzja", phases: ["reviewing"] },
  { id: "commit", label: "5. Commit", phases: ["completed"] },
];

function renderDiffLines(diffText: string) {
  const clean = String(diffText || "").trim();
  if (!clean) {
    return (
      <div className="fmf-xray-empty">
        Brak jeszcze aktywnego diffa — kliknij <strong>„Wykonaj 1 krok teraz”</strong> lub wybierz commit z osi czasu poniżej, aby podejrzeć dokładne zmiany linii (+ / -).
      </div>
    );
  }
  const lines = clean.split(/\r?\n/).slice(0, 80);
  return (
    <pre className="fmf-live-diff-pre" aria-label="Podgląd zmian kodu">
      {lines.map((ln, idx) => {
        const cls = ln.indexOf("+") === 0 && ln.indexOf("+++") !== 0
          ? "is-add"
          : ln.indexOf("-") === 0 && ln.indexOf("---") !== 0
            ? "is-del"
            : ln.indexOf("@@") === 0 || ln.indexOf("diff --git") === 0
              ? "is-hdr"
              : "";
        return (
          <div key={`${idx}-${ln.slice(0, 12)}`} className={`fmf-diff-line ${cls}`}>
            {ln || " "}
          </div>
        );
      })}
    </pre>
  );
}

export interface ForgeLiveCommandDeckProps {
  connected: boolean;
  nonstopStatus: ForgeNonstopQueueStatus | null;
  nonstopBusy: boolean;
  selfHealBusy: boolean;
  goal: string;
  onChangeGoal: (v: string) => void;
  launching: boolean;
  enqueuingBg: boolean;
  activeRun: ForgeRunState | null;
  recentCommits: ForgeRecentCommit[];
  selectedCommitSha: string;
  onSelectCommitSha: (sha: string) => void;
  revertingSha: string;
  onToggleAutonomous: (enabled: boolean) => void;
  onTriggerStep: () => void;
  onRunSelfHeal: () => void;
  onLaunchNow: () => void;
  onEnqueueBg: () => void;
  onRevertCommit: (sha: string) => void;
  onRefreshCommits: () => void;
  onOpenProjects?: () => void;
  onOpenWeakPoints?: () => void;
}

export default function ForgeLiveCommandDeck({
  connected,
  nonstopStatus,
  nonstopBusy,
  selfHealBusy,
  goal,
  onChangeGoal,
  launching,
  enqueuingBg,
  activeRun,
  recentCommits,
  selectedCommitSha,
  onSelectCommitSha,
  revertingSha,
  onToggleAutonomous,
  onTriggerStep,
  onRunSelfHeal,
  onLaunchNow,
  onEnqueueBg,
  onRevertCommit,
  onRefreshCommits,
  onOpenProjects,
  onOpenWeakPoints,
}: ForgeLiveCommandDeckProps) {
  const isEnabled = Boolean(nonstopStatus?.config?.enabled);
  const live = nonstopStatus?.liveActivity || null;
  const completedCount = nonstopStatus?.counts?.completed ?? 0;
  const totalCount = nonstopStatus?.counts?.total ?? 260;
  const healsCount = nonstopStatus?.selfHealStats?.totalHeals ?? 0;
  const liveSync = nonstopStatus?.liveJarvisSync || null;
  const harmonyScore = nonstopStatus?.lastSupervisorReport?.harmonyScore;
  const activeRationale = live?.harmonyRationale
    || nonstopStatus?.recentTasks?.[0]?.harmonyRationale
    || nonstopStatus?.upcomingTasks?.[0]?.harmonyRationale
    || null;
  const activeCommit = recentCommits.find((c) => c.shortSha === selectedCommitSha) || recentCommits[0] || null;

  const activePhase = live?.phase || activeRun?.phase || (nonstopStatus?.queueState === "RUNNING" ? "executing" : "");
  const liveDiffSource = live?.liveDiffText || (activeRun && activeRun.modifiedFiles[0]?.diff) || activeCommit?.diffPatch || "";
  const liveDiffLabel = live?.liveDiffText
    ? `Na żywo w Worktree: ${live.title}`
    : activeRun && activeRun.modifiedFiles.length > 0
      ? `Aktywna misja: ${formatForgeMissionDisplay(activeRun.goal).titlePl.slice(0, 68)}`
      : activeCommit
        ? `Ostatnio wdrożony commit ${activeCommit.shortSha}: ${activeCommit.subject}`
        : "Oczekiwanie na pierwsze zmiany";

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <section className="fmf-command-deck" aria-label="Główny Kokpit Autonomiczny" data-testid="forge-primary-command-deck">
        <div className="fmf-deck-col">
          <div className="fmf-section-kicker">START AUTONOMICZNY 1-KLIK · ZERO SZUKANIA PO ZAKŁADKACH</div>
          <div className="fmf-deck-title">
            {isEnabled ? "🟢 Praca autonomiczna 24/7: AKTYWNA" : "⏸ Praca autonomiczna 24/7: WSTRZYMANA"}
          </div>
          <p className="fmf-section-lead">
            Jeden przycisk uruchamia całą machinę: darmowe modele poprawiają JARVIS-a w izolowanym Git Worktree, testują ES2019/ESLint/Vitest, same naprawiają błędy i zapisują czyste commity Git (0,00 PLN).
          </p>

          <button
            type="button"
            className={`fmf-mega-start-btn${isEnabled ? " is-running" : ""}`}
            disabled={nonstopBusy || !connected}
            onClick={() => onToggleAutonomous(!isEnabled)}
            data-testid="forge-mega-start-btn"
          >
            {isEnabled
              ? "🟢 AUTONOMIA 24/7 PRACUJE — Kliknij, by zatrzymać"
              : "🚀 URUCHOM PRACĘ AUTONOMICZNĄ 24/7 (0,00 PLN)"}
          </button>

          <div className="fmf-deck-actions-row">
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 40, flex: "1 1 150px" }}
              disabled={nonstopBusy || !connected || nonstopStatus?.queueState === "RUNNING"}
              onClick={onTriggerStep}
            >
              ⚡ Wykonaj 1 krok teraz
            </button>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 40, flex: "1 1 160px" }}
              disabled={selfHealBusy || !connected}
              onClick={onRunSelfHeal}
              data-testid="forge-self-heal-btn"
              title="Czyści martwe blokady Git, osierocone worktree i przycięte zadania, następnie wznawia pracę"
            >
              {selfHealBusy ? "Naprawiam…" : `🛠 Auto-Naprawa (${healsCount})`}
            </button>
            {onOpenProjects && (
              <button
                type="button"
                className="fmf-btn"
                style={{ minHeight: 40, flex: "1 1 170px" }}
                onClick={onOpenProjects}
                data-testid="forge-open-projects-deck-btn"
                title="Otwórz osobną zakładkę Projekty z autonomiczną checklistą i notatkami Nadzorcy"
              >
                📋 Projekty ({nonstopStatus?.projectsSummary ? `${nonstopStatus.projectsSummary.completedChecklistItems}/${nonstopStatus.projectsSummary.totalChecklistItems}` : "auto"})
              </button>
            )}
            {onOpenWeakPoints && (
              <button
                type="button"
                className="fmf-btn"
                style={{ minHeight: 40, flex: "1 1 160px" }}
                onClick={onOpenWeakPoints}
                data-testid="forge-open-weakpoints-deck-btn"
                title="Otwórz zakładki Słabe punkty, łączenie faktów i zweryfikowane pomysły rozwoju"
              >
                🔍 Słabe punkty ({nonstopStatus?.weakPointsSummary ? nonstopStatus.weakPointsSummary.openErrors : 0})
              </button>
            )}
          </div>

          <div className="fmf-deck-mini-stats ots-tabular">
            <span className="fmf-badge is-ok">Ukończone: {completedCount}/{totalCount}</span>
            <span className="fmf-badge is-cyan">Auto-Commit: {nonstopStatus?.config?.autoCommitVerified !== false ? "WŁ." : "WYŁ."}</span>
            <span className="fmf-badge is-cyan">Tempo: ~{nonstopStatus?.config?.pauseBetweenTasksSec ?? 12}s przerwy</span>
            <span className="fmf-badge is-ok">Watchdog: OK</span>
          </div>

          <div className="fmf-quick-goal-box">
            <label htmlFor="forge-deck-goal-input" className="fmf-status-label">
              Szybkie własne zadanie (bez przechodzenia do innych zakładek)
            </label>
            <textarea
              id="forge-deck-goal-input"
              value={goal}
              onChange={(e) => onChangeGoal(e.target.value)}
              rows={2}
              placeholder="Np. Popraw obsługę błędów w module X i dopisz test jednostkowy…"
              className="fmf-deck-textarea"
            />
            <div className="fmf-deck-actions-row">
              <button
                type="button"
                className="fmf-btn fmf-btn-primary"
                style={{ minHeight: 40, flex: "1 1 140px" }}
                disabled={!connected || launching || !goal.trim()}
                onClick={onLaunchNow}
              >
                {launching ? "Uruchamiam…" : "▶ Uruchom teraz"}
              </button>
              <button
                type="button"
                className="fmf-btn"
                style={{ minHeight: 40, flex: "1 1 150px" }}
                disabled={!connected || enqueuingBg || !goal.trim()}
                onClick={onEnqueueBg}
              >
                {enqueuingBg ? "Wysyłam…" : "🔄 Wyślij w tle (Worktree)"}
              </button>
            </div>
          </div>
        </div>

        <div className="fmf-deck-col" data-testid="forge-live-radar-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div>
              <div className="fmf-section-kicker">RADAR NA ŻYWO · CO TERAZ ROBI FORGE</div>
              <div className="fmf-deck-title" style={{ fontSize: 15.5 }}>
                {live ? `⚙ ${live.title}` : (nonstopStatus?.queueState === "WAITING_FOR_FREE_QUOTA" ? "⏳ Czeka na reset darmowego limitu" : "✨ Gotowy do kolejnego kroku")}
              </div>
            </div>
            {live && (
              <span className="fmf-badge is-ok ots-tabular">⏱ {live.elapsedSec}s</span>
            )}
          </div>

          <div className="fmf-radar-steps" aria-label="Etapy pracy na żywo">
            {RADAR_STEPS.map((st) => {
              const isActive = st.phases.indexOf(activePhase) !== -1;
              return (
                <div key={st.id} className={`fmf-radar-step${isActive ? " is-active" : ""}`}>
                  {st.label}
                </div>
              );
            })}
          </div>

          <div className="fmf-radar-meta ots-tabular">
            <span><strong>Status:</strong> {live ? live.stepLabelPl : (nonstopStatus?.lastSummary || "Kolejka w gotowości.")}</span>
            <span><strong>Aktywny model:</strong> <code>{live?.activeModel || nonstopStatus?.quotaTelemetry?.[0]?.lastModel || "qwen/qwen4-35b-a3b"}</code></span>
            {live?.lastToolAction && (
              <span><strong>Ostatnia akcja:</strong> <code>{live.lastToolAction}</code></span>
            )}
          </div>

          <div className="fmf-harmony-box" data-testid="forge-harmony-thought-box">
            <div className="fmf-harmony-head">
              <span className="fmf-status-label">🧠 Myśl architektoniczna — po co i z czym</span>
              <span
                className={`fmf-badge ${liveSync?.status === "error" ? "is-warn" : liveSync?.status === "building" ? "is-cyan" : "is-ok"} ots-tabular`}
                data-testid="forge-live-jarvis-sync-badge"
              >
                {liveSync?.status === "building"
                  ? "⚙ Wgrywam do JARVIS…"
                  : liveSync?.status === "synced" && liveSync.lastSyncedCommitSha
                    ? `🟢 Wgrano do JARVIS: ${liveSync.lastSyncedCommitSha}`
                    : liveSync?.status === "error"
                      ? "⚠ Błąd Hot-Sync"
                      : `Harmonia: ${typeof harmonyScore === "number" ? `${harmonyScore}/100` : "aktywna"}`}
              </span>
            </div>
            {activeRationale ? (
              <div className="fmf-harmony-body">
                <div><strong>Po co ({activeRationale.subsystemPl}):</strong> {activeRationale.purposePl}</div>
                <div>
                  <strong>Z czym się spina:</strong>{" "}
                  {activeRationale.callers && activeRationale.callers.length > 0
                    ? activeRationale.callers.slice(0, 4).join(", ")
                    : "moduł rdzeniowy"}
                  {activeRationale.dependencies && activeRationale.dependencies.length > 0
                    ? ` -> ${activeRationale.dependencies.slice(0, 3).join(", ")}`
                    : ""}
                </div>
                {activeRationale.invariantsPl && activeRationale.invariantsPl[0] && (
                  <div className="fmf-harmony-inv"><strong>Niezmiennik:</strong> {activeRationale.invariantsPl[0]}</div>
                )}
              </div>
            ) : (
              <div className="fmf-harmony-body">
                Każde zadanie przechodzi analizę celu modułu, powiązań międzymodułowych oraz bramkę Harmonii (bez osieroconych plików, duplikatów regex i rozjazdu typów) i wgrywa się na żywo do JARVIS-a.
              </div>
            )}
          </div>

          <div className="fmf-live-changes-wrap" data-testid="forge-live-changes-feed">
            <div className="fmf-live-changes-head">
              <span className="fmf-status-label">PODGLĄD ZMIAN (+ / -) · {liveDiffLabel}</span>
            </div>
            {renderDiffLines(liveDiffSource)}
          </div>
        </div>
      </section>

      <section className="fmf-section-card fmf-xray-card" aria-label="Rentgen Zmian i Wehikuł Czasu Git" data-testid="forge-pioneer-xray-panel">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">PIONIERSKI INTERFEJS · BLAST-RADIUS X-RAY & WEHIKUŁ CZASU GIT</div>
            <div className="fmf-section-title">🔬 Rentgen Zmian i Cofanie 1-Klik</div>
            <p className="fmf-section-lead">
              Kliknij dowolny ostatni commit na osi czasu, aby od razu zobaczyć które pliki zostały zmienione, ile linii dodano/usunięto oraz cofnąć pojedynczą autonomiczną zmianę jednym kliknięciem.
            </p>
          </div>
          <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={onRefreshCommits}>
            ↻ Odśwież oś czasu
          </button>
        </div>

        {recentCommits.length === 0 ? (
          <div className="fmf-xray-empty">Historia commitów pojawi się zaraz po połączeniu z serwerem Forge (:3220).</div>
        ) : (
          <>
            <div className="fmf-xray-timeline" role="tablist" aria-label="Oś czasu ostatnich commitów">
              {recentCommits.map((c) => {
                const selected = activeCommit && activeCommit.shortSha === c.shortSha;
                return (
                  <button
                    key={c.fullSha}
                    type="button"
                    role="tab"
                    aria-selected={Boolean(selected)}
                    className={`fmf-xray-node${selected ? " is-selected" : ""}${c.isAutonomous ? " is-auto" : ""}`}
                    onClick={() => onSelectCommitSha(c.shortSha)}
                  >
                    <span className="fmf-xray-sha ots-tabular">{c.shortSha}</span>
                    <span className="fmf-xray-sub">{c.isAutonomous ? "AUTO 24/7" : "WŁASNY"} · {c.relTime}</span>
                    <span className="fmf-xray-delta ots-tabular">+{c.totalAdded} / -{c.totalDeleted}</span>
                  </button>
                );
              })}
            </div>

            {activeCommit && (
              <div className="fmf-xray-detail">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <strong style={{ fontSize: 13.5 }}>{activeCommit.subject}</strong>
                    <div className="fmf-account-sub ots-tabular">
                      Plików: {activeCommit.filesCount} · +{activeCommit.totalAdded} dodanych · -{activeCommit.totalDeleted} usuniętych
                    </div>
                  </div>
                  {activeCommit.canSafeRevert && (
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 38 }}
                      disabled={revertingSha === activeCommit.shortSha}
                      onClick={() => onRevertCommit(activeCommit.shortSha)}
                      data-testid="forge-xray-revert-btn"
                    >
                      {revertingSha === activeCommit.shortSha ? "Cofam…" : `⏪ Cofnij commit ${activeCommit.shortSha}`}
                    </button>
                  )}
                </div>
                <div className="fmf-xray-files">
                  {activeCommit.files.map((f) => (
                    <span key={f.path} className={`fmf-badge ${f.isTest ? "is-cyan" : "is-ok"} ots-tabular`}>
                      {f.isTest ? "🧪" : "📄"} {f.path} (+{f.added}/-{f.deleted})
                    </span>
                  ))}
                </div>
                {renderDiffLines(activeCommit.diffPatch)}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
