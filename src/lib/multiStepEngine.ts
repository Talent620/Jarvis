/**
 * JARVIS Multi-Step Autonomous Engine (v1.0)
 *
 * Przejrzysta pętla wieloetapowa:
 *   Planowanie (DAG) -> Wykonanie z narzędziami -> Weryfikacja -> Refleksja / Auto-Korekta -> Syntetyczny Raport
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode regex, bez .replaceAll(), bez .at().
 */
import { isDesktop } from "./desktop";

export type MultiStepStatus = "pending" | "running" | "done" | "retried" | "failed" | "skipped";

export type MultiStepPhase =
  | "planning"
  | "executing"
  | "verifying"
  | "reflecting"
  | "synthesizing"
  | "completed"
  | "partial"
  | "paused"
  | "stopped";

export interface MultiStepItem {
  id: string;
  index: number;
  title: string;
  why: string;
  expectedOutcome: string;
  deps: string[];
  toolHint?: string;
  status: MultiStepStatus;
  startedAt?: number;
  finishedAt?: number;
  durationMs?: number;
  toolsUsed: string[];
  evidence?: string;
  error?: string;
  recoveryNote?: string;
}

export interface MultiStepRunSnapshot {
  id: string;
  goal: string;
  phase: MultiStepPhase;
  planSummary: string;
  steps: MultiStepItem[];
  startedAt: number;
  finishedAt?: number;
  totalToolsUsed: number;
  verifiedSteps: number;
  replannedCount: number;
  finalReport?: string;
}

export interface MultiStepStepExecutionResult {
  text: string;
  toolsUsed?: string[];
  error?: string;
}

export type MultiStepAskPlannerFn = (goal: string, maxSteps: number) => Promise<string>;
export type MultiStepRunStepFn = (prompt: string, step: MultiStepItem, allowTools: boolean) => Promise<MultiStepStepExecutionResult>;
export type MultiStepSynthesizeFn = (goal: string, steps: MultiStepItem[]) => Promise<string>;

function foldPl(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z");
}

