import { useEffect, useMemo, useState } from "react";
import { Bot, Play, Square } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import TaskDagGraph, { type DagGraphNode } from "./workspace/TaskDagGraph";
import {
  AGENT_ROLES,
  ALL_AGENT_ROLE_IDS,
  cancelAgentTeamRun,
  executeAgentTeamDag,
  listAgentTeamRuns,
  planAgentTeamDag,
  subscribeAgentTeamRuns,
  type AgentRoleId,
  type AgentTeamRun,
} from "../lib/agentTeams";
import { DEFAULT_AGENT_BUDGET, estimateTeamPlanCost } from "../lib/costGuard";
import { selectModelForProfile } from "../lib/modelHub";
import { setDirty, usePersistentState } from "../lib/workspaceState";

export default function AgentWorkspace({ onClose }: { onClose: () => void }) {
  const [goal, setGoal] = usePersistentState("agentWorkspace", "goal", "");
  const [maxParallel, setMaxParallel] = usePersistentState<number>("agentWorkspace", "maxParallel", DEFAULT_AGENT_BUDGET.maxParallelAgents);
  const [runs, setRuns] = useState<AgentTeamRun[]>(() => listAgentTeamRuns());
  const [selectedRunId, setSelectedRunId] = useState<string>(() => listAgentTeamRuns()[0]?.id || "");
  const [selectedRole, setSelectedRole] = useState<AgentRoleId>("JARVIS_CORE");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDirty("agentWorkspace", Boolean(goal.trim()));
  }, [goal]);

  useEffect(() => {
    return subscribeAgentTeamRuns((next) => {
      setRuns(next);
      if (next.length > 0 && !selectedRunId) setSelectedRunId(next[0].id);
    });
  }, [selectedRunId]);

  const activeRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) || runs[0] || null,
    [runs, selectedRunId],
  );

  const previewNodes = useMemo(() => {
    if (!goal.trim()) return [];
    return planAgentTeamDag(goal);
  }, [goal]);

  const previewEstimate = useMemo(() => {
    if (previewNodes.length === 0) return null;
    return estimateTeamPlanCost(
      previewNodes.map((n) => ({ profile: AGENT_ROLES[n.role].profile })),
      { ...DEFAULT_AGENT_BUDGET, maxParallelAgents: maxParallel },
    );
  }, [previewNodes, maxParallel]);

  const launchTeam = async () => {
    const clean = goal.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const res = await executeAgentTeamDag(clean, {
        limits: { maxParallelAgents: maxParallel },
      });
      setSelectedRunId(res.id);
      setSelectedNodeId("");
      setGoal("");
    } finally {
      setBusy(false);
    }
  };

  const dagNodes: DagGraphNode[] = useMemo(() => {
    const src = activeRun ? activeRun.nodes : previewNodes;
    return src.map((n) => ({
      id: n.id,
      title: n.title,
      status: n.status,
      role: AGENT_ROLES[n.role].namePl,
      deps: n.deps,
      evidence: n.evidence,
      error: n.error,
    }));
  }, [activeRun, previewNodes]);

  const selectedNode = activeRun?.nodes.find((n) => n.id === selectedNodeId) || activeRun?.nodes[0] || null;
  const inspectedRoleSpec = AGENT_ROLES[selectedNode ? selectedNode.role : selectedRole];
  const inspectedModel = selectModelForProfile(inspectedRoleSpec.profile);

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <p className="ows-pane-section-title">Zespół 10 Ról ({ALL_AGENT_ROLE_IDS.length})</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {ALL_AGENT_ROLE_IDS.map((rid) => {
            const spec = AGENT_ROLES[rid];
            const working = activeRun?.nodes.some((n) => n.role === rid && n.status === "RUNNING");
            return (
              <button
                key={rid}
                type="button"
                className={`ows-list-btn${inspectedRoleSpec.id === rid ? " is-selected" : ""}`}
                onClick={() => {
                  setSelectedRole(rid);
                  setSelectedNodeId("");
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <Bot size={12} style={{ verticalAlign: "middle", marginRight: 5 }} />
                  {spec.namePl}
                </span>
                <span className={`ows-badge ${working ? "is-accent" : ""}`} style={{ flexShrink: 0, whiteSpace: "nowrap" }}>
                  {working ? "PRACA" : spec.profile}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="ows-pane-section-title">Uruchomienia DAG ({runs.length})</p>
        {runs.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak zapisanych przebiegów zespołu.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {runs.slice(0, 12).map((r) => (
              <button
                key={r.id}
                type="button"
                className={`ows-list-btn${activeRun?.id === r.id ? " is-selected" : ""}`}
                onClick={() => setSelectedRunId(r.id)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.goal}</span>
                <span className={`ows-badge ${r.status === "COMPLETED" ? "is-ok" : r.status === "FAILED" ? "is-danger" : "is-accent"}`}>
                  {r.status}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspektor Agenta &amp; Węzła</p>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>{inspectedRoleSpec.namePl}</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
          <span className="ows-badge is-accent">Profil: {inspectedRoleSpec.profile}</span>
          <span className="ows-badge">{inspectedModel.provider}/{inspectedModel.model}</span>
          {inspectedModel.gpuWakeBlocked && <span className="ows-badge is-warn">GPU MANUAL</span>}
        </div>
        <p className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>{inspectedRoleSpec.systemPrompt}</p>
        <div style={{ fontSize: 11.5, marginTop: 4 }}>
          <b>Kontrakt wyjścia:</b> {inspectedRoleSpec.outputContract}
        </div>
        <div style={{ fontSize: 11, marginTop: 6 }}>
          <b>Narzędzia:</b> {inspectedRoleSpec.allowedTools.join(", ") || "orchestration"}
        </div>
      </div>

      {selectedNode && (
        <div className="journal-card" style={{ padding: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <b style={{ fontSize: 12 }}>Węzeł: {selectedNode.title}</b>
            <span className="ows-badge">{selectedNode.status}</span>
          </div>
          <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
            Próby: {selectedNode.attempts} · Tokeny: {selectedNode.tokensUsed}
          </div>
          {selectedNode.evidence && (
            <div style={{ fontSize: 11.5, marginTop: 6 }}>
              <b>Dowód (evidence):</b> <code>{selectedNode.evidence}</code>
            </div>
          )}
          {selectedNode.verificationProof && (
            <div style={{ fontSize: 11.5, marginTop: 6 }}>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                <span className={`ows-badge ${selectedNode.verificationProof.verified ? "is-ok" : "is-danger"}`}>
                  {selectedNode.verificationProof.verified ? "ZWERYFIKOWANO" : "ODRZUCONO"}
                </span>
                <span className="ows-badge">{selectedNode.verificationProof.executionOrigin}</span>
                {selectedNode.verificationProof.repairAttempts > 0 && (
                  <span className="ows-badge is-warn">Naprawy: {selectedNode.verificationProof.repairAttempts}</span>
                )}
              </div>
              <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>
                {selectedNode.verificationProof.evidenceSummary}
              </div>
            </div>
          )}
          {selectedNode.error && (
            <div style={{ fontSize: 11.5, marginTop: 6, color: "var(--oss-danger)" }}>
              <b>Błąd:</b> {selectedNode.error}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <label style={{ fontSize: 11.5, display: "flex", alignItems: "center", gap: 4 }}>
        Równoległość
        <select value={maxParallel} onChange={(e) => setMaxParallel(Number(e.target.value))} style={{ height: 28, fontSize: 11.5 }}>
          <option value={1}>1 agent</option>
          <option value={2}>2 agentów</option>
          <option value={3}>3 agentów (opt. 8GB RAM)</option>
        </select>
      </label>
      {activeRun?.status === "RUNNING" && (
        <button type="button" className="ows-tool-btn" onClick={() => cancelAgentTeamRun(activeRun.id)}>
          <Square size={13} /> Anuluj DAG
        </button>
      )}
    </div>
  );

  return (
    <Modal
      ariaLabel="Agent Workspace — Zespół Agentów JARVIS"
      className="panel-xl ows-hosted"
      dirty={Boolean(goal.trim())}
      onClose={onClose}
    >
      <WorkspaceLayout
        moduleId="agentWorkspace"
        title="Agent Workspace · Zespół DAG"
        subtitle="10 wyspecjalizowanych ról, Cost Guard i protokół kopert A2A"
        breadcrumbs={["JARVIS", "Agenci", "Agent Workspace"]}
        saveStatus={goal.trim() ? "dirty" : "saved"}
        leftLabel="Role i Przebiegi"
        rightLabel="Inspektor Agenta"
        defaultPanes={{ left: 270, right: 320, bottom: 160 }}
        toolbar={toolbar}
        left={leftPane}
        right={rightPane}
        onClose={onClose}
      >
        <div className="journal-card" style={{ padding: 12, marginBottom: 10 }}>
          <label htmlFor="agent-team-goal" style={{ fontSize: 12, fontWeight: 700, display: "block", marginBottom: 6 }}>
            Zleć cel wieloagentowy (DAG + szacowanie kosztu Cost Guard)
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              id="agent-team-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Np. Zbadaj MOSFET PWM 12V, sprawdź ceny i zweryfikuj bezpieczeństwo…"
              style={{ flex: "1 1 320px" }}
              onKeyDown={(e) => { if (e.key === "Enter") void launchTeam(); }}
            />
            <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} disabled={busy || !goal.trim()} onClick={() => void launchTeam()}>
              <Play size={14} /> {busy ? "Uruchamiam zespół…" : "Uruchom DAG"}
            </button>
          </div>
          {previewEstimate && (
            <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
              Cost Guard przed startem ({previewEstimate.nodeCount} węzłów): <b>{previewEstimate.summary}</b>
            </div>
          )}
        </div>

        <section aria-label="Graf zależności zespołu agentów" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <strong style={{ fontSize: 13 }}>
              {activeRun ? `Przebieg: ${activeRun.goal}` : previewNodes.length > 0 ? "Podgląd planu DAG (przed uruchomieniem)" : "Graf zależności DAG"}
            </strong>
            {activeRun && (
              <span className={`ows-badge ${activeRun.status === "COMPLETED" ? "is-ok" : activeRun.status === "FAILED" ? "is-danger" : "is-accent"}`}>
                {activeRun.status} · {activeRun.tokensUsed} tok
              </span>
            )}
          </div>
          <TaskDagGraph
            nodes={dagNodes}
            selectedId={selectedNode?.id || null}
            onSelect={(id) => {
              setSelectedNodeId(id);
              const found = activeRun?.nodes.find((n) => n.id === id) || previewNodes.find((n) => n.id === id);
              if (found) setSelectedRole(found.role);
            }}
          />
        </section>

        {activeRun?.finalReport && (
          <div className="journal-card" style={{ padding: 12, marginBottom: 12 }}>
            <strong style={{ fontSize: 12.5 }}>Scalony raport JARVIS Core</strong>
            <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, marginTop: 6, marginBottom: 0 }}>{activeRun.finalReport}</pre>
          </div>
        )}

        {activeRun && activeRun.messages.length > 0 && (
          <div className="journal-card" style={{ padding: 12 }}>
            <strong style={{ fontSize: 12.5 }}>Komunikaty A2A między agentami ({activeRun.messages.length})</strong>
            <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
              {activeRun.messages.slice(-12).map((m) => (
                <div key={m.id} style={{ fontSize: 11.5, borderBottom: "1px solid var(--oss-line)", paddingBottom: 4 }}>
                  <span className="ows-badge" style={{ marginRight: 6 }}>{m.kind}</span>
                  <b>{m.fromRole} → {m.toRole}</b>: <span className="muted">{m.payload}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
