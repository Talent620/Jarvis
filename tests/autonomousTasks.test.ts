import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelAutonomousTask,
  clearAutonomousTasksForTests,
  describeTaskForVoice,
  getAutonomousTask,
  handleAutonomousTaskCommand,
  listAutonomousTasks,
  pauseAutonomousTask,
  recoverInterruptedTasks,
  removeFinishedAutonomousTasks,
  resumeAutonomousTask,
  setAutonomousTaskExecutorForTests,
  startAutonomousTask,
  subscribeAutonomousTasks,
  waitForAutonomousTask,
  type AutonomousTaskExecutor,
} from "../src/lib/autonomousTasks";
import {
  clearProceduresForTests,
  findSimilarProcedure,
  listStoredProcedures,
  recordProcedureFromRun,
} from "../src/lib/procedureMemory";
import type { MultiStepRunSnapshot } from "../src/lib/multiStepEngine";

function makeSnapshot(
  goal: string,
  phase: MultiStepRunSnapshot["phase"] = "completed",
  stepsOverride?: MultiStepRunSnapshot["steps"],
): MultiStepRunSnapshot {
  const now = Date.now();
  return {
    id: `ms_${now}_${Math.random().toString(36).slice(2, 6)}`,
    goal,
    planSummary: "Plan testowy",
    phase,
    startedAt: now - 500,
    finishedAt: phase === "completed" || phase === "partial" || phase === "stopped" ? now : undefined,
    replannedCount: 0,
    totalToolsUsed: 2,
    finalReport: phase === "completed" ? "Raport końcowy OK" : undefined,
    steps: stepsOverride || [
      {
        id: "s1",
        index: 1,
        title: "Zbierz dane systemowe",
        why: "Audyt",
        expectedOutcome: "Raport",
        deps: [],
        status: phase === "paused" ? "done" : "done",
        attempts: 1,
        toolsUsed: ["workstation_profile"],
        evidence: "CPU OK",
      },
      {
        id: "s2",
        index: 2,
        title: "Przygotuj podsumowanie",
        why: "Synteza",
        expectedOutcome: "Wnioski",
        deps: ["s1"],
        status: phase === "paused" ? "pending" : "done",
        attempts: phase === "paused" ? 0 : 1,
        toolsUsed: ["add_note"],
        evidence: phase === "paused" ? undefined : "Notatka zapisana",
      },
    ],
  };
}

