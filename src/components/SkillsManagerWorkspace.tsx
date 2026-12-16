import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Plus, Puzzle, Server, ShieldAlert, Trash2 } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import {
  SKILL_DOMAINS,
  buildSkillPackage,
  executeSkill,
  listSkillHistory,
  removeSkill,
  searchSkills,
  setSkillEnabled,
  subscribeSkills,
  verifySkill,
  type SkillDomain,
  type SkillRecord,
} from "../lib/skillsManager";
import {
  invokeAuditedMcpTool,
  listMcpAudit,
  listMcpServers,
  registerApprovedMcpServer,
  removeMcpServer,
  type McpServerEntry,
} from "../lib/mcpAdapter";
import { usePersistentState } from "../lib/workspaceState";
import { toast } from "../lib/toast";

export default function SkillsManagerWorkspace({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = usePersistentState("skillsManager", "query", "");
  const [domain, setDomain] = usePersistentState<SkillDomain | "all">("skillsManager", "domain", "all");
  const [mainTab, setMainTab] = usePersistentState<"catalog" | "builder" | "mcp">("skillsManager", "tab", "catalog");
  const [selectedId, setSelectedId] = usePersistentState("skillsManager", "selectedId", "");

  const [skills, setSkills] = useState<SkillRecord[]>(() => searchSkills(query, domain));
  const [history, setHistory] = useState(() => listSkillHistory());
  const [mcpServers, setMcpServers] = useState<McpServerEntry[]>(() => listMcpServers());
  const [mcpAudit, setMcpAudit] = useState(() => listMcpAudit());

  // Pola Kreatora Skilli (Skill Builder)
  const [newName, setNewName] = useState("");
  const [newDomain, setNewDomain] = useState<SkillDomain>("3d-printing");
  const [newDesc, setNewDesc] = useState("");
  const [newHw, setNewHw] = useState(false);

  // Pola MCP
  const [mcpLabel, setMcpLabel] = useState("");
  const [mcpTarget, setMcpTarget] = useState("http://127.0.0.1:4800/mcp");
  const [verifyOutput, setVerifyOutput] = useState<string>("");

  const refreshAll = () => {
    setSkills(searchSkills(query, domain));
    setHistory(listSkillHistory());
    setMcpServers(listMcpServers());
    setMcpAudit(listMcpAudit());
  };

  useEffect(() => {
    setSkills(searchSkills(query, domain));
  }, [query, domain]);

  useEffect(() => {
    return subscribeSkills(() => refreshAll());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, domain]);

  const selected = useMemo(
    () => skills.find((s) => s.manifest.id === selectedId) || skills[0] || null,
    [skills, selectedId],
  );

  const handleBuildSkill = () => {
    if (!newName.trim() || !newDesc.trim()) {
      toast("Podaj nazwę oraz opis umiejętności.");
      return;
    }
    const res = buildSkillPackage({
      id: newName.trim(),
      name: newName.trim(),
      domain: newDomain,
      description: newDesc.trim(),
      hardwareSkill: newHw,
    });
    if (!res.ok || !res.manifest) {
      toast(res.error || "Błąd tworzenia Skilla.");
      return;
    }
    setNewName("");
    setNewDesc("");
    setSelectedId(res.manifest.id);
    setMainTab("catalog");
    refreshAll();
    toast(`🧩 Utworzono Skill „${res.manifest.name}” (${res.manifest.hardwareSkill ? "sprzęt niezweryfikowany" : "gotowy"}).`);
  };

  const handleVerify = (skillId: string) => {
    const rep = verifySkill(skillId);
    setVerifyOutput(rep.checks.join(" · ") + (rep.warning ? ` · ⚠ ${rep.warning}` : ""));
    refreshAll();
  };

  const handleTestRun = async (skillId: string) => {
    const out = await executeSkill(skillId, { ctx: { origin: "ui" } });
    setVerifyOutput(`${out.status}: ${out.message}`);
    refreshAll();
  };

  const handleAddMcp = () => {
    if (!mcpLabel.trim() || !mcpTarget.trim()) return;
    const res = registerApprovedMcpServer({
      id: `mcp-${Date.now().toString(36)}`,
      label: mcpLabel.trim(),
      transport: /^https?:\/\//i.test(mcpTarget) ? "http-local" : "stdio-approved",
      commandOrUrl: mcpTarget.trim(),
      maxRisk: "LOCAL_REVERSIBLE",
      allowedTools: ["read_resource", "status"],
    });
    if (!res.ok) {
      toast(res.error || "Odrzucono serwer MCP.");
      return;
    }
    setMcpLabel("");
    refreshAll();
    toast("✅ Dodano zatwierdzony serwer MCP.");
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Szukaj Skilla…"
        aria-label="Szukaj Skilla"
      />
      <p className="ows-pane-section-title" style={{ marginTop: 4 }}>13 Domen ({skills.length})</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <button type="button" className={`ows-list-btn${domain === "all" ? " is-selected" : ""}`} onClick={() => setDomain("all")}>
          <span>Wszystkie domeny</span>
          <span className="ows-badge">{searchSkills("", "all").length}</span>
        </button>
        {SKILL_DOMAINS.map((d) => (
          <button
            key={d}
            type="button"
            className={`ows-list-btn${domain === d ? " is-selected" : ""}`}
            onClick={() => setDomain(d)}
          >
            <span>{d}</span>
            <span className="ows-badge">{searchSkills("", d).length}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const rightPane = selected ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspektor Skilla</p>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{selected.manifest.name}</div>
        <div className="muted" style={{ fontSize: 11 }}>{selected.manifest.id} · v{selected.manifest.version}</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
          <span className="ows-badge is-accent">{selected.manifest.domain}</span>
          <span className="ows-badge is-warn">Risk: {selected.manifest.riskLevel}</span>
          {selected.manifest.hardwareSkill && (
            <span className={`ows-badge ${selected.manifest.hardwareVerified ? "is-ok" : "is-danger"}`}>
              {selected.manifest.hardwareVerified ? "HW VERIFIED" : "HW NIEZWERYFIKOWANY"}
            </span>
          )}
        </div>
        <p style={{ fontSize: 12, marginTop: 8 }}>{selected.manifest.description}</p>
        <div className="muted" style={{ fontSize: 11.5 }}>
          <b>Narzędzia:</b> {selected.manifest.requiredTools.join(", ") || "brak"}
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          <b>Kryterium:</b> {selected.manifest.successCriteria}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          <button
            type="button"
            className="btn primary"
            style={{ width: "auto", marginTop: 0, fontSize: 12 }}
            onClick={() => handleVerify(selected.manifest.id)}
          >
            <CheckCircle2 size={13} /> Testuj Skill
          </button>
          <button
            type="button"
            className="btn"
            style={{ width: "auto", marginTop: 0, fontSize: 12 }}
            onClick={() => void handleTestRun(selected.manifest.id)}
          >
            ▶ Uruchom
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              setSkillEnabled(selected.manifest.id, !selected.enabled);
              refreshAll();
            }}
          >
            {selected.enabled ? "Wyłącz" : "Włącz"}
          </button>
          {!selected.builtin && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                removeSkill(selected.manifest.id);
                refreshAll();
              }}
            >
              <Trash2 size={12} /> Usuń
            </button>
          )}
        </div>
      </div>

      <details className="ows-inspector-group" open>
        <summary>Dokumentacja SKILL.md</summary>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 11.5, marginTop: 6, marginBottom: 0 }}>{selected.markdown}</pre>
      </details>
    </div>
  ) : (
    <p className="muted" style={{ fontSize: 12 }}>Wybierz umiejętność z listy.</p>
  );

  const bottomDrawer = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>
      <div>
        <strong style={{ fontSize: 12 }}>Wynik ostatniego testu / wykonania</strong>
        <p className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>{verifyOutput || "Kliknij „Testuj Skill”, aby sprawdzić manifest Zod i bezpieczeństwo."}</p>
      </div>
      <div>
        <strong style={{ fontSize: 12 }}>Historia użycia Skilli ({history.length}) &amp; MCP ({mcpAudit.length})</strong>
        <div style={{ display: "grid", gap: 3, marginTop: 4 }}>
          {history.slice(0, 5).map((h) => (
            <div key={h.id} className="muted" style={{ fontSize: 11 }}>
              • <b>{h.skillId}</b> [{h.status}]: {h.detail}
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <Modal ariaLabel="Skills Manager & MCP" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="skillsManager"
        title="Universal Skills Manager & MCP"
        subtitle="13 domen umiejętności, walidacja Zod, RiskGuard oraz audytowane serwery MCP"
        breadcrumbs={["JARVIS", "Skille", "Skills Manager"]}
        leftLabel="Kategorie (13 domen)"
        rightLabel="Inspektor Skilla"
        bottomLabel="Log Weryfikacji"
        defaultPanes={{ left: 245, right: 340, bottom: 155 }}
        left={leftPane}
        right={rightPane}
        bottom={bottomDrawer}
        onClose={onClose}
        toolbar={
          <div className="ows-step-bar">
            <button type="button" className={`ows-step-pill${mainTab === "catalog" ? " is-active" : ""}`} onClick={() => setMainTab("catalog")}>
              <Puzzle size={12} /> Katalog ({skills.length})
            </button>
            <button type="button" className={`ows-step-pill${mainTab === "builder" ? " is-active" : ""}`} onClick={() => setMainTab("builder")}>
              <Plus size={12} /> Kreator Skilli
            </button>
            <button type="button" className={`ows-step-pill${mainTab === "mcp" ? " is-active" : ""}`} onClick={() => setMainTab("mcp")}>
              <Server size={12} /> Serwery MCP ({mcpServers.length})
            </button>
          </div>
        }
      >
        {mainTab === "catalog" && (
          <table className="ows-table">
            <thead>
              <tr>
                <th>Nazwa Skilla</th>
                <th>Domena</th>
                <th>Poziom RiskGuard</th>
                <th>Stan</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((s) => (
                <tr
                  key={s.manifest.id}
                  style={{ background: selected?.manifest.id === s.manifest.id ? "rgba(56, 212, 232, 0.08)" : undefined }}
                >
                  <td>
                    <button
                      type="button"
                      className="linklike"
                      style={{ textAlign: "left", fontWeight: 600 }}
                      onClick={() => setSelectedId(s.manifest.id)}
                    >
                      {s.manifest.name}
                    </button>
                    <div className="muted" style={{ fontSize: 11 }}>{s.manifest.description}</div>
                  </td>
                  <td><span className="ows-badge is-accent">{s.manifest.domain}</span></td>
                  <td><span className="ows-badge is-warn">{s.manifest.riskLevel}</span></td>
                  <td>
                    <span className={`ows-badge ${s.enabled ? "is-ok" : "is-danger"}`}>
                      {s.enabled ? "Aktywny" : "Wyłączony"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {mainTab === "builder" && (
          <div className="journal-card" style={{ padding: 14, maxWidth: 680 }}>
            <h3 style={{ marginTop: 0 }}>Kreator Umiejętności (Skill Builder)</h3>
            <p className="muted" style={{ fontSize: 12 }}>
              Generuje manifest Zod + instrukcję <code>SKILL.md</code>. Skille sprzętowe automatycznie startują jako niezweryfikowane do czasu połączenia fizycznego.
            </p>
            <div style={{ display: "grid", gap: 8 }}>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nazwa, np. Obsługa drukarki Anycubic Chiron" />
              <select value={newDomain} onChange={(e) => setNewDomain(e.target.value as SkillDomain)}>
                {SKILL_DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <textarea className="ta" style={{ minHeight: 80 }} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Opisz zadanie, parametry i kryteria sukcesu…" />
              <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={newHw} onChange={(e) => setNewHw(e.target.checked)} />
                Skill sprzętowy (ESP32 / drukarka 3D / USB Serial)
              </label>
              <button type="button" className="btn primary" style={{ width: "auto" }} onClick={handleBuildSkill}>
                🧩 Wygeneruj i zainstaluj Skill
              </button>
            </div>
          </div>
        )}

        {mainTab === "mcp" && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <strong style={{ fontSize: 13 }}>Dodaj zatwierdzony serwer MCP (tylko localhost / zatwierdzone stdio)</strong>
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <input value={mcpLabel} onChange={(e) => setMcpLabel(e.target.value)} placeholder="Nazwa serwera MCP" style={{ flex: "1 1 180px" }} />
                <input value={mcpTarget} onChange={(e) => setMcpTarget(e.target.value)} placeholder="http://127.0.0.1:4800/mcp" style={{ flex: "1 1 240px" }} />
                <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={handleAddMcp}>
                  Dodaj MCP
                </button>
              </div>
            </div>

            {mcpServers.map((srv) => (
              <div key={srv.id} className="journal-card" style={{ padding: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <b>{srv.label}</b> <span className="ows-badge is-accent">{srv.transport}</span>
                    <div className="muted" style={{ fontSize: 11.5 }}>{srv.commandOrUrl} · Max Risk: {srv.maxRisk}</div>
                    <div className="muted" style={{ fontSize: 11 }}>Narzędzia: {srv.allowedTools.join(", ")}</div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        const res = invokeAuditedMcpTool(srv.id, srv.allowedTools[0] || "status", "status: OK");
                        setVerifyOutput(`MCP ${srv.label}: ${res.status}`);
                        refreshAll();
                      }}
                    >
                      Testuj audyt
                    </button>
                    {srv.id !== "jarvis-workspace-local" && (
                      <button type="button" className="chip" onClick={() => { removeMcpServer(srv.id); refreshAll(); }}>
                        Usuń
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {mcpAudit.some((a) => a.status === "INJECTION_WARNING") && (
              <div className="journal-card" style={{ padding: 10, borderColor: "var(--oss-danger)" }}>
                <ShieldAlert size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                Wykryto i zneutralizowano próby prompt injection w odpowiedziach MCP.
              </div>
            )}
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
