/**
 * JARVIS 7.0 — ModuleWindowHost (standalone okno modułu `#module/<moduleId>`)
 *
 * Hostuje dowolny moduł z windowRegistry w niezależnym oknie Electrona,
 * dzieląc z oknem głównym pamięć, sklep danych (windowSyncBus), politykę 0,00 PLN
 * i bezpieczny preload. Zero duplikacji backendu ani demonów tła.
 *
 * 100% ES2019 safe.
 */
import { Suspense, useEffect, useState } from "react";
import { Home, Layers, Maximize2, ShieldCheck } from "lucide-react";
import ErrorBoundary from "./ErrorBoundary";
import ScreenSkeleton from "./ScreenSkeleton";
import WindowManagerPopover from "./workspace/WindowManagerPopover";
import {
  controlModuleWindowOnPc,
  desktop,
  focusModuleWindowOnPc,
  isDesktop,
} from "../lib/desktop";
import { lazyWithRetry } from "../lib/faultShield";
import {
  canonicalWindowModuleId,
  getWindowModuleMeta,
  useMultiWindowPrefs,
  useOpenWindowsList,
  type UiScalePct,
} from "../lib/windowRegistry";

const TaskHub = lazyWithRetry(() => import("./TaskHub"));
const Projects = lazyWithRetry(() => import("./Projects"));
const SalesCrm = lazyWithRetry(() => import("./SalesCrm"));
const FinancialDashboard = lazyWithRetry(() => import("./FinancialDashboard"));
const WorldBrainWorkspace = lazyWithRetry(() => import("./WorldBrainWorkspace"));
const Mind = lazyWithRetry(() => import("./Mind"));
const BrowserOperatorWorkspace = lazyWithRetry(() => import("./BrowserOperatorWorkspace"));
const AgentWorkspace = lazyWithRetry(() => import("./AgentWorkspace"));
const GoalStatusPanel = lazyWithRetry(() => import("./GoalStatusPanel"));
const GrowthDayPanel = lazyWithRetry(() => import("./GrowthDayPanel"));
const FlowCockpit = lazyWithRetry(() => import("./FlowCockpit"));
const AuditLog = lazyWithRetry(() => import("./AuditLog"));
const ImpulsCenter = lazyWithRetry(() => import("./ImpulsCenter"));
const WebStudio = lazyWithRetry(() => import("./WebStudio"));
const ElectronicLabWorkspace = lazyWithRetry(() => import("./ElectronicLabWorkspace"));
const IotAndPrintWorkspace = lazyWithRetry(() => import("./IotAndPrintWorkspace"));
const IntegrationsHub = lazyWithRetry(() => import("./IntegrationsHub"));
const SkillsManagerWorkspace = lazyWithRetry(() => import("./SkillsManagerWorkspace"));
const MemoryCenter = lazyWithRetry(() => import("./MemoryCenter"));
const Guardian = lazyWithRetry(() => import("./Guardian"));
const JarvisCommandCenter = lazyWithRetry(() => import("./JarvisCommandCenter"));
const MissionControlWorkspace = lazyWithRetry(() => import("./MissionControlWorkspace"));
const CostPanel = lazyWithRetry(() => import("./CostPanel"));
const SettingsPanel = lazyWithRetry(() => import("./Settings"));
const PortableProfileCenter = lazyWithRetry(() => import("./PortableProfileCenter"));
const AetherOmniverseWorkspace = lazyWithRetry(() => import("./AetherOmniverseWorkspace"));
const ShowcaseWorkspace = lazyWithRetry(() => import("./ShowcaseWorkspace"));
const Recall = lazyWithRetry(() => import("./Recall"));
const ChatHistory = lazyWithRetry(() => import("./ChatHistory"));
const ArturCloudControl = lazyWithRetry(() => import("./ArturCloudControl"));
const ForgeWorkspace = lazyWithRetry(() => import("./ForgeWorkspace"));

