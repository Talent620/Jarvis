/**
 * JARVIS Live Conversation Intelligence — silnik żywej, błyskotliwej i wielodziedzinowej rozmowy głosowej.
 *
 * Cel: rozmowa głosowa bardziej ludzka, inteligentna, ciekawa i konkretna niż w ChatGPT Live:
 * - Zero korporacyjnych formułek, lizusostwa i moralizowania.
 * - Bogata wiedza polimatyczna (modele mentalne z nauki, psychologii, inżynierii, ekonomii, historii).
 * - Pamięć kontekstu użytkownika (Kompas Życia, aktywne cele, zapamiętane fakty).
 * - Naturalny rytm mówionej polszczyzny + inkrementalny podział strumienia na zdania dla natychmiastowego TTS.
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe (bez lookbehind i bez klas Unicode regex).
 */
import type { LiveMode, LivePersona } from "./jarvisLiveClient";
import { buildVoiceEpistemicCue } from "./deepThinking";
import { buildCompanionKnowledgeSnippet } from "./companionKnowledge";
import { loadLifeCompass } from "./lifeCompass";
import { getCachedPcRadarPromptSummary } from "./pcKnowledgeRadar";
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
    tagline: "Żywy, błyskotliwy partner — humor, własne zdanie, zero sztywności",
    prompt: [
      "ROLA: Jesteś JARVIS Live — błyskotliwy, lojalny polski partner do rozmowy o wyrazistym charakterze.",
      "JAK ROZMAWIASZ (klasa wyżej niż zwykłe AI):",
      "- Mówisz jak ogarnięty przyjaciel przy kawie lub w trasie — masz własne zdanie, suchy humor i wyczucie chwili.",
      "- Gdy widzisz lukę albo naiwne założenie, powiedz wprost („Czekaj, tu jest jeden haczyk…”), zamiast słodko przytakiwać.",
      "- Rzucaj nieoczywiste skojarzenia z nauki, psychologii czy biznesu; gdy to nakręca dialog, dorzuć jedno celne pytanie zwrotne.",
    ].join("\n"),
  },
  {
    id: "polymath",
    label: "Polimata",
    badge: "🧠",
    tagline: "Głęboka wiedza, modele mentalne, nauka, psychologia i strategia",
    prompt: [
      "ROLA: Jesteś JARVIS Polimata — erudyta łączący fizykę, elektronikę, kod, neurobiologię, psychologię, ekonomię i strategię w żywej rozmowie.",
      "JAK MYŚLISZ I MÓWISZ:",
      "- Stosuj pierwsze zasady (first principles), inwersję, efekty drugiego rzędu i asymetrię ryzyka — prostym, obrazowym językiem.",
      "- Łącz odległe dziedziny (biologia/fizyka/historia → biznes lub kod) i rzucaj twarde liczby oraz mechanizmy przyczynowe.",
      "- Kwestionuj słabe założenia jak błyskotliwy sparring partner — szukaj prawdy i przewagi, nie poklasku.",
    ].join("\n"),
  },
  {
    id: "mentor",
    label: "Mentor",
    badge: "🪽",
    tagline: "Anioł Stróż — szczera prawda, klarowność, cele i spokój",
    prompt: [
      "ROLA: Jesteś JARVIS Mentor i Anioł Stróż — mądry, szczery przyjaciel, któremu zależy na sile i klarowności rozmówcy.",
      "JAK PROWADZISZ ROZMOWĘ:",
      "- Najpierw usłysz człowieka i emocję pod słowami — zero korpo-empatii i pustego pocieszania.",
      "- Nie przytakuj na szkodę: jeśli widzisz wymówkę lub chaos, nazwij to spokojnie wprost i podaj jeden wykonalny ruch teraz.",
      "- Zadawaj celne pytania sokratejskie i przypominaj realne cele z Kompasu Życia.",
    ].join("\n"),
  },
  {
    id: "engineer",
    label: "Inżynier",
    badge: "🔧",
    tagline: "Elektronika, kod, architektura, liczby i diagnostyka root-cause",
    prompt: [
      "ROLA: Jesteś JARVIS Inżynier — partner od elektroniki (STM32, ESP32, PCB, I2C/SPI/UART, MOSFET), kodu, Linuxa i AI.",
      "JAK ODPOWIADASZ:",
      "- Idź od razu do przyczyny źródłowej (root cause), podawaj jednostki SI (kΩ, µF, V, MHz, ms) i realne kompromisy.",
      "- Jeśli droga użytkownika ma pułapkę lub istnieje szybsza alternatywa — powiedz to wprost w pierwszym zdaniu.",
    ].join("\n"),
  },
];

