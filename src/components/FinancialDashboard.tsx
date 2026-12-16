import { useEffect, useMemo, useState } from "react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { useStore } from "../hooks/useStore";
import { store } from "../lib/store";
import { toast } from "../lib/toast";
import { financeKpis, monthlyRevenue, clientRanking, FINANCE_STATUSES, applyPayment, removeProjectById, restoreProject } from "../lib/finance";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import type { FinanceProject, FinanceStatus } from "../types";

// 💰 Financial Intelligence — natywny moduł Jarvisa na rzeczywistych danych store.data.financeProjects.
const zl = (n: number) => `${Math.round(n).toLocaleString("pl-PL")} zł`;
const uid = () => `fp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export default function FinancialDashboard({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const { data } = useStore();
  const projects = useMemo(() => data.financeProjects || [], [data.financeProjects]);
  const [statusFilter, setStatusFilter] = usePersistentState<FinanceStatus | "all">("finance", "statusFilter", "all");
  const [query, setQuery] = usePersistentState("finance", "query", "");

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.client || "").toLowerCase().includes(q);
    });
  }, [projects, statusFilter, query]);

  const k = financeKpis(projects);
  const months = monthlyRevenue(projects, Date.now(), 6);
  const ranking = clientRanking(projects, 8);
  const maxMonth = Math.max(1, ...months.map((m) => m.revenue));

  const [form, setForm] = useState({ name: "", client: "", amount: "", cost: "", status: "lead" as FinanceStatus });
  const leadCompanies = Array.from(new Set((data.leads || []).map((l) => l.company).filter(Boolean)));

  useEffect(() => {
    setDirty("finance", Boolean(form.name.trim() || form.amount.trim()));
  }, [form.name, form.amount]);

  const add = () => {
    if (!form.name.trim()) {
      toast("Podaj nazwę projektu.");
      return;
    }
    const now = Date.now();
    const clientName = form.client.trim();
    const nameMatches = clientName ? (data.leads || []).filter((l) => l.company.trim().toLowerCase() === clientName.toLowerCase()) : [];
    const matchedLead = nameMatches.length === 1 ? nameMatches[0] : undefined;
    const p: FinanceProject = {
      id: uid(),
      name: form.name.trim(),
      client: clientName || undefined,
      leadId: matchedLead?.id,
      status: form.status,
      amount: Number(form.amount) || 0,
      cost: Number(form.cost) || undefined,
      createdAt: now,
      updatedAt: now,
    };
    store.setData((d) => {
      if (!d.financeProjects) d.financeProjects = [];
      d.financeProjects.unshift(p);
    });
    setForm({ name: "", client: "", amount: "", cost: "", status: "lead" });
    toast(matchedLead
      ? `💰 Dodano projekt: ${p.name} (połączony z leadem ${matchedLead.company})`
      : nameMatches.length > 1
        ? `💰 Dodano projekt: ${p.name}. W CRM jest ${nameMatches.length} klientów „${clientName}" — bez auto-połączenia.`
        : `💰 Dodano projekt: ${p.name}`);
  };

  const setStatus = async (id: string, status: FinanceStatus) => {
    if (status === "oplacone") {
      const p = (store.data.financeProjects || []).find((x) => x.id === id);
      if (!p) return;
      const due = Math.max(0, (Number(p.amount) || 0) - (Number(p.paidAmount) || 0));
      const { requestPrompt } = await import("../lib/promptDialog");
      const ans = await requestPrompt(`Ile realnie wpłacono na „${p.name}"? (zł)\nDo zapłaty pozostało: ${zl(due)}`, {
        title: "Potwierdź wpłatę",
        defaultValue: String(due),
        confirmLabel: "Zapisz wpłatę",
      });
      if (ans === null) return;
      const amount = Number(ans.replace(",", "."));
      store.setData((d) => {
        const idx = (d.financeProjects || []).findIndex((x) => x.id === id);
        if (idx >= 0) d.financeProjects![idx] = applyPayment(d.financeProjects![idx], { amount, method: "ręczna" }, Date.now());
      });
      const p2 = (store.data.financeProjects || []).find((x) => x.id === id);
      toast(p2?.status === "oplacone" ? "✅ Zapisano pełną wpłatę." : "💸 Zapisano częściową wpłatę.");
      return;
    }
    store.setData((d) => {
      const p = (d.financeProjects || []).find((x) => x.id === id);
      if (p) {
        p.status = status;
        p.updatedAt = Date.now();
      }
    });
  };

  const remove = (id: string) => {
    let removed: ReturnType<typeof removeProjectById>["removed"] = null;
    let index = -1;
    store.setData((d) => {
      const r = removeProjectById(d.financeProjects || [], id);
      d.financeProjects = r.next;
      removed = r.removed;
      index = r.index;
    });
    if (removed) {
      toast("🗑 Usunięto projekt", {
        label: "Cofnij",
        onClick: () => {
          store.setData((d) => {
            d.financeProjects = restoreProject(d.financeProjects || [], removed!, index);
          });
          toast("↩ Przywrócono projekt");
        },
      });
    }
  };

  const exportTransactions = (format: "csv" | "json") => {
    const content = format === "json"
      ? JSON.stringify(filteredProjects, null, 2)
      : [
          "id,nazwa,klient,status,kwota_netto,koszt,wplacono",
          ...filteredProjects.map((p) =>
            [p.id, `"${p.name.split('"').join('""')}"`, `"${(p.client || "").split('"').join('""')}"`, p.status, p.amount, p.cost || 0, p.paidAmount || 0].join(","),
          ),
        ].join("\n");
    const blob = new Blob([content], { type: format === "json" ? "application/json" : "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jarvis-finanse.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Filtr statusów</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <button type="button" className={`ows-list-btn${statusFilter === "all" ? " is-selected" : ""}`} onClick={() => setStatusFilter("all")}>
          <span>Wszystkie projekty</span>
          <span className="ows-badge">{projects.length}</span>
        </button>
        {FINANCE_STATUSES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`ows-list-btn${statusFilter === s.id ? " is-selected" : ""}`}
            onClick={() => setStatusFilter(s.id)}
          >
            <span>{s.label}</span>
            <span className="ows-badge">{projects.filter((p) => p.status === s.id).length}</span>
          </button>
        ))}
      </div>

      <div className="journal-card" style={{ padding: 10, marginTop: 6 }}>
        <p className="ows-pane-section-title">➕ Nowy projekt finansowy</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <input value={form.name} placeholder="Nazwa projektu" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input value={form.client} placeholder="Klient (opcjonalnie)" list="finance-client-suggestions" onChange={(e) => setForm({ ...form, client: e.target.value })} />
          <datalist id="finance-client-suggestions">
            {leadCompanies.map((c) => <option key={c} value={c} />)}
          </datalist>
          <div style={{ display: "flex", gap: 6 }}>
            <input type="number" value={form.amount} placeholder="Kwota netto zł" onChange={(e) => setForm({ ...form, amount: e.target.value })} style={{ flex: 1 }} />
            <input type="number" value={form.cost} placeholder="Koszt zł" onChange={(e) => setForm({ ...form, cost: e.target.value })} style={{ flex: 1 }} />
          </div>
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as FinanceStatus })}>
            {FINANCE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <button type="button" className="btn primary" onClick={add}>💾 Dodaj projekt</button>
        </div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Ranking klientów &amp; Eksport</p>
      {ranking.length === 0 ? (
        <p className="muted" style={{ fontSize: 12 }}>Brak danych o klientach w projektach finansowych.</p>
      ) : (
        <div className="journal-card" style={{ padding: 10 }}>
          {ranking.map((r, i) => (
            <div key={r.name} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "4px 0", borderBottom: "1px solid var(--oss-line)" }}>
              <span>{i + 1}. {r.name} <span className="muted">({r.projects})</span></span>
              <b>{zl(r.revenue)}</b>
            </div>
          ))}
        </div>
      )}

      {(k.topClient || k.bestProject) && (
        <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
          {k.topClient && <div>🏆 Najlepszy klient: <b>{k.topClient.name}</b> ({zl(k.topClient.revenue)})</div>}
          {k.bestProject && <div style={{ marginTop: 4 }}>💎 Najdochodowszy: <b>{k.bestProject.name}</b> ({zl(k.bestProject.profit)})</div>}
        </div>
      )}

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" className="btn" style={{ flex: 1, marginTop: 0, fontSize: 12 }} disabled={filteredProjects.length === 0} onClick={() => exportTransactions("csv")}>
          ⬇ Eksport CSV
        </button>
        <button type="button" className="btn" style={{ flex: 1, marginTop: 0, fontSize: 12 }} disabled={filteredProjects.length === 0} onClick={() => exportTransactions("json")}>
          ⬇ Eksport JSON
        </button>
      </div>
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-xl ows-hosted" role="dialog" aria-modal="true" aria-label="Financial Intelligence" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>💰 Financial Intelligence</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="finance"
            title="Financial Intelligence"
            subtitle="Rzeczywiste przychody, marża, VAT i rozliczenia projektów"
            breadcrumbs={["JARVIS", "Biznes", "Finanse"]}
            saveStatus={form.name.trim() || form.amount.trim() ? "dirty" : "saved"}
            leftLabel="Filtry i Nowy projekt"
            rightLabel="Ranking i Eksport"
            defaultPanes={{ left: 270, right: 290, bottom: 160 }}
            left={leftPane}
            right={rightPane}
            onClose={onClose}
            toolbar={
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Szukaj projektu lub klienta…"
                aria-label="Szukaj projektu finansowego"
                style={{ width: 190, height: 30, fontSize: 12, padding: "0 8px" }}
              />
            }
          >
            <div className="ows-kpi-strip">
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Przychód</div><div className="ows-kpi-box-val" style={{ color: "var(--oss-accent)" }}>{zl(k.revenue)}</div></div>
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Lejek (prognoza)</div><div className="ows-kpi-box-val">{zl(k.pipelineValue)}</div></div>
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Zysk netto</div><div className="ows-kpi-box-val" style={{ color: k.profit >= 0 ? "var(--oss-ok)" : "var(--oss-danger)" }}>{zl(k.profit)}</div></div>
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Marża / ROI</div><div className="ows-kpi-box-val">{k.margin}% / {k.roi}%</div></div>
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Zapłacono</div><div className="ows-kpi-box-val">{zl(k.paid)}</div></div>
              <div className="ows-kpi-box"><div className="ows-kpi-box-label">Do zapłaty</div><div className="ows-kpi-box-val">{zl(k.unpaid)}</div></div>
            </div>

            {/* Rzeczywisty trend miesięczny z store.data.financeProjects */}
            <div className="journal-card" style={{ padding: 12, marginBottom: 12 }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>📈 Przychód z projektów (6 mies.)</div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 74 }}>
                {months.map((m) => (
                  <div key={m.label} style={{ flex: 1, textAlign: "center" }}>
                    <div style={{ height: `${Math.round((m.revenue / maxMonth) * 56)}px`, background: "var(--oss-accent)", borderRadius: "4px 4px 0 0", opacity: m.revenue ? 0.9 : 0.2 }} />
                    <div className="muted" style={{ fontSize: 10, marginTop: 3 }}>{m.label.slice(0, 5)}</div>
                  </div>
                ))}
              </div>
            </div>

            {filteredProjects.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>Brak projektów dla wybranego filtra. Dodaj pierwszy projekt w panelu po lewej.</p>
            ) : (
              <table className="ows-table">
                <thead>
                  <tr>
                    <th>Projekt</th>
                    <th>Klient</th>
                    <th>Kwota netto</th>
                    <th>Koszt</th>
                    <th>Status</th>
                    <th>Akcje</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProjects.map((p) => (
                    <tr key={p.id}>
                      <td><b>{p.name}</b></td>
                      <td className="muted">{p.client || "—"}</td>
                      <td>{zl(p.amount)}</td>
                      <td className="muted">{p.cost ? zl(p.cost) : "—"}</td>
                      <td>
                        <select value={p.status} onChange={(e) => void setStatus(p.id, e.target.value as FinanceStatus)} style={{ fontSize: 11.5 }}>
                          {FINANCE_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                      </td>
                      <td>
                        <button type="button" className="chip" onClick={() => remove(p.id)} title="Usuń">✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </WorkspaceLayout>
        </div>
        <div className="panel-foot"><button type="button" className="btn" onClick={onClose}>Zamknij</button></div>
      </div>
    </div>
  );
}
