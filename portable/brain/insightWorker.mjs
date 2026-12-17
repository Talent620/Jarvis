import fs from "node:fs";
import path from "node:path";

/**
 * JARVIS Portable Omni-Owner Edition — Idle Insight Worker & Opportunity Engine (Etap P3 + Faza 3).
 *
 * Analizuje w stanie bezczynności bazę World Brain oraz repozytorium bez zużywania tokenów LLM:
 * - wykrywa nierozwiązane fakty sporne (contested),
 * - sygnalizuje blizny oczekujące w kwarantannie (taint EXTERNAL_UNTRUSTED),
 * - wykrywa powtarzające się nieskuteczne naprawy oraz puste obszary wiedzy,
 * - Opportunity Engine (Warstwa 0/1/2): skan duplikacji kodu, wąskie gardła z `execution.jsonl`,
 *   luki do krystalizacji i osierocone zasoby w `worldGraph`, filtrowane przez `Jarvis Critic`.
 */

const VALID_RISK_LEVELS = new Set(["low", "medium", "high"]);

/**
 * Warstwa 1 Opportunity Engine (Jarvis Critic):
 * Odrzuca każdą okazję bez wskazanego pliku źródłowego, mierzalnego zysku,
 * oceny ryzyka oraz metody testu.
 */
export function filterOpportunitiesByCritic(candidates = []) {
  const accepted = [];
  const rejected = [];

  for (const item of candidates) {
    if (!item || typeof item !== "object") {
      rejected.push({ item, reason: "INVALID_OBJECT" });
      continue;
    }
    const sourceFile = String(item.sourceFile || "").trim();
    const estimatedGain = String(item.estimatedGain || "").trim();
    const riskLevel = String(item.riskLevel || "").trim().toLowerCase();
    const testMethod = String(item.testMethod || "").trim();

    const missing = [];
    if (!sourceFile) missing.push("sourceFile");
    if (!estimatedGain || !/\d/.test(estimatedGain)) missing.push("estimatedGain(mierzalny)");
    if (!VALID_RISK_LEVELS.has(riskLevel)) missing.push("riskLevel(low|medium|high)");
    if (!testMethod) missing.push("testMethod");

    if (missing.length > 0) {
      rejected.push({
        id: item.id || null,
        title: item.title || "(bez tytułu)",
        reason: `CRITIC_REJECTED: brak pól [${missing.join(", ")}]`,
      });
      continue;
    }

    accepted.push({
      ...item,
      sourceFile,
      estimatedGain,
      riskLevel,
      testMethod,
      confidence: Math.max(0.1, Math.min(1.0, Number(item.confidence ?? 0.78))),
    });
  }

  return { accepted, rejected };
}

function collectSourceFiles(rootDir, maxFiles = 80) {
  const out = [];
  const ignored = new Set(["node_modules", ".git", ".jarvis", "dist", "release-desktop", "coverage", "cache"]);
  const allowedExt = new Set([".ts", ".tsx", ".mjs", ".js", ".cjs"]);

  function walk(dir) {
    if (out.length >= maxFiles) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) break;
      if (ignored.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && allowedExt.has(path.extname(entry.name))) {
        out.push(full);
      }
    }
  }

  for (const sub of ["src", "portable"]) {
    const target = path.join(rootDir, sub);
    if (fs.existsSync(target)) walk(target);
  }
  return out;
}

function scanDuplicateWindows(repoDir, maxFindings = 4) {
  if (!repoDir || !fs.existsSync(repoDir)) return [];
  const files = collectSourceFiles(repoDir, 70);
  const seen = new Map();
  const findings = [];
  const seenPairs = new Set();

  for (const file of files) {
    let raw = "";
    try {
      const stat = fs.statSync(file);
      if (stat.size > 160 * 1024) continue;
      raw = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = path.relative(repoDir, file).replace(/\\/g, "/");
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 18 && !l.startsWith("//") && !l.startsWith("import ") && !l.startsWith("export "));

    for (let i = 0; i <= lines.length - 5; i++) {
      const block = lines.slice(i, i + 5).join("\n");
      const first = seen.get(block);
      if (!first) {
        seen.set(block, rel);
      } else if (first !== rel) {
        const pairKey = [first, rel].sort().join("::");
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          findings.push({
            id: `opp_dup_${findings.length + 1}`,
            kind: "CODE_DUPLICATION",
            sourceFile: rel,
            relatedFile: first,
            title: `Powtarzający się blok logiki (${rel} <-> ${first})`,
            summary: `Wykryto 5-liniowy duplikat między ${rel} a ${first} możliwy do wydzielenia do wspólnego helpera.`,
            estimatedGain: "-10 LOC duplikacji",
            riskLevel: "low",
            testMethod: "npx vitest run --maxWorkers=1",
            confidence: 0.82,
          });
          if (findings.length >= maxFindings) return findings;
        }
      }
    }
  }
  return findings;
}

