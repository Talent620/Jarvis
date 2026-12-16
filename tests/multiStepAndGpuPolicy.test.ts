import { describe, expect, it, vi, beforeEach } from "vitest";
import { store } from "../src/lib/store";
import {
  getCloudGpuWakePolicy,
  isCloudGpuAutoWakeAllowed,
  setCloudGpuWakePolicy,
} from "../src/lib/modalControl";
import { ensureOwnerDefaultAutonomy } from "../src/lib/permissions";
import { routeOrder } from "../src/lib/brain";
import { listReadyQuickModels } from "../src/lib/modelHub";
import {
  executeMultiStepGoal,
  shouldSuggestMultiStep,
  type MultiStepItem,
} from "../src/lib/multiStepEngine";

describe("Polityka budzenia Colab / Modal GPU (cloudGpuWakePolicy)", () => {
  beforeEach(() => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      cloudGpuWakePolicy: undefined,
      colabAutoStart: true,
      unfilteredLocal: false,
      onDeviceOnly: false,
      freeMode: false,
      keys: {
        ...store.settings.keys,
        gemini: ["AI", "za", "TestKeyForRoutingCheckOnly12345"].join(""),
        modal: "tok_test_modal_123",
      },
      modalUrl: "https://example-brain.modal.run/v1",
    });
  });

  it("zachowuje legacy auto przy undefined i precyzyjnie rozróżnia tryby manual / heavy_only / auto", () => {
    expect(getCloudGpuWakePolicy({ cloudGpuWakePolicy: undefined })).toBe("auto");
    expect(isCloudGpuAutoWakeAllowed("boot", { cloudGpuWakePolicy: undefined })).toBe(true);

    expect(isCloudGpuAutoWakeAllowed("boot", { cloudGpuWakePolicy: "manual" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("readiness", { cloudGpuWakePolicy: "manual" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("voice", { cloudGpuWakePolicy: "manual" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("heavy", { cloudGpuWakePolicy: "manual" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("manual", { cloudGpuWakePolicy: "manual" })).toBe(true);

    expect(isCloudGpuAutoWakeAllowed("boot", { cloudGpuWakePolicy: "heavy_only" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("voice", { cloudGpuWakePolicy: "heavy_only" })).toBe(false);
    expect(isCloudGpuAutoWakeAllowed("heavy", { cloudGpuWakePolicy: "heavy_only" })).toBe(true);
    expect(isCloudGpuAutoWakeAllowed("manual", { cloudGpuWakePolicy: "heavy_only" })).toBe(true);
  });

  it("setCloudGpuWakePolicy ustawia cloudGpuWakePolicy i synchronizuje colabAutoStart", () => {
    setCloudGpuWakePolicy("manual");
    expect(store.settings.cloudGpuWakePolicy).toBe("manual");
    expect(store.settings.colabAutoStart).toBe(false);

    setCloudGpuWakePolicy("auto");
    expect(store.settings.cloudGpuWakePolicy).toBe("auto");
    expect(store.settings.colabAutoStart).toBe(true);
  });

  it("ensureOwnerDefaultAutonomy migruje desktop użytkownika do trybu Ręcznie", () => {
    const mem = new Map<string, string>();
    const prevLs = (globalThis as Record<string, unknown>).localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)); },
      removeItem: (k: string) => { mem.delete(k); },
    });
    try {
      store.setSettings({ cloudGpuWakePolicy: undefined, colabAutoStart: true });
      ensureOwnerDefaultAutonomy();
      expect(store.settings.cloudGpuWakePolicy).toBe("manual");
      expect(store.settings.colabAutoStart).toBe(false);
    } finally {
      if (prevLs === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal("localStorage", prevLs);
    }
  });

  it("routeOrder w trybie manual przy provider=auto nie stawia uśpionego Modal przed Gemini", () => {
    setCloudGpuWakePolicy("manual");
    store.setSettings({ provider: "auto", model: "auto" });
    const order = routeOrder([{ role: "user", content: "Napisz krótkie podsumowanie dnia" }]);
    const modalIdx = order.findIndex((x) => x.provider === "modal");
    const geminiIdx = order.findIndex((x) => x.provider === "gemini");
    expect(geminiIdx).toBeGreaterThanOrEqual(0);
    if (modalIdx >= 0) {
      expect(geminiIdx).toBeLessThan(modalIdx);
    }
  });

  it("listReadyQuickModels grupuje modele w kategorie i oznacza tryb na żądanie dla Modal", () => {
    setCloudGpuWakePolicy("manual");
    const list = listReadyQuickModels();
    const modalChoice = list.find((x) => x.kind === "modal");
    expect(modalChoice).toBeDefined();
    expect(modalChoice?.category).toBe("gpu");
    expect(modalChoice?.subtitle).toContain("na żądanie");
  });
});

describe("Silnik wieloetapowej autonomii (multiStepEngine)", () => {
  it("shouldSuggestMultiStep wykrywa złożone zadania i ignoruje krótkie pytania", () => {
    expect(shouldSuggestMultiStep("Jaka jest pogoda?")).toBe(false);
    expect(shouldSuggestMultiStep("Cześć")).toBe(false);
    expect(
      shouldSuggestMultiStep(
        "Najpierw sprawdź dokumenty w folderze, potem przeanalizuj dane i przygotuj raport końcowy",
      ),
    ).toBe(true);
    expect(
      shouldSuggestMultiStep("1. Zbadaj stan komputera\n2. Zweryfikuj logi\n3. Zapisz rekomendacje"),
    ).toBe(true);
  });

  it("executeMultiStepGoal przekazuje dowody między krokami i robi auto-korektę po błędzie", async () => {
    let step1Calls = 0;
    const promptsSeen: string[] = [];

    const snap = await executeMultiStepGoal("Sprawdź komputer i ułóż plan", {
      allowTools: true,
      maxSteps: 3,
      askPlannerFn: async () =>
        JSON.stringify({
          planSummary: "Plan 2-krokowy audytu",
          steps: [
            {
              id: "s1",
              title: "Sprawdź profil stacji roboczej",
              why: "Poznać zasoby RAM i dostępne programy",
              expectedOutcome: "Lista narzędzi i pamięć RAM",
              deps: [],
              toolHint: "workstation_profile",
            },
            {
              id: "s2",
              title: "Zaproponuj optymalizacje",
              why: "Dobrać konkretne akcje na podstawie kroku 1",
              expectedOutcome: "3 konkretne rekomendacje",
              deps: ["s1"],
            },
          ],
        }),
      runStepFn: vi.fn(async (prompt: string, step: MultiStepItem) => {
        promptsSeen.push(prompt);
        if (step.id === "s1") {
          step1Calls++;
          if (step1Calls === 1) {
            return { text: "Jako asystent AI nie mogę sprawdzić Twojego komputera.", toolsUsed: [] };
          }
          return { text: "CPU i5-3570S, 8 GB RAM, pdftotext i libreoffice dostępne.", toolsUsed: ["workstation_profile"] };
        }
        return { text: "1. Pobierz qwen2.5:3b do Ollama.", toolsUsed: [] };
      }),
    });

    expect(step1Calls).toBe(2);
    expect(snap.phase).toBe("completed");
    expect(snap.replannedCount).toBe(1);
    expect(snap.steps[0].status).toBe("retried");
    expect(snap.steps[0].toolsUsed).toContain("workstation_profile");
    expect(snap.steps[1].status).toBe("done");
    expect(promptsSeen[promptsSeen.length - 1]).toContain("CPU i5-3570S, 8 GB RAM");
    expect(snap.finalReport).toContain("### ✅ Co wykonano");
    expect(snap.finalReport).toContain("### 🔍 Zweryfikowane wyniki i dowody");
    expect(snap.finalReport).toContain("### 🧭 Co dalej / Uwagi");
  });

  it("executeMultiStepGoal reaguje na AbortSignal", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const snap = await executeMultiStepGoal("Najpierw krok 1 potem krok 2", {
      signal: ctrl.signal,
      askPlannerFn: async () => JSON.stringify({ planSummary: "Test", steps: [{ id: "s1", title: "A", deps: [] }, { id: "s2", title: "B", deps: ["s1"] }] }),
      runStepFn: async () => ({ text: "ok", toolsUsed: [] }),
    });
    expect(snap.phase).toBe("stopped");
    expect(snap.steps.every((s) => s.status === "skipped")).toBe(true);
  });

  it("executeMultiStepGoal wstrzymuje się na granicy kroku (phase='paused') przez shouldStop", async () => {
    let pauseRequested = false;
    let stepsRun = 0;

    const snap = await executeMultiStepGoal("Wykonaj audyt etapami", {
      shouldStop: () => pauseRequested,
      askPlannerFn: async () =>
        JSON.stringify({
          planSummary: "Plan 2-krokowy",
          steps: [
            { id: "s1", title: "Krok 1", deps: [] },
            { id: "s2", title: "Krok 2", deps: ["s1"] },
          ],
        }),
      runStepFn: vi.fn(async () => {
        stepsRun++;
        pauseRequested = true;
        return { text: "Krok 1 ukończony", toolsUsed: [] };
      }),
    });

    expect(stepsRun).toBe(1);
    expect(snap.phase).toBe("paused");
    expect(snap.steps[0].status).toBe("done");
    expect(snap.steps[1].status).toBe("pending");
  });

  it("executeMultiStepGoal w trybie seedRun pomija ukończone kroki i wstrzykuje poprawki użytkownika", async () => {
    const promptsSeen: string[] = [];
    const runStep = vi.fn(async (prompt: string) => {
      promptsSeen.push(prompt);
      return { text: "Krok 2 ukończony z poprawką", toolsUsed: ["add_note"] };
    });

    const pausedSeed = {
      id: "ms_seed_1",
      goal: "Analiza i notatka",
      planSummary: "Plan 2-krokowy",
      phase: "paused" as const,
      startedAt: Date.now() - 1000,
      replannedCount: 0,
      totalToolsUsed: 0,
      steps: [
        {
          id: "s1",
          index: 1,
          title: "Krok 1 już wykonany",
          deps: [],
          status: "done" as const,
          attempts: 1,
          toolsUsed: ["workstation_profile"],
          evidence: "RAM 8 GB",
        },
        {
          id: "s2",
          index: 2,
          title: "Krok 2 oczekujący",
          deps: ["s1"],
          status: "pending" as const,
          attempts: 0,
          toolsUsed: [],
        },
      ],
    };

    const snap = await executeMultiStepGoal("Analiza i notatka", {
      seedRun: pausedSeed,
      amendments: ["Uwzględnij również plik PDF z pulpitu"],
      runStepFn: runStep,
    });

    expect(runStep).toHaveBeenCalledTimes(1);
    expect(snap.phase).toBe("completed");
    expect(snap.steps[0].status).toBe("done");
    expect(snap.steps[1].status).toBe("done");
    expect(promptsSeen[0]).toContain("Uwzględnij również plik PDF z pulpitu");
  });
});