export interface ModuleWindowHostProps {
  moduleId: string;
}

export default function ModuleWindowHost({ moduleId }: ModuleWindowHostProps) {
  const canonical = canonicalWindowModuleId(moduleId) || moduleId;
  const meta = getWindowModuleMeta(canonical);
  const windows = useOpenWindowsList();
  const [prefs, updatePrefs] = useMultiWindowPrefs();
  const [winMgrOpen, setWinMgrOpen] = useState(false);
  const [activeMod, setActiveMod] = useState(canonical);

  useEffect(() => {
    setActiveMod(canonical);
  }, [canonical]);

  useEffect(() => {
    const title = meta ? `JARVIS · ${meta.label}` : `JARVIS · ${activeMod}`;
    if (typeof document !== "undefined") document.title = title;
  }, [meta, activeMod]);

  useEffect(() => {
    const d = desktop();
    if (!d || !d.onModuleNavigate) return;
    return d.onModuleNavigate((payload) => {
      const next = canonicalWindowModuleId(payload.moduleId);
      if (next) setActiveMod(next);
    });
  }, []);

  const closeOrReturn = () => {
    if (isDesktop()) {
      void controlModuleWindowOnPc(activeMod, "close");
    } else if (typeof window !== "undefined") {
      window.location.hash = "";
    }
  };

  const focusMain = () => {
    if (isDesktop()) {
      void focusModuleWindowOnPc("main");
    } else if (typeof window !== "undefined") {
      window.location.hash = "";
    }
  };

  const renderModule = () => {
    const commonClose = closeOrReturn;
    if (activeMod === "forge") return <ForgeWorkspace standalone onClose={commonClose} />;
    if (activeMod === "tasks") return <TaskHub onClose={commonClose} />;
    if (activeMod === "projects") return <Projects onClose={commonClose} />;
    if (activeMod === "sales") return <SalesCrm initialTab="actionable" onClose={commonClose} />;
    if (activeMod === "finance") return <FinancialDashboard onClose={commonClose} />;
    if (activeMod === "worldBrain") return <WorldBrainWorkspace onClose={commonClose} />;
    if (activeMod === "mind") return <Mind onClose={commonClose} />;
    if (activeMod === "browserOperator") return <BrowserOperatorWorkspace onClose={commonClose} />;
    if (activeMod === "agentWorkspace") return <AgentWorkspace onClose={commonClose} />;
    if (activeMod === "goalStatus") return <GoalStatusPanel onClose={commonClose} />;
    if (activeMod === "growthDay") return <GrowthDayPanel onClose={commonClose} />;
    if (activeMod === "flow") return <FlowCockpit onClose={commonClose} />;
    if (activeMod === "audit") return <AuditLog onClose={commonClose} />;
    if (activeMod === "impuls") return <ImpulsCenter onClose={commonClose} />;
    if (activeMod === "web") return <WebStudio onClose={commonClose} />;
    if (activeMod === "electronicLab") return <ElectronicLabWorkspace onClose={commonClose} />;
    if (activeMod === "iotHub") return <IotAndPrintWorkspace onClose={commonClose} />;
    if (activeMod === "integrations") {
      return (
        <IntegrationsHub
          onClose={commonClose}
          onOpenSettings={() => setActiveMod("settings")}
        />
      );
    }
    if (activeMod === "skillsManager") return <SkillsManagerWorkspace onClose={commonClose} />;
    if (activeMod === "memory") return <MemoryCenter onClose={commonClose} />;
    if (activeMod === "guardian") return <Guardian onClose={commonClose} />;
    if (activeMod === "command-center") {
      return (
        <div className="ows-embedded-workspace">
          <JarvisCommandCenter
            onOpenLive={focusMain}
            onOpenCloudControl={() => setActiveMod("cloud-control")}
            onOpenSettings={() => setActiveMod("settings")}
          />
        </div>
      );
    }
    if (activeMod === "cloud-control") {
      return (
        <div className="ows-embedded-workspace">
          <ArturCloudControl onOpenColabSettings={() => setActiveMod("settings")} />
        </div>
      );
    }
    if (activeMod === "missionControl") return <MissionControlWorkspace onClose={commonClose} />;
    if (activeMod === "costs") return <CostPanel onClose={commonClose} />;
    if (activeMod === "settings") return <SettingsPanel onClose={commonClose} />;
    if (activeMod === "portableProfile") return <PortableProfileCenter onClose={commonClose} />;
    if (activeMod === "aether") return <AetherOmniverseWorkspace onClose={commonClose} />;
    if (activeMod === "showcase") return <ShowcaseWorkspace onClose={commonClose} />;
    if (activeMod === "recall") return <Recall onClose={commonClose} />;
    if (activeMod === "history") return <ChatHistory activeId="" onOpen={focusMain} onClose={commonClose} />;

    return (
      <div className="smw-module-missing" data-testid="module-window-missing">
        <h3>Nieznany moduł okna: {activeMod}</h3>
        <p>Wróć do głównego okna JARVIS, aby wybrać obsługiwany moduł.</p>
        <button type="button" className="smw-action-btn is-accent" onClick={focusMain}>
          Przejdź do głównego okna
        </button>
      </div>
    );
  };

  const activeMeta = getWindowModuleMeta(activeMod);

  return (
    <div className="smw-module-window" data-testid={`module-window-${activeMod}`}>
      <header className="smw-module-chrome" aria-label="Pasek okna modułu JARVIS">
        <div className="smw-module-chrome-left">
          <span className="smw-module-brand-dot" aria-hidden="true" />
          <strong className="smw-module-chrome-title">
            {activeMeta ? activeMeta.label : activeMod}
          </strong>
          <span className="smw-module-chrome-badge">
            {activeMeta ? activeMeta.group : "Moduł JARVIS"}
          </span>
          <span className="smw-cost-pill" title="Twarda ochrona kosztowa 0,00 PLN">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>0,00 PLN</span>
          </span>
        </div>

        <div className="smw-module-chrome-right">
          <div className="smw-seg-group" role="group" aria-label="Skala czytelności">
            {([100, 110, 125] as UiScalePct[]).map((sc) => (
              <button
                key={sc}
                type="button"
                className={`smw-seg-btn${prefs.uiScale === sc ? " is-active" : ""}`}
                aria-pressed={prefs.uiScale === sc}
                onClick={() => updatePrefs({ uiScale: sc })}
              >
                {sc}%
              </button>
            ))}
          </div>

          <button
            type="button"
            className="smw-action-btn"
            onClick={() => setWinMgrOpen(true)}
            data-testid="module-winmgr-btn"
            title="Pokaż wszystkie otwarte okna JARVIS"
          >
            <Layers size={14} aria-hidden="true" />
            <span>Okna ({windows.length})</span>
          </button>

          {isDesktop() && (
            <button
              type="button"
              className="smw-action-btn"
              onClick={() => void controlModuleWindowOnPc(activeMod, "toggle_maximize")}
              title="Maksymalizuj / przywróć okno"
              aria-label="Maksymalizuj okno"
            >
              <Maximize2 size={14} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className="smw-action-btn is-accent"
            onClick={focusMain}
            data-testid="module-focus-main-btn"
          >
            <Home size={14} aria-hidden="true" />
            <span>Okno główne</span>
          </button>
        </div>
      </header>

      <main className="smw-module-body">
        <ErrorBoundary>
          <Suspense fallback={<ScreenSkeleton />}>
            {renderModule()}
          </Suspense>
        </ErrorBoundary>
      </main>

      <WindowManagerPopover
        open={winMgrOpen}
        onClose={() => setWinMgrOpen(false)}
        onOpenInCurrent={(nextId) => setActiveMod(nextId)}
      />
    </div>
  );
}
