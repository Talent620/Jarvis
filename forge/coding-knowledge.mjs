/**
 * JARVIS FORGE 10.0 — Autonomiczna Wiedza Inżynierska (SWE-bench Verified / ACI Playbook 2026).
 *
 * Zwięzłe, wysokowydajne reguły operacyjne wstrzykiwane do ról wewnętrznych Forge
 * (Architect / Developer / Debugger / Reviewer) oraz do agentów CLI pracujących w izolowanych worktree.
 */

export const ARCHITECT_SWE_PLAYBOOK = [
  "Playbook SWE-bench (Architektura):",
  "1. Lokalizacja przyczyny źródłowej: namierz defekt w warstwie domenowej lub źródle danych z grafu zależności — nigdy nie maskuj objawu warunkiem w UI.",
  "2. Ochrona kontraktów (Prawo Hyruma): zachowaj istniejące eksporty ESM/TS, trasy HTTP, kanały IPC i atrybuty data-testid.",
  "3. Planuj od weryfikacji: każdy etap musi kończyć się deterministycznym dowodem (test, typecheck, lint lub weryfikacja stanu pliku).",
].join("\n");

export const DEVELOPER_SWE_PLAYBOOK = [
  "Playbook SWE-bench (Inżynieria Kodu):",
  "1. Kontekst przed edycją: sprawdź sygnatury typów i miejsca wywołań (callers), aby zmiana nie złamała sąsiednich modułów.",
  "2. Chirurgiczny diff i odporność brzegowa: obsługuj null/undefined, timeouty, AbortController, wyścigi asynchroniczne, zwalnianie timerów oraz shell: false.",
  "3. Świętość testów: nigdy nie usuwaj ani nie osłabiaj istniejących asercji — dla naprawianego błędu dopisz test regresyjny.",
].join("\n");

export const DEVELOPER_COMPACT_SWE_PLAYBOOK = [
  "Playbook SWE: 1) Sprawdź sygnatury i callers przed edycją. 2) Minimalny diff, obsłuż null/timeout/shell:false. 3) Nie osłabiaj testów; napraw źródło błędu.",
].join("\n");

export const DEBUGGER_ANTI_LOOP_PLAYBOOK = [
  "Reguła Anty-Pętli SWE (Debugger):",
  "- Po 2 nieudanych próbach na tym samym błędzie ZAKAZ powtarzania podobnej łatki — cofnij założenie o jedną warstwę głębiej, zweryfikuj realne dane wejściowe/wyjściowe i zależności modułów.",
].join("\n");

export const REVIEWER_SWE_PLAYBOOK = [
  "Playbook SWE-Review (Bramka Krytyka):",
  "- Weryfikuj 100% punktów celu, brak utraconych eksportów, kompatybilność ES2019 w src/, brak backdrop-filter: blur / in oklab / :has( w src/styles/, zero wycieków sekretów oraz realne pokrycie testami.",
].join("\n");

export const CLI_HARNESS_SWE_PLAYBOOK = [
  "[PLAYBOOK AUTONOMICZNEJ INŻYNIERII SWE 2026]",
  "1. Namierz przyczynę źródłową w właściwej warstwie (sprawdź typy i wywołujących) — nie maskuj objawu w UI.",
  "2. Zreprodukuj błąd lub zdefiniuj warunek brzegowy przed edycją; rób minimalny, chirurgiczny diff.",
  "3. Obsługuj null/undefined, timeouty, AbortController, zwalnianie zasobów i uruchamiaj podprocesy z shell: false.",
  "4. Nie usuwaj ani nie osłabiaj istniejących testów — po zmianie zweryfikuj regresję lub podaj uczciwie czego nie uruchomiono.",
  "5. Anty-pętla: po 2 nieudanych próbach zmień hipotezę i sprawdź warstwę niżej zamiast powtarzać tę samą łatkę.",
  "[KONIEC PLAYBOOKA SWE]",
].join("\n");

export const SYSTEM_DIAGNOSTICS_PLAYBOOK = [
  "Szybka diagnostyka systemowa (Linux/Ubuntu):",
  "- Dysk: 'df -h' pokaże użycie partycji, 'du -sh *' zidentyfikuje największe katalogi.",
  "- Procesy: 'top' lub 'htop' permitlovi monitorować użycie CPU i pamięci przez procesy w czasie rzeczywistym.",
  "- RAM: 'free -m' wyświetli zużycie pamięci RAM i swap w megabajtach.",
  "- Sieć: 'ip a' pokaże interfejsy sieciowe, 'ss -tulpn' wyświetli otwarte porty.",
].join("\n");

export const JARVIS_SHORTCUTS_PLAYBOOK = [
  "Skróty klawiszowe JARVIS:",
  "- Ctrl+K: Otwiera listę poleceń i wyszukiwarkę kontekstu.",
  "- Ctrl+Shift+P: Otwiera paletę poleceń (Command Palette).",
  "- Ctrl+Shift+L: Otwiera/zamyka panel logów oraz konsolę deweloperską.",
].join("\n");

export const ES2019_COMPATIBILITY_PLAYBOOK = [
  "Kompatybilność ES2019 (Chrome 79) — bezpieczne zamienniki:",
  "- Zamiast lookbehind (?<=...): użyj grupy przechwytującej i wycinaj prefiks, np. 'abc'.replace(/(a)b/, '$1') zamiast /(?<=a)b/.",
  "- Zamiast .replaceAll(): użyj .replace(/wzorzec/g, ...) z flagą globalną.",
  "- Zamiast .at(): użyj tablicy[i] z normalizacją, np. arr[i < 0 ? arr.length + i : i].",
  "- Zamiast \\p{L} (Unicode property): użyj jawnych zakresów [\\u00C0-\\u024F] lub listy znaków.",
].join("\n");

/**
 * Zwraca skondensowany blok wiedzy inżynierskiej dopasowany do roli agenta Forge.
 *
 * Uwaga: JARVIS_SHORTCUTS_PLAYBOOK nie jest dołączany do playbooków ról (developer/architect/debugger/reviewer/cli),
 * ponieważ dotyczy on wyłącznie interfejsu użytkownika (UI) i skrótów klawiszowych agenta UI.
 * Role te operują w kontekście backendu/CLI/autonomicznych procesów, gdzie skróty UI nie mają zastosowania.
 */
export function getSwePlaybookForRole(role, { compact = false, isPivotOrDebug = false } = {}) {
  const key = String(role || "").trim().toLowerCase();
  if (key === "architect" || key === "planner") return ARCHITECT_SWE_PLAYBOOK;
  if (key === "debugger" || key === "debug") return `${compact ? DEVELOPER_COMPACT_SWE_PLAYBOOK : DEVELOPER_SWE_PLAYBOOK}\n${DEBUGGER_ANTI_LOOP_PLAYBOOK}`;
  if (key === "reviewer" || key === "review" || key === "critic") return REVIEWER_SWE_PLAYBOOK;
  if (key === "cli" || key === "harness" || key === "daemon") return CLI_HARNESS_SWE_PLAYBOOK;
  const base = compact ? DEVELOPER_COMPACT_SWE_PLAYBOOK : DEVELOPER_SWE_PLAYBOOK;
  return isPivotOrDebug ? `${base}\n${DEBUGGER_ANTI_LOOP_PLAYBOOK}` : base;
}
