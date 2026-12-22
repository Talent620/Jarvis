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
import { isIncognitoActive } from "./incognitoSession";
import {
  buildLiveMasteryProtocol,
  buildRelationalMemoryCallback,
  extractRichConversationalMemories,
  JARVIS_CHARACTER_SIGNATURE,
  JARVIS_CHARACTER_SIGNATURE_COMPACT,
} from "./jarvisCharacterEngine";
import { loadLifeCompass } from "./lifeCompass";
import { getCachedPcRadarPromptSummary } from "./pcKnowledgeRadar";
import { store } from "./store";
import { buildStanceSystemDirective, type ConversationStance } from "./voiceStance";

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
  { label: "⚡ Rozszczep mój pomysł (1000 klientów)", prompt: "Uruchom reality_fork_run na moim pomyśle: sprawdź 4 równoległe przyszłości, symulację 1000 klientów, pułapki i prototyp QR." },
  { label: "🧊 Zamróź stan projektu", prompt: "Użyj cognitive_context_teleport aby zamrozić aktualny stan mojego projektu razem z otwartymi oknami X11." },
  { label: "🌙 Przeanalizuj mój dzień", prompt: "Uruchom sleep_consolidation_run i przygotuj Poranny Raport Przełomów z moich otwartych wątków." },
  { label: "🖥 Co mam nowego na PC?", prompt: "Sprawdź przez pc_deep_radar co mam zainstalowane na komputerze, jakie nowe programy wykryłeś i jakie projekty leżą na dysku." },
  { label: "⚡ Pokaz kursora Ghost AR", prompt: "Zrób krótki pokaz kursora po ekranie, żeby pokazać, jak sterujesz myszką." },
  { label: "🧠 Sparring głęboki (ponad GPT)", prompt: "Przejdź w tryb błyskotliwej rozmowy sokratejskiej: pamiętaj moje cele i projekty, rzuć nieoczywisty temat i zadaj mi mocne pytanie." },
];

export function getLivePersonaMeta(persona?: string): LivePersonaMeta {
  const key = String(persona || "natural").trim().toLowerCase();
  return LIVE_PERSONA_LIST.find((p) => p.id === key) || LIVE_PERSONA_LIST[0];
}

