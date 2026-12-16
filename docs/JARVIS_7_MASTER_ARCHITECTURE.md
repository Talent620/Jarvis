# JARVIS 7.0 — Architektura Główna (Master Architecture)

**Wersja dokumentu:** Iteracja 1 (P0–P4 + `REALTIME_VOICE`)  
**Gałąź bazowa:** `fix/real-hardware-lxqt-optiplex-polish` (punkt odniesienia: `008483d`, tag backupowy: `backup/pre-jarvis7-20261216`)

---

## 1. Zakres iteracji 1 (co zostało wdrożone, a co jest planowane)

| Obszar | Status | Główne artefakty w kodzie |
|---|---|---|
| **P0 — Backup, audyt sprzętu i baseline testów** | **Zaimplementowane i zweryfikowane** | Tag `backup/pre-jarvis7-20261216`, audyt `electron/main.cjs` + `safeStorage`, baseline Vitest |
| **P1 — Jednolita konwersacja czat ↔ głos** | **Zaimplementowane i zweryfikowane** | `src/lib/conversationSession.ts`, `src/types.ts`, `src/components/Composer.tsx`, `src/components/Conversation.tsx`, `src/App.tsx` |
| **P2 — Persistent Live Dock & praca w tle** | **Zaimplementowane i zweryfikowane (UI + E2E)** | `src/components/LiveDock.tsx`, `src/components/LiveOverlay.tsx`, `src/components/Modal.tsx`, `src/hooks/useEscape.ts`, `electron/main.cjs`, `electron/preload.cjs`, `src/styles/index.css` |
| **P3 — Kontrola Live Audio i urządzenia PipeWire/USB** | **Zaimplementowane i zweryfikowane** | `LiveDock.tsx` (`audioDevices`/`audioSetDevice`), `conversationSession.ts` (`devicechange`, `beforeunload`), ochrona `toggleMic` w `App.tsx` |
| **P4 — Trwałe zadania autonomiczne i pamięć proceduralna** | **Zaimplementowane i zweryfikowane (testy jednostkowe)** | `src/lib/autonomousTasks.ts`, `src/lib/procedureMemory.ts`, `src/lib/multiStepEngine.ts`, `src/components/AutonomousTasksSection.tsx`, `src/components/GoalStatusPanel.tsx`, `src/lib/goalVoiceBridge.ts` |
| **Profil `REALTIME_VOICE` + polityka GPU** | **Zaimplementowane i zweryfikowane** | `src/lib/modelHub.ts` (`ModelProfile`, `rankRealtimeVoiceCandidates`), `LiveOverlay.tsx` (`isModalOrDedicatedGpuPreferredForLive`) |
| **P5 — Zespoły multi-agentowe (A2A) i Skills Manager UI** | **PLANOWANE (niezaimplementowane)** | — |
| **P6 — Playwright Browser / Lab / IoT / rozszerzone moduły** | **PLANOWANE (niezaimplementowane)** | — |
| **P7 — Redesign Command Center (11 sekcji)** | **PLANOWANE (niezaimplementowane)** | — |

> **Uwaga dotycząca kompatybilności:** WERSJA `package.json` (`6.3.3`) nie została zmieniana w tej iteracji ze względu na istniejące kontrakty testowe i pakietowe.

---

## 2. Warstwy architektury JARVIS 7.0 (Iteracja 1)

```text
+-----------------------------------------------------------------------------+
| WARSTWA INTERFEJSU (React + Vite + Obsidian Studio CSS)                     |
|  App.tsx <-> Composer (Czat / Live / Hybryda) <-> Conversation (tag "głos")  |
|  LiveOverlay (tryb full | minimized w tle)  <-> LiveDock (4 narożniki/mini) |
|  GoalStatusPanel + AutonomousTasksSection (Centrum Zadań P4)                |
+--------------------------------------+--------------------------------------+
                                       |
+--------------------------------------v--------------------------------------+
| WARSTWA ORKIESTRACJI SESJI I ZADAŃ (src/lib/)                               |
|  ConversationSessionManager (pub/sub, jedno źródło prawdy czat <-> Live)    |
|  autonomousTasks.ts (jarvis.autonomousTasks.v1, max 30, checkpoint/krok)    |
|  multiStepEngine.ts (fazy + paused/shouldStop/seedRun/amendments/planHint)  |
|  procedureMemory.ts (jarvis.procedures.v1, Jaccard >= 0.6)                  |
|  modelHub.ts (ModelProfile, rankRealtimeVoiceCandidates, gpuPolicy)         |
+--------------------------------------+--------------------------------------+
                                       |
+--------------------------------------v--------------------------------------+
| WARSTWA NARZĘDZI I DESKTOP IPC (tools.ts + electron/main.cjs)               |
|  230 narzędzi w toolDefs | 62 LIVE_VOICE_CORE | 137 LIVE_VOICE_DESKTOP      |
|  Nowe: task_status (read), task_control (write), security_status (read)     |
|  Electron IPC: jarvis:live-background, jarvis:security-status, audio-*      |
+-----------------------------------------------------------------------------+
```

---

## 3. Kluczowe niezmienniki architektoniczne

1. **Jedna sesja głosowa na aplikację:** `App.tsx` i `LiveOverlay.tsx` korzystają z jednego menedżera `ConversationSessionManager` (`src/lib/conversationSession.ts`) oraz z blokady `acquireVoice("live")` / `acquireVoice("main")`. Aktywne Live blokuje kolizyjne wywołanie `toggleMic`.
2. **Brak narzutu `.sheet` dla pływającego docka:** `LiveDock.tsx` oraz `AutonomousTasksSection.tsx` nie używają klasy CSS `.sheet`, dzięki czemu nie naruszają architektury fokus-trapa modali (`Modal.tsx`).
3. **Kontrakt ES2019 (Chrome 79+):** Wszystkie nowe i zmodyfikowane pliki w `src/` unikają lookbehind regex, klas Unicode `\p{...}`, `.replaceAll()` oraz `.at()`.
4. **Nieblokujący tryb wieloetapowy:** Polecenia wieloetapowe (`plan:` / `wieloetapowo:` / przełącznik `⚡ Plan`) uruchamiają się przez `startAutonomousTask()` bez blokowania pola tekstowego (`busy` pozostaje `false` dla głównego czatu).
5. **Polityka GPU (`cloudGpuWakePolicy`):** Funkcja `rankRealtimeVoiceCandidates()` oraz `LiveOverlay.tsx` nie budzą automatycznie uśpionego Google Colab / Modal GPU, gdy polityka nie jest ustawiona na `"auto"`.
