import { useMemo, useState } from "react";
import {
  Activity,
  Bell,
  Blocks,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  CalendarCheck,
  CheckSquare,
  Clock,
  Command as CommandIcon,
  Compass,
  Cpu,
  Database,
  Download,
  Eye,
  FileAudio,
  FolderKanban,
  Globe,
  Hammer,
  HardDrive,
  HeartHandshake,
  HelpCircle,
  Image as ImageIcon,
  Languages,
  LayoutTemplate,
  ListChecks,
  Mail,
  MapPin,
  Megaphone,
  Monitor,
  Orbit,
  Palette,
  Radio,
  Receipt,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Tag,
  Target,
  Terminal,
  TrendingUp,
  User,
  UserPlus,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { adaptiveOrder, track, shouldAnnounceAdapt } from "../lib/usage";
import { toast } from "../lib/toast";
import { store } from "../lib/store";
import { nextBestAction } from "../lib/livingPulse";
import { requestScreen } from "../lib/navIntent";
import { CENTER_GOALS, CENTER_GROUPS } from "../lib/centerModel";
import { evaluateFeatureGate } from "../lib/readinessGate";

type LucideIcon = typeof Orbit;

const ICON_BY_ID: Record<string, LucideIcon> = {
  galaxy: Orbit,
  soul: HeartHandshake,
  forge: Hammer,
  antigravity: Terminal,
  "dual-cortex": Radio,
  flow: Zap,
  integrations: Blocks,
  update: Download,
  boss: Bot,
  command: CommandIcon,
  recall: Search,
  guardian: Stethoscope,
  mind: Brain,
  goal: Target,
  goalStatus: Cpu,
  growthDay: CalendarCheck,
  candidates: UserPlus,
  notifications: Bell,
  status: Activity,
  profile: User,
  memory: Database,
  audit: ListChecks,
  costs: Receipt,
  tasks: CheckSquare,
  bargain: Tag,
  wheretobuy: MapPin,
  shoppinglist: ShoppingCart,
  money: Wallet,
  journal: BookOpen,
  cards: Sparkles,
  translator: Languages,
  transcribe: FileAudio,
  sales: TrendingUp,
  content: Megaphone,
  ads: Megaphone,
  brand: Palette,
  mail: Mail,
  finance: Briefcase,
  impuls: Globe,
  sent: Send,
  web: LayoutTemplate,
  hud: Eye,
  screen: Monitor,
  studio: ImageIcon,
  projects: FolderKanban,
  history: Clock,
  data: HardDrive,
  gadgets: Wrench,
  helpfaq: HelpCircle,
  admin: ShieldCheck,
};

const GOAL_ICON_BY_ID: Record<string, LucideIcon> = {
  today: CalendarCheck,
  clients: TrendingUp,
  work: CheckSquare,
  marketing: Megaphone,
  finance: Wallet,
  jarvis: Brain,
};

/** Strip leading non-letter decorative symbols/emojis so group labels look crisp with vector typography. */
function cleanGroupLabel(raw: string): string {
  const idx = raw.search(/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż0-9]/);
  return idx > 0 ? raw.slice(idx).trim() : raw;
}