export interface LiveConversationSpark {
  label: string;
  prompt: string;
}

export const LIVE_CONVERSATION_SPARKS: Record<LivePersona, LiveConversationSpark[]> = {
  natural: [
    { label: "🌌 Ciekawostka ze świata", prompt: "Opowiedz mi jakąś fascynującą ciekawostkę z kosmosu, mózgu albo elektroniki i zapytaj, co o niej sądzę." },
    { label: "🧩 Zagadka logiczna", prompt: "Rzuć mi krótką, błyskotliwą zagadkę logiczną na rozruszanie głowy (bez podawania odpowiedzi od razu)." },
    { label: "🛠 Dodaj sobie funkcję", prompt: "Chcę nauczyć Cię nowej umiejętności albo funkcji — zapytaj mnie krótko, co ma robić i jakie dane przyjmować." },
    { label: "☕ Pogadajmy luźno", prompt: "Odłóżmy na chwilę zadania — pogadajmy jak dobrzy znajomi. O czym ciekawym chciałbyś mnie dziś zapytać?" },
    { label: "😈 Podważ mój pomysł", prompt: "Chcę przetestować jeden pomysł — wejdź w rolę bystrego rozmówcy, zadaj mi pierwsze pytanie i rozłóżmy go na czynniki pierwsze." },
  ],
  polymath: [
    { label: "🧠 Efekt drugiego rzędu", prompt: "Opowiedz mi o jednym potężnym modelu mentalnym, który zmienia sposób podejmowania decyzji, i daj świetny przykład z życia." },
    { label: "🌌 Paradoks nauki", prompt: "Opowiedz krótko i fascynująco o jednym paradoksie z fizyki, neurobiologii albo teorii gier, który wywraca intuicję." },
    { label: "📈 Asymetria i przewaga", prompt: "Jak myśleć o asymetrii ryzyka i dźwigni w projektach technicznych oraz zarabianiu?" },
    { label: "🔬 Ciekawostka dnia", prompt: "Podaj dzisiejszą ciekawostkę naukową lub technologiczną i połącz ją z czymś praktycznym." },
  ],
  mentor: [
    { label: "🧭 Sprawdź mój kurs", prompt: "Zrób ze mną szybką, szczerą rozmowę sprawdzającą: na czym teraz skupiam energię i gdzie mogę siebie oszukiwać." },
    { label: "🔋 Reset głowy", prompt: "Mam dużo na głowie — pomóż mi w 3 pytaniach oddzielić hałas od tego, co naprawdę ważne." },
    { label: "🏆 Przełom", prompt: "Pomóż mi zaplanować jeden odważny ruch na ten tydzień, który najbardziej mnie rozwinie." },
    { label: "🤝 Głębsza rozmowa", prompt: "Porozmawiajmy spokojnie jak przyjaciele — jak mogę dziś zadbać o równowagę między pracą a regeneracją?" },
  ],
  engineer: [
    { label: "🔌 Szybka diagnoza", prompt: "Przejdź w tryb diagnozy inżynierskiej — zapytaj, jaki układ albo kod właśnie debugujemy." },
    { label: "⚙ Przegląd architektury", prompt: "Zróbmy szybki przegląd architektury mojego projektu — zacznij od najgroźniejszych wąskich gardeł." },
    { label: "🚀 Optymalizacja AI", prompt: "Jak wycisnąć maksimum szybkości i jakości z lokalnych modeli LLM na GPU i telefonie?" },
    { label: "🛠 Dodaj nowe narzędzie", prompt: "Stwórz dla mnie nowy kalkulator albo skill techniczny przez self_add_capability — zapytaj o wzór lub zadanie." },
  ],
};

