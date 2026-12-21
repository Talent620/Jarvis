/**
 * JARVIS Adaptive Command Center — Hierarchiczne Menu Nawigacji (CommandRail)
 *
 * 6 logicznych, zwijanych kategorii z pamięcią stanu (ROZMOWA, INTELIGENCJA, DESKTOP OPERATOR,
 * ZADANIA I BIZNES, INTEGRACJE, CENTRUM SYSTEMU), wyszukiwarka modułów na żywo, gwiazdki
 * ulubionych, ostatnio używane, przyciski kontekstowej pomocy „?”, kompaktowy pasek ikon
 * oraz pełne ukrywanie menu. Zachowuje 100% istniejących modułów i bramek bezpieczeństwa.
 *
 * 100% zgodny z ES2019 (Chrome 79 / Samsung S9).
 */
import { useEffect, useState } from "react";
import {
  Activity,
  Blocks,
  Bot,
  Brain,
  Briefcase,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Crosshair,
  EyeOff,
  FolderKanban,
  Globe,
  Hammer,
  HardDrive,
  HelpCircle,
  History,
  LayoutGrid,
  MessageSquare,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Phone,
  Puzzle,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Star,
  Target,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { isDesktop } from "../lib/desktop";
import { evaluateFeatureGate } from "../lib/readinessGate";
import { toast } from "../lib/toast";
import { screenLabel } from "../lib/workspaceNav";
import {
  isFavorite,
  listFavorites,
  listRecents,
  subscribeWorkspaceState,
  toggleFavorite,
} from "../lib/workspaceState";
import {
  NAV_CATEGORIES,
  NAV_ITEMS,
  filterNavItems,
  type NavItemDef,
} from "../lib/navHierarchy";
import {
  setLeftMenuMode,
  toggleNavCategoryCollapsed,
  useAdaptiveLayout,
} from "../lib/adaptiveLayout";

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
  onOpenHelp?: (moduleId: string) => void;
  onOpenPersonalization?: () => void;
  stats: CommandRailStats;
}

