/**
 * JARVIS FORGE 16.0 — Silnik Słabych Punktów, Lepszych Rozwiązań przy Błędach,
 * Łączenia Faktów (Graf Wiedzy) oraz Bramki Weryfikacji Pomysłów (`STAGE_1_FORGE -> STAGE_2_JARVIS`).
 *
 * Przechowuje 4 żywe kolekcje w `.jarvis-forge/weak-points-ledger.json` (`0600`, `redactDeep`):
 * 1. `detectedErrors`      — wykryte błędy i słabe punkty (zadań, testów, Nadzorcy i audytów).
 * 2. `errorBornSolutions`  — lepsze rozwiązania odkryte podczas naprawy błędów (`FAIL -> PASS`).
 * 3. `factDiscoveries`     — nowe wnioski i pomysły powstałe z łączenia dwóch różnych faktów.
 * 4. `verifiedIdeas`       — pomysły przepuszczone przez 5-punktową Bramkę Weryfikacji Pomysłów
 *                            i wdrażane najpierw w Forge (`STAGE_1_FORGE`), a następnie w JARVIS (`STAGE_2_JARVIS`).
 */
import fs from "node:fs";
import path from "node:path";
import { atomicWriteFile, redactDeep, shortHash, touchesImmutableSecurityPath } from "./security.mjs";
import { scanLateralSystemObservations } from "./architecture-harmony.mjs";

const SCHEMA_VERSION = "1.0.0";
const STATE_REL_PATH = path.join(".jarvis-forge", "weak-points-ledger.json");
const DIGEST_REL_PATH = path.join(".jarvis-forge", "FORGE_WEAK_POINTS_AND_EVOLUTION.md");
const MAX_ITEMS_PER_LIST = 60;
const MAX_AUTO_QUEUED_PENDING = 8;

const PROTECTED_RE = /(?:^|\/)(?:\.env($|\.)|android\/app\/capacitor\.build\.gradle$|android\/capacitor\.settings\.gradle$|package-lock\.json$|electron-builder\.json$)|\.(?:jvs|jvault|keystore|jks|sqlite|db|apk)$/i;
const OVERBROAD_SCOPE_RE = /(?:przepisz cały|rozbij cały|wyodrębnij wszystkie|wszystkie regex-?y do tablicy|całkowita przebudowa|rewrite entire|refactor whole|przenieś wszystkie)/i;

const WEAK_POINTS_INSTANCES = new Map();

