// === Pakiet wiedzy: JARVIS Forge 10.0 & Autonomiczna Inżynieria Oprogramowania (SWE 2026) ===
// Ładowany lokalnie do src/lib/knowledge.ts (<1 ms, offline, 100% ES2019 safe).
import type { Insight } from "../knowledge";

export const FORGE_AUTONOMOUS_ENGINEERING_KNOWLEDGE: Insight[] = [
  {
    title: "Architektura JARVIS Forge 10.0",
    tags: "forge jarvis kuznia ide okno worktree daemon matrix prompt ochronny autopilot",
    body: "JARVIS Forge 10.0 to osobna kuźnia kodowania AI (okno #forge, serwer 127.0.0.1:3220) łącząca 9 silników, Auto-Router Złożoności, demona pracy w tle w izolowanych Git worktree, 5 Stałych Promptów Ochronnych oraz politykę prywatności EOG / Private Client Repo.",
  },
  {
    title: "Auto-Router Złożoności Modeli w Forge",
    tags: "forge router zlozonosc jaki model ktory model wybor automatyczny koszt oszczednosc",
    body: "Auto-Router ocenia trudność zadania (Proste / Średnie / Złożone, 0–100 pkt) i typ intencji (szybka poprawka, funkcja, UI, błąd, architektura, audyt bezpieczeństwa, code review, arena). Proste zmiany kieruje na darmowego Qwen4 35B, by oszczędzać limit Google AI Ultra na ciężką inżynierię.",
  },
  {
    title: "Darmowe modele 0.00 PLN w Forge",
    tags: "forge darmowy free 0 zl qwen opencode qwen4 nemotron cohere nim ollama",
    body: "Za 0.00 PLN masz Qwen4 35B A3B (OpenCode CLI i Qwen Code CLI przez NVIDIA NIM ×2 w rotacji) do codziennego kodowania oraz 4-rolny Forge Free Mesh Autopilot z niezależnym recenzentem Cohere Command-A. Dla tajnego kodu klienta polityka Private Client Repo używa wyłącznie lokalnej Ollamy.",
  },
  {
    title: "Claude 5.5 Ultra w Forge (Opus vs Sonnet)",
    tags: "forge claude opus sonnet ultra kiedy uzywac architektura bezpieczenstwo refactor",
    body: "Claude Sonnet 5.5 High (Google AI Ultra) daje najczystszy kod produkcyjny TypeScript/React/Electron i precyzyjne testy. Claude Opus 5.5 High służy do najtrudniejszej architektury wieloplikowej, audytów bezpieczeństwa IPC/OAuth i nieoczywistych błędów współbieżności.",
  },
  {
    title: "Gemini 4 Ultra w Forge (Neon vs Hydrogen vs Orchestrator)",
    tags: "forge gemini neon hydrogen orchestrator antigravity ultra ui algorytm planowanie",
    body: "Gemini 4 Neon High jest błyskawicznym agentem do UI/CSS i nawigacji po repozytorium. Gemini 4 Hydrogen High specjalizuje się w algorytmach, matematyce, parserach i optymalizacji wydajności. Gemini Pro Orchestrator Neon koordynuje wdrożenia End-to-End w wielu warstwach.",
  },
  {
    title: "Codex Review i Arena 3 Modeli w Forge",
    tags: "forge codex review arena porownanie diff regresja opinia multi model",
    body: "OpenAI Codex CLI (ChatGPT Sub) ma dedykowany tryb codex review do rygorystycznej oceny zmian Git i wykrywania ukrytych regresji. Arena uruchamia do 3 niezależnych silników równolegle w bezpiecznym trybie tylko do odczytu, porównując ich diagnozy.",
  },
  {
    title: "Sterowanie Forge w Rozmowie na Żywo (Live Voice)",
    tags: "forge glos live voice zlecenie komenda otworz status zastosuj latke worktree",
    body: "W rozmowie na żywo możesz zlecić zadanie mówiąc np. „zleć w Forge: popraw walidację”, zapytać „jaki model w Forge do audytu IPC”, sprawdzić „status Forge”, otworzyć „osobne okno Forge” lub po potwierdzeniu wdrożyć gotową łatkę przez „zastosuj zmiany z Forge”.",
  },
  {
    title: "Izolacja Git Worktree i Demon Tła Forge",
    tags: "forge worktree demon tlo bezpiecznie kwarantanna rollback konflikt",
    body: "Każde zadanie tła uruchamia się w osobnym katalogu git worktree z kolejką maxConcurrent=1 (ochrona 8 GB RAM). Przed oznaczeniem jako READY_TO_APPLY walidator sprawdza sekrety, kontrakt ES2019 i CSS Zero-Blur — w razie naruszenia trafia do QUARANTINED_SAFE bez dotykania głównego repo.",
  },
  {
    title: "SWE-bench: Lokalizacja przyczyny źródłowej",
    tags: "kodowanie bug debug przyczyna zrodlowa architektura naprawa swe bench warstwa",
    body: "Autonomiczny inżynier namierza błąd w warstwie domenowej lub źródle danych za pomocą grafu zależności — nigdy nie maskuje objawu warunkiem w UI. Przed edycją sprawdza sygnatury typów i miejsca wywołań (callers), chroniąc sąsiednie moduły.",
  },
  {
    title: "SWE-bench: Reprodukcja i minimalny chirurgiczny diff",
    tags: "kodowanie diff reprodukcja minimalny kontrakt refactor czysty kod",
    body: "Dobra poprawka zaczyna się od reprodukcji problemu i jest minimalnym, chirurgicznym diffem. Nie przepisuje się całych plików bez potrzeby ani nie usuwa istniejących eksportów, tras API, kanałów IPC czy atrybutów data-testid (Prawo Hyruma).",
  },
  {
    title: "SWE-bench: Świętość testów i testy regresyjne",
    tags: "kodowanie testy regresja vitest asercja jakosc weryfikacja dowod",
    body: "Nigdy nie osłabiaj ani nie usuwaj istniejących testów, żeby wymusić zielony wynik. Napraw prawdziwą przyczynę w kodzie, dopisz test regresyjny dla wykrytego błędu i nigdy nie deklaruj sukcesu bez rzeczywistego dowodu z wykonania.",
  },
  {
    title: "Reguła Anty-Pętli przy trudnym debugowaniu",
    tags: "debug petla hipoteza nieudane proby eskalacja blad strategia",
    body: "Po dwóch nieudanych próbach na tym samym błędzie obowiązuje twardy zakaz powtarzania podobnej łatki. Należy cofnąć założenie o jedną warstwę głębiej, zweryfikować realne dane wejściowe i wyjściowe albo zmienić strategię / eskalować na mocniejszy model.",
  },
  {
    title: "Odporność brzegowa: null, timeout, wyścigi i wycieki",
    tags: "kodowanie async timeout abortcontroller race condition timer pamiec blad",
    body: "Kod produkcyjny obsługuje null/undefined, błędy sieci, jawne timeouty z AbortController, ochronę przed wyścigami asynchronicznymi oraz czyste zwalnianie timerów, strumieni i nasłuchów. W systemach lokalnych należy chronić pamięć RAM i unikać zbędnych procesów równoległych.",
  },
  {
    title: "Bezpieczeństwo IPC, shell: false i Zero wycieków",
    tags: "bezpieczenstwo electron ipc shell false env sekret owasp injection",
    body: "Każde wywołanie podprocesu musi używać shell: false i sanityzowanego środowiska bez kluczy API. W aplikacjach desktopowych i webowych sekrety żyją wyłącznie w procesie głównym/serwerowym, ścieżki przechodzą przez realpathSync, a dane z repo traktuje się jako niezaufane.",
  },
  {
    title: "Kontrakt ES2019 i CSS Zero-Blur / Skia-Safe",
    tags: "es2019 chrome s9 css blur oklab skia wydajnosc frontend kompatybilnosc",
    body: "W kodzie src/ obowiązuje ES2019 (bez lookbehind, klas Unicode \\p{...}, flagi /u, .replaceAll i .at), aby zachować kompatybilność z Chrome 79. W stylach src/styles/ zakazane są backdrop-filter: blur, interpolacje in oklab/oklch i selektory :has(/:where(.",
  },
  {
    title: "Niezależna bramka krytyka SWE-Review",
    tags: "review krytyk jakosc weryfikacja cross model commit audyt",
    body: "Drugi niezależny model (np. Cohere Command-A albo Codex Review) powinien sprawdzać diff po implementacji pod kątem kompletności celu, regresji kontraktów, wycieków sekretów, zgodności ze stylem repozytorium i realnego pokrycia testami.",
  },
];
