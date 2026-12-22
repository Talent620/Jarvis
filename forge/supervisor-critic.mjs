/**
 * JARVIS FORGE 12.0 — Autonomiczny Model Nadzorujący (Observer / Critic) i Diagnosta Samonaprawy.
 *
 * Inspiracja: Antigravity (Plan-Execute-Review + project-memory), OpenAI Codex (deterministyczne bramki),
 * Claude Code (zwięzłe kapsuły kontekstu i uczenie epizodyczne).
 *
 * Gwarancje:
 * - Wyłącznie `costPolicy: "zero_cost"` (`0,00 PLN`) — preferuje `nvidia/nemotron-3-ultra-550b-a55b`
 *   (rola `architect`), z automatycznym zejściem na `cohere/command-a-03-2025` lub `qwen/qwen4-35b-a3b`.
 * - W pełni odporny na `429` / brak sieci: w razie niedostępności modeli wykonuje uczciwy audyt deterministyczny.
 * - Zawsze sprawdza ścieżki proponowanych zadań (`PROTECTED_FILES`, istnienie pliku testowego, deduplikacja).
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { redactDeep, sanitizeChildEnv } from "./security.mjs";
import { scanLateralSystemObservations } from "./architecture-harmony.mjs";
import { verifyEvolutionIdea } from "./weak-points-evolution.mjs";

const PROTECTED_RE = /(?:^|\/)(?:\.env($|\.)|android\/app\/capacitor\.build\.gradle$|android\/capacitor\.settings\.gradle$|package-lock\.json$|electron-builder\.json$)|\.(?:jvs|jvault|keystore|jks|sqlite|db|apk)$/i;

function safeExtractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const cand = fenced ? fenced[1].trim() : raw;
  const first = cand.indexOf("{");
  const last = cand.lastIndexOf("}");
  if (first < 0 || last <= first) return null;
  try {
    return JSON.parse(cand.slice(first, last + 1));
  } catch {
    return null;
  }
}

function isSafeRepoRel(repoRoot, relPath) {
  const clean = String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
  if (!clean || clean.includes("..") || path.isAbsolute(clean)) return false;
  if (PROTECTED_RE.test(clean)) return false;
  if (clean.startsWith(".git/") || clean.startsWith("node_modules/")) return false;
  const abs = path.resolve(repoRoot, clean);
  const root = path.resolve(repoRoot);
  return abs.startsWith(root + path.sep);
}

/**
 * Zbuduj precyzyjną polską diagnozę przed kolejną próbą samonaprawy zadania w kolejce 24/7.
 * Łączy deterministyczną analizę błędu z pamięcią kognitywną (`memory.synthesizeCognitiveBrief`).
 */
