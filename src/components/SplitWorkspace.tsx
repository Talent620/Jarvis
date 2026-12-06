import { useEffect, useState } from "react";
import {
  Activity,
  Blocks,
  Check,
  CheckSquare,
  Cpu,
  ExternalLink,
  FolderKanban,
  Maximize2,
  Orbit,
  Plus,
  Star,
  X,
} from "lucide-react";
import { NeuralGalaxyCanvas } from "./NeuralGalaxy";
import IntegrationsHub from "./IntegrationsHub";
import ColabAutoControlCard from "./ColabAutoControlCard";
import ModalControlCard from "./ModalControlCard";
import { store, uid } from "../lib/store";
import { toast } from "../lib/toast";
import { nextBestAction } from "../lib/livingPulse";
import type { SplitTab } from "./CommandRail";

export interface SplitWorkspaceProps {
  tab: SplitTab;
  onChangeTab: (tab: SplitTab) => void;
  onClose: () => void;
  onAsk: (prompt: string) => void;
  onOpenScreen: (screenId: string) => void;
}

const TABS: Array<{ id: SplitTab; label: string; icon: typeof Orbit }> = [
  { id: "galaxy", label: "Galaktyka 3D", icon: Orbit },
  { id: "gpu", label: "GPU Hub", icon: Cpu },
  { id: "integrations", label: "Integracje", icon: Blocks },
  { id: "tasks", label: "Zadania", icon: CheckSquare },
  { id: "projects", label: "Projekty", icon: FolderKanban },
  { id: "pulse", label: "Puls Dnia", icon: Activity },
];

