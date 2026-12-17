/**
 * JARVIS Adaptive Command Center — Hierarchiczna Nawigacja 6-Kategorialna (navHierarchy)
 *
 * Organizuje wszystkie istniejące moduły bez ich usuwania w 6 przejrzystych, zwijanych
 * kategorii (ROZMOWA, INTELIGENCJA, DESKTOP OPERATOR, ZADANIA I BIZNES, INTEGRACJE, CENTRUM SYSTEMU),
 * z obsługą wyszukiwania bez polskich znaków i ukrywania nieużywanych modułów.
 *
 * 100% zgodny z ES2019 (Chrome 79 / Samsung S9).
 */

export type NavCategoryId =
  | "conversation"
  | "intelligence"
  | "desktop"
  | "tasks"
  | "integrations"
  | "system";

export type NavItemKind = "chat" | "live" | "split" | "screen" | "foveated" | "guardian" | "settings" | "more";

export interface NavItemDef {
  id: string;
  label: string;
  keywords: string;
  category: NavCategoryId;
  kind: NavItemKind;
  target: string;
  gateId?: string;
  desktopOnly?: boolean;
  badgeText?: string;
  badgeTone?: "accent" | "live" | "neutral";
  /** Czy pozycja pojawia się również w uproszczonym podsumowaniu dla początkujących. */
  essential?: boolean;
}

export interface NavCategoryDef {
  id: NavCategoryId;
  label: string;
  description: string;
}

export const NAV_CATEGORIES: NavCategoryDef[] = [
  {
    id: "conversation",
    label: "ROZMOWA",
    description: "Czat, głos Full-Duplex, historia i pamięć rozmów",
  },
  {
    id: "intelligence",
    label: "INTELIGENCJA",
    description: "Pamięć faktów, autonomia, agenci DAG, AETHER 3D i modele",
  },
  {
    id: "desktop",
    label: "DESKTOP OPERATOR",
    description: "Sterowanie komputerem, przeglądarka, kod, elektronika i IoT",
  },
  {
    id: "tasks",
    label: "ZADANIA I BIZNES",
    description: "Zadania, projekty, Puls Dnia, CRM, finanse, ImPULS i strony WWW",
  },
  {
    id: "integrations",
    label: "INTEGRACJE",
    description: "Dostawcy AI, MCP, GPU Hub, skille i profil przenośny",
  },
  {
    id: "system",
    label: "CENTRUM SYSTEMU",
    description: "Command Center, diagnostyka, bezpieczeństwo i ustawienia",
  },
];

