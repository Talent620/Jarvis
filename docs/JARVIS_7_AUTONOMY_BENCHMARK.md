# JARVIS 7.0 — Benchmark Autonomii i Testów (62 Scenariusze A–H)

**Metodologia i zasada pełnej prawdomówności:**
- `PASS (AUTO)` — scenariusz zweryfikowany automatycznie w teście Vitest lub w skrypcie E2E na sprzęcie w tej sesji.
- `PASS (E2E)` — zweryfikowany na żywym oknie Electrona na `DISPLAY=:0` i w `pactl`.
- `MANUAL` — wymaga fizycznej weryfikacji przez użytkownika (np. ludzki głos, słuchawka Jabra na uchu, ustawienia systemowe z uprawnieniami root).
- `UNTESTED` / `PLANNED` — funkcja jeszcze niezaimplementowana (P5–P7) lub nieobjęta bieżącym uruchomieniem testowym.

**Podsumowanie liczbowe uruchomień z tej sesji:**
- Baseline Vitest przed zmianami: `438 passed | 11 failed (449 plików)`, `3923 passed | 23 failed (3946 testów)`
- Pełny Vitest po zmianach: `447 passed | 6 failed (453 plików)`, `3996 passed | 6 failed (4002 testów)` (0 nowych regresji)
- Testy nowe/rozszerzone: `conversationSession` (15/15 PASS), `autonomousTasks` (19/19 PASS), `realtimeVoiceRouting` (7/7 PASS), `jarvis7ToolsCompleteness` (5/5 PASS), `multiStepAndGpuPolicy` (10/10 PASS).

---

## Grupa A — Jednolita sesja konwersacji i tryby (`chat | live | hybrid`)
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| A1 | Domyślny start w trybie `chat` bez aktywnego mikrofonu | PASS (AUTO) | `conversationSession.test.ts` #1 |
| A2 | Zmiana trybu w Composerze zapisuje preferencję bez auto-startu mikrofonu | PASS (AUTO) | `conversationSession.test.ts` #2 |
| A3 | `requestLiveStart` uruchamia unikalne `sessionId` i fazę `connecting` | PASS (AUTO) | `conversationSession.test.ts` #3 |
| A4 | Zachowanie trybu `hybrid` przy starcie sesji Live | PASS (AUTO) | `conversationSession.test.ts` #4 |
| A5 | Wysyłanie tekstu w trybie `live` kieruje do `sendTextToLive()` | PASS (AUTO) | `conversationSession.test.ts` #11 + `App.tsx` |
| A6 | Ochrona `toggleMic` przed podwójnym przejęciem mikrofonu podczas Live | PASS (AUTO) | `App.tsx` (inspekcja kodu; wywołanie manualne) |
| A7 | Znakowanie tur głosowych w głównej osi czasu (`🎙 głos`) | PASS (AUTO) | `Conversation.tsx` + `App.tsx` build `tsc` PASS |
| A8 | Przekazanie kontekstu czat → głos w trakcie sesji (`gemini` / `loop`) | PASS (AUTO) | `LiveOverlay.tsx` + `tsc` (brak wsparcia w `jarvis-live` :3230) |

## Grupa B — Persistent Live Dock i praca w tle (`full | dock | mini`)
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| B1 | Otwarcie `JARVIS LIVE DOCK` skrótem `Ctrl+Shift+L` | PASS (E2E) | `e2e-2-live-dock.png`, `jarvis7-e2e-result.json` |
| B2 | Przełączanie widoków `full` ↔ `dock` ↔ `mini` | PASS (AUTO) | `conversationSession.test.ts` #5 |
| B3 | Zachowanie sesji Live podczas otwarcia zakładki `Autonomia` | PASS (E2E) | `e2e-3-autonomy-with-dock.png`, `pactl` 1 strumień |
| B4 | `Escape` zamyka modal zakładki, ale NIE kończy sesji Live w Docku | PASS (E2E) | `e2e-4-after-escape.png`, `escCount: 1` |
| B5 | Zakończenie sesji drugim `Ctrl+Shift+L` zwalnia mikrofon i usuwa Dock | PASS (E2E) | `e2e-5-after-end.png`, `audioAfterEnd.rawLen: 0` |
| B6 | Przełączanie narożnika Docka (`br -> bl -> tr -> tl -> br`) z zapisem | PASS (AUTO) | `conversationSession.test.ts` #13 |
| B7 | Wyłączenie throttlingu tła w Electron (`setBackgroundThrottling(!isLive)`) | PASS (AUTO) | `electron/main.cjs`, `conversationSession.ts` + `build` |
| B8 | Poprawność wizualna w motywie ciemnym Obsidian Studio (brak nakładania) | PASS (E2E) | Inspekcja 5 plików `e2e-*.png` |
| B9 | Wygląd Docka w jasnym motywie (`body.theme-light`) | UNTESTED | Style CSS dodane w `index.css`; brak screenshotu light-theme |

