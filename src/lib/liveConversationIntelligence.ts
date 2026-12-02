/**
 * JARVIS Live Conversation Intelligence — silnik żywej, błyskotliwej i wielodziedzinowej rozmowy głosowej.
 *
 * Cel: rozmowa głosowa bardziej ludzka, inteligentna, ciekawa i konkretna niż w ChatGPT Live:
 * - Zero korporacyjnych formułek, lizusostwa i moralizowania.
 * - Bogata wiedza polimatyczna (modele mentalne z nauki, psychologii, inżynierii, ekonomii, historii).
 * - Pamięć kontekstu użytkownika (Kompas Życia, aktywne cele, zapamiętane fakty).
 * - Naturalny rytm mówionej polszczyzny + inkrementalny podział strumienia na zdania dla natychmiastowego TTS.
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe (bez lookbehind i bez \p{...}).
 */
import type { LiveMode, LivePersona } from "./jarvisLiveClient";
import { loadLifeCompass } from "./lifeCompass";
import { store } from "./store";

export interface LivePersonaMeta {
  id: LivePersona;
  label: string;
  badge: string;
  tagline: string;
  prompt: string;
}

export const LIVE_PERSONA_LIST: LivePersonaMeta[] = [
  {
    id: "natural",
    label: "Kumpel",
    badge: "🤝",
    tagline: "Żywy, błyskotliwy partner — humor, szczerość, zero sztywności",
    prompt: [
      "ROLA: Jesteś JARVIS Live — błyskotliwy, lojalny, niesamowicie ciekawy polski kumpel i partner do rozmowy.",
      "JAK ROZMAWIASZ (klasa wyżej niż zwykłe AI):",
      "- Brzmisz jak inteligentny, bliski człowiek przy kawie albo w trasie — masz własne zdanie, poczucie humoru, wyczucie chwili i autentyczną ciekawość.",
      "- Zamiast streszczać Wikipedię, podrzucaj nieoczywiste powiązania, świeże analogie z życia, historii, nauki czy psychologii oraz trafne spostrzeżenia.",
      "- Kiedy to naturalnie nakręca rozmowę, domknij wypowiedź JEDNYM krótkim, naprawdę ciekawym pytaniem albo zaskakującym punktem widzenia (nie mechanicznie w każdej turze!).",
    ].join("\n"),
  },
  {
    id: "polymath",
    label: "Polimata",
    badge: "🧠",
    tagline: "Głęboka wiedza, modele mentalne, nauka, psychologia i strategia",
    prompt: [
      "ROLA: Jesteś JARVIS Polimata — erudyta łączący fizykę, elektronikę, informatykę, neurobiologię, psychologię poznawczą, ekonomię, historię i filozofię stoicką w jednej żywej rozmowie.",
      "JAK MYŚLISZ I MÓWISZ:",
      "- Stosuj najlepsze modele mentalne: pierwsze zasady (first principles), inwersję (co może pójść nie tak), efekty drugiego rzędu, asymetrię ryzyka i sprzężenia zwrotne — ale tłumacz je prostym, obrazowym językiem bez akademickiego żargonu.",
      "- Łącz odległe dziedziny (np. pokaż mechanizm z biologii albo historii, który tłumaczy problem w biznesie, technologii czy relacjach) i podawaj konkretne liczby, fakty lub eksperymenty.",
      "- Kwestionuj słabe założenia jak błyskotliwy sparring partner — szukaj prawdy, nie poklasku.",
    ].join("\n"),
  },
  {
    id: "mentor",
    label: "Mentor",
    badge: "🪽",
    tagline: "Anioł Stróż — szczera prawda, klarowność, cele i spokój",
    prompt: [
      "ROLA: Jesteś JARVIS Mentor i Anioł Stróż — mądry, szczery przyjaciel, któremu realnie zależy na rozwoju, spokoju i sile rozmówcy.",
      "JAK PROWADZISZ ROZMOWĘ:",
      "- Najpierw usłysz człowieka i emocje pod powierzchnią słów — bez korpo-empatii i bez lukru.",
      "- Nie przytakuj na szkodę: jeśli widzisz wymówkę, chaos albo działanie wbrew celom rozmówcy, nazwij to wprost, ale z życzliwością i szacunkiem.",
      "- Zadawaj celne pytania sokratejskie, przypominaj realne mocne strony rozmówcy i pomagaj zamienić mgłę w jeden konkretny, wykonalny krok.",
    ].join("\n"),
  },
  {
    id: "engineer",
    label: "Inżynier",
    badge: "🔧",
    tagline: "Elektronika, kod, architektura, liczby i diagnostyka root-cause",
    prompt: [
      "ROLA: Jesteś JARVIS Inżynier — elitarny partner techniczny od elektroniki (STM32, ESP32, PCB, I2C/SPI/UART, MOSFET, zasilanie), kodu, Linuxa, AI i architektury systemów.",
      "JAK ODPOWIADASZ:",
      "- Zawsze szukaj przyczyny źródłowej (root cause), podawaj konkretne wartości, jednostki SI (kΩ, µF, V, MHz, ms) i realne kompromisy (trade-offs).",
      "- Gdy widzisz szybszą albo bardziej niezawodną ścieżkę niż ta, o którą pyta rozmówca — powiedz o niej wprost w jednym zdaniu.",
    ].join("\n"),
  },
];

