# ADR-0018 — JARVIS Autonomy & Command Center 3.0

- **Status:** proposed
- **Data:** 2026-12-07
- **Autor:** Antigravity
- **Decyzja właściciela:** Właściciel zlecił doprowadzenie JARVISA do poziomu jednolitego, autonomicznego systemu zarządzania wszystkimi silnikami AI/GPU, rozmową LIVE, realnym saldem Google Colab Compute Units i bezpiecznymi aktualizacjami bez tworzenia duplikatów istniejących modułów (`MISSION: JARVIS AUTONOMY & COMMAND CENTER 3.0`).

## Kontekst
1. W aplikacji istniało wiele rozproszonych modułów kontroli (`colabConnect.ts`, `colabAutoLauncher.ts`, `colabTelemetry.ts`, `modalControl.ts`, `liveVoice.ts`, `voiceLoop.ts`, `forgeClient.ts`, `autoUpdater.ts`, `electron/local-*.cjs`), brakowało jednak jednego centralnego rejestru cyklu życia silników (`START` / `STOP` / `RESTART` z blokadą jednoinstancyjną) oraz centralnego nadzorcy autonomii.
2. W `colabTelemetry.ts` saldo Google Colab Compute Units było ograniczone wyłącznie do ręcznej kalibracji lub lokalnej estymacji — bez integracji z oficjalnym `colab usage` (`google-colab-cli`) przez bezpieczne `execFile` i bez rozróżnienia źródeł (`cli_real` / `manual` / `unknown`).
3. W `LiveOverlay.tsx` oraz nawigacji brakowało ścisłej separacji ról (`Audio ≠ Mózg AI ≠ STT ≠ TTS`), kolejki bezpiecznej zmiany modelu na granicy tury, zunifikowanego panelu `JARVIS COMMAND CENTER 3.0` oraz trybu aktualizacji `stage` z atomowym rollbackiem `.AppImage.bak` / OTA i jawnym potwierdzeniem instalacji `.deb`.

## Decyzja
1. **Centralny `EngineManager` (`src/lib/engineManager.ts`) + restartowalne daemony Electrona (`electron/local-live.cjs`, `local-forge.cjs`, `local-ollama.cjs`):**
   - Jeden rejestr 9 silników (`colab`, `modal`, `gemini-live`, `ollama`, `jarvis-live`, `whisper-stt`, `tts`, `forge`, `antigravity`) ze stanami `OFF / STARTING / READY / BUSY / ERROR`, opóźnieniem, licznikiem błędów, blokadą jednoinstancyjną (`single-flight` mutex) oraz automatycznym fallbackiem.
   - Funkcja `getLiveConversationTopology()` rygorystycznie oddziela silnik Audio od Mózgu AI, STT i TTS (w trybie `gemini` nigdy nie przypisuje rozmowy do Google Colab).
   - Lokalne daemony Electrona rozdzielają restartowalne `stop()` (nie ustawia `closed = true`) od końcowego `close()`.
2. **Centralny `AutonomousSupervisor` (`src/lib/autonomousSupervisor.ts`, `src/lib/permissions.ts`):**
   - Wprowadzono trzy profile (`SAFE`, `OPERATOR`, `AUTONOMOUS`) przy pełnym zachowaniu nieusuwalnych reguł `RiskGuard` (pola haseł, numery alarmowe, płatności, wiadomości wychodzące, Polkit/zmiany uprawnień).
   - Dodano globalne sterowanie `STOP` / `PAUZA` / `WZNÓW`, routing zadań + opt-in `Smart CU Saver`, pamięć ostatnich sprawnych modeli, ograniczoną pętlę samonaprawy (maks. 2 próby w oknie 3 min + failover) oraz auto-stop bezczynnych zasobów GPU.
3. **Google Colab — prawdziwe saldo CLI & 11-etapowe połączenie (`electron/colab-auto.cjs`, `src/lib/colabTelemetry.ts`, `src/lib/colabAutoLauncher.ts`):**
   - Dodano `colabCliUsage` i `colabCliListSessions` oparte wyłącznie na `execFile` bez powłoki z usuwaniem ANSI i redakcją tokenów.
   - `colabTelemetry.ts` rozróżnia źródła salda (`cli_real` / `manual` / `configured_budget` / `unknown`), wylicza czas pozostały wyłącznie na podstawie rzeczywistej stawki `CU/h` z CLI (zero zmyślonych stawek GPU), obsługuje alarmy `25% / 15% / 10%` oraz opcjonalny auto-stop GPU.
   - `colabAutoLauncher.ts` realizuje 11-krokowy start 1-klik z priorytetem ponownego użycia działającego runtime'u, weryfikacją rzeczywistej odpowiedzi (`/v1/chat/completions`), klasyfikacją wygasłej autoryzacji i odzyskiwaniem utraconego tunelu bez duplikowania maszyn.
4. **Live Command Center HUD + Zunifikowany ekran `JarvisCommandCenter` (`src/components/LiveOverlay.tsx`, `JarvisCommandCenter.tsx`, `CommandRail.tsx`, `App.tsx`, `selfManifest.ts`):**
   - Przebudowano `LiveOverlay.tsx` o pasek `Live Command Center` (wszystkie metryki Audio/Mózg/STT/TTS, GPU/VRAM, TTFT/TTFA, saldo Colab, 9 przycisków akcji) oraz kolejkę zmiany modelu na granicy tury (`queueOrRunModelSwitch`) bez regresji `BargeInController`.
   - Dodano jeden ekran `JARVIS COMMAND CENTER 3.0` integrujący Supervisora, wszystkie 9 silników, saldo i 11-step launcher Colaba oraz `Auto Update 3.0`.
5. **Auto Update 3.0 & Rollback (`electron/updater-native.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `src/lib/updater.ts`, `autoUpdater.ts`, `liveUpdate.ts`, `UpdateModal.tsx`):**
   - Rozbudowano tryby o `"auto" | "stage" | "notify"`, weryfikację SHA-256 i ochronę TOCTOU, potwierdzoną instalację `.deb` (`pkexec apt-get install`), wykrywanie `requiresFullApk` (`minNativeBuild`) oraz atomowy rollback `.AppImage.bak` i OTA (`rollbackLiveUpdateToBuiltin`).

## Konsekwencje i weryfikacja
- **Zgodność Chrome 79 / ES2019 (Samsung S9):** kod w `src/` pozbawiony lookbehind i Unicode property escapes.
- **Weryfikacja:** automatyczna bramka `npm run memory:check` (`secret-scan`, `lint`, `vitest run` wraz z 4 nowymi zestawami testów, `tsc -b && vite build`) oraz testy na rzeczywistym procesie/FS (`execFile` na wykonywalnym stubie `colab`, lokalny HTTP daemon `local-forge.cjs`, atomowa podmiana i rollback `.AppImage.bak` oraz walidacja `.deb` w systemie plików). Zewnętrzne API Google MCP/OAuth i GitHub Releases oraz `pkexec` były w środowisku bezgłowym zamockowane.