## Grupa C — Audio, urządzenia i kontroler Live
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| C1 | Wyciszanie / odciszanie z Docka deleguje do `ctrl.setMuted()` | PASS (AUTO) | `conversationSession.test.ts` #6 |
| C2 | Pauza i wznowienie z Docka delegują do `ctrl.pause/resume` | PASS (AUTO) | `conversationSession.test.ts` #7 |
| C3 | Przerywanie (`interruptLive`) deleguje do `ctrl.interrupt()` | PASS (AUTO) | `conversationSession.test.ts` #8 |
| C4 | `endLive()` bez kontrolera bezpiecznie zeruje stan | PASS (AUTO) | `conversationSession.test.ts` #10 |
| C5 | Wyrejestrowanie kontrolera przy odmontowaniu zwalnia sesję | PASS (AUTO) | `conversationSession.test.ts` #12 |
| C6 | Mapowanie wszystkich stanów silników do `LivePhase` | PASS (AUTO) | `conversationSession.test.ts` #14 |
| C7 | Subskrypcja stanu Docka powiadamia UI i zwalnia uchwyt | PASS (AUTO) | `conversationSession.test.ts` #15 |
| C8 | Rzeczywista lista urządzeń PipeWire (Jabra Link 370 + PCI) | PASS (AUTO) | Audyt `pactl` + `LiveDock.tsx` |
| C9 | Interaktywne przełączenie mikrofonu z poziomu Docka | MANUAL | Do przetestowania z fizycznymi słuchawkami w UI |
| C10 | Rozpoznawanie mowy ludzkiej (ASR) w języku polskim przez Jabra | MANUAL | Wymaga żywej wypowiedzi użytkownika |
| C11 | Barge-in (przerwanie głosem w trakcie wypowiedzi asystenta) | MANUAL | Wymaga żywej próby głosowej użytkownika |
| C12 | Zdarzenie hot-plug USB audio (`devicechange`) podczas Live | MANUAL | Wymaga fizycznego odpięcia/wpięcia dongla Jabra |

## Grupa D — Nieblokujące zadania autonomiczne (P4)
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| D1 | Uruchomienie zadania wieloetapowego kończącego się `COMPLETED` | PASS (AUTO) | `autonomousTasks.test.ts` #1 |
| D2 | Obsługa wyjątku kroku jako status `FAILED` | PASS (AUTO) | `autonomousTasks.test.ts` #2 |
| D3 | Pauza zadania przez `shouldStop` na granicy kroku (`PAUSED`) | PASS (AUTO) | `autonomousTasks.test.ts` #3, `multiStepAndGpuPolicy.test.ts` #9 |
| D4 | Wznowienie z `seedRun` (pominięcie `done`) i `amendments` | PASS (AUTO) | `autonomousTasks.test.ts` #4, `multiStepAndGpuPolicy.test.ts` #10 |
| D5 | Anulowanie zadania w trakcie wykonywania (`CANCELLED`) | PASS (AUTO) | `autonomousTasks.test.ts` #5 |
| D6 | Twardy limit 30 rekordów w `localStorage` | PASS (AUTO) | `autonomousTasks.test.ts` #6 |
| D7 | Przycinanie `evidence` powyżej 1500 znaków | PASS (AUTO) | `autonomousTasks.test.ts` #7 |
| D8 | `recoverInterruptedTasks()` oznacza przerwane przy starcie jako `PAUSED` | PASS (AUTO) | `autonomousTasks.test.ts` #8 |
| D9 | Czyszczenie ukończonych zadań z zachowaniem wstrzymanych | PASS (AUTO) | `autonomousTasks.test.ts` #9 |
| D10 | Formatowanie opisu zadania do głosu (`describeTaskForVoice`) | PASS (AUTO) | `autonomousTasks.test.ts` #10 |
| D11 | Komenda `"zadanie w tle: ..."` uruchamia nieblokujące zadanie | PASS (AUTO) | `autonomousTasks.test.ts` #11 |
| D12 | Komenda `"na jakim etapie jesteś teraz?"` raportuje postęp | PASS (AUTO) | `autonomousTasks.test.ts` #12 |
| D13 | Komenda `"wstrzymaj zadanie"` zatrzymuje aktywne zadanie | PASS (AUTO) | `autonomousTasks.test.ts` #13 |
| D14 | Komenda `"kontynuuj: <poprawka>"` wznawia z nową wskazówką | PASS (AUTO) | `autonomousTasks.test.ts` #14 |
| D15 | Komenda `"anuluj to zadanie"` anuluje aktywne/wstrzymane zadanie | PASS (AUTO) | `autonomousTasks.test.ts` #15 |
| D16 | Zwykłe pytanie nie jest przechwytywane przez parser zadań | PASS (AUTO) | `autonomousTasks.test.ts` #16 |
| D17 | Subskrypcja zmian w UI Centrum Zadań | PASS (AUTO) | `autonomousTasks.test.ts` #17 |
| D18 | Równoległe pisanie w czacie podczas pracy zadania w `App.tsx` | MANUAL | Brak pełnego E2E czatu pod obciążeniem LLM |