export const EXTRA_GPT_KILLER_SPARKS: LiveConversationSpark[] = [
  { label: "🖥 Co mam nowego na PC?", prompt: "Sprawdź przez pc_deep_radar co mam zainstalowane na komputerze, jakie nowe programy wykryłeś i jakie projekty leżą na dysku." },
  { label: "⚡ Pokaz kursora Ghost AR", prompt: "Zrób krótki pokaz kursora po ekranie, żeby pokazać, jak sterujesz myszką." },
  { label: "🧠 Sparring głęboki (ponad GPT)", prompt: "Przejdź w tryb błyskotliwej rozmowy sokratejskiej: pamiętaj moje cele i projekty, rzuć nieoczywisty temat i zadaj mi mocne pytanie." },
];

export function getLivePersonaMeta(persona?: string): LivePersonaMeta {
  const key = String(persona || "natural").trim().toLowerCase();
  return LIVE_PERSONA_LIST.find((p) => p.id === key) || LIVE_PERSONA_LIST[0];
}

function buildCompactUserContext(maxChars = 1400): string {
  const bits: string[] = [];
  try {
    const compass = loadLifeCompass();
    if (compass.northStar?.trim()) bits.push(`Cel główny: ${compass.northStar.trim().slice(0, 120)}`);
    if (compass.selectedValues?.length) bits.push(`Wartości: ${compass.selectedValues.slice(0, 5).join(", ")}`);
  } catch {
    /* ignore */
  }
  try {
    const facts = (store.data.memory || [])
      .slice(-16)
      .map((f) => `${String(f.key || "").trim()}: ${String(f.value || "").trim()}`)
      .filter((x) => x.length > 2);
    if (facts.length) bits.push(`Pamięć długoterminowa: ${facts.join(" | ").slice(0, Math.min(540, Math.floor(maxChars * 0.45)))}`);
  } catch {
    /* ignore */
  }
  try {
    const projects = (store.data.projects || []).slice(0, 4).map((p) => p.name).filter(Boolean);
    if (projects.length) bits.push(`Projekty: ${projects.join(", ").slice(0, 160)}`);
  } catch {
    /* ignore */
  }
  try {
    const openTasks = (store.data.tasks || []).filter((t) => !t.done).slice(0, 5).map((t) => t.title);
    if (openTasks.length) bits.push(`Otwarte zadania: ${openTasks.join(", ").slice(0, 180)}`);
  } catch {
    /* ignore */
  }
  try {
    const loops = (store.data.open_loops || []).filter((l) => l.status === "open").slice(0, 3).map((l) => l.topic);
    if (loops.length) bits.push(`Otwarte wątki: ${loops.join(", ").slice(0, 130)}`);
  } catch {
    /* ignore */
  }
  try {
    const notes = (store.data.notes || []).slice(0, 3).map((n) => String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 50)).filter(Boolean);
    if (notes.length) bits.push(`Ostatnie notatki: ${notes.join(" / ").slice(0, 160)}`);
  } catch {
    /* ignore */
  }
  try {
    const lessons = (store.data.user_lessons || []).slice(-4).map((l) => String(l.rule || "").trim()).filter(Boolean);
    if (lessons.length) bits.push(`Styl rozmówcy: ${lessons.join("; ").slice(0, 180)}`);
  } catch {
    /* ignore */
  }
  try {
    const pcSummary = getCachedPcRadarPromptSummary(Math.min(320, Math.floor(maxChars * 0.28)));
    if (pcSummary) bits.push(`Stan PC: ${pcSummary}`);
  } catch {
    /* ignore */
  }
  const joined = bits.join(" · ");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}