export default function More({
  onProjects,
  onJournal,
  onMoney,
  onSales,
  onHistory,
  onData,
  onGadgets,
  onHud,
  onGuardian,
  onBoss,
  onRecall,
  onMind,
  onGoal,
  onForge,
  onAntigravity,
  onDualCortex,
  onFlow,
  onSoul,
  onGalaxy,
  onIntegrations,
  onUpdate,
  onGrowthDay,
  onCandidates,
  onGoalStatus,
  onCommand,
  onStudio,
  onWeb,
  onScreen,
  onHelp,
  onAdmin,
  onCards,
  onTranscribe,
  onProfile,
  onTasks,
  onTranslator,
  onBargain,
  onWhereToBuy,
  onShoppingList,
  onNotifications,
  onStatus,
  onCosts,
  onMemory,
  onAudit,
  onSent,
  onContent,
  onAds,
  onBrand,
  onMail,
  onFinance,
  onImpuls,
  onClose,
}: {
  onProjects: () => void;
  onJournal: () => void;
  onMoney: () => void;
  onSales: () => void;
  onHistory: () => void;
  onData: () => void;
  onGadgets: () => void;
  onHud: () => void;
  onGuardian: () => void;
  onBoss: () => void;
  onRecall: () => void;
  onMind: () => void;
  onGoal: () => void;
  onForge?: () => void;
  onAntigravity?: () => void;
  onDualCortex?: () => void;
  onFlow?: () => void;
  onSoul?: () => void;
  onGalaxy?: () => void;
  onIntegrations?: () => void;
  onUpdate?: () => void;
  onGrowthDay: () => void;
  onCandidates: () => void;
  onGoalStatus: () => void;
  onCommand: () => void;
  onStudio: () => void;
  onWeb: () => void;
  onScreen?: () => void;
  onHelp: () => void;
  onAdmin: () => void;
  onCards: () => void;
  onTranscribe: () => void;
  onProfile: () => void;
  onTasks: () => void;
  onTranslator: () => void;
  onBargain: () => void;
  onWhereToBuy: () => void;
  onShoppingList: () => void;
  onNotifications: () => void;
  onStatus: () => void;
  onCosts: () => void;
  onMemory: () => void;
  onAudit: () => void;
  onSent: () => void;
  onContent: () => void;
  onAds: () => void;
  onBrand: () => void;
  onMail: () => void;
  onFinance: () => void;
  onImpuls?: () => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const [query, setQuery] = useState("");

  const liveCounts = useMemo<Record<string, number>>(() => {
    const tasksOpen = (store.data.tasks || []).filter((t) => !t.done).length;
    const projectsCount = (store.data.projects || []).length;
    const leadsCount = (store.data.leads || []).filter((l) => l.status !== "lost").length;
    const memoryCount = (store.data.memory || []).filter((m) => !m.invalid_at).length;
    const shoppingOpen = (store.data.shopping || []).filter((s) => !s.done).length;
    return {
      tasks: tasksOpen,
      projects: projectsCount,
      sales: leadsCount,
      memory: memoryCount,
      shoppinglist: shoppingOpen,
      galaxy: tasksOpen + projectsCount + leadsCount + memoryCount,
    };
  }, []);

  // Każda funkcja: krótka NAZWA + OPIS + zunifikowana ikona wektorowa.
  const items = [
    ...(onGalaxy ? [{ id: "galaxy", name: "Galaktyka 3D", desc: "Interaktywna mapa 3D zadań, projektów, klientów i pamięci", fn: onGalaxy }] : []),
    ...(onIntegrations ? [{ id: "integrations", name: "Integracje", desc: "Lokalne AI, chmura GPU, BrowserBridge, poczta, kalendarz, MCP", fn: onIntegrations }] : []),
    ...(onSoul ? [{ id: "soul", name: "Anioł Stróż", desc: "Kompas Życia, 7 filarów, Przymierze, Skarbiec Zwycięstw i Oddech", fn: onSoul }] : []),
    ...(onForge ? [{ id: "forge", name: "Jarvis Forge", desc: "Autonomiczny inżynier: buduj, naprawiaj, testuj (0 USD)", fn: onForge }] : []),
    ...(onAntigravity ? [{ id: "antigravity", name: "Antigravity K53", desc: "Google Antigravity w JARVIS (ASUS K53TK QEMU + sterowanie laptopem MCP)", fn: onAntigravity }] : []),
    ...(onDualCortex ? [{ id: "dual-cortex", name: "Dual-Cortex", desc: "Głosowe sterowanie Ubuntu (Wayland/AT-SPI2) + Telefonem Android + Słuchawki BT", fn: onDualCortex }] : []),
    ...(onFlow ? [{ id: "flow", name: "Tryb Flow", desc: "Reżyser skupienia: sprinty, Parking Myśli, dźwięk offline", fn: onFlow }] : []),
    ...(onUpdate ? [{ id: "update", name: "Aktualizuj JARVIS", desc: "1-klik pobierania + Ubuntu .AppImage/.deb, Windows .exe, Android .apk", fn: onUpdate }] : []),
    { id: "boss", name: "Szef", desc: "Agent głosowy: zrób za mnie, napraw, doradź", fn: onBoss },
    { id: "command", name: "Polecenia", desc: "Znajdź/otwórz wszystko (⌘K)", fn: onCommand },
    { id: "recall", name: "Recall", desc: "Znajdź wszystko u siebie (czaty, dziennik, pamięć…)", fn: onRecall },
    { id: "guardian", name: "Diagnoza", desc: "Diagnoza i naprawa systemu oraz modeli", fn: onGuardian },
    { id: "mind", name: "Umysł", desc: "Odprawa, Twój świat, wzorce, samoocena", fn: onMind },
    { id: "goal", name: "Zleć cel", desc: "Rozłóż na kroki i zrób za mnie (do-for-me)", fn: onGoal },
    { id: "goalStatus", name: "Centrum Autonomii", desc: "Trwałe cele, dowody kroków, misje w tle, pauza i STOP", fn: onGoalStatus },
    { id: "growthDay", name: "Plan dnia", desc: "Co dziś najbardziej ruszy biznes (3 działania)", fn: onGrowthDay },
    { id: "candidates", name: "Kandydaci leadów", desc: "Szukaj firm — importuj tylko wybrane (bez zaśmiecania CRM)", fn: onCandidates },
    { id: "notifications", name: "Powiadomienia", desc: "Co wymaga uwagi", fn: onNotifications },
    { id: "status", name: "Stan systemu", desc: "Co działa (zielone/czerwone)", fn: onStatus },
    { id: "profile", name: "Mój profil", desc: "Kim jestem (pamięć)", fn: onProfile },
    { id: "memory", name: "Pamięć o mnie", desc: "Co JARVIS o mnie wie (edytuj/usuń)", fn: onMemory },
    { id: "audit", name: "Dziennik działań", desc: "Co przeszło przez program", fn: onAudit },
    { id: "costs", name: "Koszty AI", desc: "Zużycie, prognoza, budżet", fn: onCosts },
    { id: "tasks", name: "Zadania Pro", desc: "Projekty, priorytety (GTD)", fn: onTasks },
    { id: "bargain", name: "Łowca Okazji", desc: "Znajdź najtaniej (nowe/używane)", fn: onBargain },
    { id: "wheretobuy", name: "Gdzie kupię", desc: "W pobliżu — najbliżej / taniej dalej", fn: onWhereToBuy },
    { id: "shoppinglist", name: "Lista zakupów", desc: "Kup wszystko najtaniej", fn: onShoppingList },
    { id: "money", name: "Zarabianie", desc: "Autopilot dochodu", fn: onMoney },
    { id: "journal", name: "Dziennik", desc: "Moje przemyślenia", fn: onJournal },
    { id: "cards", name: "Kapsuły Wiedzy", desc: "Ucz się i pamiętaj", fn: onCards },
    { id: "translator", name: "Tłumacz", desc: "Na żywo (rozmowa 2 języki)", fn: onTranslator },
    { id: "transcribe", name: "Transkrypcja", desc: "Spotkań (mowa→tekst)", fn: onTranscribe },
    { id: "sales", name: "Sprzedaż", desc: "Pulpit Sprzedaży (leady, CRM)", fn: onSales },
    { id: "content", name: "Kontent", desc: "Posty na social media", fn: onContent },
    { id: "ads", name: "Reklamy", desc: "Google Ads / Facebook / Instagram", fn: onAds },
    { id: "brand", name: "Dusza Marki", desc: "Ton, kolory, fonty — spójne strony, treści i obrazy", fn: onBrand },
    { id: "mail", name: "Wyślij e-mail", desc: "Ręczna wysyłka maila z JARVIS-a (kontrola + AI)", fn: onMail },
    { id: "finance", name: "Finanse", desc: "Dashboard: projekty, zysk, marża, cash flow, KPI", fn: onFinance },
    ...(onImpuls ? [{ id: "impuls", name: "ImPULS Akademia A–Z", desc: "Centrum strony: 14 produktów, CRM 7 etapów, płatności, AdBot, UTM/QR", fn: onImpuls }] : []),
    { id: "sent", name: "Wysłane", desc: "Gdzie wysłałem maile", fn: onSent },
    { id: "web", name: "Kreator stron", desc: "Zbuduj witrynę", fn: onWeb },
    { id: "hud", name: "Wizja HUD", desc: "Kamera — co widzisz?", fn: onHud },
    ...(onScreen ? [{ id: "screen", name: "Mój ekran", desc: "Spójrz i przeanalizuj", fn: onScreen }] : []),
    { id: "studio", name: "Studio Obrazów", desc: "Generuj/edytuj", fn: onStudio },
    { id: "projects", name: "Projekty", desc: "Projekty / dokumenty", fn: onProjects },
    { id: "history", name: "Historia", desc: "Historia rozmów", fn: onHistory },
    { id: "data", name: "Moje dane i kopie", desc: "Zadania, targ, audyt, kopie zapasowe…", fn: onData },
    { id: "gadgets", name: "Gadżety", desc: "Latarka, kompas, QR…", fn: onGadgets },
    { id: "helpfaq", name: "Pomoc i FAQ", desc: "Szybki start i do czego służy każda funkcja", fn: onHelp },
    { id: "admin", name: "Administrator", desc: "Panel (licencje)", fn: onAdmin },
  ];

  const GROUPS = CENTER_GROUPS;
  type Item = (typeof items)[number];
  const byId = new Map<string, Item>(items.map((i) => [i.id, i]));

  const shortcuts = useMemo<Item[]>(() => {
    if (store.settings.adaptiveUi === false) return [];
    const order = adaptiveOrder(items.map((i) => i.id));
    if (!order) return [];
    if (shouldAnnounceAdapt()) {
      toast("Dodałem na górze skróty do najczęściej używanych funkcji ✓", {
        label: "Cofnij",
        onClick: () => store.setSettings({ adaptiveUi: false }),
      });
    }
    return order.map((id) => byId.get(id)).filter((x): x is Item => !!x).slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [activeGroup, setActiveGroup] = useState<string>("all");

  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ł/g, "l");
  const q = norm(query.trim());
  const filtered = q ? items.filter((it) => norm(`${it.name} ${it.desc}`).includes(q)) : null;

  const sections: { title: string; rows: Item[] }[] = [];
  if (filtered) {
    if (filtered.length) sections.push({ title: `Wyniki wyszukiwania (${filtered.length})`, rows: filtered });
  } else {
    if (activeGroup === "all" && shortcuts.length) {
      sections.push({ title: "Najczęściej używane", rows: shortcuts });
    }
    for (const g of GROUPS) {
      if (activeGroup !== "all" && g.title !== activeGroup) continue;
      const rows = g.ids.map((id) => byId.get(id)).filter((x): x is Item => !!x);
      if (rows.length) sections.push({ title: cleanGroupLabel(g.title), rows });
    }
  }

  const OVERLAY_ITEMS = new Set(["boss", "command", "notifications", "hud", "screen"]);

  const openItem = (it: Item | undefined) => {
    if (!it) return;
    const gate = evaluateFeatureGate(it.id);
    if (gate.locked) {
      toast(gate.reason);
      return;
    }
    track(it.id);
    it.fn();
    if (OVERLAY_ITEMS.has(it.id)) onClose();
  };

  const Tile = (it: Item) => {
    const Icon = ICON_BY_ID[it.id] || Compass;
    const count = liveCounts[it.id] || 0;
    const gate = evaluateFeatureGate(it.id);
    return (
      <button
        key={it.id}
        type="button"
        className="menu-tile"
        aria-disabled={gate.locked || undefined}
        style={gate.locked ? { opacity: 0.78 } : undefined}
        title={gate.locked ? `${it.name} — ${gate.reason}` : it.desc}
        onClick={() => openItem(it)}
      >
        <div className="menu-tile-top">
          <span className="menu-tile-ico" aria-hidden="true">
            <Icon size={17} strokeWidth={1.9} />
          </span>
          {gate.locked ? (
            <span className="menu-tile-count" style={{ fontSize: 10 }}>{gate.badge}</span>
          ) : (
            count > 0 && <span className="menu-tile-count num-tab">{count}</span>
          )}
        </div>
        <span className="nm">{it.name}</span>
        <span className="ds">{gate.locked ? gate.reason : it.desc}</span>
      </button>
    );
  };

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide slw-more-panel" role="dialog" aria-modal="true" aria-label="Centrum" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2 style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Globe size={18} strokeWidth={1.9} />
              <span>Centrum modułów</span>
            </h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          {!query.trim() && (() => {
            const a = (() => { try { return nextBestAction(store.data, Date.now()); } catch { return null; } })();
            if (!a) return null;
            const recGate = evaluateFeatureGate(a.screen);
            if (recGate.locked) return null;
            return (
              <button
                type="button"
                className="journal-card slw-more-recommend"
                onClick={() => {
                  requestScreen(a.screen);
                  if (a.screen === "boss" || a.screen === "hud") onClose();
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: "var(--accent)" }}>
                  <Zap size={12} strokeWidth={2.2} /> REKOMENDOWANY NASTĘPNY KROK
                </span>
                <span style={{ display: "block", fontSize: 14, fontWeight: 700, marginTop: 3 }}>{a.what}</span>
                <span className="muted" style={{ display: "block", fontSize: 12, marginTop: 2 }}>{a.why}</span>
              </button>
            );
          })()}

          <input
            className="menu-search"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Szukaj funkcji… (np. galaktyka, integracje, strony, leady, głos)"
            aria-label="Szukaj funkcji"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          {!query.trim() && (
            <>
              <h3 className="menu-sec">Główne obszary</h3>
              <div className="menu-grid menu-grid-goals">
                {CENTER_GOALS.map((g) => {
                  const target = byId.get(g.opens);
                  const GoalIcon = GOAL_ICON_BY_ID[g.id] || Target;
                  const count = liveCounts[g.opens] || 0;
                  const gate = evaluateFeatureGate(g.opens);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className="menu-tile menu-tile-goal"
                      aria-disabled={gate.locked || undefined}
                      style={gate.locked ? { opacity: 0.78 } : undefined}
                      title={gate.locked ? `${g.label} — ${gate.reason}` : g.desc}
                      onClick={() => openItem(target)}
                    >
                      <div className="menu-tile-top">
                        <span className="menu-tile-ico goal" aria-hidden="true">
                          <GoalIcon size={17} strokeWidth={1.95} />
                        </span>
                        {gate.locked ? (
                          <span className="menu-tile-count" style={{ fontSize: 10 }}>{gate.badge}</span>
                        ) : (
                          count > 0 && <span className="menu-tile-count num-tab">{count}</span>
                        )}
                      </div>
                      <span className="nm">{g.label}</span>
                      <span className="ds">{gate.locked ? gate.reason : g.desc}</span>
                    </button>
                  );
                })}
              </div>

              <div className="menu-sec-head">
                <h3 className="menu-sec" style={{ margin: 0 }}>Wszystkie moduły</h3>
                <span className="muted num-tab" style={{ fontSize: 11.5 }}>{items.length} modułów</span>
              </div>
              <div
                className="menu-filter-bar"
                role="tablist"
                aria-label="Filtruj kategorie funkcji"
                onKeyDown={(e) => {
                  // Nawigacja klawiaturą WAI-ARIA Tabs dla paska filtrów modułów
                  const filterValues = ["all"].concat(GROUPS.map((g) => g.title));
                  const tabs = Array.prototype.slice.call(
                    e.currentTarget.querySelectorAll('button[role="tab"]'),
                  ) as HTMLButtonElement[];
                  if (tabs.length === 0) return;
                  const focusedIdx = tabs.indexOf(document.activeElement as HTMLButtonElement);
                  const currentIdx = focusedIdx >= 0 ? focusedIdx : Math.max(0, filterValues.indexOf(activeGroup));
                  let nextIdx = -1;
                  if (e.key === "ArrowRight") {
                    nextIdx = (currentIdx + 1) % filterValues.length;
                  } else if (e.key === "ArrowLeft") {
                    nextIdx = (currentIdx - 1 + filterValues.length) % filterValues.length;
                  } else if (e.key === "Home") {
                    nextIdx = 0;
                  } else if (e.key === "End") {
                    nextIdx = filterValues.length - 1;
                  }
                  if (nextIdx >= 0) {
                    e.preventDefault();
                    setActiveGroup(filterValues[nextIdx]);
                    const nextBtn = tabs[nextIdx];
                    if (nextBtn) nextBtn.focus();
                  }
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeGroup === "all"}
                  tabIndex={activeGroup === "all" ? 0 : -1}
                  className={`menu-filter-pill ${activeGroup === "all" ? "on" : ""}`}
                  onClick={() => setActiveGroup("all")}
                >
                  Wszystko
                </button>
                {GROUPS.map((g) => (
                  <button
                    key={g.title}
                    type="button"
                    role="tab"
                    aria-selected={activeGroup === g.title}
                    tabIndex={activeGroup === g.title ? 0 : -1}
                    className={`menu-filter-pill ${activeGroup === g.title ? "on" : ""}`}
                    onClick={() => setActiveGroup(g.title)}
                  >
                    {cleanGroupLabel(g.title)}
                  </button>
                ))}
              </div>
            </>
          )}

          {filtered && filtered.length === 0 ? (
            <div className="menu-empty">Brak funkcji dla „{query.trim()}". Spróbuj inaczej.</div>
          ) : (
            sections.map((sec) => (
              <div key={sec.title}>
                <h3 className="menu-sec">{sec.title}</h3>
                <div className="menu-grid">{sec.rows.map(Tile)}</div>
              </div>
            ))
          )}
        </div>
        <div className="panel-foot">
          <button type="button" className="btn" onClick={onClose}>Zamknij</button>
        </div>
      </div>
    </div>
  );
}
