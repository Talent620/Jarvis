import { useEffect, useMemo, useState } from "react";
import { store, uid } from "../lib/store";
import { useStore } from "../hooks/useStore";
import { parseQuickTask, nextRepeat } from "../lib/taskParser";
import { gcalEventUrl } from "../lib/glinks";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import ForgeWeakPointsTabs from "./forge/ForgeWeakPointsTabs";
import {
  analyzeForgeWeakPointsNow,
  fetchForgeWeakPoints,
  proposeForgeEvolutionIdea,
  updateForgeWeakPointsConfig,
  type ForgeWeakPointsSnapshot,
} from "../lib/forgeClient";
import type { Task } from "../types";

// Centrum Zadań w stylu Nozbe (GTD) w pełnowymiarowym WorkspaceLayout (3 panele).
// Semantyczne <button type="button"> dla każdego klikalnego elementu (interactiveSemantics).

type View = "priority" | "today" | "inbox" | "projects" | "done" | "weakPoints";

const todayISO = () => new Date().toISOString().slice(0, 10);

export default function TaskHub({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const { data } = useStore();
  const tasks = useMemo(() => data.tasks || [], [data.tasks]);
  const projects = data.projects || [];

  const [view, setView] = usePersistentState<View>("tasks", "view", "priority");
  const [activeProject, setActiveProject] = usePersistentState<string>("tasks", "activeProject", "");
  const [input, setInput] = usePersistentState<string>("tasks", "draftInput", "");
  const [selectedTaskId, setSelectedTaskId] = usePersistentState<string>("tasks", "selectedTaskId", "");
  const [query, setQuery] = usePersistentState<string>("tasks", "query", "");
  const [wpSnapshot, setWpSnapshot] = useState<ForgeWeakPointsSnapshot | null>(null);
  const [wpBusy, setWpBusy] = useState(false);
  const today = todayISO();

  useEffect(() => {
    if (view !== "weakPoints") return;
    let cancelled = false;
    setWpBusy(true);
    void fetchForgeWeakPoints()
      .then((snap) => { if (!cancelled && snap && snap.ok) setWpSnapshot(snap); })
      .finally(() => { if (!cancelled) setWpBusy(false); });
    return () => { cancelled = true; };
  }, [view]);

  useEffect(() => {
    setDirty("tasks", Boolean(input.trim()));
  }, [input]);

  const resolveProject = (name?: string): string | undefined => {
    if (!name?.trim()) return undefined;
    const found = projects.find((p) => p.name.toLowerCase() === name.toLowerCase())
      || projects.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
    if (found) return found.id;
    const id = uid();
    store.setData((d) => d.projects.unshift({ id, name: name.trim(), instructions: "", createdAt: Date.now(), updatedAt: Date.now() }));
    return id;
  };

  const add = () => {
    const p = parseQuickTask(input);
    if (!p.title) return;
    const projectId = resolveProject(p.projectName) || (view === "projects" && activeProject ? activeProject : undefined);
    const id = uid();
    store.setData((d) =>
      d.tasks.unshift({
        id,
        title: p.title,
        done: false,
        due: p.due || (view === "today" ? today : undefined),
        owner: p.owner,
        priority: p.priority || view === "priority",
        projectId,
        category: p.category,
        repeat: p.repeat,
        createdAt: Date.now(),
      }),
    );
    setInput("");
    setSelectedTaskId(id);
  };

  const patch = (id: string, x: Partial<Task>) =>
    store.setData((d) => {
      const t = d.tasks.find((y) => y.id === id);
      if (t) Object.assign(t, x);
    });

  const toggle = (t: Task) => {
    if (!t.done && t.repeat) {
      store.setData((d) => {
        const x = d.tasks.find((y) => y.id === t.id);
        if (x) x.due = nextRepeat(x.due, x.repeat!);
      });
    } else {
      patch(t.id, { done: !t.done });
    }
  };

  const del = (id: string) => {
    store.setData((d) => {
      d.tasks = d.tasks.filter((x) => x.id !== id);
    });
    if (selectedTaskId === id) setSelectedTaskId("");
  };

  const projName = (id?: string) => projects.find((p) => p.id === id)?.name;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const open = tasks.filter((t) => !t.done);
    let base: Task[];
    if (view === "priority") base = open.filter((t) => t.priority);
    else if (view === "today") base = open.filter((t) => t.due && t.due.slice(0, 10) <= today);
    else if (view === "inbox") base = open.filter((t) => !t.projectId);
    else if (view === "projects") base = activeProject ? open.filter((t) => t.projectId === activeProject) : open.filter((t) => Boolean(t.projectId));
    else base = tasks.filter((t) => t.done).slice(0, 60);

    if (!q) return base;
    return base.filter((t) => t.title.toLowerCase().includes(q) || (t.owner || "").toLowerCase().includes(q) || (t.category || "").toLowerCase().includes(q));
  }, [tasks, view, activeProject, today, query]);

  const counts = useMemo(() => {
    const open = tasks.filter((t) => !t.done);
    return {
      priority: open.filter((t) => t.priority).length,
      today: open.filter((t) => t.due && t.due.slice(0, 10) <= today).length,
      inbox: open.filter((t) => !t.projectId).length,
      done: tasks.filter((t) => t.done).length,
    };
  }, [tasks, today]);

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) || list[0] || null;

  const TABS: { id: View; label: string; n?: number }[] = [
    { id: "priority", label: "⭐ Priorytet", n: counts.priority },
    { id: "today", label: "📅 Dziś", n: counts.today },
    { id: "inbox", label: "📥 Skrzynka", n: counts.inbox },
    { id: "projects", label: "📁 Projekty" },
    { id: "done", label: "✓ Zrobione", n: counts.done },
    { id: "weakPoints", label: "🔍 Słabe punkty AI", n: wpSnapshot?.summary?.openErrors },
  ];

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Widoki GTD</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`ows-list-btn${view === t.id ? " is-selected" : ""}`}
            aria-pressed={view === t.id}
            onClick={() => setView(t.id)}
          >
            <span>{t.label}</span>
            {typeof t.n === "number" && <span className="ows-badge">{t.n}</span>}
          </button>
        ))}
      </div>

      <p className="ows-pane-section-title" style={{ marginTop: 8 }}>Projekty ({projects.length})</p>
      {projects.length === 0 ? (
        <p className="muted" style={{ fontSize: 11.5 }}>Dodaj zadanie z <code>#NazwaProjektu</code>.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {projects.map((p) => {
            const n = tasks.filter((t) => !t.done && t.projectId === p.id).length;
            return (
              <button
                key={p.id}
                type="button"
                className={`ows-list-btn${view === "projects" && activeProject === p.id ? " is-selected" : ""}`}
                onClick={() => {
                  setView("projects");
                  setActiveProject(p.id);
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📁 {p.name}</span>
                <span className="ows-badge">{n}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const rightPane = selectedTask ? (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspektor zadania</p>
      <input
        value={selectedTask.title}
        aria-label="Tytuł zadania"
        onChange={(e) => patch(selectedTask.id, { title: e.target.value })}
        style={{ fontWeight: 600 }}
      />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" className={`chip ${selectedTask.done ? "on" : ""}`} onClick={() => toggle(selectedTask)}>
          {selectedTask.done ? "✓ Ukończone" : "○ Oznacz jako zrobione"}
        </button>
        <button type="button" className={`chip ${selectedTask.priority ? "on" : ""}`} onClick={() => patch(selectedTask.id, { priority: !selectedTask.priority })}>
          ⭐ {selectedTask.priority ? "Priorytet" : "Zwykłe"}
        </button>
      </div>
      <label style={{ fontSize: 11.5 }}>
        Termin
        <input type="date" value={selectedTask.due?.slice(0, 10) || ""} onChange={(e) => patch(selectedTask.id, { due: e.target.value || undefined })} />
      </label>
      <label style={{ fontSize: 11.5 }}>
        Właściciel (+osoba)
        <input value={selectedTask.owner || ""} placeholder="kto?" onChange={(e) => patch(selectedTask.id, { owner: e.target.value || undefined })} />
      </label>
      <label style={{ fontSize: 11.5 }}>
        Kontekst (@tag)
        <input value={selectedTask.category || ""} placeholder="np. telefon" onChange={(e) => patch(selectedTask.id, { category: e.target.value.replace(/^@/, "") || undefined })} />
      </label>
      <label style={{ fontSize: 11.5 }}>
        Projekt
        <select value={selectedTask.projectId || ""} onChange={(e) => patch(selectedTask.id, { projectId: e.target.value || undefined })}>
          <option value="">📥 Skrzynka</option>
          {projects.map((p) => <option key={p.id} value={p.id}>📁 {p.name}</option>)}
        </select>
      </label>
      <label style={{ fontSize: 11.5 }}>
        Powtarzanie
        <select value={selectedTask.repeat || ""} onChange={(e) => patch(selectedTask.id, { repeat: (e.target.value || undefined) as Task["repeat"] })}>
          <option value="">bez powtórek</option>
          <option value="daily">codziennie</option>
          <option value="weekly">co tydzień</option>
          <option value="monthly">co miesiąc</option>
        </select>
      </label>
      <label style={{ fontSize: 11.5 }}>
        Notatki
        <textarea
          value={selectedTask.notes || ""}
          placeholder="Notatki do zadania…"
          onChange={(e) => patch(selectedTask.id, { notes: e.target.value || undefined })}
          className="ta"
          style={{ minHeight: 90, fontSize: 12.5 }}
        />
      </label>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {selectedTask.due && (
          <button
            type="button"
            className="btn"
            style={{ flex: 1, marginTop: 0, fontSize: 12 }}
            onClick={() => window.open(gcalEventUrl(selectedTask.title, selectedTask.owner ? `Odpowiada: ${selectedTask.owner}` : "", selectedTask.due), "_blank", "noopener")}
          >
            📅 Kalendarz Google
          </button>
        )}
        <button type="button" className="btn danger-soft" style={{ width: "auto", marginTop: 0, fontSize: 12 }} onClick={() => del(selectedTask.id)}>
          🗑 Usuń
        </button>
      </div>
    </div>
  ) : (
    <div>
      <p className="ows-pane-section-title">Inspektor zadania</p>
      <p className="muted" style={{ fontSize: 12 }}>Wybierz zadanie z listy, aby edytować szczegóły.</p>
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide ows-hosted" role="dialog" aria-modal="true" aria-label="Zadania Pro" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>✅ Zadania Pro</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="tasks"
            title="Zadania Pro (GTD)"
            subtitle={`Widok: ${TABS.find((t) => t.id === view)?.label || view}`}
            breadcrumbs={["JARVIS", "Autonomia", "Zadania Pro"]}
            saveStatus={input.trim() ? "dirty" : "saved"}
            leftLabel="Kubełki i Projekty"
            rightLabel="Szczegóły zadania"
            defaultPanes={{ left: 240, right: 320, bottom: 160 }}
            left={leftPane}
            right={rightPane}
            onClose={onClose}
            toolbar={
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtruj zadania…"
                aria-label="Filtruj zadania"
                style={{ width: 170, height: 30, fontSize: 12, padding: "0 8px" }}
              />
            }
          >
            {view === "weakPoints" ? (
              <ForgeWeakPointsTabs
                connected={Boolean(wpSnapshot?.ok)}
                snapshot={wpSnapshot}
                busy={wpBusy}
                onRefresh={() => {
                  setWpBusy(true);
                  void fetchForgeWeakPoints()
                    .then((s) => { if (s && s.ok) setWpSnapshot(s); })
                    .finally(() => setWpBusy(false));
                }}
                onAnalyzeNow={() => {
                  setWpBusy(true);
                  void analyzeForgeWeakPointsNow()
                    .then((r) => { if (r.ok && r.snapshot) setWpSnapshot(r.snapshot); })
                    .finally(() => setWpBusy(false));
                }}
                onToggleAutoEnqueue={(en) => {
                  setWpBusy(true);
                  void updateForgeWeakPointsConfig({ autoEnqueueVerified: en })
                    .then((s) => { if (s && s.ok) setWpSnapshot(s); })
                    .finally(() => setWpBusy(false));
                }}
                onProposeIdea={async (payload) => {
                  setWpBusy(true);
                  try {
                    const r = await proposeForgeEvolutionIdea(payload);
                    if (r.ok && r.snapshot) {
                      setWpSnapshot(r.snapshot);
                      return true;
                    }
                    return false;
                  } finally {
                    setWpBusy(false);
                  }
                }}
              />
            ) : (
            <>
            <div className="field" style={{ display: "flex", gap: 8, marginBottom: 6 }}>
              <input
                value={input}
                placeholder="Dodaj: Zadzwoń do klienta #Projekt @telefon ! jutro +Marek"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && add()}
                style={{ flex: 1 }}
              />
              <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} onClick={add}>➕ Dodaj</button>
            </div>
            <p className="muted" style={{ fontSize: 11, marginTop: 0, marginBottom: 10 }}>
              <b>#</b> projekt · <b>@</b> kontekst · <b>+</b> osoba · <b>!</b> priorytet · <b>dziś/jutro/pon/12.08</b> termin · <b>*tydzień</b> powtarzanie
            </p>

            {list.length === 0 ? (
              <p className="muted" style={{ textAlign: "center", padding: "24px 0" }}>
                {view === "priority" ? "Brak zadań-priorytetów. Oznacz gwiazdką to, na czym dziś się skupiasz."
                  : view === "today" ? "Nic na dziś. Czysto! ✨"
                  : view === "done" ? "Jeszcze nic nie zrobione."
                  : "Pusto tutaj."}
              </p>
            ) : (
              <div style={{ display: "grid", gap: 6 }}>
                {list.map((t) => {
                  const overdue = !t.done && t.due && t.due.slice(0, 10) < today;
                  const isSel = selectedTask?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className="journal-card"
                      style={{
                        padding: "8px 10px",
                        borderColor: isSel ? "var(--oss-accent)" : undefined,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <input type="checkbox" checked={t.done} onChange={() => toggle(t)} style={{ width: 18, height: 18 }} />
                      <button
                        type="button"
                        className="chip"
                        onClick={() => patch(t.id, { priority: !t.priority })}
                        title="Priorytet (gwiazdka)"
                        style={{ opacity: t.priority ? 1 : 0.4, padding: "2px 6px" }}
                      >
                        ⭐
                      </button>
                      <button
                        type="button"
                        className="linklike"
                        style={{ flex: 1, minWidth: 0, textAlign: "left" }}
                        onClick={() => setSelectedTaskId(t.id)}
                      >
                        <div style={{ textDecoration: t.done ? "line-through" : "none", fontSize: 13.5, fontWeight: 500 }}>{t.title}</div>
                        <div className="muted" style={{ fontSize: 11, display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {projName(t.projectId) && <span>📁 {projName(t.projectId)}</span>}
                          {t.category && <span>@{t.category}</span>}
                          {t.owner && <span>👤 {t.owner}</span>}
                          {t.repeat && <span>🔁 {t.repeat}</span>}
                          {t.due && <span style={{ color: overdue ? "#e08558" : undefined }}>{overdue ? "⏰ " : "📅 "}{t.due.slice(0, 10)}</span>}
                        </div>
                      </button>
                      <button type="button" className="x" aria-label="Usuń zadanie" title="Usuń zadanie" onClick={() => del(t.id)}>✕</button>
                    </div>
                  );
                })}
              </div>
            )}
            </>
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
