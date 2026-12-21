# JARVIS 7.0 — Macierz QA (`JARVIS_UI_QA_MATRIX.md`)

Data weryfikacji: **2026-12-21**  
Środowisko: Linux Ubuntu 24.04 (`DISPLAY=:0`), Node.js, Vitest 2.1.9 (`--maxWorkers=1`), Vite 5.4.21, Google Chrome headless (`/usr/bin/google-chrome`).

> **Uczciwa uwaga o Playwright:** Pakiet `playwright` nie jest zainstalowany w projekcie ani globalnie na maszynie — nie udawano jego uruchomienia. Zrzuty ekranu i kontrole wizualne wykonano rzeczywiście przy użyciu `vite preview` + `/usr/bin/google-chrome --headless=new`, a scenariusze Multi-Window #1–#12 zweryfikowano automatycznie na rzeczywistym module `electron/window-registry.cjs` w Vitest z izolowanym katalogiem tymczasowym `userData`.

## 1. Bramki techniczne repozytorium

| Bramka / Komenda | Status | Szczegóły |
| --- | :---: | --- |
| `node --check electron/main.cjs electron/preload.cjs electron/window-registry.cjs` | **PASS** | `0` błędów składni |
| `npx vitest run --maxWorkers=1` (13 plików testowych i strażników) | **PASS** | **`13/13` plików, `197/197` testów PASS** (w tym `jarvisSovereignDesktopEvolution` `8/8`, `touchTargets` `113/113`, `jarvisForgeSovereignWorkbench` `8/8`, `jarvisForgeMatrixAndHarnesses` `8/8`, `sovereignLuxuryWowUi` `5/5`, `uiQualityGuard` `3/3`, `modalMigrationGuard` `2/2`, `interactiveSemantics` `10/10`, `jarvisV633AsarPackaging` `4/4`) |
| `npm run scan:secrets` | **PASS** | `✅ Skan sekretów: czysto.` (`0` wycieków) |
| `npm run lint` (`eslint .`) | **PASS** | `0` błędów |
| `JARVIS_LICENSE_REQUIRED=false npm run build` | **PASS** | `tsc -b && vite build` w `25,70 s`, `0` ostrzeżeń `Circular chunk` (`index` `216,33 kB`, `App` `361,16 kB`, `tools` `397,82 kB`, `ForgeWorkspace` `117,49 kB`) |
| Playwright Electron E2E | **N/A** | Brak pakietu `playwright` w środowisku |

## 2. Scenariusze Multi-Window (Etap 10.D #1–#12)

Testy w `tests/jarvisSovereignDesktopEvolution.test.ts` (rzeczywisty `electron/window-registry.cjs` + temp `userData` + symulowane `BrowserWindow`/`screen`):

| # | Scenariusz | Status | Dowód |
| ---: | --- | :---: | --- |
| 1 | Otwarcie Forge z głównego JARVIS | **PASS** | `reg.openWindow("forge", { section: "review" })` (`show: false`, `#050A09`, pełny sandbox) |
| 2 | Ponowne kliknięcie Forge | **PASS** | `reused: true`, brak drugiego okna |
| 3 | Aktywowanie istniejącego Forge | **PASS** | `show()` + `focus()` + nawigacja sekcji |
| 4 | Otwarcie drugiego modułu (`tasks`) | **PASS** | `reg.openWindow("tasks")` (`#module/tasks`) |
| 5 | Jednoczesne działanie kilku modułów (`main` + `forge` + `tasks` + `worldBrain`) | **PASS** | `listWindows().length === 4` |
| 6 | Synchronizacja stanu cross-window (bez pętli echa) | **PASS** | `broadcastSync` dostarcza do 3 innych okien, pomija nadawcę; `windowSyncBus` filtruje `WINDOW_INSTANCE_ID` |
| 7 | Zamknięcie jednego modułu (`tasks`) bez wpływu na `main` / `forge` | **PASS** | `main` i `forge` pozostają żywe (`length === 3`) |
| 8 | Ponowne otwarcie zamkniętego modułu | **PASS** | `reg.openWindow("tasks")` otwiera ponownie |
| 9 | Przywrócenie geometrii + wykrywanie odłączonego monitora | **PASS** | `clampWindowBounds` sprowadza `x: 2200` do `1366×768` |
| 10 | Aktywacja głównego okna (`focus_main`) | **PASS** | `summonMain` wywołane |
| 11 | Brak podwójnego uruchamiania usług w tle | **PASS** | `src/main.tsx` uruchamia demony wyłącznie gdy `!isChildWindow` |
| 12 | Bezpieczne zamknięcie okien modułów | **PASS** | `closeAllModuleWindows()` zapisuje `jarvis-window-registry.json` i `forge-window-state.json`, nie psuje `main` |