/**
 * Opportunity Engine (Warstwa 0 + Warstwa 1 Jarvis Critic + opcjonalna Warstwa 2 Worktree Proof).
 */
export async function scanOpportunities({
  repoDir = null,
  graph = null,
  scars = null,
  flightRecorder = null,
  gapEngine = null,
  livePatch = null,
  candidates: explicitCandidates = null,
  verifyInWorktree = false,
  maxOpportunities = 12,
} = {}) {
  const rawCandidates = Array.isArray(explicitCandidates) ? [...explicitCandidates] : [];

  // Warstwa 0A: Skaner duplikacji kodu w repozytorium (0 tokenów)
  if (repoDir) {
    rawCandidates.push(...scanDuplicateWindows(repoDir, 4));
  }

  // Warstwa 0B: Wąskie gardła i błędy z Flight Recorder (`execution.jsonl`)
  if (flightRecorder && typeof flightRecorder.listRecentTraces === "function") {
    const traces = flightRecorder.listRecentTraces(40) || [];
    for (const tr of traces) {
      const execEntries = Array.isArray(tr.execution) ? tr.execution : [];
      const lastExec = execEntries.length > 0 ? execEntries[execEntries.length - 1] : tr;
      const exitCode = lastExec?.exitCode;
      const durationMs = Number(lastExec?.durationMs || tr.durationMs || 0);
      const stderrClean = lastExec?.stderr || tr.stderrClean || "";
      if ((exitCode !== null && exitCode !== undefined && exitCode !== 0) || durationMs >= 2500) {
        rawCandidates.push({
          id: `opp_trace_${tr.traceId}`,
          kind: exitCode ? "EXECUTION_FAILURE_PATTERN" : "SLOW_EXECUTION_BOTTLENECK",
          sourceFile: "portable/forge/flightRecorder.mjs",
          traceId: tr.traceId,
          title: exitCode
            ? `Naprawa błędu wykonania (${tr.traceId})`
            : `Optymalizacja wolnej operacji (${durationMs} ms)`,
          summary: stderrClean || `Ślad ${tr.traceId} osiągnął czas ${durationMs} ms.`,
          estimatedGain: exitCode ? "1 naprawa awarii (exitCode=0)" : `-${Math.round((durationMs || 1000) * 0.3)} ms czasu wykonania`,
          riskLevel: "medium",
          testMethod: "npx vitest run tests/portable/forgeLivePatchAndReflex.test.ts --maxWorkers=1",
          confidence: 0.79,
        });
      }
    }
  }

  // Warstwa 0C: Top luki gotowe do krystalizacji z Capability Gap Engine
  if (gapEngine && typeof gapEngine.listGaps === "function") {
    const openGaps = await gapEngine.listGaps({ status: "OPEN", limit: 10 });
    for (const g of openGaps) {
      rawCandidates.push({
        id: `opp_gap_${g.gapKey}`,
        kind: "CRYSTALLIZE_CAPABILITY_GAP",
        sourceFile: "portable/brain/capabilityGapEngine.mjs",
        title: `Krystalizacja luki: ${g.summary}`,
        summary: `Detektor ${g.detector} (${g.domain}), wynik priorytetu ${g.priorityScore.toFixed(1)}.`,
        estimatedGain: `-${Math.max(1, g.frequency)} powtarzalnych tarć w sesji`,
        riskLevel: "low",
        testMethod: "npx vitest run tests/portable/capabilityGapAndOpportunity.test.ts --maxWorkers=1",
        confidence: Math.min(0.95, 0.65 + g.priorityScore * 0.05),
      });
    }
  }

  // Warstwa 0D: Fakty sporne / nieużywane w WorldGraph oraz powtarzalne blizny
  if (graph && typeof graph.listContested === "function") {
    const contested = await graph.listContested({ limit: 5 });
    for (const f of contested) {
      rawCandidates.push({
        id: `opp_graph_${f.id}`,
        kind: "WORLDGRAPH_CONTESTED",
        sourceFile: "portable/brain/worldGraph.mjs",
        title: `Rozstrzygnięcie konfliktu faktów: ${f.subject}.${f.predicate}`,
        summary: `Fakt #${f.id} oczekuje na rozstrzygnięcie sporu w WorldGraph.`,
        estimatedGain: "+1 spójny fakt w WorldGraph",
        riskLevel: "low",
        testMethod: "npx vitest run tests/portable/worldBrain.test.ts --maxWorkers=1",
        confidence: 0.74,
      });
    }
  }

  if (scars && typeof scars.listScars === "function") {
    const scarList = await scars.listScars({ includeQuarantined: false, limit: 10 });
    for (const s of scarList) {
      if (Number(s.failureCount || 0) >= 2 && Number(s.successCount || 0) === 0) {
        rawCandidates.push({
          id: `opp_scar_${s.id}`,
          kind: "SCAR_REMEDIATION",
          sourceFile: "portable/brain/experienceMemory.mjs",
          title: `Utrwalenie naprawy blizny #${s.id}`,
          summary: `Objaw: ${s.symptomExample} (${s.failureCount} nieudanych prób).`,
          estimatedGain: "-100% nawrotów błędu blizny",
          riskLevel: "medium",
          testMethod: "npx vitest run tests/portable/worldBrain.test.ts --maxWorkers=1",
          confidence: 0.76,
        });
      }
    }
  }

  // Warstwa 1: Twardy filtr Jarvis Critic
  const { accepted, rejected } = filterOpportunitiesByCritic(rawCandidates);
  const cap = Math.max(1, Math.min(50, Number(maxOpportunities) || 12));
  const selected = accepted.slice(0, cap);

  // Warstwa 2: Opcjonalny dowód łatki w Git Worktree przed pokazaniem właścicielowi
  if (verifyInWorktree && livePatch && typeof livePatch.testPatchInWorktree === "function") {
    for (const opp of selected) {
      if (Array.isArray(opp.patchFiles) && opp.patchFiles.length > 0) {
        opp.worktreeProof = await livePatch.testPatchInWorktree({
          patchId: opp.id,
          files: opp.patchFiles,
          keepWorktree: false,
        });
      }
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    opportunities: selected,
    rejectedByCritic: rejected,
    counts: {
      raw: rawCandidates.length,
      accepted: selected.length,
      rejected: rejected.length,
    },
  };
}

/**
 * Uruchamia lekki audyt stanu wiedzy w World Brain.
 * Zwraca listę ustrukturyzowanych spostrzeżeń do pokazania właścicielowi w UI lub Pulsie Dnia.
 */
export async function runIdleInsights({ graph, scars, kv, maxInsights = 10 } = {}) {
  const insights = [];
  const cap = Math.max(1, Math.min(50, Number(maxInsights) || 10));

  let contested = [];
  if (graph && typeof graph.listContested === "function") {
    contested = await graph.listContested({ limit: 50 });
    for (const f of contested) {
      if (insights.length >= cap) break;
      insights.push({
        id: `contested-${f.id}`,
        kind: "CONTESTED_FACT",
        severity: "warn",
        title: `Fakt sporny: ${f.subject}.${f.predicate}`,
        detail: `Propozycja T${f.tier} (${f.tierName}) = ${JSON.stringify(f.value)} oczekuje na rozstrzygnięcie wobec faktu o wyższym zaufaniu.`,
        targetId: f.id,
        suggestedAction: "Zweryfikuj w Konsoli Pamięci lub wycofaj fakt sporny.",
      });
    }
  }

  let quarantinedCount = 0;
  let failingScarsCount = 0;
  if (scars && typeof scars.listScars === "function") {
    const allScars = await scars.listScars({ includeQuarantined: true, limit: 200 });
    for (const s of allScars) {
      if (s.quarantined) {
        quarantinedCount += 1;
        if (insights.length < cap) {
          insights.push({
            id: `quarantine-${s.id}`,
            kind: "QUARANTINED_SCAR",
            severity: "warn",
            title: `Blizna #${s.id} w kwarantannie (${s.taint || "EXTERNAL_UNTRUSTED"})`,
            detail: `Objaw: ${s.symptomExample} -> proponowana naprawa wymaga ręcznej akceptacji właściciela.`,
            targetId: s.id,
            suggestedAction: "Zatwierdź lub odrzuć bliznę w zakładce Pamięć Blizn.",
          });
        }
      } else if (s.failureCount >= 2 && s.successCount === 0) {
        failingScarsCount += 1;
        if (insights.length < cap) {
          insights.push({
            id: `scar-fail-${s.id}`,
            kind: "REPEATED_FAILURE_SCAR",
            severity: "info",
            title: `Nieskuteczna procedura blizny #${s.id}`,
            detail: `Procedura dla „${s.symptomExample}” zawiodła ${s.failureCount}× bez ani jednego sukcesu.`,
            targetId: s.id,
            suggestedAction: "Zaktualizuj procedurę naprawczą lub dodaj anty-wzorzec.",
          });
        }
      }
    }
  }

  let vaultStats = null;
  if (kv && typeof kv.stats === "function") {
    vaultStats = await kv.stats();
    if (vaultStats.documents === 0 && insights.length < cap) {
      insights.push({
        id: "kv-empty",
        kind: "EMPTY_KNOWLEDGE_VAULT",
        severity: "info",
        title: "Knowledge Vault jest pusty",
        detail: "Nie zindeksowano jeszcze dokumentów projektu w hybrydowym indeksie FTS5 + RRF.",
        suggestedAction: "Zaindeksuj katalog docs/ lub własne notatki w World Brain.",
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    insights,
    counts: {
      total: insights.length,
      contested: contested.length,
      quarantinedScars: quarantinedCount,
      failingScars: failingScarsCount,
      documents: vaultStats ? vaultStats.documents : 0,
    },
  };
}
