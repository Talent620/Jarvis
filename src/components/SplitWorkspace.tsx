/**
 * JARVIS Adaptive Command Center — Wielopanelowy Split-View (2 lub 3 obszary równoległe)
 *
 * Umożliwia jednoczesną pracę na 2 lub 3 równoległych panelach (np. Czat + Zadania,
 * Czat + Przeglądarka + Plan, Czat + Terminal/Logi + Diagnostyka), zmianę proporcji myszą,
 * zamianę paneli miejscami, zamykanie pojedynczych obszarów, wybór modułu w każdym panelu
 * oraz szybkie kompozycje.
 */
import { Fragment, useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  Columns3,
  ExternalLink,
  HelpCircle,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  Star,
  X,
} from "lucide-react";
import { NeuralGalaxyCanvas } from "./NeuralGalaxy";
import IntegrationsHub from "./IntegrationsHub";
import ColabAutoControlCard from "./ColabAutoControlCard";
import ModalControlCard from "./ModalControlCard";
import ZeroCostTelemetryRibbon from "./workspace/ZeroCostTelemetryRibbon";
import ResizeSplitter from "./workspace/ResizeSplitter";
import { store, uid } from "../lib/store";
import { toast } from "../lib/toast";
import { nextBestAction } from "../lib/livingPulse";
import { listAutonomousTasks } from "../lib/autonomousTasks";
import { isDesktop } from "../lib/desktop";
import { recentRoutes } from "../lib/routeView";
import {
  SPLIT_MODULE_LABELS,
  addSplitPane,
  applySplitComboPreset,
  removeSplitPane,
  resizeSplitBoundary,
  setSplitPaneModule,
  swapSplitPanes,
  toggleMaximizeArea,
  useAdaptiveLayout,
  type SplitModuleId,
} from "../lib/adaptiveLayout";
import type { SplitTab } from "./CommandRail";

export interface SplitWorkspaceProps {
  tab: SplitTab;
  onChangeTab: (tab: SplitTab) => void;
  onClose: () => void;
  onAsk: (prompt: string) => void;
  onOpenScreen: (screenId: string) => void;
  onOpenHelp?: (moduleId: string) => void;
  onFoveatedInspect?: () => void;
}

const ALL_MODULES = Object.keys(SPLIT_MODULE_LABELS) as SplitModuleId[];

function toScreenTarget(mod: SplitModuleId): string {
  if (mod === "galaxy") return "galaxy";
  if (mod === "integrations") return "integrations";
  if (mod === "tasks") return "tasks";
  if (mod === "projects") return "projects";
  if (mod === "pulse") return "growthDay";
  if (mod === "browser") return "browserOperator";
  if (mod === "plan") return "goalStatus";
  if (mod === "memory") return "memory";
  if (mod === "desktop") return "forge";
  if (mod === "logs") return "audit";
  if (mod === "diagnostics") return "command-center";
  return "settings";
}

