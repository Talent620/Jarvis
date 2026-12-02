import { useMemo, useState } from "react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { adaptiveOrder, track, shouldAnnounceAdapt } from "../lib/usage";
import { toast } from "../lib/toast";
import { store } from "../lib/store";
import { nextBestAction } from "../lib/livingPulse";
import { requestScreen } from "../lib/navIntent";
import { CENTER_GOALS, CENTER_GROUPS } from "../lib/centerModel";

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
  onFlow,
  onSoul,
  onGalaxy,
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
  onFlow?: () => void;
  onSoul?: () => void;
  onGalaxy?: () => void;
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
  onClose: () => void;
}) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const [query, setQuery] = useState("");

  // Każda funkcja: krótka NAZWA (na kafelku) + OPIS (podtytuł kafelka i pole wyszukiwania).
  const items = [
    ...(onGalaxy ? [{ id: "galaxy", icon: "🌌", name: "Galaktyka 3D", desc: "Interaktywna mapa 3D zadań, projektów, klientów i pamięci", fn: onGalaxy }] : []),
    ...(onSoul ? [{ id: "soul", icon: "🪽", name: "Anioł Stróż", desc: "Kompas Życia, 7 filarów, Przymierze, Skarbiec Zwycięstw i Oddech", fn: onSoul }] : []),
    ...(onForge ? [{ id: "forge", icon: "⚒", name: "Jarvis Forge", desc: "Autonomiczny inżynier: buduj, naprawiaj, testuj (0 USD)", fn: onForge }] : []),
    ...(onFlow ? [{ id: "flow", icon: "⚡", name: "Tryb Flow", desc: "Reżyser skupienia: sprinty, Parking Myśli, dźwięk offline", fn: onFlow }] : []),
    ...(onUpdate ? [{ id: "update", icon: "⬇", name: "Aktualizuj JARVIS", desc: "1-klik pobierania + Ubuntu .AppImage/.deb, Windows .exe, Android .apk", fn: onUpdate }] : []),
    { id: "boss", icon: "⬢", name: "Szef", desc: "Agent głosowy: zrób za mnie, napraw, doradź", fn: onBoss },
    { id: "command", icon: "⌘", name: "Polecenia", desc: "Znajdź/otwórz wszystko (⌘K)", fn: onCommand },
    { id: "recall", icon: "🔎", name: "Recall", desc: "Znajdź wszystko u siebie (czaty, dziennik, pamięć…)", fn: onRecall },
    { id: "guardian", icon: "🩺", name: "Diagnoza", desc: "Diagnoza i naprawa (dawny Strażnik)", fn: onGuardian },
    { id: "mind", icon: "🧠", name: "Umysł", desc: "Odprawa, Twój świat, wzorce, samoocena", fn: onMind },
    { id: "goal", icon: "🎯", name: "Zleć cel", desc: "Rozłóż na kroki i zrób za mnie (do-for-me)", fn: onGoal },
    { id: "goalStatus", icon: "🎯", name: "Cele (autonomia)", desc: "Co JARVIS prowadzi: postęp, zgody, zatrzymaj/wznów", fn: onGoalStatus },
    { id: "growthDay", icon: "📅", name: "Plan dnia", desc: "Co dziś najbardziej ruszy biznes (3 działania)", fn: onGrowthDay },
    { id: "candidates", icon: "🧲", name: "Kandydaci leadów", desc: "Szukaj firm — importuj tylko wybrane (bez zaśmiecania CRM)", fn: onCandidates },
    { id: "notifications", icon: "🔔", name: "Powiadomienia", desc: "Co wymaga uwagi", fn: onNotifications },
    { id: "status", icon: "🟢", name: "Stan systemu", desc: "Co działa (zielone/czerwone)", fn: onStatus },
    { id: "profile", icon: "👤", name: "Mój profil", desc: "Kim jestem (pamięć)", fn: onProfile },
    { id: "memory", icon: "🗃", name: "Pamięć o mnie", desc: "Co JARVIS o mnie wie (edytuj/usuń)", fn: onMemory },
    { id: "audit", icon: "📜", name: "Dziennik działań", desc: "Co przeszło przez program", fn: onAudit },
    { id: "costs", icon: "💸", name: "Koszty AI", desc: "Zużycie, prognoza, budżet", fn: onCosts },
    { id: "tasks", icon: "✅", name: "Zadania Pro", desc: "Projekty, priorytety (GTD)", fn: onTasks },
    { id: "bargain", icon: "🏷", name: "Łowca Okazji", desc: "Znajdź najtaniej (nowe/używane)", fn: onBargain },
    { id: "wheretobuy", icon: "📍", name: "Gdzie kupię", desc: "W pobliżu — najbliżej / taniej dalej", fn: onWhereToBuy },
    { id: "shoppinglist", icon: "🛒", name: "Lista zakupów", desc: "Kup wszystko najtaniej", fn: onShoppingList },
    { id: "money", icon: "💰", name: "Zarabianie", desc: "Autopilot dochodu", fn: onMoney },
    { id: "journal", icon: "📔", name: "Dziennik", desc: "Moje przemyślenia", fn: onJournal },
    { id: "cards", icon: "🎴", name: "Kapsuły Wiedzy", desc: "Ucz się i pamiętaj", fn: onCards },
    { id: "translator", icon: "🌍", name: "Tłumacz", desc: "Na żywo (rozmowa 2 języki)", fn: onTranslator },
    { id: "transcribe", icon: "🎙", name: "Transkrypcja", desc: "Spotkań (mowa→tekst)", fn: onTranscribe },
    { id: "sales", icon: "📈", name: "Sprzedaż", desc: "Pulpit Sprzedaży (leady, CRM)", fn: onSales },
    { id: "content", icon: "📱", name: "Kontent", desc: "Posty na social media", fn: onContent },
    { id: "ads", icon: "📢", name: "Reklamy", desc: "Google Ads / Facebook / Instagram", fn: onAds },
    { id: "brand", icon: "🎨", name: "Dusza Marki", desc: "Ton, kolory, fonty — spójne strony, treści i obrazy", fn: onBrand },
    { id: "mail", icon: "✉", name: "Wyślij e-mail", desc: "Ręczna wysyłka maila z JARVIS-a (kontrola + AI)", fn: onMail },
    { id: "finance", icon: "💰", name: "Finanse", desc: "Dashboard: projekty, zysk, marża, cash flow, KPI", fn: onFinance },
    { id: "sent", icon: "📤", name: "Wysłane", desc: "Gdzie wysłałem maile", fn: onSent },
    { id: "web", icon: "🌐", name: "Kreator stron", desc: "Zbuduj witrynę", fn: onWeb },
    { id: "hud", icon: "👁", name: "Wizja HUD", desc: "Kamera — co widzisz?", fn: onHud },
    ...(onScreen ? [{ id: "screen", icon: "🖥️", name: "Mój ekran", desc: "Spójrz i przeanalizuj", fn: onScreen }] : []),
    { id: "studio", icon: "🎨", name: "Studio Obrazów", desc: "Generuj/edytuj", fn: onStudio },
    { id: "projects", icon: "📁", name: "Projekty", desc: "Projekty / dokumenty", fn: onProjects },
    { id: "history", icon: "🕘", name: "Historia", desc: "Historia rozmów", fn: onHistory },
    { id: "data", icon: "▣", name: "Moje dane i kopie", desc: "Zadania, targ, audyt, kopie zapasowe…", fn: onData },
    { id: "gadgets", icon: "🧰", name: "Gadżety", desc: "Latarka, kompas, QR…", fn: onGadgets },
    // Pomoc i FAQ scalone w JEDNO wejście (mniej duplikatów). Otwiera szybki start; FAQ jest w środku.
    { id: "helpfaq", icon: "❓", name: "Pomoc i FAQ", desc: "Szybki start i do czego służy każda funkcja", fn: onHelp },
    { id: "admin", icon: "🔐", name: "Administrator", desc: "Panel (licencje)", fn: onAdmin },
  ];

  // „Wszystkie funkcje" — pełna taksonomia z centerModel (jedno źródło prawdy, testowane: każde id
  // osiągalne, bez duplikatów). Sześć CELÓW pokazujemy osobno na górze.
  const GROUPS = CENTER_GROUPS;

  type Item = (typeof items)[number];
  const byId = new Map<string, Item>(items.map((i) => [i.id, i]));

  // Adaptive UI: po tygodniu danych „⭐ Skróty" na górze pokazują najczęściej używane
  // funkcje (wg pory dnia) — reszta menu zostaje czytelnie pogrupowana poniżej.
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

  // Wyszukiwarka: ignoruje wielkość liter i polskie znaki (ł→l, ż→z…), szuka w nazwie i opisie.
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "") // zdejmij znaki diakrytyczne (ą→a, ż→z…)
      .replace(/ł/g, "l"); // ł → l (nie rozkłada się przez NFD)
  const q = norm(query.trim());
  const filtered = q ? items.filter((it) => norm(`${it.name} ${it.desc}`).includes(q)) : null;

  // Sekcje do wyświetlenia. Przy wyszukiwaniu — jedna płaska lista wyników (bez grupowania).
  const sections: { title: string; rows: Item[] }[] = [];
  if (filtered) {
    if (filtered.length) sections.push({ title: `🔎 Wyniki (${filtered.length})`, rows: filtered });
  } else {
    if (activeGroup === "all" && shortcuts.length) {
      sections.push({ title: "⭐ Skróty (najczęściej używane)", rows: shortcuts });
    }
    for (const g of GROUPS) {
      if (activeGroup !== "all" && g.title !== activeGroup) continue;
      const rows = g.ids.map((id) => byId.get(id)).filter((x): x is Item => !!x);
      if (rows.length) sections.push({ title: g.title, rows });
    }
  }

  const OVERLAY_ITEMS = new Set(["boss", "command", "notifications", "hud", "screen"]);

  const openItem = (it: Item | undefined) => {
    if (!it) return;
    track(it.id);
    it.fn();
    if (OVERLAY_ITEMS.has(it.id)) onClose();
  };

  const Tile = (it: Item) => (
    <button
      key={it.id}
      type="button"
      className="menu-tile"
      title={it.desc}
      onClick={() => openItem(it)}
    >
      <span className="ic" aria-hidden="true">{it.icon}</span>
      <span className="nm">{it.name}</span>
      <span className="ds">{it.desc}</span>
    </button>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide" role="dialog" aria-modal="true" aria-label="Centrum" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>Centrum</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          {/* ⚡ Teraz — jedna najlepsza czynność na górze Centrum (ten sam silnik co ekran startowy).
              Tylko gdy nie szukasz; wszystkie kafle/grupy poniżej bez zmian. */}
          {!query.trim() && (() => {
            const a = (() => { try { return nextBestAction(store.data, Date.now()); } catch { return null; } })();
            if (!a) return null;
            return (
              <button
                type="button"
                className="journal-card"
                onClick={() => {
                  requestScreen(a.screen);
                  if (a.screen === "boss" || a.screen === "hud") onClose();
                }}
                style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 10, padding: "10px 12px", borderRadius: 12, border: "1px solid var(--gold)", background: "linear-gradient(135deg, rgba(245,200,90,.08), transparent 70%)", cursor: "pointer" }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--gold)" }}>⚡ TERAZ</span>
                <span style={{ display: "block", fontSize: 14, fontWeight: 700, marginTop: 2 }}>{a.what}</span>
                <span className="muted" style={{ display: "block", fontSize: 12, marginTop: 2 }}>{a.why}</span>
              </button>
            );
          })()}
          <input
            className="menu-search"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Szukaj funkcji… (np. strony, leady, głos, pamięć)"
            aria-label="Szukaj funkcji"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {/* SZEŚĆ celów — jedno, proste menu na górze. Reszta to „Wszystkie funkcje" z szybkim filtrem kategorii. */}
          {!query.trim() && (
            <>
              <h3 className="menu-sec">🎯 Główne cele</h3>
              <div className="menu-grid menu-grid-goals">
                {CENTER_GOALS.map((g) => {
                  const target = byId.get(g.opens);
                  return (
                    <button key={g.id} type="button" className="menu-tile" title={g.desc} onClick={() => openItem(target)}>
                      <span className="ic" aria-hidden="true">{g.icon}</span>
                      <span className="nm">{g.label}</span>
                      <span className="ds">{g.desc}</span>
                    </button>
                  );
                })}
              </div>
              <div className="menu-sec-head">
                <h3 className="menu-sec" style={{ margin: 0 }}>📚 Wszystkie funkcje</h3>
                <span className="muted num-tab" style={{ fontSize: 11.5 }}>{items.length} modułów</span>
              </div>
              <div className="menu-filter-bar" role="tablist" aria-label="Filtruj kategorie funkcji">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeGroup === "all"}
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
                    className={`menu-filter-pill ${activeGroup === g.title ? "on" : ""}`}
                    onClick={() => setActiveGroup(g.title)}
                  >
                    {g.title}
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
