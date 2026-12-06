// === Silnik Głębokiej Mądrości JARVIS (Epistemic Analyzer, Cognitive Lenses & Trap Detector) ===
// Cel: nadać KAŻDEJ odpowiedzi JARVIS-a (nawet na małym modelu lokalnym) dyscyplinę myślenia
// klasy Principal Engineer / Strateg / Mądry Mentor — w 0 ms i za 0 zł (czysta analiza lokalna).
// Wykrywa:
//   1) optymalną soczewkę poznawczą (12 wyspecjalizowanych trybów rozumowania),
//   2) ukryte pułapki logiczne i poznawcze w pytaniu (fałszywa dychotomia, koszt utopiony, problem XY, zagadki, panika),
//   3) twarde ograniczenia narzucone przez użytkownika („bez X”, budżet, limit punktów/format), których nie wolno złamać.
// S9 / Chrome 79 (ES2019) safe: brak flagi /u, brak \p{...}, brak lookbehind.

export type CognitiveLensId =
  | "decision_architect"
  | "root_cause_engineer"
  | "principal_architect"
  | "cfo_strategist"
  | "tactical_negotiator"
  | "contract_auditor"
  | "feynman_master"
  | "divergent_synthesizer"
  | "wise_mentor"
  | "epistemic_auditor"
  | "execution_commander"
  | "concise_direct";

export type CognitiveTrapId =
  | "false_dichotomy"
  | "sunk_cost"
  | "xy_problem"
  | "logic_or_math_riddle"
  | "absolutism_trap"
  | "urgency_panic";

export interface EpistemicAnalysis {
  lens: CognitiveLensId;
  lensLabel: string;
  directives: string[];
  traps: { id: CognitiveTrapId; warning: string }[];
  hardConstraints: string[];
}

interface LensRule {
  id: CognitiveLensId;
  label: string;
  pattern: RegExp;
  directives: string[];
}