function makeRunId(): string {
  return `ms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function cloneSnapshot(snap: MultiStepRunSnapshot): MultiStepRunSnapshot {
  return {
    ...snap,
    steps: snap.steps.map((s) => ({
      ...s,
      deps: s.deps.slice(),
      toolsUsed: s.toolsUsed.slice(),
    })),
  };
}

/**
 * Heurystyka podpowiedzi trybu wieloetapowego dla poleceń złożonych po polsku/angielsku.
 * Nie włącza fałszywych alarmów dla krótkich pytań i prostych pojedynczych komend.
 */
export function shouldSuggestMultiStep(prompt: string): boolean {
  const raw = String(prompt || "").trim();
  if (raw.length < 28) return false;
  const f = foldPl(raw);

  if (/\b(?:krok po kroku|wieloetapow|plan dzialania|pelny audyt|od a do z)\b/.test(f)) {
    return true;
  }
  if (/\b(?:najpierw|po pierwsze)\b[\s\S]{4,}\b(?:potem|nastepnie|a potem|na koniec|na koncu|po drugie)\b/.test(f)) {
    return true;
  }
  if (/(?:^|\n)\s*1[.)]\s+[\s\S]+\n\s*2[.)]\s+/.test(raw)) {
    return true;
  }

  const actionVerbs = [
    "sprawdz",
    "przeanalizuj",
    "odczytaj",
    "przekonwertuj",
    "przygotuj",
    "zapisz",
    "znajdz",
    "porownaj",
    "stworz",
    "utworz",
    "zrob",
    "zweryfikuj",
    "podsumuj",
    "napraw",
  ];
  let matchedVerbs = 0;
  for (let i = 0; i < actionVerbs.length; i++) {
    if (new RegExp(`\\b${actionVerbs[i]}\\w*\\b`).test(f)) {
      matchedVerbs++;
    }
  }
  return matchedVerbs >= 2 && (raw.length >= 52 || /\b(?:i potem|nastepnie|oraz|a takze|plus)\b/.test(f));
}

/** Wykryj jawną odmowę typu "nie mogę..." mimo posiadania narzędzi do danego zadania. */
export function looksLikeFalseToolRefusal(text: string, step: MultiStepItem): boolean {
  if (!step.toolHint) return false;
  const f = foldPl(text);
  return (
    /(?:jako asystent ai|nie mam dostepu|nie moge bezposrednio sprawdzic|nie jestem w stanie sprawdzic)/.test(f) &&
    step.toolsUsed.length === 0
  );
}

function inferToolHintFromText(text: string): string | undefined {
  const f = foldPl(text);
  if (/\b(pdf|docx|xlsx|excel|word|arkusz|dokument)\b/.test(f)) return "desktop_doc_read";
  if (/\b(konwert|kompres|scal|polacz pdf)\b/.test(f)) return "desktop_doc_convert";
  if (/\b(zdjec|obraz|wideo|audio|ffmpeg|mp3|mp4|resize)\b/.test(f)) return "desktop_media_convert";
  if (/\b(przegladar|karty|tabs|gemini)\b/.test(f)) return "browser_tabs_list / browser_gemini_status";
  if (/\b(komputer|sprzet|ram|dysk|cpu|ollama|parametry|skille)\b/.test(f)) return "workstation_profile / hardware_health";
  if (/\b(impuls|crm|leady|kampan|platnosci|reklam)\b/.test(f)) return "impuls_*";
  if (/\b(plik|folder|katalog|szukaj)\b/.test(f)) return "desktop_search_files";
  if (/\b(ekran|okno|okna|zrzut|ocr)\b/.test(f)) return "desktop_windows_list / desktop_ocr";
  if (/\b(szukaj w sieci|research|internet|zrodla|sprawdz online)\b/.test(f)) return "web_research";
  return undefined;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const txt = String(raw || "").trim();
  const start = txt.indexOf("{");
  const end = txt.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(txt.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function buildDeterministicFallbackPlan(goal: string, maxSteps: number): { planSummary: string; steps: MultiStepItem[] } {
  const cleanGoal = String(goal || "").trim();
  const parts = cleanGoal
    .split(/(?:\r?\n\s*\d+[.)]\s*|\b(?:nastepnie|następnie|potem|a potem|na koniec|na końcu)\b|;)/i)
    .map((x) => x.replace(/^(?:najpierw|po pierwsze|i|oraz)\s+/i, "").trim())
    .filter((x) => x.length >= 6);

  const rawSlices = parts.length >= 2 ? parts.slice(0, Math.max(2, maxSteps - 1)) : [
    `Zbadaj stan wyjściowy i zbierz potrzebne dane dla zadania: ${cleanGoal}`,
    `Wykonaj główne działania lub analizę dla celu: ${cleanGoal}`,
    `Zweryfikuj uzyskane wyniki i przygotuj konkretne podsumowanie`,
  ];

  const steps: MultiStepItem[] = rawSlices.map((title, i) => ({
    id: `s${i + 1}`,
    index: i + 1,
    title: title.slice(0, 140),
    why: i === 0 ? "Zebranie prawdziwego kontekstu przed dalszymi akcjami" : "Realizacja kolejnego etapu planu",
    expectedOutcome: "Konkretny, zweryfikowany wynik lub potwierdzone dane",
    deps: i === 0 ? [] : [`s${i}`],
    toolHint: inferToolHintFromText(title) || (i === 0 ? inferToolHintFromText(cleanGoal) : undefined),
    status: "pending",
    toolsUsed: [],
  }));

  return {
    planSummary: `Plan ${steps.length}-etapowy dla zadania: ${cleanGoal.slice(0, 110)}`,
    steps,
  };
}

function normalizeAndValidateDag(items: MultiStepItem[]): MultiStepItem[] {
  const idSet = new Set(items.map((x) => x.id));
  const posMap = new Map<string, number>();
  items.forEach((x, idx) => posMap.set(x.id, idx));

  return items.map((item, idx) => ({
    ...item,
    index: idx + 1,
    deps: item.deps.filter((d) => idSet.has(d) && (posMap.get(d) ?? 999) < idx),
  }));
}

export async function buildMultiStepPlan(
  goal: string,
  opts: { askPlanner?: MultiStepAskPlannerFn; maxSteps?: number } = {},
): Promise<{ planSummary: string; steps: MultiStepItem[] }> {
  const maxSteps = Math.max(2, Math.min(8, opts.maxSteps || 6));
  const cleanGoal = String(goal || "").trim();

  if (opts.askPlanner) {
    try {
      const raw = await opts.askPlanner(cleanGoal, maxSteps);
      const parsed = extractJsonObject(raw);
      const rawSteps = parsed && Array.isArray(parsed.steps) ? parsed.steps : null;
      if (rawSteps && rawSteps.length >= 2) {
        const mapped: MultiStepItem[] = rawSteps.slice(0, maxSteps).map((item, idx) => {
          const rec = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `s${idx + 1}`;
          const title = String(rec.title || `Krok ${idx + 1}`).trim().slice(0, 160);
          const why = String(rec.why || "Realizacja celu głównego").trim().slice(0, 200);
          const expectedOutcome = String(rec.expectedOutcome || rec.expected || "Zweryfikowany wynik kroku").trim().slice(0, 200);
          const deps = Array.isArray(rec.deps)
            ? rec.deps.map((d) => String(d || "").trim()).filter(Boolean)
            : idx === 0
              ? []
              : [`s${idx}`];
          const toolHint = typeof rec.toolHint === "string" && rec.toolHint.trim()
            ? rec.toolHint.trim()
            : inferToolHintFromText(`${title} ${why}`);
          return {
            id,
            index: idx + 1,
            title,
            why,
            expectedOutcome,
            deps,
            toolHint,
            status: "pending",
            toolsUsed: [],
          };
        });
        return {
          planSummary: String(parsed?.planSummary || parsed?.summary || `Plan ${mapped.length}-etapowy`).trim(),
          steps: normalizeAndValidateDag(mapped),
        };
      }
    } catch {
      /* fallback deterministyczny ponizej */
    }
  }

  return buildDeterministicFallbackPlan(cleanGoal, maxSteps);
}

function buildStepExecutionPrompt(
  goal: string,
  step: MultiStepItem,
  completedSteps: MultiStepItem[],
  allowTools: boolean,
  isRetry = false,
  amendments: string[] = [],
): string {
  const depBlocks: string[] = [];
  for (let i = 0; i < completedSteps.length; i++) {
    const prev = completedSteps[i];
    if (prev.status === "done" || prev.status === "retried") {
      depBlocks.push(`- [Krok ${prev.index}: ${prev.title}] -> ${(prev.evidence || "").slice(0, 650)}`);
    }
  }

  return [
    `Wykonujesz KROK ${step.index} w wieloetapowym zadaniu użytkownika.`,
    `CEL GŁÓWNY: ${goal}`,
    amendments.length ? `ZMIANA OD UŻYTKOWNIKA: ${amendments.join(" | ")}` : "",
    `AKTUALNY KROK: ${step.title}`,
    `CEL KROKU (PO CO): ${step.why}`,
    `OCZEKIWANY DOWÓD: ${step.expectedOutcome}`,
    step.toolHint && allowTools ? `SUGEROWANE NARZĘDZIE: ${step.toolHint} (użyj prawdziwych narzędzi zamiast zgadywać!)` : "",
    allowTools
      ? "WYMAGANIE: Jeśli krok dotyczy sprawdzenia danych, plików, ekranu, przeglądarki, systemu lub ImPULS — WYWOŁAJ odpowiednie narzędzie i opisz wyłącznie zweryfikowane fakty."
      : "TRYB ANALIZY: Wykonaj rzetelną analizę bez zgadywania niezweryfikowanych danych zewnętrznych.",
    depBlocks.length ? `\nKONTEKST Z POPRZEDNICH KROKÓW:\n${depBlocks.join("\n")}` : "",
    step.recoveryNote ? `\nUWAGA DO WZNOWIENIA: ${step.recoveryNote}` : "",
    isRetry
      ? `\nUWAGA (AUTO-KOREKTA): Poprzednia próba nie przyniosła weryfikowalnego wyniku (${step.error || "brak narzędzia/błąd"}). Zastosuj alternatywne narzędzie lub precyzyjniejsze wywołanie i podaj konkretny wynik albo dokładny powód techniczny.`
      : "",
    "\nOdpowiedz konkretnie i zwięźle po polsku (sam wynik tego kroku + dowód).",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildFallbackPolishReport(snap: MultiStepRunSnapshot): string {
  const doneLines: string[] = [];
  const evidenceLines: string[] = [];
  const nextLines: string[] = [];

  for (let i = 0; i < snap.steps.length; i++) {
    const s = snap.steps[i];
    const icon =
      s.status === "done"
        ? "✅"
        : s.status === "retried"
          ? "🔁"
          : s.status === "failed"
            ? "⚠"
            : s.status === "skipped"
              ? "⏭"
              : "⏳";
    const toolsNote = s.toolsUsed.length ? ` _(${s.toolsUsed.join(", ")})_` : "";
    doneLines.push(`- ${icon} **Krok ${s.index}: ${s.title}**${toolsNote}`);

    if (s.evidence) {
      evidenceLines.push(`- **Krok ${s.index}:** ${s.evidence.slice(0, 420)}`);
    } else if (s.error) {
      nextLines.push(`- ⚠ **Krok ${s.index} (${s.title})** nie powiódł się: ${s.error}`);
    }
    if (s.recoveryNote) {
      nextLines.push(`- 🔁 Auto-korekta (Krok ${s.index}): ${s.recoveryNote}`);
    }
  }

  if (!nextLines.length) {
    nextLines.push(
      snap.phase === "completed"
        ? "- Wszystkie zaplanowane etapy zakończono pomyślnie."
        : "- Sprawdź kroki oznaczone powyżej i ponów w razie potrzeby.",
    );
  }

  return [
    `### ✅ Co wykonano (${snap.verifiedSteps}/${snap.steps.length} kroków)`,
    ...doneLines,
    "",
    "### 🔍 Zweryfikowane wyniki i dowody",
    ...(evidenceLines.length ? evidenceLines : ["- Brak dodatkowych dowodów tekstowych."]),
    "",
    "### 🧭 Co dalej / Uwagi",
    ...nextLines,
  ].join("\n");
}

