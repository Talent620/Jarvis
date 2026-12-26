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
import { atomicWriteFile, redactDeep, sanitizeChildEnv, touchesImmutableSecurityPath } from "./security.mjs";
import {
  cleanupWorktree,
  createIsolatedWorktree,
  isGitWorktreeCapable,
  listWorktreeChanges,
  mergeWorktreesIntoRepo,
} from "./worktree.mjs";
import { buildGuardrailPromptBlock, loadGuardrailConfig, validateWorktreeSafety } from "./guardrail-prompts.mjs";
import { diagnoseFailureForRetry, runSupervisorReviewCycle } from "./supervisor-critic.mjs";
import {
  checkBaselineTestHealth,
  healRepoAndWorktrees,
  resolveFastLocalBin,
} from "./self-heal-watchdog.mjs";
import {
  analyzeModulePurposeAndFit,
  createLiveJarvisBundleSyncer,
  validateArchitecturalHarmony,
} from "./architecture-harmony.mjs";
import { createProjectsLedger } from "./projects-ledger.mjs";
import { createWeakPointsEvolutionEngine } from "./weak-points-evolution.mjs";
import { readResourceGuardSnapshot } from "./beacon.mjs";
import {
  TASK_CATEGORIES,
  TASK_TIERS,
  buildCompactAgentBrief,
  classifyTaskTier,
  cleanDisplayTitle,
  getCategoryLabelPl,
  isProtectedTargetFile,
  normalizeTaskCategory,
  writeQueueSnapshotFile,
} from "./task-board.mjs";