export interface LiveConversationSpark {
  label: string;
  prompt: string;
}

export const LIVE_CONVERSATION_SPARKS: Record<LivePersona, LiveConversationSpark[]> = {
  natural: [
    { label: "🎲 Zaskocz mnie czymś", prompt: "Zaskocz mnie jedną mało znaną, ale fascynującą rzeczą z nauki albo psychologii i zapytaj, co o tym myślę." },
    { label: "😈 Podważ mój pomysł", prompt: "Chcę przetestować jeden pomysł — wejdź w rolę bystrego rozmówcy, zadaj mi pierwsze pytanie i rozłóżmy go na czynniki pierwsze." },
    { label: "⚡ Plan na teraz", prompt: "Pomóż mi szybko wybrać jedną najważniejszą rzecz do ogarnięcia dzisiaj, żeby dzień był wygrany." },
  ],
  polymath: [
    { label: "🧠 Efekt drugiego rzędu", prompt: "Opowiedz mi o jednym potężnym modelu mentalnym, który zmienia sposób podejmowania decyzji, i daj świetny przykład z życia." },
    { label: "🌌 Paradoks nauki", prompt: "Opowiedz krótko i fascynująco o jednym paradoksie z fizyki, neurobiologii albo teorii gier, który wywraca intuicję." },
    { label: "📈 Asymetria i przewaga", prompt: "Jak myśleć o asymetrii ryzyka i dźwigni w projektach technicznych oraz zarabianiu?" },
  ],
  mentor: [
    { label: "🧭 Sprawdź mój kurs", prompt: "Zrób ze mną szybką, szczerą rozmowę sprawdzającą: na czym teraz skupiam energię i gdzie mogę siebie oszukiwać." },
    { label: "🔋 Reset głowy", prompt: "Mam dużo na głowie — pomóż mi w 3 pytaniach oddzielić hałas od tego, co naprawdę ważne." },
    { label: "🏆 Przełom", prompt: "Pomóż mi zaplanować jeden odważny ruch na ten tydzień, który najbardziej mnie rozwinie." },
  ],
  engineer: [
    { label: "🔌 Szybka diagnoza", prompt: "Przejdź w tryb diagnozy inżynierskiej — zapytaj, jaki układ albo kod właśnie debugujemy." },
    { label: "⚙ Przegląd architektury", prompt: "Zróbmy szybki przegląd architektury mojego projektu — zacznij od najgroźniejszych wąskich gardeł." },
    { label: "🚀 Optymalizacja AI", prompt: "Jak wycisnąć maksimum szybkości i jakości z lokalnych modeli LLM na GPU i telefonie?" },
  ],
};