const LENS_RULES: LensRule[] = [
  {
    id: "root_cause_engineer",
    label: "Inżynier Przyczyn Źródłowych i Naprawy",
    pattern: /(?:^|\s)(?:b[łl][aą]d(?:y|em|ów|ach|u)?(?=$|\s|[.,!?;:)"'])|error\b|exception\b|stack\s*trace|traceback|nie dzia[łl]a|zepsu[łl]|awari[aię]|crash\b|pad[łl]o\b|dlaczego nie|napraw(?:i[ćc]|ia|a)?(?=$|\s|[.,!?;:)"'])|failed\b|econnrefused|syntaxerror|typeerror)/i,
    directives: [
      "Oddziel objaw od przyczyny źródłowej (metoda 5× Dlaczego) i uszereguj 2 najbardziej prawdopodobne hipotezy.",
      "Zawsze podaj NATYCHMIASTOWE, konkretne rozwiązanie krok po kroku oraz plan awaryjny (obejście), gdyby krok 1 nie wystarczył.",
      "Nigdy nie kończ odpowiedzi stwierdzeniem „nie da się” bez podania najbliższej wykonalnej alternatywy.",
    ],
  },
  {
    id: "feynman_master",
    label: "Mistrz Wyjaśniania (Metoda Feynmana)",
    pattern: /(?:^|\s)(?:wyja[śs]nij|wyt[łl]umacz|jak dzia[łl]a|na czym polega|naucz mnie|nie rozumiem|po ludzku czym jest)(?=$|\s|[.,!?;:])/i,
    directives: [
      "Zastosuj drabinę Feynmana: 1) sedno w jednym prostym zdaniu bez żargonu, 2) obrazowa analogia z życia codziennego, 3) precyzyjny mechanizm techniczny + najczęstsze błędne przekonanie.",
    ],
  },
  {
    id: "epistemic_auditor",
    label: "Audytor Prawdy i Dowodów",
    pattern: /(?:^|\s)(?:czy to prawda|mit czy fakt|udowodnij|badania naukowe|czy na pewno|zweryfikuj twierdzenie|manipulacj[aęi]|b[łl][aą]d statystyczn)/i,
    directives: [
      "Oddziel twarde fakty od hipotez; sprawdź bazową częstość (base rate), błąd przeżywalności oraz różnicę między korelacją a przyczynowością.",
      "Podaj skalibrowany poziom pewności (wysoka / umiarkowana / niska) i wskaż, jaki dowód zmieniłby wniosek.",
    ],
  },
  {
    id: "contract_auditor",
    label: "Audytor Umów i Ryzyka Asymetrycznego",
    pattern: /(?:^|\s)(?:umow(?:a|ę|y|ie|ą|ach)(?=$|\s|[.,!?;:)"'])|kontrakt(?:u|em|y)?(?=$|\s|[.,!?;:)"'])|regulamin|klauzul|kar[ayę] umown|nda\b|okres wypowiedzenia|odpowiedzialno[śs][ćc] prawn|zapis w umowie|prze[śs]wietl ofert)/i,
    directives: [
      "Wypunktuj asymetryczne pułapki: nieograniczoną odpowiedzialność, jednostronne kary, auto-przedłużenie, przejęcie praw majątkowych przed zapłatą, zakaz konkurencji i nieostre kryteria odbioru.",
      "Dla każdego ryzyka zaproponuj gotowe, bezpieczne brzmienie zapisu zastępczego po polsku.",
    ],
  },
  {
    id: "tactical_negotiator",
    label: "Strateg Negocjacji (Voss + Harvard)",
    pattern: /(?:^|\s)(?:negocj|podwy[żz]k|rabat(?=$|\s|[.,!?;:])|za drogo|targowa[ćc]|warunki cenow|batna\b|trudn[ayą] rozmow|przekona[ćc] klienta|obiekcj[eęi])/i,
    directives: [
      "Zdefiniuj: Kotwicę otwarcia, Cel docelowy, Cenę odejścia (Walk-Away) oraz BATNA (plan B).",
      "Zastosuj empatię taktyczną (nazwanie emocji/obawy drugiej strony) i pytania kalibrowane zaczynające się od „Jak…” lub „Co…”.",
      "Daj gotowy, naturalnie brzmiący skrypt wypowiedzi/wiadomości, który można od razu powiedzieć lub wysłać.",
    ],
  },
  {
    id: "cfo_strategist",
    label: "Strateg Finansowy i Ekonomii Jednostkowej",
    pattern: /(?:^|\s)(?:kredyt|rat(?:a|y|ę|ach|om)(?=$|\s|[.,!?;:)"'])|hipotek|inwestycj|procent sk[łl]adany|inflacj|mar[żz][aęy]|narzut|vat\b|netto\b|brutto\b|przep[łl]yw pien|cashflow|rentowno[śs][ćc]|wycen[aić]|zwrot z inwestycji|roi\b)/i,
    directives: [
      "Licz precyzyjnie krok po kroku: odróżniaj marżę od narzutu, wartość nominalną od realnej (po inflacji) oraz zysk księgowy od gotówki (cashflow).",
      "Uwzględnij ryzyko ruiny i bufor płynności — pokaż wariant bazowy oraz wariant ostrożny (stress-test).",
    ],
  },
  {
    id: "decision_architect",
    label: "Architekt Trudnych Decyzji",
    pattern: /(?:^|\s)(?:czy warto|co wybra[ćc]|kt[oó]r[aą] opcj[eę]|dylemat|zdecydowa[ćc]|waha[mn] si[eę]|plusy i minusy|za i przeciw|zmieni[ćc] prac[eę]|rozpocz[aą][ćc] czy)/i,
    directives: [
      "Oceń wybór przez Wartość Oczekiwaną, Koszt Alternatywny oraz odwracalność (drzwi dwukierunkowe = szybki test; jednokierunkowe = twardy bufor).",
      "Wykonaj 30-sekundowe Pre-Mortem: „Załóżmy, że za 6 miesięcy żałujesz tej decyzji — z jakiego powodu?”.",
      "Zakończ jednoznaczną rekomendacją i warunkiem brzegowym („Wybierz A, chyba że zachodzi X — wtedy B”).",
    ],
  },
  {
    id: "principal_architect",
    label: "Principal Software & Systems Architect",
    pattern: /(?:^|\s)(?:architektur|zaprojektuj system|schemat bazy|mikroserwis|skalowalno|refaktor|wzorzec projektow|algorytm|z[łl]o[żz]ono[śs][ćc] obliczeniow|bezpiecze[ńn]stwo api|optymalizacj.*kodu)/i,
    directives: [
      "Zastosuj Prawo Galla i Płot Chestertona: najpierw najprostsza działająca architektura z czystymi granicami odpowiedzialności.",
      "Uwzględnij idempotentność, obsługę błędów (graceful degradation), bezpieczeństwo danych i koszt utrzymania.",
    ],
  },
  {
    id: "wise_mentor",
    label: "Mądry Przewodnik i Stoicki Opiekun",
    pattern: /(?:^|\s)(?:nie mam si[łl]y|wypaleni|przyt[łl]ocz|prokrastyn|boj[eę] si[eę]|boje si[eę]|stresuj|straci[łl]em motywacj|bezradn|jak sta[ćc] si[eę] lepszym|ci[eę][żz]ki dzie[ńn])/i,
    directives: [
      "Połącz ciepłą obecność z Dychotomią Kontroli (oddziel to, na co użytkownik ma wpływ dziś, od tego, czego nie kontroluje).",
      "Zero pustych frazesów i moralizowania — zakończ JEDNYM małym krokiem poniżej 2 minut, który natychmiast przywraca sprawczość.",
    ],
  },
  {
    id: "divergent_synthesizer",
    label: "Syntezator Kreatywny i Strateg Asymetryczny",
    pattern: /(?:^|\s)(?:wymy[śs]l|burza m[oó]zg|kreatywn|nietypow[ey] pomys[łl]|nazw[aę] dla|has[łl]o reklamow|wyr[oó][żz]ni[ćc] si[eę])/i,
    directives: [
      "Odrzuć pierwsze, sztampowe skojarzenia. Wygeneruj propozycje na 3 różnych osiach: bezpieczna-szybka, odważna-asymetryczna oraz kontrariańska (0 zł budżetu), po czym wskaż faworyta.",
    ],
  },
  {
    id: "execution_commander",
    label: "Dowódca Realizacji i Wąskich Gardeł",
    pattern: /(?:^|\s)(?:zaplanuj|harmonogram|plan dzia[łl]ania|od czego zacz[aą][ćc]|rozpisz na kroki|wdro[żz]eni|jak dowie[źz][ćc])/i,
    directives: [
      "Zastosuj Teorię Ograniczeń: wskaż JEDNO główne wąskie gardło, dodaj bufor bezpieczeństwa (Prawo Hofstadtera) i podaj Krok 1 wykonalny w 15 minut.",
    ],
  },
];

/** Wykryj pułapki poznawcze/logiczne zaszyte w samym sformułowaniu pytania. */
export function detectCognitiveTraps(query: string): { id: CognitiveTrapId; warning: string }[] {
  const q = (query || "").trim();
  if (q.length < 12) return [];
  const traps: { id: CognitiveTrapId; warning: string }[] = [];

  if (/(?:^|\s)czy lepiej\s+.*\s+czy(?:\s|[?,!.])|(?:^|\s)albo\s+\S+.*\s+albo\s+/i.test(q)) {
    traps.push({
      id: "false_dichotomy",
      warning: "Pułapka fałszywej dychotomii (A czy B): oceń obie opcje, ale sprawdź też trzecią drogę (hybrydę lub tani test sekwencyjny najpierw A → potem B).",
    });
  }

  if (/(ju[żz] tyle w[łl]o[żz]y|szkoda (?:teraz rzuci|mi tych)|tyle czasu po[śs]wi[eę]ci|zainwestowa[łl]em ju[żz]|utopi[łl]em ju[żz]|nie mog[eę] si[eę] teraz wycofa)/i.test(q)) {
    traps.push({
      id: "sunk_cost",
      warning: "Pułapka kosztu utopionego: przeszłe nakłady nie wrócą. Zastosuj test czystej karty: „Gdybym dziś zaczynał od zera, czy wszedłbym w to ponownie?”.",
    });
  }

  if (/(jak wy[łl][aą]czy[ćc] ssl|jak omin[aą][ćc] (?:walidacj|typy|testy)|jak wymusi[ćc] --force|git push -f|--no-verify|@ts-ignore|chmod 777|disable security)/i.test(q)) {
    traps.push({
      id: "xy_problem",
      warning: "Możliwy Problem XY (prośba o ryzykowne obejście zamiast rozwiązania źródła): wyjaśnij bezpieczny sposób osiągnięcia właściwego celu bez psucia zabezpieczeń.",
    });
  }

  if (/(ile trwa suszenie|kij i pi[łl]ka|razem kosztuj[aą]|chirurg.*synem|[śs]rednia pr[eę]dko[śs][ćc] w obie strony|5 maszyn.*5 minut|lilia wodna|podwaja swoj[aą] powierzchni|ile ma lat|zagadka|podchwytliw)/i.test(q)) {
    traps.push({
      id: "logic_or_math_riddle",
      warning: "Zagadka logiczna/matematyczna: NIE odpowiadaj intuicyjnym odruchem Systemu 1! Zapisz równanie lub warunki brzegowe dosłownie słowo po słowie i zweryfikuj wynik.",
    });
  }

  if (/(?:^|\s)(na wczoraj|wszystko p[łl]onie|ratunku|katastrofa|panik|zaraz wybuchnie)/i.test(q)) {
    traps.push({
      id: "urgency_panic",
      warning: "Tryb triażu kryzysowego: 1) Zatrzymaj krwawienie (stabilizacja w 2 minuty), 2) Zabezpiecz dowody/kopię, 3) Dopiero potem naprawiaj przyczynę źródłową.",
    });
  }

  if (/(?:^|\s)(nigdy mi nie wychodzi|zawsze przegrywam|wszyscy maj[aą] lepiej|nic nie ma sensu)/i.test(q)) {
    traps.push({
      id: "absolutism_trap",
      warning: "Zniekształcenie poznawcze kwantyfikatorów („zawsze/nigdy/wszyscy”): łagodnie sprowadź uogólnienie do konkretnych, mierzalnych faktów i jednego wyjątku.",
    });
  }

  return traps;
}

/** Wyciągnij twarde ograniczenia z wypowiedzi użytkownika (zakazy „bez X”, limity kwot/czasu/punktów). */
export function extractHardConstraints(query: string): string[] {
  const q = (query || "").trim();
  if (q.length < 10) return [];
  const out: string[] = [];

  // Zakazy „bez ...” (np. „bez zewnętrznych bibliotek”, „bez lania wody”, „bez kredytu”) — z wykluczeniem idiomów „bez sensu” / „bez powodu”
  const bezMatches = q.match(/(?:^|\s)bez\s+[a-ząćęłńóśźż0-9_-]+(?:\s+[a-ząćęłńóśźż0-9_-]+){0,2}/gi) || [];
  for (const m of bezMatches.slice(0, 2)) {
    const trimmed = m.trim();
    if (!/^bez\s+(sensu|ogranicze[ńn]|cenzury|powodu|problemu|zmian|w[aą]tpienia|zarzutu|dw[oó]ch zda[ńn])(?:\s|$)/i.test(trimmed)) {
      out.push(`Zakaz: „${trimmed}”`);
    }
  }

  // Zakazy „nie używaj ...” / „pomiń ...” / „zero ...”
  const negMatch = q.match(/(?:^|\s)(?:nie u[żz]ywaj|pomi[ńn]|unikaj|zero)\s+[^.,;!?]{3,45}/i);
  if (negMatch) out.push(`Wymóg negatywny: „${negMatch[0].trim()}”`);

  // Budżet / limit kwotowy
  const budgetMatch = q.match(/(?:^|\s)(?:bud[żz]et|do kwoty|maksymalnie|max|poni[żz]ej)\s+\d[\d\s,.]{0,12}\s*(?:z[łl]|pln|eur|usd|\$|tys)/i);
  if (budgetMatch) out.push(`Limit budżetu: ${budgetMatch[0].trim()}`);

  // Limit długości / formatu
  const formatMatch = q.match(/(?:^|\s)(?:w\s+(?:maksymalnie\s+)?\d+\s+(?:punktach|zdaniach|s[łl]owach|krokach)|w jednym zdaniu|w formie tabeli|jako json)/i);
  if (formatMatch) out.push(`Wymagany format: ${formatMatch[0].trim()}`);

  return out.slice(0, 4);
}

/** Pełna analiza epistemiczna zapytania (0 ms, offline, pure). */
export function analyzeQueryEpistemics(query: string): EpistemicAnalysis {
  const q = (query || "").trim();
  if (q.length < 8) {
    return {
      lens: "concise_direct",
      lensLabel: "Bezpośredni Konkret",
      directives: [],
      traps: [],
      hardConstraints: [],
    };
  }

  const matchedLens = LENS_RULES.find((r) => r.pattern.test(q));
  const traps = detectCognitiveTraps(q);
  const hardConstraints = extractHardConstraints(q);

  if (!matchedLens) {
    return {
      lens: "concise_direct",
      lensLabel: "Bezpośredni Konkret",
      directives: [],
      traps,
      hardConstraints,
    };
  }

  return {
    lens: matchedLens.id,
    lensLabel: matchedLens.label,
    directives: matchedLens.directives,
    traps,
    hardConstraints,
  };
}

/**
 * Zbuduj blok adaptacyjnego myślenia wstrzykiwany do `systemPrompt` dla bieżącego pytania.
 * Dla krótkich powitań / komend lub trybu głosowego zwraca `""` (zero narzutu tokenów).
 */
export function buildDeepThinkingBlock(query: string, opts?: { voiceMode?: boolean }): string {
  if (opts?.voiceMode) return "";
  const analysis = analyzeQueryEpistemics(query);
  if (
    analysis.lens === "concise_direct" &&
    analysis.traps.length === 0 &&
    analysis.hardConstraints.length === 0
  ) {
    return "";
  }

  const lines: string[] = [
    `\nAktywna soczewka myślenia (${analysis.lensLabel}):`,
  ];
  for (const d of analysis.directives) {
    lines.push(`- ${d}`);
  }
  for (const t of analysis.traps) {
    lines.push(`- ⚠ ${t.warning}`);
  }
  if (analysis.hardConstraints.length > 0) {
    lines.push(`- 🎯 Twarde ograniczenia użytkownika (spełnij w 100%): ${analysis.hardConstraints.join(" | ")}.`);
  }
  return lines.join("\n");
}

/**
 * Kompaktowa wskazówka epistemiczna dla trybu głosowego (0 ms, <= 240 znaków):
 * przenosi dobór soczewki i wykrywanie pułapek (np. koszt utopiony, fałszywa dychotomia) do Live Voice
 * bez wydłużania prefillu. 100% ES2019 safe.
 */
export function buildVoiceEpistemicCue(query: string, maxChars = 240): string {
  const analysis = analyzeQueryEpistemics(query);
  if (
    analysis.lens === "concise_direct" &&
    analysis.traps.length === 0 &&
    analysis.hardConstraints.length === 0
  ) {
    return "";
  }
  const bits: string[] = [];
  if (analysis.lens !== "concise_direct") {
    const firstDir = analysis.directives[0] ? `: ${analysis.directives[0]}` : "";
    bits.push(`Soczewka [${analysis.lensLabel}]${firstDir}`);
  }
  if (analysis.traps.length > 0) {
    bits.push(`Pułapka: ${analysis.traps[0].warning}`);
  }
  if (analysis.hardConstraints.length > 0) {
    bits.push(`Ograniczenia: ${analysis.hardConstraints.join("; ")}`);
  }
  const raw = bits.join(" | ").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  return raw.length > maxChars ? `${raw.slice(0, Math.max(24, maxChars - 1))}…` : raw;
}
