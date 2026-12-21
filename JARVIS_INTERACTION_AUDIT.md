# JARVIS 7.0 — Audyt Interakcji i Narzędzi (`JARVIS_INTERACTION_AUDIT.md`)

Data audytu: **2026-12-21**  
Zakres: kontrolki globalnego shella, nawigacji, okien Multi-Window, Forge Workbench oraz szyny narzędzi (`CapabilityGateway` + `toolStatusStore`).  
Zasada rzetelności: akcje destrukcyjne, płatności i wysyłki nie były wywoływane na realnych danych użytkownika — testowano je przez izolowane testy jednostkowe/integracyjne i mocki `BrowserWindow` w Vitest.

## 1. Tabela kontrolek i akcji UI

| Ekran | Kontrolka | Akcja | Backend / API | Stan | Wynik testu |
| --- | --- | --- | --- | --- | --- |
| Global Shell (`CommandRail`) | `nav-item-<id>` | Otwiera moduł (w osobnym oknie wg preferencji lub w bieżącym) | `openModuleSmart` → `jarvis:window-open` / router | `WORKING` | PASS (`jarvisSovereignDesktopEvolution.test.ts`, `adaptiveCommandCenter.test.ts`) |
| Global Shell (`CommandRail`) | `nav-detach-<id>` (`↗`) | Otwiera obsługiwany moduł w nowym oknie Electron | `openModuleWindowOnPc` → `jarvis:window-open` | `WORKING` | PASS (`nav-detach-forge` testowany; brak na `chat`/`live`) |
| Global Shell (`CommandRail`) | Menu kontekstowe (PPM na module) | „Otwórz w bieżącym oknie” / „Otwórz w nowym oknie ↗” / „Ulubione” / „Jak używać?” | `onOpenScreen` / `onOpenInNewWindow` / `toggleFavorite` | `WORKING` | PASS (`nav-context-menu`, `nav-ctx-open-window`) |
| Global Shell (`CommandRail`) | `rail-collapse-btn` / `rail-hide-btn` | Zwijanie do ikon / całkowite ukrycie menu (`Ctrl+B` / `Ctrl+Shift+B`) | `adaptiveLayout.ts` | `WORKING` | PASS (`adaptiveCommandCenter.test.ts`) |
| Global Shell (`CommandRail`) | `rail-windows-btn` | Otwiera `WindowManagerPopover` | `setShowWindowManager(true)` | `WORKING` | PASS (build + integracja) |
| Global Strip (`App.tsx`) | `preset-btn-*` (`Focus..Developer`) | Przełącza układ paneli | `applyLayoutPreset` → `windowSyncBus` | `WORKING` | PASS (`adaptiveCommandCenter.test.ts`, zrzuty AFTER) |
| Global Strip (`App.tsx`) | `strip-windows-btn` (`Okna (N)`) | Otwiera Menedżer Okien | `WindowManagerPopover` | `WORKING` | PASS (zrzuty `1920/1648/1600/1366`) |
| Global Strip (`App.tsx`) | `strip-theme-cycle-btn` | Przełącza motyw `Szafir / Obsidian / Daylight` | `store.setSettings({ theme })` | `WORKING` | PASS (`sovereignLuxuryWowUi.test.ts`) |
| Global Strip (`App.tsx`) | `strip-wow-showcase-btn` | Otwiera `ShowcaseWorkspace` | `openScreen("showcase")` | `WORKING` | PASS (`App.tsx` + build) |
| Status Bar (`WorkspaceStatusBar`) | `statusbar-windows-btn` | Otwiera Menedżer Okien | `WindowManagerPopover` | `WORKING` | PASS (zrzuty AFTER) |
| Status Bar (`WorkspaceStatusBar`) | `statusbar-autoconnect-pill` | Odświeża stan połączeń API, zgód i integracji | `runUnifiedBootAutoConnect()` | `WORKING` | PASS (istniejący shell) |
| Window Manager (`WindowManagerPopover`) | `winmgr-focus-<id>` | Aktywuje wybrane okno bez duplikowania | `jarvis:window-focus` | `WORKING` | PASS (`window-registry.cjs` 12/12 scenariuszy) |
| Window Manager (`WindowManagerPopover`) | `winmgr-close-<id>` | Zamyka okno modułu bez zamykania `main` | `jarvis:window-close` | `WORKING` | PASS (`window-registry.cjs`) |
| Window Manager (`WindowManagerPopover`) | `winmgr-open-forge-btn` | Otwiera / aktywuje niezależne okno Forge | `jarvis:forge-open-window` | `WORKING` | PASS (`window-registry.cjs` + `main.cjs`) |
| Window Manager (`WindowManagerPopover`) | `winmgr-scale-100/110/125` | Skaluje interfejs (`data-ui-scale`) i synchronizuje między oknami | `windowRegistry.ts` → `windowSyncBus` | `WORKING` | PASS (`jarvisSovereignDesktopEvolution.test.ts`, zrzuty `scale110/125`) |
| Window Manager (`WindowManagerPopover`) | `winmgr-pref-separate` / `forge` / `restore` | Preferencje otwierania osobnych okien i przywracania sesji | `localStorage["jarvis.multiwindow.prefs.v1"]` | `WORKING` | PASS |
| Moduły (`WorkspaceLayout`) | `workspace-detach-<moduleId>` | Przycisk „Osobne okno” w nagłówku modułu | `openModuleWindowOnPc` → `jarvis:window-open` | `WORKING` | PASS (build + CSS) |
| Module Window (`ModuleWindowHost`) | `module-winmgr-btn` / `module-focus-main-btn` | Przełącza okna / aktywuje okno główne | `jarvis:window-control` / `jarvis:window-focus` | `WORKING` | PASS (zrzuty `#module/tasks`, `worldBrain`, `settings`) |
| `CommandPalette` (`Ctrl+K`) | `cmdk-input` + `Shift+Enter` | Global Search po komendach, zadaniach, projektach, historii, pamięci i zadaniach autonomicznych; `Shift+Enter` otwiera w osobnym oknie | `recallEverything` + `listAutonomousTasks` + `openModuleSmart` | `WORKING` | PASS (`jarvisSovereignDesktopEvolution.test.ts`) |
| `ContextInspectorPanel` (`NARZĘDZIA`) | `tool-diagnostics-card` / `tool-executions-card` | Pokazuje status zależności i historię uruchomień narzędzi z podglądem wyniku, błędem, czasem trwania oraz `Anuluj` / `Ponów` | `toolStatusStore.ts` | `WORKING` | PASS (`jarvisSovereignDesktopEvolution.test.ts`) |
| `Settings` (`AdaptiveUiPersonalization`) | `multiwindow-settings-card` | Preferencje Multi-Window i skala czytelności `100/110/125%` | `windowRegistry.ts` | `WORKING` | PASS (build + zrzut `#module/settings`) |
| `ForgeWorkspace` | `forge-nav-*` (7 sekcji) | Przełącza Overview / Missions / Fleet / Review / Evidence / Evolution / Providers | Stan lokalny + `forgeClient.ts` | `WORKING` | PASS (`jarvisForgeSovereignWorkbench.test.ts` 8/8) |
| `ForgeWorkspace` | `forge-preset-*` (`focus/engineering/monitoring`) | Przełącza układ 3 paneli Forge | `jarvis:pane-preset` → `WorkspaceLayout` | `WORKING` | PASS (`jarvisForgeSovereignWorkbench.test.ts`) |
| `ForgeWorkspace` | `forge-scale-110/125` | Skala typografii Forge Workbench | Klasy `.is-scale-110` / `.is-scale-125` | `WORKING` | PASS (`jarvisForgeSovereignWorkbench.test.ts`) |
| `ForgeWorkspace` | `Ctrl+Shift+P` (`forge-command-palette`) | Paleta poleceń Forge | `ForgeCommandPalette.tsx` (`<dialog>`) | `WORKING` | PASS (`jarvisForgeSovereignWorkbench.test.ts`) |
| `ForgeWorkspace` | `forge-open-window-btn` | Otwiera / fokusuje dedykowane okno `#forge` | `jarvis:forge-open-window` | `WORKING` | PASS (`jarvisForgeMatrixAndHarnesses.test.ts`, `main.cjs`) |
| `ForgeWorkspace` | `ots-apply-hot-swap-btn` / `ots-rollback-patch-btn` | Bezpieczne potwierdzenie `<dialog>` przed mutacją repozytorium | `ForgeConfirmDialog.tsx` → `forge/server.mjs` | `WORKING` | PASS (bez destrukcji plików użytkownika) |
| `WorldBrainWorkspace` | `Odśwież dane` / `Zapisz fakt` | Odczyt/zapis grafu wiedzy | `omniCall` (`omni-bridge.cjs` w Electron) | `INCOMPLETE` w trybie web | Poprawnie wyświetla prawdziwy komunikat „Brak mostu desktopowego Electron (omniCall)” poza Electronem |
| `Composer` | `WYŚLIJ` / `ROZMOWA LIVE` / `Obraz` / `Plan` / `Badanie` | Przesyła wiadomość lub uruchamia rozmowę głosową | `brain.ts`, `liveVoicePro.ts` | `WORKING` | PASS (zrzuty BEFORE/AFTER; toast nie zasłania już przycisku!) |