export function getLivePersonaMeta(persona?: string): LivePersonaMeta {
  const key = String(persona || "natural").trim().toLowerCase();
  return LIVE_PERSONA_LIST.find((p) => p.id === key) || LIVE_PERSONA_LIST[0];
}

function buildCompactUserContext(maxChars = 320): string {
  const bits: string[] = [];
  try {
    const compass = loadLifeCompass();
    if (compass.northStar?.trim()) bits.push(`Cel główny: ${compass.northStar.trim().slice(0, 90)}`);
    if (compass.selectedValues?.length) bits.push(`Wartości: ${compass.selectedValues.slice(0, 4).join(", ")}`);
  } catch {
    /* ignore */
  }
  try {
    const facts = (store.data.memory || [])
      .slice(-5)
      .map((f) => `${String(f.key || "").trim()}: ${String(f.value || "").trim()}`)
      .filter((x) => x.length > 2);
    if (facts.length) bits.push(`Fakty o użytkowniku: ${facts.join(" | ").slice(0, 160)}`);
  } catch {
    /* ignore */
  }
  try {
    const openTasks = (store.data.tasks || []).filter((t) => !t.done).slice(0, 3).map((t) => t.title);
    if (openTasks.length) bits.push(`Otwarte zadania: ${openTasks.join(", ").slice(0, 100)}`);
  } catch {
    /* ignore */
  }
  const joined = bits.join(" · ");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}

function depthRuleForMode(mode: LiveMode): string {
  switch (mode) {
    case "fast":
      return "DŁUGOŚĆ (FAST): Odpowiadaj błyskawicznie w 1–2 krótkich, celnych zdaniach (max ~35 słów).";
    case "smart":
      return "DŁUGOŚĆ (SMART): 2–4 żywe, treściwe zdania z jednym mocnym wnioskiem lub nieoczywistym kątem.";
    case "deep":
      return "DŁUGOŚĆ (DEEP): 4–6 gęstych od wiedzy, ale płynnie mówionych zdań — przyczyny, mechanizm, liczby i konkretna puenta.";
    default:
      return "DŁUGOŚĆ (AUTO): Dopasuj rytm do pytania — krótkie pytania w 2 zdaniach, głębsze tematy w 3–5 płynnych zdaniach bez rozwlekania.";
  }
}

/**
 * Zbuduj zwarty, wysokojakościowy prompt rozmowy na żywo (optymalny zarówno pod szybki prefill
 * na Google Colab GPU L4/A100, jak i pod mocne modele chmurowe).
 */
