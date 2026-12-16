// === Jeden ekran „Sprzedaż / CRM" (SalesCrm) w WorkspaceLayout ===
import { useEffect, useMemo } from "react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { useStore } from "../hooks/useStore";
import { usePersistentState } from "../lib/workspaceState";
import type { GrowthContext } from "../lib/growthContext";
import { bucketCounts, type CrmBucket } from "../lib/crmBuckets";
import { leadsToCsv } from "../lib/salesEngine";
import LeadCandidatesPanel from "./LeadCandidatesPanel";
import SalesDashboard from "./SalesDashboard";
import WorkspaceLayout from "./workspace/WorkspaceLayout";

export type CrmTab = "found" | CrmBucket;

const TABS: { id: CrmTab; label: string }[] = [
  { id: "found", label: "🧲 Nowe znalezione" },
  { id: "actionable", label: "🎯 Do działania" },
  { id: "clients", label: "✅ Klienci" },
  { id: "archive", label: "🗄 Archiwum" },
];

export default function SalesCrm({ onClose, onWeb, onMoney, onConnections, initialTab = "actionable" }: {
  onClose: () => void;
  onWeb?: (ctx?: GrowthContext) => void;
  onMoney?: () => void;
  onConnections?: () => void;
  initialTab?: CrmTab;
}) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const { data } = useStore();
  const [tab, setTab] = usePersistentState<CrmTab>("sales", "tab", initialTab);
  useEffect(() => {
    if (initialTab === "found") setTab("found");
  }, [initialTab, setTab]);

  const leads = useMemo(() => data.leads || [], [data.leads]);
  const counts = useMemo(() => bucketCounts(leads), [leads]);
  const countFor = (t: CrmTab): number | null => (t === "found" ? null : counts[t]);

  const exportFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Etapy CRM</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {TABS.map((t) => {
          const n = countFor(t.id);
          return (
            <button
              key={t.id}
              type="button"
              className={`ows-list-btn${tab === t.id ? " is-selected" : ""}`}
              onClick={() => setTab(t.id)}
            >
              <span>{t.label}</span>
              {n != null && <span className="ows-badge">{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="journal-card" style={{ padding: 10, marginTop: 8 }}>
        <p className="ows-pane-section-title">Statystyki bazy</p>
        <div className="muted" style={{ fontSize: 12 }}>Łącznie leadów: <b>{leads.length}</b></div>
        <div className="muted" style={{ fontSize: 12 }}>Do działania: <b>{counts.actionable}</b></div>
        <div className="muted" style={{ fontSize: 12 }}>Wygrani klienci: <b>{counts.clients}</b></div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          <button type="button" className="chip" disabled={leads.length === 0} onClick={() => exportFile(leadsToCsv(leads), "jarvis-crm-leady.csv", "text/csv")}>
            ⬇ CSV
          </button>
          <button type="button" className="chip" disabled={leads.length === 0} onClick={() => exportFile(JSON.stringify(leads, null, 2), "jarvis-crm-leady.json", "application/json")}>
            ⬇ JSON
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-xl ows-hosted" role="dialog" aria-modal="true" aria-label="Sprzedaż i CRM" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>📈 Sprzedaż / CRM</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="sales"
            title="Sprzedaż & CRM"
            subtitle={`Kubełek: ${TABS.find((t) => t.id === tab)?.label || tab}`}
            breadcrumbs={["JARVIS", "Biznes", "Sprzedaż / CRM"]}
            leftLabel="Kubełki i Eksport"
            defaultPanes={{ left: 250, right: 300, bottom: 160 }}
            left={leftPane}
            onClose={onClose}
          >
            {tab === "found" ? (
              <LeadCandidatesPanel embedded onClose={onClose} onWeb={onWeb ? (ctx) => onWeb(ctx) : undefined} onImported={() => setTab("actionable")} />
            ) : (
              <SalesDashboard embedded bucket={tab} onClose={onClose} onWeb={onWeb} onMoney={onMoney} onConnections={onConnections} />
            )}
          </WorkspaceLayout>
        </div>
        <div className="panel-foot">
          <button type="button" className="btn" onClick={onClose}>Zamknij</button>
        </div>
      </div>
    </div>
  );
}
