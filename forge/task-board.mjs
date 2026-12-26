/**
 * JARVIS Forge — Wspólny moduł Tablicy Zadań („Lista zadań”) i routingu 3 poziomów wykonawców:
 * - `free_auto`   (🟢 Darmowe AI w Forge · 0,00 PLN): 1–2 niechronione pliki + istniejący plik testu.
 * - `cli_agent`   (🔵 Claude Code / Codex / Gemini CLI): średnie zadania (2–5 plików lub czułe moduły).
 * - `antigravity` (🟣 Antigravity): złożone / architektoniczne / wieloplikowe / UI / bezpieczeństwo.
 *
 * Współdzielony między `forge/server.mjs`, `forge/nonstop-autonomous-queue.mjs` i `scripts/jarvis-queue.mjs`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TASK_CATEGORIES = [
  { id: "all", labelPl: "Wszystkie" },
  { id: "crm", labelPl: "CRM i Klienci" },
  { id: "voice", labelPl: "Głos i Live" },
  { id: "brain", labelPl: "Mózg i Odporność" },
  { id: "memory", labelPl: "Pamięć i Wiedza" },
  { id: "ui", labelPl: "Interfejs i UX" },
  { id: "security", labelPl: "Bezpieczeństwo" },
  { id: "forge", labelPl: "Forge i Narzędzia" },
  { id: "custom", labelPl: "Własne" },
];

export const TASK_TIERS = [
  { id: "free_auto", labelPl: "Proste · Darmowe AI (0 zł)", shortPl: "Darmowe AI (0 zł)", defaultAgent: "forge_free" },
  { id: "cli_agent", labelPl: "Średnie · Claude Code / Codex", shortPl: "Claude / Codex", defaultAgent: "claude_code" },
  { id: "antigravity", labelPl: "Złożone · Antigravity", shortPl: "Antigravity", defaultAgent: "antigravity" },
];

const VALID_CATEGORY_IDS = new Set(TASK_CATEGORIES.map((c) => c.id).filter((id) => id !== "all"));
const VALID_TIER_IDS = new Set(["free_auto", "cli_agent", "antigravity"]);

const PROTECTED_PATH_PATTERNS = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /(?:^|\/)electron\/main\.cjs$/i,
  /(?:^|\/)electron\/preload\.cjs$/i,
  /(?:^|\/)electron\/main-env-vault\.cjs$/i,
  /(?:^|\/)electron\/safe-storage-vault\.cjs$/i,
  /(?:^|\/)src\/lib\/permissions\.ts$/i,
  /(?:^|\/)forge\/security\.mjs$/i,
  /(?:^|\/)forge\/server\.mjs$/i,
  /(?:^|\/)src\/App\.tsx$/i,
  /(?:^|\/)\.agents\//i,
  /(?:^|\/)\.github\//i,
  /package\.json$/i,
  /package-lock\.json$/i,
  /AGENTS\.md$/i,
  /CLAUDE\.md$/i,
  /keystore/i,
  /\.pem$|\.key$|\.p12$|\.pfx$/i,
];

const ARCHITECTURAL_HINT_RE = /\b(?:architektur|rozbij\s+gigant|migracj|wieloetapow|przebuduj|scal\s+wszystk|ADR|M8|M9|M10|full[-\s]?stack|App\.tsx|main\.cjs)\b/i;

export function isProtectedTargetFile(relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/").trim();
  if (!norm) return false;
  return PROTECTED_PATH_PATTERNS.some((re) => re.test(norm));
}

export function normalizeTaskCategory(rawCategory, title = "", targetFiles = []) {
  const raw = String(rawCategory || "").trim().toLowerCase();
  if (raw && raw !== "custom" && VALID_CATEGORY_IDS.has(raw)) return raw;

  if (/voice|stt|tts|dialogue|cinema_duplex|live/.test(raw)) return "voice";
  if (/forge|tools|guardian|harmony|supervisor|weak_point|code_hygiene/.test(raw)) return "forge";
  if (/error_doctor|resilience|provider_router|brain|stability|router|failover|context/.test(raw)) return "brain";
  if (/memory|search|fts|knowledge|doc_brain/.test(raw)) return "memory";
  if (/security|redaction|guard|permission|auth|secret/.test(raw)) return "security";
  if (/ui_|a11y|desktop|ubuntu|css|layout|polish/.test(raw)) return "ui";
  if (/crm|sales|lead|client/.test(raw)) return "crm";

  const combined = `${title} ${(Array.isArray(targetFiles) ? targetFiles.join(" ") : "")}`.toLowerCase();
  if (/\b(?:crm|klient|szkic|ofert|sprzeda[żz])/.test(combined)) return "crm";
  if (/\b(?:g[łl]os|voice|live|mikrofon|stt|tts|gemini\s+live)/.test(combined)) return "voice";
  if (/\b(?:pami[ęe][ćc]|fts5|knowledge|doc-brain|zapami[ęe]taj)/.test(combined)) return "memory";
  if (/\b(?:sekret|ssrf|uprawnie|permission|bezpiecze|token|redakcj|riskguard)/.test(combined)) return "security";
  if (/\b(?:errordoctor|429|4096|kontekst|failover|router|timeout|ollama)/.test(combined)) return "brain";
  if (/\b(?:css|ui|ux|layout|1366|1920|zak[łl]adk|przycisk|wygl[ąa]d|ikon)/.test(combined)) return "ui";
  if (/\b(?:forge|beacon|harness|worktree|straznik|stra[żz]nik|custom[-_]tool)/.test(combined)) return "forge";

  return "custom";
}

export function getCategoryLabelPl(categoryId) {
  const found = TASK_CATEGORIES.find((c) => c.id === categoryId);
  return found ? found.labelPl : "Własne";
}

export function classifyTaskTier(task = {}, { repoRoot = "" } = {}) {
  const targets = Array.isArray(task.targetFiles)
    ? task.targetFiles.map((f) => String(f || "").trim()).filter(Boolean)
    : [];
  const verifyTestFile = String(task.verifyTestFile || "").trim();
  const hasProtected = targets.some((f) => isProtectedTargetFile(f));
  const testExists = Boolean(
    verifyTestFile && (!repoRoot || fs.existsSync(path.join(repoRoot, verifyTestFile))),
  );
  const combinedText = `${task.title || ""} ${task.prompt || ""}`;
  const isComplexByText = ARCHITECTURAL_HINT_RE.test(combinedText);

  // Twarda bramka bezpieczeństwa dla darmowych modeli autonomicznych (0,00 PLN)
  const canBeFreeAuto =
    targets.length >= 1 &&
    targets.length <= 2 &&
    !hasProtected &&
    testExists &&
    !isComplexByText;

  const explicitTier = VALID_TIER_IDS.has(String(task.tier || "").trim())
    ? String(task.tier).trim()
    : "";

  let tier = explicitTier;
  if (!tier) {
    if (isComplexByText || targets.length > 5 || String(task.category || "") === "project_wish") {
      tier = targets.length > 3 || isComplexByText ? "antigravity" : "cli_agent";
    } else if (hasProtected) {
      tier = "cli_agent";
    } else if (canBeFreeAuto) {
      tier = "free_auto";
    } else if (targets.length >= 1 && targets.length <= 4) {
      tier = "cli_agent";
    } else {
      tier = "antigravity";
    }
  }

  const safeForFreeAuto = tier === "free_auto" && !hasProtected && targets.length >= 1 && targets.length <= 2 && Boolean(verifyTestFile);
  const rawAgent = String(task.assignedAgent || "").trim();
  const defaultAgent =
    tier === "free_auto" ? "forge_free" : tier === "cli_agent" ? "claude_code" : "antigravity";
  const assignedAgent = rawAgent || defaultAgent;

  const tierReasonPl = hasProtected
    ? "Dotyka chronionego pliku — wykluczone z darmowej autonomii 0 zł."
    : safeForFreeAuto
      ? "Bezpieczne dla darmowego AI (1–2 pliki + istniejący test, Worktree + Poczekalnia)."
      : tier === "cli_agent"
        ? "Średnia złożoność — najlepiej zlecić Claude Code lub Codex w Worktree."
        : "Złożone / architektoniczne — najlepiej wykonać przez Antigravity.";

  return {
    tier,
    assignedAgent,
    safeForFreeAuto,
    hasProtectedFile: hasProtected,
    tierReasonPl,
  };
}

export function cleanDisplayTitle(rawTitle, rawPrompt = "") {
  const t = String(rawTitle || "").replace(/\s+/g, " ").trim();
  if (t && t.length <= 140 && !/^\[AUTONOMICZNE\s+ULEPSZENIE/i.test(t)) {
    return t;
  }
  const p = String(rawPrompt || t).replace(/\r\n/g, "\n");
  for (const line of p.split("\n")) {
    const m = line.trim().match(/^(?:ZADANIE|CEL|TYTU[ŁL])\s*:\s*(.+)$/i);
    if (m && m[1].trim().length >= 4) return m[1].trim().slice(0, 120);
  }
  return (t || p).replace(/^\[[^\]]+\]\s*/, "").replace(/\s+/g, " ").trim().slice(0, 120) || "Zadanie bez tytułu";
}