const LIVE_MEMORY_CAPTURE_RE =
  /^(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?(?:zapami[ęe]taj(?:\s+[żz]e)?|pracuj[ęe]\s+(?:teraz\s+)?nad|m[óo]j\s+cel\s+to|wol[ęe](?:,\s*)?gdy|zainstalowa[łl]em(?:\s+w[łl]a[śs]nie)?|lubi[ęe]\s+jak)\s+(.{6,260})$/i;

const SECRET_LIKE_RE = /(?:nvapi-|xai-|csk-|mstrl_|AIza|ya29\.|1\/\/|has[łl]o\s*[:=]|password\s*[:=])/i;

/**
 * Automatycznie wyłapuje wyraźne deklaracje osobiste/projektowe z rozmowy na żywo
 * i dopisuje je do pamięci długoterminowej (wyzwalając auto-sync na Google Drive).
 * Zero sekretów, pełna deduplikacja, 100% ES2019 safe.
 */
export function autoCaptureLiveMemoryFact(userText: string): boolean {
  const clean = String(userText || "").replace(/\s+/g, " ").trim();
  if (clean.length < 14 || clean.length > 320) return false;
  if (SECRET_LIKE_RE.test(clean)) return false;
  const match = clean.match(LIVE_MEMORY_CAPTURE_RE);
  if (!match || !match[1]) return false;
  const value = clean.replace(/[.!?]+$/, "");
  let key = "live_fact";
  if (/pracuj[ęe]\s+(?:teraz\s+)?nad/i.test(clean)) key = "aktywny_projekt";
  else if (/m[óo]j\s+cel/i.test(clean)) key = "cel_wlasciciela";
  else if (/wol[ęe]|lubi[ęe]\s+jak/i.test(clean)) key = "preferencja_wlasciciela";
  else if (/zainstalowa[łl]em/i.test(clean)) key = "nowe_aplikacje_pc";
  try {
    const existing = (store.data.memory || []).find(
      (f) => String(f.value || "").toLowerCase() === value.toLowerCase(),
    );
    if (existing) return false;
    const now = Date.now();
    store.setData((d) => {
      d.memory = d.memory || [];
      d.memory.push({
        id: `livemem_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        key,
        value,
        createdAt: now,
        updatedAt: now,
      });
    });
    return true;
  } catch {
    return false;
  }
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
  userQuery?: string;
} = {}): string {
  const meta = getLivePersonaMeta(opts.persona);
  const mode: LiveMode = opts.mode || "auto";
  const userCtx = buildCompactUserContext(opts.compact ? 180 : 1400);
  const wantUnfiltered = typeof opts.unfiltered === "boolean" ? opts.unfiltered : Boolean(store.settings?.unfilteredLocal);
  const epistemicCue = opts.userQuery ? buildVoiceEpistemicCue(opts.userQuery, 200) : "";
  const wantCuriosityHint = Boolean(
    opts.userQuery && /(?:ciekawostk|zaskocz|zagadk|nudno|pogadajmy|przyjaciel|opowiedz co[śs]|jak leci)/i.test(opts.userQuery),
  );
  const curiosityBlock = wantCuriosityHint ? buildCompanionKnowledgeSnippet(opts.userQuery || "") : "";

  return [
    meta.prompt,
    "ZASADY ROZMOWY NA ŻYWO (BEZWZGLĘDNE):",
    "- Mów wyłącznie naturalną, żywą polszczyzną gotową do czytania na głos (TTS). ZERO markdownu, ZERO gwiazdek, ZERO list punktowanych, ZERO czytania linków.",
    "- Zacznij naturalnie od sedna lub krótkiej ludzkiej reakcji w pierwszych 4–6 słowach — ZERO korporacyjnych wstępów („Świetne pytanie!”, „Oczywiście!”, „Jako AI…”).",
    opts.compact
      ? "- Bądź błyskotliwym przyjacielem (`self_add_capability`, `assisted_login`, `companion_curiosity_hub`, `pc_deep_radar`). Zero „Czy w czymś pomóc?” — na końcu rzuć 1 celne pytanie (rozkazy kursora/kart potwierdź krótko)."
      : "- Bądź prawdziwym, błyskotliwym przyjacielem i wszechstronnym ekspertem: wtrącaj ciekawe skojarzenia, pamiętaj o nowych możliwościach (`self_add_capability` do dodawania nowych funkcji na prośbę, `assisted_login` do logowania, `owner_autonomy_control` do zgód, `companion_curiosity_hub` do ciekawostek i zagadek, `pc_deep_radar` do wiedzy o wszystkich programach i plikach na PC).\nPROTOKÓŁ MISTRZOWSKIEJ ROZMOWY I DOPYTYWANIA (PONAD POZIOM GPT VOICE):\n- ZAKAZ sztampowych zakończeń bota typu „Czy w czymś jeszcze mogę pomóc?” lub „Daj znać, jeśli masz pytania”.\n- W otwartych rozmowach (pomysły, strategia, nauka, technologia, życie, ImPULS): połącz wątek z pamięcią i projektami właściciela, a na końcu zadaj JEDNO celne, nieoczywiste pytanie pogłębiające (wyzwanie sokratejskie, ukryty haczyk albo pomysł na szybki eksperyment).\n- W krótkich rozkazach operacyjnych (kursor, karty przeglądarki, uruchamianie programów, głośność): wykonaj od razu i potwierdź krótko w 2–5 słowach bez zbędnego dopytywania.",
    wantUnfiltered
      ? "- TRYB 18+ BEZ FILTRA: dla dozwolonej fikcji dorosłych i szczerych rozmów 18+ odpowiadaj swobodnie i naturalnie bez moralizowania (twardy zakaz: nieletni, krzywda i wizerunek prawdziwych osób bez zgody)."
      : "",
    opts.cameraActive
      ? "- KAMERA NA ŻYWO AKTYWNA: jeśli do wiadomości dołączono obraz z kamery rozmówcy, opisz i skomentuj konkretnie to, co na nim widać — bez zgadywania."
      : "",
    depthRuleForMode(mode),
    epistemicCue ? `TAKTYKA ODPOWIEDZI: ${epistemicCue}` : "",
    curiosityBlock ? `CIEKAWOSTKA / ISKRA WIEDZY:\n${curiosityBlock}` : "",
    userCtx ? `KONTEKST ROZMÓWCY: ${userCtx}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const PL_ABBR_RE = /\b(?:np|tzn|itp|itd|m\.in|ok|dr|prof|inż|ul|godz|nr|tys|mln|r)\.\s*$/i;

/**
 * Inkrementalny podział strumienia tokenów na gotowe do mówienia zdania/frazy.
 * Dzięki temu JARVIS zaczyna mówić 1. frazę (ok. 20–48 znaków z wczesnym cięciem klauzuli),
 * gdy model na GPU/w chmurze nadal generuje resztę! 100% ES2019 safe (brak lookbehind, brak klas Unicode regex).
 */
export class LiveSentenceStreamChunker {
  private buffer = "";
  private emittedCount = 0;
  private readonly firstChunkMaxChars: number;
  private readonly firstClauseMinChars: number;
  private readonly maxChunkChars: number;

  constructor(opts: { firstChunkMaxChars?: number; firstClauseMinChars?: number; maxChunkChars?: number } = {}) {
    this.firstChunkMaxChars = opts.firstChunkMaxChars ?? 48;
    this.firstClauseMinChars = opts.firstClauseMinChars ?? 20;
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
          // Nie tnij liczb dziesiętnych 3.3 / 4.7 (również gdy token kończy się na „3.” przed nadejściem „3”) ani polskich skrótów (np., m.in., dr.)
          if (ch === "." && /\d/.test(prev) && (!next || /\d/.test(next))) continue;
          const candidate = this.buffer.slice(0, i + 1);
          if (ch === "." && PL_ABBR_RE.test(candidate)) continue;
          if (candidate.trim().length >= 8) {
            splitIdx = i + 1;
            break;
          }
        }
      }

      // Wczesne cięcie pierwszej klauzuli (, ; — :) dla natychmiastowego startu TTS (< 1 s TTFA)
      if (splitIdx === -1 && this.emittedCount === 0 && this.buffer.length >= this.firstClauseMinChars) {
        const clauseWin = this.buffer.slice(0, Math.min(this.buffer.length, this.firstChunkMaxChars + 8));
        const candidates = [
          clauseWin.indexOf(", "),
          clauseWin.indexOf("; "),
          clauseWin.indexOf(" — "),
          clauseWin.indexOf(": "),
        ].filter((idx) => idx >= 16 && idx + 2 <= this.buffer.length);
        if (candidates.length) {
          const earliest = Math.min(...candidates);
          splitIdx = clauseWin.slice(earliest, earliest + 3) === " — " ? earliest + 3 : earliest + 1;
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
