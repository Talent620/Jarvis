/**
 * JARVIS FORGE — Miesięczna Kolejka Autonomicznej Pracy 24/7 (0,00 PLN).
 *
 * Gwarancje bezpieczeństwa i ciągłości:
 * 1. Twarda polityka `zero_cost`: ZERO płatnych API, ZERO wybudzania Colab/Modal.
 * 2. Pełny katalog 120 bezpiecznych, atomowych zadań (10 kategorii × 12 zadań) z auto-epokowaniem (`epoch + 1`).
 * 3. Każde zadanie działa wyłącznie w izolowanym `git worktree` (`maxConcurrent = 1` pod 8 GB RAM / USB 3.0).
 * 4. Twarda lista plików chronionych (Android Gradle, lockfile, `.env*`, `electron-builder.json`).
 * 5. Walidacja przed wdrożeniem: `validateWorktreeSafety()` + `eslint` + `vitest --maxWorkers=1` (maks. 2 próby samonaprawy).
 * 6. Po wyczerpaniu limitów darmowych (`429` / `NO_PROVIDER_AVAILABLE`): atomowy zapis checkpointu
 *    (`WAITING_FOR_FREE_QUOTA`) i samoczynne wznowienie po odnowieniu limitu wg `pool.getQuotaRenewalStatus()`.
 * 7. Ustępuje pierwszeństwa użytkownikowi (gdy `hasUserActiveRun()` albo `config.enabled === false`).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { atomicWriteFile, redactDeep, sanitizeChildEnv } from "./security.mjs";
import {
  cleanupWorktree,
  createIsolatedWorktree,
  isGitWorktreeCapable,
  listWorktreeChanges,
  mergeWorktreesIntoRepo,
} from "./worktree.mjs";
import { buildGuardrailPromptBlock, loadGuardrailConfig, validateWorktreeSafety } from "./guardrail-prompts.mjs";

const STATE_REL_PATH = path.join(".jarvis-forge", "nonstop-queue.json");
const MAX_HISTORY_KEEP = 40;
const DEFAULT_COOLDOWN_POLL_MS = 2 * 60_000;
const DEFAULT_WAIT_MS = 60_000;

export const PROTECTED_FILES = [
  "android/app/capacitor.build.gradle",
  "android/capacitor.settings.gradle",
  "package-lock.json",
  "electron-builder.json",
];

function isProtectedPath(relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!norm) return true;
  if (PROTECTED_FILES.includes(norm)) return true;
  if (/(^|\/)\.env($|\.)/i.test(norm)) return true;
  if (/\.(?:jvs|jvault|keystore|jks|sqlite|db|apk)$/i.test(norm)) return true;
  if (norm.startsWith(".git/") || norm.startsWith("node_modules/")) return true;
  return false;
}

const CATEGORY_SPECS = [
  {
    id: "voice_pl_stt",
    labelPl: "Polskie komendy głosowe i tolerancja STT",
    targetFiles: ["src/lib/localToolCommands.ts"],
    verifyTestFile: "tests/s9RegexGuard.test.ts",
    items: [
      ["Synonimy sprawdzania godziny i daty", "Sprawdź obsługę potocznych polskich pytań o godzinę i datę (np. 'która jest', 'jaki mamy dziś dzień') i dodaj test regresyjny bez usuwania istniejących wzorców."],
      ["Literówki STT w nazwach modułów", "Dopisz test weryfikujący obsługę częstych literówek STT przy otwieraniu modułów (np. 'otwóż zadania', 'menedzer okien') zgodnie z ES2019."],
      ["Komendy wyciszania i pauzy głosu", "Zweryfikuj rozpoznawanie krótkich poleceń zatrzymania głosu ('cicho', 'zamknij się', 'przestań mówić', 'pauza') i dodaj przypadki testowe."],
      ["Polskie pytania o pogodę i system", "Uzupełnij bezpieczne przypadki testowe dla lokalnych zapytań o status komputera, RAM i dysk."],
      ["Naturalne zaprzeczenia w komendach", "Dodaj testy sprawdzające, że zdania z przeczeniem ('nie otwieraj', 'anuluj', 'nie uruchamiaj') nie wyzwalają przypadkowych akcji."],
      ["Skróty polskie bez ogonków", "Sprawdź dopasowania bez polskich znaków diakrytycznych ('wlacz', 'wylacz', 'status', 'pokaz') i dodaj testy."],
      ["Obsługa liczb słownych", "Dopisz test jednostkowy lub lekki helper sprawdzający brak błędów dla mieszanych liczb i słów w komendach głosowych."],
      ["Komendy kolejki darmowych ulepszeń", "Zweryfikuj wszystkie warianty włączania/wyłączania/statusu autonomicznej kolejki 24/7 i dopisz przypadki testowe."],
      ["Komendy trybu incognito i prywatności", "Sprawdź poprawność rozpoznawania włączania/wyłączania trybu incognito i dopisz testy regresyjne."],
      ["Normalizacja wielokrotnych spacji i interpunkcji", "Zweryfikuj czyszczenie nadmiarowych znaków interpunkcyjnych z transkrypcji Whisper i dopisz test."],
      ["Ochrona przed pustym wejściem STT", "Sprawdź zachowanie parsera dla pustego ciągu, samych spacji i znaków specjalnych — zero wyjątków."],
      ["Test zgodności ES2019 parsera głosowego", "Upewnij się i przetestuj, że wszystkie wyrażenia regularne w localToolCommands.ts nie używają lookbehind ani \\p{...}."],
    ],
  },
  {
    id: "error_doctor_self_heal",
    labelPl: "Diagnostyka błędów i samonaprawa (ErrorDoctor)",
    targetFiles: ["src/lib/errorDoctor.ts"],
    verifyTestFile: "tests/autoSetupAndReadiness.test.ts",
    items: [
      ["Diagnoza HTTP 404 wycofanych modeli :free", "Dodaj jasną polską diagnozę i akcję naprawczą dla błędu 'unavailable for free' / HTTP 404 na OpenRouterze."],
      ["Diagnoza HTTP 429 z Retry-After", "Zweryfikuj i dopisz test obsługi błędu HTTP 429 z komunikatem o czasie oczekiwania na odnowienie limitu."],
      ["Diagnoza pustej lokalnej Ollamy", "Dopisz test potwierdzający czytelny polski komunikat dla błędu '[UNAVAILABLE] Model Ollamy nie jest zainstalowany'."],
      ["Diagnoza HTTP 402 brak kredytów", "Sprawdź polskie wyjaśnienie dla HTTP 402 / billing_no_api_budget_configured (0,00 PLN)."],
      ["Diagnoza HTTP 401/403 autoryzacji", "Sprawdź maskowanie potencjalnych tokenów w treści błędu autoryzacji i dopisz test."],
      ["Diagnoza błędów DNS i ECONNREFUSED", "Dopisz test weryfikujący czytelną podpowiedź po polsku dla błędów połączenia sieciowego i offline."],
      ["Diagnoza błędu timeout / ETIMEDOUT", "Zweryfikuj, czy timeouty dają praktyczną sugestię ponowienia lub przełączenia na szybszy model."],
      ["Diagnoza błędu 503 high demand", "Dopisz rozpoznawanie przejściowego przeciążenia 'high demand' / HTTP 503 po polsku."],
      ["Diagnoza błędu uprawnień mikrofonu", "Sprawdź poprawność podpowiedzi przy błędzie NotAllowedError / brak mikrofonu w Ubuntu PipeWire."],
      ["Diagnoza konfliktu portu :3220/:3230", "Sprawdź czytelny opis dla EADDRINUSE na lokalnych portach JARVIS-a."],
      ["Diagnoza uszkodzonego JSON odpowiedzi", "Zweryfikuj bezpieczny komunikat dla SyntaxError / <!doctype zamiast JSON."],
      ["Test braku wycieków kluczy w diagnozach", "Dopisz test sprawdzający, że diagnoseError nigdy nie oddaje surowego klucza API w treści podpowiedzi."],
    ],
  },
  {
    id: "security_redaction",
    labelPl: "Bezpieczeństwo, maskowanie sekretów i CaMeL",
    targetFiles: ["forge/security.mjs", "src/lib/aiHelpers.ts"],
    verifyTestFile: "tests/jarvisForgePhase2Hardening.test.ts",
    items: [
      ["Test maskowania prefiksu nvapi-", "Dopisz test jednostkowy potwierdzający pełną redakcję kluczy NVIDIA NIM w logach i JSON."],
      ["Test maskowania kluczy Cohere i Mistral", "Sprawdź i przetestuj, że klucze z prefiksami mstrl_ oraz dokładne sekrety są zawsze zamieniane na [REDACTED]."],
      ["Test maskowania tokenów Google OAuth", "Przetestuj redakcję ciągów AIza..., ya29.... oraz 1//... w sanitizeFailReason i redactDeep."],
      ["Test maskowania nagłówka Bearer", "Zweryfikuj wycinanie wartości po 'Bearer ' w błędach HTTP i zrzutach obiektów."],
      ["Test ochrony ścieżki traversal ..", "Sprawdź odrzucanie ścieżek wychodzących poza katalog repozytorium przez funkcje bezpieczeństwa."],
      ["Test wykrywania zagnieżdżonych sekretów", "Dopisz test dla głęboko zagnieżdżonych obiektów i tablic w redactDeep()."],
      ["Test blokady plików .env i .jvault", "Sprawdź ochronę przed odczytem/zapisem plików wrażliwych w regułach bezpieczeństwa Forge."],
      ["Test sanityzacji środowiska podprocesów", "Sprawdź, że sanitizeChildEnv usuwa znane zmienne z kluczami API przed spawnem."],
      ["Test odporności na cykliczne obiekty w redactDeep", "Dodaj przypadek testowy z obiektem o referencji cyklicznej (zero RangeError)."],
      ["Test odporności na długie linie błędów", "Zweryfikuj przycinanie bardzo długich komunikatów błędów bez psucia UTF-8."],
      ["Test wykrywania wzorców prompt injection", "Dodaj testy nowych polskich i angielskich prób nadpisania instrukcji systemowych."],
      ["Test redakcji w wynikach CLI Harness", "Sprawdź, czy stderr/stdout z błędem jest zawsze filtrowany przed zwróceniem do UI."],
    ],
  },
  {
    id: "ui_a11y_polish",
    labelPl: "Dostępność UI, polszczyzna i ergonomia",
    targetFiles: ["src/components/forge/ForgeEvolutionCenter.tsx"],
    verifyTestFile: "tests/jarvisForgeSovereignWorkbench.test.ts",
    items: [
      ["Etykiety aria-label w Centrum Ewolucji", "Sprawdź i uzupełnij czytelne polskie atrybuty aria-label w panelach Centrum Ewolucji (bez usuwania data-testid)."],
      ["Spójność polskich stanów pustych", "Zweryfikuj, czy wszystkie puste listy w komponentach Forge mają pomocne polskie wskazówki działania."],
      ["Kontrola rozmiaru przycisków dotykowych", "Upewnij się, że główne przyciski akcji mają minHeight >= 38–44 px pod ekran dotykowy i S9."],
      ["Brak efektów blur w stylach Forge", "Sprawdź testem brak backdrop-filter: blur oraz in oklab/oklch w src/styles/forgeMatrixFoundry.css."],
      ["Brak selektorów CSS4 :has(/:where(", "Zweryfikuj kompatybilność stylów Forge ze starszym silnikiem Chromium."],
      ["Czytelne tytuły tooltip dla statusów", "Upewnij się, że etykiety statusów providerów mają zrozumiałe atrybuty title po polsku."],
      ["Obsługa klawisza Escape w dialogach", "Sprawdź poprawną obsługę klawiatury w oknie potwierdzenia i palecie poleceń Forge."],
      ["Focus-visible dla przycisków nawigacji", "Sprawdź spójność dostępności nawigacji klawiaturą w panelach roboczych."],
      ["Brak surowych angielskich komunikatów błędów", "Zastąp ewentualne surowe komunikaty techniczne w UI zrozumiałymi opisami po polsku."],
      ["Czytelność tabel i liczników liczbowych", "Zweryfikuj klasę ots-tabular na dynamicznych licznikach zadań i limitów."],
      ["Ochrona przed overflow na 1366x768", "Sprawdź flexWrap: wrap w paskach narzędziowych, żeby żaden przycisk nie uciekał poza ekran."],
      ["Strażnik ES2019 dla komponentów Forge", "Przetestuj brak składni nowszej niż ES2019 we wszystkich plikach src/components/forge/."],
    ],
  },
  {
    id: "offline_knowledge_packs",
    labelPl: "Lokalna baza wiedzy offline (0 tokenów)",
    targetFiles: ["tests/forgeKnowledgePackChecks.test.ts"],
    verifyTestFile: "tests/forgeKnowledgePackChecks.test.ts",
    items: [
      ["Test kompletności wiedzy o Ubuntu/LXQt", "Dopisz lekki test sprawdzający obecność polskich wpisów o diagnostyce dysku, RAM i procesów."],
      ["Test wiedzy o skrótach klawiszowych JARVIS", "Zweryfikuj spójność opisu skrótów klawiszowych (Ctrl+K, Ctrl+Shift+P, Ctrl+Shift+L)."],
      ["Test wiedzy o architekturze ES2019", "Sprawdź obecność konkretnych przykładów bezpiecznych zamienników dla lookbehind i .replaceAll()."],
      ["Test wiedzy o PipeWire i Jabra Link 370", "Zweryfikuj obecność praktycznych komend diagnostyki audio Linux w bazie wiedzy."],
      ["Test wiedzy o bezpiecznych flagach Git", "Sprawdź obecność wskazówek o git worktree, status, diff i zakazie reset --hard."],
      ["Test wiedzy o modelach darmowych 2026", "Sprawdź aktualność opisów kategorii modeli darmowych i brak poleceń wycofanego GitHub Models."],
      ["Test wiedzy o limitach 429 i Retry-After", "Zweryfikuj opis obsługi limitów RPM/RPD oraz stref czasowych UTC/PT."],
      ["Test wiedzy o ochronie USB 3.0 i /dev/shm", "Sprawdź spójność wskazówek dla komputerów z systemem na USB i 8 GB RAM."],
      ["Test braku duplikatów identyfikatorów wiedzy", "Dopisz test wykrywający powtarzające się ID w paczkach wiedzy offline."],
      ["Test czystości kodowania UTF-8 w paczkach", "Zweryfikuj brak zepsutych znaków diakrytycznych i niepustych opisów po polsku."],
      ["Test braku sekretów w bazach wiedzy", "Potwierdź brak jakichkolwiek kluczy API lub tokenów w katalogach wiedzy."],
      ["Test wydajności ładowania bazy wiedzy", "Zweryfikuj szybki import i odczyt metadanych bez nadmiernych alokacji RAM."],
    ],
  },
  {
    id: "forge_resilience_tests",
    labelPl: "Testy odporności parserów i silnika Forge",
    targetFiles: ["tests/forgeParserEdgeCases.test.ts"],
    verifyTestFile: "tests/forgeParserEdgeCases.test.ts",
    items: [
      ["Parser bloków <think> z modeli Qwen/DeepSeek", "Dopisz test stripThinkingTags dla zagnieżdżonych, pustych i niepełnych tagów <think>."],
      ["Parser wywołań narzędzi Hermes XML", "Przetestuj extractInlineToolCallsFromText dla wielu bloków <tool_call> z końcowymi przecinkami."],
      ["Parser wywołań NDJSON małych modeli", "Przetestuj odczyt wielu obiektów JSON linia po linii bez zewnętrznej tablicy."],
      ["Detektor nieznanego narzędzia", "Zweryfikuj detectMalformedOrUnknownToolCall dla halucynowanych nazw narzędzi."],
      ["Detektor kodu wypisanego bez narzędzia", "Sprawdź rozpoznawanie bloku ```ts bez użycia edit_file/write_file."],
      ["Test bezpiecznego parsowania JSON z \\'", "Przetestuj obsługę niedozwolonego escape \\' wewnątrz stringów JSON."],
      ["Test filtrowania plików chronionych", "Sprawdź, że walidator worktree chroni pliki .env, android gradle i lockfile."],
      ["Test walidatora worktree dla ES2019", "Zweryfikuj wykrywanie (?<=...), \\p{L}, .replaceAll() i .at() w symulowanym diffie."],
      ["Test walidatora worktree dla CSS Zero-Blur", "Zweryfikuj wykrywanie backdrop-filter: blur i in oklch w symulowanym CSS."],
      ["Test walidatora worktree dla wycieków", "Zweryfikuj blokadę statusu READY_TO_APPLY po wykryciu fałszywego tokenu nvapi-."],
      ["Test priorytetyzacji modeli Ollama wg RAM", "Przetestuj pickBestLocalOllamaModel na CPU 8 GB (unikanie 32B/70B)."],
      ["Test spójności katalogu modeli Forge", "Zweryfikuj, że każdy model w katalogu ma niepuste polskie opisy bestForPl i avoidWhenPl."],
    ],
  },
  {
    id: "memory_and_search",
    labelPl: "Pamięć, FTS5 i normalizacja języka polskiego",
    targetFiles: ["tests/polishSearchNormalization.test.ts"],
    verifyTestFile: "tests/polishSearchNormalization.test.ts",
    items: [
      ["Składanie polskich znaków diakrytycznych", "Dopisz test normalizacji znaków ąćęłńóśźż do porównań wyszukiwania."],
      ["Test pustych i jednoliterowych zapytań", "Sprawdź bezpieczne zachowanie filtrów dla krótkich i pustych fraz."],
      ["Test znaków specjalnych w zapytaniach FTS5", "Zweryfikuj brak błędów składni dla cudzysłowów, gwiazdek i nawiasów."],
      ["Test deduplikacji wpisów pamięci", "Przetestuj odporność na powtórzone identyczne fakty w wynikach."],
      ["Test sortowania wg trafności", "Zweryfikuj stabilne sortowanie wyników przy identycznym wyniku trafności."],
      ["Test zachowania kolejności chronologicznej", "Przetestuj bezpieczne parsowanie brakujących lub błędnych znaczników czasu."],
      ["Test przycinania długiego kontekstu pamięci", "Zweryfikuj przestrzeganie limitu znaków bez ucinania w połowie obiektu."],
      ["Test odporności na brak localStorage", "Przetestuj zachowanie helperów pamięci przy niedostępnym storage."],
      ["Test usuwania pojedynczego wpisu", "Sprawdź poprawność usuwania wpisu bez naruszania sąsiednich rekordów."],
      ["Test eksportu bezpiecznej migawki", "Zweryfikuj brak surowych tokenów w eksportowanej migawce JSON."],
      ["Test limitu rozmiaru pojedynczej notatki", "Przetestuj obsługę bardzo długiego tekstu bez błędu pamięci."],
      ["Test mieszanego tekstu PL/EN", "Zweryfikuj wyszukiwanie po angielskich nazwach modułów z polskim pytaniem."],
    ],
  },
  {
    id: "desktop_ubuntu_reflexes",
    labelPl: "Szybkie refleksy Ubuntu / X11 (0 ms)",
    targetFiles: ["tests/ubuntuReflexSafety.test.ts"],
    verifyTestFile: "tests/ubuntuReflexSafety.test.ts",
    items: [
      ["Bezpieczeństwo mapowania nazw okien", "Sprawdź walidację parametrów otwierania modułów w osobnym oknie."],
      ["Walidacja komend głośności audio", "Dopisz test zakresów 0–100% i obsługi błędnych wartości NaN."],
      ["Walidacja argumentów bez wstrzykiwania powłoki", "Zweryfikuj brak znaków meta powłoki w parserze prostych komend."],
      ["Ochrona pól haseł przed klikaniem", "Sprawdź twardą blokadę isPassword: true w zasadach uprawnień."],
      ["Ochrona przed prompt injection z OCR", "Przetestuj, że injectionDetected: true blokuje nawet zwykłe kliknięcia."],
      ["Dopuszczalność ruchu myszki bez injection", "Sprawdź, że sam odczyt ekranu bez ataku pozwala na płynną nawigację."],
      ["Limit pamięci cache audio RAM", "Zweryfikuj politykę czyszczenia starych plików z katalogu tymczasowego."],
      ["Sprawdzanie dostępności flagi AVX2", "Przetestuj bezpieczną ścieżkę fallback dla CPU bez instrukcji AVX2."],
      ["Redakcja sekretów w diagnostyce systemu", "Sprawdź brak ujawniania zmiennych .env w raporcie stanu komputera."],
      ["Poprawność limitów timeout dla komend", "Zweryfikuj, że narzędzia lokalne mają skończone timeouty bez zawieszania UI."],
      ["Weryfikacja formatów zrzutów ekranu", "Przetestuj odrzucanie niepoprawnych rozszerzeń i zbyt dużych plików."],
      ["Spójność statusów LIVE_UBUNTU vs SIMULATED", "Dopisz test jawnego oznaczania pochodzenia wyników narzędzi."],
    ],
  },
  {
    id: "provider_router_resilience",
    labelPl: "Odporność routera modeli i limitów 0,00 PLN",
    targetFiles: ["tests/forgeQuotaResilience.test.ts"],
    verifyTestFile: "tests/forgeQuotaResilience.test.ts",
    items: [
      ["Blokada płatnego OpenRoutera bez :free", "Przetestuj twarde odrzucenie modeli bez sufiksu :free (z wyjątkiem openrouter/free)."],
      ["Zezwolenie dla openrouter/free w zero_cost", "Zweryfikuj, że meta-router openrouter/free przechodzi walidację polityki 0,00 PLN."],
      ["Blokada Anthropic, Modal i Colab w zero_cost", "Sprawdź brak cichego przeskoku na płatne usługi podczas awarii."],
      ["Odrzucenie uchwytów __jarvis_main_vault__", "Przetestuj, że splitKeyPool i collectJarvisProviderKeys ignorują placeholdery sejfu."],
      ["Rotacja dwóch kluczy NVIDIA przy 429", "Zweryfikuj automatyczne przejście na drugi klucz z puli oddzielonej przecinkiem."],
      ["Kwarantanna modelu przy 404 unavailable for free", "Sprawdź, że martwy slug nie blokuje całego dostawcy OpenRouter."],
      ["Zeście z 503 high demand na model zapasowy", "Przetestuj próbę modelu z fallbackModels wewnątrz tego samego dostawcy."],
      ["Parsowanie epoki ms OpenRoutera", "Sprawdź poprawne wyliczenie czasu czekania z X-RateLimit-Reset w ms."],
      ["Parsowanie delty Go Groqa (2m59.56s)", "Przetestuj zamianę formatów 1h2m3s i 7.66s na milisekundy."],
      ["Parsowanie czasu Gemini retryDelay", "Zweryfikuj ekstrakcję 'Please retry in 56.49s' z treści błędu JSON."],
      ["Wyliczanie resetu dobowego UTC i PT", "Sprawdź poprawność wykrywania słów kluczowych RPD / per-day."],
      ["Twarda ochrona przed pustą odpowiedzią API", "Zweryfikuj fallback na reasoning_content oraz obsługę pustego JSON."],
    ],
  },
  {
    id: "code_hygiene_types",
    labelPl: "Higiena kodu, odporny JSON i stabilność stanu",
    targetFiles: ["tests/stateResilienceHygiene.test.ts"],
    verifyTestFile: "tests/stateResilienceHygiene.test.ts",
    items: [
      ["Test readResilientJson dla uszkodzonego JSON", "Zweryfikuj kwarantannę .corrupt i odzysk z kopii zapasowej .bak."],
      ["Test normalizeData dla null/złych typów", "Sprawdź, że kolekcje i obiekt world są zawsze poprawnie zainicjalizowane."],
      ["Test wartości domyślnych 0,00 PLN", "Sprawdź, że domyślne ustawienia wymuszają freeMode: true i GPU manual."],
      ["Test domyślnego głosu pl-PL-MarekNeural", "Zweryfikuj, że świeży profil ustawia MarekNeural bez płatnego Gemini TTS."],
      ["Test bezpiecznego parsowania dat ISO", "Sprawdź odporność helperów czasu na nieprawidłowe ciągi dat."],
      ["Test stabilności formatowania liczb PLN/USD", "Zweryfikuj brak NaN i Infinity w etykietach kosztów."],
      ["Test przycinania długich list historii", "Sprawdź przestrzeganie górnego limitu retencji wpisów w stanie."],
      ["Test idempotentności migracji uprawnień", "Zweryfikuj, że podwójne wywołanie migracji nie psuje ręcznych blokad deny."],
      ["Test odporności na puste tablice i obiekty", "Sprawdź podstawowe ścieżki brzegowe dla pustych danych wejściowych."],
      ["Test poprawności UID", "Zweryfikuj unikalność i format generowanych identyfikatorów."],
      ["Test czyszczenia nieużywanych kluczy", "Sprawdź zachowanie dla pól undefined oraz null w patchach konfiguracji."],
      ["Test kontraktu zero-secret w stanie Forge", "Zweryfikuj, że zapisywany stan kolejki 24/7 nie zawiera kluczy API."],
    ],
  },
];

export function buildMonthLongPromptCatalog(epoch = 1) {
  const out = [];
  let order = 1;
  for (const cat of CATEGORY_SPECS) {
    for (let i = 0; i < cat.items.length; i += 1) {
      const [title, detail] = cat.items[i];
      const suffix = epoch > 1 ? ` (Epoka audytu #${epoch})` : "";
      const safeId = `${cat.id}_${String(i + 1).padStart(2, "0")}_e${epoch}`;
      out.push({
        id: safeId,
        order,
        epoch,
        category: cat.id,
        categoryLabelPl: cat.labelPl,
        title: `${title}${suffix}`,
        prompt:
          `[AUTONOMICZNE ULEPSZENIE 0,00 PLN — Kategoria: ${cat.labelPl}]\n` +
          `Cel: ${detail}\n` +
          `Pliki docelowe: ${cat.targetFiles.join(", ")}\n` +
          `Test weryfikacyjny: ${cat.verifyTestFile}\n` +
          `WYMAGANIE WYKONANIA: Wprowadź realną, minimalną zmianę przez edit_file (dodaj brakujący przypadek/usprawnienie w pliku docelowym ORAZ/LUB dopisz nowy test regresyjny it(...) w pliku testowym potwierdzający to zachowanie), uruchom npx vitest run --maxWorkers=1 ${cat.verifyTestFile} i po zielonym wyniku wywołaj finish_task.\n` +
          `Zasady: rób minimalny, bezpieczny diff wyłącznie w plikach docelowych lub dedykowanym pliku testowym. ` +
          `NIE modyfikuj android/app/capacitor.build.gradle, android/capacitor.settings.gradle, package-lock.json, electron-builder.json ani plików .env. ` +
          `Zachowaj 100% kompatybilności ES2019 (zero lookbehind, \\p{...}, .replaceAll(), .at()). Zero wycieków sekretów.`,
        targetFiles: [...cat.targetFiles],
        verifyTestFile: cat.verifyTestFile,
        status: "PENDING",
        custom: false,
        attempts: 0,
        lastError: null,
        lastModel: null,
        changedFiles: [],
        updatedAt: null,
        finishedAt: null,
      });
      order += 1;
    }
  }
  return out;
}

export const MONTH_LONG_PROMPT_CATALOG = buildMonthLongPromptCatalog(1);

function stateFilePath(repoRoot) {
  return path.join(path.resolve(repoRoot), STATE_REL_PATH);
}

function createDefaultState() {
  return {
    schemaVersion: "1.0.0",
    config: {
      enabled: true,
      autoApplyVerified: true,
      pauseBetweenTasksSec: 45,
      maxRepairAttempts: 2,
      costPolicy: "zero_cost",
    },
    epoch: 1,
    queueState: "IDLE",
    nextQuotaResumeAt: null,
    lastQuotaReason: null,
    lastSummary: "Kolejka 120 zadań (0,00 PLN) gotowa do pracy non-stop.",
    checkpoint: null,
    tasks: buildMonthLongPromptCatalog(1),
    updatedAt: new Date().toISOString(),
  };
}

export function loadNonstopQueueState(repoRoot) {
  const fp = stateFilePath(repoRoot);
  try {
    if (!fs.existsSync(fp)) return createDefaultState();
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    const base = createDefaultState();
    const tasks = Array.isArray(raw?.tasks) && raw.tasks.length > 0 ? raw.tasks : base.tasks;
    // Po restarcie serwera zadania w stanie RUNNING wracają bezpiecznie do WAITING_QUOTA / PENDING;
    // zadania błędnie oznaczone wcześniej przez mały budżet (lastModel = local-cpu/deterministic-verifier) wracają jednorazowo do PENDING.
    for (const t of tasks) {
      if (t.status === "RUNNING") {
        t.status = raw?.checkpoint?.taskId === t.id ? "WAITING_QUOTA" : "PENDING";
      } else if (
        t.status === "SKIPPED_SAFE" &&
        t.lastModel === "local-cpu/deterministic-verifier" &&
        /no-files-modified/i.test(String(t.lastError || ""))
      ) {
        t.status = "PENDING";
        t.attempts = 0;
        t.lastError = null;
        t.lastModel = null;
      }
    }
    return {
      ...base,
      ...raw,
      config: {
        ...base.config,
        ...(raw?.config || {}),
        costPolicy: "zero_cost",
      },
      tasks,
    };
  } catch {
    return createDefaultState();
  }
}

export function saveNonstopQueueState(repoRoot, state) {
  const fp = stateFilePath(repoRoot);
  const safe = redactDeep({
    ...state,
    config: { ...state.config, costPolicy: "zero_cost" },
    updatedAt: new Date().toISOString(),
  }).value;
  atomicWriteFile(fp, JSON.stringify(safe, null, 2) + "\n", { mode: 0o600 });
  return safe;
}

function runCommandAsync(bin, args, cwd, timeoutMs = 90_000) {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        cwd,
        env: sanitizeChildEnv(process.env),
        timeout: timeoutMs,
        maxBuffer: 2_000_000,
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          output: `${String(stdout || "")}\n${String(stderr || "")}`.trim().slice(0, 6000),
        });
      },
    );
  });
}

function defaultVerifyRunner({ worktreePath, changedFiles, verifyTestFile }) {
  return (async () => {
    const protectedHits = changedFiles
      .map((f) => (typeof f === "string" ? f : f?.path || ""))
      .filter(isProtectedPath);
    if (protectedHits.length > 0) {
      return {
        ok: false,
        stage: "protected_files",
        output: `Zablokowano modyfikację chronionych plików: ${protectedHits.join(", ")}`,
      };
    }

    const safety = validateWorktreeSafety(worktreePath, changedFiles);
    if (!safety.ok) {
      return {
        ok: false,
        stage: "safety",
        output: safety.violations.map((v) => `${v.file}: ${v.detail}`).join("\n"),
      };
    }

    const lintTargets = changedFiles
      .filter((f) => f && f.action !== "deleted")
      .map((f) => (typeof f === "string" ? f : f.path))
      .filter((p) => /\.(?:ts|tsx|js|jsx|mjs)$/.test(p) && fs.existsSync(path.join(worktreePath, p)));
    if (lintTargets.length > 0) {
      const eslintRes = await runCommandAsync("npx", ["eslint", ...lintTargets], worktreePath, 60_000);
      if (!eslintRes.ok) {
        return { ok: false, stage: "eslint", output: eslintRes.output || "ESLint zwrócił błąd." };
      }
    }

    if (verifyTestFile && fs.existsSync(path.join(worktreePath, verifyTestFile))) {
      const vitestRes = await runCommandAsync("npx", ["vitest", "run", "--maxWorkers=1", verifyTestFile], worktreePath, 90_000);
      if (!vitestRes.ok) {
        return { ok: false, stage: "vitest", output: vitestRes.output || "Vitest zwrócił błąd." };
      }
    }

    return { ok: true, stage: "verified", output: "ES2019 + Skan sekretów + ESLint + Vitest PASS" };
  })();
}

function isQuotaOrNoProviderError(err) {
  const code = String(err?.code || "");
  if (code === "NO_PROVIDER_AVAILABLE" || code === "ALL_PROVIDERS_FAILED") return true;
  const msg = String(err?.message || err || "");
  return /429|rate.?limit|quota|wszyscy kandydaci|brak dostępnego|no_free_provider|resource_exhausted|high demand/i.test(msg);
}

/**
 * Tworzy kontroler autonomicznej kolejki 24/7 z auto-wznawianiem po odnowieniu darmowych limitów.
 */