function redactInlineSecrets(txt) {
  return String(txt || "")
    .replace(/(nvapi-|xai-|csk-|mstrl_|AIza|AQ\.|ya29\.|sk-ant-|sk-or-v1-|sk-|gh[pousr]_|github_pat_|gsk_)[A-Za-z0-9._~+/-]{10,}/g, "[REDACTED]");
}

/**
 * Generator ultrakompaktowego Task Briefu (~400–700 tokenów) dla Antigravity / Claude Code / Codex.
 * Zamiast skanować całe repo, agent dostaje od razu dokładne pliki, test, komendę i twarde zasady.
 */
export function buildCompactAgentBrief(task, { repoRoot = "/home/qw/Jarvis-latest", agent = "" } = {}) {
  const targetAgent = agent || task.assignedAgent || "antigravity";
  const category = task.boardCategory || normalizeTaskCategory(task.category, task.title, task.targetFiles);
  const title = cleanDisplayTitle(task.title, task.prompt);
  const targets = Array.isArray(task.targetFiles) && task.targetFiles.length > 0
    ? task.targetFiles.join(", ")
    : "(sprawdź project-memory/JARVIS_MAP.md — ogranicz zakres do 1–3 plików)";
  const verifyFile = String(task.verifyTestFile || "").trim();
  const testCmd = verifyFile
    ? `NODE_OPTIONS="--max-old-space-size=1536" npx vitest run --maxWorkers=2 ${verifyFile}`
    : `NODE_OPTIONS="--max-old-space-size=1536" npm run lint`;
  const promptBody = redactInlineSecrets(String(task.prompt || "")).replace(/\r\n/g, "\n").trim().slice(0, 1100);

  return [
    `# JARVIS TASK BRIEF (${task.id})`,
    `REPO: ${repoRoot} (gałąź: main · ignoruj inne kopie Jarvisa!)`,
    `AGENT: ${targetAgent} | KATEGORIA: ${getCategoryLabelPl(category)} (${category}) | TIER: ${task.tier || "cli_agent"}`,
    `TYTUŁ: ${title}`,
    `PLIKI DOCELOWE: ${targets}`,
    `TEST WERYFIKACYJNY: ${verifyFile || "brak — dobierz odpowiedni test regresyjny"}`,
    ``,
    `## Cel`,
    promptBody,
    ``,
    `## Twarde zasady (oszczędność limitów — czytaj TYLKO wskazane pliki!)`,
    `- 100% ES2019 w src/ (bez lookbehind, replaceAll, at) i Zero-Blur CSS.`,
    `- 0,00 PLN — żadnych płatnych API i żadnych nowych zależności npm.`,
    `- Nie osłabiaj ani nie usuwaj istniejących testów; zero wycieku sekretów.`,
    ``,
    `## Weryfikacja i zamknięcie`,
    `1. ${testCmd}`,
    `2. npm run scan:secrets`,
    `3. node scripts/jarvis-queue.mjs done ${task.id} --agent ${targetAgent} --commit <sha> --summary "krótki wynik"`,
  ].join("\n");
}

