/**
 * JARVIS Adaptive Command Center — Regulowany Dolny Panel Roboczy (BottomWorkbenchDrawer)
 *
 * Zapewnia wygodny podgląd aktywności, logów routingu, paska telemetrii 0.00 PLN
 * (wyłączonego z błędnej prawej kolumny!) oraz szybkich poleceń bez zasłaniania rozmowy.
 */
import { Activity, Cpu, Maximize2, Minimize2, ScrollText, Terminal, X } from "lucide-react";
import {
  setBottomPanelTab,
  toggleMaximizeArea,
  type AdaptiveLayoutConfig,
  type BottomDrawerTab,
} from "../../lib/adaptiveLayout";
import { KEYBOARD_SHORTCUTS_LIST } from "../../lib/moduleHelpCatalog";
import { recentRoutes } from "../../lib/routeView";
import { store } from "../../lib/store";
import ZeroCostTelemetryRibbon from "./ZeroCostTelemetryRibbon";

export interface BottomWorkbenchDrawerProps {
  layout: AdaptiveLayoutConfig;
  onClose: () => void;
  onOpenScreen: (screenId: string) => void;
  onRunPrompt: (prompt: string) => void;
}

const TABS: Array<{ id: BottomDrawerTab; label: string; icon: typeof Activity }> = [
  { id: "activity", label: "Aktywność", icon: Activity },
  { id: "logs", label: "Logi & Routing", icon: ScrollText },
  { id: "telemetry", label: "Telemetria 0 PLN", icon: Cpu },
  { id: "commands", label: "Skróty & Komendy", icon: Terminal },
];

export default function BottomWorkbenchDrawer({
  layout,
  onClose,
  onOpenScreen,
  onRunPrompt,
}: BottomWorkbenchDrawerProps) {
  const isMax = layout.maximizedArea === "bottom";
  const tab = layout.bottomTab;
  const routes = recentRoutes().slice(0, 10);
  const audit = (store.data.audit || []).slice(-10).reverse();

  return (
    <section
      className={`acc-bottom-drawer${isMax ? " is-maximized" : ""}`}
      style={isMax ? undefined : { height: `${layout.bottomHeight}px`, flexBasis: `${layout.bottomHeight}px` }}
      aria-label="Dolny Panel Roboczy JARVIS"
      data-testid="bottom-workbench-drawer"
    >
      <div className="acc-bottom-head">
        <div className="acc-bottom-tabs" role="tablist" aria-label="Zakładki dolnego panelu">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`bottom-tab-${t.id}`}
                className={`acc-tab-btn${active ? " is-active" : ""}`}
                onClick={() => setBottomPanelTab(t.id)}
              >
                <Icon size={12} aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="acc-panel-actions">
          <button
            type="button"
            className={`acc-icon-square-btn${isMax ? " is-active" : ""}`}
            onClick={() => toggleMaximizeArea("bottom")}
            title={isMax ? "Przywróć wysokość panelu" : "Maksymalizuj dolny panel"}
            aria-label={isMax ? "Przywróć wysokość" : "Maksymalizuj panel dolny"}
          >
            {isMax ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            className="acc-icon-square-btn"
            onClick={onClose}
            title="Ukryj dolny panel (Ctrl+J)"
            aria-label="Ukryj dolny panel"
            data-testid="bottom-panel-close-btn"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="acc-bottom-body">
        {tab === "activity" && (
          <div className="acc-bottom-grid">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Ostatnie czynności nawigacji</strong>
              </div>
              {layout.recentActions.length === 0 ? (
                <p className="acc-muted">Klikaj moduły i polecenia — tutaj pojawi się szybka oś powrotu.</p>
              ) : (
                <div className="acc-preset-chips">
                  {layout.recentActions.slice(0, 8).map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      className="acc-pill-btn"
                      onClick={() => {
                        if (act.kind === "screen") onOpenScreen(act.target);
                      }}
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Dziennik audytu ({audit.length})</strong>
              </div>
              {audit.length === 0 ? (
                <p className="acc-muted">Brak zdarzeń w bieżącej sesji.</p>
              ) : (
                <div className="acc-mini-list">
                  {audit.slice(0, 4).map((a, idx) => (
                    <div key={`ba-${idx}`} className="acc-mini-row">
                      <span>{a.tool}{a.output ? ` · ${a.output.slice(0, 60)}` : ""}</span>
                      <span className="acc-muted">{a.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "logs" && (
          <div className="acc-card">
            <div className="acc-card-head">
              <strong>Logi routingu modeli ({routes.length})</strong>
            </div>
            {routes.length === 0 ? (
              <p className="acc-muted">Wyślij zapytanie w czacie, aby zobaczyć rzeczywisty dobór modelu i czas odpowiedzi.</p>
            ) : (
              <div className="acc-mini-list">
                {routes.map((r, i) => (
                  <div key={`bl-${i}`} className="acc-mini-row">
                    <span>
                      <b>{r.badge} {r.provider}</b> · {r.kind} · {r.outcome}
                    </span>
                    <span className="acc-muted">{r.meta || r.when}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "telemetry" && <ZeroCostTelemetryRibbon compact />}

        {tab === "commands" && (
          <div className="acc-bottom-grid">
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Bezpieczne szybkie polecenia</strong>
              </div>
              <div className="acc-preset-chips">
                <button type="button" className="acc-pill-btn" onClick={() => onRunPrompt("Podsumuj moje otwarte zadania i projekty.")}>
                  Podsumuj zadania
                </button>
                <button type="button" className="acc-pill-btn" onClick={() => onRunPrompt("Sprawdź stan integracji i dostępnych modeli AI.")}>
                  Status AI
                </button>
                <button type="button" className="acc-pill-btn" onClick={() => onOpenScreen("command-center")}>
                  Command Center
                </button>
              </div>
            </div>
            <div className="acc-card">
              <div className="acc-card-head">
                <strong>Skróty układu</strong>
              </div>
              <div className="acc-mini-list">
                {KEYBOARD_SHORTCUTS_LIST.slice(0, 5).map((sc) => (
                  <div key={sc.keys} className="acc-mini-row">
                    <kbd className="acc-kbd">{sc.keys}</kbd>
                    <span>{sc.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