export const NAV_ITEMS: NavItemDef[] = [
  // === ROZMOWA ===
  {
    id: "chat",
    label: "Czat główny",
    keywords: "czat rozmowa asystent polecenie home",
    category: "conversation",
    kind: "chat",
    target: "chat",
    essential: true,
  },
  {
    id: "live",
    label: "Rozmowa Live",
    keywords: "glos voice rozmowa na zywo mikrofon sluchawka",
    category: "conversation",
    kind: "live",
    target: "live",
    gateId: "live",
    essential: true,
  },
  {
    id: "history",
    label: "Historia rozmów",
    keywords: "historia czaty poprzednie zapisane rozmowy",
    category: "conversation",
    kind: "screen",
    target: "history",
  },
  {
    id: "recall",
    label: "Wyszukiwarka Recall",
    keywords: "recall szukaj archiwum rozmow pamiec",
    category: "conversation",
    kind: "screen",
    target: "recall",
  },

  // === INTELIGENCJA ===
  {
    id: "goalStatus",
    label: "Centrum Autonomii",
    keywords: "autonomia cele plan kroki dowody pauza stop",
    category: "intelligence",
    kind: "screen",
    target: "goalStatus",
    gateId: "goalStatus",
    essential: true,
  },
  {
    id: "agentWorkspace",
    label: "Agenci DAG (Zespół)",
    keywords: "agenci zespol dag orkiestracja developer researcher",
    category: "intelligence",
    kind: "screen",
    target: "agentWorkspace",
  },
  {
    id: "memory",
    label: "Pamięć i Fakty",
    keywords: "pamiec fakty preferencje decyzje kontekst",
    category: "intelligence",
    kind: "screen",
    target: "memory",
    essential: true,
  },
  {
    id: "worldBrain",
    label: "World Brain",
    keywords: "world brain graf wiedzy vault blizny encje",
    category: "intelligence",
    kind: "screen",
    target: "worldBrain",
  },
  {
    id: "aether",
    label: "AETHER 3D",
    keywords: "aether synth postac 3d awatar tsg",
    category: "intelligence",
    kind: "screen",
    target: "aether",
    badgeText: "3D",
    badgeTone: "accent",
  },
  {
    id: "galaxy",
    label: "Galaktyka 3D",
    keywords: "galaktyka 3d mapa wiedzy wezly",
    category: "intelligence",
    kind: "split",
    target: "galaxy",
    gateId: "galaxy",
    badgeText: "3D",
    badgeTone: "accent",
  },
  {
    id: "mind",
    label: "Umysł JARVIS-a",
    keywords: "umysl mind analiza kontekst stan",
    category: "intelligence",
    kind: "screen",
    target: "mind",
  },

  // === DESKTOP OPERATOR ===
  {
    id: "foveated",
    label: "Pod kursorem (AR)",
    keywords: "desktop operator mysz ekran kursor ghost ar okno",
    category: "desktop",
    kind: "foveated",
    target: "foveated",
    gateId: "live",
    desktopOnly: true,
    badgeText: "AR",
    badgeTone: "accent",
    essential: true,
  },
  {
    id: "browserOperator",
    label: "Browser Operator",
    keywords: "przegladarka playwright internet karty dom formulaze",
    category: "desktop",
    kind: "screen",
    target: "browserOperator",
    essential: true,
  },
  {
    id: "forge",
    label: "Jarvis Forge (Kod)",
    keywords: "forge kod terminal ide diff repozytorium git",
    category: "desktop",
    kind: "screen",
    target: "forge",
    gateId: "forge",
  },
  {
    id: "hud",
    label: "Wizja / Podgląd ekranu",
    keywords: "wizja kamera zrzut ekranu ocr",
    category: "desktop",
    kind: "screen",
    target: "hud",
  },
  {
    id: "electronicLab",
    label: "Electronic Lab",
    keywords: "elektronika pcb schematy kicad bom magazyn czesci",
    category: "desktop",
    kind: "screen",
    target: "electronicLab",
  },
  {
    id: "iotHub",
    label: "IoT & Druk 3D",
    keywords: "iot mqtt esp32 drukarka 3d chiron gcode",
    category: "desktop",
    kind: "screen",
    target: "iotHub",
  },

  // === ZADANIA I BIZNES ===
  {
    id: "tasks",
    label: "Zadania",
    keywords: "zadania lista todo checklist priorytety",
    category: "tasks",
    kind: "split",
    target: "tasks",
    essential: true,
  },
  {
    id: "projects",
    label: "Projekty",
    keywords: "projekty kontekst katalog pliki",
    category: "tasks",
    kind: "split",
    target: "projects",
    essential: true,
  },
  {
    id: "pulse",
    label: "Puls Dnia",
    keywords: "puls dnia overview priorytety przypomnienia",
    category: "tasks",
    kind: "split",
    target: "pulse",
    essential: true,
  },
  {
    id: "flow",
    label: "Tryb Flow",
    keywords: "flow skupienie blok pracy pomodoro",
    category: "tasks",
    kind: "screen",
    target: "flow",
  },
  {
    id: "audit",
    label: "Historia działań",
    keywords: "audyt logi operacje historia kolejka",
    category: "tasks",
    kind: "screen",
    target: "audit",
  },
  {
    id: "sales",
    label: "Klienci (CRM)",
    keywords: "klienci crm leady sprzedaz oferty",
    category: "tasks",
    kind: "screen",
    target: "sales",
    gateId: "sales",
  },
  {
    id: "finance",
    label: "Finanse",
    keywords: "finanse marza faktury przychody budzet",
    category: "tasks",
    kind: "screen",
    target: "finance",
  },
  {
    id: "impuls",
    label: "ImPULS CMS",
    keywords: "impuls akademia cms sklep zamowienia produkty",
    category: "tasks",
    kind: "screen",
    target: "impuls",
    badgeText: "A-Z",
    badgeTone: "accent",
  },
  {
    id: "web",
    label: "Kreator Stron WWW",
    keywords: "strona www kreator landing sklep seo eksport",
    category: "tasks",
    kind: "screen",
    target: "web",
    gateId: "web",
  },

  // === INTEGRACJE ===
  {
    id: "integrations",
    label: "Integracje i Połączenia",
    keywords: "integracje polaczenia ollama poczta google kalendarz mcp api",
    category: "integrations",
    kind: "split",
    target: "integrations",
    essential: true,
  },
  {
    id: "skillsManager",
    label: "Skille & MCP",
    keywords: "skille umiejetnosci mcp serwery wtyczki pluginy",
    category: "integrations",
    kind: "screen",
    target: "skillsManager",
  },
  {
    id: "gpu",
    label: "GPU Hub (Colab / Modal)",
    keywords: "gpu colab modal serverless chmura compute",
    category: "integrations",
    kind: "split",
    target: "gpu",
  },
  {
    id: "portableProfile",
    label: "Profil USB & Kopia",
    keywords: "usb profil dysk przenosny backup asymilacja",
    category: "integrations",
    kind: "screen",
    target: "portableProfile",
  },

  // === CENTRUM SYSTEMU ===
  {
    id: "command-center",
    label: "Command Center 3.0",
    keywords: "command center silniki aktualizacja colab cu system",
    category: "system",
    kind: "screen",
    target: "command-center",
    essential: true,
  },
  {
    id: "missionControl",
    label: "Mission Control",
    keywords: "mission control worktree self-dev watchdog boot",
    category: "system",
    kind: "screen",
    target: "missionControl",
  },
  {
    id: "guardian",
    label: "Diagnostyka i Strażnik",
    keywords: "diagnostyka straznik naprawa health check bledy",
    category: "system",
    kind: "guardian",
    target: "guardian",
    essential: true,
  },
  {
    id: "costs",
    label: "Koszty & Limity AI",
    keywords: "koszty limity cu tokeny budzet darmowe free",
    category: "system",
    kind: "screen",
    target: "costs",
  },
  {
    id: "showcase",
    label: "Live Showcase",
    keywords: "showcase demo reality chain prezentacja",
    category: "system",
    kind: "screen",
    target: "showcase",
  },
  {
    id: "settings",
    label: "Ustawienia i Wygląd",
    keywords: "ustawienia personalizacja motyw uklad panele prywatnosc klucze",
    category: "system",
    kind: "settings",
    target: "settings",
    essential: true,
  },
];

const PL_FROM = "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ";
const PL_TO = "acelnoszzacelnoszz";

export function normalizePlSearch(input: string): string {
  const s = String(input || "").toLowerCase();
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    const idx = PL_FROM.indexOf(ch);
    out += idx >= 0 ? PL_TO.charAt(idx) : ch;
  }
  return out.trim();
}

export function filterNavItems(
  items: NavItemDef[],
  query: string,
  opts?: { desktopEnv?: boolean; hiddenModules?: string[]; includeHidden?: boolean },
): NavItemDef[] {
  const q = normalizePlSearch(query);
  const hiddenSet = new Set(opts?.hiddenModules || []);
  const desktopEnv = opts?.desktopEnv !== false;

  return items.filter((item) => {
    if (item.desktopOnly && !desktopEnv) return false;
    if (!opts?.includeHidden && hiddenSet.has(item.id)) return false;
    if (!q) return true;
    const hay = normalizePlSearch(`${item.label} ${item.keywords} ${item.id}`);
    return hay.indexOf(q) >= 0;
  });
}

export function findNavItem(id: string): NavItemDef | undefined {
  return NAV_ITEMS.find((i) => i.id === id);
}