export default function SplitWorkspace({
  tab,
  onChangeTab,
  onClose,
  onAsk,
  onOpenScreen,
  onOpenHelp,
  onFoveatedInspect,
}: SplitWorkspaceProps) {
  const layout = useAdaptiveLayout();
  const [ver, setVer] = useState(0);
  const [taskDraft, setTaskDraft] = useState("");
  const [showDoneTasks, setShowDoneTasks] = useState(false);
  const [projectDraft, setProjectDraft] = useState("");

  useEffect(() => store.subscribe(() => setVer((v) => v + 1)), []);
  void ver;

  const panes = layout.split.panes;
  const stageWidthPx = typeof window !== "undefined" ? Math.max(700, window.innerWidth - layout.leftWidth - (layout.rightOpen ? layout.rightWidth : 0)) : 1200;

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
  const bestAction = (() => {
    try { return nextBestAction(store.data, Date.now()); } catch { return null; }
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

  const renderModuleBody = (mod: SplitModuleId) => {
    if (mod === "galaxy") {
      return <NeuralGalaxyCanvas embedded onAsk={onAsk} onOpenScreen={onOpenScreen} />;
    }
    if (mod === "integrations") {
      return <IntegrationsHub embedded onOpenSettings={() => onOpenScreen("settings")} />;
    }
    if (mod === "gpu") {
      return (
        <div className="split-stack">
          <div className="split-intro">
            <strong>Centrum Mocy GPU (bez wychodzenia z czatu)</strong>
            <p className="muted">Uruchamiaj Google Colab lub Modal Serverless tylko wtedy, gdy tego potrzebujesz.</p>
          </div>
          <ColabAutoControlCard compact />
          <ModalControlCard compact />
        </div>
      );
    }
    if (mod === "tasks") {
      return (
        <div className="split-stack">
          <div className="split-quick-form">
            <input
              value={taskDraft}
              onChange={(e) => setTaskDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addQuickTask()}
              placeholder="Nowe zadanie… (Enter aby dodać)"
              aria-label="Nowe zadanie"
            />
            <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0, minHeight: 44 }} onClick={addQuickTask} disabled={!taskDraft.trim()}>
              <Plus size={15} aria-hidden="true" /> Dodaj
            </button>
          </div>
          <div className="split-subbar">
            <div className="split-pills">
              <button type="button" className={`chip${!showDoneTasks ? " on" : ""}`} onClick={() => setShowDoneTasks(false)}>
                Otwarte ({openTasks.length})
              </button>
              <button type="button" className={`chip${showDoneTasks ? " on" : ""}`} onClick={() => setShowDoneTasks(true)}>
                Wykonane ({doneTasks.length})
              </button>
            </div>
            <button type="button" className="chip" onClick={() => onOpenScreen("tasks")}>
              <ExternalLink size={12} /> Zadania Pro
            </button>
          </div>
          {visibleTasks.length === 0 ? (
            <div className="split-empty-card">
              <p>{showDoneTasks ? "Brak ukończonych zadań." : "Brak otwartych zadań — dodaj zadanie powyżej lub poproś JARVIS-a."}</p>
            </div>
          ) : (
            <div className="split-list">
              {visibleTasks.slice(0, 18).map((t) => (
                <div key={t.id} className={`split-task-row${t.done ? " is-done" : ""}`}>
                  <button
                    type="button"
                    className={`split-check${t.done ? " on" : ""}`}
                    onClick={() => store.setData((d) => { const f = d.tasks.find((x) => x.id === t.id); if (f) { f.done = !f.done; f.updatedAt = Date.now(); } })}
                    aria-label={t.done ? `Cofnij: ${t.title}` : `Wykonano: ${t.title}`}
                  >
                    {t.done && <Check size={13} strokeWidth={2.6} />}
                  </button>
                  <div className="split-task-main">
                    <span className="split-task-title">{t.title}</span>
                  </div>
                  <button
                    type="button"
                    className={`split-star${t.priority ? " on" : ""}`}
                    onClick={() => store.setData((d) => { const f = d.tasks.find((x) => x.id === t.id); if (f) { f.priority = !f.priority; f.updatedAt = Date.now(); } })}
                    aria-label="Priorytet"
                  >
                    <Star size={14} fill={t.priority ? "currentColor" : "none"} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }
    if (mod === "projects") {
      return (
        <div className="split-stack">
          <div className="split-quick-form">
            <input
              value={projectDraft}
              onChange={(e) => setProjectDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addQuickProject()}
              placeholder="Nazwa nowego projektu…"
              aria-label="Nazwa nowego projektu"
            />
            <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0, minHeight: 44 }} onClick={addQuickProject} disabled={!projectDraft.trim()}>
              <Plus size={15} /> Utwórz
            </button>
          </div>
          <div className="split-list">
            {projects.length === 0 ? (
              <div className="split-empty-card"><p>Projekty grupują instrukcje, pliki i zadania.</p></div>
            ) : (
              projects.map((p) => {
                const isAct = p.id === activeProjectId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`split-project-card${isAct ? " on" : ""}`}
                    onClick={() => store.setSettings({ activeProjectId: isAct ? "" : p.id })}
                  >
                    <div className="split-project-top">
                      <strong>{p.name}</strong>
                      <span className="muted num-tab">{openTasks.filter((t) => t.projectId === p.id).length} zadań</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      );
    }
    if (mod === "pulse") {
      return (
        <div className="split-stack">
          <div className="split-kpi-grid">
            <button type="button" className="split-kpi-card" onClick={() => setSplitPaneModule(0, "tasks")}>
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
              <p className="muted">{bestAction.why}</p>
            </div>
          )}
        </div>
      );
    }
    if (mod === "desktop") {
      const desktopEnv = isDesktop();
      return (
        <div className="split-stack">
          <div className="acc-card">
            <div className="acc-card-head">
              <strong>Desktop Operator</strong>
              <span className={`acc-status-badge ${desktopEnv ? "is-ok" : "is-warn"}`}>
                {desktopEnv ? "ELECTRON GOTOWY" : "TRYB WEB"}
              </span>
            </div>
            <p className="acc-muted">Sterowanie oknami, kursorem, terminalem oraz podgląd ekranu bez opuszczania rozmowy.</p>
            <div className="acc-row-actions">
              {desktopEnv && onFoveatedInspect && (
                <button type="button" className="acc-btn-primary" onClick={onFoveatedInspect}>
                  <Monitor size={14} /> Pod kursorem (AR)
                </button>
              )}
              <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("hud")}>Podgląd / Wizja</button>
              <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("forge")}>Jarvis Forge</button>
            </div>
          </div>
        </div>
      );
    }
    if (mod === "browser") {
      return (
        <div className="split-stack">
          <div className="acc-card">
            <div className="acc-card-head">
              <strong>Przeglądarka &amp; Research WWW</strong>
            </div>
            <p className="acc-muted">Otwórz izolowany Browser Operator (Playwright) do automatyzacji kart, formularzy i porównań ofert.</p>
            <div className="acc-row-actions">
              <button type="button" className="acc-btn-primary" onClick={() => onOpenScreen("browserOperator")}>
                Otwórz Browser Operator
              </button>
              <button type="button" className="acc-pill-btn" onClick={() => onAsk("Przeprowadź szybki research w sieci i wypisz najważniejsze źródła.")}>
                Zleć research w czacie
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (mod === "plan") {
      const auto = listAutonomousTasks();
      return (
        <div className="split-stack">
          <div className="acc-card">
            <div className="acc-card-head">
              <strong>Plan i cele autonomiczne ({auto.length})</strong>
              <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("goalStatus")}>Pełne Centrum</button>
            </div>
            {auto.length === 0 ? (
              <p className="acc-muted">Brak uruchomionych zadań wieloetapowych. Włącz „Plan” przy polu rozmowy.</p>
            ) : (
              <div className="acc-mini-list">
                {auto.slice(0, 8).map((a) => (
                  <div key={a.id} className="acc-mini-row">
                    <span>{a.goal || a.id}</span>
                    <span className="acc-status-badge">{a.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }
    if (mod === "memory") {
      const facts = (store.data.memory || []).filter((m) => !m.invalid_at).slice(0, 12);
      return (
        <div className="split-stack">
          <div className="acc-card">
            <div className="acc-card-head">
              <strong>Pamięć i Fakty ({facts.length})</strong>
              <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("memory")}>Zarządzaj</button>
            </div>
            {facts.length === 0 ? (
              <p className="acc-muted">Brak zapisanych faktów w pamięci długotrwałej.</p>
            ) : (
              <div className="acc-mini-list">
                {facts.map((f) => (
                  <div key={f.id} className="acc-mini-row">
                    <span><b>{f.key}:</b> {f.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }
    if (mod === "logs") {
      const routes = recentRoutes().slice(0, 12);
      return (
        <div className="split-stack">
          <div className="acc-card">
            <div className="acc-card-head"><strong>Logi routingu ({routes.length})</strong></div>
            {routes.length === 0 ? (
              <p className="acc-muted">Brak wpisów routingu w bieżącej sesji.</p>
            ) : (
              <div className="acc-mini-list">
                {routes.map((r, idx) => (
                  <div key={`sl-${idx}`} className="acc-mini-row">
                    <span><b>{r.badge} {r.provider}</b> · {r.tier} ({r.outcome})</span>
                    <span className="acc-muted">{r.meta || r.when}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="split-stack">
        <ZeroCostTelemetryRibbon compact />
        <div className="acc-row-actions">
          <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("command-center")}>Command Center 3.0</button>
          <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("guardian")}>Strażnik / Diagnostyka</button>
        </div>
      </div>
    );
  };

  const singleSelectedTab = tab;
  void singleSelectedTab;

  const clusterRatio = panes.reduce((sum, p) => sum + p.ratio, 0);

  return (
    <div
      className="acc-split-cluster"
      style={{ flex: `${clusterRatio} 1 0%` }}
      data-testid="split-workspace-cluster"
    >
      {panes.map((pane, idx) => {
        const areaId = idx === 0 ? "split-0" : "split-1";
        const isMax = layout.maximizedArea === areaId;
        if (layout.maximizedArea && layout.maximizedArea !== areaId) {
          return null;
        }
        return (
          <Fragment key={pane.id}>
            <ResizeSplitter
              orientation="vertical"
              label={idx === 0 ? "Zmień szerokość między rozmową a Split-View" : "Zmień proporcje między panelami Split-View"}
              currentValue={pane.ratio}
              minValue={20}
              maxValue={65}
              unitLabel="%"
              testId={`split-splitter-${idx}`}
              onDeltaResize={(delta) => resizeSplitBoundary(idx === 0 ? 0 : 1, delta, stageWidthPx)}
              onReset={() => applySplitComboPreset(panes.map((p) => p.module))}
            />
            <section
              className={`split-dock acc-split-pane${isMax ? " is-maximized" : ""}`}
              style={isMax ? undefined : { flex: `${pane.ratio} 1 0%`, minWidth: 280 }}
              aria-label={`Panel Split-View ${idx + 1}: ${SPLIT_MODULE_LABELS[pane.module]}`}
              data-testid={`split-pane-${idx}`}
            >
              <div className="split-dock-head">
                <div className="acc-split-select-wrap">
                  <select
                    value={pane.module}
                    aria-label={`Wybierz moduł dla obszaru ${idx + 1}`}
                    data-testid={`split-module-select-${idx}`}
                    className="acc-split-select"
                    onChange={(e) => {
                      const mod = e.target.value as SplitModuleId;
                      setSplitPaneModule(idx, mod);
                      if (idx === 0 && (mod === "galaxy" || mod === "gpu" || mod === "integrations" || mod === "tasks" || mod === "projects" || mod === "pulse")) {
                        onChangeTab(mod);
                      }
                    }}
                  >
                    {ALL_MODULES.map((m) => (
                      <option key={m} value={m}>
                        {SPLIT_MODULE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="split-dock-actions">
                  {panes.length < 2 && (
                    <button
                      type="button"
                      className="split-head-btn"
                      onClick={() => addSplitPane("plan")}
                      title="Dodaj 3. równoległy obszar Split-View"
                      aria-label="Dodaj trzeci obszar"
                      data-testid="split-add-third-btn"
                    >
                      <Columns3 size={14} />
                    </button>
                  )}
                  {panes.length === 2 && idx === 0 && (
                    <button
                      type="button"
                      className="split-head-btn"
                      onClick={() => swapSplitPanes(0, 1)}
                      title="Zamień panele Split-View miejscami"
                      aria-label="Zamień panele miejscami"
                      data-testid="split-swap-btn"
                    >
                      <ArrowLeftRight size={14} />
                    </button>
                  )}
                  {onOpenHelp && (
                    <button
                      type="button"
                      className="split-head-btn"
                      onClick={() => onOpenHelp(toScreenTarget(pane.module))}
                      title="Jak używać tego modułu?"
                      aria-label="Pomoc"
                    >
                      <HelpCircle size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="split-head-btn"
                    onClick={() => toggleMaximizeArea(areaId)}
                    title={isMax ? "Przywróć rozmiar" : "Maksymalizuj obszar"}
                    aria-label={isMax ? "Przywróć" : "Maksymalizuj"}
                  >
                    {isMax ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                  <button
                    type="button"
                    className="split-head-btn"
                    onClick={() => onOpenScreen(toScreenTarget(pane.module))}
                    title="Otwórz pełny ekran modułu"
                    aria-label="Pełny widok"
                  >
                    <ExternalLink size={13} />
                  </button>
                  <button
                    type="button"
                    className="split-head-btn"
                    onClick={() => (panes.length > 1 ? removeSplitPane(idx) : onClose())}
                    title={panes.length > 1 ? "Zamknij ten obszar" : "Zamknij Split-View (Ctrl+\\)"}
                    aria-label="Zamknij obszar"
                    data-testid={`split-close-btn-${idx}`}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              {idx === 0 && (
                <div className="acc-split-combos" aria-label="Szybkie układy Split-View">
                  <button type="button" className="acc-combo-chip" onClick={() => applySplitComboPreset(["tasks"])}>
                    Czat + Zadania
                  </button>
                  <button type="button" className="acc-combo-chip" onClick={() => applySplitComboPreset(["desktop"])}>
                    Czat + Desktop
                  </button>
                  <button type="button" className="acc-combo-chip" onClick={() => applySplitComboPreset(["browser", "plan"])}>
                    3 panele: Przeglądarka + Plan
                  </button>
                  <button type="button" className="acc-combo-chip" onClick={() => applySplitComboPreset(["logs", "diagnostics"])}>
                    3 panele: Logi + Diagnostyka
                  </button>
                </div>
              )}

              <div className="split-dock-body">{renderModuleBody(pane.module)}</div>
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}
