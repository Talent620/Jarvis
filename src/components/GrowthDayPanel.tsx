// === Panel „Puls Dnia · Command Center" — co dziś najbardziej ruszy biznes i stan systemu ===
// Wykorzystuje WorkspaceLayout: priorytety dnia + bloker + OODA w centrum,
// żywa telemetria sesji/zadań/GPU/pamięci/audytu po prawej. S9/ES2019 safe.

import { useMemo, useState } from "react";
import { useStore } from "../hooks/useStore";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { loadJson, saveJson } from "../lib/lsJson";
import {
  planDailyGrowth,
  actionToPlan,
  recordDecision,
  DEFAULT_ORCH_WEIGHTS,
  type GrowthAction,
  type OrchestratorWeights,
} from "../lib/growthOrchestrator";
import { emptyStateSuggestion } from "../lib/simpleFlow";
import { startAndRunGoal, loadGoalsNewestFirst } from "../lib/goalRuntime";
import { dayInsights, statusView, recordTrace, learnedProcedure } from "../lib/cognitiveRuntime";
import type { ExecutionTrace } from "../lib/workflowLearning";
import CognitiveStatus from "./CognitiveStatus";
import type { CognitiveStatusView } from "../lib/cognitiveStatus";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { getConversationSession } from "../lib/conversationSession";
import { listAutonomousTasks, isTaskActiveStatus } from "../lib/autonomousTasks";
import { getGatewayAudit } from "../lib/capabilityGateway";
import { getCloudGpuWakePolicy } from "../lib/modalControl";
import { getColabStatus } from "../lib/colabConnect";
import { useEffect } from "react";

const WEIGHTS_KEY = "jarvis.growthDay.weights.v1";
const TRACES_KEY = "jarvis.workflow.traces.v1";
const riskLabel: Record<GrowthAction["risk"], string> = { low: "niskie", medium: "średnie", high: "wysokie" };

