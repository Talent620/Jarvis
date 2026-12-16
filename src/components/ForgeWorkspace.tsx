// === JARVIS AUTOPILOT & FORGE — IDE Workspace ===
// Układ pełnego IDE: Eksplorator plików/przebiegów (lewo), Edytor Misji i Diff (środek),
// Inspektor Agenta/Modeli/Pamięci (prawo), Terminal testów i logów (dół). S9/ES2019 safe.

import { useCallback, useEffect, useState } from "react";
import { FileCode2, FolderGit2, History, Play, Pause, RefreshCw, RotateCcw, Square, Terminal } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import {
  cancelForgeRun,
  connectForge,
  decideAutopilotRun,
  getForgeMemory,
  getForgeProviders,
  getForgeRun,
  listForgeRuns,
  pauseForgeRun,
  resumeForgeRun,
  rollbackForgeRunClient,
  startAutopilotRun,
  subscribeForgeRun,
  type ForgeCostPolicy,
  type ForgeHardwareProfile,
  type ForgeMemorySnapshot,
  type ForgeProviderStatus,
  type ForgeRunState,
} from "../lib/forgeClient";

const PHASE_LABEL: Record<string, string> = {
  queued: "W kolejce",
  scouting: "Analiza repozytorium",
  planning: "Planowanie etapów",
  executing: "Pisanie kodu",
  verifying: "Uruchamianie testów",
  debugging: "Naprawa błędów i zmiana strategii",
  reviewing: "Niezależna recenzja kodu",
  waiting_approval: "Wymagana Twoja decyzja",
  completed: "Zakończono sukcesem (PASS)",
  paused: "Wstrzymano (zapisany checkpoint)",
  blocked: "Zablokowano (BLOCKED)",
  failed: "Błąd wykonania (FAIL)",
};

const TIER_LABEL: Record<string, string> = {
  local_free: "Tier 1 · Lokalny (0 USD)",
  api_free: "Tier 2 · Darmowe API (0 USD)",
  promo_credits: "Tier 3 · Kredyty promocyjne (limit)",
};

const TEAM_LABEL: Record<string, string> = {
  lean_2_agent: "Lekki zespół (2–3 role)",
  disciplined_4_role: "Zespół 4-rolny (Plan → Kod → Test → Recenzja)",
  specialist_squad: "Zespół specjalistyczny (z eskalacją)",
  competitive_dual_worktree: "Tryb konkurencyjny (2 worktree)",
};

const DIFFICULTY_LABEL: Record<string, string> = {
  simple: "Proste",
  medium: "Średnie",
  hard: "Trudne",
};

const STEP_ICON: Record<string, string> = {
  pending: "○",
  active: "⏳",
  done: "✅",
  failed: "⚠",
};

const EXAMPLES = [
  "Napraw wykryte błędy w testach i dodaj brakujący test regresyjny",
  "Dodaj walidację danych wejściowych w module API i sprawdź testami",
  "Zbuduj nowy moduł pomocniczy z kompletem testów jednostkowych",
];

function isRunActive(status?: string): boolean {
  return status === "queued" || status === "scouting" || status === "planning"
    || status === "executing" || status === "verifying" || status === "debugging" || status === "reviewing";
}

function formatDurationLimit(ms?: number): string {
  if (!ms || ms <= 0) return "domyślny";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  return `${Math.round(sec / 60)} min`;
}

