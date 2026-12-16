# JARVIS 7.0 — Raport Wdrożeniowy (Implementation Report)

## 1. Zakres zrealizowanych zmian (Iteracja 1: P0–P4 + REALTIME_VOICE)

### Nowe pliki źródłowe i komponenty
1. `src/lib/conversationSession.ts` — globalny store pub/sub (`ConversationSessionManager`), hook `useConversationSessionState()`, kontrola widoku (`full | dock | mini`), pozycje docka (`br | bl | tr | tl`), wykrywanie zmian urządzeń `devicechange`, czyszczenie sesji w `beforeunload` oraz mostek Electrona `setLiveBackgroundActive`.
2. `src/lib/autonomousTasks.ts` — rejestr trwałych zadań autonomicznych (`jarvis.autonomousTasks.v1`, limit 30 rekordów, przycinanie `evidence` do 1500 znaków), integracja z `goalControl` (`beginGoalRun`, `requestGoalPause`, `requestGoalStop`), `recoverInterruptedTasks()`, `describeTaskForVoice()`, `handleAutonomousTaskCommand()`.
3. `src/lib/procedureMemory.ts` — pamięć proceduralna (`jarvis.procedures.v1`, limit 40 procedur), zapisująca wyłącznie w pełni ukończone przebiegi (`phase === "completed"` i wszystkie kroki `done` lub `retried`) oraz wyszukująca podobne procedury (`findSimilarProcedure` dla podobieństwa tokenów Jaccard ≥ 0.6).
4. `src/components/LiveDock.tsx` — pływający dock Live (`.jld-root`), wskaźnik poziomu audio w pętli `requestAnimationFrame` przez `subscribeLevel()`, przyciski Wycisz/Pauza/Zakończ, przełączanie pozycji/trybu mini/pełny widok oraz menu wyboru mikrofonów i głośników na desktopie.
5. `src/components/AutonomousTasksSection.tsx` — sekcja Centrum Zadań w panelu `GoalStatusPanel.tsx` umożliwiająca podgląd etapów, wstrzymanie, wznowienie z opcjonalną poprawką planu (`amendment`), anulowanie oraz czyszczenie zakończonych rekordów.

### Zmodyfikowane moduły istniejące
- `src/App.tsx`:
  - zunifikowany punkt wejścia `openLive(view, mode)` i `endLiveSession()`,
  - globalny skrót klawiaturowy `Ctrl+Shift+L` (start w Docku lub zakończenie aktywnego Live),
  - ochrona `toggleMic()` podczas aktywnego Live,
  - integracja `handleAutonomousTaskCommand(text, "chat")` przed obsługą starszego `isGoalProgressRequest`,
  - nieblokujące uruchamianie zadań wieloetapowych przez `startAutonomousTask()` poza blokadą `busy`,
  - `<Composer>` z trybami `💬 Czat | 🎧 Live | ⚡ Hybryda` i przyciskiem `ROZMOWA LIVE` / `Zakończ Live`,
  - `<LiveOverlay minimized={liveSession.view !== "full"} onMinimize={...} />`, tagowanie transkryptów `channel: "voice"`,
  - montaż `<LiveDock />` poza granicą `ScreenBoundary`.
- `src/components/LiveOverlay.tsx`: tryb minimalizacji bez niszczenia aktywnej sesji audio, warunkowe wyłączenie `useModalFocusTrap(!minimized)` i `useEscape(..., !minimized)`, przycisk `⤓ Do docka`, rejestracja `registerLiveController`, publikacja stanu faz i narzędzi, synchronizacja czat ↔ głos, obsługa pauzy/wznowienia oraz preferencji GPU dla Live.
- `src/components/Modal.tsx` i `src/hooks/useEscape.ts`: opcjonalny parametr `enabled = true` umożliwiający bezinwazyjne zwinięcie `LiveOverlay` do docka z oddaniem fokusu i klawisza `Escape` aplikacji.
- `src/lib/multiStepEngine.ts` i `src/components/MultiStepCard.tsx`: dodano fazę `"paused"`, opcje `shouldStop`, `seedRun`, `amendments`, `planHint`.
- `src/lib/modelHub.ts`: profil `REALTIME_VOICE` i deterministyczny ranking `rankRealtimeVoiceCandidates()`.
- `src/lib/tools.ts`, `src/lib/permissions.ts`, `src/lib/toolSelector.ts`, `src/lib/liveVoice.ts`: narzędzia `task_status` (`read`), `task_control` (`write`), `security_status` (`read`).
- `electron/main.cjs`, `electron/preload.cjs`, `src/lib/desktop.ts`: kanały IPC `jarvis:live-background` (`webContents.setBackgroundThrottling(!isLive)`) oraz `jarvis:security-status`.
- `src/styles/index.css`: sekcja Obsidian Studio (`.jld-*`, `.conv-mode-*`, `.composer-live-*`, `.voice-channel-tag`, wariant jasny `body.theme-light`, reguły mobilne `@media (max-width: 720px)`, `prefers-reduced-motion`).