function normalizeRel(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

function classifyRolloutStage(targetFiles = [], verifyTestFile = "") {
  const all = [...(Array.isArray(targetFiles) ? targetFiles : []), verifyTestFile]
    .map(normalizeRel)
    .filter(Boolean);
  if (all.some((f) => f.startsWith("forge/") || f.startsWith("src/components/forge/") || /^tests\/forge/i.test(f))) {
    return "STAGE_1_FORGE";
  }
  return "STAGE_2_JARVIS";
}

const EVOLUTION_BLOCKED_SECURITY_PATHS = new Set([
  "forge/security.mjs",
  "forge/budget.mjs",
  "forge/guardrail-prompts.mjs",
  "AGENTS.md",
  "scripts/secret-scan.mjs",
]);

function isImmutableForEvolution(relPath) {
  const clean = normalizeRel(relPath);
  if (EVOLUTION_BLOCKED_SECURITY_PATHS.has(clean)) return true;
  if (clean.startsWith(".githooks/") || clean.startsWith(".agents/")) return true;
  return false;
}

function isSafeExistingFile(repoRoot, relPath) {
  const clean = normalizeRel(relPath);
  if (!clean || clean.includes("..") || path.isAbsolute(clean)) return false;
  if (PROTECTED_RE.test(clean)) return false;
  if (isImmutableForEvolution(clean)) return false;
  if (clean.startsWith(".git/") || clean.startsWith("node_modules/")) return false;
  const root = path.resolve(repoRoot);
  const abs = path.resolve(root, clean);
  if (!abs.startsWith(root + path.sep)) return false;
  return fs.existsSync(abs);
}

/**
 * 5-Punktowa Deterministyczna Bramka Weryfikacji Pomysłów (`verifyEvolutionIdea`):
 * Tylko atomowy, bezpieczny, przetestowany i niepowtarzalny pomysł dostaje zgodę na wdrożenie!
 */
export function verifyEvolutionIdea({ repoRoot, candidate = {}, existingTasks = [] }) {
  const root = path.resolve(repoRoot || process.cwd());
  const titlePl = String(candidate?.titlePl || candidate?.title || "").trim();
  const promptText = String(candidate?.prompt || candidate?.rationalePl || titlePl).trim();
  const rawTargets = (Array.isArray(candidate?.targetFiles) ? candidate.targetFiles : [])
    .map(normalizeRel)
    .filter(Boolean);
  const verifyTestFile = normalizeRel(candidate?.verifyTestFile || "");

  // 1) Bezpieczeństwo i istnienie plików docelowych
  const filesSafe =
    rawTargets.length > 0 &&
    rawTargets.every((f) => isSafeExistingFile(root, f));

  // 2) Realny plik testowy w tests/
  const hasRealTest =
    Boolean(verifyTestFile) &&
    /^tests\/.+\.test\.(?:ts|tsx|mjs|js)$/.test(verifyTestFile) &&
    isSafeExistingFile(root, verifyTestFile);

  // 3) Atomowy zakres (blokada zbyt szerokiego przepisywania całych dużych plików!)
  const tooManyFiles = rawTargets.length > 3;
  const overbroadText = OVERBROAD_SCOPE_RE.test(`${titlePl} ${promptText}`);
  const atomicScope = !tooManyFiles && !overbroadText;

  // 4) Brak duplikatu wśród zadań aktywnych lub niedawno ukończonych
  const normTitle = titlePl.toLowerCase().replace(/^\[nadzorca\]\s*/i, "").replace(/\s+/g, " ").trim();
  const titleTokens = new Set(normTitle.split(/\s+/).filter((w) => w.length >= 4));
  let isDup = false;
  for (const t of Array.isArray(existingTasks) ? existingTasks : []) {
    if (!t || !t.title) continue;
    if (t.status === "SKIPPED_SAFE") continue;
    const other = String(t.title).toLowerCase().replace(/^\[nadzorca\]\s*/i, "").replace(/\s+/g, " ").trim();
    if (!other) continue;
    if (other === normTitle) {
      isDup = true;
      break;
    }
    if (titleTokens.size >= 3) {
      let hits = 0;
      for (const tok of titleTokens) if (other.includes(tok)) hits += 1;
      if (hits / titleTokens.size >= 0.8) {
        isDup = true;
        break;
      }
    }
  }
  const notDuplicate = !isDup;

  // 5) Przypisanie etapu wdrożenia: najpierw rozwój Forge, następnie JARVIS
  const rolloutStage = classifyRolloutStage(rawTargets, verifyTestFile);
  const stageAssigned = rolloutStage === "STAGE_1_FORGE" || rolloutStage === "STAGE_2_JARVIS";

  const checks = { filesSafe, hasRealTest, atomicScope, notDuplicate, stageAssigned };
  const weights = { filesSafe: 25, hasRealTest: 25, atomicScope: 25, notDuplicate: 15, stageAssigned: 10 };
  let score = 0;
  for (const [k, w] of Object.entries(weights)) {
    if (checks[k]) score += w;
  }

  const reasons = [];
  if (!filesSafe) {
    const securityBlocked = rawTargets.length > 0 && touchesImmutableSecurityPath(rawTargets);
    reasons.push(
      securityBlocked
        ? "Pliki bezpieczeństwa/routera/polityk są chronione przed autonomiczną ewolucją — wymagana ręczna zmiana człowieka."
        : "Brak bezpiecznych, istniejących plików docelowych (lub naruszono listę chronioną).",
    );
  }
  if (!hasRealTest) reasons.push("Brak istniejącego pliku testowego w tests/*.test.{ts,mjs}.");
  if (!atomicScope) {
    reasons.push(
      overbroadText
        ? "Zbyt szeroka refaktoryzacja na jeden krok — wymagany podział na małe, bezpieczne łatki."
        : "Zbyt wiele plików docelowych naraz (>3).",
    );
  }
  if (!notDuplicate) reasons.push("Podobne zadanie istnieje już w kolejce lub historii.");

  const verifiedGood = filesSafe && hasRealTest && atomicScope && notDuplicate && stageAssigned && score >= 80;
  return {
    verifiedGood,
    score,
    rolloutStage,
    checks,
    reasonPl: verifiedGood
      ? `Wszystkie 5 bramek PASS (${score}/100) · etap ${rolloutStage === "STAGE_1_FORGE" ? "ETAP 1: FORGE" : "ETAP 2: JARVIS"}.`
      : reasons.join(" "),
  };
}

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

function inferPrimaryFileFromTask(task) {
  if (Array.isArray(task?.targetFiles) && task.targetFiles.length > 0) return normalizeRel(task.targetFiles[0]);
  if (task?.verifyTestFile) return normalizeRel(task.verifyTestFile);
  return "forge/nonstop-autonomous-queue.mjs";
}

export function createWeakPointsEvolutionEngine({ repoRoot, memory = null } = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const statePath = path.join(root, STATE_REL_PATH);
  const digestPath = path.join(root, DIGEST_REL_PATH);
  const cacheKey = path.resolve(statePath);

  if (WEAK_POINTS_INSTANCES.has(cacheKey)) {
    return WEAK_POINTS_INSTANCES.get(cacheKey);
  }

  let state = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    config: {
      autoEnqueueVerified: true,
      maxAutoQueuedPending: MAX_AUTO_QUEUED_PENDING,
    },
    detectedErrors: [],
    errorBornSolutions: [],
    factDiscoveries: [],
    verifiedIdeas: [],
  };

  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          ...state,
          ...parsed,
          config: {
            autoEnqueueVerified: parsed?.config?.autoEnqueueVerified !== false,
            maxAutoQueuedPending: Math.max(1, Math.min(20, Number(parsed?.config?.maxAutoQueuedPending || MAX_AUTO_QUEUED_PENDING))),
          },
          detectedErrors: Array.isArray(parsed.detectedErrors) ? parsed.detectedErrors : [],
          errorBornSolutions: Array.isArray(parsed.errorBornSolutions) ? parsed.errorBornSolutions : [],
          factDiscoveries: Array.isArray(parsed.factDiscoveries) ? parsed.factDiscoveries : [],
          verifiedIdeas: Array.isArray(parsed.verifiedIdeas) ? parsed.verifiedIdeas : [],
        };
      }
    }
  } catch { /* start clean */ }

  const exportMarkdownDigest = () => {
    try {
      const lines = [
        "# JARVIS Forge — Słabe Punkty, Odkrycia z Faktów i Zweryfikowane Pomysły",
        "",
        `> Ostatnia aktualizacja: \`${state.updatedAt}\` · Auto-dodawanie zweryfikowanych zadań: \`${state.config.autoEnqueueVerified}\``,
        "",
        `- **Wykryte błędy i słabe punkty:** ${state.detectedErrors.length}`,
        `- **Lepsze rozwiązania odkryte przy błędach:** ${state.errorBornSolutions.length}`,
        `- **Odkrycia z łączenia faktów:** ${state.factDiscoveries.length}`,
        `- **Zweryfikowane pomysły (Forge → JARVIS):** ${state.verifiedIdeas.length}`,
        "",
      ];
      if (state.detectedErrors.length > 0) {
        lines.push("## 1. Wykryte błędy i słabe punkty");
        for (const e of state.detectedErrors.slice(0, 12)) {
          lines.push(`- **[${e.status} · ${e.targetArea}]** ${e.titlePl} (\`${e.file}\`) — ${e.rootCausePl}`);
        }
        lines.push("");
      }
      if (state.errorBornSolutions.length > 0) {
        lines.push("## 2. Lepsze rozwiązania odkryte przy błędach");
        for (const s of state.errorBornSolutions.slice(0, 12)) {
          lines.push(`- **[${s.status} · ${s.targetArea}]** ${s.betterSolutionPl} — *${s.whyBetterPl}*`);
        }
        lines.push("");
      }
      if (state.factDiscoveries.length > 0) {
        lines.push("## 3. Odkrycia z łączenia faktów");
        for (const f of state.factDiscoveries.slice(0, 12)) {
          lines.push(`- **[${f.status} · ${f.confidencePct}%]** ${f.combinedInsightPl} → *${f.proposedActionPl}*`);
        }
        lines.push("");
      }
      if (state.verifiedIdeas.length > 0) {
        lines.push("## 4. Zweryfikowane pomysły rozwoju (ETAP 1: FORGE → ETAP 2: JARVIS)");
        for (const id of state.verifiedIdeas.slice(0, 15)) {
          lines.push(`- **[${id.rolloutStage} · ${id.status} · ${id.verification?.score || 0}/100]** ${id.titlePl}`);
        }
      }
      atomicWriteFile(digestPath, String(redactDeep(lines.join("\n")).value || ""), { mode: 0o600 });
    } catch { /* ignore */ }
  };

  const persist = () => {
    state.updatedAt = new Date().toISOString();
    atomicWriteFile(statePath, JSON.stringify(redactDeep(state).value, null, 2) + "\n", { mode: 0o600 });
    exportMarkdownDigest();
  };

  const upsert = (listName, item) => {
    const arr = state[listName];
    const idx = arr.findIndex((x) => x.fingerprint === item.fingerprint);
    if (idx >= 0) {
      arr[idx] = { ...arr[idx], ...item, id: arr[idx].id };
      return { added: false, entry: arr[idx] };
    }
    arr.unshift(item);
    if (arr.length > MAX_ITEMS_PER_LIST) {
      state[listName] = arr.slice(0, MAX_ITEMS_PER_LIST);
    }
    return { added: true, entry: item };
  };

  function bootstrapFromMemoryAndHistory() {
    const nowIso = new Date().toISOString();
    let changed = false;

    // 1) Dwa realne odkrycia z audytu ostatniej godziny (wdrożone natychmiast w Forge 16.0!)
    const builtInAuditErrors = [
      {
        fingerprint: "err:edit_file_ambiguous_no_context",
        detectedAt: nowIso,
        updatedAt: nowIso,
        targetArea: "FORGE",
        severity: "high",
        file: "forge/workspace.mjs",
        titlePl: "Błąd edit_file przy wielokrotnym dopasowaniu nie podawał sąsiednich linii",
        symptomPl: "Darmowy model otrzymywał wyłącznie numery linii (np. 105 i 172) bez kodu wokół nich i tracił dodatkową turę read_file.",
        rootCausePl: "Brak podglądu ±2 linii w applySearchReplaceEdits dla przypadku second !== -1.",
        status: "RESOLVED",
        linkedTaskId: null,
        resolvedCommitSha: "forge-16.0",
      },
      {
        fingerprint: "err:overbroad_supervisor_refactor",
        detectedAt: nowIso,
        updatedAt: nowIso,
        targetArea: "FORGE",
        severity: "high",
        file: "forge/supervisor-critic.mjs",
        titlePl: "Nadzorca wrzucał zbyt szerokie refaktoryzacje całych plików (SKIPPED_SAFE)",
        symptomPl: "Propozycja „Rozbij localToolCommands.ts na moduły wzorców” przekraczała budżet kroków darmowego modelu.",
        rootCausePl: "Brak bramki atomowego zakresu (`atomicScope`) przed włożeniem pomysłu do kolejki 24/7.",
        status: "RESOLVED",
        linkedTaskId: null,
        resolvedCommitSha: "forge-16.0",
      },
    ];
    for (const e of builtInAuditErrors) {
      if (!state.detectedErrors.some((x) => x.fingerprint === e.fingerprint)) {
        upsert("detectedErrors", { id: `WE-${shortHash(e.fingerprint, 7)}`, ...e });
        changed = true;
      }
    }

    const builtInSolutions = [
      {
        fingerprint: "sol:edit_file_disambiguation_preview",
        discoveredAt: nowIso,
        targetArea: "FORGE",
        triggerErrorPl: "Wielokrotne dopasowanie wzorca search w dużym pliku podczas edit_file",
        betterSolutionPl: "Zwracaj w błędzie edit_file podgląd ±2 linii przy obu liniach dopasowania",
        whyBetterPl: "Model od razu w następnym kroku wysyła unikalną łatkę zamiast zużywać kolejne read_file i budżet tokenów.",
        files: ["forge/workspace.mjs"],
        verifyTestFile: "tests/forgeWeakPointsEvolution.test.ts",
        status: "APPLIED",
        linkedTaskId: null,
        commitSha: "forge-16.0",
      },
      {
        fingerprint: "sol:watchdog_heal_stale_ready_to_apply",
        discoveredAt: nowIso,
        targetArea: "FORGE",
        triggerErrorPl: "Zadania READY_TO_APPLY blokowane przez chwilowo niezatwierdzoną edycję ręczną",
        betterSolutionPl: "Auto-odblokowanie osieroconych READY_TO_APPLY w runSelfHealNow()",
        whyBetterPl: "Gdy plik bazowy jest już czysty i stare worktree nie istnieje, kolejka sama wraca do wykonania zadania.",
        files: ["forge/nonstop-autonomous-queue.mjs"],
        verifyTestFile: "tests/forgeWeakPointsEvolution.test.ts",
        status: "APPLIED",
        linkedTaskId: null,
        commitSha: "forge-16.0",
      },
    ];
    for (const s of builtInSolutions) {
      if (!state.errorBornSolutions.some((x) => x.fingerprint === s.fingerprint)) {
        upsert("errorBornSolutions", { id: `WS-${shortHash(s.fingerprint, 7)}`, ...s });
        changed = true;
      }
    }

    // 2) Wczytaj prawdziwe lekcje i fakty z ExperienceMemory (bez duplikatów!)
    if (memory && typeof memory.getSnapshot === "function") {
      const snap = memory.getSnapshot();
      for (const l of (snap?.lessons || []).slice(0, 8)) {
        const sig = String(l?.errorSignature || "").trim();
        if (!sig) continue;
        const fp = `mem_lesson:${shortHash(sig.toLowerCase(), 8)}`;
        if (!state.errorBornSolutions.some((x) => x.fingerprint === fp)) {
          upsert("errorBornSolutions", {
            id: `WS-${shortHash(fp, 7)}`,
            fingerprint: fp,
            discoveredAt: l.verifiedAt || nowIso,
            targetArea: /forge|worktree|ready_to_apply/i.test(`${sig} ${l.fixSummary || ""}`) ? "FORGE" : "JARVIS",
            triggerErrorPl: String(l.errorSummary || sig).slice(0, 180),
            betterSolutionPl: String(l.fixSummary || sig).slice(0, 220),
            whyBetterPl: String(l.rootCause || "Zweryfikowane rozwiązanie z pamięci kognitywnej FAIL → PASS.").slice(0, 200),
            files: [],
            verifyTestFile: "",
            status: "APPLIED",
            linkedTaskId: null,
            commitSha: null,
          });
          changed = true;
        }
      }
      if (synthesizeFactConnections().addedCount > 0) changed = true;
    }

    if (changed) persist();
  }

  function synthesizeFactConnections() {
    let addedCount = 0;
    const nowIso = new Date().toISOString();
    const facts = memory && typeof memory.getSnapshot === "function" ? (memory.getSnapshot()?.facts || []) : [];
    const lateral = scanLateralSystemObservations(root, memory);

    // 1) Łączenie dwóch faktów z ExperienceMemory wskazujących na ten sam plik/podsystem
    const byFile = new Map();
    for (const f of facts.slice(0, 40)) {
      const key = String(f?.subject || "").trim();
      if (!key) continue;
      if (!byFile.has(key)) byFile.set(key, []);
      byFile.get(key).push(f);
    }
    for (const [subj, list] of byFile.entries()) {
      if (list.length < 2) continue;
      const a = list[0];
      const b = list[1];
      const fp = `fact_pair:${shortHash(`${subj}|${a.object}|${b.object}`, 8)}`;
      const res = upsert("factDiscoveries", {
        id: `WF-${shortHash(fp, 7)}`,
        fingerprint: fp,
        discoveredAt: nowIso,
        factAPl: `${a.subject} — ${a.relation} → ${a.object}`,
        factBPl: `${b.subject} — ${b.relation} → ${b.object}`,
        combinedInsightPl: `Moduł ${subj} ma wiele powiązanych zdarzeń — każda zmiana powinna przechodzić pełny zestaw powiązanych testów kontraktowych.`,
        proposedActionPl: `Dopisuj testy brzegowe dla ${subj} bezpośrednio w istniejącym pliku testowym zamiast tworzyć nowe pliki.`,
        targetArea: subj.startsWith("forge/") || subj.includes("forge") ? "FORGE" : "JARVIS",
        targetFiles: isSafeExistingFile(root, subj) ? [subj] : [],
        verifyTestFile: subj === "src/lib/localToolCommands.ts" ? "tests/localToolCommands.punctuation.test.ts" : "",
        confidencePct: 86,
        status: "SYNTHESIZED",
        linkedTaskId: null,
        commitSha: null,
      });
      if (res.added) addedCount += 1;
    }

    // 2) Spostrzeżenia z boku (połączenie stanu modułów z kontraktami między nimi)
    for (const finding of (lateral.findings || []).slice(0, 4)) {
      const fp = `lateral:${shortHash(finding.toLowerCase(), 8)}`;
      const isForge = /forge|worktree|supervisor/i.test(finding);
      const res = upsert("factDiscoveries", {
        id: `WF-${shortHash(fp, 7)}`,
        fingerprint: fp,
        discoveredAt: nowIso,
        factAPl: "Skan boczny architektury JARVIS",
        factBPl: "Historia ostatnich commitów i profili błędów",
        combinedInsightPl: String(finding).slice(0, 240),
        proposedActionPl: "Przygotuj małą, atomową poprawkę spójności z testem regresyjnym.",
        targetArea: isForge ? "FORGE" : "JARVIS",
        targetFiles: [],
        verifyTestFile: "",
        confidencePct: 84,
        status: "SYNTHESIZED",
        linkedTaskId: null,
        commitSha: null,
      });
      if (res.added) addedCount += 1;
    }

    // 3) Stała reguła meta-ewolucji: połączenie faktu o bramce Edit + faktu o bramce pomysłów
    const metaFp = "fact_meta:forge_first_then_jarvis";
    if (!state.factDiscoveries.some((x) => x.fingerprint === metaFp)) {
      upsert("factDiscoveries", {
        id: `WF-${shortHash(metaFp, 7)}`,
        fingerprint: metaFp,
        discoveredAt: nowIso,
        factAPl: "Skuteczność Forge 14–15 rośnie natychmiast po małych poprawkach narzędzi ACI (np. vitest allowlist, ±2 linii edit_file).",
        factBPl: "Ulepszony Forge automatycznie wdraża czystsze commity i Hot-Sync do JARVIS-a bez błędów.",
        combinedInsightPl: "Kolejność ETAP 1: rozwój Forge → ETAP 2: rozwój JARVIS daje mnożnikowy wzrost jakości wszystkich kolejnych zadań.",
        proposedActionPl: "Nadawaj wyższy priorytet zweryfikowanym pomysłom STAGE_1_FORGE przed STAGE_2_JARVIS.",
        targetArea: "FORGE",
        targetFiles: ["forge/weak-points-evolution.mjs"],
        verifyTestFile: "tests/forgeWeakPointsEvolution.test.ts",
        confidencePct: 96,
        status: "APPLIED",
        linkedTaskId: null,
        commitSha: "forge-16.0",
      });
      addedCount += 1;
    }

    return { addedCount };
  }

  function registerAndMaybeEnqueueIdea({ candidate, originKind = "supervisor", enqueueTaskFn = null, existingTasks = [], forceAutoEnqueue = null }) {
    const verification = verifyEvolutionIdea({ repoRoot: root, candidate, existingTasks });
    const titlePl = String(candidate?.titlePl || candidate?.title || "Nowy pomysł ulepszenia").trim().slice(0, 130);
    const targetFiles = (Array.isArray(candidate?.targetFiles) ? candidate.targetFiles : []).map(normalizeRel).filter(Boolean).slice(0, 3);
    const verifyTestFile = normalizeRel(candidate?.verifyTestFile || "");
    const promptText = String(candidate?.prompt || candidate?.rationalePl || titlePl).trim().slice(0, 1600);
    const fp = `idea:${shortHash(`${verification.rolloutStage}|${titlePl.toLowerCase()}`, 8)}`;

    const pendingAutoCount = (Array.isArray(existingTasks) ? existingTasks : [])
      .filter((t) => t && t.status === "PENDING" && t.category === "weak_point_evolution").length;
    const allowAuto = forceAutoEnqueue !== null ? Boolean(forceAutoEnqueue) : state.config.autoEnqueueVerified;

    let status = verification.verifiedGood ? "VERIFIED_READY" : "REJECTED_BY_GATE";
    let linkedTaskId = null;

    if (verification.verifiedGood && allowAuto && typeof enqueueTaskFn === "function" && pendingAutoCount < state.config.maxAutoQueuedPending) {
      const stagePrefix = verification.rolloutStage === "STAGE_1_FORGE" ? "[ETAP 1: FORGE]" : "[ETAP 2: JARVIS]";
      const enq = enqueueTaskFn({
        title: `${stagePrefix} ${titlePl}`.slice(0, 120),
        prompt:
          `[ZWERYFIKOWANE ULEPSZENIE ${verification.rolloutStage} · ${verification.score}/100 · 0,00 PLN]\n` +
          `${promptText}\n` +
          `Pliki docelowe: ${targetFiles.join(", ")}\n` +
          `Test weryfikacyjny: ${verifyTestFile}\n` +
          `WYMAGANIE: wprowadź małą, chirurgiczną zmianę przez edit_file, uruchom npx vitest run --maxWorkers=1 ${verifyTestFile} i wywołaj finish_task.`,
        category: "weak_point_evolution",
        targetFiles,
        verifyTestFile,
        priorityFront: verification.rolloutStage === "STAGE_1_FORGE",
      });
      if (enq?.ok && enq.task?.id) {
        status = "VERIFIED_QUEUED";
        linkedTaskId = enq.task.id;
      }
    }

    const res = upsert("verifiedIdeas", {
      id: `WI-${shortHash(fp, 7)}`,
      fingerprint: fp,
      createdAt: new Date().toISOString(),
      originKind,
      rolloutStage: verification.rolloutStage,
      titlePl,
      rationalePl: String(candidate?.rationalePl || verification.reasonPl).slice(0, 320),
      prompt: promptText,
      targetFiles,
      verifyTestFile,
      verification,
      status,
      linkedTaskId,
      implementedCommitSha: null,
    });
    persist();
    return { ok: true, added: res.added, idea: res.entry, verification };
  }

  function ingestTaskFailure({ task, stage = "verify", errorOutput = "", enqueueTaskFn = null, existingTasks = [] }) {
    if (!task) return null;
    const primaryFile = inferPrimaryFileFromTask(task);
    const errText = String(errorOutput || task.lastError || "Błąd weryfikacji zadania").replace(/\s+/g, " ").trim();
    const isForge = primaryFile.startsWith("forge/") || primaryFile.includes("components/forge/") || /^tests\/forge/i.test(primaryFile);
    const fp = `task_fail:${task.id}:${shortHash(errText.slice(0, 90), 6)}`;
    const nowIso = new Date().toISOString();

    const errRes = upsert("detectedErrors", {
      id: `WE-${shortHash(fp, 7)}`,
      fingerprint: fp,
      detectedAt: nowIso,
      updatedAt: nowIso,
      targetArea: isForge ? "FORGE" : "JARVIS",
      severity: /harmony|tsc|security|secret/i.test(`${stage} ${errText}`) ? "high" : "medium",
      file: primaryFile,
      titlePl: `Problem w zadaniu „${String(task.title || task.id).slice(0, 80)}” (${stage})`,
      symptomPl: errText.slice(0, 220),
      rootCausePl: /no-files-modified/i.test(errText)
        ? "Model nie zapisał realnej zmiany na dysku (potrzebny mniejszy, jednoznaczny krok)."
        : /niezatwierdzone zmiany/i.test(errText)
          ? "Kolizja z równoległą edycją pliku w głównym drzewie roboczym."
          : /limit cykli|timeout/i.test(errText)
            ? "Zakres zadania był zbyt duży na jedną turę darmowego modelu."
            : errText.slice(0, 180),
      status: "DETECTED",
      linkedTaskId: null,
      resolvedCommitSha: null,
    });

    // Jeśli błąd był czysto spowodowany zbyt szerokim zadaniem lub chwilowym konfliktem, spróbuj zarejestrować atomową poprawkę
    let queuedFix = null;
    if (
      state.config.autoEnqueueVerified &&
      typeof enqueueTaskFn === "function" &&
      task.category !== "weak_point_evolution" &&
      task.verifyTestFile &&
      isSafeExistingFile(root, task.verifyTestFile)
    ) {
      const fixRes = registerAndMaybeEnqueueIdea({
        candidate: {
          titlePl: `Minimalna poprawka testowa po błędzie: ${String(task.title || task.id).slice(0, 62)}`,
          rationalePl: `Automatycznie zawężona naprawa po wykrytym błędzie (${stage}) — tylko 1 mały przypadek w ${task.verifyTestFile}.`,
          prompt: `Poprzednie zadanie nie przeszło (${stage}: ${errText.slice(0, 180)}). Dopisz JEDEN mały, konkretny przypadek testowy w ${task.verifyTestFile} pokrywający cel zadania "${task.title}" i sprawdź vitest.`,
          targetFiles: [task.verifyTestFile],
          verifyTestFile: task.verifyTestFile,
        },
        originKind: "error_fix",
        enqueueTaskFn,
        existingTasks,
      });
      if (fixRes.idea?.status === "VERIFIED_QUEUED") {
        queuedFix = fixRes.idea;
        errRes.entry.status = "QUEUED";
        errRes.entry.linkedTaskId = fixRes.idea.linkedTaskId;
      }
    }

    persist();
    return { error: errRes.entry, queuedFix };
  }

  function ingestTaskSuccess({ task, commitSha = null, repairUsed = false, previousError = "" }) {
    if (!task) return null;
    const nowIso = new Date().toISOString();

    for (const err of state.detectedErrors) {
      if (err.linkedTaskId === task.id || (task.verifyTestFile && err.file === task.verifyTestFile && err.status === "DETECTED")) {
        err.status = "RESOLVED";
        err.resolvedCommitSha = commitSha || err.resolvedCommitSha;
        err.updatedAt = nowIso;
      }
    }
    for (const idea of state.verifiedIdeas) {
      if (idea.linkedTaskId === task.id) {
        idea.status = "IMPLEMENTED";
        idea.implementedCommitSha = commitSha || idea.implementedCommitSha;
      }
    }

    if (repairUsed && previousError) {
      const primaryFile = inferPrimaryFileFromTask(task);
      const fp = `sol_repair:${task.id}:${commitSha || shortHash(nowIso, 6)}`;
      upsert("errorBornSolutions", {
        id: `WS-${shortHash(fp, 7)}`,
        fingerprint: fp,
        discoveredAt: nowIso,
        targetArea: primaryFile.startsWith("forge/") || primaryFile.includes("components/forge/") ? "FORGE" : "JARVIS",
        triggerErrorPl: String(previousError).slice(0, 180),
        betterSolutionPl: `Automatyczna samonaprawa zakończona sukcesem w zadaniu „${String(task.title || task.id).slice(0, 72)}”`,
        whyBetterPl: "Połączenie diagnozy Nadzorcy z Cross-Model Pivot pozwoliło samodzielnie przejść testy bez interwencji człowieka.",
        files: Array.isArray(task.changedFiles) ? task.changedFiles.slice(0, 4) : [],
        verifyTestFile: task.verifyTestFile || "",
        status: "APPLIED",
        linkedTaskId: task.id,
        commitSha,
      });
    }

    synthesizeFactConnections();
    persist();
    return { ok: true };
  }

  function ingestSupervisorReport(report) {
    if (!report || typeof report !== "object") return;
    const nowIso = new Date().toISOString();
    for (const finding of Array.isArray(report.lateralFindings) ? report.lateralFindings.slice(0, 6) : []) {
      const fp = `sup_lat:${shortHash(String(finding).toLowerCase(), 8)}`;
      upsert("factDiscoveries", {
        id: `WF-${shortHash(fp, 7)}`,
        fingerprint: fp,
        discoveredAt: nowIso,
        factAPl: `Audyt Nadzorcy (${report.reviewerModel || "Critic"})`,
        factBPl: `Ocena harmonii: ${report.harmonyScore ?? "—"}/100`,
        combinedInsightPl: String(finding).slice(0, 240),
        proposedActionPl: "Przekaż jako mały, atomowy pomysł przez 5-punktową Bramkę Weryfikacji.",
        targetArea: /forge|worktree|supervisor/i.test(String(finding)) ? "FORGE" : "JARVIS",
        targetFiles: [],
        verifyTestFile: "",
        confidencePct: 88,
        status: "SYNTHESIZED",
        linkedTaskId: null,
        commitSha: null,
      });
    }
    synthesizeFactConnections();
    persist();
  }

  async function runDeepWeakPointAndFactScan({ providerPool = null, existingTasks = [], enqueueTaskFn = null } = {}) {
    const factRes = synthesizeFactConnections();
    const addedIdeas = [];
    let reviewerModel = "deterministic-scanner";

    if (providerPool && typeof providerPool.invokeForRole === "function") {
      try {
        const recentErrLines = state.detectedErrors
          .slice(0, 5)
          .map((e) => `- [${e.targetArea}] ${e.titlePl} (${e.file})`)
          .join("\n");
        const factLines = state.factDiscoveries
          .slice(0, 5)
          .map((f) => `- ${f.combinedInsightPl}`)
          .join("\n");
        const reply = await providerPool.invokeForRole("architect", {
          system:
            "Jesteś Architektem Samorozwoju JARVIS Forge (0,00 PLN). Na podstawie wykrytych błędów i odkryć z łączenia faktów " +
            "zaproponuj 1–2 MAŁE, ATOMOWE, bezpieczne pomysły ulepszeń (najpierw dla Forge, potem dla JARVIS-a). " +
            "NIE proponuj przepisywania całych plików. Odpowiedz WYŁĄCZNIE JSON-em:\n" +
            '{"ideas":[{"titlePl":"...","rationalePl":"...","prompt":"...","targetFiles":["istniejący/plik"],"verifyTestFile":"tests/istniejący.test.ts"}]}',
          messages: [{
            role: "user",
            content: `Wykryte błędy:\n${recentErrLines || "brak"}\n\nOdkrycia z faktów:\n${factLines || "brak"}\n\nDozwolone pliki chronione: ZAKAZ android/*, .env, package-lock.json, electron-builder.json.`,
          }],
          tools: [],
          costPolicy: "zero_cost",
          memoryOverride: memory,
        });
        reviewerModel = [reply?.provider, reply?.model].filter(Boolean).join("/") || reviewerModel;
        const parsed = safeExtractJson(reply?.content || "");
        if (parsed && Array.isArray(parsed.ideas)) {
          for (const rawIdea of parsed.ideas.slice(0, 2)) {
            const reg = registerAndMaybeEnqueueIdea({
              candidate: rawIdea,
              originKind: "fact_link",
              enqueueTaskFn,
              existingTasks,
            });
            addedIdeas.push(reg.idea);
          }
        }
      } catch { /* fallback deterministyczny */ }
    }

    persist();
    return {
      ok: true,
      reviewerModel,
      factDiscoveriesAdded: factRes.addedCount,
      evaluatedIdeas: addedIdeas,
      snapshot: getSnapshot(),
    };
  }

  function updateConfig(patch = {}) {
    if (typeof patch.autoEnqueueVerified === "boolean") {
      state.config.autoEnqueueVerified = patch.autoEnqueueVerified;
    }
    if (patch.maxAutoQueuedPending !== undefined) {
      const n = Math.floor(Number(patch.maxAutoQueuedPending));
      if (Number.isFinite(n)) state.config.maxAutoQueuedPending = Math.max(1, Math.min(20, n));
    }
    persist();
    return getSnapshot();
  }

  function getSummary() {
    const openErrors = state.detectedErrors.filter((e) => e.status !== "RESOLVED").length;
    const forgeIdeas = state.verifiedIdeas.filter((i) => i.rolloutStage === "STAGE_1_FORGE").length;
    const jarvisIdeas = state.verifiedIdeas.filter((i) => i.rolloutStage === "STAGE_2_JARVIS").length;
    const queuedIdeas = state.verifiedIdeas.filter((i) => i.status === "VERIFIED_QUEUED").length;
    return {
      totalErrors: state.detectedErrors.length,
      openErrors,
      totalSolutions: state.errorBornSolutions.length,
      totalFactDiscoveries: state.factDiscoveries.length,
      totalVerifiedIdeas: state.verifiedIdeas.length,
      queuedIdeas,
      forgeIdeas,
      jarvisIdeas,
      autoEnqueueVerified: state.config.autoEnqueueVerified,
    };
  }

  function getSnapshot() {
    return {
      ok: true,
      digestPath: DIGEST_REL_PATH.replace(/\\/g, "/"),
      updatedAt: state.updatedAt,
      config: { ...state.config },
      summary: getSummary(),
      detectedErrors: state.detectedErrors.slice(0, 40),
      errorBornSolutions: state.errorBornSolutions.slice(0, 40),
      factDiscoveries: state.factDiscoveries.slice(0, 40),
      verifiedIdeas: state.verifiedIdeas.slice(0, 40),
    };
  }

  bootstrapFromMemoryAndHistory();

  const api = {
    getSummary,
    getSnapshot,
    updateConfig,
    verifyEvolutionIdea: (candidate, existingTasks = []) => verifyEvolutionIdea({ repoRoot: root, candidate, existingTasks }),
    registerAndMaybeEnqueueIdea,
    ingestTaskFailure,
    ingestTaskSuccess,
    ingestSupervisorReport,
    synthesizeFactConnections,
    runDeepWeakPointAndFactScan,
  };
  WEAK_POINTS_INSTANCES.set(cacheKey, api);
  return api;
}
