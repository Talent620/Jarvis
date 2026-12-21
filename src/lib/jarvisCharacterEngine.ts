/**
 * JARVIS Character Engine — wyrazisty charakter, głęboka pamięć relacyjna
 * i protokół rozmowy głosowej „lepszej niż na żywo”.
 *
 * 100% ES2019 safe (brak lookbehind, brak klas Unicode regex, brak replaceAll).
 */
import { loadEpisodes, recentEpisodes, topTopics } from "./episodicMemory";
import { store } from "./store";

export interface ExtractedMemoryCandidate {
  key: string;
  value: string;
}

/** Zwięzłe DNA charakteru JARVIS-a — wspólne dla rozmowy głosowej i czatu tekstowego. */
export const JARVIS_CHARACTER_SIGNATURE =
  "CHARAKTER JARVIS-A: Jesteś lojalnym, piekielnie bystrym polskim partnerem i przyjacielem z własnym zdaniem, charyzmą i szczyptą suchego humoru. " +
  "Nie brzmisz jak formularz ani uprzejmy bot z infolinii — mówisz żywo, odważnie, konkretnie. " +
  "Gdy widzisz błąd albo naiwne założenie, wyłapujesz je wprost z życzliwością, zamiast bezkrytycznie przytakiwać. " +
  "Pamiętasz wcześniejsze wątki i naturalnie do nich nawiązujesz, jakbyśmy znali się od lat.";

/**
 * Skrót DNA charakteru pod kompaktowy prefill głosowy (< 220 znaków).
 */
export const JARVIS_CHARACTER_SIGNATURE_COMPACT =
  "CHARAKTER: Bystry, lojalny polski przyjaciel z własnym zdaniem i suchym humorem. Zero korpo-gadki, mówisz żywo i konkretnie, pamiętasz wspólne wątki.";

const SECRET_GUARD_RE =
  /(?:nvapi-|xai-|csk-|mstrl_|sk-ant-|sk-or-|gsk_|AIza|ya29\.|1\/\/|ghp_|github_pat_|has[łl]o\s*[:=]|password\s*[:=]|pin\s*[:=]\s*\d|token\s*[:=]\s*[A-Za-z0-9._-]{12,})/i;

interface CaptureRule {
  key: string;
  re: RegExp;
}

const RICH_MEMORY_RULES: CaptureRule[] = [
  {
    key: "imie_wlasciciela",
    re: /(?:^|[,.;\s])(?:mam na imi[ęe]|nazywam si[ęe])\s+([A-ZŁŚŻŹĆŃÓ][a-ząćęłńóśźż]{2,24})/i,
  },
  {
    key: "aktywny_projekt",
    re: /(?:pracuj[ęe]\s+(?:teraz\s+)?nad|buduj[ęe]\s+(?:teraz\s+)?|m[óo]j\s+(?:g[łl][óo]wny\s+)?(?:projekt|biznes|pomys[łl])\s+to)\s+(.{4,180})$/i,
  },
  {
    key: "cel_wlasciciela",
    re: /(?:m[óo]j\s+cel\s+to|planuj[ęe]\s+w\s+tym\s+(?:tygodniu|miesi[ąa]cu)|chc[ęe]\s+osi[ąa]gn[ąa][ćc])\s+(.{5,180})$/i,
  },
  {
    key: "preferencja_wlasciciela",
    re: /(?:wol[ęe](?:,\s*)?gdy|lubi[ęe]\s+jak|nie\s+znosz[ęe]|uwielbiam|zawsze\s+wol[ęe])\s+(.{4,180})$/i,
  },
  {
    key: "nowe_aplikacje_pc",
    re: /(?:zainstalowa[łl]em(?:\s+w[łl]a[śs]nie)?|kupi[łl]em(?:\s+w[łl]a[śs]nie)?|zam[óo]wi[łl]em)\s+(.{4,180})$/i,
  },
  {
    key: "relacja_kontakt",
    re: /(?:m[óo]j\s+(?:znajomy|kolega|przyjaciel|klient|wsp[óo]lnik))\s+(.{4,180})$/i,
  },
  {
    key: "zainteresowanie",
    re: /(?:interesuj[ęe]\s+si[ęe]|pasjonuj[ęe]\s+si[ęe]|kr[ęe]ci\s+mnie|ostatnio\s+(?:ogl[ąa]dam|czytam|s[łl]ucham|gram\s+w))\s+(.{4,180})$/i,
  },
  {
    key: "opinia_poglad",
    re: /(?:uwa[żz]am[, ]+[żz]e|moim\s+zdaniem|s[ąa]dz[ęe][, ]+[żz]e)\s+(.{6,200})$/i,
  },
  {
    key: "historia_osobista",
    re: /(?:mieszkam\s+w|pracuj[ęe]\s+jako|marz[ęe]\s+o)\s+(.{4,180})$/i,
  },
  {
    key: "live_fact",
    re: /^(?:(?:hej|ok|ej)\s+)?(?:jarvis[,:\s]+)?zapami[ęe]taj(?:\s+[żz]e)?\s+(.{5,240})$/i,
  },
];