export default function ForgeWorkspace({ onClose }: { onClose: () => void }) {
  const [centerTab, setCenterTab] = usePersistentState<"diff" | "plan" | "memory">("forge", "tab", "diff");
  const [connected, setConnected] = useState(false);
  const [connError, setConnError] = useState("");
  const [repoPath, setRepoPath] = usePersistentState("forge", "repoPath", "");
  const [goal, setGoal] = usePersistentState("forge", "goal", "");
  const [costPolicy, setCostPolicy] = useState<ForgeCostPolicy>("zero_cost");

  useEffect(() => {
    setDirty("forge", Boolean(goal.trim()));
  }, [goal]);

  const [launching, setLaunching] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [hardware, setHardware] = useState<ForgeHardwareProfile | null>(null);
  const [providers, setProviders] = useState<ForgeProviderStatus[]>([]);
  const [memory, setMemory] = useState<ForgeMemorySnapshot | null>(null);
  const [runs, setRuns] = useState<ForgeRunState[]>([]);
  const [activeRun, setActiveRun] = useState<ForgeRunState | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string>("");
  const [expandedTest, setExpandedTest] = useState<Record<string, boolean>>({});
  const [showAttempts, setShowAttempts] = useState(false);
  const [notice, setNotice] = useState("");

  const refreshState = useCallback(async (targetRepo?: string, policy: ForgeCostPolicy = costPolicy) => {
    try {
      const sess = await connectForge();
      setConnected(true);
      setConnError("");
      const resolvedRepo = (targetRepo ?? repoPath) || sess.defaultRepoRoot;
      if (!repoPath && resolvedRepo) setRepoPath(resolvedRepo);

      const [provRes, runsRes, memRes] = await Promise.all([
        getForgeProviders(policy, resolvedRepo),
        listForgeRuns(resolvedRepo),
        getForgeMemory(resolvedRepo),
      ]);
      setHardware(provRes.hardware);
      setProviders(provRes.providers);
      setRuns(runsRes.runs);
      setMemory(memRes.memory);
      setActiveRun((cur) => {
        if (cur) {
          const updated = runsRes.runs.find((r) => r.id === cur.id);
          return updated || cur;
        }
        return runsRes.runs[0] || null;
      });
    } catch (e) {
      setConnected(false);
      setConnError(e instanceof Error ? e.message : "Nie można połączyć z lokalnym serwerem JARVIS Forge.");
    }
  }, [costPolicy, repoPath, setRepoPath]);

  useEffect(() => {
    void refreshState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeRunId = activeRun?.id;
  const activeRunRepo = activeRun?.repoRoot;
  const activeRunStatus = activeRun?.status;

  useEffect(() => {
    if (!connected || !activeRunId || !isRunActive(activeRunStatus)) return;
    const unsub = subscribeForgeRun(activeRunId, activeRunRepo, (nextState) => {
      setActiveRun(nextState);
      setRuns((prev) => [nextState, ...prev.filter((r) => r.id !== nextState.id)]);
    });
    const timer = setInterval(() => {
      void getForgeRun(activeRunId, activeRunRepo)
        .then((r) => {
          setActiveRun(r.run);
          setRuns((prev) => [r.run, ...prev.filter((item) => item.id !== r.run.id)]);
          if (!isRunActive(r.run.status)) {
            void getForgeMemory(r.run.repoRoot).then((m) => setMemory(m.memory)).catch(() => {});
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [connected, activeRunId, activeRunRepo, activeRunStatus]);

  const readyCount = providers.filter((p) => p.status === "ready").length;

  const handleLaunch = async (overrideGoal?: string) => {
    const g = (overrideGoal ?? goal).trim();
    if (!g || launching) return;
    if (overrideGoal) setGoal(overrideGoal);
    setLaunching(true);
    setNotice("");
    try {
      const started = await startAutopilotRun({
        goal: g,
        repoPath: repoPath.trim() || undefined,
        costPolicy,
      });
      if (started.run) {
        setActiveRun(started.run);
        setRuns((prev) => [started.run as ForgeRunState, ...prev.filter((r) => r.id !== started.run?.id)]);
      } else if (started.runId) {
        const fetched = await getForgeRun(started.runId, repoPath.trim() || undefined);
        setActiveRun(fetched.run);
      }
      if (started.status === "waiting_approval") {
        setNotice("Autopilot zatrzymał misję przed wykonaniem — sprawdź kartę decyzji.");
      } else if (started.status === "blocked") {
        setNotice("Brak dostępnego darmowego modelu (0 USD). Jarvis nie uruchomił płatnego API.");
      }
      setCenterTab("diff");
      setGoal("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się uruchomić Autopilota.");
    } finally {
      setLaunching(false);
    }
  };

  const handleDecision = async (decision: "approve" | "reject") => {
    if (!activeRun || deciding) return;
    setDeciding(true);
    setNotice("");
    try {
      const res = await decideAutopilotRun({
        runId: activeRun.id,
        decision,
        repoPath: activeRun.repoRoot,
        costPolicy,
      });
      if (res.run) {
        setActiveRun(res.run);
        setRuns((prev) => [res.run as ForgeRunState, ...prev.filter((r) => r.id !== res.run?.id)]);
      } else {
        const fetched = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
        if (fetched) {
          const next = decision === "approve" && !isRunActive(fetched.run.status) && fetched.run.status === "waiting_approval"
            ? { ...fetched.run, status: "queued" as const, phase: "queued", verdict: null, pendingDecision: null }
            : fetched.run;
          setActiveRun(next);
          setRuns((prev) => [next, ...prev.filter((r) => r.id !== next.id)]);
        } else if (decision === "approve") {
          setActiveRun((cur) => (cur ? { ...cur, status: "queued", phase: "queued", verdict: null, pendingDecision: null } : cur));
        }
      }
      setNotice(
        decision === "approve"
          ? "Zatwierdzono — Autopilot wznawia wykonanie zadania."
          : "Odrzucono — zadanie zostało bezpiecznie zablokowane bez zmian w kodzie.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się zapisać decyzji.");
    } finally {
      setDeciding(false);
    }
  };

  const handlePause = async () => {
    if (!activeRun) return;
    try {
      await pauseForgeRun(activeRun.id, activeRun.repoRoot);
      setNotice("Zlecono wstrzymanie — bieżący krok zapisze checkpoint.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się zlecić wstrzymania zadania.");
    }
  };

  const handleCancel = async () => {
    if (!activeRun) return;
    try {
      await cancelForgeRun(activeRun.id, activeRun.repoRoot);
      setNotice("Wysłano sygnał przerwania (Kill-Switch).");
      const updated = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
      if (updated) {
        setActiveRun(updated.run);
        setRuns((prev) => [updated.run, ...prev.filter((r) => r.id !== updated.run.id)]);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się przerwać zadania.");
    }
  };

  const handleResume = async () => {
    if (!activeRun) return;
    setNotice("Wznawiam zadanie od ostatniego checkpointu…");
    try {
      const res = await resumeForgeRun(activeRun.id, activeRun.repoRoot, costPolicy);
      const next = res.run || (await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null))?.run;
      const effective: ForgeRunState = next
        ? (isRunActive(next.status) || next.status === "completed" || next.status === "failed"
          ? next
          : { ...next, status: "queued", phase: "queued", verdict: null, pendingDecision: null, pauseReason: null })
        : { ...activeRun, status: "queued", phase: "queued", verdict: null, pendingDecision: null, pauseReason: null };
      setActiveRun(effective);
      setRuns((prev) => [effective, ...prev.filter((r) => r.id !== effective.id)]);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się wznowić zadania z checkpointu.");
    }
  };

  const handleRollback = async () => {
    if (!activeRun) return;
    try {
      const res = await rollbackForgeRunClient(activeRun.id, activeRun.repoRoot);
      setNotice(`Wycofano zmiany: przywrócono ${res.rollback.restoredCount} plik(ów).`);
      const updated = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
      if (updated) {
        setActiveRun(updated.run);
        setRuns((prev) => [updated.run, ...prev.filter((r) => r.id !== updated.run.id)]);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się wycofać zmian.");
    }
  };

  const activeBusy = isRunActive(activeRun?.status);
  const needsUserDecision = Boolean(
    activeRun && (activeRun.status === "waiting_approval" || activeRun.pendingDecision?.required),
  );
  const passedTestsCount = (activeRun?.testResults || []).filter((t) => t.ok).length;
  const totalTestsCount = (activeRun?.testResults || []).length;
  const attemptsList = activeRun?.attemptHistory || [];
  const verdictLabel = activeRun?.verdict || (
    activeRun?.status === "completed"
      ? "PASS"
      : activeRun?.status === "waiting_approval"
        ? "WAITING_APPROVAL"
        : activeRun?.status === "paused"
          ? "PAUSED"
          : activeRun?.status === "blocked"
            ? "BLOCKED"
            : null
  );

  const selectedFile =
    (activeRun?.modifiedFiles || []).find((f) => f.path === selectedFilePath) ||
    (activeRun?.modifiedFiles || [])[0] ||
    null;

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <input
        type="text"
        aria-label="Katalog repozytorium"
        value={repoPath}
        onChange={(e) => setRepoPath(e.target.value)}
        placeholder="Ścieżka repozytorium…"
        style={{ width: 200, height: 30, fontSize: 12, padding: "0 8px" }}
      />
      <button
        type="button"
        className="ows-tool-btn"
        onClick={() => {
          const next: ForgeCostPolicy = costPolicy === "zero_cost" ? "local_only" : "zero_cost";
          setCostPolicy(next);
          void refreshState(repoPath, next);
        }}
      >
        {costPolicy === "zero_cost" ? "🛡 0 USD (Auto)" : "💻 Tylko Ollama"}
      </button>
      <button type="button" className="ows-tool-btn" onClick={() => void refreshState()}>
        <RefreshCw size={13} /> <span>Odśwież</span>
      </button>
      <span className={`ows-badge ${connected ? "is-ok" : "is-warn"}`}>
        {connected ? `Online · ${readyCount} modeli` : "Offline"}
      </span>
    </div>
  );

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <p className="ows-pane-section-title">
          <FolderGit2 size={12} style={{ verticalAlign: "middle" }} /> Zmienione pliki ({activeRun?.modifiedFiles.length || 0})
        </p>
        {!activeRun || activeRun.modifiedFiles.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak zmodyfikowanych plików w bieżącej misji.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {activeRun.modifiedFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                className={`ows-list-btn${selectedFile?.path === f.path ? " is-selected" : ""}`}
                onClick={() => {
                  setSelectedFilePath(f.path);
                  setCenterTab("diff");
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <FileCode2 size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  {f.path}
                </span>
                <span className={`ows-badge ${f.syntaxOk ? "is-ok" : "is-danger"}`}>
                  {f.syntaxOk ? "OK" : "ERR"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="ows-pane-section-title">
          <History size={12} style={{ verticalAlign: "middle" }} /> Historia misji ({runs.length})
        </p>
        {runs.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak zapisanych przebiegów dla tego repozytorium.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {runs.slice(0, 15).map((r) => (
              <button
                key={r.id}
                type="button"
                className={`ows-list-btn${activeRun?.id === r.id ? " is-selected" : ""}`}
                onClick={() => setActiveRun(r)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.goal}
                </span>
                <span className="ows-badge">{r.progressPct}%</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspektor Agenta i Pamięci</p>

      {activeRun ? (
        <div className="journal-card" style={{ padding: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
            {activeRun.activeRole || "JARVIS Forge"}
          </div>
          <div className="muted" style={{ fontSize: 11.5 }}>
            Model: <code>{activeRun.activeExecutor ? `${activeRun.activeExecutor.provider}/${activeRun.activeExecutor.model}` : "automatyczny"}</code>
          </div>
          <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
            Postęp: {activeRun.progressPct}% ({activeRun.iteration}/{activeRun.maxIterations}) · limit {formatDurationLimit(activeRun.maxDurationMs)}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
            {activeRun.difficulty && (
              <span className="ows-badge">{DIFFICULTY_LABEL[activeRun.difficulty.level] || activeRun.difficulty.level}</span>
            )}
            {activeRun.activeIntelligenceTier && (
              <span className="ows-badge is-accent">{TIER_LABEL[activeRun.activeIntelligenceTier] || activeRun.activeIntelligenceTier}</span>
            )}
            {activeRun.teamComposition && (
              <span className="ows-badge">{TEAM_LABEL[activeRun.teamComposition.teamPattern] || activeRun.teamComposition.teamPattern}</span>
            )}
            {activeRun.worktreePath && <span className="ows-badge is-ok">worktree</span>}
          </div>
          {!activeBusy && activeRun.modifiedFiles.length > 0 && !activeRun.rolledBackAt && (
            <button type="button" className="btn" style={{ marginTop: 8, fontSize: 12 }} onClick={() => void handleRollback()}>
              <RotateCcw size={13} /> Cofnij zmiany ({activeRun.modifiedFiles.length})
            </button>
          )}
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 12 }}>Zleć lub wybierz misję z listy po lewej.</p>
      )}

      <details className="ows-inspector-group" open>
        <summary>Dostawcy i Sprzęt ({providers.length})</summary>
        {hardware && (
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
            {hardware.cpuCores} vCPU · {hardware.totalRamGb} GB RAM ({hardware.freeRamGb} GB wolne) · {hardware.localStrategy}
          </div>
        )}
        <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
          {providers.map((p) => (
            <div key={p.id} style={{ fontSize: 11.5, padding: "4px 6px", border: "1px solid var(--oss-line)", borderRadius: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                <b>{p.label}</b>
                <span className={`ows-badge ${p.status === "ready" ? "is-ok" : "is-warn"}`}>{p.status}</span>
              </div>
              <div className="muted" style={{ fontSize: 11 }}>{p.defaultModel} · {p.costTier}</div>
            </div>
          ))}
        </div>
      </details>

      {memory && (
        <details className="ows-inspector-group">
          <summary>Pamięć lekcji ({memory.lessons.length}) i ADR ({memory.decisions.length})</summary>
          <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
            {memory.lessons.slice(0, 5).map((l) => (
              <div key={l.id} style={{ fontSize: 11.5 }}>
                <b>[{l.id}]</b> {l.fixSummary}
              </div>
            ))}
            {memory.decisions.slice(0, 4).map((d) => (
              <div key={d.id} className="muted" style={{ fontSize: 11 }}>
                📌 {d.title}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );

  const bottomDrawer = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <Terminal size={14} />
          <strong>Wyniki testów ({passedTestsCount}/{totalTestsCount} PASS)</strong>
        </div>
        {!activeRun || activeRun.testResults.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>Brak wyników testów dla wybranego przebiegu.</p>
        ) : (
          <div style={{ display: "grid", gap: 6 }}>
            {activeRun.testResults.map((t, idx) => {
              const key = `${t.command}-${idx}`;
              return (
                <div key={key} className="forge-subcard">
                  <div className="forge-row-between">
                    <span>{t.ok ? "✅" : "❌"} <code>{t.command}</code> <span className="muted">(exit {t.code}, {t.durationMs} ms)</span></span>
                    <button type="button" className="chip" onClick={() => setExpandedTest((p) => ({ ...p, [key]: !p[key] }))}>
                      {expandedTest[key] ? "Ukryj log" : "Pokaż log"}
                    </button>
                  </div>
                  {expandedTest[key] && <pre className="forge-pre">{t.output || "(brak wyjścia)"}</pre>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <strong style={{ display: "block", marginBottom: 6 }}>Dziennik działań agentów ({activeRun?.recentActions.length || 0})</strong>
        {!activeRun || activeRun.recentActions.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>Dziennik pojawi się po starcie wykonania.</p>
        ) : (
          <div className="forge-log">
            {activeRun.recentActions.slice(0, 12).map((a, idx) => (
              <div key={`${a.at}-${idx}`} className="forge-log-row">
                <span className="muted num-tab">{a.at.slice(11, 19)}</span>
                <span className="forge-role-tag">{a.role}</span>
                <span>{a.ok ? "•" : "⚠"} {a.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      ariaLabel="Jarvis Autopilot — autonomiczny wykonawca zadań programistycznych"
      className="panel-xl ows-hosted forge-panel"
      dirty={Boolean(goal.trim())}
      onClose={onClose}
    >
      <WorkspaceLayout
        moduleId="forge"
        title="Jarvis Forge IDE"
        subtitle={activeRun ? `${PHASE_LABEL[activeRun.status] || activeRun.status} · ${activeRun.progressPct}%` : "Autonomiczne środowisko inżynierskie"}
        breadcrumbs={["JARVIS", "Pulpit & Forge", "Jarvis Forge"]}
        saveStatus={goal.trim() ? "dirty" : "saved"}
        leftLabel="Pliki i Historia"
        rightLabel="Agent i Pamięć"
        bottomLabel="Terminal i Testy"
        defaultPanes={{ left: 265, right: 300, bottom: 185 }}
        toolbar={toolbar}
        left={leftPane}
        right={rightPane}
        bottom={bottomDrawer}
        onClose={onClose}
      >
        {!connected && (
          <div className="forge-card forge-warn" style={{ marginBottom: 10 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Lokalny silnik Jarvis Forge nie jest uruchomiony</div>
            <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
              {connError || "Uruchom lokalnego towarzysza (w Electronie startuje automatycznie):"} <code>npm run forge:server</code>
            </div>
            <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={() => void refreshState()}>
              ↻ Połącz ponownie
            </button>
          </div>
        )}

        {/* Pasek polecenia misji */}
        <div className="forge-card forge-hero" style={{ marginBottom: 10 }}>
          <label htmlFor="forge-goal-input" className="forge-hero-label">
            Nowa misja programistyczna (0 USD domyślnie)
          </label>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <textarea
              id="forge-goal-input"
              className="ta forge-goal-ta"
              style={{ flex: "1 1 360px", minHeight: 54 }}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Co mam zbudować, naprawić lub zrefaktoryzować w repozytorium?"
              disabled={launching}
            />
            <button
              type="button"
              className="btn primary"
              style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "8px 18px" }}
              disabled={!connected || launching || !goal.trim()}
              onClick={() => void handleLaunch()}
            >
              <Play size={14} /> {launching ? "Planuję…" : "Uruchom Autopilot"}
            </button>
          </div>
          {!activeRun && (
            <div className="chips" style={{ flexWrap: "wrap", marginTop: 8 }}>
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" className="chip" onClick={() => setGoal(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          )}
        </div>

        {notice && <p className="notice" role="status">ℹ {notice}</p>}

        {activeRun && (
          <div style={{ display: "grid", gap: 10 }}>
            {needsUserDecision && activeRun.pendingDecision && (
              <div className="forge-card forge-decision-card" role="alert" data-testid="autopilot-decision-card">
                <div className="forge-row-between">
                  <div className="forge-kicker" style={{ color: "#f59e0b" }}>⚠ WYMAGANA DECYZJA UŻYTKOWNIKA</div>
                  <span className="forge-badge forge-status-waiting_approval">{activeRun.pendingDecision.kind}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 14.5, marginTop: 4 }}>{activeRun.pendingDecision.title}</div>
                <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 4 }}>{activeRun.pendingDecision.reason}</div>
                <div className="forge-actions-row">
                  {activeRun.status === "waiting_approval" && activeRun.pendingDecision.kind !== "budget_escalation" && (
                    <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} disabled={deciding} onClick={() => void handleDecision("approve")}>
                      {deciding ? "⏳ Przetwarzam…" : "✅ Zatwierdź i wykonaj"}
                    </button>
                  )}
                  {activeRun.status === "waiting_approval" && (
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} disabled={deciding} onClick={() => void handleDecision("reject")}>
                      🛑 Odrzuć operację
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sterowanie bieżącym zadaniem */}
            <div className="forge-card">
              <div className="forge-row-between">
                <div>
                  <div className="forge-kicker">AKTYWNA MISJA</div>
                  <div className="forge-goal-title">{activeRun.goal}</div>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {activeBusy && (
                    <>
                      <button type="button" className="ows-tool-btn" onClick={() => void handlePause()}><Pause size={13} /> Pauza</button>
                      <button type="button" className="ows-tool-btn" onClick={() => void handleCancel()}><Square size={13} /> Przerwij</button>
                    </>
                  )}
                  {!activeBusy && (activeRun.status === "paused" || activeRun.status === "blocked") && (
                    <button type="button" className="ows-tool-btn is-on" onClick={() => void handleResume()}><Play size={13} /> Wznów</button>
                  )}
                  <span className={`forge-badge forge-status-${activeRun.status}`}>{PHASE_LABEL[activeRun.status] || activeRun.status}</span>
                </div>
              </div>
              <div className="forge-progress-wrap" aria-label="Postęp zadania" style={{ marginTop: 8 }}>
                <div className="forge-progress-bar" style={{ width: `${Math.max(4, activeRun.progressPct)}%` }} />
              </div>
            </div>

            {activeRun.finalResult && (
              <div className={`forge-card ${activeRun.status === "completed" ? "forge-ok" : "forge-warn"}`} data-testid="autopilot-verdict-card">
                <div className="forge-row-between">
                  <div className="forge-kicker">WYNIK KOŃCOWY</div>
                  {verdictLabel && <span className={`forge-badge forge-status-${activeRun.status}`}>{verdictLabel}</span>}
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55, marginTop: 4 }}>{activeRun.finalResult}</div>
                {attemptsList.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <button type="button" className="chip" onClick={() => setShowAttempts((v) => !v)}>
                      {showAttempts ? "Ukryj próby" : `Historia prób (${attemptsList.length})`}
                    </button>
                    {showAttempts && (
                      <div className="forge-list" style={{ marginTop: 6 }}>
                        {attemptsList.map((att) => (
                          <div key={`${att.attempt}-${att.at}`} className="forge-list-item">
                            <span>{att.ok ? "✅" : "❌"} Próba #{att.attempt} · {att.strategy} · {att.provider}/{att.model}</span>
                            <span className="muted">{att.testsPassed}/{att.testsTotal}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Zakładki edytora centralnego IDE */}
            <div className="ows-step-bar">
              <button type="button" className={`ows-step-pill${centerTab === "diff" ? " is-active" : ""}`} onClick={() => setCenterTab("diff")}>
                Edytor Diff ({activeRun.modifiedFiles.length})
              </button>
              <button type="button" className={`ows-step-pill${centerTab === "plan" ? " is-active" : ""}`} onClick={() => setCenterTab("plan")}>
                Etapy planu ({activeRun.plan.length})
              </button>
              <button type="button" className={`ows-step-pill${centerTab === "memory" ? " is-active" : ""}`} onClick={() => setCenterTab("memory")}>
                Pamięć i Lekcje ({memory?.lessons.length || 0})
              </button>
            </div>

            {centerTab === "diff" && (
              <div className="forge-card">
                {selectedFile ? (
                  <>
                    <div className="forge-row-between" style={{ marginBottom: 6 }}>
                      <b>{selectedFile.path}</b>
                      <span className="muted">{selectedFile.action} · składnia: {selectedFile.syntaxOk ? "OK ✓" : "BŁĄD ⚠"}</span>
                    </div>
                    <pre className="forge-pre" style={{ maxHeight: "38vh", overflow: "auto" }}>
                      {selectedFile.diff || "(brak zapisanego diffu dla tego pliku)"}
                    </pre>
                  </>
                ) : (
                  <p className="muted" style={{ fontSize: 12.5 }}>
                    Wybierz zmodyfikowany plik z drzewa po lewej lub uruchom nową misję Autopilota.
                  </p>
                )}
              </div>
            )}

            {centerTab === "plan" && (
              <div className="forge-card">
                {activeRun.plan.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12.5 }}>Brak kroków planu.</p>
                ) : (
                  <div className="forge-list">
                    {activeRun.plan.map((s) => (
                      <div key={s.id} className="forge-list-item">
                        <span>{STEP_ICON[s.status] || "○"} <b>{s.id}.</b> {s.title}</span>
                        <span className="muted">{s.role}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {centerTab === "memory" && (
              <div className="forge-card">
                <div className="forge-kicker">DOŚWIADCZENIE REPOZYTORIUM</div>
                {!memory || (memory.lessons.length === 0 && memory.decisions.length === 0) ? (
                  <p className="muted" style={{ fontSize: 12.5 }}>Pamięć wypełni się po ukończonych uruchomieniach.</p>
                ) : (
                  <div className="forge-list">
                    {memory.lessons.map((l) => (
                      <div key={l.id} className="forge-subcard">
                        <b>✅ [{l.id}]</b> {l.fixSummary}
                        <div className="muted" style={{ fontSize: 11.5 }}>{l.errorSummary}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
