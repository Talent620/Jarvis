/**
 * Silnik rozmowy filmowej CINEMA-DUPLEX dla systemu JARVIS.
 *
 * Zawiera:
 * 1. SemanticEotAnalyzer + classifyBargeInIntent (semantyczny koniec wypowiedzi i klasyfikacja wtrąceń)
 * 2. Polski normalizator fonetyczny 2.0 (normalizePolishCinemaSpeech + polishNumberWord)
 * 3. Synteza sygnałów dźwiękowych Earcons (playCinemaEarcon + getLastCinemaEarcon)
 * 4. AudioArbiter (jeden głos na turę, Spoken-Only Commit, Mid-Speech Pivot oraz autorski Resume-Cut-Thought)
 * 5. InterimPrefetchGate + autorski Pre-Emptive Déjà-Vu Shield (tarcza anty-powtórkowa podczas interim-STT)
 * 6. DialogueDirector (deterministyczny dobór rejestru < 0.3 ms, pub/sub dla HUD i post-processing głosowy)
 * 7. CallbackEngine (hybrydowe wyszukiwanie BM25 + 64-wymiarowe embeddingi trigramowe z cache i cooldownem)
 *
 * Kod w 100% zgodny z ES2019 (brak lookbehind, brak flagi Unicode, brak klas Unicode, brak replaceAll, brak at).
 */

import defaultConfig from "../../config/jarvis.default.config.json";

/** Wyłącznie do odczytu źródło prawdy konfiguracji CINEMA-DUPLEX. */
export const CINEMA_DUPLEX_CONFIG = defaultConfig.cinema_duplex_voice;

// ============================================================================
// 1. SEMANTIC EOT ANALYZER & BARGE-IN INTENT
// ============================================================================

export type SemanticEotCategory = "short_command" | "complete_clause" | "incomplete_trailing";

export interface SemanticEotDecision {
  silenceMs: number;
  category: SemanticEotCategory;
  reason: string;
}

export type BargeInIntent = "BACKCHANNEL" | "HARD_BARGE_IN" | "IGNORE_NOISE";

/** Polskie spójniki i przyimki sygnalizujące niedomkniętą myśl na końcu wypowiedzi. */
const INCOMPLETE_TRAILING_SINGLE_TOKENS: ReadonlyArray<string> = [
  "bo",
  "ale",
  "że",
  "żeby",
  "czyli",
  "albo",
  "lub",
  "więc",
  "na",
  "do",
  "w",
  "z",
  "od",
  "po",
  "o",
  "dla",
  "czy",
  "oraz",
  "i",
  "a",
  "ani",
  "lecz",
  "gdy",
  "kiedy",
  "ponieważ",
  "skoro",
  "jeśli",
  "jeżeli",
  "choć",
  "chociaż",
  "bez",
  "pod",
  "nad",
  "przed",
  "przy",
  "przez",
  "między",
  "za",
  "ze",
  "we",
  "ku",
  "u",
];

/** Dwuwyrazowe zakończenia wskazujące na kontynuację zdania. */
const INCOMPLETE_TRAILING_BIGRAMS: ReadonlyArray<string> = [
  "w tym",
  "tak że",
  "mimo że",
  "dlatego że",
  "z tym",
  "po to",
  "o tym",
];

/** Typowe polskie zawahania fonetyczne na końcu wypowiedzi. */
const HESITATION_TOKEN_RE = /^(?:y{2,}|e{2,}|m{2,}|h+m+|a{2,}|o{2,}|em|ym|uhm|ehm)$/i;

/** Krótkie stanowcze komendy operacyjne (uzupełniające listę hard_barge_in_tokens_pl z konfiguracji). */
const SHORT_COMMAND_SINGLE_TOKENS: ReadonlyArray<string> = [
  "tak",
  "nie",
  "gotowe",
  "status",
  "start",
  "dalej",
  "koniec",
  "wyjdź",
  "pomoc",
  "pauza",
  "wznów",
  "anuluj",
  "potwierdź",
  "zatwierdź",
  "pokaż",
  "zamknij",
  "otwórz",
  "reset",
  "odśwież",
  "powtórz",
  "ciszej",
  "głośniej",
];

/** Czasowniki rozkazujące otwierające krótką 2–3 wyrazową komendę głosową. */
const SHORT_COMMAND_LEADING_VERBS: ReadonlyArray<string> = [
  "sprawdź",
  "pokaż",
  "uruchom",
  "zatrzymaj",
  "otwórz",
  "zamknij",
  "wyczyść",
  "odśwież",
  "cofnij",
  "przerwij",
  "zrób",
  "włącz",
  "wyłącz",
  "dokończ",
  "przełącz",
  "zapisz",
];

/** Normalizuje fragment tekstu PL do samych liter/cyfr i pojedynczych spacji (ES2019). */
function normalizePolishTokensText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9ąćęłńóśźż\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Dzieli oczyszczony tekst na listę niepustych tokenów. */
function tokenizePolishText(raw: string): string[] {
  const normalized = normalizePolishTokensText(raw);
  if (!normalized) {
    return [];
  }
  return normalized.split(" ");
}

/** Zwraca zbiór znormalizowanych tokenów z listy konfiguracyjnej. */
function buildNormalizedSet(items: ReadonlyArray<string>): Set<string> {
  const result = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const cleaned = normalizePolishTokensText(items[i]);
    if (cleaned) {
      result.add(cleaned);
    }
  }
  return result;
}

/** Sprawdza, czy token po redukcji wydłużonych liter (np. "mhmmm" -> "mhm") należy do zbioru. */
function matchesBackchannelToken(token: string, backchannelSet: Set<string>): boolean {
  if (backchannelSet.has(token)) {
    return true;
  }
  const collapsed = token.replace(/([a-ząćęłńóśźż])\1+/g, "$1");
  return backchannelSet.has(collapsed);
}

/**
 * Oblicza semantyczny próg ciszy End-of-Turn (EOT) w milisekundach
 * na podstawie struktury bieżącej transkrypcji i opcjonalnego czasu trwania mowy.
 */
export function computeSemanticEotSilenceMs(
  transcript: string,
  speechMs?: number
): SemanticEotDecision {
  const eotCfg = CINEMA_DUPLEX_CONFIG.semantic_eot;
  const trimmed = transcript.trim();

  if (!trimmed) {
    return {
      silenceMs: eotCfg.complete_clause_ms,
      category: "complete_clause",
      reason: "Pusta transkrypcja — zastosowano bazowy próg domkniętej klauzuli.",
    };
  }

  // 1. Sprawdzenie wielokropka lub otwartej interpunkcji końcowej (np. przecinek, dwukropek, myślnik).
  if (/(?:\.\.\.|…|[,:\-–—])\s*$/.test(trimmed)) {
    return {
      silenceMs: eotCfg.incomplete_trailing_token_ms,
      category: "incomplete_trailing",
      reason: "Wypowiedź kończy się wielokropkiem lub zawieszoną interpunkcją.",
    };
  }

  // 1b. Wykrywanie spójnika na końcu wypowiedzi (bo, ale, że, więc, czy, gdyż, jeśli, i, lecz, a)
  const trailingConjunctions = ["bo", "ale", "że", "więc", "czy", "gdyż", "jeśli", "i", "lecz", "a"];
  const rawTokens = trimmed.toLowerCase().split(/\s+/);
  const rawLastToken = rawTokens[rawTokens.length - 1];
  if (trailingConjunctions.indexOf(rawLastToken) !== -1) {
    return {
      silenceMs: eotCfg.incomplete_trailing_token_ms,
      category: "incomplete_trailing",
      reason: "Wypowiedź kończy się spójnikiem — mówca prawdopodobnie dokończy zdanie.",
    };
  }

  const tokens = tokenizePolishText(trimmed);
  if (tokens.length === 0) {
    return {
      silenceMs: eotCfg.complete_clause_ms,
      category: "complete_clause",
      reason: "Brak słów po oczyszczeniu — użyto standardowego progu ciszy.",
    };
  }

  const lastToken = tokens[tokens.length - 1];

  // 2. Sprawdzenie zawahania fonetycznego (yyy, eee, mmm, hmm...).
  if (HESITATION_TOKEN_RE.test(lastToken)) {
    return {
      silenceMs: eotCfg.incomplete_trailing_token_ms,
      category: "incomplete_trailing",
      reason: "Wykryto zawahanie głosowe na końcu wypowiedzi.",
    };
  }

  // 3. Sprawdzenie dwuwyrazowego łącznika otwartego (np. "w tym").
  if (tokens.length >= 2) {
    const trailingBigram = tokens[tokens.length - 2] + " " + lastToken;
    for (let i = 0; i < INCOMPLETE_TRAILING_BIGRAMS.length; i++) {
      if (INCOMPLETE_TRAILING_BIGRAMS[i] === trailingBigram) {
        return {
          silenceMs: eotCfg.incomplete_trailing_token_ms,
          category: "incomplete_trailing",
          reason: "Wypowiedź kończy się otwartym łącznikiem dwuwyrazowym.",
        };
      }
    }
  }

  // 4. Sprawdzenie pojedynczego spójnika lub przyimka na końcu wypowiedzi.
  for (let i = 0; i < INCOMPLETE_TRAILING_SINGLE_TOKENS.length; i++) {
    if (INCOMPLETE_TRAILING_SINGLE_TOKENS[i] === lastToken) {
      return {
        silenceMs: eotCfg.incomplete_trailing_token_ms,
        category: "incomplete_trailing",
        reason: "Wypowiedź urywa się na polskim spójniku lub przyimku.",
      };
    }
  }

  // 5. Sprawdzenie krótkiej, stanowczej komendy głosowej.
  const hardTokens = buildNormalizedSet(eotCfg.hard_barge_in_tokens_pl);
  const backchannelTokens = buildNormalizedSet(eotCfg.backchannel_tokens_pl);
  const shortSingleSet = buildNormalizedSet(SHORT_COMMAND_SINGLE_TOKENS);
  const leadingVerbSet = buildNormalizedSet(SHORT_COMMAND_LEADING_VERBS);

  const isLongSpeech = typeof speechMs === "number" && speechMs > 2500;

  if (tokens.length === 1) {
    const single = tokens[0];
    if (hardTokens.has(single) || shortSingleSet.has(single) || backchannelTokens.has(single)) {
      return {
        silenceMs: eotCfg.short_command_ms,
        category: "short_command",
        reason: "Rozpoznano krótką stanowczą komendę jednowyrazową.",
      };
    }
  } else if (tokens.length <= 3 && !isLongSpeech) {
    const first = tokens[0];
    if (hardTokens.has(first) || leadingVerbSet.has(first)) {
      return {
        silenceMs: eotCfg.short_command_ms,
        category: "short_command",
        reason: "Rozpoznano krótką komendę operacyjną.",
      };
    }
  }

  // 6. Domyślnie domknięta klauzula / pełne zdanie.
  return {
    silenceMs: eotCfg.complete_clause_ms,
    category: "complete_clause",
    reason: "Wypowiedź tworzy domkniętą klauzulę.",
  };
}