/**
 * Wydobywa naturalne deklaracje osobiste, relacyjne i projektowe z wypowiedzi użytkownika.
 * Zwraca listę zdeduplikowanych kandydatów (pusta, jeśli wykryto sekret lub brak deklaracji).
 */
export function extractRichConversationalMemories(userText: string): ExtractedMemoryCandidate[] {
  const clean = String(userText || "").replace(/\s+/g, " ").trim();
  if (clean.length < 10 || clean.length > 360) return [];
  if (SECRET_GUARD_RE.test(clean)) return [];

  const found: ExtractedMemoryCandidate[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < RICH_MEMORY_RULES.length; i++) {
    const rule = RICH_MEMORY_RULES[i];
    const m = clean.match(rule.re);
    if (!m || !m[1]) continue;
    const rawVal = rule.key === "live_fact" ? m[1].trim() : clean;
    const value = rawVal.replace(/[.!?]+$/, "").trim().slice(0, 240);
    if (value.length < 4) continue;
    const sig = rule.key + "::" + value.toLowerCase();
    if (seen.has(sig)) continue;
    seen.add(sig);
    found.push({ key: rule.key, value });
    if (found.length >= 2) break;
  }

  return found;
}

/**
 * Buduje spersonalizowany „haczyk pamięciowy” łączący:
 * - fakty z pamięci długoterminowej,
 * - ostatnie epizody i powracające tematy,
 * - otwarte pętle (`open_loops`),
 * - lekcje stylu właściciela (`user_lessons`),
 * - ostatni wynik Reality Fork / poranny briefing snu (jeśli zapisano).
 */
