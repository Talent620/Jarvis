/**
 * JARVIS Adaptive Command Center — Inteligentny Prawy Panel Kontekstowy (ContextInspectorPanel)
 *
 * Całkowicie ukrywany domyślnie w trybach Focus/Standard (0 px marnowania przestrzeni),
 * otwierany jednym kliknięciem, przypinany, maksymalizowany, o płynnej szerokości regulowanej myszą.
 * Zawiera 7 zakładek: PODGLĄD, PLAN, ZADANIA, NARZĘDZIA, DESKTOP, LOGI, DIAGNOSTYKA.
 * Wyświetla wyłącznie rzeczywiste dane aplikacji (zero fałszywych metryk CPU/RAM/GPU).
 */
import { useEffect, useState } from "react";
import {
  Activity,
  Check,
  CheckSquare,
  ExternalLink,
  HelpCircle,
  ListChecks,
  Maximize2,
  Minimize2,
  Monitor,
  Pin,
  PinOff,
  Plus,
  ScrollText,
  ShieldCheck,
  Star,
  Wrench,
  X,
} from "lucide-react";
import type { ChatMessage } from "../../types";
import {
  LAYOUT_PRESETS,
  applyLayoutPreset,
  setRightPanelPinned,
  setRightPanelTab,
  toggleMaximizeArea,
  type AdaptiveLayoutConfig,
  type RightInspectorTab,
} from "../../lib/adaptiveLayout";
import { listAutonomousTasks, pauseAutonomousTask, resumeAutonomousTask, subscribeAutonomousTasks } from "../../lib/autonomousTasks";
import { featureChecks } from "../../lib/healthCheck";
import { isDesktop } from "../../lib/desktop";
import { recentRoutes } from "../../lib/routeView";
import { describeActiveBrain, getColabStatus } from "../../lib/colabConnect";
import { store, uid } from "../../lib/store";
import { toast } from "../../lib/toast";
import {
  cancelToolExecution,
  listToolDiagnostics,
  listToolExecutions,
  retryToolExecution,
  subscribeToolStatus,
  type ToolExecutionRecord,
} from "../../lib/toolStatusStore";
import ZeroCostTelemetryRibbon from "./ZeroCostTelemetryRibbon";

export interface ContextInspectorPanelProps {
  layout: AdaptiveLayoutConfig;
  messages: ChatMessage[];
  busy: boolean;
  stepText?: string;
  activeScreen: string | null;
  onClose: () => void;
  onOpenScreen: (screenId: string) => void;
  onOpenHelp: (moduleId: string) => void;
  onOpenGuardian: () => void;
  onRunPrompt: (prompt: string) => void;
  onFoveatedInspect?: () => void;
}

const TABS: Array<{ id: RightInspectorTab; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "PODGLĄD", icon: Activity },
  { id: "plan", label: "PLAN", icon: ListChecks },
  { id: "tasks", label: "ZADANIA", icon: CheckSquare },
  { id: "tools", label: "NARZĘDZIA", icon: Wrench },
  { id: "desktop", label: "DESKTOP", icon: Monitor },
  { id: "logs", label: "LOGI", icon: ScrollText },
  { id: "diagnostics", label: "DIAGNOSTYKA", icon: ShieldCheck },
];