export default function SplitWorkspace({
  tab,
  onChangeTab,
  onClose,
  onAsk,
  onOpenScreen,
}: SplitWorkspaceProps) {
  const [ver, setVer] = useState(0);
  const [taskDraft, setTaskDraft] = useState("");
  const [showDoneTasks, setShowDoneTasks] = useState(false);
  const [projectDraft, setProjectDraft] = useState("");

  useEffect(() => store.subscribe(() => setVer((v) => v + 1)), []);

  void ver;
  const tasks = store.data.tasks || [];
  const openTasks = tasks.filter((t) => !t.done);
  const doneTasks = tasks.filter((t) => t.done);
  const visibleTasks = showDoneTasks ? doneTasks : openTasks;

  const projects = store.data.projects || [];
  const activeProjectId = store.settings.activeProjectId;

  const leads = (store.data.leads || []).filter((l) => l.status !== "lost");
  const financeTotal = (store.data.financeProjects || [])
    .filter((f) => f.status !== "anulowane")
    .reduce((sum, f) => sum + (Number(f.amount) || 0), 0);
  const reminders = (store.data.reminders || []).filter((r) => !r.fired).slice(0, 4);
  const bestAction = (() => {
    try {
      return nextBestAction(store.data, Date.now());
    } catch {
      return null;
    }
  })();

  const addQuickTask = () => {
    const title = taskDraft.trim();
    if (!title) return;
    store.setData((d) => {
      d.tasks.unshift({
        id: uid(),
        title,
        done: false,
        priority: false,
        projectId: activeProjectId || undefined,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    setTaskDraft("");
    toast("Dodano zadanie ✓");
  };

  const toggleTaskDone = (id: string) => {
    store.setData((d) => {
      const item = d.tasks.find((t) => t.id === id);
      if (item) {
        item.done = !item.done;
        item.updatedAt = Date.now();
      }
    });
  };

  const toggleTaskPriority = (id: string) => {
    store.setData((d) => {
      const item = d.tasks.find((t) => t.id === id);
      if (item) {
        item.priority = !item.priority;
        item.updatedAt = Date.now();
      }
    });
  };

  const addQuickProject = () => {
    const name = projectDraft.trim();
    if (!name) return;
    const id = uid();
    store.setData((d) => {
      d.projects.unshift({
        id,
        name,
        instructions: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    store.setSettings({ activeProjectId: id });
    setProjectDraft("");
    toast(`Utworzono i aktywowano projekt „${name}” ✓`);
  };

  const expandTarget = (): string => {
    if (tab === "galaxy") return "galaxy";
    if (tab === "integrations") return "integrations";
    if (tab === "tasks") return "tasks";
    if (tab === "projects") return "projects";
    if (tab === "pulse") return "growthDay";
    return "settings";
  };

  return (
    <section className="split-dock" aria-label="Przestrzeń robocza obok czatu">
      <div className="split-dock-head">
        <div className="split-dock-tabs" role="tablist" aria-label="Zakładki przestrzeni roboczej">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`split-tab${active ? " on" : ""}`}
                onClick={() => onChangeTab(item.id)}
              >
                <Icon size={14} strokeWidth={2} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="split-dock-actions">
          <button
            type="button"
            className="split-head-btn"
            onClick={() => onOpenScreen(expandTarget())}
            title="Otwórz pełny widok modułu"
            aria-label="Otwórz pełny widok"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            className="split-head-btn"
            onClick={onClose}
            title="Zamknij Split-View (Ctrl+\\)"
            aria-label="Zamknij panel boczny"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="split-dock-body">
        {tab === "galaxy" && (
          <NeuralGalaxyCanvas embedded onAsk={onAsk} onOpenScreen={onOpenScreen} />
        )}

        {tab === "integrations" && (
          <IntegrationsHub embedded onOpenSettings={() => onOpenScreen("settings")} />
        )}

        {tab === "gpu" && (
          <div className="split-stack">
            <div className="split-intro">
              <strong>Centrum Mocy GPU (bez wychodzenia z czatu)</strong>
              <p className="muted">
                Uruchamiaj Google Colab GPU (A100 / L4 / T4) lub wybudzaj Modal Serverless w tle, podczas gdy rozmawiasz po lewej.
              </p>
            </div>
            <ColabAutoControlCard compact />
            <ModalControlCard compact />
          </div>
        )}

        {tab === "tasks" && (
          <div className="split-stack">
            <div className="split-quick-form">
              <input
                value={taskDraft}
                onChange={(e) => setTaskDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addQuickTask()}
                placeholder="Nowe zadanie… (Enter aby dodać)"
                aria-label="Nowe zadanie"
              />
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                onClick={addQuickTask}
                disabled={!taskDraft.trim()}
              >
                <Plus size={15} aria-hidden="true" /> Dodaj
              </button>
            </div>

            <div className="split-subbar">
              <div className="split-pills">
                <button
                  type="button"
                  className={`chip${!showDoneTasks ? " on" : ""}`}
                  onClick={() => setShowDoneTasks(false)}
                >
                  Otwarte ({openTasks.length})
                </button>
                <button
                  type="button"
                  className={`chip${showDoneTasks ? " on" : ""}`}
                  onClick={() => setShowDoneTasks(true)}
                >
                  Wykonane ({doneTasks.length})
                </button>
              </div>
              <button type="button" className="chip" onClick={() => onOpenScreen("tasks")}>
                <ExternalLink size={12} aria-hidden="true" /> Zadania Pro
              </button>
            </div>

            {visibleTasks.length === 0 ? (
              <div className="split-empty-card">
                <p>{showDoneTasks ? "Brak ukończonych zadań." : "Czysta lista — dodaj najważniejsze zadanie na dziś powyżej albo poproś JARVIS-a w czacie."}</p>
                {!showDoneTasks && (
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 8, minHeight: 44 }}
                    onClick={() => onAsk("Pomóż mi ułożyć 3 priorytetowe zadania na dziś i zapisz je.")}
                  >
                    ✨ Zaplanuj dzień z JARVIS-em
                  </button>
                )}
              </div>
            ) : (
              <div className="split-list">
                {visibleTasks.slice(0, 20).map((t) => (
                  <div key={t.id} className={`split-task-row${t.done ? " is-done" : ""}`}>
                    <button
                      type="button"
                      className={`split-check${t.done ? " on" : ""}`}
                      onClick={() => toggleTaskDone(t.id)}
                      aria-label={t.done ? `Cofnij wykonanie: ${t.title}` : `Oznacz jako wykonane: ${t.title}`}
                    >
                      {t.done && <Check size={13} strokeWidth={2.6} />}
                    </button>
                    <div className="split-task-main">
                      <span className="split-task-title">{t.title}</span>
                      {(t.due || t.category) && (
                        <span className="muted" style={{ fontSize: 11 }}>
                          {[t.due ? t.due.slice(0, 10) : "", t.category || ""].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className={`split-star${t.priority ? " on" : ""}`}
                      onClick={() => toggleTaskPriority(t.id)}
                      title="Priorytet"
                      aria-label="Przełącz priorytet"
                    >
                      <Star size={14} fill={t.priority ? "currentColor" : "none"} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "projects" && (
          <div className="split-stack">
            <div className="split-quick-form">
              <input
                value={projectDraft}
                onChange={(e) => setProjectDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addQuickProject()}
                placeholder="Nazwa nowego projektu…"
                aria-label="Nazwa nowego projektu"
              />
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                onClick={addQuickProject}
                disabled={!projectDraft.trim()}
              >
                <Plus size={15} aria-hidden="true" /> Utwórz
              </button>
            </div>

            <div className="split-subbar">
              <span className="muted" style={{ fontSize: 12 }}>
                Aktywny kontekst: <b>{projects.find((p) => p.id === activeProjectId)?.name || "Globalny"}</b>
              </span>
              {activeProjectId && (
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    store.setSettings({ activeProjectId: "" });
                    toast("Przełączono na kontekst globalny");
                  }}
                >
                  Wyłącz projekt
                </button>
              )}
            </div>

            {projects.length === 0 ? (
              <div className="split-empty-card">
                <p>Projekty grupują instrukcje, dokumenty i zadania. Gdy aktywujesz projekt, każda rozmowa w czacie zna jego kontekst.</p>
              </div>
            ) : (
              <div className="split-list">
                {projects.map((p) => {
                  const isAct = p.id === activeProjectId;
                  const count = openTasks.filter((t) => t.projectId === p.id).length;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`split-project-card${isAct ? " on" : ""}`}
                      onClick={() => {
                        store.setSettings({ activeProjectId: isAct ? "" : p.id });
                        toast(isAct ? "Kontekst: Globalny" : `Aktywny projekt: ${p.name}`);
                      }}
                    >
                      <div className="split-project-top">
                        <strong>{p.name}</strong>
                        <span className="muted num-tab" style={{ fontSize: 11.5 }}>{count} zadań</span>
                      </div>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {p.instructions ? p.instructions.slice(0, 96) : "Kliknij, aby ustawić jako aktywny kontekst czatu"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="split-quick-links">
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("forge")}>
                ⚒ Otwórz Jarvis Forge
              </button>
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("web")}>
                🌐 Kreator Stron WWW
              </button>
            </div>
          </div>
        )}

        {tab === "pulse" && (
          <div className="split-stack">
            <div className="split-kpi-grid">
              <button type="button" className="split-kpi-card" onClick={() => onChangeTab("tasks")}>
                <span className="muted">Otwarte zadania</span>
                <strong className="num-tab">{openTasks.length}</strong>
              </button>
              <button type="button" className="split-kpi-card" onClick={() => onOpenScreen("sales")}>
                <span className="muted">Klienci (CRM)</span>
                <strong className="num-tab">{leads.length}</strong>
              </button>
              <button type="button" className="split-kpi-card" onClick={() => onOpenScreen("finance")}>
                <span className="muted">Finanse netto</span>
                <strong className="num-tab">{financeTotal.toLocaleString("pl-PL")} zł</strong>
              </button>
              <button type="button" className="split-kpi-card" onClick={() => onOpenScreen("memory")}>
                <span className="muted">Pamięć faktów</span>
                <strong className="num-tab">{(store.data.memory || []).filter((m) => !m.invalid_at).length}</strong>
              </button>
            </div>

            {bestAction && (
              <div className="split-focus-card">
                <div className="split-focus-badge">⚡ NAJWAŻNIEJSZY RUCH TERAZ</div>
                <div className="split-focus-title">{bestAction.what}</div>
                <p className="muted" style={{ fontSize: 12.5, margin: "4px 0 10px" }}>{bestAction.why}</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen(bestAction.screen)}>
                    ▶ Otwórz teraz
                  </button>
                  <button type="button" className="btn" style={{ width: "auto", marginTop: 0, minHeight: 44 }} onClick={() => onAsk(bestAction.what)}>
                    💬 Zróbmy to w czacie
                  </button>
                </div>
              </div>
            )}

            {reminders.length > 0 && (
              <div className="split-section">
                <div className="split-sec-title">Nadchodzące przypomnienia</div>
                <div className="split-list">
                  {reminders.map((r) => (
                    <div key={r.id} className="split-reminder-row">
                      <span>🔔 {r.text}</span>
                      <span className="muted num-tab" style={{ fontSize: 11 }}>{r.at.replace("T", " ").slice(0, 16)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="split-quick-links">
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("flow")}>
                ⚡ Tryb Flow (Skupienie)
              </button>
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("soul")}>
                🪽 Anioł Stróż & Kompas
              </button>
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("growthDay")}>
                📅 Pełny Plan Dnia
              </button>
              <button type="button" className="btn" style={{ marginTop: 0, minHeight: 44 }} onClick={() => onOpenScreen("mind")}>
                🧠 Umysł JARVISA
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