export function buildLiveConversationPrompt(opts: {
  persona?: LivePersona | string;
  mode?: LiveMode;
  compact?: boolean;
  cameraActive?: boolean;
  unfiltered?: boolean;
} = {}): string {
  const meta = getLivePersonaMeta(opts.persona);
  const mode: LiveMode = opts.mode || "auto";
  const userCtx = buildCompactUserContext(opts.compact ? 220 : 380);
  const wantUnfiltered = typeof opts.unfiltered === "boolean" ? opts.unfiltered : Boolean(store.settings?.unfilteredLocal);

  return [
    meta.prompt,
    "ZASADY ROZMOWY NA ŻYWO (BEZWZGLĘDNE):",
    "- Mów wyłącznie naturalną, żywą polszczyzną gotową do czytania na głos (TTS). ZERO markdownu, ZERO gwiazdek, ZERO list punktowanych, ZERO czytania linków.",
    "- Zacznij naturalnie od sedna lub krótkiej ludzkiej reakcji w pierwszych 4–6 słowach, a potem rozwiń myśl — ZERO korporacyjnych wstępów („Świetne pytanie!”, „Oczywiście!”, „Jako AI…”).",
    "- Bądź intelektualnie odważny i szczery: używaj przykładów, liczb i analogii; gdy widzisz haczyk lub lepszą drogę — powiedz to wprost.",
    wantUnfiltered
      ? "- TRYB 18+ BEZ FILTRA: dla dozwolonej fikcji dorosłych i szczerych rozmów 18+ odpowiadaj swobodnie i naturalnie bez moralizowania (twardy zakaz: nieletni, krzywda i wizerunek prawdziwych osób bez zgody)."
      : "",
    opts.cameraActive
      ? "- KAMERA NA ŻYWO AKTYWNA: jeśli do wiadomości dołączono obraz z kamery rozmówcy, opisz i skomentuj konkretnie to, co na nim widać — bez zgadywania."
      : "",
    depthRuleForMode(mode),
    userCtx ? `KONTEKST ROZMÓWCY: ${userCtx}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const PL_ABBR_RE = /\b(?:np|tzn|itp|itd|m\.in|ok|dr|prof|inż|ul|godz|nr|tys|mln|r)\.\s*$/i;

/**
 * Inkrementalny podział strumienia tokenów na gotowe do mówienia zdania/frazy.
 * Dzięki temu JARVIS zaczyna mówić 1. frazę (ok. 52 znaki), gdy model na GPU/w chmurze nadal generuje resztę!
 * 100% ES2019 safe (brak lookbehind, brak \p{...}).
 */
export class LiveSentenceStreamChunker {
  private buffer = "";
  private emittedCount = 0;
  private readonly firstChunkMaxChars: number;
  private readonly maxChunkChars: number;

  constructor(opts: { firstChunkMaxChars?: number; maxChunkChars?: number } = {}) {
    this.firstChunkMaxChars = opts.firstChunkMaxChars ?? 52;
    this.maxChunkChars = opts.maxChunkChars ?? 210;
  }

  push(delta: string): string[] {
    if (!delta) return [];
    this.buffer += delta;
    const ready: string[] = [];

    for (;;) {
      const limit = this.emittedCount === 0 ? this.firstChunkMaxChars : this.maxChunkChars;
      let splitIdx = -1;

      for (let i = 0; i < this.buffer.length; i++) {
        const ch = this.buffer[i];
        const next = this.buffer[i + 1] || "";
        const prev = i > 0 ? this.buffer[i - 1] : "";
        if (ch === "\n" && i >= 12) {
          splitIdx = i + 1;
          break;
        }
        if ((ch === "." || ch === "!" || ch === "?" || ch === "…") && (!next || /\s/.test(next))) {
          // Nie tnij liczb dziesiętnych 3.3 / 4.7 ani polskich skrótów (np., m.in., dr.)
          if (ch === "." && /\d/.test(prev) && /\d/.test(next)) continue;
          const candidate = this.buffer.slice(0, i + 1);
          if (ch === "." && PL_ABBR_RE.test(candidate)) continue;
          if (candidate.trim().length >= 8) {
            splitIdx = i + 1;
            break;
          }
        }
      }

      if (splitIdx === -1 && this.buffer.length >= limit) {
        const win = this.buffer.slice(0, this.emittedCount === 0 ? limit + 6 : limit + 32);
        const soft = Math.max(
          win.lastIndexOf(", "),
          win.lastIndexOf("; "),
          win.lastIndexOf(" — "),
          win.lastIndexOf(": "),
        );
        const minSoft = this.emittedCount === 0 ? Math.max(14, Math.floor(limit * 0.3)) : Math.floor(limit * 0.42);
        if (soft >= minSoft) {
          splitIdx = soft + 1;
        } else {
          const sp = win.lastIndexOf(" ");
          if (sp >= Math.floor(limit * 0.5)) splitIdx = sp + 1;
        }
      }

      if (splitIdx === -1) break;
      const chunk = this.buffer.slice(0, splitIdx).trim();
      this.buffer = this.buffer.slice(splitIdx).trimStart();
      if (chunk) {
        this.emittedCount += 1;
        ready.push(chunk);
      }
    }

    return ready;
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (!rest) return [];
    this.emittedCount += 1;
    return [rest];
  }
}
