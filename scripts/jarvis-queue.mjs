#!/usr/bin/env node
/**
 * JARVIS Queue CLI — jedno polecenie dla Antigravity, Claude Code, Codex, Gemini CLI i człowieka.
 *
 * Użycie:
 *   node scripts/jarvis-queue.mjs status
 *   node scripts/jarvis-queue.mjs list [--category ui] [--tier free_auto|cli_agent|antigravity] [--status PENDING] [--limit 25]
 *   node scripts/jarvis-queue.mjs next --agent antigravity [--category ...] [--claim] [--format brief|json]
 *   node scripts/jarvis-queue.mjs claim <taskId> --agent <name>
 *   node scripts/jarvis-queue.mjs unclaim <taskId>
 *   node scripts/jarvis-queue.mjs done <taskId> --agent <name> [--commit <sha>] [--summary "..."]
 *   node scripts/jarvis-queue.mjs add --title "..." --prompt "..." [--category custom] [--tier free_auto|cli_agent|antigravity] [--agent ...] [--files a.ts,b.ts] [--test tests/x.test.ts] [--top]
 *   node scripts/jarvis-queue.mjs brief <taskId> [--agent antigravity]
 *   node scripts/jarvis-queue.mjs sync
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TASK_CATEGORIES,
  buildCompactAgentBrief,
  buildQueueSnapshot,
  classifyTaskTier,
  cleanDisplayTitle,
  getCategoryLabelPl,
  normalizeTaskCategory,
  writeCanonicalRepoPointer,
  writeQueueSnapshotFile,
} from "../forge/task-board.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(process.env.JARVIS_REPO_ROOT || path.join(__dirname, ".."));
const QUEUE_FILE = path.join(REPO_ROOT, ".jarvis-forge", "nonstop-queue.json");
const FORGE_URL = (process.env.FORGE_URL || "http://127.0.0.1:3220").replace(/\/+$/, "");

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[k] = true;
      } else {
        flags[k] = next;
        i += 1;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function readQueueState() {
  if (!fs.existsSync(QUEUE_FILE)) {
    return { queueState: "PAUSED_BY_USER", epoch: 1, tasks: [], config: { enabled: false, autoApplyVerified: false } };
  }
  return JSON.parse(fs.readFileSync(QUEUE_FILE, "utf8"));
}

function saveQueueState(state) {
  fs.mkdirSync(path.dirname(QUEUE_FILE), { recursive: true });
  const tmp = `${QUEUE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, QUEUE_FILE);
  writeQueueSnapshotFile(REPO_ROOT, state.tasks || [], state.queueState || "PAUSED_BY_USER");
}

function readForgeToken() {
  const candidates = [
    path.join(REPO_ROOT, ".jarvis-forge", "runtime", "connection.json"),
    path.join(os.homedir(), ".config", "jarvis-ai-assistant", "jarvis-forge", "runtime", "connection.json"),
    path.join(os.homedir(), ".config", "jarvis-ai-assistant", "forge", "runtime", "connection.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const j = JSON.parse(fs.readFileSync(p, "utf8"));
        if (j?.token) return String(j.token);
      }
    } catch { /* ignore */ }
  }
  return "";
}

