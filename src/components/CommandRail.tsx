import { useEffect, useState } from "react";
import {
  Activity,
  Blocks,
  Bot,
  Brain,
  Briefcase,
  CheckSquare,
  Clock,
  Cpu,
  Crosshair,
  FolderKanban,
  Globe,
  Hammer,
  HardDrive,
  LayoutGrid,
  MessageSquare,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Phone,
  Puzzle,
  Radio,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Users,
  Wallet,
} from "lucide-react";
import { isDesktop } from "../lib/desktop";
import { evaluateFeatureGate } from "../lib/readinessGate";
import { toast } from "../lib/toast";
import { screenLabel } from "../lib/workspaceNav";
import { listFavorites, listRecents, subscribeWorkspaceState } from "../lib/workspaceState";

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
  const [, setWsTick] = useState(0);

  useEffect(() => subscribeWorkspaceState(() => setWsTick((n) => n + 1)), []);

  const favorites = listFavorites();
  const recents = listRecents(4).filter((id) => favorites.indexOf(id) < 0);

  const liveGate = evaluateFeatureGate("live");
  const galaxyGate = evaluateFeatureGate("galaxy");
  const autonomyGate = evaluateFeatureGate("goalStatus");
  const forgeGate = evaluateFeatureGate("forge");
  const salesGate = evaluateFeatureGate("sales");
  const webGate = evaluateFeatureGate("web");

  const runGuarded = (id: string, fn: () => void) => {
    const g = evaluateFeatureGate(id);
    if (g.locked) {
      toast(g.reason);
      return;
    }
    fn();
  };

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
        {!collapsed && <div className="cmd-rail-sec">PRZESTRZEŃ &amp; LIVE</div>}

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
          aria-disabled={liveGate.locked || undefined}
          style={liveGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("live", onOpenLive)}
          title={liveGate.locked ? liveGate.reason : "Rozmowa na żywo (głos Full-Duplex + Hologram 3D)"}
        >
          <Phone size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Rozmowa Live</span>
              {liveGate.locked ? (
                <span className="cmd-rail-badge">🔒</span>
              ) : (
                stats.colabOnline && <span className="cmd-rail-badge is-live">GPU</span>
              )}
            </>
          )}
        </button>

        {!collapsed && favorites.length > 0 && (
          <>
            <div className="cmd-rail-sec">ULUBIONE</div>
            {favorites.slice(0, 5).map((favId) => (
              <button
                key={`fav:${favId}`}
                type="button"
                className={`cmd-rail-item${activeScreen === favId ? " on" : ""}`}
                onClick={() => runGuarded(favId, () => onOpenScreen(favId))}
                title={`Ulubiony moduł: ${screenLabel(favId)}`}
              >
                <Star size={15} strokeWidth={1.85} aria-hidden="true" />
                <span className="cmd-rail-label">{screenLabel(favId)}</span>
              </button>
            ))}
          </>
        )}

        {!collapsed && recents.length > 0 && (
          <>
            <div className="cmd-rail-sec">OSTATNIE</div>
            {recents.map((recId) => (
              <button
                key={`rec:${recId}`}
                type="button"
                className={`cmd-rail-item${activeScreen === recId ? " on" : ""}`}
                onClick={() => runGuarded(recId, () => onOpenScreen(recId))}
                title={`Ostatnio otwarty: ${screenLabel(recId)}`}
              >
                <Clock size={15} strokeWidth={1.85} aria-hidden="true" />
                <span className="cmd-rail-label">{screenLabel(recId)}</span>
              </button>
            ))}
          </>
        )}

        {!collapsed && <div className="cmd-rail-sec">PAMIĘĆ, GPU &amp; DESKTOP</div>}

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "aether" ? " on" : ""}`}
          onClick={() => onOpenScreen("aether")}
          title="JARVIS AETHER Omniverse — żywa postać SYNTH, światy 3D, TSG & Desktop Companion"
        >
          <Sparkles size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">AETHER 3D</span>
              <span className="cmd-rail-badge is-accent">LIVE</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "galaxy" || (splitOpen && splitTab === "galaxy") ? " on" : ""}`}
          aria-disabled={galaxyGate.locked || undefined}
          style={galaxyGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("galaxy", () => onToggleSplit("galaxy"))}
          title={galaxyGate.locked ? galaxyGate.reason : "Galaktyka 3D — przestrzenna mapa wiedzy obok czatu"}
        >
          <Orbit size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Galaktyka 3D</span>
              <span className="cmd-rail-badge is-accent">{galaxyGate.locked ? "🔒" : "3D"}</span>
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
          className={`cmd-rail-item${activeScreen === "command-center" || activeScreen === "cloud-control" ? " on" : ""}`}
          onClick={() => onOpenScreen("command-center")}
          title="JARVIS COMMAND CENTER 3.0 — autonomia, 9 silników, saldo Google Colab CU i aktualizacje"
        >
          <Activity size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Command Center</span>}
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
            aria-disabled={liveGate.locked || undefined}
            style={liveGate.locked ? { opacity: 0.45 } : undefined}
            onClick={() => runGuarded("live", onFoveatedInspect)}
            title={liveGate.locked ? liveGate.reason : "SYMBIONT Ghost AR — zbadaj element pod kursorem myszy (384×384 px)"}
          >
            <Crosshair size={17} strokeWidth={1.85} aria-hidden="true" />
            {!collapsed && (
              <>
                <span className="cmd-rail-label">Pod kursorem</span>
                <span className="cmd-rail-badge is-accent">{liveGate.locked ? "🔒" : "AR"}</span>
              </>
            )}
          </button>
        )}

        {!collapsed && <div className="cmd-rail-sec">AUTONOMIA &amp; ZADANIA</div>}

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "goalStatus" ? " on" : ""}`}
          aria-disabled={autonomyGate.locked || undefined}
          style={autonomyGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("goalStatus", () => onOpenScreen("goalStatus"))}
          title={autonomyGate.locked ? autonomyGate.reason : "Centrum Autonomii — trwałe cele, dowody kroków, pauza i STOP"}
        >
          <Target size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Autonomia</span>
              {autonomyGate.locked ? (
                <span className="cmd-rail-badge">🔒</span>
              ) : (
                Boolean(stats.activeGoals) && <span className="cmd-rail-badge is-live num-tab">{stats.activeGoals}</span>
              )}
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
          aria-disabled={forgeGate.locked || undefined}
          style={forgeGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("forge", () => onOpenScreen("forge"))}
          title={forgeGate.locked ? forgeGate.reason : "Jarvis Forge — autonomiczny inżynier kodu"}
        >
          <Hammer size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Jarvis Forge</span>
              {forgeGate.locked && <span className="cmd-rail-badge">🔒</span>}
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "agentWorkspace" ? " on" : ""}`}
          onClick={() => onOpenScreen("agentWorkspace")}
          title="Agent Workspace — 10-rolny zespół DAG"
        >
          <Bot size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Agenci DAG</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "skillsManager" ? " on" : ""}`}
          onClick={() => onOpenScreen("skillsManager")}
          title="Skills Manager (13 domen) & MCP"
        >
          <Puzzle size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Skille &amp; MCP</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "browserOperator" ? " on" : ""}`}
          onClick={() => onOpenScreen("browserOperator")}
          title="Browser Operator (Playwright)"
        >
          <Globe size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Browser Op</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "electronicLab" ? " on" : ""}`}
          onClick={() => onOpenScreen("electronicLab")}
          title="Electronic Lab, Magazyn Części & Circuit Designer"
        >
          <Cpu size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Electronic Lab</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "iotHub" ? " on" : ""}`}
          onClick={() => onOpenScreen("iotHub")}
          title="IoT Hub (MQTT/Serial) & Druk 3D Anycubic Chiron"
        >
          <Radio size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">IoT &amp; Druk 3D</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "worldBrain" ? " on" : ""}`}
          onClick={() => onOpenScreen("worldBrain")}
          title="World Brain — bi-temporalny graf, Pamięć Blizn i Knowledge Vault"
        >
          <Brain size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">World Brain</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "missionControl" ? " on" : ""}`}
          onClick={() => onOpenScreen("missionControl")}
          title="Mission Control — Self-Dev, Worktree i Boot Watchdog"
        >
          <ShieldCheck size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Mission Control</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "portableProfile" ? " on" : ""}`}
          onClick={() => onOpenScreen("portableProfile")}
          title="Portable Profile Center — Profil USB, Asymilacja Hosta i Backup Google Drive"
        >
          <HardDrive size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Profil USB</span>}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "showcase" ? " on" : ""}`}
          onClick={() => onOpenScreen("showcase")}
          title="Live Showcase Mode — 4-aktowy Reality Chain & QR Challenge (R4)"
        >
          <Sparkles size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Live Showcase</span>}
        </button>

        {!collapsed && <div className="cmd-rail-sec">BIZNES &amp; KREACJA</div>}

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "sales" ? " on" : ""}`}
          aria-disabled={salesGate.locked || undefined}
          style={salesGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("sales", () => onOpenScreen("sales"))}
          title={salesGate.locked ? salesGate.reason : "Klienci i Pulpit Sprzedaży (CRM)"}
        >
          <Users size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Klienci (CRM)</span>
              {salesGate.locked ? (
                <span className="cmd-rail-badge">🔒</span>
              ) : (
                stats.leads > 0 && <span className="cmd-rail-badge num-tab">{stats.leads}</span>
              )}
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
          className={`cmd-rail-item${activeScreen === "impuls" ? " on" : ""}`}
          onClick={() => onOpenScreen("impuls")}
          title="ImPULS Finanse | Akademia — Centrum zarządzania stroną A–Z"
        >
          <Briefcase size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">ImPULS CMS</span>
              <span className="cmd-rail-badge is-accent">A–Z</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-rail-item${activeScreen === "web" ? " on" : ""}`}
          aria-disabled={webGate.locked || undefined}
          style={webGate.locked ? { opacity: 0.45 } : undefined}
          onClick={() => runGuarded("web", () => onOpenScreen("web"))}
          title={webGate.locked ? webGate.reason : "Kreator Stron WWW (Site OS)"}
        >
          <Globe size={17} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="cmd-rail-label">Kreator Stron</span>
              {webGate.locked && <span className="cmd-rail-badge">🔒</span>}
            </>
          )}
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