## 3. Weryfikacja wizualna (zrzuty rzeczywiste obejrzane przez `read_file`)

| Widok | Rozdzielczość / Skala | Plik PNG | Wynik inspekcji |
| --- | --- | --- | --- |
| JARVIS Main (BEFORE) | `1920×1080` | `jarvis-main-before-1920x1080.png` | Referencja |
| JARVIS Main (BEFORE) | `1366×768` | `jarvis-main-before-1366x768.png` | Wykryto: `.toast` zasłaniał `ROZMOWA LIVE`, górny pasek w 2 rzędach |
| JARVIS Main (AFTER) | `1920×1080` | `jarvis-main-after-1920x1080.png` | **PASS** — spójna paleta `#050A09`/`#0B1411`/`#32D989`, `Okna (1)`, czysty układ |
| JARVIS Main (AFTER) | `1648×930` | `jarvis-main-after-1648x930.png` | **PASS** — czysty pasek górny i status bar |
| JARVIS Main (AFTER) | `1600×900` | `jarvis-main-after-1600x900.png` | **PASS** — pełna czytelność, brak kolizji |
| JARVIS Main (AFTER) | `1366×768` | `jarvis-main-after-1366x768.png` | **PASS** — cały pasek `Focus … Okna (1) · Pokaz WOW · Jak używać?` w 1 rzędzie, zero kolizji `.toast` |
| JARVIS Main (AFTER) | `1600×900` (`110%`) | `jarvis-main-after-scale110.png` | **PASS** — wygenerowany i zweryfikowany |
| JARVIS Main (AFTER) | `1600×900` (`125%`) | `jarvis-main-after-scale125.png` | **PASS** — czytelna powiększona skala bez utraty kompozytora |
| Forge Workbench | `1920×1080` | `forge-workbench-1920x1080.png` | **PASS** — 4×1 kafelki statusu, 4-kolumnowe karty silników, 6/6 zakładek inspektora |
| Forge Workbench | `1366×768` | `forge-workbench-1366x768.png` | **PASS** — 2×2 kafelki statusu, jednorzędowy nagłówek, 6/6 zakładek inspektora |
| Moduł `#module/tasks` | `1600×900` | `jarvis-module-tasks-1600x900.png` | **PASS** — po poprawce CSS pełna szerokość okna, jasny `.smw-module-chrome`, szerokie pole `Dodaj` |
| Moduł `#module/worldBrain` | `1600×900` | `jarvis-module-worldbrain-1600x900.png` | **PASS** — pełna szerokość okna, 3 panele, czytelny komunikat o braku mostu Electron w trybie web |
| Moduł `#module/settings` | `1600×900` | `jarvis-module-settings-1600x900.png` | **PASS** — po poprawce CSS pełna szerokość okna, czytelne 2 kolumny Studio |

## 4. Testy wymagające fizycznego sprzętu (poza zakresem headless)

- Fizyczne rozmowy głosowe po polsku, barge-in i hot-plug zestawu `Jabra Link 370` w PipeWire — `NEEDS VERIFICATION` (sprzęt audio).
- Kamera / OCR na żywo w `HudVision` / `foveated` — `NEEDS VERIFICATION` (fizyczny sensor / aktywne okna użytkownika).