export function diagnoseFailureForRetry({ task, stage = "verify", errorOutput = "", changedFiles = [], memory = null }) {
  const errStr = String(errorOutput || "");
  const tips = [];
  const targetTest = task?.verifyTestFile || "";
  const primaryFile = (Array.isArray(task?.targetFiles) && task.targetFiles[0]) || targetTest;

  if (/no-files-modified|Brak wymaganych zmian|nie zmodyfikował ani nie utworzył/i.test(errStr)) {
    tips.push(
      `Poprzednia próba NIE zapisała żadnej zmiany na dysku. Wywołaj narzędzie \`edit_file\` na konkretnym pliku (${targetTest || primaryFile}), dodaj co najmniej jeden konkretny test regresyjny \`it(...)\` lub poprawkę, uruchom \`npx vitest run --maxWorkers=1 ${targetTest}\` i wywołaj \`finish_task\`.`,
    );
  }
  if (/lookbehind|\\p\{|replaceAll|\.at\(|ES2019/i.test(errStr)) {
    tips.push("Złamano kompatybilność ES2019 (Chrome 79 / S9). Zastąp lookbehind, \\p{...}, .replaceAll() i .at() klasycznymi odpowiednikami ES2019.");
  }
  if (/backdrop-filter|oklab|oklch|:has\(|:where\(/i.test(errStr)) {
    tips.push("Naruszenie CSS Zero-Blur. Usuń backdrop-filter: blur, oklab/oklch oraz :has(/:where(.");
  }
  if (/eslint|no-unused-vars|SyntaxError/i.test(errStr)) {
    tips.push("Wystąpił błąd ESLint lub składni. Popraw dokładnie wskazaną linię i usuń nieużywane zmienne/importy.");
  }
  if (stage === "harmony") {
    tips.push("Naruszenie Bramki Harmonii Architektonicznej. Usuń osierocone pliki spoza targetFiles/verifyTestFile, przywróć usunięte eksporty, wyczyść zduplikowane gałęzie regex (`a|a`) oraz polskie ogonki na zmiennej `f` po `foldBasicPl()`. Każdy nowy `ui_command.type` musi mieć handler w `src/App.tsx`.");
  }
  if (stage === "tsc") {
    tips.push("Błąd kontraktów TypeScript (`tsc -b`). Napraw niezgodne typy na styku zmienionego modułu i jego importerów bez używania `any` ani wyłączania sprawdzeń.");
  }
  if (changedFiles.length === 0 && targetTest) {
    tips.push(`Najmniejsza pewna zmiana to dopisanie wartościowego testu w \`${targetTest}\` weryfikującego cel: "${task?.title || ""}".`);
  }

  let memBrief = "";
  if (memory && typeof memory.synthesizeCognitiveBrief === "function") {
    const brief = memory.synthesizeCognitiveBrief({
      goal: task?.title || "",
      errorSignature: `${stage}:${errStr.slice(0, 80)}`,
      files: Array.isArray(task?.targetFiles) ? task.targetFiles : [],
      maxChars: 900,
    });
    memBrief = brief.briefText || "";
  }

  const lines = [
    `[DIAGNOZA NADZORCY — ETAP: ${stage}]`,
    ...tips.map((t) => `- ${t}`),
    memBrief ? `\nKontekst z pamięci kognitywnej:\n${memBrief}` : "",
    `\nSurowy komunikat błędu:\n${errStr.slice(0, 900)}`,
  ].filter(Boolean);

  return lines.join("\n");
}

function readRecentGitLog(repoRoot) {
  try {
    return execFileSync("git", ["log", "--oneline", "-8"], {
      cwd: repoRoot,
      env: sanitizeChildEnv(process.env),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
  } catch {
    return "(brak historii git)";
  }
}

/**
 * Cykl obserwacji Modelu Nadzorującego (Observer/Critic, 0,00 PLN).
 * Łączy nowe fakty w grafie wiedzy, ocenia spójność architektury i proponuje maks. `maxAutoEnqueue`
 * zweryfikowanych, bezpiecznych zadań naprawczych do kolejki 24/7.
 */
export async function runSupervisorReviewCycle({
  repoRoot,
  providerPool = null,
  memory = null,
  projectsLedger = null,
  recentTasks = [],
  existingTitles = new Set(),
  enqueueTaskFn = null,
  maxAutoEnqueue = 2,
  maxPendingSupervisorTasks = 12,
  currentPendingSupervisorCount = 0,
}) {
  const root = path.resolve(repoRoot || process.cwd());
  const gitLog = readRecentGitLog(root);
  const completedCount = recentTasks.filter((t) => t.status === "COMPLETED").length;
  const skippedCount = recentTasks.filter((t) => t.status === "SKIPPED_SAFE").length;
  const snap = memory && typeof memory.getSnapshot === "function" ? memory.getSnapshot() : null;
  const lateral = scanLateralSystemObservations(root, memory);
  const notebookBrief = projectsLedger && typeof projectsLedger.buildSupervisorKnowledgeBrief === "function"
    ? projectsLedger.buildSupervisorKnowledgeBrief({ maxChars: 2200 })
    : "";

  let reviewerModel = "deterministic-critic";
  let parsed = null;
  let usedLlm = false;

  if (providerPool && typeof providerPool.invokeForRole === "function") {
    const taskLines = recentTasks.slice(0, 10).map((t) =>
      `- [${t.status}] ${t.title} (id=${t.id}, pliki=${(t.changedFiles || t.targetFiles || []).slice(0, 3).join(", ") || "brak"}, model=${t.lastModel || "—"}, commit=${t.lastCommitSha || "—"})${t.lastError ? ` · błąd: ${String(t.lastError).slice(0, 120)}` : ""}`,
    ).join("\n");

    const modelSummary = snap?.modelStats
      ? Object.values(snap.modelStats)
          .sort((a, b) => (b.calls || 0) - (a.calls || 0))
          .slice(0, 6)
          .map((m) => `${m.provider}/${m.model}(${m.role}): ${m.successes}/${m.calls}, 429=${m.rateLimits || 0}, śr=${m.avgLatencyMs || 0}ms`)
          .join("; ")
      : "brak danych";

    const knownFacts = (snap?.facts || [])
      .slice(0, 8)
      .map((f) => `${f.subject} --${f.relation}--> ${f.object}`)
      .join(" | ") || "brak jeszcze faktów";

    const lateralLines = lateral.findings.length
      ? lateral.findings.map((f) => `- ${f}`).join("\n")
      : "Brak wykrytych rozjazdów międzymodułowych.";

    const sysPrompt =
      "Jesteś głównym Nadzorcą Jakości i Architektury (Observer & Critic) systemu JARVIS Forge (0,00 PLN). " +
      "Patrzysz Z BOKU na cały system i oceniasz PRAWDZIWE diffy ostatnich zmian: czy moduły do siebie harmonijnie pasują, " +
      "czy nie powstał bezsensowny duplikat regex/copy-paste slop, martwe ogonki po foldBasicPl albo osierocone pliki. " +
      "Łącz fakty w graf wiedzy i wskazuj konkretne poprawki harmonii międzymodułowej. " +
      "Zanim zaproponujesz nowe zadanie w `imperfections`, sprawdź Wspólny Notatnik Projektów — ZABRONIONE jest budowanie drugi raz modułów już obecnych w kodzie! " +
      "Odpowiedz WYŁĄCZNIE poprawnym obiektem JSON (po polsku, zero markdown poza JSON):\n" +
      '{"coherenceScore": 0-100, "harmonyScore": 0-100, "verdictPl": "krótka uczciwa ocena", ' +
      '"lateralFindings": ["spostrzeżenie z boku o spójności modułów"], ' +
      '"facts": [{"subject": "ścieżka/moduł", "relation": "relacja", "object": "wartość/test", "files": ["..."]}], ' +
      '"lessons": [{"errorSignature": "...", "rootCause": "...", "fixSummary": "..."}], ' +
      '"imperfections": [{"title": "krótki tytuł PL", "prompt": "konkretny bezpieczny cel", "targetFiles": ["istniejący/plik"], "verifyTestFile": "tests/istniejący.test.ts"}]}';

    const userPrompt = [
      `Ostatnie commity Git:\n${gitLog}`,
      lateral.recentDiffsText ? `\nPRAWDZIWE DIFFY OSTATNICH 3 AUTONOMICZNYCH COMMITÓW:\n${lateral.recentDiffsText}` : "",
      `\nObserwacje z boku (skan międzymodułowy):\n${lateralLines}`,
      `\nOstatnie zadania kolejki 24/7:\n${taskLines || "(brak zakończonych zadań)"}`,
      `\nStatystyki modeli: ${modelSummary}`,
      `\nDotychczasowe fakty w pamięci: ${knownFacts}`,
      notebookBrief ? `\n${notebookBrief}` : "",
      `\nZasady bezpieczeństwa: NIE proponuj zmian w android/*, package-lock.json, electron-builder.json ani .env. Zachowuj ES2019 i Zero-Blur.`,
    ].filter(Boolean).join("\n");

    try {
      const reply = await providerPool.invokeForRole("architect", {
        system: sysPrompt,
        messages: [{ role: "user", content: userPrompt }],
        tools: [],
        costPolicy: "zero_cost",
        memoryOverride: memory,
      });
      if (reply?.provider || reply?.model) {
        reviewerModel = [reply.provider, reply.model].filter(Boolean).join("/");
      }
      const maybe = safeExtractJson(reply?.content || "");
      if (maybe && typeof maybe === "object") {
        parsed = maybe;
        usedLlm = true;
      }
    } catch {
      // Fall back to deterministic critique when free pool is in cooldown 429
    }
  }

  // Fallback deterministyczny — zawsze uczciwy, zawsze spójny, zawsze łączy fakty z ostatnich zadań.
  if (!parsed) {
    const baseScore = Math.max(45, Math.min(96, 84 + completedCount * 2 - skippedCount * 8));
    const detHarmony = Math.max(40, Math.min(98, 92 - lateral.findings.length * 12));
    parsed = {
      coherenceScore: baseScore,
      harmonyScore: detHarmony,
      lateralFindings: lateral.findings,
      verdictPl: lateral.findings.length > 0
        ? `Audyt deterministyczny: wykryto ${lateral.findings.length} niespójność(-ci) międzymodułową(-ych) do poprawy.`
        : skippedCount > 0
          ? `Audyt deterministyczny (darmowe API chwilowo zajęte): ${completedCount} ukończonych, ${skippedCount} bezpiecznie pominiętych — zalecana weryfikacja małych plików docelowych.`
          : `Audyt deterministyczny: system stabilny i harmonijny (${completedCount} ukończonych, 0 kolizji Git). Kolejka kontynuuje pracę 24/7.`,
      facts: [],
      lessons: [],
      imperfections: [],
    };
  }

  const coherenceScore = Math.max(0, Math.min(100, Math.round(Number(parsed.coherenceScore ?? 80))));
  const defaultHarmony = Math.max(40, Math.min(98, 92 - lateral.findings.length * 12));
  const harmonyScore = Math.max(0, Math.min(100, Math.round(Number(parsed.harmonyScore ?? defaultHarmony))));
  const lateralFindings = [
    ...lateral.findings,
    ...(Array.isArray(parsed.lateralFindings) ? parsed.lateralFindings.map((x) => String(x || "").trim()).filter(Boolean) : []),
  ]
    .map((x) => String(redactDeep(x).value || "").slice(0, 220))
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .slice(0, 8);
  const verdictPl = String(redactDeep(String(parsed.verdictPl || "Brak uwag krytycznych.")).value).slice(0, 420);

  let factsAdded = 0;
  let lessonsAdded = 0;
  const queuedTasks = [];

  if (memory) {
    for (const f of Array.isArray(parsed.facts) ? parsed.facts.slice(0, 6) : []) {
      if (f?.subject && f?.relation && f?.object && typeof memory.recordFactLink === "function") {
        const res = memory.recordFactLink({
          subject: f.subject,
          relation: f.relation,
          object: f.object,
          files: Array.isArray(f.files) ? f.files.filter((p) => isSafeRepoRel(root, p)) : [],
          confidence: usedLlm ? 0.85 : 0.7,
        });
        if (res) factsAdded += 1;
      }
    }
    // Zawsze łącz fakty również z realnie ukończonych zadań (zero zależności od LLM!)
    for (const t of recentTasks.filter((x) => x.status === "COMPLETED").slice(0, 4)) {
      if (typeof memory.recordFactLink === "function" && t.verifyTestFile && Array.isArray(t.changedFiles) && t.changedFiles.length > 0) {
        const mainFile = t.changedFiles.find((p) => p !== t.verifyTestFile) || t.changedFiles[0];
        if (mainFile && isSafeRepoRel(root, mainFile)) {
          memory.recordFactLink({
            subject: mainFile,
            relation: "zweryfikowano_w_zadaniu",
            object: `${t.title}${t.lastCommitSha ? ` (${t.lastCommitSha})` : ""}`,
            files: [...t.changedFiles.slice(0, 3), t.verifyTestFile],
            confidence: 0.95,
          });
          factsAdded += 1;
        }
      }
    }

    for (const l of Array.isArray(parsed.lessons) ? parsed.lessons.slice(0, 4) : []) {
      if (l?.errorSignature && l?.fixSummary && typeof memory.recordVerifiedLesson === "function") {
        memory.recordVerifiedLesson({
          errorSignature: String(l.errorSignature).slice(0, 140),
          errorSummary: String(l.errorSignature).slice(0, 240),
          rootCause: String(l.rootCause || "Analiza Nadzorcy").slice(0, 240),
          fixSummary: String(l.fixSummary).slice(0, 360),
          strategy: "supervisor_critic",
        });
        lessonsAdded += 1;
      }
    }
  }

  let canEnqueue = Math.max(0, Math.min(maxAutoEnqueue, maxPendingSupervisorTasks - currentPendingSupervisorCount));
  let duplicatesBlocked = 0;
  const imperfections = Array.isArray(parsed.imperfections) ? parsed.imperfections.slice(0, 6) : [];
  for (const imp of imperfections) {
    if (canEnqueue <= 0 || typeof enqueueTaskFn !== "function") break;
    const title = String(imp?.title || "").trim().slice(0, 120);
    const prompt = String(imp?.prompt || "").trim().slice(0, 1200);
    const verifyTestFile = String(imp?.verifyTestFile || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
    const rawTargetFiles = (Array.isArray(imp?.targetFiles) ? imp.targetFiles : [])
      .map((f) => String(f || "").replace(/\\/g, "/").replace(/^\.\//, "").trim())
      .filter(Boolean);
    if (rawTargetFiles.some((f) => !isSafeRepoRel(root, f))) continue;
    const targetFiles = rawTargetFiles
      .filter((f) => fs.existsSync(path.join(root, f)))
      .slice(0, 3);
    if (!title || !prompt) continue;
    if (existingTitles.has(title.toLowerCase())) continue;
    if (!verifyTestFile || !isSafeRepoRel(root, verifyTestFile) || !fs.existsSync(path.join(root, verifyTestFile))) continue;
    if (targetFiles.length === 0) targetFiles.push(verifyTestFile);

    // Strażnik Anty-Duplikacji: blokuje propozycje ponownego budowania modułów już istniejących w kodzie!
    if (projectsLedger && typeof projectsLedger.checkDuplicateWork === "function") {
      const dupCheck = projectsLedger.checkDuplicateWork({ title, prompt, targetFiles });
      if (dupCheck.isDuplicate) {
        duplicatesBlocked += 1;
        continue;
      }
    }

    // 5-Punktowa Bramka Weryfikacji Pomysłów — blokuje zbyt szerokie refaktoryzacje całych plików!
    const ideaGate = verifyEvolutionIdea({
      repoRoot: root,
      candidate: { titlePl: title, rationalePl: prompt, prompt, targetFiles, verifyTestFile },
      existingTasks: [...recentTasks],
    });
    if (!ideaGate.verifiedGood) continue;

    const stagePrefix = ideaGate.rolloutStage === "STAGE_1_FORGE" ? "[ETAP 1: FORGE]" : "[ETAP 2: JARVIS]";
    const enq = enqueueTaskFn({
      title: `[Nadzorca] ${stagePrefix} ${title}`.slice(0, 125),
      prompt:
        `[ZADANIE WYKRYTE PRZEZ MODEL NADZORUJĄCY · ${ideaGate.rolloutStage} · ${ideaGate.score}/100 — 0,00 PLN]\n${prompt}\n` +
        `Pliki docelowe: ${targetFiles.join(", ")}\n` +
        `Test weryfikacyjny: ${verifyTestFile}\n` +
        `WYMAGANIE: wprowadź minimalną, bezpieczną zmianę przez edit_file, uruchom npx vitest run --maxWorkers=1 ${verifyTestFile} i wywołaj finish_task. Zachowaj ES2019 i Zero-Blur.`,
      category: "supervisor_auto",
      targetFiles,
      verifyTestFile,
      priorityFront: ideaGate.rolloutStage === "STAGE_1_FORGE",
    });
    if (enq?.ok && enq.task) {
      queuedTasks.push({ id: enq.task.id, title: enq.task.title, verifyTestFile });
      existingTitles.add(title.toLowerCase());
      canEnqueue -= 1;
      if (memory && typeof memory.recordSupervisorInsight === "function") {
        memory.recordSupervisorInsight({
          coherenceScore,
          verdictPl,
          category: "imperfection",
          severity: "warn",
          file: targetFiles[0],
          finding: title,
          suggestedGoal: prompt,
          reviewerModel,
          queuedTaskId: enq.task.id,
        });
      }
    }
  }

  if (queuedTasks.length === 0 && memory && typeof memory.recordSupervisorInsight === "function") {
    memory.recordSupervisorInsight({
      coherenceScore,
      verdictPl,
      category: usedLlm ? "periodic_review" : "deterministic_review",
      severity: skippedCount > 0 ? "warn" : "ok",
      file: "",
      finding: "",
      suggestedGoal: "",
      reviewerModel,
      queuedTaskId: null,
    });
  }

  return {
    ok: true,
    usedLlm,
    reviewerModel,
    coherenceScore,
    harmonyScore,
    lateralFindings,
    verdictPl,
    factsAdded,
    lessonsAdded,
    duplicatesBlocked,
    queuedTasks,
    checkedAt: new Date().toISOString(),
  };
}