const STATE_REL_PATH = path.join(".jarvis-forge", "nonstop-queue.json");
const CATALOG_SCHEMA_VERSION = "2.3.0";
const MAX_HISTORY_KEEP = 60;
const DEFAULT_COOLDOWN_POLL_MS = 2 * 60_000;
const DEFAULT_WAIT_MS = 60_000;
const DEFAULT_FAST_PAUSE_SEC = 12;
const DEFAULT_THROTTLED_PAUSE_SEC = 55;
const RUNNER_CIRCUIT_BREAKER_MS = 220_000;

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
    targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
    verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
    items: [
      ["Synonimy sprawdzania godziny i daty", "Sprawdź obsługę potocznych polskich pytań o godzinę i datę (np. 'która jest', 'jaki mamy dziś dzień') i dodaj test regresyjny bez usuwania istniejących wzorców."],
      ["Literówki STT w nazwach modułów", "Dopisz test weryfikujący obsługę częstych literówek STT przy otwieraniu modułów (np. 'otwóż zadania', 'menedzer okien') zgodnie z ES2019."],
      ["Komendy wyciszania i pauzy głosu", "Zweryfikuj rozpoznawanie krótkich poleceń zatrzymania głosu ('cicho', 'przestań mówić', 'pauza') i dodaj przypadki testowe."],
      ["Polskie pytania o pogodę i system", "Uzupełnij bezpieczne przypadki testowe dla lokalnych zapytań o status komputera, RAM i dysk."],
      ["Naturalne zaprzeczenia w komendach", "Dodaj testy sprawdzające, że zdania z przeczeniem ('nie otwieraj', 'anuluj', 'nie uruchamiaj') nie wyzwalają przypadkowych akcji."],
      ["Skróty polskie bez ogonków", "Sprawdź dopasowania bez polskich znaków diakrytycznych ('wlacz', 'wylacz', 'status', 'pokaz') i dodaj testy."],
      ["Obsługa liczb słownych", "Dopisz test jednostkowy lub lekki helper sprawdzający brak błędów dla mieszanych liczb i słów w komendach głosowych."],
      ["Komendy kolejki darmowych ulepszeń", "Zweryfikuj wszystkie warianty włączania/wyłączania/statusu autonomicznej kolejki 24/7 i dopisz przypadki testowe."],
      ["Komendy trybu incognito i prywatności", "Sprawdź poprawność rozpoznawania włączania/wyłączania trybu incognito i dopisz testy regresyjne."],
      ["Normalizacja wielokrotnych spacji i interpunkcji", "Zweryfikuj czyszczenie nadmiarowych znaków interpunkcyjnych z transkrypcji Whisper i dopisz test."],
      ["Ochrona przed pustym wejściem STT", "Sprawdź zachowanie parsera dla pustego ciągu, samych spacji i znaków specjalnych — zero wyjątków."],
      ["Zgodność ES2019 parsera głosowego", "Przetestuj, że wyrażenia regularne w localToolCommands.ts nie używają lookbehind ani \\p{...}."],
      ["Synonimy otwierania ustawień i Forge", "Zweryfikuj i przetestuj polskie warianty głosowego otwierania Ustawień oraz okna JARVIS Forge."],
      ["Komendy głośności i wyciszenia", "Dodaj przypadki testowe dla poleceń podgłośnienia, ściszenia i wyciszenia bez ryzyka błędnego dopasowania."],
      ["Komendy sprawdzania baterii i sieci", "Sprawdź potoczne pytania o internet/Wi-Fi oraz zasoby komputera i dopisz testy regresyjne."],
      ["Ochrona przed długim monologiem w parserze", "Upewnij się, że 300-znakowy tekst konwersacyjny zwraca null zamiast fałszywej komendy."],
      ["Mieszane komendy polsko-angielskie", "Zweryfikuj frazy typu 'otwórz Forge', 'pokaż diff', 'uruchom status' i dodaj test."],
      ["Komendy powtórzenia ostatniej odpowiedzi", "Sprawdź rozpoznawanie próśb o powtórzenie komunikatu głosowego i dopisz test."],
      ["Synonimy uruchamiania rozmowy na żywo", "Dopisz test bezpiecznych wariantów głosowego startu i zatrzymania trybu Live."],
      ["Komendy pomocy i listy możliwości", "Sprawdź, że pytania o to co potrafi JARVIS nie odpalają przypadkowych narzędzi systemowych."],
    ],
  },
  {
    id: "error_doctor_self_heal",
    labelPl: "Diagnostyka błędów i samonaprawa (ErrorDoctor)",
    targetFiles: ["src/lib/errorDoctor.ts", "tests/autoSetupAndReadiness.test.ts"],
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
      ["Brak wycieków kluczy w diagnozach", "Dopisz test sprawdzający, że diagnoseError nigdy nie oddaje surowego klucza API w treści podpowiedzi."],
      ["Diagnoza HTTP 410 wycofany endpoint", "Dodaj czytelne polskie zalecenie aktualizacji modelu dla błędów HTTP 410 Gone."],
      ["Diagnoza błędu CORS / loopback", "Sprawdź podpowiedź dla odrzuconych żądań między procesami lokalnymi 127.0.0.1."],
      ["Diagnoza braku miejsca na dysku ENOSPC", "Dodaj lub przetestuj komunikat o czyszczeniu pamięci podręcznej i ochronie dysku."],
      ["Diagnoza błędu uprawnień pliku EACCES", "Sprawdź podpowiedź dotyczącą uprawnień 0600 dla ~/.config/jarvis/.env i lokalnych katalogów."],
      ["Diagnoza błędu SIGILL / brak AVX2", "Zweryfikuj czytelną wskazówkę fallbacku dla starszych procesorów bez AVX2."],
      ["Diagnoza blokady .git/index.lock", "Dodaj jasne wyjaśnienie po polsku jak bezpiecznie odczekać lub sprawdzić aktywny proces Git."],
      ["Diagnoza rozłączenia zestawu Bluetooth/Jabra", "Przetestuj sugestię sprawdzenia PipeWire i urządzenia wejściowego audio."],
      ["Diagnoza ogólnego nieznanego błędu", "Zweryfikuj, że losowy tekst błędu zawsze zwraca niepustą, bezpieczną i zrozumiałą polską diagnozę."],
    ],
  },
  {
    id: "security_redaction",
    labelPl: "Bezpieczeństwo, maskowanie sekretów i CaMeL",
    targetFiles: ["forge/security.mjs", "tests/jarvisForgePhase2Hardening.test.ts"],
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
      ["Test maskowania kluczy OpenRouter sk-or-", "Przetestuj wycinanie kluczy OpenRouter w logach JSON i tekście błędu."],
      ["Test maskowania kluczy Groq gsk_", "Przetestuj wycinanie kluczy Groq w redactDeep i wynikach walidatora."],
      ["Test maskowania kluczy xAI xai- i Cerebras csk-", "Upewnij się, że oba prefiksy są konsekwentnie zastępowane przez [REDACTED]."],
      ["Test bezpiecznego porównania safeEqual", "Zweryfikuj różne długości ciągów oraz puste wartości w safeEqual bez wyjątków."],
      ["Test ochrony atomicWriteFile przed zapisem częściowym", "Przetestuj poprawność atomowej podmiany pliku docelowego i uprawnień 0600."],
      ["Test maskowania parametrów URL token/key", "Sprawdź, czy query stringi typu ?api_key=... lub ?token=... są czyszczone w logach."],
      ["Test braku wycieku w polach tablicowych", "Przetestuj tablicę mieszaną [string, object, null, number] w redactDeep()."],
      ["Test blokady symbolicznych linków poza repo", "Sprawdź odrzucanie niebezpiecznych ścieżek wychodzących poza katalog główny."],
    ],
  },
  {
    id: "live_dialogue_cinema_duplex",
    labelPl: "Rozmowa na żywo Cinema-Duplex i wymowa TTS",
    targetFiles: ["src/lib/liveConversationIntelligence.ts", "tests/modalFirstAlwaysReadyBenchmark.test.ts"],
    verifyTestFile: "tests/modalFirstAlwaysReadyBenchmark.test.ts",
    items: [
      ["Rozróżnienie backchannel 'mhm/ok' od barge-in", "Zweryfikuj lub dopisz test potwierdzający, że krótkie przytaknięcie nie przerywa wypowiedzi."],
      ["Twarde przerwanie 'stop/czekaj/cofnij'", "Przetestuj natychmiastowe oznaczenie komend przerwania wypowiedzi."],
      ["Dynamiczne okno ciszy Semantic EOT", "Dodaj przypadek testowy dla niedokończonego zdania kończącego się spójnikiem ('bo', 'ale', 'że')."],
      ["Tryb Reżysera Dialogu w sytuacjach awaryjnych", "Zweryfikuj zwięzły styl triage i zerowy budżet humoru podczas błędów systemowych."],
      ["Styl partnerski w nocnej burzy mózgów", "Dopisz test weryfikujący naturalny polski ton bez wazeliny i schematycznych otwieraczy."],
      ["Polska wymowa jednostek SI w TTS", "Sprawdź i przetestuj czytelne kształtowanie skrótów ms, GB, MHz, PLN dla syntezy mowy."],
      ["Polska wymowa adresów IPv4 i portów", "Zweryfikuj czytelne przygotowanie tekstów typu 127.0.0.1:3220 do odczytu głosowego."],
      ["Bezpieczne przycinanie długich odpowiedzi głosowych", "Przetestuj, że długie bloki kodu nie są literowane znak po znaku przez TTS."],
      ["Ochrona przed pustym tekstem po czyszczeniu markdown", "Upewnij się, że sam blok markdown nie zwraca błędnego tekstu dla audio."],
      ["Spoken-Only Commit przy przerwaniu tury", "Dopisz test zachowujący rozdział wypowiedzianej części od niewypowiedzianego ogona."],
      ["Komenda głosowa zlecenia zadania w Forge", "Zweryfikuj wykrywanie intencji kodowania i delegowania do JARVIS Forge."],
      ["Komenda głosowa sprawdzenia statusu kolejki 24/7", "Dopisz przypadek testowy naturalnego pytania o postęp nocnych ulepszeń."],
      ["Brak powtórzeń 'Świetne pytanie' i szablonów", "Zweryfikuj filtry usuwające sztuczne korporacyjne otwieracze z wypowiedzi głosowej."],
      ["Odporność na mieszane akronimy techniczne", "Sprawdź kształtowanie skrótów API, CLI, GPU, CPU, RAM w mowie polskiej."],
      ["Poprawne zachowanie przy pytaniu tak/nie", "Przetestuj krótką, konkretną odpowiedź zamiast listy wielu opcji."],
      ["Kolejkowanie zmiany modelu na granicy tury", "Dopisz test weryfikujący brak mutacji stanu tury w trakcie aktywnej odpowiedzi."],
      ["Wykrywanie trybu incognito w rozmowie na żywo", "Zweryfikuj, że tryb prywatny nie zostawia niepożądanego kontekstu w podsumowaniach."],
      ["Reakcja na zmianę tematu bez zawieszenia kontekstu", "Sprawdź czyste przejście między pytaniem o system a luźną rozmową."],
      ["Normalizacja wielokrotnych wykrzykników dla TTS", "Zweryfikuj usunięcie nadmiernej interpunkcji psującej intonację syntezatora."],
      ["Spójność budżetu prędkości w ścieżce głosowej", "Dopisz test potwierdzający preferencję szybkich modeli w trybie FAST_VOICE."],
    ],
  },
  {
    id: "forge_model_router_catalog",
    labelPl: "Router złożoności i przewodnik modeli Forge",
    targetFiles: ["forge/model-catalog-router.mjs", "tests/jarvisForgeModelRouterVoiceAndKnowledge.test.ts"],
    verifyTestFile: "tests/jarvisForgeModelRouterVoiceAndKnowledge.test.ts",
    items: [
      ["Klasyfikacja prostego zadania CSS/literówki", "Przetestuj dobór szybkiego modelu 0,00 PLN dla prostych poprawek o niskiej złożoności."],
      ["Klasyfikacja złożonej refaktoryzacji architektury", "Zweryfikuj wyższy wynik trudności i trafne uzasadnienie wyboru mocniejszego modelu."],
      ["Klasyfikacja zadania code review / audytu", "Dopisz test preferencji niezależnego recenzenta przy prośbach o recenzję zmian."],
      ["Wymuszenie 0,00 PLN przy preferZeroCost=true", "Przetestuj, że router nigdy nie rekomenduje płatnego API w trybie darmowym."],
      ["Kompletność polskich opisów katalogu modeli", "Zweryfikuj, że każdy model posiada niepuste bestForPl, avoidWhenPl i costBadge."],
      ["Klasyfikacja zadania naprawy testu Vitest", "Dopisz test weryfikujący intencję debug/fix dla komunikatów błędów z testów."],
      ["Klasyfikacja zadania bezpieczeństwa/audytu sekretów", "Zweryfikuj odpowiednią etykietę typu i trudności dla zadań z obszaru security."],
      ["Odporność routera na puste i jednosłowne cele", "Przetestuj brak wyjątków dla pustego promptu lub pojedynczego słowa."],
      ["Stabilność wyniku punktowego 0–100", "Sprawdź, że wynik złożoności zawsze mieści się w przedziale 0..100 (bez NaN)."],
      ["Klasyfikacja zadania UI/UX i dostępności", "Dopisz test dla próśb dotyczących interfejsu, CSS i etykiet ARIA."],
      ["Uwzględnienie nieobecnych kluczy w rekomendacji", "Przetestuj czytelne uzasadnienie wyboru w przypadku ograniczonej puli dostawców."],
      ["Spójność identyfikatorów engine w katalogu", "Sprawdź, że każdy wpis katalogu odwołuje się do istniejącego silnika Forge."],
      ["Klasyfikacja zadań dokumentacji i opisów PL", "Dopisz test sprawdzający rozsądny dobór lekkiego modelu do aktualizacji opisów."],
      ["Odporność na bardzo długi opis misji (5000 znaków)", "Zweryfikuj szybkie działanie i poprawny zakres wyniku dla dużego promptu."],
      ["Rozpoznawanie prośby o porównanie w Arenie", "Przetestuj rekomendację trybu Arena przy pytaniu o porównanie 2–3 modeli."],
      ["Brak odwołań do wycofanego GitHub Models", "Potwierdź brak nieaktualnych modeli wycofanych w lipcu 2026 r."],
      ["Poprawność opisu NVIDIA Nemotron 3 Ultra", "Zweryfikuj obecność opisu mocnego darmowego architekta 550B w katalogu."],
      ["Poprawność etykiety szybkości każdego profilu", "Sprawdź niepuste pole speedLabelPl i spójny format oznaczeń czasu."],
      ["Rozróżnienie zadań backendowych Node/.mjs i frontendowych .tsx", "Dopisz test weryfikujący brak błędów dla mieszanych ścieżek plików."],
      ["Deterministyczność routera przy powtórnym wywołaniu", "Zweryfikuj identyczną rekomendację dla tego samego wejścia."],
    ],
  },
  {
    id: "offline_engineering_knowledge",
    labelPl: "Inżynierska baza wiedzy offline (0 tokenów)",
    targetFiles: ["forge/coding-knowledge.mjs", "tests/forgeKnowledgePackChecks.test.ts"],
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
      ["Playbook debugowania ESM vs CJS w Electronie", "Sprawdź obecność zasad granicy app.asar vs extraResources w wiedzy offline."],
      ["Playbook bezpiecznych migracji JSON i kopii .bak", "Dopisz lub zweryfikuj wskazówki atomowego zapisu stanu aplikacji."],
      ["Playbook diagnostyki testów Vitest (--maxWorkers=1)", "Sprawdź obecność zaleceń wydajnościowych dla 4C CPU / 8 GB RAM."],
      ["Playbook szybkiej analizy CSS Zero-Blur", "Zweryfikuj wskazówki unikania oklab, oklch i :has( w kompatybilnym UI."],
      ["Playbook ochrony sekretów w podprocesach", "Sprawdź obecność wzorca sanitizeChildEnv i białej listy zmiennych."],
      ["Playbook wzorców SWE-bench (minimalny diff)", "Zweryfikuj zasady lokalnych, chirurgicznych edycji i niezależnej weryfikacji."],
      ["Playbook pracy z narzędziami Linux (wmctrl, xdotool)", "Sprawdź poprawność bezpiecznych przykładów diagnostyki okien X11."],
      ["Playbook elektroniki i diagnostyki UART/I2C", "Sprawdź brak błędów przy wyszukiwaniu tematów sprzętowych i osadzonych."],
    ],
  },
  {
    id: "ui_a11y_polish",
    labelPl: "Dostępność UI, polszczyzna i ergonomia Forge",
    targetFiles: ["src/components/forge/ForgeEvolutionCenter.tsx", "tests/jarvisForgeSovereignWorkbench.test.ts"],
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
      ["Kontrast opisów pomocniczych w motywie Matrix", "Sprawdź spójność tokenów kolorów dla tekstów wtórnych i etykiet statusu."],
      ["Czytelność paska postępu kolejki 24/7", "Zweryfikuj atrybuty role=progressbar oraz aria-valuenow/aria-valuemax."],
      ["Obsługa długich nazw modeli bez rozpychania kart", "Przetestuj łamanie słów i overflow-wrap w siatce dostawców AI."],
      ["Spójność ikon lucide z aria-hidden=true", "Upewnij się, że ikony dekoracyjne nie zaśmiecają czytników ekranu."],
      ["Opis roli każdego silnika w tooltipie", "Zweryfikuj obecność zrozumiałych opisów kosztu i trybu pracy przy kartach silników."],
      ["Bezpieczny brak niebezpiecznego HTML w Forge UI", "Sprawdź brak użycia dangerouslySetInnerHTML w src/components/forge/."],
      ["Poprawne etykiety pól formularza Ollama", "Zweryfikuj atrybuty aria-label i placeholder w panelu własnych modeli."],
      ["Spójność odznak statusu OK/WARN/DANGER", "Sprawdź, że żaden status błędu nie używa mylącej zielonej odznaki."],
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
      ["Detektor kodu wypisanego bez narzędzia", "Sprawdź rozpoznawanie bloku kodu TypeScript bez użycia edit_file/write_file."],
      ["Test bezpiecznego parsowania JSON z escape", "Przetestuj obsługę niedozwolonego escape pojedynczego cudzysłowu wewnątrz stringów JSON."],
      ["Test filtrowania plików chronionych", "Sprawdź, że walidator worktree chroni pliki .env, android gradle i lockfile."],
      ["Test walidatora worktree dla ES2019", "Zweryfikuj wykrywanie (?<=...), \\p{L}, .replaceAll() i .at() w symulowanym diffie."],
      ["Test walidatora worktree dla CSS Zero-Blur", "Zweryfikuj wykrywanie backdrop-filter: blur i in oklch w symulowanym CSS."],
      ["Test walidatora worktree dla wycieków", "Zweryfikuj blokadę statusu READY_TO_APPLY po wykryciu fałszywego tokenu nvapi-."],
      ["Test priorytetyzacji modeli Ollama wg RAM", "Przetestuj pickBestLocalOllamaModel na CPU 8 GB (unikanie 32B/70B)."],
      ["Test spójności katalogu modeli Forge", "Zweryfikuj, że każdy model w katalogu ma niepuste polskie opisy bestForPl i avoidWhenPl."],
      ["Test parsera XML z cudzysłowami pojedynczymi", "Sprawdź bezpieczną obsługę wariantów atrybutów w odpowiedziach mniejszych modeli."],
      ["Test wykrywania pustego diffa po edycji", "Przetestuj ścieżkę no-op, gdy model zapisał identyczną zawartość pliku."],
      ["Test limitu rozmiaru pliku czytanego przez ACI", "Zweryfikuj ochronę RAM przy bardzo dużym pliku tekstowym."],
      ["Test find_symbols na pustym katalogu", "Sprawdź poprawną pustą tablicę bez wyjątku."],
      ["Test batch_read_files dla nieistniejących ścieżek", "Zweryfikuj jawne oznaczenie brakującego pliku bez przerywania reszty paczki."],
      ["Test detekcji komentarzy markdown wokół JSON", "Przetestuj wyłuskanie JSON z ogrodzenia json code block."],
      ["Test unikania pętli identycznych wywołań narzędzi", "Zweryfikuj ochronę przed powtarzaniem identycznego kroku w kółko."],
      ["Test normalizacji zakończeń linii CRLF/LF", "Sprawdź spójną pracę dopasowań edycji na różnych końcach linii."],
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
      ["Test zapytań z operatorami logicznymi FTS5", "Zweryfikuj bezpieczną neutralizację samotnych słów AND/OR/NOT."],
      ["Test myślników i kropek w nazwach plików", "Przetestuj wyszukiwanie nazw typu forge-server.mjs lub local_tool."],
      ["Test odporności na znaki Unicode emoji", "Sprawdź, że wyszukiwanie i przycinanie nie rozbijają par surogatów."],
      ["Test wielokrotnych białych znaków i tabulatorów", "Zweryfikuj czyste zwijanie separatorów przed porównaniem."],
      ["Test zachowania kolejności słów kluczowych", "Sprawdź stabilność wyników dla przestawionej kolejności słów."],
      ["Test wyszukiwania prefiksowego polskich rdzeni", "Dopisz przypadki dla odmian typu 'ustawienia/ustawień'."],
      ["Test limitu maksymalnej liczby wyników", "Zweryfikuj respektowanie parametru limit dla dużych kolekcji."],
      ["Test braku mutacji tablicy wejściowej", "Sprawdź, że sortowanie i filtrowanie nie zmieniają oryginalnej listy."],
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
      ["Ochrona przed wstrzyknięciem flagi -- do poleceń", "Sprawdź stosowanie separatora '--' w wywołaniach narzędzi systemowych."],
      ["Walidacja ścieżki otwieranego folderu", "Zweryfikuj odrzucanie ścieżek z bajtami zerowymi \\0."],
      ["Kontrola limitu równoczesnych podprocesów", "Sprawdź bezpieczne kolejkowanie ciężkich operacji na 4-rdzeniowym CPU."],
      ["Bezpieczny odczyt zmiennej DISPLAY", "Przetestuj obsługę domyślnego :0 oraz brak wyjątku przy pustej zmiennej."],
      ["Poprawność filtra prywatnych okien (bank/hasła)", "Sprawdź ochronę wrażliwych tytułów okien przed kontekstem ekranowym."],
      ["Normalizacja rozdzielczości dla różnych ekranów", "Zweryfikuj obsługę 1366x768, 1600x900 i 1920x1080 bez wartości ujemnych."],
      ["Odporność skrótu klawiszowego na brak okna docelowego", "Sprawdź czytelny komunikat błędu zamiast ciszy."],
      ["Poprawność wskaźników zużycia RAM w raportach", "Przetestuj formatowanie bajtów na GB bez NaN i wartości ujemnych."],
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
      ["Zejście z 503 high demand na model zapasowy", "Przetestuj próbę modelu z fallbackModels wewnątrz tego samego dostawcy."],
      ["Parsowanie epoki ms OpenRoutera", "Sprawdź poprawne wyliczenie czasu czekania z X-RateLimit-Reset w ms."],
      ["Parsowanie delty Go Groqa (2m59.56s)", "Przetestuj zamianę formatów 1h2m3s i 7.66s na milisekundy."],
      ["Parsowanie czasu Gemini retryDelay", "Zweryfikuj ekstrakcję 'Please retry in 56.49s' z treści błędu JSON."],
      ["Wyliczanie resetu dobowego UTC i PT", "Sprawdź poprawność wykrywania słów kluczowych RPD / per-day."],
      ["Twarda ochrona przed pustą odpowiedzią API", "Zweryfikuj fallback na reasoning_content oraz obsługę pustego JSON."],
      ["Obsługa HTTP 402 BILLING_QUARANTINE", "Sprawdź izolowanie nieopłaconego klucza bez spamowania zapytań."],
      ["Obsługa nagłówka Retry-After w formacie daty HTTP", "Przetestuj parsowanie standardowego ciągu RFC 7231."],
      ["Ochrona przed zbyt długim cooldownem (cap)", "Sprawdź sensowne ograniczenie górnego czasu oczekiwania na ponowienie."],
      ["Czyszczenie cooldownu po podmianie klucza API", "Zweryfikuj reset stanu błędu po wywołaniu setRuntimeKey()."],
      ["Ochrona przed duplikatami kluczy w puli NVIDIA", "Sprawdź deduplikację identycznych wpisów oddzielonych przecinkiem."],
      ["Ochrona przed SSRF w adresie serwera Ollama", "Zweryfikuj odrzucanie podejrzanych zewnętrznych schematów URL."],
      ["Poprawność raportu getQuotaRenewalStatus", "Przetestuj pola anyReadyNow, earliestResetIso i readyProviders."],
      ["Blokada kosztów w polityce prywatności private_client_repo", "Sprawdź dopuszczenie wyłącznie lokalnej Ollamy dla prywatnych repozytoriów."],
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
      ["Test zachowania komentarzy przy aktualizacji .env", "Zweryfikuj bezpieczną edycję pojedynczego klucza bez utraty innych linii."],
      ["Test uprawnień 0600 dla zapisywanego stanu", "Sprawdź poprawność maski uprawnień wrażliwych plików konfiguracyjnych."],
      ["Test bezpiecznego liczenia procentów postępu", "Zweryfikuj zakres 0..100% także przy total = 0."],
      ["Test stabilności deduplikacji tablic", "Sprawdź zachowanie kolejności pierwszego wystąpienia."],
      ["Test przycinania stringów pod limity długości", "Zweryfikuj poprawną obsługę wartości null i undefined."],
      ["Test formatu komunikatu commit chore(forge-24x7)", "Sprawdź czystą sanityzację znaków nowej linii w tytule commita."],
      ["Test odporności na brak pola updatedAt", "Zweryfikuj stabilne sortowanie wpisów historii bez błędów."],
      ["Test zachowania struktury config po aktualizacji patch", "Sprawdź, że costPolicy zawsze pozostaje 'zero_cost'."],
    ],
  },
  {
    id: "system_harmony_bridges",
    labelPl: "Mosty harmonii międzymodułowej JARVIS",
    targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
    verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
    items: [
      ["Parzystość ui_command między parserem a App.tsx", "Zweryfikuj i dopisz test spójności komend UI: każda akcja zwracana jako ui_command musi mieć realną obsługę w src/App.tsx."],
      ["Wyciszenie głosu Live bez echa TTS", "Potwierdź testami, że komendy wyciszania głosu zwracają voice_stop przed filtrami negacji i nie aktywują klawiszy multimediów OS."],
      ["Rozdział nawigacji wewnętrznej od osobnych okien", "Zweryfikuj flagę separate dla otwierania modułów z dopiskiem 'w osobnym oknie' vs zwykłym otwarciem widoku."],
      ["Spójność czystego ASCII po foldBasicPl", "Sprawdź, że żaden wzorzec testujący zmienną f nie zawiera polskich znaków diakrytycznych ani zduplikowanych alternacji."],
      ["Most komend diagnostyki z hardware_health", "Zweryfikuj naturalne polskie pytania o stan komputera, RAM i dysk prowadzące do hardware_health bez fałszywych trafień."],
      ["Ochrona negacji przy zachowaniu stop", "Dopisz test potwierdzający, że przeczenia typu 'nie usuwaj/nie otwieraj/anuluj' zwracają null, a 'zamilcz' wycisza głos."],
      ["Spójność komend Forge w rozmowie głosowej", "Zweryfikuj komendy otwierania okna Forge, sprawdzania statusu kolejki 24/7 i pytania o dobór modelu."],
      ["Most prywatności: tryb incognito i bez cenzury", "Przetestuj brak kolizji między włączaniem/wyłączaniem trybu incognito oraz trybu bez ograniczeń."],
      ["Most pamięci Google Drive i statusu", "Zweryfikuj spójne dopasowanie komend synchronizacji i sprawdzania stanu pamięci w chmurze."],
      ["Most sterowania układem Command Center", "Sprawdź poprawność komend przełączania presetów focus/standard/operator/mission/research/developer."],
      ["Most audio Bluetooth/Jabra i głośności", "Zweryfikuj brak kolizji między regulacją głośności, przełączeniem na Jabra a wyciszeniem głosu JARVIS-a."],
      ["Most Google Colab bez przeglądarki", "Przetestuj warianty łączenia, sprawdzania statusu i rozłączania autonomicznego Google Colab."],
      ["Most dziennika cofania Sovereign Undo", "Zweryfikuj komendy głosowe cofania ostatniej operacji oraz sprawdzania statusu dziennika akcji."],
      ["Most multimediów OS bez konfliktu z głosem", "Potwierdź, że pauza/następny/poprzedni/zatrzymaj odtwarzanie trafiają w desktop_media bez przechwycenia voice_stop."],
      ["Most bezpiecznego kalkulatora 0 ms", "Sprawdź brak kolizji zapytań 'policz 2+2' i 'oblicz 15% z 200' z komendami systemowymi."],
      ["Most wyszukiwania plików lokalnych", "Zweryfikuj bezpieczne dopasowanie listowania pulpitu/pobranych i wyszukiwania plików po nazwie."],
      ["Most Daily Free Improver i kolejki 24/7", "Przetestuj rozdział poleceń dziennego ulepszacza od przełącznika ciągłej kolejki 24/7."],
      ["Most zamka głosowego właściciela", "Zweryfikuj warianty włączania, wyłączania i statusu voice_owner_lock bez duplikatów."],
      ["Most asystowanego logowania i /fix", "Sprawdź brak kolizji polecenia 'zaloguj mnie do...' z komendą '/fix ...' i 'dodaj zadanie:'."],
      ["Most odporności parsera na szum Whisper", "Zweryfikuj odporność na wielokropki, powtórzone znaki zapytania i długie wypowiedzi konwersacyjne."],
    ],
  },
];

