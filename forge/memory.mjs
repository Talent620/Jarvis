/**
 * JARVIS FORGE — Verified Experience Memory (Pamięć, która naprawdę pomaga).
 *
 * Inspiracja: Reflexion + MemRL (Intent-Experience-Utility) + ReasoningBank, z twardą bramką dowodową:
 * - Nie składuje surowych rozmów ani niezweryfikowanych domysłów.
 * - Zapisuje 7 ustrukturyzowanych obszarów w `<repoRoot>/.jarvis-forge/memory.json`:
 *   1. `architecture`   — mapa kluczowych modułów, zależności, komend test/build/lint, reguł projektu.
 *   2. `decisions`      — kluczowe decyzje techniczne powiązane z zadaniem, plikami i testem (R3).
 *   3. `lessons`        — zweryfikowane rozwiązania `errorSignature -> fix` (dodawane WYŁĄCZNIE po FAIL->PASS) z `utilityScore`.
 *   4. `failedAttempts` — rejestr nieudanych podejść (anti-loop między iteracjami i zadaniami).
 *   5. `modelStats`     — realna skuteczność modeli per (provider, model, role): pass@1, średnie iteracje, latencja, 429.
 *   6. `strategyStats`  — skuteczność strategii naprawczych/wykonawczych.
 *   7. `taskHistory`    — zwięzła historia ukończonych/zablokowanych zadań z dowodami testów.
 * - Synergia z istniejącym `project-memory/` Jarvisa (czyta `CURRENT_STATE.json`, `decisions/ADR-*.md`
 *   oraz `journal/failed-attempts.md`, bez tworzenia konkurencyjnego systemu).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { atomicWriteFile, redactDeep, shortHash } from "./security.mjs";

const require = createRequire(import.meta.url);
let DatabaseSyncClass = null;
try {
  DatabaseSyncClass = require("node:sqlite")?.DatabaseSync || null;
} catch {
  DatabaseSyncClass = null;
}

const FTS5_RESERVED_OPS = new Set(["AND", "OR", "NOT", "NEAR"]);
function sanitizeFts5Query(rawQuery, maxTokens = 8) {
  const cleaned = String(rawQuery || "").replace(/["*:()^]+/g, " ").trim();
  const rawTokens = cleaned.match(/[0-9A-Za-z\u00C0-\u024F]{2,}/g) || [];
  const tokens = [];
  for (let i = 0; i < rawTokens.length && tokens.length < maxTokens; i += 1) {
    const t = rawTokens[i];
    if (FTS5_RESERVED_OPS.has(t.toUpperCase())) continue;
    tokens.push(t);
  }
  return tokens.map((t) => `"${t}"*`).join(" OR ");
}

const SCHEMA_VERSION = 1;
const MAX_LESSONS = 120;
const MAX_FAILED = 150;
const MAX_DECISIONS = 100;
const MAX_HISTORY = 80;
const MAX_FACTS = 160;
const MAX_INSIGHTS = 60;

function emptyMemory(repoRoot) {
  return {
    schemaVersion: SCHEMA_VERSION,
    repoRoot: path.resolve(repoRoot),
    updatedAt: new Date().toISOString(),
    architecture: null,
    decisions: [],
    lessons: [],
    failedAttempts: [],
    facts: [],
    fileProfiles: {},
    supervisorInsights: [],
    modelStats: {},
    strategyStats: {},
    taskHistory: [],
  };
}

function tokenize(text) {
  return [...new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9_./-]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  )];
}

function overlapScore(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const setB = new Set(tokensB);
  let hits = 0;
  for (const t of tokensA) if (setB.has(t)) hits += 1;
  return hits / Math.max(1, Math.min(tokensA.length, 10));
}

/** Odczytaj istniejący kontekst z `project-memory/` repozytorium (jeśli istnieje — np. w JARVIS). */
export function readJarvisProjectMemoryBridge(repoRoot) {
  const pmDir = path.join(repoRoot, "project-memory");
  if (!fs.existsSync(pmDir)) return null;
  const bridge = { adrs: [], failedAttempts: [], checks: null };

  try {
    const statePath = path.join(pmDir, "CURRENT_STATE.json");
    if (fs.existsSync(statePath)) {
      const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (state?.checks) {
        bridge.checks = Object.fromEntries(
          Object.entries(state.checks).map(([k, v]) => [k, v?.status || "UNKNOWN"]),
        );
      }
    }
  } catch { /* ignore */ }

  try {
    const decDir = path.join(pmDir, "decisions");
    if (fs.existsSync(decDir)) {
      for (const name of fs.readdirSync(decDir).filter((f) => f.endsWith(".md")).sort().slice(-8)) {
        const raw = fs.readFileSync(path.join(decDir, name), "utf8");
        const title = (raw.match(/^#\s+(.+)$/m) || [])[1] || name;
        const status = (raw.match(/(?:\*\*)?Status:(?:\*\*)?\s*([^\n]+)/i) || [])[1] || "unknown";
        bridge.adrs.push({ file: name, title: title.trim(), status: status.trim() });
      }
    }
  } catch { /* ignore */ }

  try {
    const faPath = path.join(pmDir, "journal", "failed-attempts.md");
    if (fs.existsSync(faPath)) {
      const raw = fs.readFileSync(faPath, "utf8");
      const matches = [...raw.matchAll(/^#{2,3}\s+(FA-\d+[^\n]*)$/gm)];
      bridge.failedAttempts = matches.slice(-10).map((m) => m[1].trim());
    }
  } catch { /* ignore */ }

  return bridge;
}

const MEMORY_INSTANCES = new Map();

/** Otwórz lub zainicjalizuj pamięć doświadczeń dla danego repozytorium (współdzielony singleton per memPath w RAM). */
export function createExperienceMemory(repoRoot, storageDir) {
  const root = path.resolve(repoRoot);
  const baseDir = path.resolve(storageDir || path.join(root, ".jarvis-forge"));
  const memPath = path.join(baseDir, "memory.json");
  const cacheKey = path.resolve(memPath);
  if (MEMORY_INSTANCES.has(cacheKey)) {
    return MEMORY_INSTANCES.get(cacheKey);
  }

  const load = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(memPath, "utf8"));
      if (parsed && parsed.schemaVersion === SCHEMA_VERSION) {
        return {
          ...emptyMemory(root),
          ...parsed,
          decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
          lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
          failedAttempts: Array.isArray(parsed.failedAttempts) ? parsed.failedAttempts : [],
          facts: Array.isArray(parsed.facts) ? parsed.facts : [],
          fileProfiles: parsed.fileProfiles && typeof parsed.fileProfiles === "object" ? parsed.fileProfiles : {},
          supervisorInsights: Array.isArray(parsed.supervisorInsights) ? parsed.supervisorInsights : [],
          modelStats: parsed.modelStats && typeof parsed.modelStats === "object" ? parsed.modelStats : {},
          strategyStats: parsed.strategyStats && typeof parsed.strategyStats === "object" ? parsed.strategyStats : {},
          taskHistory: Array.isArray(parsed.taskHistory) ? parsed.taskHistory : [],
        };
      }
    } catch { /* start fresh */ }
    return emptyMemory(root);
  };

  const digestPath = path.join(baseDir, "FORGE_COGNITIVE_MEMORY.md");
  const data = load();

  const save = () => {
    data.updatedAt = new Date().toISOString();
    const clean = redactDeep(data).value;
    atomicWriteFile(memPath, JSON.stringify(clean, null, 2) + "\n");
  };

  /** Zapisz czytelny polski dziennik łączący fakty, lekcje, profile plików i wnioski Nadzorcy. */
  function exportMarkdownDigest() {
    try {
      const lines = [
        "# JARVIS Forge — Pamięć Kognitywna i Graf Faktów",
        "",
        `> Ostatnia aktualizacja: \`${new Date().toISOString()}\` · Repozytorium: \`${root}\``,
        "",
        `- **Wyuczone lekcje (FAIL → PASS):** ${data.lessons.length}`,
        `- **Połączone fakty (graf wiedzy):** ${data.facts.length}`,
        `- **Profile plików:** ${Object.keys(data.fileProfiles || {}).length}`,
        `- **Obserwacje Nadzorcy (Critic):** ${data.supervisorInsights.length}`,
        `- **Historia zadań:** ${data.taskHistory.length}`,
        "",
      ];

      if (data.supervisorInsights.length > 0) {
        const last = data.supervisorInsights[0];
        lines.push("## Ostatni werdykt Modelu Nadzorującego (Observer/Critic)");
        lines.push(`- **Ocena spójności:** ${last.coherenceScore ?? "—"}/100 · **Model:** \`${last.reviewerModel || "brak"}\``);
        lines.push(`- **Werdykt:** ${String(last.verdictPl || "").replace(/\s+/g, " ").trim()}`);
        for (const ins of data.supervisorInsights.slice(0, 6)) {
          if (ins.finding) {
            lines.push(`  - [${ins.severity || "info"}] \`${ins.file || "projekt"}\`: ${ins.finding}${ins.queuedTaskId ? ` → zadanie \`${ins.queuedTaskId}\`` : ""}`);
          }
        }
        lines.push("");
      }

      if (data.facts.length > 0) {
        lines.push("## Połączone fakty (graf `podmiot → relacja → obiekt`)");
        for (const f of data.facts.slice(0, 25)) {
          lines.push(`- **${f.subject}** — *${f.relation}* → **${f.object}** (pewność: ${Math.round((f.confidence || 0.8) * 100)}%, ×${f.verifiedCount || 1})`);
        }
        lines.push("");
      }

      const profileEntries = Object.values(data.fileProfiles || {}).slice(0, 20);
      if (profileEntries.length > 0) {
        lines.push("## Mapa plików (PASS / FAIL / znane testy)");
        for (const p of profileEntries) {
          const tests = Array.isArray(p.knownTestFiles) && p.knownTestFiles.length ? p.knownTestFiles.join(", ") : "brak";
          lines.push(`- \`${p.path}\` — PASS: ${p.passCount || 0} / FAIL: ${p.failCount || 0} · testy: \`${tests}\`${p.lastErrorSignature ? ` · ostatni błąd: \`${p.lastErrorSignature}\`` : ""}`);
        }
        lines.push("");
      }

      if (data.lessons.length > 0) {
        lines.push("## Zweryfikowane rozwiązania (FAIL → PASS)");
        for (const l of data.lessons.slice(0, 20)) {
          lines.push(`- **[${l.id}]** \`${l.errorSignature}\` → ${l.fixSummary} (×${l.verifiedCount || 1})`);
        }
        lines.push("");
      }

      const modelRows = Object.values(data.modelStats || {})
        .sort((a, b) => (b.calls || 0) - (a.calls || 0))
        .slice(0, 12);
      if (modelRows.length > 0) {
        lines.push("## Skuteczność modeli (dane rzeczywiste)");
        lines.push("| Provider / Model | Rola | Wywołania | Sukcesy | 429 | Śr. czas |");
        lines.push("| --- | --- | ---: | ---: | ---: | ---: |");
        for (const m of modelRows) {
          lines.push(`| \`${m.provider}/${m.model}\` | ${m.role} | ${m.calls} | ${m.successes} | ${m.rateLimits || 0} | ${m.avgLatencyMs || 0} ms |`);
        }
        lines.push("");
      }

      const safeMd = redactDeep(lines.join("\n")).value;
      atomicWriteFile(digestPath, String(safeMd));
    } catch { /* ignore digest write error */ }
  }

  /** Zapisz powiązany fakt w grafie wiedzy (deduplikacja i wzmocnienie pewności). */
  function recordFactLink({ subject, relation, object, files = [], confidence = 0.85, sourceRunId = null }) {
    const subj = String(subject || "").trim().slice(0, 140);
    const rel = String(relation || "").trim().slice(0, 80);
    const obj = String(object || "").trim().slice(0, 180);
    if (!subj || !rel || !obj) return null;
    const normKey = `${subj.toLowerCase()}|${rel.toLowerCase()}|${obj.toLowerCase()}`;
    const existing = data.facts.find(
      (f) => `${String(f.subject || "").toLowerCase()}|${String(f.relation || "").toLowerCase()}|${String(f.object || "").toLowerCase()}` === normKey,
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.verifiedCount = Number(existing.verifiedCount || 1) + 1;
      existing.confidence = Math.min(1, Number((Math.max(Number(existing.confidence || 0.7), confidence) + 0.05).toFixed(3)));
      existing.files = [...new Set([...(existing.files || []), ...files.filter(Boolean)])].slice(0, 10);
      existing.lastSeenAt = now;
      if (sourceRunId) existing.sourceRunId = sourceRunId;
      save();
      exportMarkdownDigest();
      return existing;
    }
    const fact = {
      id: `FX-${shortHash(normKey, 8)}`,
      subject: subj,
      relation: rel,
      object: obj,
      files: [...new Set((files || []).filter(Boolean))].slice(0, 10),
      confidence: Math.max(0.1, Math.min(1, Number(confidence || 0.85))),
      verifiedCount: 1,
      lastSeenAt: now,
      sourceRunId: sourceRunId || null,
    };
    data.facts.unshift(fact);
    if (data.facts.length > MAX_FACTS) {
      data.facts.sort((a, b) => ((b.confidence || 0) * (b.verifiedCount || 1)) - ((a.confidence || 0) * (a.verifiedCount || 1)));
      data.facts = data.facts.slice(0, MAX_FACTS);
    }
    save();
    exportMarkdownDigest();
    return fact;
  }

  /** Zaktualizuj epizodyczny profil pliku i powiąż go z testem w grafie faktów. */
  function updateFileProfile(filePath, { passed = true, testFiles = [], coEditedWith = [], errorSignature = "", note = "", sourceRunId = null } = {}) {
    const clean = String(filePath || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
    if (!clean) return null;
    const prev = data.fileProfiles[clean] || {
      path: clean,
      passCount: 0,
      failCount: 0,
      knownTestFiles: [],
      coEditedWith: [],
      lastErrorSignature: null,
      notes: [],
      updatedAt: null,
    };
    if (passed) prev.passCount = Number(prev.passCount || 0) + 1;
    else prev.failCount = Number(prev.failCount || 0) + 1;
    const validTests = (Array.isArray(testFiles) ? testFiles : []).map((t) => String(t || "").trim()).filter((t) => t && t !== clean);
    if (validTests.length > 0) {
      prev.knownTestFiles = [...new Set([...(prev.knownTestFiles || []), ...validTests])].slice(0, 8);
    }
    const validPeers = (Array.isArray(coEditedWith) ? coEditedWith : []).map((t) => String(t || "").trim()).filter((t) => t && t !== clean);
    if (validPeers.length > 0) {
      prev.coEditedWith = [...new Set([...(prev.coEditedWith || []), ...validPeers])].slice(0, 10);
    }
    if (errorSignature) prev.lastErrorSignature = String(errorSignature).slice(0, 160);
    else if (passed) prev.lastErrorSignature = null;
    if (note) {
      prev.notes = [String(note).slice(0, 220), ...(prev.notes || []).filter((n) => n !== String(note).slice(0, 220))].slice(0, 6);
    }
    prev.updatedAt = new Date().toISOString();
    data.fileProfiles[clean] = prev;
    save();
    if (passed && validTests.length > 0) {
      recordFactLink({
        subject: clean,
        relation: "weryfikowany_przez",
        object: validTests[0],
        files: [clean, validTests[0]],
        confidence: 0.9,
        sourceRunId,
      });
    } else {
      exportMarkdownDigest();
    }
    return prev;
  }

  /** Zapisz obserwację / wykrytą niedoskonałość od Modelu Nadzorującego. */
  function recordSupervisorInsight(insight = {}) {
    const entry = {
      id: `SI-${shortHash(`${insight.file || ""}|${insight.finding || insight.verdictPl || ""}|${Date.now()}`, 8)}`,
      coherenceScore: typeof insight.coherenceScore === "number" ? Math.max(0, Math.min(100, Math.round(insight.coherenceScore))) : null,
      verdictPl: String(insight.verdictPl || "").slice(0, 420),
      category: String(insight.category || "architecture"),
      severity: String(insight.severity || "info"),
      file: String(insight.file || "").slice(0, 160),
      finding: String(insight.finding || "").slice(0, 360),
      suggestedGoal: String(insight.suggestedGoal || "").slice(0, 360),
      reviewerModel: String(insight.reviewerModel || "deterministic-critic"),
      queuedTaskId: insight.queuedTaskId || null,
      at: new Date().toISOString(),
    };
    data.supervisorInsights.unshift(entry);
    if (data.supervisorInsights.length > MAX_INSIGHTS) {
      data.supervisorInsights = data.supervisorInsights.slice(0, MAX_INSIGHTS);
    }
    save();
    exportMarkdownDigest();
    return entry;
  }

  /** Zaktualizuj zapamiętaną architekturę projektu ze skanu repo-intel. */
  function updateArchitecture(repoIndex) {
    data.architecture = {
      name: repoIndex.profile.name,
      languages: repoIndex.profile.languages,
      packageManager: repoIndex.profile.packageManager,
      totalFiles: repoIndex.totalFiles,
      edgeCount: repoIndex.edgeCount,
      coreModules: repoIndex.coreModules.slice(0, 12),
      testCommands: repoIndex.profile.testCommands.map((c) => c.label),
      lintCommands: repoIndex.profile.lintCommands.map((c) => c.label),
      typecheckCommands: repoIndex.profile.typecheckCommands.map((c) => c.label),
      buildCommands: repoIndex.profile.buildCommands.map((c) => c.label),
      projectRules: repoIndex.profile.projectRules,
      updatedAt: new Date().toISOString(),
    };
    save();
  }

  /** Zapisz zweryfikowaną lekcję Błąd -> Rozwiązanie (wyłącznie po realnym FAIL -> PASS!). */
  function recordVerifiedLesson({ errorSignature, errorSummary, rootCause, fixSummary, files = [], strategy = "direct_patch", runId }) {
    const sig = String(errorSignature || "").trim();
    if (!sig || !fixSummary) return null;
    const id = `L-${shortHash(`${sig}|${fixSummary}`, 8)}`;
    const existing = data.lessons.find((l) => l.errorSignature === sig);
    if (existing) {
      existing.fixSummary = String(fixSummary).slice(0, 500);
      existing.rootCause = String(rootCause || existing.rootCause || "").slice(0, 300);
      existing.files = [...new Set([...(existing.files || []), ...files])].slice(0, 10);
      existing.verifiedCount = (existing.verifiedCount || 1) + 1;
      existing.utilityScore = Math.min(1, Number(((existing.utilityScore || 0.7) + 0.1).toFixed(3)));
      existing.lastUsedAt = new Date().toISOString();
      save();
      exportMarkdownDigest();
      return existing;
    }
    const lesson = {
      id,
      errorSignature: sig,
      errorSummary: String(errorSummary || "").slice(0, 360),
      rootCause: String(rootCause || "").slice(0, 300),
      fixSummary: String(fixSummary).slice(0, 500),
      files: [...new Set(files)].slice(0, 10),
      strategy,
      runId: runId || null,
      verifiedCount: 1,
      utilityScore: 0.8,
      createdAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
    };
    data.lessons.unshift(lesson);
    if (data.lessons.length > MAX_LESSONS) {
      data.lessons.sort((a, b) => (b.utilityScore || 0) - (a.utilityScore || 0));
      data.lessons = data.lessons.slice(0, MAX_LESSONS);
    }
    save();
    exportMarkdownDigest();
    return lesson;
  }

  /** Zapisz nieudaną próbę (twardy anti-loop). */
  function recordFailedAttempt({ goal, errorSignature, strategy, attemptSummary, files = [], provider, model, runId }) {
    const entry = {
      id: `F-${shortHash(`${errorSignature}|${strategy}|${attemptSummary}|${Date.now()}`, 8)}`,
      goal: String(goal || "").slice(0, 200),
      errorSignature: String(errorSignature || "unknown").slice(0, 200),
      strategy: String(strategy || "unknown"),
      attemptSummary: String(attemptSummary || "").slice(0, 360),
      files: [...new Set(files)].slice(0, 8),
      provider: provider || null,
      model: model || null,
      runId: runId || null,
      at: new Date().toISOString(),
    };
    data.failedAttempts.unshift(entry);
    if (data.failedAttempts.length > MAX_FAILED) data.failedAttempts = data.failedAttempts.slice(0, MAX_FAILED);
    save();
    return entry;
  }

  /** Zapisz istotną decyzję techniczną powiązaną z zadaniem i dowodem testów (R3). */
  function recordDecision({ title, rationale, files = [], runId, testEvidence }) {
    if (!title) return null;
    const dec = {
      id: `D-${shortHash(`${title}|${Date.now()}`, 8)}`,
      title: String(title).slice(0, 160),
      rationale: String(rationale || "").slice(0, 400),
      files: [...new Set(files)].slice(0, 12),
      runId: runId || null,
      testEvidence: String(testEvidence || "").slice(0, 200),
      at: new Date().toISOString(),
    };
    data.decisions.unshift(dec);
    if (data.decisions.length > MAX_DECISIONS) data.decisions = data.decisions.slice(0, MAX_DECISIONS);
    save();
    return dec;
  }

  /** Zapisz wynik wywołania modelu dla danej roli (uczenie routera). */
  function recordModelOutcome({ provider, model, role, ok, verifiedPass = null, latencyMs = 0, rateLimited = false, tokensIn = 0, tokensOut = 0 }) {
    const key = `${provider}::${model}::${role}`;
    const cur = data.modelStats[key] || {
      provider,
      model,
      role,
      calls: 0,
      successes: 0,
      failures: 0,
      rateLimits: 0,
      verifiedRuns: 0,
      verifiedPasses: 0,
      avgLatencyMs: 0,
      totalTokensIn: 0,
      totalTokensOut: 0,
      lastUsedAt: null,
      empiricalCalls: 0,
      empiricalVerifiedPasses: 0,
      empiricalPassRate: null,
      measurementSource: "empirical",
    };
    cur.calls += 1;
    cur.empiricalCalls = cur.calls;
    if (ok) cur.successes += 1;
    else cur.failures += 1;
    if (rateLimited) cur.rateLimits += 1;
    if (verifiedPass !== null) {
      cur.verifiedRuns += 1;
      if (verifiedPass) cur.verifiedPasses += 1;
      cur.empiricalVerifiedPasses = cur.verifiedPasses;
      cur.empiricalPassRate = Number((cur.verifiedPasses / Math.max(1, cur.verifiedRuns)).toFixed(3));
    }
    cur.measurementSource = "empirical";
    if (latencyMs > 0) {
      cur.avgLatencyMs = cur.avgLatencyMs
        ? Math.round(cur.avgLatencyMs * 0.7 + latencyMs * 0.3)
        : Math.round(latencyMs);
    }
    cur.totalTokensIn += Number(tokensIn || 0);
    cur.totalTokensOut += Number(tokensOut || 0);
    cur.lastUsedAt = new Date().toISOString();
    data.modelStats[key] = cur;
    save();
    return cur;
  }

  /** Zwróć wyuczoną skuteczność (0..1) modelu dla danej roli (null przy braku próbki). */
  function getModelScore(provider, model, role) {
    const stat = data.modelStats[`${provider}::${model}::${role}`];
    if (!stat || stat.calls < 2) return null;
    const callRate = (stat.successes + 1) / (stat.calls + 2);
    const verifyRate = stat.verifiedRuns > 0
      ? (stat.verifiedPasses + 0.5) / (stat.verifiedRuns + 1)
      : callRate;
    const rateLimitPenalty = Math.min(0.25, (stat.rateLimits / Math.max(1, stat.calls)) * 0.4);
    return Math.max(0, Math.min(1, Number((0.4 * callRate + 0.6 * verifyRate - rateLimitPenalty).toFixed(3))));
  }

  /** Zapisz skuteczność strategii wykonawczej/naprawczej. */
  function recordStrategyOutcome(strategy, succeeded, iterations = 1) {
    const cur = data.strategyStats[strategy] || { strategy, runs: 0, successes: 0, avgIterations: 0, lastUsedAt: null };
    cur.runs += 1;
    if (succeeded) cur.successes += 1;
    cur.avgIterations = cur.runs === 1
      ? iterations
      : Number(((cur.avgIterations * (cur.runs - 1) + iterations) / cur.runs).toFixed(2));
    cur.lastUsedAt = new Date().toISOString();
    data.strategyStats[strategy] = cur;
    save();
    return cur;
  }

  /** Zapisz zwięzły wpis historii wykonanego zadania. */
  function recordTaskHistory(entry) {
    data.taskHistory.unshift({
      runId: entry.runId,
      goal: String(entry.goal || "").slice(0, 220),
      status: entry.status,
      strategy: entry.strategy || "direct_patch",
      modifiedFiles: (entry.modifiedFiles || []).slice(0, 20),
      testsPassed: Boolean(entry.testsPassed),
      iterations: Number(entry.iterations || 0),
      providersUsed: [...new Set(entry.providersUsed || [])],
      summary: String(entry.summary || "").slice(0, 320),
      finishedAt: new Date().toISOString(),
    });
    if (data.taskHistory.length > MAX_HISTORY) data.taskHistory = data.taskHistory.slice(0, MAX_HISTORY);
    save();
    exportMarkdownDigest();
  }

  /** Wyszukaj najbardziej trafne doświadczenia (lekcje + nieudane próby + decyzje + bridge project-memory). */
  function recallForContext({ goal = "", errorSignature = "", files = [], maxChars = 1800 } = {}) {
    const qTokens = tokenize(`${goal} ${errorSignature} ${files.join(" ")}`);
    const scoredLessons = data.lessons
      .map((l) => {
        let score = (l.utilityScore || 0.5) * 0.35;
        if (errorSignature && l.errorSignature === errorSignature) score += 2.0;
        score += overlapScore(qTokens, tokenize(`${l.errorSignature} ${l.errorSummary} ${l.rootCause} ${l.fixSummary} ${(l.files || []).join(" ")}`));
        return { item: l, score };
      })
      .filter((x) => x.score >= 0.35)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    const scoredFailures = data.failedAttempts
      .map((f) => {
        let score = 0;
        if (errorSignature && f.errorSignature === errorSignature) score += 2.0;
        score += overlapScore(qTokens, tokenize(`${f.goal} ${f.errorSignature} ${f.attemptSummary} ${(f.files || []).join(" ")}`));
        return { item: f, score };
      })
      .filter((x) => x.score >= 0.4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    const scoredDecisions = data.decisions
      .map((d) => ({
        item: d,
        score: overlapScore(qTokens, tokenize(`${d.title} ${d.rationale} ${(d.files || []).join(" ")}`)),
      }))
      .filter((x) => x.score >= 0.25)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const scoredFacts = (data.facts || [])
      .map((f) => ({
        item: f,
        score: overlapScore(qTokens, tokenize(`${f.subject} ${f.relation} ${f.object} ${(f.files || []).join(" ")}`)) + ((f.confidence || 0.5) * 0.15),
      }))
      .filter((x) => x.score >= 0.25)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    const matchedProfiles = [];
    for (const f of Array.isArray(files) ? files : []) {
      const clean = String(f || "").replace(/\\/g, "/").replace(/^\.\//, "");
      if (clean && data.fileProfiles && data.fileProfiles[clean]) {
        matchedProfiles.push(data.fileProfiles[clean]);
      }
    }

    const bridge = readJarvisProjectMemoryBridge(root);
    const lines = [];
    if (matchedProfiles.length) {
      lines.push("Profile plików docelowych (pamięć epizodyczna):");
      for (const p of matchedProfiles.slice(0, 4)) {
        const tests = (p.knownTestFiles || []).join(", ") || "brak";
        lines.push(`- ${p.path}: PASS=${p.passCount || 0}, FAIL=${p.failCount || 0}, testy=[${tests}]${p.lastErrorSignature ? `, ostatni błąd=${p.lastErrorSignature}` : ""}`);
      }
    }
    if (scoredFacts.length) {
      lines.push("Połączone fakty z grafu wiedzy:");
      for (const { item } of scoredFacts) {
        lines.push(`- ${item.subject} --${item.relation}--> ${item.object} (pewność ${Math.round((item.confidence || 0.8) * 100)}%)`);
      }
    }
    if (scoredLessons.length) {
      lines.push("Zweryfikowane rozwiązania podobnych błędów:");
      for (const { item } of scoredLessons) {
        lines.push(`- [${item.id}] Błąd: ${item.errorSummary.slice(0, 120)} => Rozwiązanie: ${item.fixSummary}`);
      }
    }
    if (scoredFailures.length) {
      lines.push("Wcześniejsze nieudane podejścia (NIE powtarzaj bez zmiany strategii):");
      for (const { item } of scoredFailures) {
        lines.push(`- [${item.strategy}] ${item.attemptSummary.slice(0, 140)}`);
      }
    }
    if (scoredDecisions.length) {
      lines.push("Istotne decyzje techniczne w tym repo:");
      for (const { item } of scoredDecisions) {
        lines.push(`- ${item.title}: ${item.rationale.slice(0, 140)}`);
      }
    }
    const adrs = bridge?.adrs || [];
    const projectChecks = bridge?.checks
      ? Object.entries(bridge.checks).map(([name, status]) => ({ name, status }))
      : [];
    if (adrs.length) {
      lines.push(`Decyzje ADR (project-memory): ${adrs.slice(-4).map((a) => `${a.file} — ${a.title} [${a.status}]`).join(" | ")}`);
    }
    if (projectChecks.length) {
      lines.push(`Stan weryfikacji project-memory: ${projectChecks.map((c) => `${c.name}=${c.status}`).join(", ")}`);
    }
    if (bridge?.failedAttempts?.length) {
      lines.push(`Dziennik project-memory (failed-attempts): ${bridge.failedAttempts.slice(-3).join(" | ")}`);
    }

    const text = lines.join("\n").slice(0, maxChars);
    return {
      text,
      lessons: scoredLessons.map((x) => x.item),
      failedAttempts: scoredFailures.map((x) => x.item),
      decisions: scoredDecisions.map((x) => x.item),
      facts: scoredFacts.map((x) => x.item),
      fileProfiles: matchedProfiles,
      adrs,
      projectChecks,
      projectMemoryBridge: bridge,
    };
  }

  /** Zsyntetyzuj zwartą kapsułę kontekstu kognitywnego dla agenta / Nadzorcy. */
  function synthesizeCognitiveBrief(opts = {}) {
    const recalled = recallForContext({ ...opts, maxChars: opts.maxChars || 2400 });
    const latestInsight = data.supervisorInsights?.[0] || null;
    const extra = latestInsight && latestInsight.verdictPl
      ? `\nOstatni werdykt Nadzorcy (${latestInsight.coherenceScore ?? "—"}/100): ${latestInsight.verdictPl}`
      : "";
    return {
      ...recalled,
      latestInsight,
      briefText: `${recalled.text}${extra}`.trim().slice(0, opts.maxChars || 2400),
    };
  }

  // --- SECOND BRAIN SQLITE WAL + FTS5 (synchronizowany z memory.json, twarda blokada prywatności) ---
  const sqlitePath = path.join(baseDir, "memory.sqlite");
  let ftsDb = null;
  let ftsKind = "none";

  const initFtsDb = () => {
    if (!DatabaseSyncClass) return;
    try {
      fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });
      ftsDb = new DatabaseSyncClass(sqlitePath);
      try { ftsDb.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;"); } catch { /* ignore */ }
      ftsDb.exec(`
        CREATE TABLE IF NOT EXISTS memory_entries (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          files_json TEXT NOT NULL,
          privacy TEXT NOT NULL DEFAULT 'repo_local',
          confidence REAL NOT NULL DEFAULT 0.85,
          verified_count INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
          id UNINDEXED,
          kind,
          title,
          body,
          files
        );
      `);
      if (process.platform !== "win32" && fs.existsSync(sqlitePath)) {
        try { fs.chmodSync(sqlitePath, 0o600); } catch { /* ignore */ }
      }
      ftsKind = "sqlite_fts5_wal";
      // Migracja istniejących wpisów z memory.json przy otwarciu
      const syncStmt = ftsDb.prepare(`
        INSERT INTO memory_entries (id, kind, title, body, files_json, privacy, confidence, verified_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          body = excluded.body,
          files_json = excluded.files_json,
          updated_at = excluded.updated_at
      `);
      const existingCheck = ftsDb.prepare("SELECT id FROM memory_fts WHERE id = ?");
      const insFts = ftsDb.prepare("INSERT INTO memory_fts (id, kind, title, body, files) VALUES (?, ?, ?, ?, ?)");
      const seedEntry = (id, kind, title, body, files = [], privacy = "repo_local", confidence = 0.85, verifiedCount = 1) => {
        if (!id || !title) return;
        const cleanTitle = String(redactDeep(String(title)).value || "");
        const cleanBody = String(redactDeep(String(body || "")).value || "");
        const filesArr = Array.isArray(files) ? files.filter(Boolean).map(String) : [];
        syncStmt.run(id, kind, cleanTitle, cleanBody, JSON.stringify(filesArr), privacy, confidence, verifiedCount, new Date().toISOString());
        if (!existingCheck.get(id)) {
          insFts.run(id, kind, cleanTitle, cleanBody, filesArr.join(" "));
        }
      };
      for (const l of data.lessons || []) {
        seedEntry(l.id, "lesson", l.errorSignature || l.id, `${l.errorSummary || ""} ${l.fixSummary || ""}`, l.files, "repo_local", l.utilityScore || 0.8, l.verifiedCount || 1);
      }
      for (const d of data.decisions || []) {
        seedEntry(d.id, "decision", d.title || d.id, d.rationale || "", d.files, "repo_local", 0.9, 1);
      }
      for (const f of data.facts || []) {
        seedEntry(f.id, "fact", `${f.subject} -> ${f.relation}`, f.object || "", f.files, "repo_local", f.confidence || 0.85, f.verifiedCount || 1);
      }
    } catch {
      ftsDb = null;
      ftsKind = "none";
    }
  };
  initFtsDb();

  function upsertCustomEntry({ id = null, kind = "note", title = "", body = "", files = [], privacy = "repo_local", confidence = 0.9 } = {}) {
    const cleanTitle = String(redactDeep(String(title || "")).value || "").trim().slice(0, 200);
    const cleanBody = String(redactDeep(String(body || "")).value || "").trim().slice(0, 4000);
    if (!cleanTitle) return { ok: false, error: "Podaj tytuł wpisu pamięci." };
    const safePrivacy = privacy === "private" || privacy === "public_safe" ? privacy : "repo_local";
    const entryId = id || `MEM-${shortHash(`${kind}|${cleanTitle}|${Date.now()}`, 8)}`;
    const filesArr = Array.isArray(files) ? files.filter(Boolean).map(String).slice(0, 20) : [];
    const now = new Date().toISOString();
    if (ftsDb) {
      ftsDb.prepare(`
        INSERT INTO memory_entries (id, kind, title, body, files_json, privacy, confidence, verified_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(id) DO UPDATE SET
          kind = excluded.kind,
          title = excluded.title,
          body = excluded.body,
          files_json = excluded.files_json,
          privacy = excluded.privacy,
          confidence = excluded.confidence,
          updated_at = excluded.updated_at
      `).run(entryId, kind, cleanTitle, cleanBody, JSON.stringify(filesArr), safePrivacy, confidence, now);
      ftsDb.prepare("DELETE FROM memory_fts WHERE id = ?").run(entryId);
      ftsDb.prepare("INSERT INTO memory_fts (id, kind, title, body, files) VALUES (?, ?, ?, ?, ?)").run(
        entryId,
        kind,
        cleanTitle,
        cleanBody,
        filesArr.join(" "),
      );
    }
    return {
      ok: true,
      entry: { id: entryId, kind, title: cleanTitle, body: cleanBody, files: filesArr, privacy: safePrivacy, confidence, updatedAt: now },
    };
  }

  function deleteEntry(id) {
    const cleanId = String(id || "").trim();
    if (!cleanId) return { ok: false, deleted: false };
    let deleted = false;
    if (ftsDb) {
      const info = ftsDb.prepare("DELETE FROM memory_entries WHERE id = ?").run(cleanId);
      ftsDb.prepare("DELETE FROM memory_fts WHERE id = ?").run(cleanId);
      deleted = Number(info?.changes || 0) > 0;
    }
    const beforeLessons = data.lessons.length;
    data.lessons = data.lessons.filter((x) => x.id !== cleanId);
    const beforeFacts = data.facts.length;
    data.facts = data.facts.filter((x) => x.id !== cleanId);
    const beforeDec = data.decisions.length;
    data.decisions = data.decisions.filter((x) => x.id !== cleanId);
    if (data.lessons.length !== beforeLessons || data.facts.length !== beforeFacts || data.decisions.length !== beforeDec) {
      deleted = true;
      save();
    }
    return { ok: true, id: cleanId, deleted };
  }

  function listEntries({ kind = null, privacy = null, query = "", limit = 50 } = {}) {
    if (query && String(query).trim()) {
      return searchFts(query, { limit, allowPrivateForCloud: privacy === "private" || privacy === null });
    }
    if (!ftsDb) return [];
    const clauses = [];
    const params = [];
    if (kind) { clauses.push("kind = ?"); params.push(String(kind)); }
    if (privacy) { clauses.push("privacy = ?"); params.push(String(privacy)); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = ftsDb.prepare(`SELECT * FROM memory_entries ${where} ORDER BY updated_at DESC LIMIT ?`).all(...params, Math.min(200, Math.max(1, Number(limit) || 50)));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      files: JSON.parse(r.files_json || "[]"),
      privacy: r.privacy,
      confidence: r.confidence,
      verifiedCount: r.verified_count,
      updatedAt: r.updated_at,
    }));
  }

  /** Wyszukiwanie FTS5 BM25 z TWARDĄ BLOKADĄ prywatnych wpisów przed wysyłką do chmury! */
  function searchFts(query, { limit = 10, allowPrivateForCloud = false } = {}) {
    const safeMatch = sanitizeFts5Query(query);
    if (!safeMatch || !ftsDb) return [];
    try {
      const privacyFilter = allowPrivateForCloud ? "" : "AND e.privacy != 'private'";
      const rows = ftsDb.prepare(`
        SELECT e.*, bm25(memory_fts) AS rank
        FROM memory_fts
        JOIN memory_entries e ON e.id = memory_fts.id
        WHERE memory_fts MATCH ? ${privacyFilter}
        ORDER BY rank ASC
        LIMIT ?
      `).all(safeMatch, Math.min(50, Math.max(1, Number(limit) || 10)));
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        files: JSON.parse(r.files_json || "[]"),
        privacy: r.privacy,
        confidence: r.confidence,
        verifiedCount: r.verified_count,
        updatedAt: r.updated_at,
      }));
    } catch {
      return [];
    }
  }

  function exportBundle({ includePrivate = false } = {}) {
    const entries = listEntries({ limit: 500 }).filter((e) => includePrivate || e.privacy !== "private");
    return redactDeep({
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      repoRoot: root,
      includePrivate: Boolean(includePrivate),
      storageKind: ftsKind,
      entries,
      modelStats: data.modelStats,
    }).value;
  }

  /** Opcjonalny most read-only do istniejącej bazy SQLite FTS5 `electron/doc-brain-fts5.cjs`. */
  function queryDocBrainBridge(query, { dbPath = null, limit = 5 } = {}) {
    const candidatePath = dbPath || path.join(os.homedir(), ".config", "jarvis-ai-assistant", "doc-brain", "index.sqlite");
    if (!DatabaseSyncClass || !candidatePath || !fs.existsSync(candidatePath)) return [];
    const safeMatch = sanitizeFts5Query(query);
    if (!safeMatch) return [];
    let roDb = null;
    try {
      roDb = new DatabaseSyncClass(candidatePath, { readOnly: true });
      const rows = roDb.prepare("SELECT path, title, snippet(docs_fts, 2, '[', ']', '…', 18) AS snippet FROM docs_fts WHERE docs_fts MATCH ? LIMIT ?")
        .all(safeMatch, Math.min(20, Math.max(1, Number(limit) || 5)));
      return rows.map((r) => ({ source: "doc-brain-fts5", path: r.path, title: r.title, snippet: String(redactDeep(r.snippet || "").value || "") }));
    } catch {
      return [];
    } finally {
      try { roDb?.close(); } catch { /* ignore */ }
    }
  }

  const instance = {
    memPath,
    digestPath,
    sqlitePath,
    ftsKind,
    getSnapshot: () => ({
      ...data,
      cognitiveStats: {
        lessonsCount: data.lessons.length,
        factsCount: data.facts.length,
        fileProfilesCount: Object.keys(data.fileProfiles || {}).length,
        insightsCount: data.supervisorInsights.length,
        ftsKind,
      },
      projectMemoryBridge: readJarvisProjectMemoryBridge(root),
    }),
    updateArchitecture,
    recordVerifiedLesson,
    recordFailedAttempt,
    recordDecision,
    recordFactLink,
    updateFileProfile,
    recordSupervisorInsight,
    exportMarkdownDigest,
    recordModelOutcome,
    getModelScore,
    recordStrategyOutcome,
    recordTaskHistory,
    recallForContext,
    synthesizeCognitiveBrief,
    // Omega 2147: Second Brain SQLite FTS5 + CRUD + blokada prywatności
    upsertCustomEntry,
    deleteEntry,
    listEntries,
    searchFts,
    exportBundle,
    queryDocBrainBridge,
  };
  MEMORY_INSTANCES.set(cacheKey, instance);
  return instance;
}