export default function ContextInspectorPanel({
  layout,
  messages,
  busy,
  stepText,
  activeScreen,
  onClose,
  onOpenScreen,
  onOpenHelp,
  onOpenGuardian,
  onRunPrompt,
  onFoveatedInspect,
}: ContextInspectorPanelProps) {
  const [storeTick, setStoreTick] = useState(0);
  const [taskDraft, setTaskDraft] = useState("");
  const [autoTasks, setAutoTasks] = useState(() => listAutonomousTasks());
  const [toolRuns, setToolRuns] = useState<ToolExecutionRecord[]>(() => listToolExecutions(16));

  useEffect(() => store.subscribe(() => setStoreTick((v) => v + 1)), []);
  useEffect(() => subscribeAutonomousTasks(setAutoTasks), []);
  useEffect(() => subscribeToolStatus(() => setToolRuns(listToolExecutions(16))), []);
  void storeTick;
  const toolDeps = listToolDiagnostics();

  const tab = layout.rightTab;
  const isMax = layout.maximizedArea === "right";
  const desktopEnv = isDesktop();
  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  const brain = describeActiveBrain(isOnline, getColabStatus(), store.settings);
  const activeProj = (store.data.projects || []).find((p) => p.id === store.settings.activeProjectId);

  const openTasks = (store.data.tasks || []).filter((t) => !t.done);
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const citations = lastAssistant?.citations || [];
  const routes = recentRoutes().slice(0, 12);
  const auditEntries = (store.data.audit || []).slice(-12).reverse();
  const healthItems = featureChecks();

  const addQuickTask = () => {
    const clean = taskDraft.trim();
    if (!clean) return;
    store.setData((d) => {
      d.tasks.unshift({
        id: uid(),
        title: clean,
        done: false,
        priority: false,
        projectId: store.settings.activeProjectId || undefined,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    setTaskDraft("");
    toast("Dodano zadanie ✓");
  };

  return (
    <aside
      className={`acc-right-panel${isMax ? " is-maximized" : ""}`}
      style={isMax ? undefined : { width: `${layout.rightWidth}px`, flexBasis: `${layout.rightWidth}px` }}
      aria-label="Inteligentny Panel Kontekstowy"
      data-testid="right-context-panel"
    >
      <div className="acc-panel-header">
        <div className="acc-panel-title-group">
          <span className="acc-panel-kicker">PANEL KONTEKSTOWY</span>
          <div className="acc-panel-actions">
            <button
              type="button"
              className={`acc-icon-square-btn${layout.rightPinned ? " is-active" : ""}`}
              onClick={() => setRightPanelPinned(!layout.rightPinned)}
              title={layout.rightPinned ? "Odepnij panel (może automatycznie podążać za kontekstem)" : "Przypnij panel i aktywną zakładkę"}
              aria-label={layout.rightPinned ? "Odepnij panel" : "Przypnij panel"}
              aria-pressed={layout.rightPinned}
              data-testid="right-panel-pin-btn"
            >
              {layout.rightPinned ? <Pin size={14} /> : <PinOff size={14} />}
            </button>
            <button
              type="button"
              className={`acc-icon-square-btn${isMax ? " is-active" : ""}`}
              onClick={() => toggleMaximizeArea("right")}
              title={isMax ? "Przywróć rozmiar panelu" : "Maksymalizuj prawy panel"}
              aria-label={isMax ? "Przywróć rozmiar" : "Maksymalizuj panel"}
              data-testid="right-panel-max-btn"
            >
              {isMax ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
            <button
              type="button"
              className="acc-icon-square-btn"
              onClick={() => onOpenHelp(activeScreen || "chat")}
              title="Jak używać bieżącego widoku?"
              aria-label="Pomoc kontekstowa"
            >
              <HelpCircle size={14} />
            </button>
            <button
              type="button"
              className="acc-icon-square-btn"
              onClick={onClose}
              title="Ukryj całkowicie prawy panel (Ctrl+Shift+I)"
              aria-label="Ukryj prawy panel"
              data-testid="right-panel-close-btn"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="acc-tab-strip" role="tablist" aria-label="Zakładki prawego panelu">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`right-tab-${t.id}`}
                className={`acc-tab-btn${active ? " is-active" : ""}`}
                onClick={() => setRightPanelTab(t.id)}
              >
                <Icon size={12} aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="acc-panel-body">
        {tab === "overview" && (
          <div className="acc-inspector-stack">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Aktywne środowisko pracy</strong>
                <span className={`acc-status-badge is-${brain.dot}`}>{brain.statusLabel}</span>
              </div>
              <div className="acc-kv-list">
                <div><span>Mózg AI</span><b>{brain.shortText}</b></div>
                <div><span>Projekt</span><b>{activeProj?.name || "Kontekst globalny"}</b></div>
                <div><span>Układ</span><b>{LAYOUT_PRESETS.find((p) => p.id === layout.preset)?.shortLabel || "Custom"}</b></div>
                <div><span>Rozmowa</span><b>{messages.length} wiadomości</b></div>
              </div>
            </div>

            {citations.length > 0 && (
              <div className="acc-card">
                <div className="acc-card-head">
                  <strong>Źródła ostatniej odpowiedzi ({citations.length})</strong>
                </div>
                <div className="acc-link-list">
                  {citations.slice(0, 6).map((c, idx) => (
                    <a key={`${c.url}-${idx}`} href={c.url} target="_blank" rel="noopener noreferrer" className="acc-source-link">
                      <span>[{idx + 1}] {c.title || c.url}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Szybkie układy przestrzeni</strong>
              </div>
              <div className="acc-preset-chips">
                {LAYOUT_PRESETS.filter((p) => p.id !== "custom").map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`acc-pill-btn${layout.preset === p.id ? " is-active" : ""}`}
                    onClick={() => applyLayoutPreset(p.id)}
                    title={p.description}
                  >
                    {p.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "plan" && (
          <div className="acc-inspector-stack">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Bieżący stan wykonania</strong>
                <span className="acc-status-badge">{busy ? "PRACUJE" : "GOTOWY"}</span>
              </div>
              <p className="acc-muted">
                {busy && stepText
                  ? `Aktualny krok: ${stepText}`
                  : "Brak aktywnego strumienia. Możesz uruchomić wieloetapowe zadanie przyciskiem Plan w kompozytorze."}
              </p>
              <div className="acc-row-actions">
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("goalStatus")}>
                  <ExternalLink size={12} /> Pełne Centrum Autonomii
                </button>
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("agentWorkspace")}>
                  Zespół Agentów DAG
                </button>
              </div>
            </div>

            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Zadania autonomiczne ({autoTasks.length})</strong>
              </div>
              {autoTasks.length === 0 ? (
                <p className="acc-muted">Brak zapisanych celów autonomicznych w tej sesji.</p>
              ) : (
                <div className="acc-mini-list">
                  {autoTasks.slice(0, 8).map((t) => (
                    <div key={t.id} className="acc-mini-row">
                      <div className="acc-mini-row-main">
                        <strong>{t.goal || t.id}</strong>
                        <span className="acc-muted">
                          {t.status}
                          {t.run ? ` · zweryfikowane ${t.run.verifiedSteps}/${t.run.steps.length}` : ` · checkpointy: ${t.checkpoints}`}
                        </span>
                      </div>
                      {(t.status === "RUNNING" || t.status === "PLANNING") && (
                        <button type="button" className="acc-pill-btn" onClick={() => void pauseAutonomousTask(t.id)}>
                          Pauza
                        </button>
                      )}
                      {t.status === "PAUSED" && (
                        <button type="button" className="acc-pill-btn" onClick={() => void resumeAutonomousTask(t.id)}>
                          Wznów
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "tasks" && (
          <div className="acc-inspector-stack">
            <div className="acc-inline-form">
              <input
                value={taskDraft}
                onChange={(e) => setTaskDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addQuickTask()}
                placeholder="Szybkie zadanie… (Enter)"
                aria-label="Dodaj szybkie zadanie"
              />
              <button type="button" className="acc-btn-primary" onClick={addQuickTask} disabled={!taskDraft.trim()}>
                <Plus size={14} /> Dodaj
              </button>
            </div>
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Otwarte zadania ({openTasks.length})</strong>
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("tasks")}>
                  Pełny widok
                </button>
              </div>
              {openTasks.length === 0 ? (
                <div className="acc-empty-inline">
                  <p className="acc-muted">Brak otwartych zadań.</p>
                  <button
                    type="button"
                    className="acc-pill-btn"
                    onClick={() => onRunPrompt("Zaproponuj 3 konkretne zadania priorytetowe na dziś na podstawie mojego kontekstu.")}
                  >
                    Poproś JARVIS-a o plan
                  </button>
                </div>
              ) : (
                <div className="acc-mini-list">
                  {openTasks.slice(0, 14).map((t) => (
                    <div key={t.id} className="acc-task-mini">
                      <button
                        type="button"
                        className="acc-task-check-btn"
                        aria-label={`Oznacz jako wykonane: ${t.title}`}
                        onClick={() =>
                          store.setData((d) => {
                            const found = d.tasks.find((x) => x.id === t.id);
                            if (found) { found.done = true; found.updatedAt = Date.now(); }
                          })
                        }
                      >
                        <Check size={12} />
                      </button>
                      <span className="acc-task-mini-title">{t.title}</span>
                      <button
                        type="button"
                        className={`acc-task-star-btn${t.priority ? " is-on" : ""}`}
                        aria-label="Przełącz priorytet"
                        onClick={() =>
                          store.setData((d) => {
                            const found = d.tasks.find((x) => x.id === t.id);
                            if (found) { found.priority = !found.priority; found.updatedAt = Date.now(); }
                          })
                        }
                      >
                        <Star size={12} fill={t.priority ? "currentColor" : "none"} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "tools" && (
          <div className="acc-inspector-stack">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Najczęściej używane narzędzia</strong>
              </div>
              <div className="acc-tool-grid">
                {[
                  { id: "browserOperator", label: "Browser Operator" },
                  { id: "forge", label: "Jarvis Forge" },
                  { id: "skillsManager", label: "Skille & MCP" },
                  { id: "electronicLab", label: "Electronic Lab" },
                  { id: "iotHub", label: "IoT & Druk 3D" },
                  { id: "web", label: "Kreator Stron" },
                  { id: "impuls", label: "ImPULS CMS" },
                  { id: "integrations", label: "Integracje" },
                ].map((tool) => (
                  <div key={tool.id} className="acc-tool-card">
                    <button type="button" className="acc-tool-open" onClick={() => onOpenScreen(tool.id)}>
                      {tool.label}
                    </button>
                    <button
                      type="button"
                      className="acc-tool-help"
                      onClick={() => onOpenHelp(tool.id)}
                      title={`Jak używać: ${tool.label}`}
                      aria-label={`Jak używać: ${tool.label}`}
                    >
                      ?
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="acc-card" data-testid="tool-diagnostics-card">
              <div className="acc-card-head">
                <strong>Dostępność zależności narzędzi</strong>
              </div>
              <div className="acc-mini-list">
                {toolDeps.map((dep) => (
                  <div key={dep.id} className="acc-mini-row">
                    <div className="acc-mini-row-main">
                      <strong>{dep.label}</strong>
                      <span className="acc-muted">{dep.detail}</span>
                    </div>
                    <span className={`smw-tool-status is-${dep.status.toLowerCase()}`}>{dep.status}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="acc-card" data-testid="tool-executions-card">
              <div className="acc-card-head">
                <strong>Ostatnie uruchomienia narzędzi ({toolRuns.length})</strong>
              </div>
              {toolRuns.length === 0 ? (
                <p className="acc-muted">Brak uruchomień narzędzi w tej sesji. Wyniki i błędy pojawią się tutaj na żywo.</p>
              ) : (
                <div className="acc-mini-list">
                  {toolRuns.slice(0, 10).map((r) => (
                    <div key={r.id} className="acc-mini-row smw-tool-run-row" data-testid={`tool-run-${r.toolId}`}>
                      <div className="acc-mini-row-main">
                        <strong>{r.label}</strong>
                        <span className="acc-muted">
                          {r.permissionLevel}
                          {typeof r.durationMs === "number" ? ` · ${r.durationMs} ms` : ""}
                          {r.missingDependency ? ` · Brak: ${r.missingDependency}` : ""}
                        </span>
                        {(r.outputPreview || r.errorDetail) && (
                          <span className="smw-tool-preview">
                            {r.errorDetail || r.outputPreview}
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                        <span className={`smw-tool-status is-${r.status.toLowerCase()}`}>{r.status}</span>
                        {r.canCancel && r.status === "Running" && (
                          <button type="button" className="acc-pill-btn" onClick={() => cancelToolExecution(r.id)}>
                            Anuluj
                          </button>
                        )}
                        {r.canRetry && (r.status === "Failed" || r.status === "Cancelled") && (
                          <button type="button" className="acc-pill-btn" onClick={() => void retryToolExecution(r.id)}>
                            Ponów
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "desktop" && (
          <div className="acc-inspector-stack">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Desktop Operator</strong>
                <span className={`acc-status-badge ${desktopEnv ? "is-ok" : "is-warn"}`}>
                  {desktopEnv ? "ELECTRON AKTYWNY" : "TRYB WEB (OGRANICZONY)"}
                </span>
              </div>
              <div className="acc-kv-list">
                <div><span>Profil autonomii</span><b>{store.settings.autonomyProfile || "STANDARD"}</b></div>
                <div><span>Zdalne GPU</span><b>{getColabStatus().state === "online" ? "Połączone" : "Tryb MANUAL / offline"}</b></div>
              </div>
              <div className="acc-row-actions">
                {desktopEnv && onFoveatedInspect && (
                  <button type="button" className="acc-btn-primary" onClick={onFoveatedInspect}>
                    Zbadaj pod kursorem (AR)
                  </button>
                )}
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("browserOperator")}>
                  Browser Operator
                </button>
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("forge")}>
                  Jarvis Forge
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "logs" && (
          <div className="acc-inspector-stack">
            {layout.recentActions.length > 0 && (
              <div className="acc-card">
                <div className="acc-card-head">
                  <strong>Ostatnie czynności UI ({layout.recentActions.length})</strong>
                </div>
                <div className="acc-mini-list">
                  {layout.recentActions.slice(0, 6).map((act) => (
                    <div key={act.id} className="acc-mini-row">
                      <span>{act.label}</span>
                      <span className="acc-muted">{new Date(act.at).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Historia routingu modeli ({routes.length})</strong>
              </div>
              {routes.length === 0 ? (
                <p className="acc-muted">Brak wywołań modeli w logu sesji.</p>
              ) : (
                <div className="acc-mini-list">
                  {routes.slice(0, 8).map((r, i) => (
                    <div key={`rt-${i}`} className="acc-mini-row">
                      <span className="acc-mini-row-main">
                        <b>{r.badge} {r.provider}</b>
                        <span className="acc-muted">{r.tier} · {r.outcome}</span>
                      </span>
                      <span className="acc-muted">{r.meta || r.when}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Dziennik audytu ({auditEntries.length})</strong>
              </div>
              {auditEntries.length === 0 ? (
                <p className="acc-muted">Brak zapisanych zdarzeń audytu.</p>
              ) : (
                <div className="acc-mini-list">
                  {auditEntries.slice(0, 8).map((a, idx) => (
                    <div key={`au-${idx}`} className="acc-mini-row">
                      <span>{a.tool}</span>
                      <span className="acc-muted">{a.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "diagnostics" && (
          <div className="acc-inspector-stack">
            <ZeroCostTelemetryRibbon compact />
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Kondycja modułów (dane rzeczywiste)</strong>
                <button type="button" className="acc-pill-btn" onClick={onOpenGuardian}>
                  Otwórz Strażnika
                </button>
              </div>
              <div className="acc-mini-list">
                {healthItems.slice(0, 8).map((item) => (
                  <div key={item.id} className="acc-mini-row">
                    <span>{item.title}</span>
                    <span className={`acc-status-badge is-${item.status}`}>{item.status.toUpperCase()}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="acc-card" data-testid="tool-diagnostics-card">
              <div className="acc-card-head">
                <strong>Dostępność zależności narzędzi</strong>
              </div>
              <div className="acc-mini-list">
                {toolDeps.map((dep) => (
                  <div key={dep.id} className="acc-mini-row">
                    <div className="acc-mini-row-main">
                      <strong>{dep.label}</strong>
                      <span className="acc-muted">{dep.detail}</span>
                    </div>
                    <span className={`smw-tool-status is-${dep.status.toLowerCase()}`}>{dep.status}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="acc-card" data-testid="tool-executions-card">
              <div className="acc-card-head">
                <strong>Ostatnie uruchomienia narzędzi ({toolRuns.length})</strong>
              </div>
              {toolRuns.length === 0 ? (
                <p className="acc-muted">Brak uruchomień narzędzi w tej sesji. Wyniki i błędy pojawią się tutaj na żywo.</p>
              ) : (
                <div className="acc-mini-list">
                  {toolRuns.slice(0, 10).map((r) => (
                    <div key={r.id} className="acc-mini-row smw-tool-run-row" data-testid={`tool-run-${r.toolId}`}>
                      <div className="acc-mini-row-main">
                        <strong>{r.label}</strong>
                        <span className="acc-muted">
                          {r.permissionLevel}
                          {typeof r.durationMs === "number" ? ` · ${r.durationMs} ms` : ""}
                          {r.missingDependency ? ` · Brak: ${r.missingDependency}` : ""}
                        </span>
                        {(r.outputPreview || r.errorDetail) && (
                          <span className="smw-tool-preview">
                            {r.errorDetail || r.outputPreview}
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                        <span className={`smw-tool-status is-${r.status.toLowerCase()}`}>{r.status}</span>
                        {r.canCancel && r.status === "Running" && (
                          <button type="button" className="acc-pill-btn" onClick={() => cancelToolExecution(r.id)}>
                            Anuluj
                          </button>
                        )}
                        {r.canRetry && (r.status === "Failed" || r.status === "Cancelled") && (
                          <button type="button" className="acc-pill-btn" onClick={() => void retryToolExecution(r.id)}>
                            Ponów
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