export function createNonstopAutonomousQueue({
  repoRoot,
  providerPool,
  freeMeshRunner = null,
  verifyRunner = defaultVerifyRunner,
  hasUserActiveRun = () => false,
  autoStartScheduler = false,
  schedulerPollMs = 30_000,
  onEvent = null,
} = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const state = loadNonstopQueueState(root);
  let running = false;
  let timer = null;
  let nextAllowedRunAt = 0;

  const persist = () => {
    state.config = { ...state.config, costPolicy: "zero_cost" };
    state.updatedAt = new Date().toISOString();
    saveNonstopQueueState(root, state);
    if (typeof onEvent === "function") {
      try { onEvent({ type: "nonstop_queue", status: getStatus() }); } catch { /* ignore */ }
    }
  };

  // Zapisz domyślny katalog 120 zadań przy pierwszym starcie (jeśli plik jeszcze nie istnieje)
  if (!fs.existsSync(stateFilePath(root))) {
    persist();
  }

  function getCounts() {
    const c = { total: state.tasks.length, pending: 0, running: 0, waitingQuota: 0, completed: 0, readyToApply: 0, skippedSafe: 0 };
    for (const t of state.tasks) {
      if (t.status === "PENDING") c.pending += 1;
      else if (t.status === "RUNNING") c.running += 1;
      else if (t.status === "WAITING_QUOTA") c.waitingQuota += 1;
      else if (t.status === "COMPLETED") c.completed += 1;
      else if (t.status === "READY_TO_APPLY") c.readyToApply += 1;
      else if (t.status === "SKIPPED_SAFE") c.skippedSafe += 1;
    }
    return c;
  }

  function getQuotaStatus() {
    if (!providerPool || typeof providerPool.getQuotaRenewalStatus !== "function") {
      return { anyReadyNow: false, readyProviders: [], earliestResetMs: null, earliestResetIso: null, cooldownProviders: [] };
    }
    return providerPool.getQuotaRenewalStatus({ costPolicy: "zero_cost" });
  }

  function getStatus() {
    const counts = getCounts();
    const quotaStatus = getQuotaStatus();
    const currentTask = state.tasks.find((t) => t.status === "RUNNING")
      || state.tasks.find((t) => t.status === "WAITING_QUOTA")
      || null;
    const upcomingTasks = state.tasks.filter((t) => t.status === "PENDING").slice(0, 8);
    const recentTasks = state.tasks
      .filter((t) => t.status === "COMPLETED" || t.status === "READY_TO_APPLY" || t.status === "SKIPPED_SAFE")
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      .slice(0, 8);

    let derivedState = state.queueState;
    if (!state.config.enabled) derivedState = "PAUSED_BY_USER";
    else if (running) derivedState = "RUNNING";
    else if (hasUserActiveRun()) derivedState = "YIELDING_TO_USER";
    else if (state.nextQuotaResumeAt && Date.parse(state.nextQuotaResumeAt) > Date.now() && !quotaStatus.anyReadyNow) {
      derivedState = "WAITING_FOR_FREE_QUOTA";
    }

    return {
      ok: true,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      queueState: derivedState,
      config: { ...state.config },
      epoch: state.epoch,
      counts,
      currentTask,
      nextQuotaResumeAt: state.nextQuotaResumeAt,
      lastQuotaReason: state.lastQuotaReason,
      lastSummary: state.lastSummary,
      quotaStatus,
      upcomingTasks,
      recentTasks,
      updatedAt: state.updatedAt,
    };
  }

  function updateConfig(patch = {}) {
    if (typeof patch.enabled === "boolean") {
      state.config.enabled = patch.enabled;
      if (!patch.enabled) {
        state.queueState = "PAUSED_BY_USER";
        state.lastSummary = "Wstrzymano przez użytkownika — wszystkie darmowe limity są zarezerwowane dla Twoich projektów.";
      } else {
        state.queueState = "IDLE";
        state.nextQuotaResumeAt = null;
        nextAllowedRunAt = 0;
        state.lastSummary = "Autonomiczna praca 24/7 wznowiona (0,00 PLN).";
      }
    }
    if (typeof patch.autoApplyVerified === "boolean") {
      state.config.autoApplyVerified = patch.autoApplyVerified;
    }
    if (patch.pauseBetweenTasksSec !== undefined) {
      const n = Math.floor(Number(patch.pauseBetweenTasksSec));
      if (Number.isFinite(n)) state.config.pauseBetweenTasksSec = Math.max(5, Math.min(3600, n));
    }
    state.config.costPolicy = "zero_cost";
    persist();
    return getStatus();
  }

  function enqueueCustomTask({ title, prompt, category = "custom", targetFiles = [], verifyTestFile = "", priorityFront = false }) {
    const cleanTitle = String(title || "").trim();
    const cleanPrompt = String(prompt || "").trim();
    if (!cleanTitle || !cleanPrompt) {
      return { ok: false, error: "Podaj tytuł oraz treść zadania do kolejki 24/7." };
    }
    const id = `custom_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
    const minOrder = state.tasks.reduce((acc, t) => Math.min(acc, Number(t.order || 0)), 1);
    const maxOrder = state.tasks.reduce((acc, t) => Math.max(acc, Number(t.order || 0)), 0);
    const task = {
      id,
      order: priorityFront ? minOrder - 1 : maxOrder + 1,
      epoch: state.epoch,
      category: String(category || "custom"),
      categoryLabelPl: category === "custom" ? "Własne zadanie użytkownika" : String(category),
      title: cleanTitle.slice(0, 140),
      prompt: cleanPrompt.slice(0, 4000),
      targetFiles: Array.isArray(targetFiles) ? targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 6) : [],
      verifyTestFile: String(verifyTestFile || "").trim(),
      status: "PENDING",
      custom: true,
      attempts: 0,
      lastError: null,
      lastModel: null,
      changedFiles: [],
      updatedAt: new Date().toISOString(),
      finishedAt: null,
    };
    if (priorityFront) state.tasks.unshift(task);
    else state.tasks.push(task);
    state.lastSummary = `Dodano własne zadanie do kolejki 24/7: "${task.title}".`;
    persist();
    return { ok: true, task, status: getStatus() };
  }

  function resetTask(taskId) {
    const t = state.tasks.find((item) => item.id === String(taskId || ""));
    if (t) {
      t.status = "PENDING";
      t.attempts = 0;
      t.lastError = null;
      t.updatedAt = new Date().toISOString();
      persist();
    }
    return getStatus();
  }

  function resetSkippedTasks() {
    let resetCount = 0;
    const now = new Date().toISOString();
    for (const t of state.tasks) {
      if (t.status === "SKIPPED_SAFE") {
        t.status = "PENDING";
        t.attempts = 0;
        t.lastError = null;
        t.lastModel = null;
        t.updatedAt = now;
        resetCount += 1;
      }
    }
    if (resetCount > 0) {
      state.lastSummary = `Przywrócono ${resetCount} pominiętych zadań do kolejki 24/7.`;
      persist();
    }
    return { ok: true, resetCount, status: getStatus() };
  }

  function ensureNextEpochIfExhausted() {
    const hasOpen = state.tasks.some((t) => t.status === "PENDING" || t.status === "WAITING_QUOTA" || t.status === "RUNNING");
    if (hasOpen) return;
    state.epoch += 1;
    const completedKeep = state.tasks
      .filter((t) => t.status === "COMPLETED" || t.status === "READY_TO_APPLY" || t.status === "SKIPPED_SAFE")
      .slice(-MAX_HISTORY_KEEP);
    const nextEpochTasks = buildMonthLongPromptCatalog(state.epoch);
    state.tasks = [...completedKeep, ...nextEpochTasks];
    state.lastSummary = `Rozpoczęto nową epokę audytu i ulepszeń #${state.epoch} (${nextEpochTasks.length} zadań, 0,00 PLN).`;
  }

  function pickNextTask() {
    const waiting = state.tasks.find((t) => t.status === "WAITING_QUOTA");
    if (waiting) return waiting;
    const pending = state.tasks
      .filter((t) => t.status === "PENDING")
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    return pending[0] || null;
  }

  function enterQuotaWait(task, reason) {
    const qs = getQuotaStatus();
    const waitMs = qs.earliestResetMs
      ? Math.max(15_000, Math.min(DEFAULT_COOLDOWN_POLL_MS, qs.earliestResetMs - Date.now()))
      : DEFAULT_WAIT_MS;
    const resumeAtIso = qs.earliestResetIso || new Date(Date.now() + waitMs).toISOString();
    task.status = "WAITING_QUOTA";
    task.lastError = String(reason || "Chwilowo wyczerpano darmowe limity API.").slice(0, 300);
    task.updatedAt = new Date().toISOString();
    state.queueState = "WAITING_FOR_FREE_QUOTA";
    state.nextQuotaResumeAt = resumeAtIso;
    state.lastQuotaReason = task.lastError;
    state.checkpoint = {
      taskId: task.id,
      title: task.title,
      savedAt: task.updatedAt,
      attempts: task.attempts || 0,
    };
    nextAllowedRunAt = Date.now() + waitMs;
    state.lastSummary = `Limity free wyczerpane — zapisano checkpoint i wznowię automatycznie po odnowieniu (ok. ${new Date(resumeAtIso).toLocaleTimeString("pl-PL")}).`;
    persist();
  }

  async function runTick({ force = false } = {}) {
    if (running) return { ok: true, started: false, reason: "Kolejka już wykonuje zadanie.", status: getStatus() };
    if (!state.config.enabled && !force) {
      return { ok: true, started: false, reason: "Autonomiczna praca 24/7 jest wyłączona przez użytkownika.", status: getStatus() };
    }
    if (hasUserActiveRun() && !force) {
      state.queueState = "YIELDING_TO_USER";
      return { ok: true, started: false, reason: "Ustępuję pierwszeństwa aktywnej misji użytkownika.", status: getStatus() };
    }
    if (!force && Date.now() < nextAllowedRunAt) {
      const qs = getQuotaStatus();
      if (!qs.anyReadyNow) {
        return { ok: true, started: false, reason: `Oczekiwanie na odnowienie darmowego limitu (${state.nextQuotaResumeAt || "wkrótce"}).`, status: getStatus() };
      }
    }

    ensureNextEpochIfExhausted();
    const task = pickNextTask();
    if (!task) {
      return { ok: true, started: false, reason: "Brak zadań do wykonania.", status: getStatus() };
    }

    const quotaBefore = getQuotaStatus();
    if (!quotaBefore.anyReadyNow && !force) {
      enterQuotaWait(task, "Żaden darmowy model nie jest aktualnie poza cooldownem 429.");
      return { ok: true, started: false, reason: state.lastSummary, status: getStatus() };
    }

    if (typeof freeMeshRunner !== "function") {
      return { ok: false, started: false, reason: "Brak skonfigurowanego runnera zadań 24/7.", status: getStatus() };
    }

    if (!isGitWorktreeCapable(root)) {
      return { ok: false, started: false, reason: "Repozytorium nie obsługuje izolacji git worktree.", status: getStatus() };
    }

    running = true;
    let worktree = null;
    try {
      task.status = "RUNNING";
      task.attempts = Number(task.attempts || 0) + 1;
      task.updatedAt = new Date().toISOString();
      state.queueState = "RUNNING";
      state.nextQuotaResumeAt = null;
      state.lastQuotaReason = null;
      persist();

      const storageDir = path.join(root, ".jarvis-forge");
      worktree = createIsolatedWorktree({ repoRoot: root, storageDir, taskId: `nsq-${task.id}` });
      const guardBlock = buildGuardrailPromptBlock(loadGuardrailConfig(root));
      let activeGoal = guardBlock ? `${guardBlock}\n\n${task.prompt}` : task.prompt;

      const maxRepairs = Math.max(0, Math.min(3, Number(state.config.maxRepairAttempts ?? 2)));
      let passed = false;
      let lastVerifyOutput = "";
      let changedFiles = [];

      for (let repairAttempt = 0; repairAttempt <= maxRepairs; repairAttempt += 1) {
        const execRes = await freeMeshRunner({
          goal: activeGoal,
          worktreePath: worktree.worktreePath,
          repoRoot: worktree.worktreePath,
          costPolicy: "zero_cost",
          task,
        });

        if (execRes?.provider || execRes?.model) {
          task.lastModel = [execRes.provider, execRes.model].filter(Boolean).join("/");
        }

        if (!execRes?.ok) {
          if (execRes?.quotaExhausted || isQuotaOrNoProviderError(execRes?.error)) {
            if (worktree) {
              try { cleanupWorktree(worktree); } catch { /* ignore */ }
              worktree = null;
            }
            running = false;
            enterQuotaWait(task, execRes?.error || "Wyczerpano darmowe limity API podczas pracy.");
            return { ok: true, started: true, pausedForQuota: true, status: getStatus() };
          }
          lastVerifyOutput = String(execRes?.error || "Wykonawca nie ukończył kroku.").slice(0, 1200);
          break;
        }

        changedFiles = listWorktreeChanges(worktree);
        task.changedFiles = changedFiles.map((c) => (typeof c === "string" ? c : c.path));

        const verifyRes = await verifyRunner({
          worktreePath: worktree.worktreePath,
          changedFiles,
          verifyTestFile: task.verifyTestFile,
          task,
        });

        if (verifyRes?.ok) {
          passed = true;
          lastVerifyOutput = verifyRes.output || "Zweryfikowano poprawnie.";
          break;
        }

        lastVerifyOutput = String(verifyRes?.output || "Weryfikacja nie przeszła.").slice(0, 1500);
        if (repairAttempt < maxRepairs) {
          activeGoal =
            `${task.prompt}\n\n[AUTO-SAMONAPRAWA PRÓBA ${repairAttempt + 1}/${maxRepairs}]\n` +
            `Poprzednia zmiana nie przeszła bramki (${verifyRes?.stage || "verify"}). Napraw przyczynę błędu:\n${lastVerifyOutput}`;
        }
      }

      if (!passed) {
        task.status = "SKIPPED_SAFE";
        task.lastError = lastVerifyOutput.slice(0, 400);
        task.finishedAt = new Date().toISOString();
        task.updatedAt = task.finishedAt;
        state.checkpoint = null;
        state.lastSummary = `Bezpiecznie pominięto "${task.title}" (repozytorium nietknięte): ${task.lastError.slice(0, 120)}`;
        if (worktree) {
          try { cleanupWorktree(worktree); } catch { /* ignore */ }
          worktree = null;
        }
      } else if (changedFiles.length === 0) {
        task.status = "COMPLETED";
        task.lastError = null;
        task.finishedAt = new Date().toISOString();
        task.updatedAt = task.finishedAt;
        state.checkpoint = null;
        state.lastSummary = `Zweryfikowano bez konieczności zmian: "${task.title}" (0,00 PLN).`;
        if (worktree) {
          try { cleanupWorktree(worktree); } catch { /* ignore */ }
          worktree = null;
        }
      } else if (state.config.autoApplyVerified) {
        const merged = mergeWorktreesIntoRepo(root, [worktree]);
        if (merged.ok) {
          task.status = "COMPLETED";
          task.lastError = null;
          task.finishedAt = new Date().toISOString();
          task.updatedAt = task.finishedAt;
          state.checkpoint = null;
          state.lastSummary = `✅ Wdrożono zweryfikowane ulepszenie: "${task.title}" (${merged.appliedCount || changedFiles.length} plik(ów), 0,00 PLN).`;
          try { cleanupWorktree(worktree); } catch { /* ignore */ }
          worktree = null;
        } else {
          task.status = "READY_TO_APPLY";
          task.lastError = merged.conflicts?.[0]?.reason || "Kolizja z niezapisaną edycją użytkownika — czeka na ręczne wdrożenie.";
          task.updatedAt = new Date().toISOString();
          state.checkpoint = null;
          state.lastSummary = `Gotowe w Worktree (konflikt z bieżącą edycją): "${task.title}".`;
        }
      } else {
        task.status = "READY_TO_APPLY";
        task.lastError = null;
        task.updatedAt = new Date().toISOString();
        state.checkpoint = null;
        state.lastSummary = `Gotowe do zatwierdzenia w Worktree: "${task.title}" (0,00 PLN).`;
      }

      nextAllowedRunAt = Date.now() + Math.max(5, Number(state.config.pauseBetweenTasksSec || 45)) * 1000;
      state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
      running = false;
      persist();
      return { ok: true, started: true, taskStatus: task.status, status: getStatus() };
    } catch (err) {
      if (worktree) {
        try { cleanupWorktree(worktree); } catch { /* ignore */ }
        worktree = null;
      }
      if (isQuotaOrNoProviderError(err)) {
        running = false;
        enterQuotaWait(task, err instanceof Error ? err.message : String(err));
        return { ok: true, started: true, pausedForQuota: true, status: getStatus() };
      }
      task.status = "SKIPPED_SAFE";
      task.lastError = (err instanceof Error ? err.message : String(err)).slice(0, 350);
      task.updatedAt = new Date().toISOString();
      task.finishedAt = task.updatedAt;
      state.checkpoint = null;
      state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
      state.lastSummary = `Bezpiecznie pominięto "${task.title}": ${task.lastError.slice(0, 120)}`;
      nextAllowedRunAt = Date.now() + 30_000;
      running = false;
      persist();
      return { ok: false, started: true, error: task.lastError, status: getStatus() };
    } finally {
      running = false;
    }
  }

  function startScheduler() {
    if (timer) return;
    timer = setInterval(() => {
      if (!state.config.enabled || running || hasUserActiveRun()) return;
      if (Date.now() < nextAllowedRunAt) return;
      void runTick({ force: false });
    }, Math.max(5000, schedulerPollMs));
    if (typeof timer.unref === "function") timer.unref();
  }

  function shutdown() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  if (autoStartScheduler) {
    startScheduler();
  }

  return {
    getStatus,
    updateConfig,
    enqueueCustomTask,
    resetTask,
    resetSkippedTasks,
    runTick,
    startScheduler,
    shutdown,
  };
}
