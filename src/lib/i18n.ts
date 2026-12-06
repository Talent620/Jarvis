// Lekka warstwa i18n (PL/EN) — czysta i testowalna, bez zależności. Klucz → tekst w danym języku,
// z fallbackiem na polski (źródło prawdy) i prostą interpolacją {zmiennych}. Cel 10/10 oś #6:
// odblokowanie rynku EN; zasada „nowy kod bez zaszytych stringów" — używaj t(key, lang).
export type Lang = "pl" | "en";

type Dict = Record<string, string>;

// Polski = źródło prawdy (pełny). EN uzupełniany etapami; brak klucza w EN → fallback na PL.
const PL: Dict = {
  "empty.greeting": "Witaj. Jestem JARVIS.",
  "empty.prompt": "Powiedz „Jarvis” lub napisz polecenie.",
  "empty.needsSetup": "Aby rozmawiać z pełnym AI, podłącz darmowy klucz, Google Colab GPU albo zacznij od razu offline (0 zł).",
  "empty.addKey": "Dodaj darmowy klucz",
  "empty.autoSetup": "Wykryj automatycznie",
  "empty.startColab": "Uruchom Colab GPU",
  "empty.connectColab": "Połącz Colab (1 klik)",
  "empty.startOffline": "Start 0 zł offline",
  "empty.startersTitle": "Od czego zaczniemy?",
  "empty.starter.plan": "Zaplanuj mój dzień",
  "empty.starter.planDesc": "3 priorytety i spokojny harmonogram",
  "empty.starter.planPrompt": "Pomóż mi ułożyć konkretny plan na dziś: wybierz 3 najważniejsze priorytety i zrób prostą listę zadań.",
  "empty.starter.offer": "Napisz ofertę lub mail",
  "empty.starter.offerDesc": "konkretny, bez lania wody",
  "empty.starter.offerPrompt": "Napisz krótki, skuteczny e-mail ofertowy — zapytaj mnie w 2 zdaniach o produkt i klienta.",
  "empty.starter.web": "Zbuduj stronę WWW",
  "empty.starter.webDesc": "Kreator Site OS z podglądem na żywo",
  "empty.starter.galaxy": "Otwórz Galaktykę 3D",
  "empty.starter.galaxyDesc": "przestrzenna mapa zadań, projektów i pamięci",
  "empty.hint": "☎ rozmowa na żywo · ＋ nowa rozmowa · ⌘K polecenia",
  "edge.badges": "🔒 Prywatny · ♾ Bez limitów · 🧠 Pamięta Ciebie · ⚡ Działa offline",
  "settings.language": "Język interfejsu",
  "lang.pl": "Polski",
  "lang.en": "English",
};

const EN: Dict = {
  "empty.greeting": "Hello. I'm JARVIS.",
  "empty.prompt": "Say “Jarvis” or type a command.",
  "empty.needsSetup": "Connect a free API key, launch Google Colab GPU, or start offline right away ($0).",
  "empty.addKey": "Add a free key",
  "empty.autoSetup": "Auto-detect setup",
  "empty.startColab": "Launch Colab GPU",
  "empty.connectColab": "Connect Colab (1 click)",
  "empty.startOffline": "Start offline ($0)",
  "empty.startersTitle": "Where should we start?",
  "empty.starter.plan": "Plan my day",
  "empty.starter.planDesc": "3 clear priorities & calm schedule",
  "empty.starter.planPrompt": "Help me build a focused plan for today: pick 3 top priorities and turn them into a simple task list.",
  "empty.starter.offer": "Draft an email or offer",
  "empty.starter.offerDesc": "sharp, persuasive, zero fluff",
  "empty.starter.offerPrompt": "Draft a concise, effective outreach email — ask me 2 quick questions about my offer and audience first.",
  "empty.starter.web": "Build a website",
  "empty.starter.webDesc": "Site OS builder with live preview",
  "empty.starter.galaxy": "Open 3D Neural Galaxy",
  "empty.starter.galaxyDesc": "spatial map of tasks, projects & memory",
  "empty.hint": "☎ live talk · ＋ new chat · ⌘K commands",
  "edge.badges": "🔒 Private · ♾ No limits · 🧠 Remembers you · ⚡ Works offline",
  "settings.language": "Interface language",
  "lang.pl": "Polski",
  "lang.en": "English",
};

const DICTS: Record<Lang, Dict> = { pl: PL, en: EN };

/** Pure: ustal język — zapis użytkownika ma pierwszeństwo, inaczej z przeglądarki (domyślnie PL). */
export function detectLang(saved: string | undefined, navLang: string | undefined): Lang {
  if (saved === "pl" || saved === "en") return saved;
  return /^en\b|^en-/i.test(navLang || "") ? "en" : "pl";
}

/** Pure: tłumaczenie klucza. Fallback: EN→PL→sam klucz. Interpolacja {zmienna}. */
export function t(key: string, lang: Lang, vars?: Record<string, string | number>): string {
  let s = DICTS[lang]?.[key] ?? PL[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(vars[k]));
  return s;
}
