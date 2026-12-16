// === R4: Centrum Autonomii — Cele wieloetapowe, Misje w tle i Trwałe Monitory ===
// Pokazuje TRWAŁE cele (goalState/IndexedDB), aktywne misje w tle (missionQueue) oraz
// desktopowe monitory źródeł (goal-service) z jawnymi odznakami prawdy epistemicznej
// (POTWIERDZONE / PRÓBA / SZKIC / WYMAGA ZGODY / BŁĄD) — bez chain-of-thought i bez udawania sukcesu.
// Użytkownik może zlecić nowy cel z panelu, wstrzymać, twardo przerwać (STOP), wznowić lub anulować.
// S9-safe (ES2019, bez lookbehind i \p{...}).

import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Lock,
  Pause,
  Play,
  Plus,
  Radio,
  Square,
  Target,
  Trash2,
} from "lucide-react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { isGoalRunning, requestGoalPause, requestGoalStop, stopAllGoals } from "../lib/goalControl";
import { loadGoalsNewestFirst, resumeAndRunGoal } from "../lib/goalRuntime";
import { handleVoiceOrChatGoalCommand } from "../lib/goalVoiceBridge";
import {
  pauseGoal,
  removeGoal,
  upsertGoal,
  describeGoal,
  type GoalRecord,
  type GoalStatus,
} from "../lib/goalState";
import { outcomeLabel, type ActionOutcome } from "../lib/actionOutcome";
import { missionQueue, type QueuedMission } from "../lib/missionQueue";
import { desktop } from "../lib/desktop";
import { emptyStateSuggestion } from "../lib/simpleFlow";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import AutonomousTasksSection from "./AutonomousTasksSection";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import TaskDagGraph, { type DagGraphNode } from "./workspace/TaskDagGraph";

const STATUS_LABEL: Record<GoalStatus, string> = {
  queued: "w kolejce",
  running: "w toku",
  waiting_consent: "czeka na zgodę",
  waiting_user: "czeka na sprawdzenie",
  paused: "wstrzymany",
  completed: "ukończony",
  failed: "nieudany",
};

const canStop = (s: GoalStatus) =>
  s === "running" || s === "queued" || s === "waiting_consent" || s === "waiting_user";
const canResume = (s: GoalStatus) =>
  s === "paused" || s === "waiting_consent" || s === "waiting_user" || s === "failed";

interface DesktopMonitorSummary {
  id: string;
  title: string;
  state: string;
  lastResult?: string;
  lastCheckAt?: number | null;
  nextCheckAt?: number | null;
}

function epistemicBadge(outcome: ActionOutcome | undefined, requiresConsent?: boolean) {
  const st = outcome?.state || "DRAFT";
  if (st === "CONFIRMED") {
    return {
      text: outcome?.evidence?.manual ? "POTWIERDZONE RĘCZNIE" : "POTWIERDZONE",
      tone: "ok",
    };
  }
  if (st === "FAILED") {
    return { text: "BŁĄD", tone: "danger" };
  }
  if (requiresConsent) {
    return { text: "WYMAGA ZGODY", tone: "warn" };
  }
  if (st === "ATTEMPTED") {
    return { text: "PRÓBA W TOKU", tone: "accent" };
  }
  if (st === "SIMULATED") {
    return { text: "SYMULACJA", tone: "warn" };
  }
  return { text: "SZKIC", tone: "muted" };
}

const QUICK_GOAL_PRESETS = [
  "Zarejestruj priorytet na dziś: przegląd otwartych spraw i odpowiedzi",
  "Zapisz notatkę roboczą: plan działań na najbliższy tydzień",
  "Dodaj do listy zakupów: materiały eksploatacyjne do biura",
];

