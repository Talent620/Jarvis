// === Most nawigacyjny: czat → otwórz dowolny moduł (Jeden Jarvis) ===
// Cel: czat (i głos) ma być JEDYNYM pilotem do całej aplikacji — bez szukania zakładek.
// Tu jest lekki pub/sub „intencji otwarcia ekranu" + czyste dopasowanie nazwy do modułu.
// App.tsx subskrybuje i mapuje id → istniejące setShowX. Nieinwazyjne (nowy kanał obok dotychczasowych).

export interface ScreenDef {
  id: string;
  label: string;
  aliases: string[];
}

// Rejestr modułów dostępnych do otwarcia z czatu. Każdy ma id (= klucz w App.tsx), etykietę i aliasy PL.
export const SCREENS: ScreenDef[] = [
  { id: "finance", label: "Finanse", aliases: ["finanse", "finansowy", "pieniądze", "pieniadze", "budżet", "budzet", "zysk", "kpi", "zeszyt finansowy", "dashboard finansowy"] },
  { id: "studio", label: "Studio Obrazów", aliases: ["studio", "obraz", "obrazy", "zdjęcie", "zdjecie", "grafika", "generuj obraz", "edytuj zdjęcie"] },
  { id: "web", label: "Kreator stron", aliases: ["strona", "strony", "kreator", "kreator stron", "www", "landing", "sklep www"] },
  { id: "mail", label: "Wyślij e-mail", aliases: ["mail", "email", "e-mail", "poczta", "napisz maila", "wyślij maila", "wyslij maila"] },
  { id: "sales", label: "Pulpit Sprzedaży", aliases: ["sprzedaż", "sprzedaz", "leady", "lead", "crm", "klienci", "pulpit", "pulpit sprzedaży"] },
  { id: "content", label: "Maszynka do kontentu", aliases: ["kontent", "content", "post", "social", "instagram", "facebook", "tiktok"] },
  { id: "ads", label: "Generator reklam", aliases: ["reklama", "reklamy", "ads", "kampania", "google ads", "meta ads"] },
  { id: "brand", label: "Dusza Marki", aliases: ["marka", "brand", "dusza marki", "ton marki", "kolory marki"] },
  { id: "money", label: "Zarabianie", aliases: ["zarabianie", "autopilot dochodu", "dochód", "dochod"] },
  { id: "sent", label: "Skrzynka wysłanych", aliases: ["wysłane", "wyslane", "skrzynka wysłanych", "wysłane maile"] },
  { id: "costs", label: "Koszty AI", aliases: ["koszty", "koszty ai", "wydatki ai", "ile wydałem na ai"] },
  { id: "memory", label: "Pamięć", aliases: ["pamięć", "pamiec", "wspomnienia", "centrum pamięci"] },
  { id: "worldBrain", label: "World Brain (Graf & Vault)", aliases: ["world brain", "graf świata", "graf swiata", "blizny", "knowledge vault", "pamięć blizn"] },
  { id: "tasks", label: "Zadania", aliases: ["zadania", "todo", "lista zadań", "lista zadan"] },
  { id: "cards", label: "Fiszki", aliases: ["fiszki", "nauka", "powtórki"] },
  { id: "translator", label: "Tłumacz", aliases: ["tłumacz", "tlumacz", "translator", "tłumaczenie"] },
  { id: "transcribe", label: "Transkrypcja", aliases: ["transkrypcja", "transkrybuj", "nagranie na tekst", "audio na tekst"] },
  { id: "bargain", label: "Łowca okazji", aliases: ["okazje", "promocje", "bargain", "łowca okazji"] },
  { id: "whereToBuy", label: "Gdzie kupić", aliases: ["gdzie kupić", "gdzie kupic", "porównywarka cen", "porownywarka cen", "gdzie taniej"] },
  { id: "shoppingList", label: "Lista zakupów", aliases: ["lista zakupów", "lista zakupow", "zakupy", "co kupić", "co kupic"] },
  { id: "boss", label: "Tryb Szefa", aliases: ["szef", "tryb szefa", "boss", "agent"] },
  { id: "mind", label: "Umysł", aliases: ["umysł", "umysl", "mind", "rozumowanie"] },
  { id: "journal", label: "Dziennik", aliases: ["dziennik", "journal"] },
  { id: "projects", label: "Projekty", aliases: ["projekty", "projekt"] },
  { id: "profile", label: "Profil", aliases: ["profil", "o mnie"] },
  { id: "settings", label: "Ustawienia", aliases: ["ustawienia", "settings", "konfiguracja", "opcje"] },
  { id: "status", label: "Status systemu", aliases: ["status", "diagnostyka", "stan systemu"] },
  { id: "gadgets", label: "Gadżety", aliases: ["gadżety", "gadzety"] },
  { id: "hud", label: "HUD / Wizja", aliases: ["hud", "wizja", "kamera ai"] },
  { id: "goal", label: "Zleć cel", aliases: ["cel", "zleć cel", "zlec cel", "do-for-me", "zrób za mnie", "zrob za mnie"] },
  { id: "recall", label: "Recall — znajdź wszystko", aliases: ["recall", "znajdź wszystko", "znajdz wszystko", "szukaj w historii"] },
  { id: "guardian", label: "Diagnoza i naprawa", aliases: ["diagnoza", "napraw", "strażnik", "straznik", "przyspiesz"] },
  { id: "data", label: "Dane i kopia", aliases: ["dane", "kopia", "backup", "eksport danych", "kopia zapasowa"] },
  { id: "history", label: "Historia rozmów", aliases: ["historia", "historia rozmów", "historia rozmow", "poprzednie czaty"] },
  { id: "forge", label: "Jarvis Forge / Autopilot", aliases: ["forge", "jarvis forge", "autopilot kodu", "programowanie", "kodowanie", "autonomiczny programista"] },
  { id: "agentWorkspace", label: "Agent Workspace", aliases: ["agenci", "zespół agentów", "zespol agentow", "agent workspace", "pokaż moich agentów", "pokaz moich agentow", "wirtualny zespół", "wirtualny zespol", "agent developer"] },
  { id: "skillsManager", label: "Skills Manager & MCP", aliases: ["skille", "umiejętności", "umiejetnosci", "skills manager", "otwórz skills manager", "otworz skills manager", "kreator skilli"] },
  { id: "browserOperator", label: "Browser Operator (Playwright)", aliases: ["browser operator", "uruchom browser operator", "operator przeglądarki", "operator przegladarki", "playwright", "przeglądarka operatora"] },
  { id: "electronicLab", label: "Electronic Lab & Inventory", aliases: ["elektronika", "electronic lab", "analiza elektroniki", "zleć analizę elektroniki", "zlec analize elektroniki", "magazyn części", "magazyn czesci", "schemat pcb", "kicad"] },
  { id: "iotHub", label: "IoT Hub & 3D Printing", aliases: ["iot", "iot hub", "temperatura w warsztacie", "jaka jest temperatura w warsztacie", "esp32", "mqtt", "drukarka 3d", "anycubic chiron", "gcode"] },
  { id: "antigravity", label: "Antigravity K53 (QEMU + Laptop MCP)", aliases: ["antigravity", "agy", "antigravity k53", "k53", "asus k53tk", "uruchom antigravity"] },
  { id: "dual-cortex", label: "Dual-Cortex — Sterowanie Ubuntu + Android", aliases: ["dual cortex", "dual-cortex", "sterowanie ubuntu i telefonem", "pilot ubuntu", "wspólny pulpit"] },
  { id: "flow", label: "Tryb Flow — Reżyser Skupienia", aliases: ["flow", "tryb flow", "skupienie", "tryb skupienia", "pomodoro", "focus", "parking myśli", "parking mysli"] },
  { id: "soul", label: "Anioł Stróż & Kompas Życia", aliases: ["anioł stróż", "aniol stroz", "anioł", "aniol", "kompas życia", "kompas zycia", "wartości", "wartosci", "przymierze", "skarbiec zwycięstw", "skarbiec zwyciestw", "kapsuła czasu", "kapsula czasu", "oddech"] },
  { id: "update", label: "Aktualizuj JARVIS", aliases: ["aktualizuj", "aktualizacja", "aktualizacje", "pobierz aktualizację", "pobierz aktualizacje", "nowa wersja", "update"] },
  { id: "galaxy", label: "Galaktyka 3D — Mapa Wiedzy", aliases: ["galaktyka", "galaktyka 3d", "galaktykę", "galaktyke", "galaktykę 3d", "mapa 3d", "mapę 3d", "mape 3d", "mapa wiedzy", "neural galaxy", "graf wiedzy"] },
  { id: "integrations", label: "Centrum Połączeń i Integracji", aliases: ["integracje", "połączenia", "polaczenia", "kreator integracji", "browser bridge", "browserbridge", "wtyczka przeglądarki", "mcp"] },
  { id: "impuls", label: "ImPULS Akademia A–Z", aliases: ["impuls", "impuls akademia", "impuls finanse", "panel strony", "zarządzanie stroną", "zarzadzanie strona", "centrum impuls", "adbot"] },
  { id: "goalStatus", label: "Centrum Autonomii — Cele i Misje", aliases: ["autonomia", "centrum autonomii", "cele jarvisa", "aktywne cele", "status celów", "misje w tle"] },
  { id: "missionControl", label: "Mission Control — Self-Dev & Watchdog", aliases: ["mission control", "samorozwój", "self-dev", "boot watchdog", "worktree", "rollback wydania"] },
  { id: "portableProfile", label: "Portable Profile Center (USB & Cloud)", aliases: ["portable profile", "profil usb", "pendrive", "asymilacja hosta", "jvault", "backup google drive"] },
  { id: "showcase", label: "Live Showcase & QR Challenge", aliases: ["showcase", "live showcase", "pokaz na żywo", "pokaz na zywo", "qr challenge", "reality chain"] },
  { id: "aether", label: "JARVIS AETHER Omniverse", aliases: ["aether", "aether omniverse", "obecność 3d", "obecnosc 3d", "synth", "holo warsztat", "silnik dc", "pokaż palcem", "pokaz palcem", "desktop companion"] },
  { id: "admin", label: "Administrator", aliases: ["administrator", "panel admina", "licencje"] },
];