export function buildMonthLongPromptCatalog(epoch = 1) {
  const out = [];
  const maxItems = CATEGORY_SPECS.reduce((mx, c) => Math.max(mx, c.items.length), 0);
  let order = 1;
  // Przeplot Round-Robin między wszystkimi kategoriami — Forge równomiernie rozwija cały system
  // zamiast wykonywać 20 zadań z rzędu w jednym pliku.
  for (let i = 0; i < maxItems; i += 1) {
    for (const cat of CATEGORY_SPECS) {
      if (i >= cat.items.length) continue;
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
          `WYMAGANIE WYKONANIA: Wprowadź realną, minimalną zmianę przez edit_file (dodaj brakujący przypadek/usprawnienie w pliku docelowym ORAZ/LUB dopisz nowy test regresyjny it(...) bezpośrednio w pliku testowym ${cat.verifyTestFile}), uruchom npx vitest run --maxWorkers=1 ${cat.verifyTestFile} i po zielonym wyniku wywołaj finish_task.\n` +
          `Zasady: rób minimalny, bezpieczny diff wyłącznie w plikach z listy targetFiles/verifyTestFile (NIE twórz osieroconych nowych plików). ` +
          `NIE modyfikuj android/app/capacitor.build.gradle, android/capacitor.settings.gradle, package-lock.json, electron-builder.json ani plików .env. ` +
          `Zachowaj 100% kompatybilności ES2019 (zero lookbehind, \\p{...}, .replaceAll(), .at()). Zero wycieków sekretów.`,
        targetFiles: [...cat.targetFiles],
        verifyTestFile: cat.verifyTestFile,
        status: "PENDING",
        custom: false,
        attempts: 0,
        lastError: null,
        lastModel: null,
        lastCommitSha: null,
        changedFiles: [],
        harmonyRationale: null,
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
  const catalog = buildMonthLongPromptCatalog(1);
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    config: {
      enabled: true,
      autoApplyVerified: true,
      autoCommitVerified: true,
      pauseBetweenTasksSec: DEFAULT_FAST_PAUSE_SEC,
      maxRepairAttempts: 1,
      costPolicy: "zero_cost",
    },
    epoch: 1,
    queueState: "IDLE",
    nextQuotaResumeAt: null,
    lastQuotaReason: null,
    lastCommitSha: null,
    lastSupervisorReport: null,
    completedSinceSupervisor: 0,
    consecutiveSkipped: 0,
    consecutiveFailures: 0,
    stoppedSafeAt: null,
    stoppedSafeReasonPl: null,
    lastResourceReasonPl: null,
    selfHealStats: { totalHeals: 0, lastHealAt: null, recentHeals: [] },
    lastSummary: `Kolejka ${catalog.length} zadań (0,00 PLN) gotowa do wielodniowej pracy non-stop.`,
    checkpoint: null,
    tasks: catalog,
    updatedAt: new Date().toISOString(),
  };
}

export function loadNonstopQueueState(repoRoot) {
  const fp = stateFilePath(repoRoot);
  try {
    if (!fs.existsSync(fp)) return createDefaultState();
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    const base = createDefaultState();
    const epoch = Math.max(1, Number(raw?.epoch || 1));
    let tasks;
    if (raw?.schemaVersion !== CATALOG_SCHEMA_VERSION) {
      const freshCatalog = buildMonthLongPromptCatalog(epoch);
      const prevById = new Map();
      const customTasks = [];
      for (const old of Array.isArray(raw?.tasks) ? raw.tasks : []) {
        if (!old || !old.id) continue;
        prevById.set(old.id, old);
        if (old.custom === true) {
          customTasks.push({
            ...old,
            status: old.status === "RUNNING" ? "PENDING" : old.status,
          });
        }
      }
      const migrated = freshCatalog.map((fresh) => {
        const prev = prevById.get(fresh.id);
        if (prev && (prev.status === "COMPLETED" || prev.status === "READY_TO_APPLY")) {
          return {
            ...fresh,
            status: prev.status,
            attempts: Number(prev.attempts || 1),
            lastError: prev.lastError || null,
            lastModel: prev.lastModel || null,
            lastCommitSha: prev.lastCommitSha || null,
            changedFiles: Array.isArray(prev.changedFiles) ? prev.changedFiles : [],
            harmonyRationale: prev.harmonyRationale || null,
            updatedAt: prev.updatedAt || null,
            finishedAt: prev.finishedAt || null,
          };
        }
        return fresh;
      });
      tasks = [...customTasks, ...migrated];
    } else {
      tasks = Array.isArray(raw?.tasks) && raw.tasks.length > 0 ? raw.tasks : base.tasks;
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
    }
    return {
      ...base,
      ...raw,
      schemaVersion: CATALOG_SCHEMA_VERSION,
      epoch,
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

function defaultVerifyRunner({ repoRoot, worktreePath, changedFiles, verifyTestFile, task }) {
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

    // Bramka Harmonii Architektonicznej i Anty-Slopu (brak osieroconych plików, zachowanie eksportów,
    // brak duplikatów regex, brak ogonków po foldBasicPl, spójność ui_command z App.tsx).
    const harmony = validateArchitecturalHarmony({
      repoRoot: repoRoot || worktreePath,
      worktreePath,
      changedFiles,
      task,
    });
    if (!harmony.ok) {
      return {
        ok: false,
        stage: "harmony",
        output: harmony.violations.map((v) => `[${v.rule}] ${v.file}: ${v.detail}`).join("\n"),
      };
    }

    const changedPaths = changedFiles
      .filter((f) => f && f.action !== "deleted")
      .map((f) => (typeof f === "string" ? f : f.path));

    const lintTargets = changedPaths
      .filter((p) => /\.(?:ts|tsx|js|jsx|mjs)$/.test(p) && fs.existsSync(path.join(worktreePath, p)));
    if (lintTargets.length > 0) {
      const eslintBin = resolveFastLocalBin(worktreePath, "eslint");
      const eslintRes = await runCommandAsync(eslintBin.cmd, [...eslintBin.prefixArgs, ...lintTargets], worktreePath, 60_000);
      if (!eslintRes.ok) {
        return { ok: false, stage: "eslint", output: eslintRes.output || "ESLint zwrócił błąd." };
      }
    }

    // Kontrakty typów TypeScript na styku między modułami, gdy zmieniono plik w src/
    const touchesSrcTs = changedPaths.some((p) => p.startsWith("src/") && /\.(?:ts|tsx)$/.test(p));
    if (touchesSrcTs && fs.existsSync(path.join(worktreePath, "tsconfig.json"))) {
      const tscBin = resolveFastLocalBin(worktreePath, "tsc");
      const tscRes = await runCommandAsync(tscBin.cmd, [...tscBin.prefixArgs, "-b", "--pretty", "false"], worktreePath, 75_000);
      if (!tscRes.ok) {
        return { ok: false, stage: "tsc", output: tscRes.output || "TypeScript (tsc -b) zwrócił błąd kontraktów typów." };
      }
    }

    if (verifyTestFile && fs.existsSync(path.join(worktreePath, verifyTestFile))) {
      const vitestBin = resolveFastLocalBin(worktreePath, "vitest");
      const vitestRes = await runCommandAsync(
        vitestBin.cmd,
        [...vitestBin.prefixArgs, "run", "--maxWorkers=1", verifyTestFile],
        worktreePath,
        90_000,
      );
      if (!vitestRes.ok) {
        return { ok: false, stage: "vitest", output: vitestRes.output || "Vitest zwrócił błąd." };
      }
    }

    return { ok: true, stage: "verified", output: "ES2019 + Skan sekretów + Harmonia + ESLint + TSC + Vitest PASS" };
  })();
}

async function commitVerifiedFilesAsync(repoRoot, mergedFiles, task) {
  const safePaths = [];
  for (const entry of Array.isArray(mergedFiles) ? mergedFiles : []) {
    const rel = String(typeof entry === "string" ? entry : entry?.path || "")
      .replace(/\\/g, "/")
      .replace(/^\.\//, "");
    if (!rel || isProtectedPath(rel) || safePaths.includes(rel)) continue;
    safePaths.push(rel);
  }
  if (safePaths.length === 0) return { ok: false, reason: "no_safe_paths", sha: null };
  if (touchesImmutableSecurityPath(safePaths)) {
    return { ok: false, reason: "immutable_security_path_requires_human_approval", sha: null };
  }

  const cleanTitle = String(task?.title || task?.id || "ulepszenie")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  const msg = `chore(forge-24x7): ${cleanTitle} [${String(task?.id || "auto")}]`;

  const addRes = await runCommandAsync("git", ["add", "--", ...safePaths], repoRoot, 20_000);
  if (!addRes.ok) {
    return { ok: false, reason: addRes.output || "git add failed", sha: null };
  }
  const commitRes = await runCommandAsync("git", ["commit", "-m", msg, "--", ...safePaths], repoRoot, 25_000);
  if (!commitRes.ok) {
    return { ok: false, reason: commitRes.output || "git commit failed", sha: null };
  }
  const shaRes = await runCommandAsync("git", ["rev-parse", "--short", "HEAD"], repoRoot, 10_000);
  const sha = shaRes.ok ? String(shaRes.output || "").trim().split(/\r?\n/)[0] || null : null;
  return { ok: true, sha, committedPaths: safePaths };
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
  memory = null,
  supervisorRunner = null,
  freeMeshRunner = null,
  verifyRunner = defaultVerifyRunner,
  hasUserActiveRun = () => false,
  autoStartScheduler = false,
  schedulerPollMs = 30_000,
  stallNoSignalMs = 30_000,
  stallAbortMs = 90_000,
  circuitBreakerMs = RUNNER_CIRCUIT_BREAKER_MS,
  maxConsecutiveFailures = 3,
  ramGuardFn = null,
  etaStore = null,
  onEvent = null,
} = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const state = loadNonstopQueueState(root);
  if (!state.selfHealStats) {
    state.selfHealStats = { totalHeals: 0, lastHealAt: null, recentHeals: [] };
  }
  let running = false;
  let supervisorBusy = false;
  let timer = null;
  let nextAllowedRunAt = 0;
  let liveActivity = null;
  let activeWorktreePath = null;
  const jarvisSyncer = createLiveJarvisBundleSyncer({ repoRoot: root });
  const projectsLedger = createProjectsLedger({ repoRoot: root, memory });
  const weakPointsEngine = createWeakPointsEvolutionEngine({ repoRoot: root, memory });

  const recordHealActions = (actions = []) => {
    if (!Array.isArray(actions) || actions.length === 0) return;
    const nowIso = new Date().toISOString();
    state.selfHealStats.totalHeals = Number(state.selfHealStats.totalHeals || 0) + actions.length;
    state.selfHealStats.lastHealAt = nowIso;
    const stamped = actions.map((msg) => ({ at: nowIso, msg: String(msg).slice(0, 220) }));
    state.selfHealStats.recentHeals = [...stamped, ...(state.selfHealStats.recentHeals || [])].slice(0, 12);
  };

  const refreshLiveDiff = async (wtPath) => {
    if (!wtPath) return;
    try {
      const dRes = await runCommandAsync("git", ["diff", "-U2", "--no-color"], wtPath, 8000);
      if (liveActivity && dRes.ok) {
        liveActivity.liveDiffText = String(redactDeep(dRes.output || "").value || "").slice(0, 4800);
      }
    } catch { /* ignore */ }
  };

  const updateLiveActivity = (patch = {}) => {
    if (!liveActivity) return;
    liveActivity = {
      ...liveActivity,
      ...patch,
      elapsedSec: liveActivity.startedAt
        ? Math.max(0, Math.round((Date.now() - Date.parse(liveActivity.startedAt)) / 1000))
        : 0,
    };
  };

  async function runSelfHealNow() {
    const activeSet = new Set();
    if (activeWorktreePath) activeSet.add(activeWorktreePath);
    const healed = healRepoAndWorktrees(root, { activeWorktreePaths: activeSet });
    if (healed.healedActions.length > 0) {
      recordHealActions(healed.healedActions);
    }
    let resetStaleRunning = 0;
    if (!running) {
      for (const t of state.tasks) {
        if (t.status === "RUNNING") {
          t.status = "PENDING";
          t.updatedAt = new Date().toISOString();
          resetStaleRunning += 1;
        }
      }
      if (resetStaleRunning > 0) {
        recordHealActions([`Przywrócono ${resetStaleRunning} przyciętych zadań RUNNING do kolejki PENDING.`]);
      }
      // Auto-odblokowanie zadań READY_TO_APPLY wstrzymanych wcześniej przez chwilową edycję ręczną w drzewie
      let healedReady = 0;
      for (const t of state.tasks) {
        if (t.status === "READY_TO_APPLY" && /niezatwierdzone zmiany w głównym drzewie roboczym/i.test(String(t.lastError || ""))) {
          t.status = "PENDING";
          t.attempts = 0;
          t.lastError = null;
          t.updatedAt = new Date().toISOString();
          healedReady += 1;
        }
      }
      if (healedReady > 0) {
        resetStaleRunning += healedReady;
        recordHealActions([`Odblokowano ${healedReady} przyciętych zadań READY_TO_APPLY (ponowienie w czystym drzewie Git).`]);
      }
    }
    nextAllowedRunAt = 0;
    if (healed.healedActions.length > 0 || resetStaleRunning > 0) {
      state.lastSummary = `🛠 Samonaprawa Watchdoga: wykonano ${healed.healedActions.length + resetStaleRunning} akcji naprawczych.`;
      persist();
    }
    return {
      ok: true,
      healedActions: healed.healedActions,
      resetStaleRunning,
      selfHealStats: state.selfHealStats,
      status: getStatus(),
    };
  }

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

  function getQuotaTelemetryList() {
    if (!providerPool || typeof providerPool.getQuotaTelemetry !== "function") return [];
    return providerPool.getQuotaTelemetry({ costPolicy: "zero_cost" });
  }

  function getCognitiveStats() {
    if (!memory || typeof memory.getSnapshot !== "function") {
      return { lessonsCount: 0, factsCount: 0, fileProfilesCount: 0, insightsCount: 0 };
    }
    const snap = memory.getSnapshot();
    return snap.cognitiveStats || {
      lessonsCount: Array.isArray(snap.lessons) ? snap.lessons.length : 0,
      factsCount: Array.isArray(snap.facts) ? snap.facts.length : 0,
      fileProfilesCount: snap.fileProfiles ? Object.keys(snap.fileProfiles).length : 0,
      insightsCount: Array.isArray(snap.supervisorInsights) ? snap.supervisorInsights.length : 0,
    };
  }

  const buildDefaultTaskNotebook = (task) => {
    const existing = task?.notebook && typeof task.notebook === "object" ? task.notebook : {};
    const files = Array.from(new Set([
      ...(Array.isArray(existing.whereFiles) ? existing.whereFiles : []),
      ...(Array.isArray(task?.changedFiles) ? task.changedFiles : []),
      ...(Array.isArray(task?.targetFiles) ? task.targetFiles : []),
      ...(task?.verifyTestFile ? [task.verifyTestFile] : []),
    ].map((f) => String(f || "").replace(/\\/g, "/").trim()).filter(Boolean))).slice(0, 12);
    const whatDefault = String(task?.harmonyRationale?.purposePl || task?.title || "").slice(0, 420);
    const howDefault = [
      task?.verifyTestFile ? `Test: npx vitest run --maxWorkers=1 ${task.verifyTestFile}.` : "",
      task?.harmonyRationale?.whyThisTaskPl ? String(task.harmonyRationale.whyThisTaskPl).slice(0, 220) : "",
      task?.lastCommitSha ? `Zapisane w commitcie ${task.lastCommitSha}.` : "",
    ].filter(Boolean).join(" ").slice(0, 500) || "Izolowany przebieg Git Worktree z bramkami ES2019, ESLint, tsc i Vitest.";
    const userEdited = existing.updatedBy === "user";
    return {
      whatPl: (userEdited && existing.whatPl) ? existing.whatPl : (existing.whatPl || whatDefault),
      whereFiles: files,
      howItWorksPl: (userEdited && existing.howItWorksPl) ? existing.howItWorksPl : (existing.howItWorksPl || howDefault),
      userNotesPl: String(existing.userNotesPl || "").slice(0, 1200),
      supervisorNotesPl: String(existing.supervisorNotesPl || "").slice(0, 800),
      alreadyBuiltWarningPl: String(existing.alreadyBuiltWarningPl || "").slice(0, 400),
      lastCommitSha: task?.lastCommitSha || existing.lastCommitSha || null,
      updatedAt: existing.updatedAt || task?.updatedAt || new Date().toISOString(),
      updatedBy: existing.updatedBy || "system",
    };
  };

  const computeTaskStatusMeta = (task) => {
    const st = task?.status || "PENDING";
    if (st === "COMPLETED") {
      if (task?.lastCommitSha) {
        return {
          statusBadgeTier: "VERIFIED_COMMITTED_GREEN",
          statusBadgeLabelPl: `🟢 WDROŻONE · ${task.lastCommitSha}`,
        };
      }
      return {
        statusBadgeTier: "VERIFIED_GREEN",
        statusBadgeLabelPl: "🟩 ZWERYFIKOWANE · OK",
      };
    }
    if (st === "READY_TO_APPLY") {
      return {
        statusBadgeTier: "WORKTREE_READY_GREEN",
        statusBadgeLabelPl: "🌿 GOTOWE W WORKTREE",
      };
    }
    if (st === "RUNNING") {
      return {
        statusBadgeTier: "RUNNING_CYAN",
        statusBadgeLabelPl: "🔵 W TOKU",
      };
    }
    if (st === "WAITING_QUOTA") {
      return {
        statusBadgeTier: "WAITING_QUOTA_AMBER",
        statusBadgeLabelPl: "⏳ CZEKA NA LIMIT",
      };
    }
    if (st === "SKIPPED_SAFE") {
      return {
        statusBadgeTier: "SKIPPED_RED",
        statusBadgeLabelPl: "🔴 POMINIĘTE BEZPIECZNIE",
      };
    }
    return {
      statusBadgeTier: "PENDING_SLATE",
      statusBadgeLabelPl: "⬜ OCZEKUJE",
    };
  };

  const decorateTask = (task) => {
    if (!task) return null;
    const meta = computeTaskStatusMeta(task);
    const boardCategory = normalizeTaskCategory(task.boardCategory || task.category, task.title, task.targetFiles);
    const cls = classifyTaskTier(task, { repoRoot: root });
    return {
      ...task,
      boardCategory,
      categoryLabelPl: task.categoryLabelPl || getCategoryLabelPl(boardCategory),
      displayTitle: cleanDisplayTitle(task.title, task.prompt),
      tier: task.tier || cls.tier,
      assignedAgent: task.assignedAgent || cls.assignedAgent,
      safeForFreeAuto: typeof task.safeForFreeAuto === "boolean" ? task.safeForFreeAuto : cls.safeForFreeAuto,
      tierReasonPl: cls.tierReasonPl,
      claimedBy: task.claimedBy || null,
      claimedAt: task.claimedAt || null,
      completedBy: task.completedBy || null,
      statusBadgeTier: meta.statusBadgeTier,
      statusBadgeLabelPl: meta.statusBadgeLabelPl,
      notebook: buildDefaultTaskNotebook(task),
    };
  };

  const updateTaskNotebook = ({
    taskId,
    whatPl,
    whereFiles,
    howItWorksPl,
    userNotesPl,
    supervisorNotesPl,
    updatedBy = "user",
  } = {}) => {
    const cleanId = String(taskId || "").trim();
    const task = state.tasks.find((t) => t.id === cleanId);
    if (!task) return { ok: false, error: "Nie znaleziono wskazanego zadania w kolejce 24/7." };
    const nb = buildDefaultTaskNotebook(task);
    const cleanText = (v, max) => String(redactDeep(String(v ?? "")).value || "").trim().slice(0, max);
    if (whatPl !== undefined) nb.whatPl = cleanText(whatPl, 600);
    if (whereFiles !== undefined) {
      const list = Array.isArray(whereFiles) ? whereFiles : String(whereFiles || "").split(/[\r\n,;]+/);
      nb.whereFiles = Array.from(new Set(list.map((f) => String(f || "").replace(/\\/g, "/").trim()).filter(Boolean))).slice(0, 14);
    }
    if (howItWorksPl !== undefined) nb.howItWorksPl = cleanText(howItWorksPl, 800);
    if (userNotesPl !== undefined) nb.userNotesPl = cleanText(userNotesPl, 1200);
    if (supervisorNotesPl !== undefined) nb.supervisorNotesPl = cleanText(supervisorNotesPl, 800);
    nb.updatedAt = new Date().toISOString();
    nb.updatedBy = ["user", "supervisor", "system"].includes(updatedBy) ? updatedBy : "user";
    task.notebook = nb;
    task.updatedAt = nb.updatedAt;
    persist();
    return { ok: true, task: decorateTask(task), status: getStatus() };
  };

  async function runSupervisorObserve() {
    if (supervisorBusy) {
      return { ok: true, skipped: true, reason: "Nadzorca już analizuje ostatnie zmiany.", report: state.lastSupervisorReport || null };
    }
    supervisorBusy = true;
    try {
      const recentTasks = state.tasks
        .filter((t) => t.status === "COMPLETED" || t.status === "SKIPPED_SAFE" || t.status === "READY_TO_APPLY")
        .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
        .slice(0, 12);
      const existingTitles = new Set(
        state.tasks.map((t) => String(t.title || "").replace(/^\[Nadzorca\]\s*/i, "").trim().toLowerCase()),
      );
      const currentPendingSupervisorCount = state.tasks.filter((t) => t.category === "supervisor_auto" && t.status === "PENDING").length;
      const runner = typeof supervisorRunner === "function" ? supervisorRunner : runSupervisorReviewCycle;
      const report = await runner({
        repoRoot: root,
        providerPool,
        memory,
        projectsLedger,
        recentTasks,
        existingTitles,
        enqueueTaskFn: enqueueCustomTask,
        maxAutoEnqueue: 2,
        currentPendingSupervisorCount,
      });
      state.lastSupervisorReport = report;
      state.completedSinceSupervisor = 0;
      state.consecutiveSkipped = 0;
      try { projectsLedger.reconcileWithQueueAndRepo({ queueTasks: state.tasks }); } catch { /* ignore */ }
      try { weakPointsEngine.ingestSupervisorReport(report); } catch { /* ignore */ }
      persist();
      return { ok: true, report, status: getStatus() };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      supervisorBusy = false;
    }
  }

  function getStatus() {
    const counts = getCounts();
    const quotaStatus = getQuotaStatus();
    const currentTask = decorateTask(
      state.tasks.find((t) => t.status === "RUNNING")
      || state.tasks.find((t) => t.status === "WAITING_QUOTA")
      || null,
    );
    const upcomingTasks = state.tasks.filter((t) => t.status === "PENDING").slice(0, 8).map(decorateTask);
    const recentTasks = state.tasks
      .filter((t) => t.status === "COMPLETED" || t.status === "READY_TO_APPLY" || t.status === "SKIPPED_SAFE")
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      .slice(0, 8)
      .map(decorateTask);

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
      lastCommitSha: state.lastCommitSha || null,
      lastSupervisorReport: state.lastSupervisorReport || null,
      consecutiveFailures: Number(state.consecutiveFailures || 0),
      consecutiveSkipped: Number(state.consecutiveSkipped || 0),
      stoppedSafeAt: state.stoppedSafeAt || null,
      stoppedSafeReasonPl: state.stoppedSafeReasonPl || null,
      lastResourceReasonPl: state.lastResourceReasonPl || null,
      cognitiveStats: getCognitiveStats(),
      quotaTelemetry: getQuotaTelemetryList(),
      liveActivity: liveActivity
        ? {
            ...liveActivity,
            elapsedSec: liveActivity.startedAt
              ? Math.max(0, Math.round((Date.now() - Date.parse(liveActivity.startedAt)) / 1000))
              : 0,
          }
        : null,
      selfHealStats: state.selfHealStats || { totalHeals: 0, lastHealAt: null, recentHeals: [] },
      liveJarvisSync: jarvisSyncer.getSyncStatus(),
      projectsSummary: projectsLedger.getSummary({ queueTasks: [] }),
      weakPointsSummary: weakPointsEngine.getSummary(),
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
    if (typeof patch.autoCommitVerified === "boolean") {
      state.config.autoCommitVerified = patch.autoCommitVerified;
    }
    if (patch.pauseBetweenTasksSec !== undefined) {
      const n = Math.floor(Number(patch.pauseBetweenTasksSec));
      if (Number.isFinite(n)) state.config.pauseBetweenTasksSec = Math.max(5, Math.min(3600, n));
    }
    state.config.costPolicy = "zero_cost";
    persist();
    return getStatus();
  }

  function enqueueCustomTask({
    title,
    prompt,
    category = "custom",
    tier = "",
    assignedAgent = "",
    targetFiles = [],
    verifyTestFile = "",
    priorityFront = false,
    allowDuplicate = false,
  }) {
    const cleanTitle = String(title || "").trim();
    const cleanPrompt = String(prompt || "").trim();
    if (!cleanTitle || !cleanPrompt) {
      return { ok: false, error: "Podaj tytuł oraz treść zadania do kolejki 24/7." };
    }
    const cleanTargets = Array.isArray(targetFiles) ? targetFiles.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 6) : [];
    const cleanCategory = String(category || "custom");
    const boardCategory = normalizeTaskCategory(cleanCategory, cleanTitle, cleanTargets);
    const hasProtected = cleanTargets.some((f) => isProtectedTargetFile(f));
    const dupCheck = (!allowDuplicate && projectsLedger && typeof projectsLedger.checkDuplicateWork === "function")
      ? projectsLedger.checkDuplicateWork({ title: cleanTitle, prompt: cleanPrompt, targetFiles: cleanTargets })
      : { isDuplicate: false, reasonPl: "" };
    if (dupCheck.isDuplicate && (cleanCategory === "supervisor_auto" || cleanCategory === "weak_point_evolution")) {
      return {
        ok: false,
        duplicateBlocked: true,
        error: dupCheck.reasonPl,
        reasonPl: dupCheck.reasonPl,
        matched: dupCheck,
      };
    }
    const explicitTier = tier === "free_auto" || tier === "cli_agent" || tier === "antigravity" ? tier : "";
    const id = `custom_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
    const minOrder = state.tasks.reduce((acc, t) => Math.min(acc, Number(t.order || 0)), 1);
    const maxOrder = state.tasks.reduce((acc, t) => Math.max(acc, Number(t.order || 0)), 0);
    const task = {
      id,
      order: priorityFront ? minOrder - 1 : maxOrder + 1,
      epoch: state.epoch,
      category: cleanCategory,
      boardCategory,
      categoryLabelPl: cleanCategory === "custom" ? "Własne zadanie użytkownika" : getCategoryLabelPl(boardCategory),
      ...(explicitTier ? { tier: explicitTier } : {}),
      ...(assignedAgent ? { assignedAgent: String(assignedAgent).trim() } : {}),
      ...(hasProtected ? { safeForFreeAuto: false } : explicitTier === "free_auto" ? { safeForFreeAuto: true } : {}),
      title: cleanTitle.slice(0, 140),
      prompt: cleanPrompt.slice(0, 4000),
      targetFiles: cleanTargets,
      verifyTestFile: String(verifyTestFile || "").trim(),
      status: "PENDING",
      custom: true,
      attempts: 0,
      lastError: null,
      lastModel: null,
      claimedBy: null,
      claimedAt: null,
      completedBy: null,
      changedFiles: [],
      updatedAt: new Date().toISOString(),
      finishedAt: null,
    };
    task.notebook = buildDefaultTaskNotebook(task);
    if (dupCheck.isDuplicate) {
      task.notebook.alreadyBuiltWarningPl = dupCheck.reasonPl;
    }
    if (priorityFront) state.tasks.unshift(task);
    else state.tasks.push(task);
    state.lastSummary = `Dodano własne zadanie do kolejki 24/7: "${task.title}".`;
    persist();
    try { writeQueueSnapshotFile(root, state.tasks, state.queueState); } catch { /* ignore */ }
    return { ok: true, task: decorateTask(task), duplicateWarning: dupCheck.isDuplicate ? dupCheck.reasonPl : null, status: getStatus() };
  }

  function isEligibleForFreeAuto(t) {
    if (!t || t.claimedBy) return false;
    if (t.tier === "cli_agent" || t.tier === "antigravity") return false;
    if (t.safeForFreeAuto === false) return false;
    const targets = Array.isArray(t.targetFiles) ? t.targetFiles : [];
    if (targets.some((f) => isProtectedTargetFile(f))) return false;
    return true;
  }

  function getBacklogSnapshot({ category = "", tier = "", status = "", search = "" } = {}) {
    const byCategory = {};
    for (const c of TASK_CATEGORIES) byCategory[c.id] = 0;
    const byTier = { free_auto: 0, cli_agent: 0, antigravity: 0 };
    const byStatus = { PENDING: 0, RUNNING: 0, WAITING_QUOTA: 0, READY_TO_APPLY: 0, COMPLETED: 0, SKIPPED_SAFE: 0 };
    const decorated = state.tasks.map(decorateTask);

    for (const t of decorated) {
      const st = String(t.status || "PENDING");
      byStatus[st] = (byStatus[st] || 0) + 1;
      if (st === "PENDING" || st === "RUNNING" || st === "WAITING_QUOTA") {
        byCategory.all += 1;
        byCategory[t.boardCategory] = (byCategory[t.boardCategory] || 0) + 1;
        byTier[t.tier] = (byTier[t.tier] || 0) + 1;
      }
    }

    const catF = String(category || "").trim().toLowerCase();
    const tierF = String(tier || "").trim().toLowerCase();
    const stF = String(status || "").trim().toUpperCase();
    const qF = String(search || "").trim().toLowerCase();

    const filtered = decorated
      .filter((t) => {
        if (catF && catF !== "all" && t.boardCategory !== catF) return false;
        if (tierF && tierF !== "all" && t.tier !== tierF) return false;
        if (stF && stF !== "ALL") {
          if (stF === "OPEN") {
            if (t.status !== "PENDING" && t.status !== "RUNNING" && t.status !== "WAITING_QUOTA") return false;
          } else if (String(t.status || "").toUpperCase() !== stF) {
            return false;
          }
        }
        if (qF) {
          const hay = `${t.displayTitle} ${t.title} ${t.id} ${(t.targetFiles || []).join(" ")}`.toLowerCase();
          if (!hay.includes(qF)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ra = priorityRank(a);
        const rb = priorityRank(b);
        if (ra !== rb) return ra - rb;
        return Number(a.order || 0) - Number(b.order || 0);
      });

    return {
      ok: true,
      canonicalRepoPath: root,
      queueState: state.queueState,
      autoEnabled: Boolean(state.config.enabled),
      autoApplyVerified: Boolean(state.config.autoApplyVerified),
      antigravityPromptPl: "Zajmij się kolejką w moim aktualnym Jarvisie",
      categories: TASK_CATEGORIES,
      tiers: TASK_TIERS,
      counts: {
        total: decorated.length,
        open: byCategory.all,
        byCategory,
        byTier,
        byStatus,
      },
      tasks: filtered.slice(0, 120),
    };
  }

  function updateTaskMeta(taskId, patch = {}) {
    const task = state.tasks.find((t) => t.id === String(taskId || "").trim());
    if (!task) return { ok: false, error: "Nie znaleziono zadania." };
    const now = new Date().toISOString();
    if (patch.tier && (patch.tier === "free_auto" || patch.tier === "cli_agent" || patch.tier === "antigravity")) {
      const hasProtected = (Array.isArray(task.targetFiles) ? task.targetFiles : []).some((f) => isProtectedTargetFile(f));
      task.tier = patch.tier;
      task.safeForFreeAuto = patch.tier === "free_auto" && !hasProtected;
      if (!patch.assignedAgent) {
        task.assignedAgent =
          patch.tier === "free_auto" ? "forge_free" : patch.tier === "cli_agent" ? "claude_code" : "antigravity";
      }
    }
    if (patch.assignedAgent !== undefined) task.assignedAgent = String(patch.assignedAgent || "").trim() || null;
    if (patch.category !== undefined) {
      const normCat = normalizeTaskCategory(patch.category, task.title, task.targetFiles);
      task.boardCategory = normCat;
      task.categoryLabelPl = getCategoryLabelPl(normCat);
    }
    if (patch.claimedBy !== undefined) {
      task.claimedBy = patch.claimedBy ? String(patch.claimedBy).trim() : null;
      task.claimedAt = task.claimedBy ? now : null;
    }
    if (patch.status && ["PENDING", "RUNNING", "COMPLETED", "SKIPPED_SAFE", "READY_TO_APPLY"].includes(patch.status)) {
      task.status = patch.status;
      if (patch.status === "COMPLETED") {
        task.finishedAt = now;
        task.completedBy = String(patch.completedBy || task.claimedBy || "owner");
        task.claimedBy = null;
        task.claimedAt = null;
        if (patch.commitSha) task.lastCommitSha = String(patch.commitSha);
      } else if (patch.status === "PENDING") {
        task.attempts = 0;
        task.lastError = null;
        task.claimedBy = null;
        task.claimedAt = null;
      }
    }
    if (patch.summary) {
      const nb = buildDefaultTaskNotebook(task);
      nb.supervisorNotesPl = String(patch.summary).slice(0, 400);
      nb.updatedAt = now;
      task.notebook = nb;
    }
    if (patch.priorityFront === true) {
      const minOrder = state.tasks.reduce((acc, t) => Math.min(acc, Number(t.order || 0)), 1);
      task.order = minOrder - 1;
      task.custom = true;
    }
    task.updatedAt = now;
    persist();
    try { writeQueueSnapshotFile(root, state.tasks, state.queueState); } catch { /* ignore */ }
    return { ok: true, task: decorateTask(task) };
  }

  function getTaskBrief(taskId, agent = "") {
    const task = state.tasks.find((t) => t.id === String(taskId || "").trim());
    if (!task) return { ok: false, error: "Nie znaleziono zadania." };
    return { ok: true, taskId: task.id, brief: buildCompactAgentBrief(decorateTask(task), { repoRoot: root, agent }) };
  }

  async function runSingleTaskNow(taskId) {
    const task = state.tasks.find((t) => t.id === String(taskId || "").trim());
    if (!task) return { ok: false, error: "Nie znaleziono zadania." };
    if (!isEligibleForFreeAuto(task)) {
      return { ok: false, error: "To zadanie nie jest bezpieczne dla darmowej autonomii 0 zł (zleć Claude Code, Codex lub Antigravity)." };
    }
    const minOrder = state.tasks.reduce((acc, t) => Math.min(acc, Number(t.order || 0)), 1);
    task.status = "PENDING";
    task.order = minOrder - 1;
    task.custom = true;
    task.claimedBy = null;
    task.updatedAt = new Date().toISOString();
    state.config.enabled = true;
    persist();
    return runTick({ force: true });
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

  function priorityRank(t) {
    if (Number.isFinite(Number(t.priorityTier))) return Number(t.priorityTier);
    const cat = String(t.category || "").toLowerCase();
    if (t.custom || cat === "custom" || t.origin === "user") return 1;
    if (cat === "error_doctor_self_heal" || cat === "weak_point_fix" || t.origin === "weak_point_fix") return 2;
    if (Number.isFinite(Number(t.missionLevel)) && Number(t.missionLevel) > 0) return 3;
    return 4;
  }

  function pickNextTask() {
    const waiting = state.tasks.find((t) => t.status === "WAITING_QUOTA" && isEligibleForFreeAuto(t));
    if (waiting) return waiting;
    const pending = state.tasks
      .filter((t) => t.status === "PENDING" && isEligibleForFreeAuto(t))
      .sort((a, b) => {
        const ra = priorityRank(a);
        const rb = priorityRank(b);
        if (ra !== rb) return ra - rb;
        if (ra === 3) {
          const la = Number(a.missionLevel || 99);
          const lb = Number(b.missionLevel || 99);
          if (la !== lb) return la - lb;
        }
        return Number(a.order || 0) - Number(b.order || 0);
      });
    return pending[0] || null;
  }

  function enterQuotaWait(task, reason, worktreeRef = null) {
    const qs = getQuotaStatus();
    const waitMs = qs.earliestResetMs
      ? Math.max(15_000, Math.min(DEFAULT_COOLDOWN_POLL_MS, qs.earliestResetMs - Date.now()))
      : DEFAULT_WAIT_MS;
    const resumeAtIso = qs.earliestResetIso || new Date(Date.now() + waitMs).toISOString();
    task.status = "WAITING_QUOTA";
    task.lastError = String(reason || "Chwilowo wyczerpano darmowe limity API.").slice(0, 300);
    task.updatedAt = new Date().toISOString();
    if (worktreeRef?.worktreePath) {
      task.worktreePath = worktreeRef.worktreePath;
      task.worktreeBranch = worktreeRef.branchName || task.worktreeBranch || null;
      task.worktreeBaseHead = worktreeRef.baseHead || task.worktreeBaseHead || null;
    }
    state.queueState = "WAITING_FOR_FREE_QUOTA";
    state.nextQuotaResumeAt = resumeAtIso;
    state.lastQuotaReason = task.lastError;
    state.checkpoint = {
      taskId: task.id,
      title: task.title,
      savedAt: task.updatedAt,
      attempts: task.attempts || 0,
      worktreePath: worktreeRef?.worktreePath || task.worktreePath || null,
      worktreeBranch: worktreeRef?.branchName || task.worktreeBranch || null,
      baseHead: worktreeRef?.baseHead || task.worktreeBaseHead || null,
    };
    nextAllowedRunAt = Date.now() + waitMs;
    state.lastSummary = `Limity free wyczerpane — zapisano kopię roboczą i wznowię automatycznie po odnowieniu (ok. ${new Date(resumeAtIso).toLocaleTimeString("pl-PL")}).`;
    persist();
  }

  function resetSafetyBreaker() {
    state.consecutiveFailures = 0;
    state.consecutiveSkipped = 0;
    state.stoppedSafeAt = null;
    state.stoppedSafeReasonPl = null;
    state.lastResourceReasonPl = null;
    if (state.queueState === "STOPPED_SAFE" || state.queueState === "PAUSED_LOW_RESOURCES") {
      state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
    }
    persist();
    return { ok: true, status: getStatus() };
  }

  function listChangeCards() {
    const relevant = state.tasks
      .filter((t) => t.status === "READY_TO_APPLY" || t.status === "COMPLETED" || t.status === "REVERTED" || t.status === "DISCARDED")
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
      .slice(0, 30);
    const cards = relevant.map((t) => {
      const status = t.status === "READY_TO_APPLY"
        ? "waiting"
        : t.status === "REVERTED"
          ? "reverted"
          : t.status === "DISCARDED"
            ? "discarded"
            : "applied";
      const files = Array.isArray(t.changedFiles) ? t.changedFiles.slice(0, 12) : [];
      const diffText = String(t.savedDiffText || "");
      const addedLines = diffText ? diffText.split(/\r?\n/).filter((l) => l.startsWith("+") && !l.startsWith("+++")).length : 0;
      const removedLines = diffText ? diffText.split(/\r?\n/).filter((l) => l.startsWith("-") && !l.startsWith("---")).length : 0;
      return {
        id: `chg-${t.id}`,
        taskId: t.id,
        status,
        timePl: t.finishedAt || t.updatedAt || new Date().toISOString(),
        titlePl: t.title,
        whatPl: t.changeSummaryPl || t.notebook?.whatPl || `Zweryfikowana zmiana w ${files.length || 1} plik(ach) dla zadania „${t.title}”.`,
        whyPl: t.harmonyRationale || t.notebook?.howItWorksPl || String(t.prompt || "").slice(0, 220),
        beforeHumanPl: t.beforeHumanPl || "Poprzednia wersja kodu wymagała poprawki lub uzupełnienia testów.",
        afterHumanPl: t.afterHumanPl || "Nowa wersja przeszła automatyczną weryfikację bez osłabiania testów i bez wycieków sekretów.",
        checks: [
          `Testy: ${t.verifyTestFile ? "OK" : "Składnia OK"}`,
          "Skan haseł: OK",
          `Pliki: ${files.length} (+${addedLines} / -${removedLines})`,
          "Koszt: 0,00 zł",
        ],
        files,
        addedLines,
        removedLines,
        codeDiff: diffText,
        commitSha: t.lastCommitSha || null,
        requiresHumanSecurityApproval: Boolean(t.requiresHumanSecurityApproval),
        worktreeAvailable: Boolean(t.worktreePath && fs.existsSync(t.worktreePath)),
      };
    });
    return {
      ok: true,
      appliedCount: cards.filter((c) => c.status === "applied").length,
      waitingCount: cards.filter((c) => c.status === "waiting").length,
      revertedCount: cards.filter((c) => c.status === "reverted").length,
      cards,
    };
  }

  async function applyChangeCard(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || task.status !== "READY_TO_APPLY") {
      return { ok: false, error: "Nie znaleziono oczekującej zmiany w Poczekalni." };
    }
    if (!task.worktreePath || !fs.existsSync(task.worktreePath)) {
      return { ok: false, error: "Kopia robocza (worktree) dla tej zmiany już nie istnieje." };
    }
    const wtRef = {
      repoRoot: root,
      worktreePath: task.worktreePath,
      branchName: task.worktreeBranch || undefined,
      baseHead: task.worktreeBaseHead || undefined,
      linkedNodeModules: true,
    };
    const merged = mergeWorktreesIntoRepo(root, [wtRef]);
    if (!merged.ok) {
      return { ok: false, error: merged.conflicts?.[0]?.reason || "Konflikt przy scalaniu zmiany." };
    }
    task.status = "COMPLETED";
    task.lastError = null;
    task.finishedAt = new Date().toISOString();
    task.updatedAt = task.finishedAt;
    if (state.config.autoCommitVerified !== false && !touchesImmutableSecurityPath(merged.mergedFiles || [])) {
      const cRes = await commitVerifiedFilesAsync(root, merged.mergedFiles || task.changedFiles || [], task);
      if (cRes.ok && cRes.sha) {
        task.lastCommitSha = cRes.sha;
        state.lastCommitSha = cRes.sha;
      }
    }
    try { cleanupWorktree(wtRef); } catch { /* ignore */ }
    task.worktreePath = null;
    state.consecutiveFailures = 0;
    state.lastSummary = `✅ Zatwierdzono i wgrano zmianę z Poczekalni: „${task.title}”.`;
    persist();
    return { ok: true, task: decorateTask(task), changes: listChangeCards() };
  }

  function discardChangeCard(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || task.status !== "READY_TO_APPLY") {
      return { ok: false, error: "Nie znaleziono oczekującej zmiany do odrzucenia." };
    }
    if (task.worktreePath && fs.existsSync(task.worktreePath)) {
      try {
        cleanupWorktree({
          repoRoot: root,
          worktreePath: task.worktreePath,
          branchName: task.worktreeBranch || undefined,
          linkedNodeModules: true,
        });
      } catch { /* ignore */ }
    }
    task.worktreePath = null;
    task.status = "DISCARDED";
    task.updatedAt = new Date().toISOString();
    state.lastSummary = `Odrzucono zmianę z Poczekalni: „${task.title}” — repozytorium nietknięte.`;
    persist();
    return { ok: true, task: decorateTask(task), changes: listChangeCards() };
  }

  function markChangeReverted(taskId, sha = null) {
    const task = state.tasks.find((t) => t.id === taskId || (sha && t.lastCommitSha === sha));
    if (task) {
      task.status = "REVERTED";
      task.updatedAt = new Date().toISOString();
      state.lastSummary = `⏪ Bezpiecznie cofnięto zmianę: „${task.title}”.`;
      persist();
    }
    return { ok: true, changes: listChangeCards() };
  }

  async function runTick({ force = false } = {}) {
    if (running) return { ok: true, started: false, reason: "Kolejka już wykonuje zadanie.", status: getStatus() };
    if (state.queueState === "STOPPED_SAFE" && !force) {
      return { ok: true, started: false, reason: state.stoppedSafeReasonPl || "Kolejka zatrzymana bezpiecznie po 3 porażkach z rzędu.", status: getStatus() };
    }
    if (!state.config.enabled && !force) {
      return { ok: true, started: false, reason: "Autonomiczna praca 24/7 jest wyłączona przez użytkownika.", status: getStatus() };
    }
    if (hasUserActiveRun() && !force) {
      state.queueState = "YIELDING_TO_USER";
      return { ok: true, started: false, reason: "Ustępuję pierwszeństwa aktywnej misji użytkownika.", status: getStatus() };
    }
    if (!force) {
      const checkRes = typeof ramGuardFn === "function"
        ? ramGuardFn(root, { minAvailableRamMb: state.config.minAvailableRamMb, minFreeDiskMb: state.config.minFreeDiskMb })
        : readResourceGuardSnapshot(root, { minAvailableRamMb: state.config.minAvailableRamMb, minFreeDiskMb: state.config.minFreeDiskMb });
      if (!checkRes.ok) {
        state.queueState = "PAUSED_LOW_RESOURCES";
        state.lastResourceReasonPl = `Wstrzymano dla bezpieczeństwa komputera: ${checkRes.labelPl}.`;
        persist();
        return { ok: true, started: false, reason: state.lastResourceReasonPl, status: getStatus() };
      }
      state.lastResourceReasonPl = null;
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
      const canReuseCheckpointWt = Boolean(
        state.checkpoint?.taskId === task.id &&
        state.checkpoint?.worktreePath &&
        fs.existsSync(state.checkpoint.worktreePath),
      );
      if (canReuseCheckpointWt) {
        worktree = {
          repoRoot: root,
          worktreePath: state.checkpoint.worktreePath,
          branchName: state.checkpoint.worktreeBranch || task.worktreeBranch || undefined,
          baseHead: state.checkpoint.baseHead || task.worktreeBaseHead || undefined,
          linkedNodeModules: true,
        };
      } else {
        const preHeal = healRepoAndWorktrees(root);
        if (preHeal.healedActions.length > 0) {
          recordHealActions(preHeal.healedActions);
        }
        worktree = createIsolatedWorktree({
          repoRoot: root,
          storageDir,
          taskId: `nsq-${task.id}-${Date.now().toString(36)}`,
        });
      }
      const taskStartedAtMs = Date.now();
      // Synteza myśli architektonicznej (PO CO moduł istnieje + Z CZYM się łączy + niezmienniki)
      const harmonyAnalysis = analyzeModulePurposeAndFit({
        repoRoot: root,
        targetFiles: task.targetFiles,
        title: task.title,
        goal: task.prompt,
      });
      task.harmonyRationale = harmonyAnalysis.harmonyRationale;

      activeWorktreePath = worktree.worktreePath;
      liveActivity = {
        taskId: task.id,
        title: task.title,
        categoryLabelPl: task.categoryLabelPl || task.category,
        phase: "scouting",
        stepLabelPl: "Analiza celowości modułu („po co i z czym”) oraz testu bazowego…",
        activeModel: "gemini-2.5-flash / nemotron-3.5-lightning",
        lastToolAction: "analyzeModulePurposeAndFit",
        startedAt: new Date().toISOString(),
        elapsedSec: 0,
        modifiedFiles: [],
        liveDiffText: "",
        harmonyRationale: harmonyAnalysis.harmonyRationale,
      };

      // Detektor uszkodzonego testu bazowego na czystym HEAD (auto-naprawa zamiast mielenia 20 iteracji!)
      let baselineBroken = false;
      if (task.verifyTestFile && !process.env.VITEST) {
        const baseCheck = await checkBaselineTestHealth({
          repoRoot: root,
          worktreePath: worktree.worktreePath,
          baseHead: worktree.baseHead,
          verifyTestFile: task.verifyTestFile,
          runCmdFn: runCommandAsync,
        });
        if (!baseCheck.baselineOk) {
          baselineBroken = true;
          recordHealActions([`Wykryto uszkodzony test bazowy ${task.verifyTestFile} — włączono tryb auto-naprawy.`]);
        }
      }

      const guardBlock = buildGuardrailPromptBlock(loadGuardrailConfig(root));
      const projectNotebookBrief = projectsLedger && typeof projectsLedger.buildSupervisorKnowledgeBrief === "function"
        ? projectsLedger.buildSupervisorKnowledgeBrief({ targetFiles: task.targetFiles, maxChars: 1800 })
        : "";
      const taskNoteBlock = task.notebook?.userNotesPl
        ? `[NOTATNIK ZADANIA OD WŁAŚCICIELA]\n${task.notebook.userNotesPl}`
        : "";
      const basePromptWithHarmony = [
        projectNotebookBrief,
        taskNoteBlock,
        harmonyAnalysis.harmonyBriefPrompt,
        task.prompt,
      ].filter(Boolean).join("\n\n");
      let activeGoal = guardBlock ? `${guardBlock}\n\n${basePromptWithHarmony}` : basePromptWithHarmony;
      if (baselineBroken) {
        activeGoal =
          `[AUTO-NAPRAWA TESTU BAZOWEGO — PRIORYTET]\n` +
          `Plik testowy ${task.verifyTestFile} obecnie nie przechodzi na czystym HEAD. ` +
          `Najpierw napraw błędne asercje w ${task.verifyTestFile} zgodnie z rzeczywistym kontraktem kodu źródłowego, ` +
          `a potem zrealizuj cel zadania:\n${activeGoal}`;
      }

      const maxRepairs = Math.max(0, Math.min(3, Number(state.config.maxRepairAttempts ?? 1)));
      let passed = false;
      let lastVerifyOutput = "";
      let firstFailureOutput = "";
      let repairWasUsed = false;
      let changedFiles = [];
      let sawRateLimit = false;

      for (let repairAttempt = 0; repairAttempt <= maxRepairs; repairAttempt += 1) {
        const usePivotModel = repairAttempt > 0;
        if (usePivotModel) repairWasUsed = true;
        updateLiveActivity({
          phase: usePivotModel ? "debugging" : "executing",
          stepLabelPl: usePivotModel
            ? `Samonaprawa #${repairAttempt} (Cross-Model Pivot na mocniejszy model)…`
            : "Edycja kodu i uruchamianie testów w izolowanym Worktree…",
          activeModel: usePivotModel ? "nvidia/nemotron-3-ultra-550b-a55b" : "gemini-2.5-flash / nemotron-3.5-lightning",
        });

        const stepAbort = new AbortController();
        let lastHeartbeatAtMs = Date.now();
        let stalledReason = null;
        let hbTimer = null;
        let cbTimer = null;
        const markHeartbeat = () => {
          lastHeartbeatAtMs = Date.now();
          if (liveActivity) {
            liveActivity.heartbeatAt = new Date(lastHeartbeatAtMs).toISOString();
            liveActivity.noSignal = false;
          }
        };
        markHeartbeat();
        const effStallNoSignal = Math.max(50, Number(stallNoSignalMs) || 30_000);
        const effStallAbort = Math.max(effStallNoSignal + 50, Number(stallAbortMs) || 90_000);
        const effCircuit = Math.max(effStallAbort, Number(circuitBreakerMs) || RUNNER_CIRCUIT_BREAKER_MS);
        const pollInterval = Math.max(20, Math.min(2000, Math.floor(effStallNoSignal / 3)));

        hbTimer = setInterval(() => {
          const idleMs = Date.now() - lastHeartbeatAtMs;
          if (idleMs >= effStallAbort) {
            stalledReason = `Watchdog przerwał zawieszony krok (brak sygnału przez ${Math.round(idleMs / 1000)} s).`;
            stepAbort.abort(new Error(stalledReason));
          } else if (idleMs >= effStallNoSignal && liveActivity && !liveActivity.noSignal) {
            liveActivity.noSignal = true;
            liveActivity.stepLabelPl = `BRAK SYGNAŁU od ${Math.round(idleMs / 1000)} s — sprawdzam…`;
          }
        }, pollInterval);
        if (typeof hbTimer.unref === "function") hbTimer.unref();

        cbTimer = setTimeout(() => {
          stalledReason = `Watchdog timeout (${Math.round(effCircuit / 1000)} s) — resetuję krok.`;
          stepAbort.abort(new Error(stalledReason));
        }, effCircuit);
        if (typeof cbTimer.unref === "function") cbTimer.unref();

        let execRes;
        try {
          execRes = await freeMeshRunner({
            goal: activeGoal,
            worktreePath: worktree.worktreePath,
            repoRoot: worktree.worktreePath,
            costPolicy: "zero_cost",
            task,
            preferredRoleModelPivot: usePivotModel,
            allowBaselineTestFix: baselineBroken,
            signal: stepAbort.signal,
            onEvent: (ev) => {
              markHeartbeat();
              if (!ev) return;
              const nextPatch = {};
              if (ev.type === "phase_change" || ev.type === "scout_done") {
                nextPatch.stepLabelPl = String(ev.actionLabel || "").slice(0, 140);
              }
              if (ev.type === "tool_result" || ev.type === "tool_call") {
                nextPatch.lastToolAction = String(ev.actionLabel || ev.toolName || "").slice(0, 120);
                if (/edit_file|write_file|replace/i.test(String(ev.actionLabel || ev.toolName || ""))) {
                  void refreshLiveDiff(worktree?.worktreePath);
                }
              }
              if (ev.provider || ev.model) {
                nextPatch.activeModel = [ev.provider, ev.model].filter(Boolean).join("/");
              }
              if (Object.keys(nextPatch).length > 0) updateLiveActivity(nextPatch);
            },
          });
        } catch (runnerErr) {
          execRes = {
            ok: false,
            aborted: stepAbort.signal.aborted,
            error: stalledReason || (runnerErr instanceof Error ? runnerErr.message : String(runnerErr)),
          };
        } finally {
          clearInterval(hbTimer);
          clearTimeout(cbTimer);
        }
        if (stalledReason && (!execRes || execRes.ok)) {
          execRes = { ok: false, aborted: true, error: stalledReason };
        }

        if (execRes?.provider || execRes?.model) {
          task.lastModel = [execRes.provider, execRes.model].filter(Boolean).join("/");
          updateLiveActivity({ activeModel: task.lastModel });
        }

        if (!execRes?.ok) {
          if (execRes?.quotaExhausted || isQuotaOrNoProviderError(execRes?.error)) {
            sawRateLimit = true;
            // Projekt Beacon Etap 2: NIE kasuj kopii roboczej przy 429 — zachowaj worktree i wznów z checkpointu!
            const savedWt = worktree;
            activeWorktreePath = null;
            liveActivity = null;
            running = false;
            enterQuotaWait(task, execRes?.error || "Wyczerpano darmowe limity API podczas pracy.", savedWt);
            return { ok: true, started: true, pausedForQuota: true, worktreePreserved: Boolean(savedWt?.worktreePath), status: getStatus() };
          }
          lastVerifyOutput = String(execRes?.error || "Wykonawca nie ukończył kroku.").slice(0, 1200);
          if (!firstFailureOutput) firstFailureOutput = lastVerifyOutput;
          if (/Watchdog timeout/i.test(lastVerifyOutput)) {
            recordHealActions([`Circuit Breaker przerwał zawieszone wywołanie w zadaniu ${task.id}.`]);
          }
          if (repairAttempt < maxRepairs) {
            const diag = diagnoseFailureForRetry({
              task,
              stage: "execution",
              errorOutput: lastVerifyOutput,
              changedFiles: listWorktreeChanges(worktree),
              memory,
            });
            activeGoal = `${task.prompt}\n\n[AUTO-SAMONAPRAWA + CROSS-MODEL PIVOT ${repairAttempt + 1}/${maxRepairs}]\n${diag}`;
            continue;
          }
          break;
        }

        changedFiles = listWorktreeChanges(worktree);
        task.changedFiles = changedFiles.map((c) => (typeof c === "string" ? c : c.path));
        updateLiveActivity({
          phase: "verifying",
          stepLabelPl: `Weryfikacja: ES2019 + ESLint + Vitest (${changedFiles.length} plik(ów))…`,
          modifiedFiles: task.changedFiles,
        });
        await refreshLiveDiff(worktree.worktreePath);

        const verifyRes = await verifyRunner({
          repoRoot: root,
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
        if (!firstFailureOutput) firstFailureOutput = lastVerifyOutput;
        if (repairAttempt < maxRepairs) {
          const diag = diagnoseFailureForRetry({
            task,
            stage: verifyRes?.stage || "verify",
            errorOutput: lastVerifyOutput,
            changedFiles,
            memory,
          });
          activeGoal = `${task.prompt}\n\n[AUTO-SAMONAPRAWA PRÓBA ${repairAttempt + 1}/${maxRepairs}]\n${diag}`;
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
      } else if (touchesImmutableSecurityPath(changedFiles.map((f) => (typeof f === "string" ? f : f?.path || "")))) {
        task.status = "READY_TO_APPLY";
        task.requiresHumanSecurityApproval = true;
        task.worktreePath = worktree?.worktreePath || null;
        task.worktreeBranch = worktree?.branchName || null;
        task.worktreeBaseHead = worktree?.baseHead || null;
        task.savedDiffText = liveActivity?.liveDiffText || "";
        task.lastError = "Zmiana dotyczy chronionego pliku bezpieczeństwa/routera — auto-apply i auto-commit zablokowane, czeka na ręczne zatwierdzenie człowieka.";
        task.updatedAt = new Date().toISOString();
        state.checkpoint = null;
        state.lastSummary = `🛡 Zablokowano auto-wdrożenie pliku bezpieczeństwa: "${task.title}" — czeka w Poczekalni na zatwierdzenie człowieka.`;
      } else if (state.config.autoApplyVerified) {
        const merged = mergeWorktreesIntoRepo(root, [worktree]);
        if (merged.ok) {
          task.status = "COMPLETED";
          task.lastError = null;
          task.finishedAt = new Date().toISOString();
          task.updatedAt = task.finishedAt;
          state.checkpoint = null;
          const fileCount = merged.mergedFiles?.length || changedFiles.length;
          let commitNote = "";
          if (state.config.autoCommitVerified !== false) {
            const cRes = await commitVerifiedFilesAsync(root, merged.mergedFiles || changedFiles, task);
            if (cRes.ok && cRes.sha) {
              task.lastCommitSha = cRes.sha;
              state.lastCommitSha = cRes.sha;
              commitNote = `, commit ${cRes.sha}`;
              const syncRes = jarvisSyncer.triggerSync({
                commitSha: cRes.sha,
                taskTitle: task.title,
                changedFiles: cRes.committedPaths,
              });
              if (syncRes.triggered) {
                commitNote += ", Hot-Sync JARVIS uruchomiony";
              }
            } else if (!cRes.ok && cRes.reason && cRes.reason !== "no_safe_paths") {
              commitNote = `, commit pominięty: ${String(cRes.reason).slice(0, 80)}`;
            }
          }
          state.lastSummary = `✅ Wdrożono zweryfikowane ulepszenie: "${task.title}" (${fileCount} plik(ów)${commitNote}, 0,00 PLN).`;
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
        task.worktreePath = worktree?.worktreePath || null;
        task.worktreeBranch = worktree?.branchName || null;
        task.worktreeBaseHead = worktree?.baseHead || null;
        task.savedDiffText = liveActivity?.liveDiffText || "";
        task.lastError = null;
        task.updatedAt = new Date().toISOString();
        state.checkpoint = null;
        state.lastSummary = `Gotowe do zatwierdzenia w Poczekalni: "${task.title}" (0,00 PLN).`;
      }

      const paceSec = sawRateLimit
        ? DEFAULT_THROTTLED_PAUSE_SEC
        : Math.max(5, Math.min(Number(state.config.pauseBetweenTasksSec || DEFAULT_FAST_PAUSE_SEC), 60));
      nextAllowedRunAt = Date.now() + paceSec * 1000;
      if (task.status === "COMPLETED" || task.status === "READY_TO_APPLY") {
        if (etaStore && typeof etaStore.recordCategoryDuration === "function") {
          etaStore.recordCategoryDuration(task.category || "default", Math.max(1, Math.round((Date.now() - taskStartedAtMs) / 1000)));
        }
        state.consecutiveFailures = 0;
        if (task.status === "COMPLETED") {
          state.completedSinceSupervisor = Number(state.completedSinceSupervisor || 0) + 1;
          state.consecutiveSkipped = 0;
        }
        state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
      } else if (task.status === "SKIPPED_SAFE") {
        const isUserOrShutdownStop = /zatrzymane przez u[żz]ytkownika|przerwane przy zamykaniu|server shutdown|SIGTERM/i.test(
          String(task.lastError || ""),
        );
        if (isUserOrShutdownStop) {
          state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
        } else {
          state.consecutiveSkipped = Number(state.consecutiveSkipped || 0) + 1;
          state.consecutiveFailures = Number(state.consecutiveFailures || 0) + 1;
          if (state.consecutiveFailures >= maxConsecutiveFailures) {
            state.queueState = "STOPPED_SAFE";
            state.stoppedSafeAt = new Date().toISOString();
            state.stoppedSafeReasonPl = `Zatrzymano bezpiecznie po ${state.consecutiveFailures} nieudanych zadaniach z rzędu — sprawdź przyczynę przed wznowieniem.`;
            state.lastSummary = state.stoppedSafeReasonPl;
          } else {
            state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
          }
        }
      } else {
        state.queueState = state.config.enabled ? "IDLE" : "PAUSED_BY_USER";
      }
      const shouldAutoObserve =
        Number(state.completedSinceSupervisor || 0) >= 3 ||
        Number(state.consecutiveSkipped || 0) >= 2;
      activeWorktreePath = null;
      liveActivity = null;
      running = false;
      try {
        const nb = buildDefaultTaskNotebook(task);
        if (task.status === "COMPLETED") {
          nb.supervisorNotesPl = `Ukończono${task.lastCommitSha ? ` (commit ${task.lastCommitSha})` : ""} · model: ${task.lastModel || "free"} · pliki: ${(task.changedFiles || []).slice(0, 4).join(", ") || "bez zmian"}.`;
          nb.lastCommitSha = task.lastCommitSha || nb.lastCommitSha;
        } else if (task.status === "SKIPPED_SAFE") {
          nb.supervisorNotesPl = `Bezpiecznie pominięto: ${String(task.lastError || "").slice(0, 200)}`;
        } else if (task.status === "READY_TO_APPLY") {
          nb.supervisorNotesPl = `Gotowe w Worktree (${(task.changedFiles || []).length} plik(ów)).`;
        }
        nb.updatedAt = new Date().toISOString();
        task.notebook = nb;
      } catch { /* ignore */ }
      try { projectsLedger.reconcileWithQueueAndRepo({ queueTasks: state.tasks }); } catch { /* ignore */ }
      try {
        if (task.status === "COMPLETED") {
          weakPointsEngine.ingestTaskSuccess({
            task,
            commitSha: task.lastCommitSha || null,
            repairUsed: repairWasUsed,
            previousError: firstFailureOutput,
          });
        } else if (task.status === "SKIPPED_SAFE") {
          weakPointsEngine.ingestTaskFailure({
            task,
            stage: "verify",
            errorOutput: task.lastError || lastVerifyOutput,
            enqueueTaskFn: enqueueCustomTask,
            existingTasks: state.tasks,
          });
        }
      } catch { /* ignore */ }
      persist();
      if (shouldAutoObserve && !process.env.VITEST) {
        void runSupervisorObserve();
      }
      return { ok: true, started: true, taskStatus: task.status, status: getStatus() };
    } catch (err) {
      if (worktree) {
        try { cleanupWorktree(worktree); } catch { /* ignore */ }
        worktree = null;
      }
      activeWorktreePath = null;
      liveActivity = null;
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
    getBacklogSnapshot,
    updateTaskMeta,
    getTaskBrief,
    runSingleTaskNow,
    updateTaskNotebook,
    resetTask,
    resetSkippedTasks,
    resetSafetyBreaker,
    listChangeCards,
    applyChangeCard,
    discardChangeCard,
    markChangeReverted,
    runSelfHealNow,
    runSupervisorObserve,
    runTick,
    startScheduler,
    shutdown,
    projectsLedger,
    weakPointsEngine,
    getAllTasks: () => state.tasks.map(decorateTask),
  };
}