---

## 2. Wyniki weryfikacji statycznej, jednostkowej i E2E

- **Skan sekretów:** `node scripts/secret-scan.mjs --all` → **PASS** (`✅ Skan sekretów: czysto.`)
- **Linter:** `npm run lint` (`eslint .`) → **0 errors, 1 warning** (przedistniejący warning `ProviderId` w `tests/zeroTouchGatewayChaos.test.ts`).
- **Build produkcyjny:** `npm run build` (`tsc -b && vite build`) → **PASS** (`built in 15.30s`).
- **Baseline Vitest (przed zmianami, `scratch/baseline-vitest.txt`):**  
  `11 failed | 438 passed (449 test files)`, `23 failed | 3923 passed (3946 tests)`, czas `564.53s`.
- **Pełny Vitest po wdrożeniu JARVIS 7.0 (`scratch/jarvis7-vitest.txt`):**  
  `6 failed | 447 passed (453 test files)`, `6 failed | 3996 passed (4002 tests)`, czas `155.10s`.  
  Porównanie `diff` błędów względem `baseline-vitest.txt` wykazało **0 nowych regresji**.
  Pozostałe 6 przedistniejących niepowodzeń pochodzi wyłącznie ze starszych plików z baseline: `colabModalParityAndPermissions.test.ts`, `jarvisV633AsarPackaging.test.ts`, `manual.test.ts`, `modalMigrationGuard.test.ts` (`ImpulsCenter.tsx`), `sheetFocusTrapAndToast.test.ts` (`35 vs 34`), `trueDesktopAutonomyAudit.test.ts` (`qterminal`).
- **Nowe zestawy testowe dodane w tej iteracji (wszystkie PASS):**
  - `tests/conversationSession.test.ts`: **15/15 PASS**
  - `tests/autonomousTasks.test.ts`: **19/19 PASS**
  - `tests/realtimeVoiceRouting.test.ts`: **7/7 PASS**
  - `tests/jarvis7ToolsCompleteness.test.ts`: **5/5 PASS**
  - `tests/multiStepAndGpuPolicy.test.ts`: **10/10 PASS** (rozszerzono o 2 testy `shouldStop` i `seedRun`)
- **Real-hardware E2E (`scratch/test-jarvis7-live.mjs` na `DISPLAY=:0`):**
  - `Ctrl+Shift+L` otwiera `JARVIS LIVE DOCK`, a `pactl list source-outputs` rejestruje strumień `Chromium input` (`bin: "electron"`, `media.name: "RecordStream"`, `muted: "no"`).
  - Kliknięcie zakładki `Autonomia` w `CommandRail` oraz zamknięcie okna przez `Escape` utrzymuje widoczny `JARVIS LIVE DOCK` (status `Słucham`, `Gemini 4 Live`) i aktywny strumień mikrofonu.
  - Ponowne `Ctrl+Shift+L` kończy sesję, zamyka dock i całkowicie zwalnia mikrofon (`audioAfterEnd.rawLen === 0`).

---

## 3. Ograniczenia oraz rzeczy poza zakresem tej iteracji

- **Prywatność i bezpieczeństwo `safeStorage` na LXQt:** `electron.safeStorage.isEncryptionAvailable()` zwraca `false` (`backend: "basic_text"`). Nie zmieniano konfiguracji systemu operacyjnego — wydano zalecenie instalacji i odblokowania keyringu (`gnome-keyring` / KWallet).
- **Flaga jądra `mitigations=off`:** Wykryta w `/proc/cmdline` na badanym sprzęcie; nie modyfikowano GRUB-a automatycznie (pozostawiono jako rekomendację manualną).
- **`jarvis-live` (:3230):** `JarvisLiveClient` nie udostępnia dynamicznej aktualizacji sufiksu instrukcji systemowych w trakcie trwającej sesji (obsługiwane jest to dla `gemini` Live oraz `ConversationLoop`).
- **Funkcje celowo odłożone na kolejne iteracje (P5–P7):** zespoły wieloagentowe/A2A, graficzny Skills Manager, rozbudowa modułów ImPULS/Playwright/IoT w oddzielnych panelach, globalny redesign Command Center (11 sekcji), a także zadania z zewnątrz samego kodu Jarvisa (dobór/instalacja osobnej przeglądarki lub spolszczenie samego IDE Antigravity).