export default function GoalStatusPanel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const [goals, setGoals] = useState<GoalRecord[]>([]);
  const [missions, setMissions] = useState<QueuedMission[]>(() => missionQueue.list());
  const [desktopMonitors, setDesktopMonitors] = useState<DesktopMonitorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftGoal, setDraftGoal] = usePersistentState("goalStatus", "draftGoal", "");
  const [selectedGoalId, setSelectedGoalId] = usePersistentState("goalStatus", "selectedGoalId", "");
  const [selectedStepId, setSelectedStepId] = useState<string>("");
  const [resumeMsg, setResumeMsg] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDirty("goalStatus", Boolean(draftGoal.trim()));
  }, [draftGoal]);

  const load = () => {
    setLoading(true);
    void loadGoalsNewestFirst()
      .then((g) => {
        setGoals(g);
        setLoading(false);
      })
      .catch(() => {
        setGoals([]);
        setLoading(false);
      });
    const d = desktop();
    if (d?.monitorCommand) {
      void d
        .monitorCommand({ action: "list" })
        .then((res) => {
          if (res?.ok && Array.isArray(res.data?.goals)) {
            setDesktopMonitors(res.data!.goals!);
          }
        })
        .catch(() => {
          /* ignore outside desktop */
        });
    }
  };

  useEffect(() => {
    load();
    const unsub = missionQueue.subscribe((items) => setMissions(items));
    const timer = setInterval(load, 2500);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  const now = () => Date.now();

  const handleCreateGoal = async (rawText?: string) => {
    const clean = (rawText ?? draftGoal).trim();
    if (!clean || creating) return;
    setCreating(true);
    setResumeMsg("");
    try {
      const out = await handleVoiceOrChatGoalCommand(`rozpocznij cel: ${clean}`, {
        now: now(),
        onStatus: (s) => setResumeMsg(s),
      });
      if (out.text) setResumeMsg(out.text);
      if (rawText === undefined) setDraftGoal("");
      load();
    } catch (e) {
      setResumeMsg(e instanceof Error ? e.message : "Nie udało się uruchomić celu.");
    } finally {
      setCreating(false);
    }
  };

  const doPause = async (g: GoalRecord) => {
    if (requestGoalPause(g.id)) {
      setResumeMsg("Pauza zlecona — bieżący krok dokończy się bezpiecznie, kolejne nie ruszą.");
      return;
    }
    await upsertGoal(pauseGoal(g, now()));
    load();
  };

  const doHardStop = async (g: GoalRecord) => {
    requestGoalStop(g.id);
    await upsertGoal(pauseGoal(g, now()));
    setResumeMsg(`Zatrzymano cel „${g.goal}” (STOP).`);
    load();
  };

  const doStopEverything = async () => {
    const stoppedCount = stopAllGoals();
    const d = desktop();
    if (d?.monitorCommand) {
      await d.monitorCommand({ action: "stop_all", trustedUserAction: true }).catch(() => {});
    }
    for (const g of goals) {
      if (canStop(g.status)) {
        await upsertGoal(pauseGoal(g, now()));
      }
    }
    setResumeMsg(
      stoppedCount > 0
        ? `Awaryjny STOP wykonany — zatrzymano ${stoppedCount} aktywny(ch) przebieg(ów).`
        : "Zatrzymano oczekujące cele i monitory.",
    );
    load();
  };

  const doCancel = async (g: GoalRecord) => {
    if (isGoalRunning(g.id)) {
      requestGoalStop(g.id);
    }
    await removeGoal(g.id);
    load();
  };

  const doResume = async (g: GoalRecord) => {
    setBusyId(g.id);
    setResumeMsg("");
    try {
      const { result } = await resumeAndRunGoal(g, {
        now: now(),
        onStatus: (s) => setResumeMsg(s),
      });
      setResumeMsg(result.verdict.summary);
    } catch (e) {
      setResumeMsg(e instanceof Error ? e.message : "Błąd wznowienia celu.");
    } finally {
      setBusyId(null);
      load();
    }
  };

  const empty = emptyStateSuggestion("leads");
  const activeGoalsCount = goals.filter((g) => canStop(g.status)).length;
  const confirmedStepsTotal = goals.reduce((acc, g) => {
    const steps = g.plan.steps || [];
    return acc + steps.filter((s) => g.results[s.id]?.state === "CONFIRMED").length;
  }, 0);
  const runningMissionsCount = missions.filter(
    (m) => m.status === "running" || m.status === "queued",
  ).length;

  const selectedGoal = goals.find((g) => g.id === selectedGoalId) || goals[0] || null;
  const dagNodes: DagGraphNode[] = selectedGoal
    ? (selectedGoal.plan.steps || []).map((step, idx, arr) => ({
        id: step.id,
        title: step.intent,
        status: selectedGoal.results[step.id]?.state || "DRAFT",
        role: `Krok ${idx + 1}`,
        deps: idx > 0 ? [arr[idx - 1].id] : [],
        evidence: selectedGoal.results[step.id]?.evidence?.message,
      }))
    : [];
  const inspectedDagNode = dagNodes.find((n) => n.id === selectedStepId) || dagNodes[0] || null;

  const leftGoalsPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Trwałe cele ({goals.length})</p>
      {goals.length === 0 ? (
        <p className="muted" style={{ fontSize: 12 }}>Brak celów. Wpisz nowy cel w centrum.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {goals.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`ows-list-btn${selectedGoal?.id === g.id ? " is-selected" : ""}`}
              onClick={() => {
                setSelectedGoalId(g.id);
                setSelectedStepId("");
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.goal}</span>
              <span className="ows-badge">{STATUS_LABEL[g.status]}</span>
            </button>
          ))}
        </div>
      )}
      {missions.length > 0 && (
        <div>
          <p className="ows-pane-section-title" style={{ marginTop: 8 }}>Kolejka misji ({missions.length})</p>
          {missions.map((m) => (
            <div key={m.id} className="muted" style={{ fontSize: 11.5, padding: "4px 0" }}>
              • {m.title} ({m.status})
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide ows-hosted" role="dialog" aria-modal="true" aria-label="Cele prowadzone przez JARVIS" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2 style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Target size={18} strokeWidth={2} />
              <span>Centrum Autonomii — Cele i Misje</span>
            </h2>
            <button
              type="button"
              className="panel-close"
              onClick={onClose}
              aria-label="Zamknij"
              title="Zamknij (Esc)"
            >
              ×
            </button>
          </div>
        </div>

        <div className="panel-body">
          <WorkspaceLayout
            moduleId="goalStatus"
            title="Centrum Autonomii · Task Center"
            subtitle="Trwałe cele, graf zależności DAG, dowody wykonania i zadania P4"
            breadcrumbs={["JARVIS", "Autonomia", "Task Center"]}
            saveStatus={draftGoal.trim() ? "dirty" : "saved"}
            leftLabel="Cele i Kolejka"
            rightLabel="Zadania Live P4"
            defaultPanes={{ left: 260, right: 340, bottom: 160 }}
            left={leftGoalsPane}
            right={<AutonomousTasksSection />}
            onClose={onClose}
          >
          <div className="autonomy-kpi-row">
            <div className="autonomy-kpi-card">
              <span className="autonomy-kpi-val">{activeGoalsCount}</span>
              <span className="autonomy-kpi-lbl">Aktywne cele</span>
            </div>
            <div className="autonomy-kpi-card">
              <span className="autonomy-kpi-val">{confirmedStepsTotal}</span>
              <span className="autonomy-kpi-lbl">Potwierdzone kroki</span>
            </div>
            <div className="autonomy-kpi-card">
              <span className="autonomy-kpi-val">{missions.length}</span>
              <span className="autonomy-kpi-lbl">Misje w tle</span>
            </div>
            {desktop() && (
              <div className="autonomy-kpi-card">
                <span className="autonomy-kpi-val">{desktopMonitors.length}</span>
                <span className="autonomy-kpi-lbl">Monitory Desktop</span>
              </div>
            )}
          </div>

          <div className="autonomy-composer-box">
            <div className="autonomy-composer-head">
              <strong>Zleć nowy trwały cel</strong>
              {(activeGoalsCount > 0 || runningMissionsCount > 0) && (
                <button
                  type="button"
                  className="btn danger-soft"
                  style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 12, minHeight: 44 }}
                  onClick={() => void doStopEverything()}
                >
                  <Square size={13} /> STOP wszystko
                </button>
              )}
            </div>
            <form
              className="autonomy-composer-row"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateGoal();
              }}
            >
              <input
                type="text"
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                placeholder="Opisz cel do przeprowadzenia krok po kroku…"
                aria-label="Treść nowego celu autonomicznego"
              />
              <button
                type="submit"
                className="btn primary"
                disabled={!draftGoal.trim() || creating}
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "0 16px" }}
              >
                <Plus size={15} /> {creating ? "Planuję…" : "Zleć cel"}
              </button>
            </form>
            <div className="autonomy-presets-row">
              {QUICK_GOAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="autonomy-preset-chip"
                  disabled={creating}
                  onClick={() => void handleCreateGoal(preset)}
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>

          {resumeMsg && (
            <div className="autonomy-status-banner" role="status">
              <Activity size={15} />
              <span>{resumeMsg}</span>
            </div>
          )}

          <p className="muted" style={{ marginTop: 4, marginBottom: 12, fontSize: 12.5 }}>
            Trwałe cele przeżywają zamknięcie aplikacji. Każdy krok ma jawny status dowodowy —
            JARVIS oznacza wynik jako <b>POTWIERDZONE</b> wyłącznie po twardym potwierdzeniu narzędzia.
          </p>

          {selectedGoal && (
            <section aria-label="Graf zależności DAG i dowody celu" style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>Graf zależności (DAG): {selectedGoal.goal}</strong>
                <span className="ows-badge is-accent">{STATUS_LABEL[selectedGoal.status]}</span>
              </div>
              <TaskDagGraph
                nodes={dagNodes}
                selectedId={inspectedDagNode?.id || null}
                onSelect={setSelectedStepId}
              />
              {inspectedDagNode && (
                <div className="journal-card" style={{ marginTop: 8, padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 12.5 }}>
                      Szczegóły kroku: {inspectedDagNode.title}
                    </strong>
                    <span className="ows-badge">{inspectedDagNode.status}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    {inspectedDagNode.evidence || "Brak jeszcze zarejestrowanego dowodu wykonania (evidence) dla tego kroku."}
                  </div>
                </div>
              )}
            </section>
          )}

          {loading && <p className="muted" style={{ fontSize: 12 }}>Wczytuję stan autonomii…</p>}

          {!loading && goals.length === 0 && (
            <div
              className="row"
              style={{
                borderLeft: "3px solid var(--accent)",
                paddingLeft: 12,
                flexDirection: "column",
                alignItems: "flex-start",
                gap: 6,
                marginBottom: 14,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 500 }}>
                Brak aktywnych celów wieloetapowych. Wpisz cel powyżej lub kliknij jeden z gotowych szablonów.
              </span>
              <span className="muted" style={{ fontSize: 12 }}>Sugerowane: {empty.action}</span>
            </div>
          )}

          {goals.map((g) => {
            const steps = g.plan.steps || [];
            const done = steps.filter((s) => g.results[s.id]?.state === "CONFIRMED").length;
            const pct = steps.length > 0 ? Math.round((done / steps.length) * 100) : 0;
            const pending = steps.filter((s) => {
              const st = g.results[s.id]?.state;
              return st === "DRAFT" || (s.requiresConsent && st !== "CONFIRMED");
            });
            const lastConfirmed = [...steps]
              .reverse()
              .find((s) => g.results[s.id]?.state === "CONFIRMED");

            return (
              <div key={g.id} className="autonomy-goal-card">
                <div className="autonomy-goal-top">
                  <div style={{ minWidth: 0 }}>
                    <strong className="autonomy-goal-title">{g.goal}</strong>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {describeGoal(g)} · {done}/{steps.length} kroków ({pct}%)
                    </div>
                  </div>
                  <span className={`autonomy-status-pill status-${g.status}`}>
                    {STATUS_LABEL[g.status]}
                  </span>
                </div>

                <div className="autonomy-progress-track" aria-hidden="true">
                  <div className="autonomy-progress-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="autonomy-steps-list">
                  {steps.map((s) => {
                    const out = g.results[s.id];
                    const badge = epistemicBadge(out, s.requiresConsent);
                    return (
                      <div key={s.id} className="autonomy-step-row">
                        <span className="autonomy-step-ico">
                          {out?.state === "CONFIRMED" ? (
                            <CheckCircle2 size={14} />
                          ) : out?.state === "FAILED" ? (
                            <AlertTriangle size={14} />
                          ) : s.requiresConsent ? (
                            <Lock size={14} />
                          ) : (
                            <Clock size={14} />
                          )}
                        </span>
                        <span className="autonomy-step-intent">{s.intent}</span>
                        <span className={`epistemic-badge tone-${badge.tone}`}>{badge.text}</span>
                      </div>
                    );
                  })}
                </div>

                {pending.length > 0 && (
                  <div style={{ fontSize: 12, color: "var(--gold, #d9a400)" }}>
                    Oczekuje na wykonanie / zgodę: {pending.map((s) => s.intent).join(", ")}
                  </div>
                )}
                {lastConfirmed && (
                  <div style={{ fontSize: 12, color: "var(--emerald, #10b981)" }}>
                    Ostatni potwierdzony checkpoint: {lastConfirmed.intent}
                  </div>
                )}

                {expanded[g.id] && (
                  <section
                    aria-label="Wyniki zadania"
                    style={{
                      padding: 10,
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      background: "var(--surface-2)",
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>Dziennik dowodów wykonania</strong>
                    {steps.filter((step) => g.results[step.id]).length === 0 && (
                      <p className="muted" style={{ fontSize: 12, margin: "6px 0 0" }}>
                        Brak zapisanych dowodów.
                      </p>
                    )}
                    {steps
                      .filter((step) => g.results[step.id])
                      .map((step) => {
                        const result = g.results[step.id];
                        return (
                          <div key={step.id} style={{ marginTop: 6, fontSize: 12 }}>
                            <b>{step.intent}</b> · {outcomeLabel(result)}
                            {result.evidence?.message && <div>{result.evidence.message}</div>}
                            {result.evidence?.source && (
                              <div className="muted">Źródło dowodu: {result.evidence.source}</div>
                            )}
                          </div>
                        );
                      })}
                  </section>
                )}

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 12, minHeight: 44 }}
                    aria-expanded={!!expanded[g.id]}
                    onClick={() => setExpanded((prev) => ({ ...prev, [g.id]: !prev[g.id] }))}
                  >
                    {expanded[g.id] ? <ChevronUp size={14} /> : <ChevronDown size={14} />}{" "}
                    {expanded[g.id] ? "Ukryj dowody" : "Dowody i log"}
                  </button>
                  {canStop(g.status) && (
                    <>
                      <button
                        type="button"
                        className="btn"
                        style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 12, minHeight: 44 }}
                        onClick={() => void doPause(g)}
                      >
                        <Pause size={14} /> Pauza
                      </button>
                      <button
                        type="button"
                        className="btn danger-soft"
                        style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 12, minHeight: 44 }}
                        onClick={() => void doHardStop(g)}
                      >
                        <Square size={13} /> STOP
                      </button>
                    </>
                  )}
                  {canResume(g.status) && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "6px 14px", fontSize: 12, minHeight: 44 }}
                      disabled={busyId === g.id}
                      onClick={() => void doResume(g)}
                    >
                      <Play size={14} /> {busyId === g.id ? "Wznawiam…" : "Wznów i dokończ"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, padding: "6px 12px", fontSize: 12, minHeight: 44 }}
                    disabled={busyId === g.id}
                    onClick={() => void doCancel(g)}
                  >
                    <Trash2 size={14} /> Usuń
                  </button>
                </div>
              </div>
            );
          })}

          {missions.length > 0 && (
            <section className="autonomy-sub-section" aria-label="Misje w tle">
              <div className="autonomy-sub-head">
                <Cpu size={15} />
                <strong>Kolejka misji w tle ({missions.length})</strong>
              </div>
              {missions.map((m) => (
                <div key={m.id} className="autonomy-mission-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{m.title}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      {m.kind.toUpperCase()} ·{" "}
                      {m.status === "done"
                        ? "ukończono"
                        : m.status === "error"
                          ? `błąd: ${m.error || "przerwano"}`
                          : "pracuje w tle"}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "6px 10px", fontSize: 12 }}
                    onClick={() => missionQueue.dismiss(m.id)}
                  >
                    Ukryj
                  </button>
                </div>
              ))}
            </section>
          )}

          {desktopMonitors.length > 0 && (
            <section className="autonomy-sub-section" aria-label="Trwałe monitory źródeł">
              <div className="autonomy-sub-head">
                <Radio size={15} />
                <strong>Trwałe monitory Desktop ({desktopMonitors.length})</strong>
              </div>
              {desktopMonitors.map((m) => (
                <div key={m.id} className="autonomy-mission-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{m.title}</div>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      Stan: {m.state} · Ostatni wynik: {m.lastResult || "brak"}
                    </div>
                  </div>
                </div>
              ))}
            </section>
          )}
          </WorkspaceLayout>
        </div>
      </div>
    </div>
  );
}