function hasBlockingFailureInDeps(step: MultiStepItem, allSteps: MultiStepItem[]): boolean {
  for (let i = 0; i < step.deps.length; i++) {
    const dep = allSteps.find((x) => x.id === step.deps[i]);
    if (dep && (dep.status === "failed" || dep.status === "skipped")) {
      return true;
    }
  }
  return false;
}

export async function executeMultiStepGoal(
  goal: string,
  opts: {
    signal?: AbortSignal;
    shouldStop?: () => boolean;
    seedRun?: MultiStepRunSnapshot;
    amendments?: string[];
    planHint?: string;
    allowTools?: boolean;
    maxSteps?: number;
    maxRetriesPerStep?: number;
    onUpdate?: (snap: MultiStepRunSnapshot) => void;
    askPlannerFn?: MultiStepAskPlannerFn;
    runStepFn?: MultiStepRunStepFn;
    synthesizeFn?: MultiStepSynthesizeFn;
  } = {},
): Promise<MultiStepRunSnapshot> {
  const allowTools = opts.allowTools !== false;
  const maxRetriesPerStep = Math.max(0, Math.min(2, opts.maxRetriesPerStep ?? 1));
  const startedAt = opts.seedRun?.startedAt || Date.now();
  const amendments = Array.isArray(opts.amendments) ? opts.amendments : [];

  const snap: MultiStepRunSnapshot = opts.seedRun
    ? cloneSnapshot({
        ...opts.seedRun,
        phase: "executing",
        steps: opts.seedRun.steps.map((s) =>
          s.status === "running"
            ? {
                ...s,
                status: "pending",
                recoveryNote: "Przerwany w trakcie — sprawdź stan przed ponowieniem (bez duplikowania działań)",
              }
            : s,
        ),
      })
    : {
        id: makeRunId(),
        goal: String(goal || "").trim(),
        phase: "planning",
        planSummary: "Układam przejrzysty plan wieloetapowy…",
        steps: [],
        startedAt,
        totalToolsUsed: 0,
        verifiedSteps: 0,
        replannedCount: 0,
      };
  const emit = () => {
    try {
      opts.onUpdate?.(cloneSnapshot(snap));
    } catch {
      /* izoluj błąd UI */
    }
  };
  emit();

  type BrainMod = typeof import("./brain");
  let cachedBrain: BrainMod | null = null;
  const ensureBrain = async (): Promise<BrainMod> => {
    if (!cachedBrain) {
      cachedBrain = await import("./brain");
    }
    return cachedBrain;
  };

  const askPlanner: MultiStepAskPlannerFn =
    opts.askPlannerFn ||
    (async (g, maxSteps) => {
      const brain = await ensureBrain();
      return await brain.askModel({
        system: "Jesteś architektem wieloetapowych planów pracy JARVIS-a. Zwracasz wyłącznie czysty JSON bez komentarzy.",
        history: [
          {
            role: "user",
            content: [
              `Rozbij zadanie użytkownika na ${maxSteps} lub mniej jasnych kroków po polsku.`,
              `Zwróć WYŁĄCZNIE czysty JSON (zero komentarzy):`,
              `{"planSummary":"krótki opis celu","steps":[{"id":"s1","title":"tytuł kroku","why":"po co","expectedOutcome":"oczekiwany dowód","deps":[],"toolHint":"opcjonalna wskazówka narzędzia"}]}`,
              opts.planHint ? `Sprawdzona wcześniej procedura: ${opts.planHint}` : "",
              amendments.length ? `Uwzględnij zmiany użytkownika: ${amendments.join(" | ")}` : "",
              `Środowisko: ${isDesktop() ? "Linux Desktop + narzędzia desktop_*/browser_*/impuls_*" : "Mobile/Web"}.`,
              `ZADANIE: ${g}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
        task: "A_reasoning",
      });
    });

  const runStep: MultiStepRunStepFn =
    opts.runStepFn ||
    (async (prompt, _step, withTools) => {
      const brain = await ensureBrain();
      if (!withTools) {
        const text = await brain.askModel({
          system: "Jesteś analitykiem JARVIS. Odpowiadasz konkretnie i zwięźle po polsku bez wymyślania danych zewnętrznych.",
          history: [{ role: "user", content: prompt }],
          task: "A_reasoning",
        });
        return { text, toolsUsed: [] };
      }
      const res = await brain.askJarvis(
        [{ role: "user", content: prompt }],
        undefined,
        undefined,
        undefined,
        undefined,
        { signal: opts.signal },
      );
      return { text: res.text, toolsUsed: res.tools || [] };
    });

  if (!opts.seedRun || snap.steps.length === 0) {
    const plan = await buildMultiStepPlan(snap.goal, { askPlanner, maxSteps: opts.maxSteps });
    snap.planSummary = plan.planSummary;
    snap.steps = plan.steps;
  }
  snap.phase = "executing";
  emit();

  for (let i = 0; i < snap.steps.length; i++) {
    if (opts.signal?.aborted) {
      snap.phase = "stopped";
      for (let j = i; j < snap.steps.length; j++) {
        if (snap.steps[j].status === "pending") snap.steps[j].status = "skipped";
      }
      snap.finishedAt = Date.now();
      snap.finalReport = buildFallbackPolishReport(snap);
      emit();
      return cloneSnapshot(snap);
    }

    if (opts.shouldStop?.()) {
      snap.phase = "paused";
      emit();
      return cloneSnapshot(snap);
    }

    const step = snap.steps[i];
    if (step.status === "done" || step.status === "retried") {
      continue;
    }

    if (hasBlockingFailureInDeps(step, snap.steps)) {
      step.status = "skipped";
      step.error = "Pominięto z powodu niepowodzenia poprzedniego kroku zależnego.";
      emit();
      continue;
    }

    step.status = "running";
    step.startedAt = Date.now();
    snap.phase = "executing";
    emit();

    let succeeded = false;
    let usedRecovery = false;

    for (let attempt = 0; attempt <= maxRetriesPerStep; attempt++) {
      if (opts.signal?.aborted || opts.shouldStop?.()) break;
      const isRetry = attempt > 0;
      if (isRetry) {
        snap.phase = "reflecting";
        snap.replannedCount++;
        emit();
      }

      const stepPrompt = buildStepExecutionPrompt(snap.goal, step, snap.steps.slice(0, i), allowTools, isRetry, amendments);
      try {
        const res = await runStep(stepPrompt, step, allowTools);
        const toolsUsed = Array.isArray(res.toolsUsed) ? res.toolsUsed : [];
        for (let t = 0; t < toolsUsed.length; t++) {
          if (step.toolsUsed.indexOf(toolsUsed[t]) < 0) step.toolsUsed.push(toolsUsed[t]);
        }

        const cleanOut = String(res.text || "").trim();
        const failedExplicit = Boolean(res.error) || !cleanOut || cleanOut.startsWith("⚠");
        const falseRefusal = allowTools && looksLikeFalseToolRefusal(cleanOut, step);

        if (!failedExplicit && !falseRefusal) {
          snap.phase = "verifying";
          step.evidence = cleanOut;
          step.error = undefined;
          step.status = isRetry ? "retried" : "done";
          if (isRetry) {
            step.recoveryNote = "Automatyczna korekta zakończona sukcesem.";
          }
          succeeded = true;
          break;
        }

        const reason = res.error || (falseRefusal ? "Model próbował odmówić bez wywołania narzędzia" : cleanOut || "Pusta odpowiedź kroku");
        step.error = reason;
        if (!isRetry && attempt < maxRetriesPerStep) {
          usedRecovery = true;
          step.recoveryNote = `Ponawiam po błędzie: ${reason.slice(0, 120)}`;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e || "Błąd kroku");
        step.error = msg;
        if (!isRetry && attempt < maxRetriesPerStep) {
          usedRecovery = true;
          step.recoveryNote = `Auto-korekta po wyjątku: ${msg.slice(0, 120)}`;
        }
      }
    }

    step.finishedAt = Date.now();
    step.durationMs = Math.max(1, step.finishedAt - (step.startedAt || step.finishedAt));

    if (!succeeded && !opts.signal?.aborted) {
      step.status = "failed";
      if (usedRecovery && !step.recoveryNote) {
        step.recoveryNote = "Próba auto-korekty nie rozwiązała problemu.";
      }
    }

    snap.totalToolsUsed = snap.steps.reduce((acc, s) => acc + s.toolsUsed.length, 0);
    snap.verifiedSteps = snap.steps.filter((s) => s.status === "done" || s.status === "retried").length;
    emit();
  }

  if (opts.signal?.aborted) {
    snap.phase = "stopped";
    snap.finishedAt = Date.now();
    snap.finalReport = buildFallbackPolishReport(snap);
    emit();
    return cloneSnapshot(snap);
  }

  snap.phase = "synthesizing";
  emit();

  let synthesized = "";
  if (opts.synthesizeFn) {
    try {
      synthesized = String(await opts.synthesizeFn(snap.goal, snap.steps) || "").trim();
    } catch {
      synthesized = "";
    }
  } else if (!opts.runStepFn) {
    try {
      const brain = await ensureBrain();
      const summaryInput = snap.steps
        .map(
          (s) =>
            `Krok ${s.index} [${s.status}] ${s.title}\nNarzędzia: ${s.toolsUsed.join(", ") || "brak"}\nWynik: ${s.evidence || s.error || "brak"}`,
        )
        .join("\n\n");
      synthesized = String(
        (await brain.askModel({
          system: "Jesteś syntezatorem raportów JARVIS. Piszesz wyłącznie fakty wynikające z wykonanych kroków.",
          history: [
            {
              role: "user",
              content: [
                `Podsumuj po polsku wykonanie wieloetapowego celu: „${snap.goal}”.`,
                "Użyj dokładnie 3 czytelnych sekcji:",
                "### ✅ Co wykonano",
                "### 🔍 Zweryfikowane wyniki i dowody",
                "### 🧭 Co dalej / Uwagi",
                "Opieraj się WYŁĄCZNIE na poniższych realnych wynikach kroków (zero wymyślania!):\n",
                summaryInput,
              ].join("\n"),
            },
          ],
          task: "A_reasoning",
        })) || "",
      ).trim();
    } catch {
      synthesized = "";
    }
  }

  const allSucceeded = snap.steps.every((s) => s.status === "done" || s.status === "retried");
  snap.phase = allSucceeded ? "completed" : "partial";
  snap.finishedAt = Date.now();
  snap.finalReport = synthesized || buildFallbackPolishReport(snap);
  emit();
  return cloneSnapshot(snap);
}