export default function GrowthDayPanel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const { data } = useStore();
  const [weights, setWeights] = useState<OrchestratorWeights>(() => loadJson<OrchestratorWeights>(WEIGHTS_KEY, DEFAULT_ORCH_WEIGHTS));
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [results, setResults] = useState<Record<string, { icon: string; text: string }>>({});
  const [cogView, setCogView] = useState<CognitiveStatusView | null>(null);
  const [procNote, setProcNote] = useState("");
  const [goalsCount, setGoalsCount] = useState(0);

  useEffect(() => {
    void loadGoalsNewestFirst().then((g) => setGoalsCount(g.length)).catch(() => {});
  }, []);

  const actions = useMemo(
    () => planDailyGrowth({ leads: data.leads, finance: data.financeProjects, now: Date.now(), weights }).filter((a) => !dismissed.has(a.id)),
    [data.leads, data.financeProjects, weights, dismissed],
  );

  const insights = useMemo(
    () => dayInsights({ leads: data.leads, finance: data.financeProjects }, Date.now()),
    [data.leads, data.financeProjects],
  );

  const persistWeights = (w: OrchestratorWeights) => {
    setWeights(w);
    saveJson(WEIGHTS_KEY, w);
  };

  const doAction = async (a: GrowthAction) => {
    setBusyId(a.id);
    setStatus(`${a.title} — startuję…`);
    setResults((r) => ({ ...r, [a.id]: { icon: "⏳", text: "w toku…" } }));
    try {
      const now = Date.now();
      const { record, result: run } = await startAndRunGoal({
        goal: a.title,
        plan: actionToPlan(a),
        correlationId: `${a.id}:${now}`,
        now,
        onStatus: (s) => setStatus(s),
      });
      const v = run.verdict;
      const icon = v.canClaimSuccess ? "✅" : v.state === "attempted" ? "⏳" : v.state === "blocked" ? "⏸" : v.state === "failed" ? "❌" : "✍";
      setResults((r) => ({ ...r, [a.id]: { icon, text: v.summary } }));
      setCogView(statusView({ goal: record, run, confidence: run.verdict.canClaimSuccess ? 0.9 : 0.5 }));
      const tools = run.steps.map((s) => s.tool || "").filter(Boolean);
      const traces = recordTrace(loadJson<ExecutionTrace[]>(TRACES_KEY, []), tools, { id: `${a.id}:${now}`, now });
      saveJson(TRACES_KEY, traces);
      const proc = learnedProcedure(traces);
      if (proc) setProcNote(`🔁 Wykryto powtarzalną procedurę: ${proc.tools.join(" → ")} (${proc.count}×) — mogę ją zapamiętać jako gotowy przepis.`);
      persistWeights(recordDecision(weights, a.kind, true));
    } catch (e) {
      setResults((r) => ({ ...r, [a.id]: { icon: "❌", text: e instanceof Error ? e.message : "błąd wykonania" } }));
    } finally {
      setBusyId(null);
      setStatus("");
    }
  };

  const dismiss = (a: GrowthAction, hard: boolean) => {
    setDismissed((d) => new Set(d).add(a.id));
    if (hard) persistWeights(recordDecision(weights, a.kind, false));
  };

  const empty = emptyStateSuggestion("leads");
  const liveSession = getConversationSession();
  const autoTasks = listAutonomousTasks();
  const activeAutoTasks = autoTasks.filter((t) => isTaskActiveStatus(t.status)).length;
  const auditEntries = getGatewayAudit();
  const blockedApprovals = auditEntries.filter((e) => e.status === "APPROVAL_REQUIRED").length;
  const gpuPolicy = getCloudGpuWakePolicy();
  const colabStatus = getColabStatus();

  const perfMem = typeof performance !== "undefined"
    ? (performance as unknown as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } }).memory
    : undefined;
  const heapMb = perfMem?.usedJSHeapSize ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : null;

  const rightTelemetryPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Telemetria i Środowisko</p>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>🎙 Rozmowa LiveDock</div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
          <span>Tryb: {liveSession.mode}</span>
          <span className={`ows-badge ${liveSession.active ? "is-ok" : ""}`}>
            {liveSession.active ? liveSession.phase : "gotowy"}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
          Silnik: {liveSession.modelLabel || liveSession.engine || "czat"} · pozycja {liveSession.dockPosition}
        </div>
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>⚡ Zadania i Autonomia</div>
        <div className="muted" style={{ fontSize: 12 }}>
          Trwałe cele: <b>{goalsCount}</b> · Zadania P4: <b>{activeAutoTasks}</b> aktywnych / {autoTasks.length}
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          Oczekujące zgody RiskGuard: <b>{blockedApprovals}</b>
        </div>
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>🖥 Sprzęt, GPU i Pamięć</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
          <span className={`ows-badge ${gpuPolicy === "manual" ? "is-accent" : "is-warn"}`}>
            {gpuPolicy === "manual" ? "GPU MANUAL" : `GPU: ${gpuPolicy.toUpperCase()}`}
          </span>
          <span className={`ows-badge ${colabStatus.state === "online" ? "is-ok" : ""}`}>
            Colab: {colabStatus.state === "online" ? "online" : colabStatus.configured ? "standby" : "nieaktywny"}
          </span>
        </div>
        <div className="muted" style={{ fontSize: 11.5 }}>
          {heapMb !== null ? `JS Heap: ${heapMb} MB` : "Pamięć: zoptymalizowana (lazy mount)"} · OpenTasks: {(data.tasks || []).filter((t) => !t.done).length}
        </div>
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>🛡 Ostatnie wpisy audytu ({auditEntries.length})</div>
        {auditEntries.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5, margin: 0 }}>Brak zdarzeń w bieżącej sesji.</p>
        ) : (
          auditEntries.slice(0, 5).map((e) => (
            <div key={e.id} className="muted" style={{ fontSize: 11, padding: "2px 0" }}>
              • <code>{e.actionId}</code> · {e.status} ({e.origin})
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide ows-hosted" role="dialog" aria-modal="true" aria-label="Plan dnia" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>📅 Plan dnia — co dziś ruszy biznes</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="growthDay"
            title="Overview · Puls Dnia"
            subtitle="Priorytety przychodu, aktywna sesja, agenci i stan sprzętu"
            breadcrumbs={["JARVIS", "Overview", "Puls Dnia"]}
            leftLabel="Kontekst biznesowy"
            rightLabel="Telemetria systemu"
            defaultPanes={{ left: 240, right: 320, bottom: 160 }}
            right={rightTelemetryPane}
            onClose={onClose}
          >
            <div className="ows-kpi-strip">
              <div className="ows-kpi-box">
                <div className="ows-kpi-box-label">Otwarte zadania</div>
                <div className="ows-kpi-box-val">{(data.tasks || []).filter((t) => !t.done).length}</div>
              </div>
              <div className="ows-kpi-box">
                <div className="ows-kpi-box-label">Leady CRM</div>
                <div className="ows-kpi-box-val">{(data.leads || []).length}</div>
              </div>
              <div className="ows-kpi-box">
                <div className="ows-kpi-box-label">Projekty finansowe</div>
                <div className="ows-kpi-box-val">{(data.financeProjects || []).length}</div>
              </div>
              <div className="ows-kpi-box">
                <div className="ows-kpi-box-label">Priorytety dnia</div>
                <div className="ows-kpi-box-val">{actions.length}</div>
              </div>
            </div>

            {status && <p className="muted" style={{ fontSize: 12 }}>⏳ {status}</p>}

            <div className="row" style={{ borderLeft: "3px solid var(--gold, #d9a400)", paddingLeft: 10, marginBottom: 8 }}>
              <span style={{ fontSize: 13 }}>🔎 Bloker przychodu: <b>{insights.blocker.blocker}</b> — {insights.blocker.reason}</span>
            </div>

            {insights.suggestion && (
              <div className="row" style={{ borderLeft: "3px solid var(--oss-accent)", paddingLeft: 10, marginBottom: 10, flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                <span style={{ fontSize: 13 }}>🧭 {insights.suggestion.what}</span>
                <span className="muted" style={{ fontSize: 11 }}>{insights.suggestion.whyNow} · pewność {Math.round(insights.suggestion.confidence * 100)}%</span>
              </div>
            )}

            {cogView && <CognitiveStatus view={cogView} />}
            {procNote && <p style={{ fontSize: 12, color: "var(--oss-accent)" }}>{procNote}</p>}

            {actions.length === 0 && (
              <div className="row" style={{ borderLeft: "3px solid var(--oss-accent)", paddingLeft: 10, flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
                <span style={{ fontSize: 14 }}>{empty.message}</span>
                <span className="muted" style={{ fontSize: 12 }}>Sugerowane: {empty.action}</span>
              </div>
            )}

            {actions.map((a) => {
              const res = results[a.id];
              return (
                <div key={a.id} className="journal-card" style={{ padding: 12, marginBottom: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>{a.title}</strong>
                    {a.requiredPermission === "consent" && (
                      <span className="ows-badge is-warn">🔒 wymaga zgody</span>
                    )}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Efekt: {a.expectedEffect} · Koszt: {a.cost} · Ryzyko: {riskLabel[a.risk]}
                  </div>
                  {a.evidence.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {a.evidence.map((ev, i) => (
                        <span key={i} className="chip" style={{ fontSize: 11 }}>{ev}</span>
                      ))}
                    </div>
                  )}
                  {res && <div style={{ fontSize: 13, marginTop: 2 }}>{res.icon} {res.text}</div>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                    <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0, padding: "8px 14px", minHeight: 40 }} disabled={busyId === a.id} onClick={() => void doAction(a)}>
                      {busyId === a.id ? "…" : "Zrób"}
                    </button>
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 12px", minHeight: 40 }} disabled={busyId === a.id} onClick={() => dismiss(a, false)}>
                      Później
                    </button>
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 12px", minHeight: 40 }} disabled={busyId === a.id} onClick={() => dismiss(a, true)}>
                      Nie proponuj
                    </button>
                  </div>
                </div>
              );
            })}
          </WorkspaceLayout>
        </div>
      </div>
    </div>
  );
}
