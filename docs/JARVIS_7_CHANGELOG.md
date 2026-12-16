# JARVIS 7.0 — Dziennik Zmian (Changelog)

## Iteracja 1 (`backup/pre-jarvis7-20261216` → obecny stan gałęzi `fix/real-hardware-lxqt-optiplex-polish`)

> **Uwaga:** Numer wersji w `package.json` pozostał `6.3.3` ze względu na istniejące strażniki dystrybucyjne; zmiany wprowadzają architekturę **JARVIS 7.0 (P0–P4)**.

### Dodano (Nowe funkcje)
- **Globalny menedżer konwersacji i Live (`src/lib/conversationSession.ts`)**: jedno źródło prawdy dla trybów `chat | live | hybrid`, widoków `full | dock | mini`, wykrywania `devicechange`, czyszczenia w `beforeunload` oraz komunikacji z Electronem.
- **Pływający JARVIS Live Dock (`src/components/LiveDock.tsx`)**: persistent dock działający ponad wszystkimi zakładkami aplikacji (`Ctrl+Shift+L`), miernik poziomu mikrofonu w `requestAnimationFrame`, kontrola wyciszenia/pauzy/końca, przełączanie pozycji w 4 narożnikach i trybu mini, przełącznik urządzeń audio USB/PCI (`PipeWire`).
- **Nieblokujący rdzeń zadań autonomicznych (`src/lib/autonomousTasks.ts` + `src/components/AutonomousTasksSection.tsx`)**: wykonywanie zadań wieloetapowych w tle bez blokowania pola czatu, checkpointy po krokach (limit 30 zadań, `evidence` ≤ 1500 znaków), pauza na granicy kroku, wznawianie z poprawkami (`amendments`), odzyskiwanie przerwanych zadań przy starcie (`recoverInterruptedTasks`) oraz pełne sterowanie głosem i czatem (`handleAutonomousTaskCommand`).
- **Pamięć proceduralna (`src/lib/procedureMemory.ts`)**: automatyczne zapamiętywanie w pełni ukończonych przebiegów (`completed` + wszystkie kroki `done`/`retried`) i podpowiadanie sprawdzonych planów przy podobnych celach (Jaccard ≥ 0.6).
- **Profil `REALTIME_VOICE` (`src/lib/modelHub.ts`)**: deterministyczny ranking silników Live z poszanowaniem `cloudGpuWakePolicy` (brak nieoczekiwanego wybudzania Colab/Modal).
- **Narzędzia i IPC:** `task_status`, `task_control`, `security_status` oraz kanały Electron IPC `jarvis:live-background` i `jarvis:security-status`.
- **Style Obsidian Studio (`src/styles/index.css`)**: dedykowane style `.jld-*`, `.conv-mode-*`, `.composer-live-*`, `.voice-channel-tag`, wariant jasny i reguły responsywne/reduced-motion bez `backdrop-filter`.
- **Testy i dokumentacja:** 4 nowe pakiety testów (`conversationSession`, `autonomousTasks`, `realtimeVoiceRouting`, `jarvis7ToolsCompleteness`), rozszerzenie `multiStepAndGpuPolicy.test.ts` oraz 11 dokumentów `docs/JARVIS_7_*.md`.

### Zmieniono (Ulepszenia)
- `src/App.tsx`: ujednolicona obsługa startu Live (`openLive`), ochrona `toggleMic`, przełącznik trybów w `Composer`, synchronizacja kanału `voice` z `LiveOverlay`, montaż `LiveDock`.
- `src/components/LiveOverlay.tsx`: obsługa trybu zminimalizowanego bez utraty połączenia audio, przycisk `⤓ Do docka`, warunkowe zwalnianie focus-trapa/Escape, przekazywanie faz narzędzi i kontekstu czat → głos.
- `src/components/Composer.tsx` & `src/components/Conversation.tsx`: tryby konwersacji i czytelny znacznik `🎙 głos`.
- `src/lib/multiStepEngine.ts` & `src/components/MultiStepCard.tsx`: dodano fazę `paused`, obsługę `shouldStop`, `seedRun`, `amendments`, `planHint`.
- `src/components/Modal.tsx` & `src/hooks/useEscape.ts`: opcjonalny parametr `enabled`.

### Naprawiono
- Usunięto nieużywany import `getCloudGpuWakePolicy` w `LiveOverlay.tsx` oraz dopasowano typ argumentów `liveRunTool` do `(name, args)`.
- Przywrócono `className="sheet live"` w `LiveOverlay.tsx`, aby zachować bezbłędną zgodność z strażnikiem `modalMigrationGuard`.
