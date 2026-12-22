/**
 * JARVIS FORGE 9.0 — Demon Pracy w Tle z Izolacją Git Worktree i Auto-Failoverem.
 *
 * - Kolejka `maxConcurrent = 1` (chroni RAM 8 GB i CPU na komputerach użytkownika).
 * - Każde zadanie działa w własnym izolowanym `git worktree` (główne drzewo robocze nietknięte!).
 * - Przed uruchomieniem wstrzykuje aktywne Stałe Prompty Ochronne z `guardrail-prompts.mjs`.
 * - W razie błędu pierwszego silnika automatycznie przełącza się (auto-failover) na kolejny silnik.
 * - Po zakończeniu sprawdza `validateWorktreeSafety()` -> `READY_TO_APPLY` albo `QUARANTINED_SAFE`.
 */
import crypto from "node:crypto";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  cleanupWorktree,
  createIsolatedWorktree,
  isGitWorktreeCapable,
  listWorktreeChanges,
  mergeWorktreesIntoRepo,
} from "./worktree.mjs";
import {
  buildGuardrailPromptBlock,
  loadGuardrailConfig,
  validateWorktreeSafety,
} from "./guardrail-prompts.mjs";
import { runCliHarness } from "./cli-harnesses.mjs";
import { redactDeep } from "./security.mjs";

const DEFAULT_FALLBACK_CHAIN = ["opencode", "qwen_code", "antigravity", "claude_ultra", "codex"];
const MAX_JOBS_RETAINED = 30;
const MAX_EVENTS_PER_JOB = 60;

function readWorktreeDiff(wtPath, maxChars = 40_000) {
  try {
    return execFileSync("git", ["diff"], {
      cwd: wtPath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      maxBuffer: 2_000_000,
    }).slice(0, maxChars);
  } catch {
    return "";
  }
}