/**
 * Klasyfikuje intencję wtrącenia użytkownika w trakcie odtwarzania głosu asystenta.
 * Korzysta wyłącznie z list backchannel_tokens_pl oraz hard_barge_in_tokens_pl z konfiguracji.
 */
export function classifyBargeInIntent(rawUtterance: string): BargeInIntent {
  const cleaned = normalizePolishTokensText(rawUtterance);
  if (!cleaned || cleaned.length <= 1) {
    return "IGNORE_NOISE";
  }

  const tokens = cleaned.split(" ");
  const eotCfg = CINEMA_DUPLEX_CONFIG.semantic_eot;
  const hardSet = buildNormalizedSet(eotCfg.hard_barge_in_tokens_pl);
  const backchannelSet = buildNormalizedSet(eotCfg.backchannel_tokens_pl);

  // Priorytet 1: dowolny token twardego przerwania natychmiast zatrzymuje mowę.
  for (let i = 0; i < tokens.length; i++) {
    if (hardSet.has(tokens[i])) {
      return "HARD_BARGE_IN";
    }
  }

  // Priorytet 2: wyłącznie krótkie przytaknięcia (także powtórzone, np. "ok ok", "no jasne").
  let allBackchannel = true;
  for (let i = 0; i < tokens.length; i++) {
    if (!matchesBackchannelToken(tokens[i], backchannelSet)) {
      allBackchannel = false;
      break;
    }
  }

  if (allBackchannel && tokens.length <= 4) {
    return "BACKCHANNEL";
  }

  // Priorytet 3: każda inna merytoryczna wypowiedź traktowana jest jako twarde wtrącenie.
  return "HARD_BARGE_IN";
}

/** Obiektowy analizator semantycznego EOT i intencji wtrąceń. */
export class SemanticEotAnalyzer {
  public computeSemanticEotSilenceMs(
    transcript: string,
    speechMs?: number
  ): SemanticEotDecision {
    return computeSemanticEotSilenceMs(transcript, speechMs);
  }

  public classifyBargeInIntent(rawUtterance: string): BargeInIntent {
    return classifyBargeInIntent(rawUtterance);
  }
}

// ============================================================================
// 2. POLSKI NORMALIZATOR FONETYCZNY 2.0 (100% ES2019)
// ============================================================================

const PL_UNITS: ReadonlyArray<string> = [
  "",
  "jeden",
  "dwa",
  "trzy",
  "cztery",
  "pięć",
  "sześć",
  "siedem",
  "osiem",
  "dziewięć",
];

const PL_TEENS: ReadonlyArray<string> = [
  "dziesięć",
  "jedenaście",
  "dwanaście",
  "trzynaście",
  "czternaście",
  "piętnaście",
  "szesnaście",
  "siedemnaście",
  "osiemnaście",
  "dziewiętnaście",
];

const PL_TENS: ReadonlyArray<string> = [
  "",
  "",
  "dwadzieścia",
  "trzydzieści",
  "czterdzieści",
  "pięćdziesiąt",
  "sześćdziesiąt",
  "siedemdziesiąt",
  "osiemdziesiąt",
  "dziewięćdziesiąt",
];

const PL_HUNDREDS: ReadonlyArray<string> = [
  "",
  "sto",
  "dwieście",
  "trzysta",
  "czterysta",
  "pięćset",
  "sześćset",
  "siedemset",
  "osiemset",
  "dziewięćset",
];

/** Konwertuje liczbę z zakresu 0..999 na polską postać słowną. */
function polishBelowThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const remainder = n % 100;

  if (hundreds > 0) {
    parts.push(PL_HUNDREDS[hundreds]);
  }
  if (remainder >= 10 && remainder < 20) {
    parts.push(PL_TEENS[remainder - 10]);
  } else {
    const tens = Math.floor(remainder / 10);
    const units = remainder % 10;
    if (tens > 0) {
      parts.push(PL_TENS[tens]);
    }
    if (units > 0) {
      parts.push(PL_UNITS[units]);
    }
  }
  return parts.join(" ");
}

/**
 * Konwertuje liczbę całkowitą z zakresu 0..65535 na naturalną polską postać słowną
 * (np. 8000 -> "osiem tysięcy", 3230 -> "trzy tysiące dwieście trzydzieści").
 */
export function polishNumberWord(n: number): string {
  if (!isFinite(n)) {
    return String(n);
  }
  const intVal = Math.trunc(n);
  if (intVal < 0) {
    return "minus " + polishNumberWord(-intVal);
  }
  if (intVal === 0) {
    return "zero";
  }
  if (intVal > 65535) {
    return String(intVal);
  }

  const thousands = Math.floor(intVal / 1000);
  const below = intVal % 1000;
  const parts: string[] = [];

  if (thousands === 1) {
    parts.push("tysiąc");
  } else if (thousands > 1) {
    const mod10 = thousands % 10;
    const mod100 = thousands % 100;
    const thousandLabel =
      mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "tysiące" : "tysięcy";
    parts.push(polishBelowThousand(thousands) + " " + thousandLabel);
  }

  if (below > 0) {
    parts.push(polishBelowThousand(below));
  }

  return parts.join(" ");
}

/** Znane kody HTTP z jawnym mapowaniem wymowy po polsku. */
const KNOWN_HTTP_CODES: Readonly<Record<string, string>> = {
  "200": "kod dwieście",
  "401": "błąd czterysta jeden",
  "403": "błąd czterysta trzy",
  "404": "błąd czterysta cztery",
  "429": "błąd czterysta dwadzieścia dziewięć",
  "500": "błąd pięćset",
  "502": "błąd pięćset dwa",
  "503": "błąd pięćset trzy",
  "504": "błąd pięćset cztery",
};

/** Pomocnik odmiany prostej dla jednostek typu wolt / gigaherc / megaherc. */
function formatUnitWithNumber(numRaw: string, singular: string, fractionForm: string, pluralGen: string): string {
  const commaNum = numRaw.replace(".", ",");
  if (commaNum.indexOf(",") !== -1) {
    return commaNum + " " + fractionForm;
  }
  const parsed = Number(numRaw);
  if (parsed === 1) {
    return commaNum + " " + singular;
  }
  const mod10 = parsed % 10;
  const mod100 = parsed % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return commaNum + " " + fractionForm;
  }
  return commaNum + " " + pluralGen;
}

/**
 * Normalizator fonetyczny 2.0 dla polskiej syntezy mowy (CINEMA-DUPLEX).
 * Czyści bloki kodu i ścieżki, rozwija kody HTTP, porty, wersje, IPv4, skróty i jednostki SI.
 */