export function buildQueueSnapshot(rawTasks = [], { repoRoot = "", queueState = "PAUSED_BY_USER", maxSnapshotTasks = 120 } = {}) {
  const byCategory = {};
  const byTier = { free_auto: 0, cli_agent: 0, antigravity: 0 };
  const byStatus = { PENDING: 0, RUNNING: 0, WAITING_QUOTA: 0, READY_TO_APPLY: 0, COMPLETED: 0, SKIPPED_SAFE: 0 };
  for (const c of TASK_CATEGORIES) byCategory[c.id] = 0;

  const normalized = rawTasks.map((t) => {
    const boardCategory = normalizeTaskCategory(t.boardCategory || t.category, t.title, t.targetFiles);
    const cls = classifyTaskTier(t, { repoRoot });
    const status = String(t.status || "PENDING");
    const isOpen = status === "PENDING" || status === "RUNNING" || status === "WAITING_QUOTA";
    if (isOpen) {
      byCategory.all += 1;
      byCategory[boardCategory] = (byCategory[boardCategory] || 0) + 1;
      byTier[cls.tier] = (byTier[cls.tier] || 0) + 1;
    }
    byStatus[status] = (byStatus[status] || 0) + 1;
    return {
      id: t.id,
      title: cleanDisplayTitle(t.title, t.prompt),
      category: boardCategory,
      categoryLabelPl: getCategoryLabelPl(boardCategory),
      originCategory: t.category || "custom",
      tier: cls.tier,
      assignedAgent: cls.assignedAgent,
      safeForFreeAuto: cls.safeForFreeAuto,
      tierReasonPl: cls.tierReasonPl,
      status,
      custom: Boolean(t.custom),
      claimedBy: t.claimedBy || null,
      claimedAt: t.claimedAt || null,
      completedBy: t.completedBy || null,
      targetFiles: Array.isArray(t.targetFiles) ? t.targetFiles : [],
      verifyTestFile: t.verifyTestFile || "",
      order: Number(t.order || 0),
      updatedAt: t.updatedAt || null,
    };
  });

  // Do gitowej migawki `FORGE_QUEUE.json` zapisujemy wszystkie zadania niestandardowe, antigravity, cli_agent, w toku i ukończone.
  const priorityTasks = normalized
    .filter((t) => t.custom || t.tier !== "free_auto" || t.status !== "PENDING" || t.claimedBy)
    .slice(0, maxSnapshotTasks);

  return {
    schemaVersion: 1,
    canonicalRepoPath: repoRoot || "/home/qw/Jarvis-latest",
    queueState,
    updatedAt: new Date().toISOString(),
    counts: {
      total: normalized.length,
      open: byCategory.all,
      byCategory,
      byTier,
      byStatus,
    },
    antigravityPromptPl: "Zajmij się kolejką w moim aktualnym Jarvisie",
    tasks: priorityTasks,
  };
}