type Cb = (id: string) => void;
const subs = new Set<Cb>();

/** Subskrybuj prośby o otwarcie ekranu (App.tsx). Zwraca funkcję odpinającą. */
export function onScreenRequest(cb: Cb): () => void {
  if (typeof window !== "undefined" && (window as unknown as Record<string, unknown>).__JARVIS_E2E__) {
    (window as unknown as Record<string, unknown>).__jarvisOpenScreen = requestScreen;
  }
  subs.add(cb);
  return () => { subs.delete(cb); };
}

/** Poproś o otwarcie ekranu po id (woła narzędzie czatu). Błąd jednego listenera nie blokuje reszty. */
export function requestScreen(id: string): void {
  subs.forEach((cb) => { try { cb(id); } catch { /* izoluj */ } });
}

/** Pure: dopasuj nazwę/intencję do modułu (po id, etykiecie, aliasach). Dokładne trafienie wygrywa,
 *  inaczej najdłuższy alias zawarty w pytaniu. S9-safe (bez /u). Zwraca null, gdy nic nie pasuje. */
export function resolveScreen(query: string): ScreenDef | null {
  const q = (query || "").toLowerCase().trim();
  if (!q) return null;
  let best: ScreenDef | null = null;
  let bestLen = 0;
  for (const s of SCREENS) {
    const cands = [s.id, s.label.toLowerCase(), ...s.aliases];
    for (const c of cands) {
      if (q === c) return s; // dokładne dopasowanie ma pierwszeństwo
      if (c.length >= 3 && q.includes(c) && c.length > bestLen) { best = s; bestLen = c.length; }
    }
  }
  return best;
}