function renderItemIcon(id: string) {
  const p = { size: 16, strokeWidth: 1.85, "aria-hidden": true as const };
  if (id === "chat") return <MessageSquare {...p} />;
  if (id === "live") return <Phone {...p} />;
  if (id === "history" || id === "recall") return <History {...p} />;
  if (id === "aether" || id === "showcase") return <Sparkles {...p} />;
  if (id === "galaxy") return <Orbit {...p} />;
  if (id === "worldBrain" || id === "memory" || id === "mind") return <Brain {...p} />;
  if (id === "goalStatus") return <Target {...p} />;
  if (id === "agentWorkspace") return <Bot {...p} />;
  if (id === "foveated" || id === "hud") return <Crosshair {...p} />;
  if (id === "browserOperator" || id === "web") return <Globe {...p} />;
  if (id === "forge") return <Hammer {...p} />;
  if (id === "electronicLab" || id === "gpu") return <Cpu {...p} />;
  if (id === "iotHub") return <Radio {...p} />;
  if (id === "tasks") return <CheckSquare {...p} />;
  if (id === "projects") return <FolderKanban {...p} />;
  if (id === "pulse" || id === "command-center" || id === "flow") return <Activity {...p} />;
  if (id === "sales") return <Users {...p} />;
  if (id === "finance" || id === "costs") return <Wallet {...p} />;
  if (id === "impuls") return <Briefcase {...p} />;
  if (id === "integrations") return <Blocks {...p} />;
  if (id === "skillsManager") return <Puzzle {...p} />;
  if (id === "portableProfile") return <HardDrive {...p} />;
  if (id === "missionControl" || id === "guardian" || id === "audit") return <ShieldCheck {...p} />;
  if (id === "settings") return <Settings {...p} />;
  return <LayoutGrid {...p} />;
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
  onOpenHelp,
  onOpenPersonalization,
  stats,
}: CommandRailProps) {
  const layout = useAdaptiveLayout();
  const desktopEnv = isDesktop();
  const [, setWsTick] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => subscribeWorkspaceState(() => setWsTick((n) => n + 1)), []);

  const isChatActive = !activeScreen;
  const favorites = listFavorites();
  const recents = listRecents(4).filter((id) => favorites.indexOf(id) < 0);

  const visibleItems = filterNavItems(NAV_ITEMS, query, {
    desktopEnv,
    hiddenModules: layout.nav.hiddenModules,
  });

  const runItem = (item: NavItemDef) => {
    if (item.gateId) {
      const g = evaluateFeatureGate(item.gateId);
      if (g.locked) {
        toast(g.reason);
        return;
      }
    }
    if (item.kind === "chat") onFocusChat();
    else if (item.kind === "live") onOpenLive();
    else if (item.kind === "split") onToggleSplit(item.target as SplitTab);
    else if (item.kind === "foveated") onFoveatedInspect?.();
    else if (item.kind === "guardian") onOpenGuardian();
    else if (item.kind === "settings") onOpenSettings();
    else if (item.kind === "more") onOpenMore();
    else onOpenScreen(item.target);
  };

  const isItemActive = (item: NavItemDef): boolean => {
    if (item.kind === "chat") return isChatActive && !splitOpen;
    if (item.kind === "split") {
      return activeScreen === item.target || (splitOpen && splitTab === item.target);
    }
    return activeScreen === item.target;
  };

  const liveBadgeText = (item: NavItemDef): string | null => {
    if (item.id === "tasks" && stats.openTasks > 0) return String(stats.openTasks);
    if (item.id === "projects" && stats.projects > 0) return String(stats.projects);
    if (item.id === "sales" && stats.leads > 0) return String(stats.leads);
    if (item.id === "goalStatus" && stats.activeGoals && stats.activeGoals > 0) return String(stats.activeGoals);
    if (item.id === "gpu" && stats.colabOnline) return "ON";
    if (item.id === "live" && stats.colabOnline) return "GPU";
    return item.badgeText || null;
  };

  const effectiveWidth = collapsed ? 62 : layout.leftWidth;

  const renderNavRow = (item: NavItemDef) => {
    const active = isItemActive(item);
    const gate = item.gateId ? evaluateFeatureGate(item.gateId) : null;
    const locked = Boolean(gate?.locked);
    const badge = locked ? "🔒" : liveBadgeText(item);
    const fav = isFavorite(item.id);
    const canFav = item.id !== "chat";

    if (collapsed) {
      return (
        <button
          key={item.id}
          type="button"
          className={`cmd-rail-item${active ? " on" : ""}`}
          aria-disabled={locked || undefined}
          style={locked ? { opacity: 0.48 } : undefined}
          onClick={() => runItem(item)}
          title={locked && gate?.reason ? `${item.label} — ${gate.reason}` : item.label}
          data-testid={`nav-item-${item.id}`}
        >
          {renderItemIcon(item.id)}
        </button>
      );
    }

    return (
      <div key={item.id} className={`acc-nav-row${active ? " is-active" : ""}`}>
        <button
          type="button"
          className={`cmd-rail-item${active ? " on" : ""}`}
          aria-disabled={locked || undefined}
          style={locked ? { opacity: 0.48 } : undefined}
          onClick={() => runItem(item)}
          title={locked && gate?.reason ? `${item.label} — ${gate.reason}` : item.label}
          data-testid={`nav-item-${item.id}`}
        >
          {renderItemIcon(item.id)}
          <span className="cmd-rail-label">{item.label}</span>
          {badge && (
            <span
              className={`cmd-rail-badge${item.badgeTone === "accent" ? " is-accent" : item.badgeTone === "live" || (item.id === "gpu" && stats.colabOnline) ? " is-live" : ""}`}
            >
              {badge}
            </span>
          )}
        </button>
        {onOpenHelp && (
          <button
            type="button"
            className="acc-nav-mini-action"
            onClick={() => onOpenHelp(item.id)}
            title={`Jak używać: ${item.label}`}
            aria-label={`Jak używać: ${item.label}`}
            data-testid={`nav-help-${item.id}`}
          >
            <HelpCircle size={12} />
          </button>
        )}
        {canFav && (
          <button
            type="button"
            className={`acc-nav-mini-action${fav ? " is-fav" : ""}`}
            onClick={() => toggleFavorite(item.id)}
            title={fav ? "Usuń z ulubionych" : "Dodaj do ulubionych"}
            aria-label={fav ? `Usuń ${item.label} z ulubionych` : `Dodaj ${item.label} do ulubionych`}
            data-testid={`nav-fav-${item.id}`}
          >
            <Star size={12} fill={fav ? "currentColor" : "none"} />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`cmd-rail${collapsed ? " is-collapsed" : ""}`}
      style={{ width: `${effectiveWidth}px`, flexBasis: `${effectiveWidth}px` }}
      aria-label="Pasek dowodzenia JARVIS"
      data-testid="left-command-rail"
    >
      <div className="cmd-rail-head">
        {!collapsed && (
          <div className="cmd-rail-brand">
            <span className={`cmd-rail-status-dot${stats.colabOnline ? " is-gpu" : stats.hasBrain ? " is-ok" : ""}`} />
            <span className="cmd-rail-title-stack">
              <span className="cmd-rail-title">JARVIS 7.0</span>
              <span className="cmd-rail-subtitle">SOVEREIGN AI OS</span>
            </span>
          </div>
        )}
        <div className="acc-rail-head-btns">
          {!collapsed && (
            <button
              type="button"
              className="cmd-rail-collapse"
              onClick={() => setLeftMenuMode("hidden")}
              title="Ukryj lewe menu całkowicie (Ctrl+Shift+B)"
              aria-label="Ukryj lewe menu całkowicie"
              data-testid="rail-hide-btn"
            >
              <EyeOff size={15} strokeWidth={1.85} />
            </button>
          )}
          <button
            type="button"
            className="cmd-rail-collapse"
            onClick={onToggleCollapse}
            title={collapsed ? "Rozwiń pasek nawigacji (Ctrl+B)" : "Zwiń do paska ikon (Ctrl+B)"}
            aria-label={collapsed ? "Rozwiń pasek nawigacji" : "Zwiń pasek nawigacji"}
            data-testid="rail-collapse-btn"
          >
            {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.9} /> : <PanelLeftClose size={16} strokeWidth={1.9} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="acc-nav-search-wrap">
          <Search size={13} className="acc-nav-search-ico" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj modułu…"
            aria-label="Wyszukaj moduł w menu"
            className="acc-nav-search-input"
            data-testid="rail-search-input"
          />
          {query && (
            <button
              type="button"
              className="acc-nav-search-clear"
              onClick={() => setQuery("")}
              aria-label="Wyczyść wyszukiwanie"
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      <nav className="cmd-rail-scroll" aria-label="Główne obszary">
        {!collapsed && !query && favorites.length > 0 && (
          <div className="acc-nav-group">
            <div className="cmd-rail-sec">ULUBIONE ({favorites.length})</div>
            {favorites.slice(0, 6).map((favId) => {
              const def = NAV_ITEMS.find((x) => x.id === favId);
              if (def) return renderNavRow(def);
              return (
                <button
                  key={`fav-ext:${favId}`}
                  type="button"
                  className={`cmd-rail-item${activeScreen === favId ? " on" : ""}`}
                  onClick={() => onOpenScreen(favId)}
                >
                  <Star size={14} aria-hidden="true" />
                  <span className="cmd-rail-label">{screenLabel(favId)}</span>
                </button>
              );
            })}
          </div>
        )}

        {!collapsed && !query && recents.length > 0 && (
          <div className="acc-nav-group">
            <div className="cmd-rail-sec">OSTATNIO UŻYWANE</div>
            {recents.map((recId) => (
              <button
                key={`rec:${recId}`}
                type="button"
                className={`cmd-rail-item${activeScreen === recId ? " on" : ""}`}
                onClick={() => onOpenScreen(recId)}
                title={`Ostatnio otwarty: ${screenLabel(recId)}`}
              >
                <Clock size={14} strokeWidth={1.85} aria-hidden="true" />
                <span className="cmd-rail-label">{screenLabel(recId)}</span>
              </button>
            ))}
          </div>
        )}

        {query ? (
          visibleItems.length === 0 ? (
            <div className="acc-nav-empty">
              Brak modułów pasujących do „{query}”.
            </div>
          ) : (
            <div className="acc-nav-group" data-testid="rail-search-results">
              <div className="cmd-rail-sec">WYNIKI ({visibleItems.length})</div>
              {visibleItems.map((it) => renderNavRow(it))}
            </div>
          )
        ) : (
          NAV_CATEGORIES.map((cat) => {
            const catItems = visibleItems.filter((it) => it.category === cat.id);
            if (catItems.length === 0) return null;
            const isCatCollapsed = Boolean(layout.nav.collapsedCategories[cat.id]);

            if (collapsed) {
              // W trybie zwiniętym do ikon pokazujemy skrót najważniejszych lub wszystkie ikony
              const shown = catItems.slice(0, 3);
              return (
                <div key={cat.id} className="acc-nav-icon-group">
                  {shown.map((it) => renderNavRow(it))}
                </div>
              );
            }

            return (
              <div key={cat.id} className="acc-nav-category" data-testid={`nav-cat-${cat.id}`}>
                <button
                  type="button"
                  className="acc-nav-cat-btn"
                  aria-expanded={!isCatCollapsed}
                  onClick={() => toggleNavCategoryCollapsed(cat.id)}
                  title={cat.description}
                  data-testid={`nav-cat-toggle-${cat.id}`}
                >
                  {isCatCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <span>{cat.label}</span>
                  <span className="acc-nav-cat-count">{catItems.length}</span>
                </button>
                {!isCatCollapsed && (
                  <div className="acc-nav-cat-items">
                    {catItems.map((it) => renderNavRow(it))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>

      <div className="cmd-rail-foot">
        <button
          type="button"
          className={`cmd-rail-item${splitOpen ? " on" : ""}`}
          onClick={() => onToggleSplit()}
          title={splitOpen ? "Zamknij Split-View (Ctrl+\\)" : "Otwórz Split-View obok czatu (Ctrl+\\)"}
          data-testid="rail-split-btn"
        >
          <PanelRight size={16} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">{splitOpen ? "Zamknij Split" : "Split-View"}</span>}
        </button>

        {onOpenPersonalization && (
          <button
            type="button"
            className="cmd-rail-item"
            onClick={onOpenPersonalization}
            title="Centrum Personalizacji przestrzeni roboczej i paneli"
            data-testid="rail-personalize-btn"
          >
            <Sliders size={16} strokeWidth={1.85} aria-hidden="true" />
            {!collapsed && <span className="cmd-rail-label">Personalizacja UI</span>}
          </button>
        )}

        <button
          type="button"
          className={`cmd-rail-item${!simpleMode ? " on" : ""}`}
          onClick={onToggleSimpleMode}
          title={simpleMode ? "Przełącz na Tryb Ekspert" : "Przełącz na Tryb Prosty"}
        >
          <Sparkles size={16} strokeWidth={1.85} aria-hidden="true" />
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
          <LayoutGrid size={16} strokeWidth={1.85} aria-hidden="true" />
          {!collapsed && <span className="cmd-rail-label">Wszystkie moduły</span>}
        </button>

        <div className="cmd-rail-foot-mini">
          <button
            type="button"
            className="cmd-rail-mini-btn"
            onClick={onOpenGuardian}
            title="Diagnoza i samonaprawa"
            aria-label="Diagnoza i samonaprawa"
          >
            <ShieldCheck size={15} strokeWidth={1.85} />
            {!collapsed && <span className="acc-mini-btn-text">Diagnoza</span>}
          </button>
          <button
            type="button"
            className="cmd-rail-mini-btn"
            onClick={onOpenSettings}
            title="Ustawienia"
            aria-label="Ustawienia"
            data-testid="rail-settings-btn"
          >
            <Settings size={15} strokeWidth={1.85} />
            {!collapsed && <span className="acc-mini-btn-text">Ustawienia</span>}
          </button>
          {onOpenHelp && (
            <button
              type="button"
              className="cmd-rail-mini-btn"
              onClick={() => onOpenHelp(activeScreen || "chat")}
              title="Jak używać? (F1)"
              aria-label="Pomoc kontekstowa"
              data-testid="rail-help-btn"
            >
              <HelpCircle size={15} strokeWidth={1.85} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