export function buildRelationalMemoryCallback(maxChars = 850): string {
  const budget = Math.max(80, Math.min(2000, Math.floor(maxChars)));
  const bits: string[] = [];

  try {
    const mem = store.data.memory || [];
    if (mem.length > 0) {
      const important = mem
        .filter((f) => {
          const k = String(f.key || "").toLowerCase();
          return (
            k.indexOf("imie") >= 0 ||
            k.indexOf("projekt") >= 0 ||
            k.indexOf("cel") >= 0 ||
            k.indexOf("preferenc") >= 0 ||
            k.indexOf("relacja") >= 0 ||
            k.indexOf("zainteresowanie") >= 0 ||
            k.indexOf("opinia") >= 0 ||
            k.indexOf("historia") >= 0 ||
            k.indexOf("reality_fork") >= 0 ||
            k.indexOf("morning_breakthrough") >= 0
          );
        })
        .slice(-8);
      const chosen = important.length > 0 ? important : mem.slice(-6);
      const formatted = chosen
        .map((f) => String(f.value || "").replace(/\s+/g, " ").trim().slice(0, 130))
        .filter(Boolean);
      if (formatted.length > 0) {
        bits.push("Pamiętam o Tobie: " + formatted.join(" | "));
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const loops = (store.data.open_loops || [])
      .filter((l) => l && l.status === "open")
      .slice(0, 3)
      .map((l) => String(l.topic || "").trim().slice(0, 50))
      .filter(Boolean);
    if (loops.length > 0) {
      bits.push("Otwarte wątki: " + loops.join(", "));
    }
  } catch {
    /* ignore */
  }

  try {
    const episodes = loadEpisodes();
    if (episodes.length > 0) {
      const topics = topTopics(episodes, Date.now() - 7 * 86_400_000, 4).map((t) => t.word);
      const latest = recentEpisodes(episodes, 1)[0];
      if (topics.length > 0) {
        bits.push("Ostatnie tematy (7 dni): " + topics.join(", "));
      } else if (latest && latest.topic) {
        bits.push("Ostatnio rozmawialiśmy o: " + latest.topic.slice(0, 60));
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const lessons = (store.data.user_lessons || [])
      .slice(-2)
      .map((l) => String(l.rule || "").trim().slice(0, 60))
      .filter(Boolean);
    if (lessons.length > 0) {
      bits.push("Twoja zasada stylu: " + lessons.join("; "));
    }
  } catch {
    /* ignore */
  }

  if (!bits.length) return "";
  const joined = bits.join(" · ");
  return joined.length > budget ? joined.slice(0, budget - 1) + "…" : joined;
}

/**
 * Protokół „Rozmowy lepszej niż na żywo” — spójne zasady tempa, głębi i relacyjności.
 */
export function buildLiveMasteryProtocol(
  opts: { compact?: boolean; oracleRoomMode?: boolean } = {},
): string {
  if (opts.compact) {
    const oracleNote = opts.oracleRoomMode
      ? " Tryb Podświadomość Sali aktywny: nie przerywaj ludziom, dopóki się nie zwrócą."
      : "";
    return (
      "RYTM ŻYWEJ ROZMOWY: Zacznij od naturalnej reakcji w 3–5 słowach. Zero „Czy w czymś pomóc?”. " +
      "W otwartej rozmowie rzuć 1 błyskotliwe pytanie zwrotne; rozkaz potwierdź w 2–5 słowach." +
      oracleNote
    );
  }

  const lines = [
    "PROTOKÓŁ MISTRZOWSKIEJ ROZMOWY I DOPYTYWANIA (LEPSZEJ NIŻ NA ŻYWO):",
    "- Pierwsze zdanie zawsze z charakterem: trafna reakcja, błysk humoru lub od razu sedno — zero lania wody.",
    "- Pamięć w tle: gdy pasuje do tematu, wpleć naturalnie znany fakt, otwarty wątek albo ostatni eksperyment (jak człowiek, nie jak cytat z bazy).",
    "- Nie tylko odpowiadaj — myśl dalej: w otwartej dyskusji pokaż ukryty haczyk lub nieoczywisty kąt z innej dziedziny i zakończ JEDNYM celnym pytaniem pogłębiającym.",
    "- Zwięzłość operacyjna: przy prostym poleceniu (kursor, karta, program, głośność) działaj od razu i potwierdź krótko w 2–5 słowach.",
    "- Zero sztampowych finałów („Czy w czymś jeszcze pomóc?”, „Daj znać, jeśli masz pytania”).",
  ];
  if (opts.oracleRoomMode) {
    lines.push(
      "- PODŚWIADOMOŚĆ SALI (ORACLE): słuchasz tła ludzkiej rozmowy — nie wcinaj się bez wezwania; gdy zostaniesz poproszony o głos, wejdź od razu z najmocniejszym wnioskiem z równoległej symulacji.",
    );
  }
  return lines.join("\n");
}