export function writeCanonicalRepoPointer({
  repoRoot = "/home/qw/Jarvis-latest",
  branch = "main",
  forgeUrl = "http://127.0.0.1:3220",
  liveUrl = "http://127.0.0.1:3230",
} = {}) {
  const ptrPath = path.join(os.homedir(), ".config", "jarvis", "CURRENT_REPO.json");
  fs.mkdirSync(path.dirname(ptrPath), { recursive: true, mode: 0o700 });
  const payload = {
    schemaVersion: 1,
    canonicalRepoPath: path.resolve(repoRoot),
    branch,
    forgeUrl,
    liveUrl,
    queueCli: "scripts/jarvis-queue.mjs",
    queueStateFile: ".jarvis-forge/nonstop-queue.json",
    queueSnapshot: "project-memory/FORGE_QUEUE.json",
    architectureMap: "project-memory/JARVIS_MAP.md",
    protocol: "AGENTS.md",
    note: "Ignoruj archiwalne kopie Jarvisa na dysku i /mnt/ai_space — jedynym aktualnym repo jest canonicalRepoPath.",
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(ptrPath, JSON.stringify(payload, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  return ptrPath;
}

export function writeQueueSnapshotFile(repoRoot, rawTasks, queueState = "PAUSED_BY_USER") {
  const snapPath = path.join(repoRoot, "project-memory", "FORGE_QUEUE.json");
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  const snap = buildQueueSnapshot(rawTasks, { repoRoot, queueState });
  fs.writeFileSync(snapPath, JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}