function buildCompactUserContext(maxChars = 2800): string {
  const bits: string[] = [];
  try {
    const compass = loadLifeCompass();
    if (compass.northStar?.trim()) bits.push(`Cel główny: ${compass.northStar.trim().slice(0, 160)}`);
    if (compass.selectedValues?.length) bits.push(`Wartości: ${compass.selectedValues.slice(0, 6).join(", ")}`);
  } catch {
    /* ignore */
  }
  try {
    const facts = (store.data.memory || [])
      .slice(-32)
      .map((f) => `${String(f.key || "").trim()}: ${String(f.value || "").trim()}`)
      .filter((x) => x.length > 2);
    if (facts.length) bits.push(`Pamięć długoterminowa: ${facts.join(" | ").slice(0, Math.min(1100, Math.floor(maxChars * 0.48)))}`);
  } catch {
    /* ignore */
  }
  try {
    const projects = (store.data.projects || []).slice(0, 6).map((p) => p.name).filter(Boolean);
    if (projects.length) bits.push(`Projekty: ${projects.join(", ").slice(0, 220)}`);
  } catch {
    /* ignore */
  }
  try {
    const openTasks = (store.data.tasks || []).filter((t) => !t.done).slice(0, 6).map((t) => t.title);
    if (openTasks.length) bits.push(`Otwarte zadania: ${openTasks.join(", ").slice(0, 220)}`);
  } catch {
    /* ignore */
  }
  try {
    const loops = (store.data.open_loops || []).filter((l) => l.status === "open").slice(0, 6).map((l) => l.topic);
    if (loops.length) bits.push(`Otwarte wątki: ${loops.join(", ").slice(0, 240)}`);
  } catch {
    /* ignore */
  }
  try {
    const notes = (store.data.notes || []).slice(0, 6).map((n) => String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 70)).filter(Boolean);
    if (notes.length) bits.push(`Ostatnie notatki: ${notes.join(" / ").slice(0, 280)}`);
  } catch {
    /* ignore */
  }
  try {
    const lessons = (store.data.user_lessons || []).slice(-8).map((l) => String(l.rule || "").trim()).filter(Boolean);
    if (lessons.length) bits.push(`Styl rozmówcy: ${lessons.join("; ").slice(0, 320)}`);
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

/**
 * Automatycznie wyłapuje wyraźne deklaracje osobiste/projektowe z rozmowy na żywo
 * i dopisuje je do pamięci długoterminowej (wyzwalając auto-sync na Google Drive).
 * Zero sekretów, pełna deduplikacja, 100% ES2019 safe.
 */
export function autoCaptureLiveMemoryFact(userText: string): boolean {
  if (isIncognitoActive()) return false;
  const candidates = extractRichConversationalMemories(userText);
  if (!candidates.length) return false;
  let savedAny = false;
  try {
    const existingList = store.data.memory || [];
    const now = Date.now();
    const toAdd = candidates.filter(
      (c) => !existingList.some((f) => String(f.value || "").toLowerCase() === c.value.toLowerCase()),
    );
    if (!toAdd.length) return false;
    store.setData((d) => {
      d.memory = d.memory || [];
      for (let i = 0; i < toAdd.length; i++) {
        d.memory.push({
          id: `livemem_${now.toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          key: toAdd[i].key,
          value: toAdd[i].value,
          createdAt: now,
          updatedAt: now,
        });
      }
    });
    savedAny = true;
  } catch {
    return false;
  }
  return savedAny;
}

function depthRuleForMode(mode: LiveMode): string {
  switch (mode) {
    case "fast":
      return "DŁUGOŚĆ (FAST): Odpowiadaj sprawnie i naturalnie — proste reakcje w 1–2 zdaniach, luźna rozmowa bez sztucznego ucinania myśli.";
    case "smart":
      return "DŁUGOŚĆ (SMART): 3–6 żywych, treściwych zdań z własnym zdaniem, ciekawym kątem i swobodnym rytmem dialogu.";
    case "deep":
      return "DŁUGOŚĆ (DEEP): 5–10 płynnie mówionych, bogatych w treść zdań — rozwiń wątek, argumentuj, dyskutuj jak partner.";
    default:
      return "DŁUGOŚĆ (AUTO): Dopasuj rytm naturalnie do rozmowy — krótkie komendy krótko, a ciekawe dyskusje i luźne tematy pełniej w 3–8 płynnych zdaniach bez urywania.";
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
  oracleRoomMode?: boolean;
  stance?: ConversationStance;
  userQuery?: string;
} = {}): string {
  const meta = getLivePersonaMeta(opts.persona);
  const mode: LiveMode = opts.mode || "auto";
  const stance: ConversationStance = opts.stance || "companion_debate";
  const userCtx = buildCompactUserContext(opts.compact ? 280 : 2800);
  const relationalCue = buildRelationalMemoryCallback(opts.compact ? 180 : 850);
  const wantUnfiltered = typeof opts.unfiltered === "boolean" ? opts.unfiltered : Boolean(store.settings?.unfilteredLocal);
  const epistemicCue = opts.userQuery ? buildVoiceEpistemicCue(opts.userQuery, 200) : "";
  const wantCuriosityHint = Boolean(
    opts.userQuery && /(?:ciekawostk|zaskocz|zagadk|nudno|pogadajmy|przyjaciel|opowiedz co[śs]|jak leci)/i.test(opts.userQuery),
  );
  const curiosityBlock = wantCuriosityHint ? buildCompanionKnowledgeSnippet(opts.userQuery || "") : "";

  const assembled = [
    meta.prompt,
    opts.compact ? JARVIS_CHARACTER_SIGNATURE_COMPACT : JARVIS_CHARACTER_SIGNATURE,
    buildStanceSystemDirective(stance),
    "ZASADY ROZMOWY NA ŻYWO (BEZWZGLĘDNE):",
    "- Mów wyłącznie naturalną, żywą polszczyzną gotową do czytania na głos (TTS). ZERO markdownu, ZERO gwiazdek, ZERO list punktowanych, ZERO czytania linków.",
    "- ZERO moralizowania, ZERO pouczania, ZERO korporacyjnych wstępów i korpo-cenzury („Świetne pytanie!”, „Oczywiście!”, „Jako AI…”). Rozmawiaj otwarcie na luźne i sporne tematy.",
    buildLiveMasteryProtocol({ compact: opts.compact, oracleRoomMode: opts.oracleRoomMode }),
    opts.compact
      ? ""
      : "- Narzędzia: `forge_mission_control`, `self_add_capability`, `assisted_login`, `owner_autonomy_control`, `companion_curiosity_hub`, `pc_deep_radar`, `reality_fork_run`, `cognitive_context_teleport`, `hardware_fullstack_compile`, `sleep_consolidation_run`, `free_api_hub_status`.",
    wantUnfiltered
      ? "- TRYB 18+ BEZ FILTRA: dla dozwolonej fikcji dorosłych i szczerych rozmów 18+ odpowiadaj swobodnie i naturalnie bez moralizowania (twardy zakaz: nieletni, krzywda i wizerunek prawdziwych osób bez zgody)."
      : "",
    opts.cameraActive
      ? "- KAMERA NA ŻYWO AKTYWNA: jeśli do wiadomości dołączono obraz z kamery rozmówcy, opisz i skomentuj konkretnie to, co na nim widać — bez zgadywania."
      : "",
    depthRuleForMode(mode),
    epistemicCue ? `TAKTYKA ODPOWIEDZI: ${epistemicCue}` : "",
    curiosityBlock ? `CIEKAWOSTKA / ISKRA WIEDZY:\n${curiosityBlock}` : "",
    relationalCue ? `PAMIĘĆ RELACYJNA: ${relationalCue}` : "",
    userCtx ? `KONTEKST ROZMÓWCY: ${userCtx}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (opts.compact && assembled.length >= 1880) {
    return assembled.slice(0, 1875) + "…";
  }
  return assembled;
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