export function createBackgroundForgeDaemon({
  defaultRepoRoot,
  getRuntimeKeys = () => ({}),
  harnessRunner = runCliHarness,
  freeMeshRunner = null,
  onEvent = null,
} = {}) {
  const jobs = new Map(); // jobId -> job state
  const queue = [];
  let running = false;

  const pushJobEvent = (job, kind, summary) => {
    const ev = {
      at: new Date().toISOString(),
      kind,
      summary: String(summary || "").slice(0, 260),
    };
    job.events.push(ev);
    if (job.events.length > MAX_EVENTS_PER_JOB) {
      job.events.splice(0, job.events.length - MAX_EVENTS_PER_JOB);
    }
    job.updatedAt = ev.at;
    if (typeof onEvent === "function") {
      try { onEvent({ type: "daemon_job", job: serializeJob(job) }); } catch { /* ignore */ }
    }
  };

  const serializeJob = (job) => redactDeep({
    id: job.id,
    goal: job.goal,
    repoRoot: job.repoRoot,
    requestedEngine: job.requestedEngine,
    activeEngine: job.activeEngine,
    agyModel: job.agyModel || null,
    routedReason: job.routedReason || "",
    attempts: job.attempts,
    failoverUsed: job.failoverUsed,
    status: job.status,
    worktreeId: job.worktree?.id || null,
    changedFiles: job.changedFiles,
    diff: job.diff,
    safetyReport: job.safetyReport,
    outputSummary: job.outputSummary,
    error: job.error,
    events: job.events,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
  }).value;

  const pruneOldJobs = () => {
    if (jobs.size <= MAX_JOBS_RETAINED) return;
    const list = [...jobs.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const old of list) {
      if (jobs.size <= MAX_JOBS_RETAINED) break;
      if (old.status === "APPLIED" || old.status === "DISCARDED" || old.status === "FAILED") {
        jobs.delete(old.id);
      }
    }
  };

  const processNext = async () => {
    if (running || !queue.length) return;
    running = true;
    const jobId = queue.shift();
    const job = jobs.get(jobId);
    if (!job || job.status !== "QUEUED") {
      running = false;
      void processNext();
      return;
    }

    job.status = "RUNNING";
    pushJobEvent(job, "status", "Tworzę izolowany katalog git worktree…");

    try {
      const storageDir = path.join(job.repoRoot, ".jarvis-forge");
      if (!isGitWorktreeCapable(job.repoRoot)) {
        job.status = "FAILED";
        job.error = "Katalog nie jest repozytorium Git z commitem HEAD — demon tła wymaga Git worktree.";
        job.finishedAt = new Date().toISOString();
        pushJobEvent(job, "error", job.error);
        return;
      }

      job.worktree = createIsolatedWorktree({
        repoRoot: job.repoRoot,
        storageDir,
        taskId: job.id,
      });
      pushJobEvent(job, "status", `Worktree gotowe (${job.worktree.id}). Wstrzykuję Stałe Prompty Ochronne.`);

      const guardCfg = loadGuardrailConfig(job.repoRoot);
      const guardBlock = buildGuardrailPromptBlock(guardCfg);
      const fullPrompt = guardBlock ? `${guardBlock}\n\nZADANIE:\n${job.goal}` : job.goal;

      const chain = [job.requestedEngine];
      for (const fb of job.fallbackEngines) {
        if (fb && !chain.includes(fb)) chain.push(fb);
      }

      let lastErr = "";
      let succeeded = false;
      for (let i = 0; i < chain.length; i += 1) {
        const eng = chain[i];
        job.activeEngine = eng;
        if (i > 0) {
          job.failoverUsed = true;
          pushJobEvent(job, "status", `Auto-failover → przełączam na silnik zapasowy: ${eng}`);
        } else {
          pushJobEvent(job, "status", `Uruchamiam silnik: ${eng}`);
        }

        const res = eng === "forge_free_mesh" && typeof freeMeshRunner === "function"
          ? await freeMeshRunner({
              goal: fullPrompt,
              worktreePath: job.worktree.worktreePath,
              repoRoot: job.worktree.worktreePath,
              timeoutMs: job.timeoutMs,
              onEvent: (ev) => pushJobEvent(job, ev?.type || "status", ev?.actionLabel || ev?.summary || ""),
            })
          : await harnessRunner({
              harnessId: eng,
              prompt: fullPrompt,
              repoRoot: job.worktree.worktreePath,
              mode: "write",
              effort: job.effort,
              agyModel: (eng === "antigravity" || eng === "claude_ultra") && job.agyModel ? job.agyModel : undefined,
              runtimeKeys: getRuntimeKeys(),
              timeoutMs: job.timeoutMs,
              isolateInWorktree: false, // już jesteśmy w dedykowanym worktree zadania!
              onStreamEvent: (ev) => pushJobEvent(job, ev.kind || "text", ev.summary || ""),
            });

        job.attempts.push({
          engine: eng,
          ok: Boolean(res?.ok),
          exitCode: res?.exitCode ?? -1,
          durationMs: res?.durationMs ?? 0,
          error: res?.ok ? null : String(res?.error || res?.stderr || "Błąd wykonania").slice(0, 240),
        });

        if (res?.ok) {
          succeeded = true;
          job.outputSummary = String(res.stdout || "Zakończono bez dodatkowego tekstu.").slice(0, 6000);
          break;
        }
        lastErr = String(res?.error || res?.stderr || `Silnik ${eng} zakończył z kodem ${res?.exitCode}`);
        pushJobEvent(job, "error", `${eng}: ${lastErr.slice(0, 180)}`);
      }

      if (!succeeded) {
        job.status = "FAILED";
        job.error = lastErr || "Wszystkie silniki w łańcuchu zapasowym zawiodły.";
        job.finishedAt = new Date().toISOString();
        cleanupWorktree(job.worktree);
        job.worktree = null;
        return;
      }

      const changes = listWorktreeChanges(job.worktree);
      job.changedFiles = changes;
      job.diff = readWorktreeDiff(job.worktree.worktreePath);
      const safety = validateWorktreeSafety(job.worktree.worktreePath, changes);
      job.safetyReport = safety;

      if (!safety.ok) {
        job.status = "QUARANTINED_SAFE";
        job.error = `Wykryto ${safety.violations.length} naruszenie(a) reguł ochronnych — główne repozytorium pozostało nietknięte.`;
        pushJobEvent(job, "error", job.error);
      } else {
        job.status = changes.length > 0 ? "READY_TO_APPLY" : "NO_CHANGES";
        pushJobEvent(
          job,
          "status",
          changes.length > 0
            ? `Gotowe do zastosowania (${changes.length} plik(ów) przeszło walidację bezpieczeństwa).`
            : "Silnik zakończył pracę bez modyfikacji plików.",
        );
      }
      job.finishedAt = new Date().toISOString();
    } catch (e) {
      job.status = "FAILED";
      job.error = e instanceof Error ? e.message : String(e);
      job.finishedAt = new Date().toISOString();
      pushJobEvent(job, "error", job.error);
      if (job.worktree) {
        try { cleanupWorktree(job.worktree); } catch { /* ignore */ }
        job.worktree = null;
      }
    } finally {
      running = false;
      pruneOldJobs();
      if (queue.length > 0) void processNext();
    }
  };

  function enqueue({ goal, engine = "opencode", agyModel = undefined, routedReason = "", fallbackEngines, repoRoot, effort = "medium", timeoutMs = 180_000 }) {
    const cleanGoal = String(goal || "").trim();
    if (!cleanGoal) {
      return { ok: false, error: "Podaj treść zadania dla demona pracy w tle." };
    }
    const targetRepo = path.resolve(repoRoot || defaultRepoRoot || process.cwd());
    const id = `bg-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
    const now = new Date().toISOString();
    const cleanAgyModel = agyModel ? String(agyModel).trim() : null;
    const cleanReason = String(routedReason || "").trim().slice(0, 300);
    const fallbacks = Array.isArray(fallbackEngines) && fallbackEngines.length
      ? fallbackEngines.map((x) => String(x || "").trim()).filter(Boolean)
      : DEFAULT_FALLBACK_CHAIN.filter((x) => x !== engine);

    const job = {
      id,
      goal: cleanGoal,
      repoRoot: targetRepo,
      requestedEngine: String(engine || "opencode"),
      activeEngine: null,
      agyModel: cleanAgyModel,
      routedReason: cleanReason,
      fallbackEngines: fallbacks,
      effort,
      timeoutMs: Math.max(10_000, Math.min(300_000, Number(timeoutMs) || 180_000)),
      attempts: [],
      failoverUsed: false,
      status: "QUEUED",
      worktree: null,
      changedFiles: [],
      diff: "",
      safetyReport: null,
      outputSummary: "",
      error: null,
      events: [{ at: now, kind: "status", summary: `Dodano do kolejki tła (silnik: ${engine}).` }],
      createdAt: now,
      updatedAt: now,
      finishedAt: null,
    };
    jobs.set(id, job);
    queue.push(id);
    void processNext();
    return { ok: true, job: serializeJob(job) };
  }

  function listJobs() {
    return [...jobs.values()]
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map(serializeJob);
  }

  function applyJob(jobId) {
    const job = jobs.get(String(jobId || ""));
    if (!job) return { ok: false, error: "Nie znaleziono zadania w tle." };
    if (job.status !== "READY_TO_APPLY" || !job.worktree) {
      return { ok: false, error: `Zadanie nie jest gotowe do zastosowania (status: ${job.status}).` };
    }
    const merged = mergeWorktreesIntoRepo(job.repoRoot, [job.worktree]);
    if (!merged.ok) {
      return { ok: false, error: merged.conflicts?.[0]?.reason || "Konflikt podczas łączenia worktree.", conflicts: merged.conflicts };
    }
    cleanupWorktree(job.worktree);
    job.worktree = null;
    job.status = "APPLIED";
    pushJobEvent(job, "status", `Zastosowano ${merged.appliedCount || job.changedFiles.length} plik(ów) do repozytorium.`);
    return { ok: true, appliedCount: merged.appliedCount || job.changedFiles.length, job: serializeJob(job) };
  }

  function discardJob(jobId) {
    const job = jobs.get(String(jobId || ""));
    if (!job) return { ok: false, error: "Nie znaleziono zadania w tle." };
    if (job.worktree) {
      try { cleanupWorktree(job.worktree); } catch { /* ignore */ }
      job.worktree = null;
    }
    job.status = "DISCARDED";
    pushJobEvent(job, "status", "Zadanie odrzucone — izolowane worktree zostało posprzątane.");
    return { ok: true, job: serializeJob(job) };
  }

  function shutdown() {
    for (const job of jobs.values()) {
      if (job.worktree) {
        try { cleanupWorktree(job.worktree); } catch { /* ignore */ }
        job.worktree = null;
      }
    }
  }

  return {
    enqueue,
    enqueueJob: enqueue,
    listJobs,
    applyJob,
    discardJob,
    shutdown,
    waitForIdle: async () => {
      while (running || queue.length > 0) {
        await new Promise((r) => setTimeout(r, 25));
      }
    },
  };
}