async function tryForgeAction(pathname, body) {
  const token = readForgeToken();
  if (!token) return null;
  try {
    const res = await fetch(`${FORGE_URL}${pathname}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

function decorate(task) {
  const boardCategory = normalizeTaskCategory(task.boardCategory || task.category, task.title, task.targetFiles);
  const cls = classifyTaskTier(task, { repoRoot: REPO_ROOT });
  return {
    ...task,
    boardCategory,
    categoryLabelPl: getCategoryLabelPl(boardCategory),
    displayTitle: cleanDisplayTitle(task.title, task.prompt),
    tier: cls.tier,
    assignedAgent: cls.assignedAgent,
    safeForFreeAuto: cls.safeForFreeAuto,
    tierReasonPl: cls.tierReasonPl,
  };
}

function sortTasks(list) {
  return [...list].sort((a, b) => {
    const ca = a.custom ? 0 : 1;
    const cb = b.custom ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return Number(a.order || 0) - Number(b.order || 0);
  });
}

function matchAgentTier(task, agentName) {
  const a = String(agentName || "").toLowerCase();
  if (a === "free_forge" || a === "forge_free") return task.safeForFreeAuto && task.tier === "free_auto";
  if (a === "claude_code" || a === "codex" || a === "gemini_cli") {
    return task.tier === "cli_agent" || task.assignedAgent === a || (task.custom && task.tier === "free_auto");
  }
  if (a === "antigravity") {
    return task.tier === "antigravity" || task.tier === "cli_agent" || task.custom;
  }
  return true;
}

async function main() {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const cmd = pos[0] || "status";

  if (cmd === "sync") {
    const st = readQueueState();
    const ptr = writeCanonicalRepoPointer({ repoRoot: REPO_ROOT });
    const snap = writeQueueSnapshotFile(REPO_ROOT, st.tasks || [], st.queueState || "PAUSED_BY_USER");
    console.log(`[jarvis-queue] synced repo=${REPO_ROOT} pointer=${ptr} open=${snap.counts.open} tiers=${JSON.stringify(snap.counts.byTier)}`);
    return;
  }

  const st = readQueueState();
  const tasks = Array.isArray(st.tasks) ? st.tasks : [];

  if (cmd === "status") {
    const snap = buildQueueSnapshot(tasks, { repoRoot: REPO_ROOT, queueState: st.queueState });
    console.log(`REPO: ${REPO_ROOT}`);
    console.log(`FORGE: ${FORGE_URL} (stan: ${st.queueState || "nieznany"})`);
    console.log(`OTWARTE: ${snap.counts.open} / łącznie: ${snap.counts.total}`);
    console.log(`POZIOMY: 🟢 Darmowe AI (0 zł)=${snap.counts.byTier.free_auto} | 🔵 Claude/Codex=${snap.counts.byTier.cli_agent} | 🟣 Antigravity=${snap.counts.byTier.antigravity}`);
    const catLine = TASK_CATEGORIES.filter((c) => c.id !== "all")
      .map((c) => `${c.labelPl}:${snap.counts.byCategory[c.id] || 0}`)
      .join(" | ");
    console.log(`KATEGORIE: ${catLine}`);
    const claimed = tasks.filter((t) => t.claimedBy && t.status !== "COMPLETED");
    if (claimed.length > 0) {
      console.log(`ZABLOKOWANE (${claimed.length}): ${claimed.map((t) => `${t.id}[${t.claimedBy}]`).join(", ")}`);
    }
    const recentDone = tasks.filter((t) => t.status === "COMPLETED").slice(-5);
    if (recentDone.length > 0) {
      console.log("OSTATNIE UKOŃCZONE:");
      for (const d of recentDone) {
        console.log(`  ✓ ${d.id}: ${cleanDisplayTitle(d.title)} (${d.completedBy || "nieznany"})`);
      }
    }
    return;
  }

  if (cmd === "list") {
    const catFilter = flags.category ? String(flags.category).toLowerCase() : "";
    const tierFilter = flags.tier ? String(flags.tier).toLowerCase() : "";
    const statusFilter = flags.status ? String(flags.status).toUpperCase() : "PENDING";
    const limit = Math.max(1, Math.min(200, Number(flags.limit) || 25));
    const filtered = sortTasks(tasks.map(decorate)).filter((t) => {
      if (statusFilter !== "ALL" && String(t.status || "").toUpperCase() !== statusFilter) return false;
      if (catFilter && catFilter !== "all" && t.boardCategory !== catFilter) return false;
      if (tierFilter && t.tier !== tierFilter) return false;
      return true;
    });
    if (flags.json) {
      console.log(JSON.stringify(filtered.slice(0, limit), null, 2));
      return;
    }
    for (const t of filtered.slice(0, limit)) {
      const icon = t.tier === "free_auto" ? "🟢" : t.tier === "cli_agent" ? "🔵" : "🟣";
      const lock = t.claimedBy ? ` [LOCK:${t.claimedBy}]` : "";
      console.log(`${icon} ${t.id} | ${t.boardCategory} | ${t.status}${lock} | ${t.displayTitle}`);
    }
    if (filtered.length > limit) console.log(`... (+${filtered.length - limit} więcej; użyj --limit)`);
    return;
  }

  if (cmd === "next") {
    const agent = String(flags.agent || "antigravity").trim();
    const catFilter = flags.category ? String(flags.category).toLowerCase() : "";
    const candidates = sortTasks(tasks.map(decorate)).filter((t) => {
      if (t.status !== "PENDING") return false;
      if (t.claimedBy && t.claimedBy !== agent) return false;
      if (catFilter && catFilter !== "all" && t.boardCategory !== catFilter) return false;
      return matchAgentTier(t, agent);
    });
    // Prefer exact tier match first
    const exact = candidates.filter((t) =>
      agent === "antigravity"
        ? t.tier === "antigravity"
        : (agent === "claude_code" || agent === "codex" || agent === "gemini_cli")
          ? t.tier === "cli_agent"
          : t.tier === "free_auto",
    );
    const chosen = exact[0] || candidates[0];
    if (!chosen) {
      console.log(JSON.stringify({ ok: false, message: `Brak wolnych zadań PENDING dla agenta ${agent}.` }));
      return;
    }
    if (flags.claim) {
      const orig = tasks.find((x) => x.id === chosen.id);
      if (orig) {
        orig.claimedBy = agent;
        orig.claimedAt = new Date().toISOString();
        orig.updatedAt = orig.claimedAt;
        saveQueueState(st);
      }
      await tryForgeAction("/api/backlog/task/action", { taskId: chosen.id, action: "claim", agent });
    }
    if (flags.format === "json") {
      console.log(JSON.stringify({ ok: true, task: chosen }, null, 2));
    } else {
      console.log(buildCompactAgentBrief(chosen, { repoRoot: REPO_ROOT, agent }));
    }
    return;
  }

  if (cmd === "brief") {
    const taskId = pos[1];
    const target = tasks.find((x) => x.id === taskId);
    if (!target) {
      console.error(`Nie znaleziono zadania: ${taskId}`);
      process.exit(1);
    }
    console.log(buildCompactAgentBrief(decorate(target), { repoRoot: REPO_ROOT, agent: String(flags.agent || "") }));
    return;
  }

  if (cmd === "claim" || cmd === "unclaim") {
    const taskId = pos[1];
    const orig = tasks.find((x) => x.id === taskId);
    if (!orig) {
      console.error(`Nie znaleziono zadania: ${taskId}`);
      process.exit(1);
    }
    if (cmd === "claim") {
      const agent = String(flags.agent || "antigravity");
      orig.claimedBy = agent;
      orig.claimedAt = new Date().toISOString();
      await tryForgeAction("/api/backlog/task/action", { taskId, action: "claim", agent });
      console.log(`🔒 Zablokowano ${taskId} dla ${agent}`);
    } else {
      orig.claimedBy = null;
      orig.claimedAt = null;
      await tryForgeAction("/api/backlog/task/action", { taskId, action: "unclaim" });
      console.log(`🔓 Zwolniono blokadę ${taskId}`);
    }
    orig.updatedAt = new Date().toISOString();
    saveQueueState(st);
    return;
  }

  if (cmd === "done") {
    const taskId = pos[1];
    const orig = tasks.find((x) => x.id === taskId);
    if (!orig) {
      console.error(`Nie znaleziono zadania: ${taskId}`);
      process.exit(1);
    }
    const agent = String(flags.agent || "antigravity");
    const summary = String(flags.summary || "Ukończono przez CLI").slice(0, 400);
    const commitSha = flags.commit ? String(flags.commit) : null;
    orig.status = "COMPLETED";
    orig.completedBy = agent;
    orig.claimedBy = null;
    orig.claimedAt = null;
    orig.finishedAt = new Date().toISOString();
    orig.updatedAt = orig.finishedAt;
    if (commitSha) orig.lastCommitSha = commitSha;
    orig.lastModel = agent;
    orig.notebook = orig.notebook || {};
    orig.notebook.supervisorNotesPl = `${summary}${commitSha ? ` (commit ${commitSha})` : ""}`;
    saveQueueState(st);
    await tryForgeAction("/api/backlog/task/action", {
      taskId,
      action: "complete",
      agent,
      summary,
      commitSha,
    });
    console.log(`✅ Zamknięto ${taskId} (${agent})`);
    return;
  }

  if (cmd === "add") {
    const title = String(flags.title || "").trim();
    const prompt = String(flags.prompt || title).trim();
    if (!title) {
      console.error("Wymagana flaga --title \"...\"");
      process.exit(1);
    }
    const targetFiles = flags.files ? String(flags.files).split(",").map((s) => s.trim()).filter(Boolean) : [];
    const verifyTestFile = flags.test ? String(flags.test).trim() : "";
    const boardCategory = normalizeTaskCategory(flags.category || "", title, targetFiles);
    const cls = classifyTaskTier(
      { title, prompt, targetFiles, verifyTestFile, tier: flags.tier || "", assignedAgent: flags.agent || "" },
      { repoRoot: REPO_ROOT },
    );
    const minOrder = tasks.reduce((m, t) => Math.min(m, Number(t.order || 0)), 1);
    const maxOrder = tasks.reduce((m, t) => Math.max(m, Number(t.order || 0)), 0);
    const newTask = {
      id: `custom_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
      order: flags.top ? minOrder - 1 : maxOrder + 1,
      epoch: st.epoch || 1,
      category: boardCategory,
      boardCategory,
      categoryLabelPl: getCategoryLabelPl(boardCategory),
      tier: cls.tier,
      assignedAgent: cls.assignedAgent,
      safeForFreeAuto: cls.safeForFreeAuto,
      title: title.slice(0, 140),
      prompt: prompt.slice(0, 4000),
      targetFiles,
      verifyTestFile,
      status: "PENDING",
      custom: true,
      attempts: 0,
      lastError: null,
      lastModel: null,
      changedFiles: [],
      updatedAt: new Date().toISOString(),
      finishedAt: null,
    };
    const apiRes = await tryForgeAction("/api/backlog/task", {
      title: newTask.title,
      prompt: newTask.prompt,
      category: boardCategory,
      tier: cls.tier,
      assignedAgent: cls.assignedAgent,
      targetFiles,
      verifyTestFile,
      priorityFront: Boolean(flags.top),
    });
    if (apiRes?.ok && apiRes.task) {
      console.log(`➕ Dodano przez Forge (:3220): ${apiRes.task.id} [${cls.tier}] ${apiRes.task.title}`);
    } else {
      if (flags.top) tasks.unshift(newTask);
      else tasks.push(newTask);
      st.tasks = tasks;
      saveQueueState(st);
      console.log(`➕ Dodano lokalnie: ${newTask.id} [${cls.tier}] ${newTask.title}`);
    }
    return;
  }

  console.error(`Nieznana komenda: ${cmd}`);
  process.exit(1);
}

main().catch((err) => {
  console.error("[jarvis-queue] ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