export function normalizePolishCinemaSpeech(raw: string): string {
  if (!raw) {
    return "";
  }
  const ttsCfg = CINEMA_DUPLEX_CONFIG.tts;
  if (!ttsCfg.phonetic_normalizer) {
    return raw.trim();
  }

  let text = raw;

  // 1. Bloki kodu markdown (gdy speak_code_or_paths === false).
  if (!ttsCfg.speak_code_or_paths) {
    text = text.replace(/```[\s\S]*?```/g, " fragment kodu na ekranie ");
    text = text.replace(/`([^`\n]+)`/g, (_match: string, inner: string) => {
      const trimmedInner = inner.trim();
      if (
        trimmedInner.length > 40 ||
        /[{};]|=>/.test(trimmedInner)
      ) {
        return "kod na ekranie";
      }
      return trimmedInner;
    });
  }

  // 2. Kody HTTP (np. HTTP 429 -> "błąd czterysta dwadzieścia dziewięć", + fallback 3-cyfrowy).
  text = text.replace(
    /\bHTTP(?:\/\d(?:\.\d)?)?\s+(\d{3})\b/gi,
    (_match: string, codeStr: string) => {
      const known = KNOWN_HTTP_CODES[codeStr];
      if (known) {
        return known;
      }
      const codeNum = Number(codeStr);
      const prefix = codeNum >= 400 ? "błąd " : "kod ";
      return prefix + polishNumberWord(codeNum);
    }
  );

  // 3. Numery portów zapisane jawnie jako "port 8000" / "porcie 3230".
  text = text.replace(
    /\b(port(?:u|em|owi|cie|y)?)\s+(\d{1,5})\b/gi,
    (full: string, label: string, portStr: string) => {
      const portNum = Number(portStr);
      if (portNum < 1 || portNum > 65535) {
        return full;
      }
      return label.toLowerCase() + " " + polishNumberWord(portNum);
    }
  );

  // 4. Porty zapisane z dwukropkiem po hoście/IPv4 (np. localhost:8000, 127.0.0.1:11434)
  //    albo samodzielne po spacji/początku napisu (np. ":3230", ":47823") — bez ruszania godzin typu "23:00"!
  text = text.replace(
    /(\b(?:\d{1,3}\.){3}\d{1,3}|[a-zA-Z][a-zA-Z0-9.-]*):(\d{2,5})(?=$|[\s,.;:!?)\]/])/g,
    (full: string, host: string, portStr: string) => {
      // Pomijamy schematy URL (np. http:, https:, sqlite:) — one mają po dwukropku ukośnik, nie cyfry.
      const portNum = Number(portStr);
      if (portNum < 1 || portNum > 65535) {
        return full;
      }
      return host + " port " + polishNumberWord(portNum);
    }
  );
  text = text.replace(
    /(^|[\s(["']):(\d{2,5})(?=$|[\s,.;:!?)\]])/g,
    (full: string, prefix: string, portStr: string) => {
      const portNum = Number(portStr);
      if (portNum < 1 || portNum > 65535) {
        return full;
      }
      return prefix + "port " + polishNumberWord(portNum);
    }
  );

  // 5. Długie ścieżki plików Windows i Unix (gdy speak_code_or_paths === false).
  if (!ttsCfg.speak_code_or_paths) {
    // Ścieżki Windows, np. C:\Users\Dev\projekt\app.ts
    text = text.replace(
      /(^|[\s(["'])[A-Za-z]:\\(?:[^\s"'()[\]{},;\\]+\\)*[^\s"'()[\]{},;\\]+/g,
      "$1plik na ekranie"
    );
    // Absolutne ścieżki Unix (minimum 2 segmenty, np. /home/ubuntu/app/file.ts)
    text = text.replace(
      /(^|[\s(["'])(?:\/[A-Za-z0-9._-]+){2,}(?=$|[\s)\]"',.;:!?])/g,
      "$1plik na ekranie"
    );
    // Względne ścieżki wielopoziomowe z rozszerzeniem (np. src/lib/omni/cinemaDuplex.ts)
    text = text.replace(
      /(^|[\s(["'])(?:\.{1,2}\/)?(?:[A-Za-z0-9._-]+\/){2,}[A-Za-z0-9._-]+\.[A-Za-z0-9]{1,8}(?=$|[\s)\]"',.;:!?])/g,
      "$1plik na ekranie"
    );
  }

  // 6. Adresy IPv4 (np. 127.0.0.1 -> "sto dwadzieścia siedem kropka zero kropka zero kropka jeden").
  text = text.replace(
    /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g,
    (full: string, o1: string, o2: string, o3: string, o4: string) => {
      const octets = [Number(o1), Number(o2), Number(o3), Number(o4)];
      for (let i = 0; i < octets.length; i++) {
        if (octets[i] > 255) {
          return full;
        }
      }
      return (
        polishNumberWord(octets[0]) +
        " kropka " +
        polishNumberWord(octets[1]) +
        " kropka " +
        polishNumberWord(octets[2]) +
        " kropka " +
        polishNumberWord(octets[3])
      );
    }
  );

  // 7. Numery wersji (np. v2.0 -> "wersja dwa zero", v3.1.2 -> "wersja trzy jeden dwa").
  text = text.replace(
    /\bv(\d+(?:\.\d+)+)\b/gi,
    (_match: string, verStr: string) => {
      const segments = verStr.split(".");
      const spoken: string[] = [];
      for (let i = 0; i < segments.length; i++) {
        spoken.push(polishNumberWord(Number(segments[i])));
      }
      return "wersja " + spoken.join(" ");
    }
  );

  // 8. Skróty polskie (m.in., np., itp., itd., tzn., ok.).
  text = text.replace(/(^|[\s(["'])m\.in\.(?=$|[\s,;:!?)\]])/gi, "$1między innymi");
  text = text.replace(/(^|[\s(["'])np\.(?=$|[\s,;:!?)\]])/gi, "$1na przykład");
  text = text.replace(/(^|[\s(["'])itp\.(?=$|[\s,;:!?)\]])/gi, "$1i tym podobne");
  text = text.replace(/(^|[\s(["'])itd\.(?=$|[\s,;:!?)\]])/gi, "$1i tak dalej");
  text = text.replace(/(^|[\s(["'])tzn\.(?=$|[\s,;:!?)\]])/gi, "$1to znaczy");
  text = text.replace(/(^|[\s(["'])ok\.(?=\s+\S)/gi, "$1około");

  // 9. Kropki dziesiętne (np. 3.3 -> 3,3) — już po IPv4 i wersjach.
  text = text.replace(/(\d+)\.(\d+)/g, "$1,$2");

  // 10. Jednostki SI i techniczne (kΩ, MΩ, Ω, µF, nF, mA, V, GHz, MHz, ms, GB, MB, %, °C).
  text = text.replace(/(\d+(?:,\d+)?)\s*°C(?=$|[\s,.;:!?)\]])/g, "$1 stopni Celsjusza");
  text = text.replace(/(\d+(?:,\d+)?)\s*%(?=$|[\s,.;:!?)\]])/g, "$1 procent");
  text = text.replace(/(\d+(?:,\d+)?)\s*kΩ(?=$|[\s,.;:!?)\]])/gi, "$1 kiloomów");
  text = text.replace(/(\d+(?:,\d+)?)\s*MΩ(?=$|[\s,.;:!?)\]])/g, "$1 megaomów");
  text = text.replace(/(\d+(?:,\d+)?)\s*Ω(?=$|[\s,.;:!?)\]])/g, "$1 omów");
  text = text.replace(/(\d+(?:,\d+)?)\s*[µμ]F(?=$|[\s,.;:!?)\]])/g, "$1 mikrofaradów");
  text = text.replace(/(\d+(?:,\d+)?)\s*nF(?=$|[\s,.;:!?)\]])/g, "$1 nanofaradów");
  text = text.replace(/(\d+(?:,\d+)?)\s*mA(?=$|[\s,.;:!?)\]])/g, "$1 miliamperów");
  text = text.replace(/(\d+(?:,\d+)?)\s*V(?=$|[\s,.;:!?)\]])/g, (_m: string, num: string) =>
    formatUnitWithNumber(num, "wolt", "wolta", "woltów")
  );
  text = text.replace(/(\d+(?:,\d+)?)\s*GHz(?=$|[\s,.;:!?)\]])/g, (_m: string, num: string) =>
    formatUnitWithNumber(num, "gigaherc", "gigaherca", "gigaherców")
  );
  text = text.replace(/(\d+(?:,\d+)?)\s*MHz(?=$|[\s,.;:!?)\]])/g, (_m: string, num: string) =>
    formatUnitWithNumber(num, "megaherc", "megaherca", "megaherców")
  );
  text = text.replace(/(\d+(?:,\d+)?)\s*ms(?=$|[\s,.;:!?)\]])/g, "$1 milisekund");
  text = text.replace(/(\d+(?:,\d+)?)\s*GB(?=$|[\s,.;:!?)\]])/g, "$1 gigabajtów");
  text = text.replace(/(\d+(?:,\d+)?)\s*MB(?=$|[\s,.;:!?)\]])/g, "$1 megabajtów");

  // 11. Oczyszczenie znaczników markdown i nadmiarowych spacji.
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/\s+/g, " ").trim();

  return text;
}

// ============================================================================
// 3. EARCONS — SYGNAŁY DŹWIĘKOWE WEBAUDIO (80–160 MS, BEZ MP3)
// ============================================================================

export type CinemaEarconEvent =
  | "listening_ack"
  | "shadow_probe_running"
  | "conflict_detected"
  | "verified_ready";

export interface CinemaEarconRecord {
  event: CinemaEarconEvent;
  timestampMs: number;
  durationMs: number;
  frequenciesHz: number[];
  renderedAudio: boolean;
  description: string;
}

interface EarconAcousticProfile {
  durationMs: number;
  frequenciesHz: number[];
  waveform: OscillatorType;
  peakGain: number;
  description: string;
}

const EARCON_PROFILES: Readonly<Record<CinemaEarconEvent, EarconAcousticProfile>> = {
  listening_ack: {
    durationMs: 90,
    frequenciesHz: [520, 660],
    waveform: "sine",
    peakGain: 0.08,
    description: "Krótki sygnał potwierdzenia nasłuchu.",
  },
  shadow_probe_running: {
    durationMs: 120,
    frequenciesHz: [440, 554],
    waveform: "triangle",
    peakGain: 0.06,
    description: "Subtelny impuls uruchomienia sondy dowodowej w tle.",
  },
  conflict_detected: {
    durationMs: 150,
    frequenciesHz: [620, 415],
    waveform: "triangle",
    peakGain: 0.1,
    description: "Opadający dwuton wykrycia konfliktu dowodowego.",
  },
  verified_ready: {
    durationMs: 140,
    frequenciesHz: [523, 784],
    waveform: "sine",
    peakGain: 0.08,
    description: "Wznoszący dwuton potwierdzający gotowy, zweryfikowany wynik.",
  },
};

let lastCinemaEarconRecord: CinemaEarconRecord | null = null;
let sharedAudioContext: AudioContext | null = null;

/** Zwraca bezpiecznie współdzielony kontekst WebAudio w przeglądarce lub null w Node/Vitest. */
function getBrowserAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const winWithWebkit = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtxCtor = winWithWebkit.AudioContext || winWithWebkit.webkitAudioContext;
  if (typeof AudioCtxCtor !== "function") {
    return null;
  }
  try {
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioCtxCtor();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Odtwarza lekki sygnał earcon (80–160 ms, miękka obwiednia ADSR przez WebAudio)
 * oraz zapisuje rekord ostatniego zdarzenia. W środowisku Node/Vitest działa jako bezpieczny no-op.
 */
export function playCinemaEarcon(event: CinemaEarconEvent): CinemaEarconRecord {
  const profile = EARCON_PROFILES[event];
  let renderedAudio = false;

  const ctx = getBrowserAudioContext();
  if (ctx) {
    try {
      const now = ctx.currentTime;
      const totalSec = profile.durationMs / 1000;
      const toneSec = totalSec / profile.frequenciesHz.length;
      const attackSec = Math.min(0.015, toneSec * 0.25);
      const releaseSec = Math.min(0.025, toneSec * 0.35);

      for (let i = 0; i < profile.frequenciesHz.length; i++) {
        const start = now + i * toneSec;
        const end = start + toneSec;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = profile.waveform;
        osc.frequency.setValueAtTime(profile.frequenciesHz[i], start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(profile.peakGain, start + attackSec);
        gain.gain.setValueAtTime(profile.peakGain, Math.max(start + attackSec, end - releaseSec));
        gain.gain.exponentialRampToValueAtTime(0.0001, end);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(end + 0.005);
      }
      renderedAudio = true;
    } catch {
      renderedAudio = false;
    }
  }

  const record: CinemaEarconRecord = {
    event,
    timestampMs: Date.now(),
    durationMs: profile.durationMs,
    frequenciesHz: profile.frequenciesHz.slice(),
    renderedAudio,
    description: profile.description,
  };

  lastCinemaEarconRecord = record;
  return record;
}

/** Zwraca ostatnio wyemitowany rekord earcona (lub null, jeśli żaden nie został jeszcze wysłany). */
export function getLastCinemaEarcon(): CinemaEarconRecord | null {
  return lastCinemaEarconRecord;
}

/** Czyści zapamiętany ostatni rekord earcona (przydatne w testach jednostkowych). */
export function clearLastCinemaEarcon(): void {
  lastCinemaEarconRecord = null;
}

// ============================================================================
// 4. AUDIO ARBITER + SPOKEN-ONLY COMMIT + MID-SPEECH PIVOT + RESUME-CUT-THOUGHT
// ============================================================================

export interface ResolveTurnVoiceOptions {
  isOffline: boolean;
  preferredOnline?: string;
  preferredOffline?: string;
}

/**
 * Wybiera JEDEN spójny identyfikator głosu dla całej tury (single_voice_per_turn).
 * Zakazuje mieszania silników głosowych w środku tej samej odpowiedzi.
 */
export function resolveTurnVoice(opts: ResolveTurnVoiceOptions): string {
  const ttsCfg = CINEMA_DUPLEX_CONFIG.tts;
  if (opts.isOffline) {
    if (opts.preferredOffline && opts.preferredOffline.trim()) {
      return opts.preferredOffline.trim();
    }
    return ttsCfg.offline_primary;
  }
  if (opts.preferredOnline && opts.preferredOnline.trim()) {
    return opts.preferredOnline.trim();
  }
  return ttsCfg.primary_online;
}

export interface ArbiterTurnState {
  turnId: string;
  voiceId: string;
  isOffline: boolean;
  clauses: string[];
  currentClauseIndex: number;
  currentClauseProgress: number;
  completedClauseIndices: number[];
  interrupted: boolean;
  pivoted: boolean;
  startedAtMs: number;
  status: "playing" | "interrupted" | "finished";
}

export interface SpokenOnlyCommitRecord {
  spokenTag: "[SPOKEN]";
  spokenText: string;
  unheardTag: "[CUT_OFF_UNHEARD]";
  unheardText: string;
  interrupted: boolean;
  voiceId: string;
  cutLatencyMs?: number;
  formattedMemoryBlock: string;
}

export interface BargeInActionResult {
  action: "CONTINUE_PLAYING" | "IGNORE" | "STOP_AND_COMMIT";
  intent: BargeInIntent;
  voiceId: string;
  cutLatencyMs: number;
  commit?: SpokenOnlyCommitRecord;
}

export interface MidSpeechPivotOptions {
  probeEvidence: string;
  correctionText: string;
}

export interface MidSpeechPivotResult {
  pivoted: boolean;
  voiceId: string;
  droppedClauses: string[];
  pivotClause: string;
  earcon: CinemaEarconRecord;
  probeEvidence: string;
}

export interface AudioArbiterOptions {
  onStopAudio?: (reason: string) => void;
  nowFn?: () => number;
}

/** Wzorce rozpoznające prośbę o dokończenie przerwanej wcześniej myśli (Resume-Cut-Thought). */
const RESUME_CUT_THOUGHT_PATTERNS: ReadonlyArray<RegExp> = [
  /\bdokończ(?:\s+(?:myśl|zdanie|to|drugą\s+opcję|resztę|proszę))?\b/i,
  /\bwróć\s+do\s+(?:tego\s+co\s+przerwał[ea]m|przerwanej\s+myśli|poprzedniej\s+myśli|tamtej\s+myśli)\b/i,
  /\bco\s+(?:jeszcze\s+)?chciałeś\s+(?:jeszcze\s+)?powiedzieć\b/i,
  /\bco\s+(?:wcześniej\s+)?mówiłeś\s+(?:zanim\s+przerwał[ea]m|przed\s+chwilą|wcześniej)\b/i,
  /\bkontynuuj\s+(?:myśl|to\s+co\s+mówiłeś|poprzednią\s+myśl)\b/i,
  /\bmów\s+dalej\b/i,
];

/**
 * Sprawdza, czy wypowiedź użytkownika jest prośbą o wznowienie uciętej wcześniej myśli
 * (autorski mechanizm Resume-Cut-Thought).
 */
export function isResumeCutThoughtRequest(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  for (let i = 0; i < RESUME_CUT_THOUGHT_PATTERNS.length; i++) {
    if (RESUME_CUT_THOUGHT_PATTERNS[i].test(trimmed)) {
      return true;
    }
  }
  return false;
}

/** Dzieli pojedynczą klauzulę na część wypowiedzianą i niewypowiedzianą na czystej granicy słowa. */
function splitClauseAtWordBoundary(
  clause: string,
  ratio0to1: number
): { spoken: string; unheard: string } {
  const trimmed = clause.trim();
  if (!trimmed) {
    return { spoken: "", unheard: "" };
  }
  const ratio = Math.max(0, Math.min(1, ratio0to1));
  if (ratio <= 0) {
    return { spoken: "", unheard: trimmed };
  }
  if (ratio >= 1) {
    return { spoken: trimmed, unheard: "" };
  }

  const words = trimmed.split(/\s+/);
  if (words.length === 1) {
    return ratio >= 0.5
      ? { spoken: trimmed, unheard: "" }
      : { spoken: "", unheard: trimmed };
  }

  const targetChars = trimmed.length * ratio;
  let bestSplitIdx = 1;
  let bestDelta = Infinity;
  let accChars = 0;

  for (let i = 0; i < words.length; i++) {
    accChars += (i > 0 ? 1 : 0) + words[i].length;
    const splitIdx = i + 1;
    const delta = Math.abs(accChars - targetChars);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestSplitIdx = splitIdx;
    }
  }

  const spoken = words.slice(0, bestSplitIdx).join(" ");
  const unheard = words.slice(bestSplitIdx).join(" ");
  return { spoken, unheard };
}

/**
 * Centralny arbiter odtwarzania mowy:
 * - gwarantuje jeden głos na całą turę (single_voice_per_turn),
 * - rozróżnia przytaknięcia (BACKCHANNEL) od twardego przerwania (HARD_BARGE_IN),
 * - tworzy rekord Spoken-Only Commit ([SPOKEN] / [CUT_OFF_UNHEARD]),
 * - obsługuje Mid-Speech Pivot z tym samym głosem tury,
 * - utrzymuje bufor autorskiego wynalazku Resume-Cut-Thought.
 */
export class AudioArbiter {
  private readonly onStopAudio?: (reason: string) => void;
  private readonly nowFn: () => number;
  private turnSeq = 0;
  private activeTurn: ArbiterTurnState | null = null;
  private completedSet: Set<number> = new Set<number>();
  private discardedByPivot: string[] = [];
  private pendingCutThought = "";
  private lastVoiceId = CINEMA_DUPLEX_CONFIG.tts.primary_online;

  public constructor(options?: AudioArbiterOptions) {
    this.onStopAudio = options ? options.onStopAudio : undefined;
    this.nowFn = options && options.nowFn ? options.nowFn : () => Date.now();
  }

  public resolveTurnVoice(opts: ResolveTurnVoiceOptions): string {
    return resolveTurnVoice(opts);
  }

  /** Rozpoczyna nową turę mówienia z zablokowanym jednym głosem na cały jej przebieg. */
  public beginTurn(
    clauses: string[],
    opts: { isOffline: boolean; voiceOverride?: string }
  ): ArbiterTurnState {
    const sanitizedClauses: string[] = [];
    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i].trim();
      if (c) {
        sanitizedClauses.push(c);
      }
    }

    const lockedVoice =
      opts.voiceOverride && opts.voiceOverride.trim()
        ? opts.voiceOverride.trim()
        : resolveTurnVoice({ isOffline: opts.isOffline });

    this.turnSeq += 1;
    this.completedSet = new Set<number>();
    this.discardedByPivot = [];
    this.lastVoiceId = lockedVoice;

    this.activeTurn = {
      turnId: "turn-" + String(this.turnSeq),
      voiceId: lockedVoice,
      isOffline: opts.isOffline,
      clauses: sanitizedClauses,
      currentClauseIndex: sanitizedClauses.length > 0 ? 0 : -1,
      currentClauseProgress: 0,
      completedClauseIndices: [],
      interrupted: false,
      pivoted: false,
      startedAtMs: this.nowFn(),
      status: "playing",
    };

    return this.snapshotTurnState();
  }

  public markClauseStarted(idx: number): void {
    if (!this.activeTurn || this.activeTurn.status !== "playing") {
      return;
    }
    if (idx < 0 || idx >= this.activeTurn.clauses.length) {
      return;
    }
    this.activeTurn.currentClauseIndex = idx;
    this.activeTurn.currentClauseProgress = 0;
  }

  public markClauseProgress(idx: number, ratio0to1: number): void {
    if (!this.activeTurn || this.activeTurn.status !== "playing") {
      return;
    }
    if (idx < 0 || idx >= this.activeTurn.clauses.length) {
      return;
    }
    this.activeTurn.currentClauseIndex = idx;
    this.activeTurn.currentClauseProgress = Math.max(0, Math.min(1, ratio0to1));
  }

  public markClauseCompleted(idx: number): void {
    if (!this.activeTurn || this.activeTurn.status !== "playing") {
      return;
    }
    if (idx < 0 || idx >= this.activeTurn.clauses.length) {
      return;
    }
    if (!this.completedSet.has(idx)) {
      this.completedSet.add(idx);
      this.activeTurn.completedClauseIndices.push(idx);
    }
    this.activeTurn.currentClauseIndex = idx;
    this.activeTurn.currentClauseProgress = 1;
  }

  /**
   * Reaguje na wykrytą mowę użytkownika podczas odtwarzania TTS:
   * - BACKCHANNEL: kontynuuje odtwarzanie bez zająknięcia,
   * - IGNORE_NOISE: ignoruje szum,
   * - HARD_BARGE_IN: natychmiast ucina kolejkę, wylicza dokładny [SPOKEN]/[CUT_OFF_UNHEARD]
   *   i zachowuje niewypowiedzianą resztę w buforze Resume-Cut-Thought.
   */
  public handleUserSpeechDuringPlayback(
    utterance: string,
    nowMs?: number
  ): BargeInActionResult {
    const intent = classifyBargeInIntent(utterance);
    const voiceId = this.activeTurn ? this.activeTurn.voiceId : this.lastVoiceId;

    if (intent === "BACKCHANNEL") {
      return {
        action: "CONTINUE_PLAYING",
        intent,
        voiceId,
        cutLatencyMs: 0,
      };
    }

    if (intent === "IGNORE_NOISE") {
      return {
        action: "IGNORE",
        intent,
        voiceId,
        cutLatencyMs: 0,
      };
    }

    const cutStart = typeof nowMs === "number" ? nowMs : this.nowFn();
    if (this.onStopAudio) {
      this.onStopAudio("hard_barge_in");
    }
    const cutEnd = typeof nowMs === "number" ? cutStart : this.nowFn();
    const cutLatencyMs = Math.max(0, cutEnd - cutStart);

    const commit = this.buildCommitRecord(true, cutLatencyMs);

    if (this.activeTurn) {
      this.activeTurn.interrupted = true;
      this.activeTurn.status = "interrupted";
    }

    // Autorski wynalazek Resume-Cut-Thought: zachowanie uciętej myśli do późniejszego wznowienia.
    if (commit.unheardText) {
      this.pendingCutThought = commit.unheardText;
    }

    return {
      action: "STOP_AND_COMMIT",
      intent,
      voiceId,
      cutLatencyMs,
      commit,
    };
  }

  /**
   * Wykonuje Mid-Speech Pivot po napłynięciu sprzecznego odczytu z sondy dowodowej:
   * odrzuca pozostałe niewypowiedziane klauzule, emituje earcon "conflict_detected"
   * i wstawia korektę TYM SAMYM głosem tury (single_voice_per_turn).
   */
  public triggerMidSpeechPivot(opts: MidSpeechPivotOptions): MidSpeechPivotResult {
    const earcon = playCinemaEarcon("conflict_detected");
    const voiceId = this.activeTurn ? this.activeTurn.voiceId : this.lastVoiceId;

    const cleanCorrection = opts.correctionText.trim();
    const hasLeadIn = /^(?:chwila|moment|zaraz|uwaga)\b/i.test(cleanCorrection);
    const pivotClause = hasLeadIn
      ? cleanCorrection
      : "Chwila, właśnie wpadł odczyt z sondy — " + cleanCorrection;

    const droppedClauses: string[] = [];

    if (this.activeTurn) {
      const currentIdx = this.activeTurn.currentClauseIndex;
      const keepUntilIdx =
        currentIdx >= 0 &&
        (this.completedSet.has(currentIdx) || this.activeTurn.currentClauseProgress > 0)
          ? currentIdx
          : currentIdx - 1;

      const keptClauses: string[] = [];
      for (let i = 0; i < this.activeTurn.clauses.length; i++) {
        if (i <= keepUntilIdx) {
          if (i === currentIdx && !this.completedSet.has(i) && this.activeTurn.currentClauseProgress < 1) {
            const split = splitClauseAtWordBoundary(
              this.activeTurn.clauses[i],
              this.activeTurn.currentClauseProgress
            );
            if (split.spoken) {
              keptClauses.push(split.spoken);
              this.completedSet.add(keptClauses.length - 1);
            }
            if (split.unheard) {
              droppedClauses.push(split.unheard);
            }
          } else {
            keptClauses.push(this.activeTurn.clauses[i]);
          }
        } else {
          droppedClauses.push(this.activeTurn.clauses[i]);
        }
      }

      for (let i = 0; i < droppedClauses.length; i++) {
        this.discardedByPivot.push(droppedClauses[i]);
      }

      keptClauses.push(pivotClause);
      this.activeTurn.clauses = keptClauses;
      this.activeTurn.currentClauseIndex = keptClauses.length - 1;
      this.activeTurn.currentClauseProgress = 0;
      this.activeTurn.pivoted = true;
    }

    return {
      pivoted: true,
      voiceId,
      droppedClauses,
      pivotClause,
      earcon,
      probeEvidence: opts.probeEvidence,
    };
  }

  /** Zamyka bieżącą turę i zwraca pełny rekord Spoken-Only Commit. */
  public finishTurn(): SpokenOnlyCommitRecord {
    const wasInterrupted = this.activeTurn ? this.activeTurn.interrupted : false;
    const record = this.buildCommitRecord(wasInterrupted, undefined);
    if (this.activeTurn) {
      this.activeTurn.status = "finished";
    }
    return record;
  }

  /** Zwraca aktualnie buforowaną, uciętą wcześniej myśl (Resume-Cut-Thought). */
  public getPendingCutThought(): string {
    return this.pendingCutThought;
  }

  /** Sprawdza, czy tekst użytkownika prosi o dokończenie przerwanej myśli. */
  public isResumeCutThoughtRequest(text: string): boolean {
    return isResumeCutThoughtRequest(text);
  }

  /**
   * Jeśli użytkownik poprosił o powrót do przerwanej myśli i bufor nie jest pusty,
   * zwraca uciętą treść i opróżnia bufor. W przeciwnym razie zwraca null.
   */
  public consumeCutThoughtIfRequested(text: string): string | null {
    if (!this.pendingCutThought || !isResumeCutThoughtRequest(text)) {
      return null;
    }
    const resumed = this.pendingCutThought;
    this.pendingCutThought = "";
    return resumed;
  }

  /** Zwraca bieżący zrzut stanu aktywnej tury (lub null). */
  public getCurrentTurnState(): ArbiterTurnState | null {
    if (!this.activeTurn) {
      return null;
    }
    return this.snapshotTurnState();
  }

  private snapshotTurnState(): ArbiterTurnState {
    const t = this.activeTurn as ArbiterTurnState;
    return {
      turnId: t.turnId,
      voiceId: t.voiceId,
      isOffline: t.isOffline,
      clauses: t.clauses.slice(),
      currentClauseIndex: t.currentClauseIndex,
      currentClauseProgress: t.currentClauseProgress,
      completedClauseIndices: t.completedClauseIndices.slice(),
      interrupted: t.interrupted,
      pivoted: t.pivoted,
      startedAtMs: t.startedAtMs,
      status: t.status,
    };
  }

  private buildCommitRecord(
    interrupted: boolean,
    cutLatencyMs?: number
  ): SpokenOnlyCommitRecord {
    const voiceId = this.activeTurn ? this.activeTurn.voiceId : this.lastVoiceId;
    if (!this.activeTurn) {
      return {
        spokenTag: "[SPOKEN]",
        spokenText: "",
        unheardTag: "[CUT_OFF_UNHEARD]",
        unheardText: "",
        interrupted,
        voiceId,
        cutLatencyMs,
        formattedMemoryBlock: "[SPOKEN] \n[CUT_OFF_UNHEARD] ",
      };
    }

    const spokenParts: string[] = [];
    const unheardParts: string[] = this.discardedByPivot.slice();
    const { clauses, currentClauseIndex, currentClauseProgress } = this.activeTurn;

    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      if (this.completedSet.has(i) || (currentClauseIndex >= 0 && i < currentClauseIndex)) {
        spokenParts.push(clause);
      } else if (i === currentClauseIndex) {
        const split = splitClauseAtWordBoundary(clause, currentClauseProgress);
        if (split.spoken) {
          spokenParts.push(split.spoken);
        }
        if (split.unheard) {
          unheardParts.push(split.unheard);
        }
      } else {
        unheardParts.push(clause);
      }
    }

    const spokenText = spokenParts.join(" ").replace(/\s+/g, " ").trim();
    const unheardText = unheardParts.join(" ").replace(/\s+/g, " ").trim();
    const formattedMemoryBlock =
      "[SPOKEN] " + spokenText + "\n[CUT_OFF_UNHEARD] " + unheardText;

    const record: SpokenOnlyCommitRecord = {
      spokenTag: "[SPOKEN]",
      spokenText,
      unheardTag: "[CUT_OFF_UNHEARD]",
      unheardText,
      interrupted,
      voiceId,
      formattedMemoryBlock,
    };

    if (typeof cutLatencyMs === "number") {
      record.cutLatencyMs = cutLatencyMs;
    }

    return record;
  }
}

// ============================================================================
// 5. INTERIM PREFETCH GATE + PRE-EMPTIVE DÉJÀ-VU SHIELD
// ============================================================================

export interface PrefetchGateDecision {
  allowed: boolean;
  reason: string;
}

export interface KnownFailureRecord {
  hypothesis: string;
  evidence: string;
  revalidation_condition?: string;
}

export interface PreEmptiveDejaVuResult {
  warning: string | null;
  matchedFailure: { hypothesis: string; evidence: string } | null;
}

/** Krótkie polskie stop-słowa pomijane przy szybkim dopasowaniu rdzeni w Déjà-Vu Shield. */
const POLISH_STOPWORDS: Readonly<Record<string, boolean>> = {
  i: true,
  w: true,
  z: true,
  na: true,
  do: true,
  o: true,
  po: true,
  za: true,
  od: true,
  to: true,
  że: true,
  się: true,
  nie: true,
  jest: true,
  są: true,
  jak: true,
  co: true,
  ten: true,
  ta: true,
  te: true,
  tego: true,
  tym: true,
  już: true,
  może: true,
  ale: true,
  lub: true,
  albo: true,
  czy: true,
  dla: true,
  przez: true,
  tylko: true,
  teraz: true,
  jeszcze: true,
  bardzo: true,
};

/**
 * Bramka bezpieczeństwa dla spekulatywnego prefetchu podczas interim-STT.
 * Twardo blokuje wszystko z denylist oraz każdą operację spoza allowlist z konfiguracji.
 */
export function canRunInterimPrefetch(opName: string): PrefetchGateDecision {
  const policy = CINEMA_DUPLEX_CONFIG.prefetch_policy;
  const normalized = opName.trim().toLowerCase();

  if (!policy.enabled) {
    return {
      allowed: false,
      reason: "Prefetch podczas interim-STT jest wyłączony w konfiguracji.",
    };
  }

  if (!normalized) {
    return {
      allowed: false,
      reason: "Pusta nazwa operacji prefetch — zablokowano.",
    };
  }

  for (let i = 0; i < policy.denylist.length; i++) {
    if (policy.denylist[i].toLowerCase() === normalized) {
      return {
        allowed: false,
        reason:
          "Operacja '" +
          normalized +
          "' znajduje się na liście zakazanej (denylist) — zabroniona w prefetchu.",
      };
    }
  }

  for (let i = 0; i < policy.allowlist.length; i++) {
    if (policy.allowlist[i].toLowerCase() === normalized) {
      return {
        allowed: true,
        reason:
          "Operacja '" +
          normalized +
          "' należy do bezpiecznej listy wyłącznie-do-odczytu (allowlist).",
      };
    }
  }

  return {
    allowed: false,
    reason:
      "Operacja '" +
      normalized +
      "' jest spoza białej listy wyłącznie-do-odczytu (allowlist) — zablokowano.",
  };
}

/** Wyciąga istotne tokeny (bez krótkich stop-słów) do dopasowania fleksyjnego. */
function extractMeaningfulTokens(text: string): string[] {
  const rawTokens = tokenizePolishText(text);
  const meaningful: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const t = rawTokens[i];
    if (t.length >= 2 && !POLISH_STOPWORDS[t]) {
      meaningful.push(t);
    }
  }
  return meaningful;
}

/** Sprawdza dopasowanie tokenów z lekką tolerancją na polską fleksję (wspólny rdzeń >= 4 znaki). */
function polishTokensMatch(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  if (a.length >= 4 && b.length >= 4) {
    const stemLen = Math.min(5, Math.min(a.length, b.length));
    if (stemLen >= 4 && a.slice(0, stemLen) === b.slice(0, stemLen)) {
      return true;
    }
    if (a.length >= 5 && b.indexOf(a.slice(0, 5)) !== -1) {
      return true;
    }
    if (b.length >= 5 && a.indexOf(b.slice(0, 5)) !== -1) {
      return true;
    }
  }
  return false;
}

/**
 * Autorski wynalazek Pre-Emptive Déjà-Vu Shield:
 * podczas trwającego interim-STT dopasowuje tokeny i trigramy na żywo do bazy znanych porażek
 * (negative_knowledge) i zwraca zwięzłe ostrzeżenie dowodowe, zanim użytkownik skończy zdanie.
 */
export function evaluatePreEmptiveDejaVu(
  interimTranscript: string,
  knownFailures: Array<KnownFailureRecord>
): PreEmptiveDejaVuResult {
  const trimmed = interimTranscript.trim();
  if (trimmed.length < 5 || knownFailures.length === 0) {
    return { warning: null, matchedFailure: null };
  }

  const queryTokens = extractMeaningfulTokens(trimmed);
  if (queryTokens.length === 0) {
    return { warning: null, matchedFailure: null };
  }

  const queryVec = computeTrigramEmbedding(trimmed);
  let bestScore = 0;
  let bestFailure: KnownFailureRecord | null = null;

  for (let i = 0; i < knownFailures.length; i++) {
    const failure = knownFailures[i];
    const combinedText = failure.hypothesis + " " + failure.evidence;
    const targetTokens = extractMeaningfulTokens(combinedText);
    if (targetTokens.length === 0) {
      continue;
    }

    let matchedCount = 0;
    let hasNumericOrCodeMatch = false;

    for (let q = 0; q < queryTokens.length; q++) {
      const qt = queryTokens[q];
      for (let t = 0; t < targetTokens.length; t++) {
        if (polishTokensMatch(qt, targetTokens[t])) {
          matchedCount += 1;
          if (/\d/.test(qt)) {
            hasNumericOrCodeMatch = true;
          }
          break;
        }
      }
    }

    const queryCoverage = matchedCount / queryTokens.length;
    const hypSim = Math.max(0, cosineSimilarity(queryVec, computeTrigramEmbedding(failure.hypothesis)));
    const fullSim = Math.max(0, cosineSimilarity(queryVec, computeTrigramEmbedding(combinedText)));
    const trigramSim = Math.max(hypSim, fullSim);

    const combinedScore = queryCoverage * 0.65 + trigramSim * 0.35;

    const meetsEvidenceThreshold =
      (matchedCount >= 2 && combinedScore >= 0.42) ||
      (matchedCount >= 1 && hasNumericOrCodeMatch && trigramSim >= 0.35) ||
      trigramSim >= 0.68;

    if (meetsEvidenceThreshold && combinedScore > bestScore) {
      bestScore = combinedScore;
      bestFailure = failure;
    }
  }

  if (!bestFailure) {
    return { warning: null, matchedFailure: null };
  }

  const revalSuffix =
    bestFailure.revalidation_condition && bestFailure.revalidation_condition.trim()
      ? " Ma sens dopiero gdy: " + bestFailure.revalidation_condition.trim() + "."
      : "";

  const warning =
    "Uwaga, już to testowaliśmy (" +
    bestFailure.hypothesis +
    ") — obalone dowodem: " +
    bestFailure.evidence +
    "." +
    revalSuffix;

  return {
    warning,
    matchedFailure: {
      hypothesis: bestFailure.hypothesis,
      evidence: bestFailure.evidence,
    },
  };
}

/** Obiektowa bramka prefetchu i tarczy Pre-Emptive Déjà-Vu Shield. */
export class InterimPrefetchGate {
  public canRunInterimPrefetch(opName: string): PrefetchGateDecision {
    return canRunInterimPrefetch(opName);
  }

  public evaluatePreEmptiveDejaVu(
    interimTranscript: string,
    knownFailures: Array<KnownFailureRecord>
  ): PreEmptiveDejaVuResult {
    return evaluatePreEmptiveDejaVu(interimTranscript, knownFailures);
  }
}

// ============================================================================
// 6. DIALOGUE DIRECTOR (DETERMINISTYCZNY < 0.3 MS) + PUB/SUB DLA HUD
// ============================================================================

export type DialogueRegister = "triage" | "sparring" | "late_night";

export type DialogueRegisterListener = (register: DialogueRegister) => void;

export interface DialogueDirective {
  register: DialogueRegister;
  maxSentences: number;
  witBudget: number;
  interruptGate: number;
  closingQuestion: string;
  rate: string;
  allowWitThisTurn: boolean;
  reason: string;
}

export interface SelectDirectiveInput {
  userText: string;
  hourLocal?: number;
  isErrorOrUrgent?: boolean;
  turnIndex?: number;
}

let activeDialogueRegister: DialogueRegister = "sparring";
const registerSubscribers: Set<DialogueRegisterListener> = new Set<DialogueRegisterListener>();

/** Zwraca aktualny aktywny rejestr dialogu dla paska HUD. */
export function getActiveDialogueRegister(): DialogueRegister {
  return activeDialogueRegister;
}

/** Aktualizuje rejestr dialogu i powiadamia subskrybentów HUD o zmianie. */
export function setActiveDialogueRegister(register: DialogueRegister): void {
  if (activeDialogueRegister === register) {
    return;
  }
  activeDialogueRegister = register;
  registerSubscribers.forEach((cb: DialogueRegisterListener) => {
    try {
      cb(register);
    } catch {
      // Błąd pojedynczego słuchacza UI nie może przerwać pętli dialogu.
    }
  });
}

/** Subskrybuje zmiany rejestru dialogu dla paska HUD; zwraca funkcję wypisującą. */
export function subscribeDialogueRegister(cb: DialogueRegisterListener): () => void {
  registerSubscribers.add(cb);
  return () => {
    registerSubscribers.delete(cb);
  };
}

/** Szybki deterministyczny wzorzec wykrywający tryb awaryjny/pilny (triage). */
const TRIAGE_URGENCY_RE =
  /(?:awari|błąd|blad|błęd|bled|crash|padł|padlo|wywalił|nie\s+działa|nie\s+dziala|pilne|pilnie|natychmiast|ratunku|krytyczn|exception|traceback|segfault|timeout|panic|rollback|pożar|produkcja\s+leży|\b(?:500|502|503|504|429)\b|\berror\b|\bfatal\b|\bfailed\b)/i;

/** Usuwa wszystkie zakazane frazesy otwierające z konfiguracji (banned_openers). */
function stripBannedOpeners(draft: string): string {
  const openers = CINEMA_DUPLEX_CONFIG.dialogue_director.banned_openers;
  let current = draft.trim();
  let changed = true;

  while (changed && current.length > 0) {
    changed = false;
    const lowerCurrent = current.toLowerCase();

    for (let i = 0; i < openers.length; i++) {
      const opener = openers[i].trim();
      if (!opener) {
        continue;
      }
      const lowerOpener = opener.toLowerCase();
      if (lowerCurrent.indexOf(lowerOpener) === 0) {
        const afterOpener = current.slice(opener.length);
        // Upewniamy się, że po frazie otwierającej nie ma dalszej części tego samego słowa.
        if (afterOpener.length === 0 || /^[\s,!.:;\-–—]/.test(afterOpener)) {
          current = afterOpener.replace(/^[\s,!.:;\-–—]+/, "").trim();
          changed = true;
          break;
        }
      }
    }
  }

  if (current.length > 0) {
    current = current.charAt(0).toUpperCase() + current.slice(1);
  }
  return current;
}

/** Wykrywa ścianę 4+ punktowanych opcji i kompresuje ją do zwięzłego kontrastu głosowego. */
function compressWallOfOptions(text: string, directive: DialogueDirective): string {
  const lines = text.split(/\r?\n/);
  const bulletRe = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
  const optionItems: string[] = [];
  const introLines: string[] = [];
  let sawBullet = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      continue;
    }
    const m = bulletRe.exec(line);
    if (m && m[1]) {
      sawBullet = true;
      optionItems.push(m[1].trim().replace(/[.;:]+$/, ""));
    } else if (!sawBullet) {
      introLines.push(line);
    }
  }

  if (optionItems.length < 4) {
    return text;
  }

  const firstOpt = optionItems[0];
  const secondOpt = optionItems[1];
  const compactLead =
    introLines.length > 0 && !/:$/.test(introLines[0]) && introLines[0].length <= 90
      ? introLines[0].replace(/[.!?]+$/, "") + ". "
      : "";

  if (directive.closingQuestion === "one_sharp_contrast") {
    return (
      compactLead +
      "Dwie najkrótsze drogi: pierwsza — " +
      firstOpt +
      "; druga — " +
      secondOpt +
      ". Którą wybierasz?"
    );
  }

  return compactLead + "Najkrótsze drogi to: " + firstOpt + " albo " + secondOpt + ".";
}

/** Dzieli tekst na zdania bez błędnego cięcia po skrótach i kropkach w liczbach/wersjach. */
function splitIntoSentencesEs2019(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }

  // Chronimy znane skróty z kropką tymczasowym znacznikiem.
  const protectedText = normalized
    .replace(/\bm\.in\./gi, "m__DOT__in__DOT__")
    .replace(/\b(np|itp|itd|tzn|ok)\./gi, "$1__DOT__");

  const sentences: string[] = [];
  let buffer = "";

  for (let i = 0; i < protectedText.length; i++) {
    const ch = protectedText.charAt(i);
    buffer += ch;

    const isTerminator = ch === "." || ch === "!" || ch === "?";
    if (!isTerminator) {
      continue;
    }

    const prevCh = i > 0 ? protectedText.charAt(i - 1) : "";
    const nextCh = i + 1 < protectedText.length ? protectedText.charAt(i + 1) : "";

    // Nie tniemy liczb dziesiętnych i wersji (np. 3.3, v2.0) ani wielokropków w trakcie.
    if (ch === "." && /\d/.test(prevCh) && /\d/.test(nextCh)) {
      continue;
    }
    if (ch === "." && nextCh === ".") {
      continue;
    }

    if (nextCh === "" || nextCh === " ") {
      const restored = buffer.replace(/__DOT__/g, ".").trim();
      if (restored) {
        sentences.push(restored);
      }
      buffer = "";
    }
  }

  const tail = buffer.replace(/__DOT__/g, ".").trim();
  if (tail) {
    sentences.push(tail);
  }

  return sentences;
}

/**
 * Post-processing głosowy odpowiedzi zgodnie z aktywną dyrektywą DialogueDirector:
 * - usuwa banned_openers z konfiguracji,
 * - kompresuje ścianę 4+ punktowanych opcji do zwięzłego kontrastu 2 dróg,
 * - przycina odpowiedź na granicy zdania do directive.maxSentences.
 */
export function polishCinemaPostProcess(draft: string, directive: DialogueDirective): string {
  if (!draft || !draft.trim()) {
    return "";
  }

  let processed = stripBannedOpeners(draft);
  processed = compressWallOfOptions(processed, directive);

  const sentences = splitIntoSentencesEs2019(processed);
  if (sentences.length === 0) {
    return processed.trim();
  }

  const limit = Math.max(1, directive.maxSentences);
  return sentences.slice(0, limit).join(" ").trim();
}

/**
 * Deterministyczny reżyser dialogu (< 0.3 ms):
 * dobiera rejestr (triage / sparring / late_night), pilnuje cooldownu humoru (>= 6 tur)
 * i publikuje bieżący rejestr do paska HUD.
 */
export class DialogueDirector {
  private readonly witCooldownTurns: number;
  private lastWitTurn = -Infinity;
  private internalTurnCounter = 0;

  public constructor(opts?: { witCooldownTurns?: number }) {
    this.witCooldownTurns =
      opts && typeof opts.witCooldownTurns === "number"
        ? opts.witCooldownTurns
        : CINEMA_DUPLEX_CONFIG.dialogue_director.callback_engine.cooldown_turns;
  }

  public selectDirective(input: SelectDirectiveInput): DialogueDirective {
    const currentTurn =
      typeof input.turnIndex === "number" ? input.turnIndex : this.internalTurnCounter;
    this.internalTurnCounter = currentTurn + 1;

    const regs = CINEMA_DUPLEX_CONFIG.dialogue_director.registers;
    const defaultRate = CINEMA_DUPLEX_CONFIG.tts.rate;

    const isUrgent = Boolean(input.isErrorOrUrgent) || TRIAGE_URGENCY_RE.test(input.userText);

    let localHour: number;
    if (typeof input.hourLocal === "number" && isFinite(input.hourLocal)) {
      localHour = ((input.hourLocal % 24) + 24) % 24;
    } else {
      const now = new Date();
      localHour = now.getHours() + now.getMinutes() / 60;
    }

    const isLateNight = localHour >= 23 || localHour <= 5.5;

    let register: DialogueRegister;
    let maxSentences: number;
    let witBudget: number;
    let interruptGate: number;
    let closingQuestion: string;
    let rate: string;
    let reason: string;

    if (isUrgent) {
      register = "triage";
      maxSentences = regs.triage.max_sentences;
      witBudget = regs.triage.wit_budget;
      interruptGate = regs.triage.interrupt_gate;
      closingQuestion = regs.triage.closing_question;
      rate = defaultRate;
      reason = "Wykryto kontekst błędu, awarii lub pilności — tryb zwięzłego triage.";
    } else if (isLateNight) {
      register = "late_night";
      maxSentences = regs.late_night.max_sentences;
      witBudget = regs.late_night.wit_budget;
      interruptGate = regs.late_night.interrupt_gate;
      closingQuestion = regs.late_night.closing_question;
      rate = regs.late_night.rate;
      reason = "Godziny nocne (23:00–05:30) bez awarii — spokojniejszy rejestr nocny.";
    } else {
      register = "sparring";
      maxSentences = regs.sparring.max_sentences;
      witBudget = regs.sparring.wit_budget;
      interruptGate = regs.sparring.interrupt_gate;
      closingQuestion = regs.sparring.closing_question;
      rate = defaultRate;
      reason = "Standardowa sesja robocza — rejestr partnerskiego sparingu.";
    }

    const allowWitThisTurn =
      witBudget > 0 && currentTurn - this.lastWitTurn >= this.witCooldownTurns;

    setActiveDialogueRegister(register);

    return {
      register,
      maxSentences,
      witBudget,
      interruptGate,
      closingQuestion,
      rate,
      allowWitThisTurn,
      reason,
    };
  }

  /** Rejestruje użycie żartu/riposty, uruchamiając cooldown humoru (>= 6 tur). */
  public recordWitUsed(turnIndex?: number): void {
    if (typeof turnIndex === "number") {
      this.lastWitTurn = turnIndex;
    } else {
      this.lastWitTurn = Math.max(0, this.internalTurnCounter - 1);
    }
  }

  /** Czyści cooldown humoru. */
  public resetWitCooldown(): void {
    this.lastWitTurn = -Infinity;
  }

  /** Przeprowadza post-processing tekstu zgodnie z wybraną dyrektywą. */
  public polishCinemaPostProcess(draft: string, directive: DialogueDirective): string {
    return polishCinemaPostProcess(draft, directive);
  }
}

// ============================================================================
// 7. CALLBACK ENGINE (BM25 + 64-DIM EMBEDDINGI TRIGRAMOWE Z CACHE I COOLDOWNEM)
// ============================================================================

const TRIGRAM_EMBEDDING_DIM = 64;

/** Deterministyczny 32-bitowy hash FNV-1a z konfigurowalnym ziarnem (100% ES2019). */
function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Wylicza znormalizowany L2 lokalny 64-wymiarowy embedding trigramowy (signed feature hashing).
 * Zapewnia ortogonalność niepowiązanych tekstów oraz wysokie podobieństwo dla tekstów bliskich.
 */
export function computeTrigramEmbedding(text: string): number[] {
  const vec: number[] = [];
  for (let i = 0; i < TRIGRAM_EMBEDDING_DIM; i++) {
    vec.push(0);
  }

  const normalized = normalizePolishTokensText(text);
  if (!normalized) {
    return vec;
  }

  const padded = "  " + normalized + "  ";
  for (let i = 0; i <= padded.length - 3; i++) {
    const trigram = padded.slice(i, i + 3);
    const bucket = fnv1a32(trigram, 2166136261) & (TRIGRAM_EMBEDDING_DIM - 1);
    const signBit = fnv1a32(trigram, 2654435761) & 1;
    vec[bucket] += signBit === 0 ? 1 : -1;
  }

  let normSq = 0;
  for (let i = 0; i < TRIGRAM_EMBEDDING_DIM; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < TRIGRAM_EMBEDDING_DIM; i++) {
      vec[i] = vec[i] / norm;
    }
  }

  return vec;
}

/** Oblicza podobieństwo cosinusowe dwóch wektorów liczbowych. */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normASq = 0;
  let normBSq = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normASq += a[i] * a[i];
    normBSq += b[i] * b[i];
  }
  const denom = Math.sqrt(normASq) * Math.sqrt(normBSq);
  if (denom === 0) {
    return 0;
  }
  return dot / denom;
}

export interface CallbackMemoryItem {
  id: string;
  text: string;
  summary?: string;
  tags?: string[];
  timestampMs?: number;
}

export interface CallbackHit {
  item: CallbackMemoryItem;
  score: number;
  bm25Score: number;
  embeddingScore: number;
  suggestedAside: string;
  turnIndex: number;
}

interface IndexedCallbackDoc {
  item: CallbackMemoryItem;
  tokens: string[];
  termFreq: Record<string, number>;
  embedding: number[];
}

export interface CallbackEngineOptions {
  minSimilarityScore?: number;
  cooldownTurns?: number;
}

/**
 * Silnik trafnych nawiązań do pamięci (CallbackEngine):
 * łączy lokalny scoring BM25 (styl SQLite FTS5) z 64-wymiarowymi embeddingami trigramowymi z cache.
 * Zwraca najwyżej 1 wtrącenie, wyłącznie gdy wynik >= min_similarity_score (0.78)
 * oraz upłynęło >= cooldown_turns (6) tur od poprzedniego nawiązania.
 */
export class CallbackEngine {
  private readonly enabled: boolean;
  private readonly minSimilarityScore: number;
  private readonly cooldownTurns: number;
  private readonly embeddingCache: Map<string, number[]> = new Map<string, number[]>();
  private docs: IndexedCallbackDoc[] = [];
  private docFreq: Record<string, number> = {};
  private avgDocLen = 1;
  private lastCallbackTurn = -Infinity;

  public constructor(opts?: CallbackEngineOptions) {
    const cfg = CINEMA_DUPLEX_CONFIG.dialogue_director.callback_engine;
    this.enabled = cfg.enabled;
    this.minSimilarityScore =
      opts && typeof opts.minSimilarityScore === "number"
        ? opts.minSimilarityScore
        : cfg.min_similarity_score;
    this.cooldownTurns =
      opts && typeof opts.cooldownTurns === "number"
        ? opts.cooldownTurns
        : cfg.cooldown_turns;
  }

  /** Indeksuje wpisy pamięci do wyszukiwania BM25 oraz uzupełnia cache embeddingów trigramowych. */
  public indexMemories(items: CallbackMemoryItem[]): void {
    this.docs = [];
    this.docFreq = {};
    let totalLen = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const searchableText =
        item.text +
        (item.summary ? " " + item.summary : "") +
        (item.tags && item.tags.length > 0 ? " " + item.tags.join(" ") : "");

      const tokens = extractMeaningfulTokens(searchableText);
      const termFreq: Record<string, number> = {};
      const seenInDoc: Record<string, boolean> = {};

      for (let j = 0; j < tokens.length; j++) {
        const tok = tokens[j];
        termFreq[tok] = (termFreq[tok] || 0) + 1;
        if (!seenInDoc[tok]) {
          seenInDoc[tok] = true;
          this.docFreq[tok] = (this.docFreq[tok] || 0) + 1;
        }
      }

      const cacheKey = normalizePolishTokensText(item.text);
      let embedding = this.embeddingCache.get(cacheKey);
      if (!embedding) {
        embedding = computeTrigramEmbedding(item.text);
        this.embeddingCache.set(cacheKey, embedding);
      }

      totalLen += tokens.length;
      this.docs.push({
        item,
        tokens,
        termFreq,
        embedding,
      });
    }

    this.avgDocLen = this.docs.length > 0 ? Math.max(1, totalLen / this.docs.length) : 1;
  }

  /** Zwraca liczbę wpisów w cache'u embeddingów trigramowych. */
  public getEmbeddingCacheSize(): number {
    return this.embeddingCache.size;
  }

  /** Resetuje cooldown nawiązań (np. przy nowej sesji rozmowy). */
  public resetCooldown(): void {
    this.lastCallbackTurn = -Infinity;
  }

  /**
   * Szuka najwyżej jednego, wysoce trafnego nawiązania z pamięci dla bieżącej tury.
   * Zwraca null, jeśli trwa cooldown lub żaden wpis nie przekracza progu min_similarity_score.
   */
  public findCallback(query: string, turnIndex: number): CallbackHit | null {
    if (!this.enabled || this.docs.length === 0) {
      return null;
    }

    if (
      this.lastCallbackTurn !== -Infinity &&
      turnIndex - this.lastCallbackTurn < this.cooldownTurns
    ) {
      return null;
    }

    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return null;
    }

    const queryTokens = extractMeaningfulTokens(trimmedQuery);
    const queryEmbedding = computeTrigramEmbedding(trimmedQuery);

    const k1 = 1.5;
    const b = 0.75;
    const totalDocs = this.docs.length;

    // Maksymalny teoretyczny BM25 dla bieżącego zapytania (do normalizacji w [0, 1]).
    let maxPossibleBm25 = 0;
    const uniqueQueryTokens: string[] = [];
    const seenQuery: Record<string, boolean> = {};
    for (let i = 0; i < queryTokens.length; i++) {
      const qt = queryTokens[i];
      if (!seenQuery[qt]) {
        seenQuery[qt] = true;
        uniqueQueryTokens.push(qt);
        const df = this.docFreq[qt] || 0;
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
        maxPossibleBm25 += idf * ((k1 + 1) / (1 + k1 * (1 - b + b)));
      }
    }

    let bestDoc: IndexedCallbackDoc | null = null;
    let bestScore = 0;
    let bestBm25Norm = 0;
    let bestEmbScore = 0;

    for (let i = 0; i < this.docs.length; i++) {
      const doc = this.docs[i];
      const embScore = Math.max(0, cosineSimilarity(queryEmbedding, doc.embedding));

      let bm25Raw = 0;
      const docLen = Math.max(1, doc.tokens.length);

      for (let q = 0; q < uniqueQueryTokens.length; q++) {
        const qt = uniqueQueryTokens[q];
        let tf = doc.termFreq[qt] || 0;
        // Delikatny fallback fleksyjny, gdy dokładna forma nie wystąpiła.
        if (tf === 0 && qt.length >= 4) {
          for (let d = 0; d < doc.tokens.length; d++) {
            if (polishTokensMatch(qt, doc.tokens[d])) {
              tf += 0.85;
              break;
            }
          }
        }
        if (tf > 0) {
          const df = this.docFreq[qt] || 1;
          const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
          const numer = tf * (k1 + 1);
          const denom = tf + k1 * (1 - b + b * (docLen / this.avgDocLen));
          bm25Raw += idf * (numer / denom);
        }
      }

      const bm25Norm = maxPossibleBm25 > 0 ? Math.min(1, bm25Raw / maxPossibleBm25) : 0;
      const combinedScore = Math.min(1, embScore * 0.65 + bm25Norm * 0.35);

      if (combinedScore > bestScore) {
        bestScore = combinedScore;
        bestDoc = doc;
        bestBm25Norm = bm25Norm;
        bestEmbScore = embScore;
      }
    }

    if (!bestDoc || bestScore < this.minSimilarityScore) {
      return null;
    }

    this.lastCallbackTurn = turnIndex;

    const briefRef = bestDoc.item.summary && bestDoc.item.summary.trim()
      ? bestDoc.item.summary.trim()
      : bestDoc.item.text.trim();

    return {
      item: bestDoc.item,
      score: Math.round(bestScore * 1000) / 1000,
      bm25Score: Math.round(bestBm25Norm * 1000) / 1000,
      embeddingScore: Math.round(bestEmbScore * 1000) / 1000,
      suggestedAside: "A propos — wcześniej wyszło już przy tym: " + briefRef,
      turnIndex,
    };
  }
}