## 2. Audyt statusu narzędzi agenta (`ToolStatus` Contract)

Wszystkie wywołania przechodzące przez `src/lib/capabilityGateway.ts` oraz `src/lib/tools.ts` raportują teraz jednolity stan cyklu życia w `src/lib/toolStatusStore.ts`:

| Stan | Znaczenie | Zweryfikowane ścieżki |
| --- | --- | --- |
| `Ready` | Zależność lub narzędzie gotowe do użycia | `listToolDiagnostics()` (Electron / Sieć / Blokada kosztów `0,00 PLN`) |
| `Running` | Operacja w trakcie wykonywania | `startToolExecution()` w `capabilityGateway.ts` i `tools.ts` |
| `Waiting` | Oczekuje na jawne potwierdzenie użytkownika (ryzyko `EXTERNAL / FINANCIAL / DESTRUCTIVE / CONSENT`) | `capabilityGateway.ts` (`APPROVAL_REQUIRED`), `tools.ts` (`!allowed`) |
| `Completed` | Zakończono z rezultatem (`outputPreview`, `durationMs`) | `completeToolExecution()` w `capabilityGateway.ts` i `tools.ts` |
| `Failed` | Błąd wykonania z czytelnym opisem (`errorDetail`) | `failToolExecution()` w `capabilityGateway.ts` i `tools.ts` |
| `Cancelled` | Przerwane przez użytkownika (`cancelToolExecution`) | Przetestowane w `jarvisSovereignDesktopEvolution.test.ts` |
| `Unavailable` | Brak narzędzia, blokada `onDeviceOnly` lub brak mostu OS | `markToolUnavailable()` w `capabilityGateway.ts` i `tools.ts` |