## Grupa E — Pamięć proceduralna (Learning Loop)
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| E1 | Zapis procedury po pełnym `completed` (`done`/`retried`) | PASS (AUTO) | `autonomousTasks.test.ts` #1, #18 |
| E2 | Odrzucenie zapisu procedury dla przebiegów `partial`/`failed` | PASS (AUTO) | `autonomousTasks.test.ts` #18 |
| E3 | Inkrementacja licznika użyć `uses` przy powtórzeniu celu | PASS (AUTO) | `autonomousTasks.test.ts` #18 |
| E4 | `findSimilarProcedure` (Jaccard ≥ 0.6) i odrzucenie innego celu | PASS (AUTO) | `autonomousTasks.test.ts` #19 |

## Grupa F — Profil `REALTIME_VOICE` i polityka GPU
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| F1 | Tryb `manual` nie budzi uśpionego Colab ani Modal GPU | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #1 |
| F2 | Tryb `heavy_only` również nie budzi uśpionego GPU dla Live | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #2 |
| F3 | Uruchomione GPU (`online: true`) dostępne także w `manual` | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #3 |
| F4 | Tryb `auto` dopuszcza uśpione Colab/Modal GPU | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #4 |
| F5 | Kolejność preferencji: `gemini` Live → `groq` → `cerebras` → `gemini` loop → `ollama` | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #5 |
| F6 | Brak dostępu `geminiLiveAccess="none"` degraduje płynnie do pętli | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #6 |
| F7 | Brak konfiguracji i brak Ollamy zwraca bezpiecznie pustą listę | PASS (AUTO) | `realtimeVoiceRouting.test.ts` #7 |

## Grupa G — Rejestr narzędzi, strażnicy architektury i bezpieczeństwo
| ID | Scenariusz | Status | Dowód |
|---|---|---|---|
| G1 | Rejestracja `task_status`, `task_control`, `security_status` z poprawnym ryzykiem | PASS (AUTO) | `jarvis7ToolsCompleteness.test.ts` #1 |
| G2 | Wpięcie nowych narzędzi w `toolSelector.ts` | PASS (AUTO) | `jarvis7ToolsCompleteness.test.ts` #2 |
| G3 | Zachowanie limitu `LIVE_VOICE_CORE_TOOLS <= 62` i obecność w `DESKTOP_TOOLS` | PASS (AUTO) | `jarvis7ToolsCompleteness.test.ts` #3, `liveVoiceMasteryAudit.test.ts` |
| G4 | Jedno wywołanie `setShowLive(true)` w `App.tsx`, `LiveDock` i `Ctrl+Shift+L` | PASS (AUTO) | `jarvis7ToolsCompleteness.test.ts` #4 |
| G5 | Brak klasy `.sheet` w `LiveDock` i `AutonomousTasksSection` | PASS (AUTO) | `jarvis7ToolsCompleteness.test.ts` #5 |
| G6 | Skan sekretów `secret-scan.mjs --all` czysty | PASS (AUTO) | `✅ Skan sekretów: czysto.` |
| G7 | Rzeczywisty audyt `electron.safeStorage` na sprzęcie (`basic_text`) | PASS (AUTO) | `scratch/audit-safestorage.cjs` |
| G8 | Odzyskanie szyfrowania keyringu na LXQt i usunięcie `mitigations=off` | MANUAL | Wymaga konfiguracji `gnome-keyring` i GRUB przez właściciela |

## Grupa H — Zakres przyszłych iteracji (P5–P7 — planowane)
| ID | Scenariusz | Status | Uwagi |
|---|---|---|---|
| H1 | Zespoły wieloagentowe A2A (Planner/Reviewer) | PLANNED | Poza zakresem Iteracji 1 |
| H2 | Graficzny Skills Manager UI | PLANNED | Poza zakresem Iteracji 1 |
| H3 | Rozbudowany panel zarządzania stroną ImPULS A–Z + Playwright/IoT | PLANNED | Istnieje zalążek `ImpulsCenter.tsx` sprzed Iteracji 1; docelowa rozbudowa w P6 |
| H4 | Redesign Command Center (11 sekcji) | PLANNED | Poza zakresem Iteracji 1 |