describe("JARVIS 7.0 — Trwałe zadania autonomiczne i pamięć proceduralna (P4)", () => {
  const mem = new Map<string, string>();

  beforeEach(() => {
    mem.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    });
    clearAutonomousTasksForTests();
    clearProceduresForTests();
    setAutonomousTaskExecutorForTests(null);
  });

  afterEach(() => {
    setAutonomousTaskExecutorForTests(null);
    clearAutonomousTasksForTests();
    clearProceduresForTests();
    vi.unstubAllGlobals();
  });

  it("1. startAutonomousTask wykonuje plan, przechodzi w COMPLETED i zapisuje procedurę", async () => {
    const exec: AutonomousTaskExecutor = async (goal, opts) => {
      const snap = makeSnapshot(goal, "completed");
      opts?.onUpdate?.({ ...snap, phase: "executing" });
      return snap;
    };
    setAutonomousTaskExecutorForTests(exec);

    const rec = startAutonomousTask("Przeprowadź audyt sprzętu i zapisz raport", { origin: "chat" });
    const done = await waitForAutonomousTask(rec.id);

    expect(done?.status).toBe("COMPLETED");
    expect(done?.toolCalls).toBe(2);
    expect(done?.checkpoints).toBeGreaterThanOrEqual(1);
    expect(listStoredProcedures().length).toBe(1);
    expect(listStoredProcedures()[0].steps).toEqual(["Zbierz dane systemowe", "Przygotuj podsumowanie"]);
  });

  it("2. błąd w executorze ustawia status FAILED i komunikat awaryjny", async () => {
    const exec: AutonomousTaskExecutor = async (goal, opts) => {
      opts?.onUpdate?.(makeSnapshot(goal, "executing"));
      throw new Error("Brak dostępu do sieci");
    };
    setAutonomousTaskExecutorForTests(exec);

    const rec = startAutonomousTask("Pobierz dane giełdowe");
    const finished = await waitForAutonomousTask(rec.id);
    expect(finished?.status).toBe("FAILED");
    expect(finished?.run?.finalReport).toContain("Brak dostępu do sieci");
    expect(listStoredProcedures().length).toBe(0);
  });

  it("3. pauseAutonomousTask sygnalizuje shouldStop i przełącza zadanie w PAUSED", async () => {
    let releaseStep!: () => void;
    const gate = new Promise<void>((r) => {
      releaseStep = r;
    });

    const exec: AutonomousTaskExecutor = async (goal, opts) => {
      opts?.onUpdate?.(makeSnapshot(goal, "executing"));
      await gate;
      const stopped = Boolean(opts?.shouldStop?.());
      return makeSnapshot(goal, stopped ? "paused" : "completed");
    };
    setAutonomousTaskExecutorForTests(exec);

    const rec = startAutonomousTask("Długi przegląd dokumentów");
    expect(pauseAutonomousTask(rec.id)).toBe(true);
    expect(getAutonomousTask(rec.id)?.status).toBe("PAUSED");

    releaseStep();
    const after = await waitForAutonomousTask(rec.id);
    expect(after?.status).toBe("PAUSED");
  });

  it("4. resumeAutonomousTask przekazuje seedRun oraz nową poprawkę (amendments)", async () => {
    let seenSeedId = "";
    let seenAmendments: string[] = [];

    const seed = makeSnapshot("Przygotuj raport finansowy", "paused");
    const exec: AutonomousTaskExecutor = async (goal, opts) => {
      if (!opts?.seedRun) {
        return seed;
      }
      seenSeedId = opts.seedRun.id;
      seenAmendments = opts.amendments || [];
      return makeSnapshot(goal, "completed");
    };
    setAutonomousTaskExecutorForTests(exec);

    const rec = startAutonomousTask("Przygotuj raport finansowy");
    const first = await waitForAutonomousTask(rec.id);
    expect(first?.status).toBe("PAUSED");

    const resumed = resumeAutonomousTask(rec.id, { amendment: "dodaj też faktury PDF" });
    expect(resumed).not.toBeNull();
    const done = await waitForAutonomousTask(rec.id);

    expect(done?.status).toBe("COMPLETED");
    expect(done?.resumedCount).toBe(1);
    expect(seenSeedId).toBe(seed.id);
    expect(seenAmendments).toEqual(["dodaj też faktury PDF"]);
  });

  it("5. cancelAutonomousTask przerywa aktywne zadanie ze statusem CANCELLED", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });

    setAutonomousTaskExecutorForTests(async (goal, opts) => {
      opts?.onUpdate?.(makeSnapshot(goal, "executing"));
      await gate;
      return makeSnapshot(goal, opts?.signal?.aborted ? "stopped" : "completed");
    });

    const rec = startAutonomousTask("Zadanie do anulowania");
    expect(cancelAutonomousTask(rec.id)).toBe(true);
    expect(getAutonomousTask(rec.id)?.status).toBe("CANCELLED");

    release();
    const after = await waitForAutonomousTask(rec.id);
    expect(after?.status).toBe("CANCELLED");
  });

  it("6. rejestr zadań utrzymuje twardy limit 30 rekordów", async () => {
    setAutonomousTaskExecutorForTests(async (goal) => makeSnapshot(goal, "completed"));
    for (let i = 0; i < 35; i++) {
      const rec = startAutonomousTask(`Zadanie numer ${i}`);
      await waitForAutonomousTask(rec.id);
    }
    expect(listAutonomousTasks().length).toBe(30);
  });

  it("7. zapis do localStorage ucina evidence powyżej 1500 znaków", async () => {
    const huge = "A".repeat(2400);
    setAutonomousTaskExecutorForTests(async (goal) =>
      makeSnapshot(goal, "completed", [
        {
          id: "s1",
          index: 1,
          title: "Krok z dużym wynikiem",
          deps: [],
          status: "done",
          attempts: 1,
          toolsUsed: [],
          evidence: huge,
        },
      ]),
    );

    const rec = startAutonomousTask("Test obcięcia evidence");
    await waitForAutonomousTask(rec.id);

    const stored = listAutonomousTasks().find((t) => t.id === rec.id);
    const ev = stored?.run?.steps[0].evidence || "";
    expect(ev.length).toBe(1500);
    expect(ev.length).toBeLessThanOrEqual(1500);
  });

  it("8. recoverInterruptedTasks oznacza porzucone aktywne zadania jako PAUSED z interruptedByRestart", () => {
    mem.set(
      "jarvis.autonomousTasks.v1",
      JSON.stringify([
        {
          id: "task_old_run",
          goal: "Przerwana analiza po zamknięciu okna",
          origin: "chat",
          status: "RUNNING",
          priority: "normal",
          createdAt: Date.now() - 5000,
          updatedAt: Date.now() - 2000,
          amendments: [],
          resumedCount: 0,
          checkpoints: 1,
          toolCalls: 1,
        },
        {
          id: "task_old_done",
          goal: "Ukończone wcześniej",
          origin: "chat",
          status: "COMPLETED",
          priority: "normal",
          createdAt: Date.now() - 10000,
          updatedAt: Date.now() - 9000,
          amendments: [],
          resumedCount: 0,
          checkpoints: 2,
          toolCalls: 2,
        },
      ]),
    );

    const recovered = recoverInterruptedTasks();
    expect(recovered).toBe(1);

    const taskRun = getAutonomousTask("task_old_run");
    expect(taskRun?.status).toBe("PAUSED");
    expect(taskRun?.interruptedByRestart).toBe(true);
    expect(getAutonomousTask("task_old_done")?.status).toBe("COMPLETED");
  });

  it("9. removeFinishedAutonomousTasks usuwa ukończone/anulowane, zostawiając PAUSED", () => {
    mem.set(
      "jarvis.autonomousTasks.v1",
      JSON.stringify([
        {
          id: "t1",
          goal: "Gotowe",
          origin: "chat",
          status: "COMPLETED",
          priority: "normal",
          createdAt: 1,
          updatedAt: 2,
          amendments: [],
          resumedCount: 0,
          checkpoints: 1,
          toolCalls: 0,
        },
        {
          id: "t2",
          goal: "Anulowane",
          origin: "chat",
          status: "CANCELLED",
          priority: "normal",
          createdAt: 1,
          updatedAt: 2,
          amendments: [],
          resumedCount: 0,
          checkpoints: 1,
          toolCalls: 0,
        },
        {
          id: "t3",
          goal: "Wstrzymane",
          origin: "chat",
          status: "PAUSED",
          priority: "normal",
          createdAt: 1,
          updatedAt: 2,
          amendments: [],
          resumedCount: 0,
          checkpoints: 1,
          toolCalls: 0,
        },
      ]),
    );

    expect(removeFinishedAutonomousTasks()).toBe(2);
    expect(listAutonomousTasks().map((t) => t.id)).toEqual(["t3"]);
  });

  it("10. describeTaskForVoice buduje zrozumiały komunikat ze statusem, modelem i polityką GPU", () => {
    const snap = makeSnapshot("Sprawdź logi i wyślij raport", "paused");
    const desc = describeTaskForVoice(
      {
        id: "t_voice",
        goal: "Sprawdź logi i wyślij raport",
        origin: "voice",
        status: "PAUSED",
        priority: "normal",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        amendments: [],
        resumedCount: 0,
        checkpoints: 1,
        toolCalls: 1,
        run: snap,
      },
      { modelLabel: "gemini-2.5-flash", gpuPolicy: "manual" },
    );

    expect(desc).toContain("Sprawdź logi");
    expect(desc).toContain("krok 2 z 2");
    expect(desc).toContain("Ukończone: 1. Pozostało: 1.");
    expect(desc).toContain("gemini-2.5-flash");
    expect(desc).toContain("Ręcznie");
  });

  it("11. handleAutonomousTaskCommand: komenda 'zadanie w tle:' uruchamia zadanie", async () => {
    setAutonomousTaskExecutorForTests(async (goal) => makeSnapshot(goal, "completed"));
    const res = await handleAutonomousTaskCommand("zadanie w tle: posprzątaj pulpit", "voice");
    expect(res.handled).toBe(true);
    expect(res.taskId).toBeTruthy();
    expect(res.text).toContain("posprzątaj pulpit");
    await waitForAutonomousTask(res.taskId!);
  });

  it("12. handleAutonomousTaskCommand: 'na jakim etapie jesteś' zwraca opis bieżącego zadania", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    setAutonomousTaskExecutorForTests(async (goal, opts) => {
      opts?.onUpdate?.(makeSnapshot(goal, "executing"));
      await gate;
      return makeSnapshot(goal, "completed");
    });

    const rec = startAutonomousTask("Audyt sieci LAN", { origin: "voice" });
    const statusRes = await handleAutonomousTaskCommand("na jakim etapie jesteś teraz?", "voice");
    expect(statusRes.handled).toBe(true);
    expect(statusRes.taskId).toBe(rec.id);
    expect(statusRes.spokenText).toContain("Audyt sieci LAN");

    release();
    await waitForAutonomousTask(rec.id);
  });

  it("13. handleAutonomousTaskCommand: 'wstrzymaj zadanie' zatrzymuje aktywne zadanie", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    setAutonomousTaskExecutorForTests(async (goal, opts) => {
      opts?.onUpdate?.(makeSnapshot(goal, "executing"));
      await gate;
      return makeSnapshot(goal, opts?.shouldStop?.() ? "paused" : "completed");
    });

    const rec = startAutonomousTask("Skanowanie faktur");
    const pauseRes = await handleAutonomousTaskCommand("wstrzymaj na chwilę to zadanie", "voice");
    expect(pauseRes.handled).toBe(true);
    expect(getAutonomousTask(rec.id)?.status).toBe("PAUSED");

    release();
    await waitForAutonomousTask(rec.id);
  });

  it("14. handleAutonomousTaskCommand: 'kontynuuj: dodaj PDF' wznawia z poprawką", async () => {
    let seenAmendments: string[] = [];
    setAutonomousTaskExecutorForTests(async (goal, opts) => {
      if (!opts?.seedRun) return makeSnapshot(goal, "paused");
      seenAmendments = opts.amendments || [];
      return makeSnapshot(goal, "completed");
    });

    const rec = startAutonomousTask("Analiza folderu dokumentów");
    await waitForAutonomousTask(rec.id);
    expect(getAutonomousTask(rec.id)?.status).toBe("PAUSED");

    const resumeRes = await handleAutonomousTaskCommand("kontynuuj: dodaj też skany PDF", "voice");
    expect(resumeRes.handled).toBe(true);
    expect(resumeRes.text).toContain("dodaj też skany PDF");
    await waitForAutonomousTask(rec.id);
    expect(seenAmendments).toEqual(["dodaj też skany PDF"]);
  });

  it("15. handleAutonomousTaskCommand: 'anuluj zadanie' przerywa wstrzymane lub aktywne zadanie", async () => {
    setAutonomousTaskExecutorForTests(async (goal) => makeSnapshot(goal, "paused"));
    const rec = startAutonomousTask("Raport dzienny");
    await waitForAutonomousTask(rec.id);

    const cancelRes = await handleAutonomousTaskCommand("anuluj to zadanie", "chat");
    expect(cancelRes.handled).toBe(true);
    expect(getAutonomousTask(rec.id)?.status).toBe("CANCELLED");
  });

  it("16. handleAutonomousTaskCommand zwraca handled=false dla zwykłych pytań użytkownika", async () => {
    const res = await handleAutonomousTaskCommand("Jaka jest dzisiaj pogoda w Krakowie?", "chat");
    expect(res.handled).toBe(false);
  });

  it("17. subscribeAutonomousTasks powiadamia o dodaniu i zmianach zadań", async () => {
    setAutonomousTaskExecutorForTests(async (goal) => makeSnapshot(goal, "completed"));
    const counts: number[] = [];
    const unsub = subscribeAutonomousTasks((list) => counts.push(list.length));
    const rec = startAutonomousTask("Test subskrypcji");
    await waitForAutonomousTask(rec.id);
    unsub();
    expect(counts.some((n) => n >= 1)).toBe(true);
  });

  it("18. procedureMemory zapisuje tylko ukończone przebiegi i ignoruje częściowe/błędne", () => {
    const partial = makeSnapshot("Audyt systemu", "partial", [
      { id: "s1", index: 1, title: "Krok 1", deps: [], status: "done", attempts: 1, toolsUsed: [] },
      { id: "s2", index: 2, title: "Krok 2", deps: ["s1"], status: "failed", attempts: 1, toolsUsed: [] },
    ]);
    expect(recordProcedureFromRun(partial)).toBeNull();
    expect(listStoredProcedures().length).toBe(0);

    const ok = makeSnapshot("Sprawdź pamięć RAM oraz dysk komputera", "completed", [
      {
        id: "s1",
        index: 1,
        title: "Odczytaj profil stacji",
        deps: [],
        status: "retried",
        attempts: 2,
        toolsUsed: ["workstation_profile"],
        recoveryNote: "Przełączono na lokalne narzędzie",
      },
      { id: "s2", index: 2, title: "Zapisz wynik", deps: ["s1"], status: "done", attempts: 1, toolsUsed: [] },
    ]);
    const saved1 = recordProcedureFromRun(ok);
    const saved2 = recordProcedureFromRun(ok);
    expect(saved1).not.toBeNull();
    expect(saved2?.uses).toBe(2);
    expect(saved2?.recoverySteps[0]).toContain("Odczytaj profil stacji");
  });

  it("19. findSimilarProcedure znajduje podobną procedurę (>=0.6 Jaccard) i ignoruje inny cel", () => {
    recordProcedureFromRun(makeSnapshot("Sprawdź pamięć RAM oraz dysk komputera", "completed"));
    const hint = findSimilarProcedure("Sprawdź pamięć RAM dysk komputera");
    const unrelated = findSimilarProcedure("Zamów pizzę na wieczór");
    expect(hint).toContain("Sprawdzona wcześniej procedura");
    expect(hint).toContain("Zbierz dane systemowe");
    expect(unrelated).toBeNull();
  });
});