## 3. Znalezione i naprawione braki / błędy w trakcie audytu

1. **Puste / zbyt ciasne okna `#module/*` (`TaskHub`, `Settings`, `WorldBrain`)**: reguła `.sheet`/`.panel` jako modal przyciemniała pasek `.smw-module-chrome` i zawężała okna modułów do ~720–920 px — naprawione w `src/styles/sovereignMatrixDesktop.css` (pełna szerokość `100%`, pełna jasność paska okna, poprawny układ kolumnowy `.panel`).
2. **Kolizja powiadomień `.toast` na `1366×768`**: `.toast` w prawym dolnym rogu zasłaniał przycisk `ROZMOWA LIVE` i ikonę `Wyślij` — przeniesiony na `top: 54px; right: 20px; bottom: auto;`.
3. **Przepełnienie górnego paska `.acc-cmd-strip` na `1366×768`**: przyciski `Pokaz WOW` i `Jak używać?` wystawały poza prawą krawędź — naprawione w `@media (max-width: 1440px)` (ukryty zbędny napis `UKŁAD:`, ciaśniejsze odstępy — cały pasek mieści się w jednym rzędzie bez przewijania).
4. **5 przycisków z `minHeight: 32` w `ForgeWorkspace.tsx`**: podniesione do `minHeight: 44` zgodnie z `tests/touchTargets.test.ts` i wymogami dostępności.
5. **Duplikacja demonów tła w oknach podrzędnych**: `src/main.tsx` uruchamia teraz `initAutonomousDriveMemorySync()`, `initPcKnowledgeRadar()`, `runUnifiedBootAutoConnect()` i `verifyActiveBrainLive()` wyłącznie w oknie głównym.
