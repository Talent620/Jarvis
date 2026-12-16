# JARVIS 7.0 — Rdzeń Autonomii i System Agentowy

## 1. Ewolucja silnika wieloetapowego (`multiStepEngine.ts` + `autonomousTasks.ts`)

W ramach P4 rozszerzono dotychczasowy silnik `executeMultiStepGoal` o trwałe zarządzanie cyklem życia zadań:

### 1.1 Stany zadania (`AutonomousTaskStatus`)
`CREATED` → `PLANNING` → `READY` → `RUNNING` ↔ `PAUSED` / `WAITING` / `RETRYING` → `VERIFYING` → `COMPLETED` | `FAILED` | `CANCELLED` | `BLOCKED` | `ROLLED_BACK`.

### 1.2 Checkpointy i wznawianie bez duplikowania pracy
- Po każdej aktualizacji kroku rekord jest zapisywany do `localStorage["jarvis.autonomousTasks.v1"]` (limit 30 ostatnich rekordów, `evidence` przycinane do 1500 znaków).
- Wstrzymanie (`pauseAutonomousTask`) współpracuje z globalnym kontrolerem `goalControl.ts` (`requestGoalPause`) i flagą `shouldStop` w `multiStepEngine.ts`, zatrzymując pętlę czysto na granicy kroku (`phase = "paused"`).
- Przy restarcie aplikacji `recoverInterruptedTasks()` w `src/main.tsx` bezpiecznie przestawia przerwane aktywne zadania na `PAUSED` z flagą `interruptedByRestart: true`.
- Wznowienie (`resumeAutonomousTask`) przekazuje zapisany `seedRun` oraz listę uwag użytkownika (`amendments`) do `executeMultiStepGoal()`, które pomija kroki już oznaczone jako `done` lub `retried`, a kroki przerwane w trakcie (`running`) przestawia z powrotem na `pending` z ostrzeżeniem anty-duplikacyjnym.

---

## 2. Pamięć proceduralna (`procedureMemory.ts`)

Moduł realizuje prostą i niezawodną pętlę uczenia procedur:
- `recordProcedureFromRun(run)` zapisuje procedurę **wyłącznie wtedy**, gdy cały przebieg zakończył się statusem `completed`, a wszystkie kroki osiągnęły `done` lub `retried` (chroni przed utrwalaniem błędnych lub urwanych ścieżek).
- Przechowywane są nazwy kroków oraz zanotowane kroki naprawcze (`recoverySteps`) w limicie do 40 procedur.
- `findSimilarProcedure(goal)` dopasowuje nowe cele po znormalizowanych słowach kluczowych (współczynnik Jaccarda ≥ 0.6) i wstrzykuje wskazówkę do planu kolejnego zadania.

---

## 3. Narzędzia autonomiczne dla agenta Live i czatu

| Narzędzie | Poziom ryzyka | Rola | Dostępność |
|---|---|---|---|
| `task_status` | `read` | Odczyt stanu bieżących lub wstrzymanych zadań wraz z opisem modelu i polityki GPU | Czat + `LIVE_VOICE_DESKTOP_TOOLS` |
| `task_control` | `write` | Uruchamianie w tle (`start`), pauza z checkpointem (`pause`), wznowienie z poprawką (`resume`), anulowanie (`cancel`) | Czat + `LIVE_VOICE_DESKTOP_TOOLS` |
| `security_status` | `read` | Audyt `safeStorage`, jądra Linux i `mitigations=off` | Czat + `LIVE_VOICE_DESKTOP_TOOLS` |

---

## 4. Zakres planowany (P5 — niezrealizowany w iteracji 1)

W kolejnych iteracjach zaplanowano (obecnie nie zaimplementowane):
- formalne zespoły wyspecjalizowanych subagentów (Planner / Researcher / Executor / Reviewer) z komunikacją A2A,
- harmonogram zadań cyklicznych z niezależnym kolektorem zdarzeń.
