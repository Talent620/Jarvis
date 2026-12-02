import {
  Activity,
  Blocks,
  CheckSquare,
  Cpu,
  Crosshair,
  FolderKanban,
  Globe,
  Hammer,
  LayoutGrid,
  MessageSquare,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Phone,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wallet,
} from "lucide-react";
import { isDesktop } from "../lib/desktop";

export type SplitTab = "galaxy" | "gpu" | "integrations" | "tasks" | "projects" | "pulse";

export interface CommandRailStats {
  openTasks: number;
  projects: number;
  leads: number;
  memory: number;
  colabOnline: boolean;
  hasBrain: boolean;
  activeGoals?: number;
}

export interface CommandRailProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeScreen: string | null;
  splitOpen: boolean;
  splitTab: SplitTab;
  simpleMode: boolean;
  onToggleSimpleMode: () => void;
  onToggleSplit: (tab?: SplitTab) => void;
  onFocusChat: () => void;
  onOpenLive: () => void;
  onOpenScreen: (screenId: string) => void;
  onOpenMore: () => void;
  onOpenSettings: () => void;
  onOpenGuardian: () => void;
  onFoveatedInspect?: () => void;
  stats: CommandRailStats;
}

export default function CommandRail({
  collapsed,
  onToggleCollapse,
  activeScreen,
  splitOpen,
  splitTab,
  simpleMode,
  onToggleSimpleMode,
  onToggleSplit,
  onFocusChat,
  onOpenLive,
  onOpenScreen,
  onOpenMore,
  onOpenSettings,
  onOpenGuardian,
  onFoveatedInspect,
  stats,
}: CommandRailProps) {
  const isChatActive = !activeScreen;
  const desktopEnv = isDesktop();

  return (
    <aside
      className={`cmd-rail${collapsed ? " is-collapsed" : ""}`}
      aria-label="Pasek dowodzenia JARVIS"
    >
      <div className="cmd-rail-head">
        {!collapsed && (
          <div className="cmd-rail-brand">
            <span className={`cmd-rail-status-dot${stats.colabOnline ? " is-gpu" : stats.hasBrain ? " is-ok" : ""}`} />
            <span className="cmd-rail-title">HORIZON OS</span>
          </div>
        )}
        <button
          type="button"
          className="cmd-rail-collapse"
          onClick={onToggleCollapse}
          title={collapsed ? "Rozwiń pasek nawigacji (Ctrl+B)" : "Zwiń pasek nawigacji (Ctrl+B)"}
          aria-label={collapsed ? "Rozwiń pasek nawigacji" : "Zwiń pasek nawigacji"}
        >
          {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.9} /> : <PanelLeftClose size={16} strokeWidth={1.9} />}
        </button>
      </div>

      <nav className="cmd-rail-scroll" aria-label="Główne obszary">
        {!collapsed && <div className="cmd-rail-sec">PRZESTRZEŃ</div>}

        <button
          type="button"
          className={`cmd-rail-item${isChatActive && !splitOpen ? " on" : ""}`}
          onClick={onFocusChat}
          title="Czat główny"
        >
          <MessageSquare size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Czat</span>}
        </button>

        <button
          type="button"
          className="cmd-rail-item"
          onClick={onOpenLive}
          title="Rozmowa na żywo (głos Full-Duplex + Hologram 3D)"
        >
          <Phone size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Rozmowa Live</span>
              {stats.colabOnline && <span className="cmd-rail-badge is-live">GPU</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "galaxy" || (splitOpen && splitTab === "galaxy") ? " on" : ""}`}
          onClick={() => onToggleSplit("galaxy")}
          title="Galaktyka 3D — przestrzenna mapa wiedzy obok czatu"
        >
          <Orbit size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Galaktyka 3D</span>
              <span className="cmd-rail-badge is-accent">3D</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${splitOpen && splitTab === "gpu" ? " on" : ""}`}
          onClick={() => onToggleSplit("gpu")}
          title="Centrum GPU — uruchamiaj Google Colab i Modal bez wychodzenia z czatu"
        >
          <Cpu size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">GPU Hub</span>
              {stats.colabOnline && <span className="cmd-rail-badge is-live">ON</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "integrations" || (splitOpen && splitTab === "integrations") ? " on" : ""}`}
          onClick={() => onToggleSplit("integrations")}
          title="Centrum Połączeń — Ollama, Chmura, BrowserBridge, Poczta, Kalendarz, MCP"
        >
          <Blocks size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Integracje</span>}
        </button>

        {desktopEnv && onFoveatedInspect && (
          <button
            type="button"
            className="cmd-rail-item"
            onClick={onFoveatedInspect}
            title="SYMBIONT Ghost AR — zbadaj element pod kursorem myszy (384×384 px)"
          >
            <Crosshair size={17} strokeWidth={1.85} aria-hidden="true" />
            {!collapsed && (
              <>
                <span className="cmd-rail-label">Pod kursorem</span>
                <span className="cmd-rail-badge is-accent">AR</span>
              </>
            )}
          </button>
        )}

        {!collapsed && <div className="cmd-rail-sec">PRACA I AUTONOMIA</div>}

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "goalStatus" ? " on" : ""}`}
          onClick={() => onOpenScreen("goalStatus")}
          title="Centrum Autonomii — trwałe cele, dowody kroków, pauza i STOP"
        >
          <Target size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Autonomia</span>
              {Boolean(stats.activeGoals) && <span className="cmd-rail-badge is-live num-tab">{stats.activeGoals}</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${splitOpen && splitTab === "pulse" ? " on" : ""}`}
          onClick={() => onToggleSplit("pulse")}
          title="Puls Dnia — podsumowanie priorytetów obok czatu"
        >
          <Activity size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Puls Dnia</span>}
        </button>

        <div className="cmd-rail-row">
          <button
            type="button"
            className={`cmd-rail-item${activeScreen === "tasks" || (splitOpen && splitTab === "tasks") ? " on" : ""}`}
            onClick={() => onToggleSplit("tasks")}
            title="Zadania (panel obok czatu)"
          >
            <CheckSquare size={17} strokeWidth={1.85} aria-hidden="true" />
            {!collapsed && (
              <>
                <span className="cmd-rail-label">Zadania</span>
                {stats.openTasks > 0 && <span className="cmd-rail-badge num-tab">{stats.openTasks}</span>}
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "projects" || (splitOpen && splitTab === "projects") ? " on" : ""}`}
          onClick={() => onToggleSplit("projects")}
          title="Projekty i konteksty robocze"
        >
          <FolderKanban size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Projekty</span>
              {stats.projects > 0 && <span className="cmd-rail-badge num-tab">{stats.projects}</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "forge" ? " on" : ""}`}
          onClick={() => onOpenScreen("forge")}
          title="Jarvis Forge — autonomiczny inżynier kodu"
        >
          <Hammer size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Jarvis Forge</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "sales" ? " on" : ""}`}
          onClick={() => onOpenScreen("sales")}
          title="Klienci i Pulpit Sprzedaży (CRM)"
        >
          <Users size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Klienci (CRM)</span>
              {stats.leads > 0 && <span className="cmd-rail-badge num-tab">{stats.leads}</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "finance" ? " on" : ""}`}
          onClick={() => onOpenScreen("finance")}
          title="Finanse, projekty i marża"
        >
          <Wallet size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Finanse</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "web" ? " on" : ""}`}
          onClick={() => onOpenScreen("web")}
          title="Kreator Stron WWW (Site OS)"
        >
          <Globe size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Kreator Stron</span>}
        </button>
      </nav>

      <div className="cmd-rail-foot">
        <button
          type="button"
          className={`cmd-rail-item${splitOpen ? " on" : ""}`}
          onClick={() => onToggleSplit()}
          title={splitOpen ? "Zamknij panel obok czatu (Ctrl+\\)" : "Otwórz Split-View obok czatu (Ctrl+\\)"}
        >
          <PanelRight size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">{splitOpen ? "Zamknij Split" : "Split-View"}</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${!simpleMode ? " on" : ""}`}
          onClick={onToggleSimpleMode}
          title={simpleMode ? "Przełącz na Tryb Ekspert (wszystkie przełączniki AI naraz)" : "Przełącz na Tryb Prosty (czysty widok bez przytłoczenia)"}
        >
          <Sparkles size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <span className="cmd-rail-label">{simpleMode ? "Tryb: Prosty" : "Tryb: Ekspert"}</span>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "more" ? " on" : ""}`}
          onClick={onOpenMore}
          title="Centrum — wszystkie moduły w jednym miejscu"
        >
          <LayoutGrid size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Centrum</span>}
        </button>

        <div className="cmd-rail-foot-mini">
          <button
            type="button"
            className="cmd-rail-mini-btn"
            onClick={onOpenGuardian}
            title="Diagnoza i samonaprawa"
            aria-label="Diagnoza i samonaprawa"
          >
            <ShieldCheck size={16} strokeWidth={1.85} />
          </button>
          <button
            type="button"
            className="cmd-rail-mini-btn"
            onClick={onOpenSettings}
            title="Ustawienia"
            aria-label="Ustawienia"
          >
            <Settings size={16} strokeWidth={1.85} />
          </button>
        </div>
      </div>
    </aside>
  );
}
