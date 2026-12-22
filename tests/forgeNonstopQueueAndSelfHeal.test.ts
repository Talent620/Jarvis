import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  createProviderPool,
  FORGE_PROVIDERS,
  isAllowedByCostPolicy,
  parseUniversalRateLimitResetMs,
} from "../forge/providers.mjs";
import {
  buildMonthLongPromptCatalog,
  createNonstopAutonomousQueue,
  MONTH_LONG_PROMPT_CATALOG,
} from "../forge/nonstop-autonomous-queue.mjs";
import { createIsolatedWorktree, cleanupWorktree } from "../forge/worktree.mjs";
import { createExperienceMemory } from "../forge/memory.mjs";
import { diagnoseFailureForRetry, runSupervisorReviewCycle } from "../forge/supervisor-critic.mjs";
import { resolveApexFrontierCascade } from "../forge/providers.mjs";
import {
  healRepoAndWorktrees,
  inspectRecentForgeCommits,
  resolveFastLocalBin,
  safeRevertForgeCommit,
} from "../forge/self-heal-watchdog.mjs";
import { isProviderAllowedForZeroCost, remapRetiredModel } from "../forge/daily-free-improver.mjs";
import { createForgeWorkspace, evaluateCommandPolicy } from "../forge/workspace.mjs";
import { createForgeServer } from "../forge/server.mjs";
import { collectJarvisProviderKeys } from "../src/lib/forgeClient";
import { store } from "../src/lib/store";
import { isClassified, riskOf } from "../src/lib/permissions";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

function makeTempGitRepo(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-nsq-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@jarvis.local"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "JARVIS Test"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  return dir;
}

describe("Samonaprawiająca się pula darmowych modeli Forge (0,00 PLN)", () => {
  it("filtruje uchwyty __jarvis_main_vault__ i __jarvis_zero_key__ w collectJarvisProviderKeys oraz zachowuje zwykłe klucze", () => {
    const prev = { ...store.settings.keys };
    try {
      store.setSettings({
        keys: {
          ...prev,
          nvidia: "__jarvis_main_vault__:nvidia:0",
          cohere: "__jarvis_main_vault__:cohere:0",
          openrouter: "__jarvis_zero_key__",
          gemini: "fake-real-gemini-key",
        },
      });
      const collected = collectJarvisProviderKeys("zero_cost");
      expect(collected.nvidia).toBeUndefined();
      expect(collected.cohere).toBeUndefined();
      expect(collected.openrouter).toBeUndefined();
      expect(collected.gemini).toBe("fake-real-gemini-key");
    } finally {
      store.setSettings({ keys: prev });
    }
  });

  it("odrzuca uchwyty sejfu i sklejone klucze NVIDIA w resolveKeyPool (nie zatruwa authBlocked)", async () => {
    const validNv = "nvapi-" + "x".repeat(64);
    const badConcat = "nvapi-" + "y".repeat(120);
    const pool = createProviderPool({
      env: {},
      runtimeKeys: { nvidia: `${validNv},${badConcat}` },
    });
    const cands = await pool.selectCandidatesForRole("developer", {
      costPolicy: "zero_cost",
      overrideKeys: { nvidia: "__jarvis_main_vault__:nvidia:0" },
    });
    const nv = cands.find((c: { provider: string }) => c.provider === "nvidia");
    expect(nv).toBeTruthy();
    expect(nv.keyPool).toEqual([validNv]);
  });

  it("zaktualizowane modele OpenRouter :free i openrouter/free są dozwolone w zero_cost, a płatne blokowane", () => {
    expect(FORGE_PROVIDERS.openrouter.roleModels.developer).toBe("z-ai/glm-5.3:free");
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "openrouter/free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "z-ai/glm-5.3:free", "zero_cost").ok).toBe(true);
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.openrouter, "qwen/qwen-2.5-coder-32b-instruct", "zero_cost").ok).toBe(false);
    expect(isProviderAllowedForZeroCost("openrouter", "openrouter/free")).toBe(true);
    expect(remapRetiredModel("qwen/qwen-2.5-coder-32b-instruct:free")).toBe("z-ai/glm-5.3:free");
    expect(remapRetiredModel("deepseek/deepseek-chat-v3-0324:free")).toBe("z-ai/glm-5.3:free");
  });

  it("samonaprawia HTTP 404 unavailable for free oraz 503 high demand przez model zapasowy bez blokowania dostawcy", async () => {
    const requestedModels: string[] = [];
    const srv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => { body += c.toString("utf8"); });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}");
        const m = String(parsed.model || "");
        requestedModels.push(m);
        if (m === "z-ai/glm-5.3:free") {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "This model is unavailable for free." } }));
          return;
        }
        if (m === "prime-intellect/intellect-4:free") {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "This model is currently experiencing high demand." } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK-HEALED" } }] }));
      });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const { port } = srv.address() as { port: number };
    const savedEp = FORGE_PROVIDERS.openrouter.endpoint;
    try {
      FORGE_PROVIDERS.openrouter.endpoint = `http://127.0.0.1:${port}/chat`;
      const pool = createProviderPool({ env: {}, runtimeKeys: { openrouter: "sk-or-test-key" } });
      const reply = await pool.invokeForRole("developer", {
        system: "s",
        messages: [{ role: "user", content: "hi" }],
        preferredProvider: "openrouter",
      });
      expect(reply.content).toBe("OK-HEALED");
      expect(requestedModels.length).toBeGreaterThanOrEqual(2);
      expect(reply.model).not.toBe("z-ai/glm-5.3:free");
      expect(reply.model).not.toBe("prime-intellect/intellect-4:free");
    } finally {
      FORGE_PROVIDERS.openrouter.endpoint = savedEp;
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it("parseUniversalRateLimitResetMs obsługuje Retry-After, epokę ms OpenRouter, delty Go Groq, retryDelay Gemini i reset dobowy", () => {
    const now = 1_797_900_000_000;

    const rSec = parseUniversalRateLimitResetMs({ retryAfter: "45", nowMs: now });
    expect(rSec.waitMs).toBe(45_000);
    expect(rSec.isDailyLimit).toBe(false);

    const rEpochMs = parseUniversalRateLimitResetMs({ resetHeader: String(now + 120_000), nowMs: now });
    expect(rEpochMs.waitMs).toBe(120_000);
    expect(rEpochMs.source).toContain("epoch-ms");

    const rGo = parseUniversalRateLimitResetMs({ resetRequests: "2m59.56s", nowMs: now });
    expect(rGo.waitMs).toBe(179_560);
    expect(rGo.source).toContain("duration");

    const rGem = parseUniversalRateLimitResetMs({
      providerId: "gemini",
      errorText: "RESOURCE_EXHAUSTED: Please retry in 56.49s.",
      nowMs: now,
    });
    expect(rGem.waitMs).toBe(56_490);
    expect(rGem.source).toBe("error-body-duration");

    const rDailyOr = parseUniversalRateLimitResetMs({
      providerId: "openrouter",
      errorText: "Rate limit exceeded: free-models-per-day",
      nowMs: now,
    });
    expect(rDailyOr.isDailyLimit).toBe(true);
    expect(rDailyOr.source).toBe("daily-reset-utc");
    expect(rDailyOr.waitMs).toBeGreaterThan(60_000);

    const rDailyGem = parseUniversalRateLimitResetMs({
      providerId: "gemini",
      errorText: "Quota exceeded for metric requests per day (RPD)",
      nowMs: now,
    });
    expect(rDailyGem.isDailyLimit).toBe(true);
    expect(rDailyGem.source).toBe("daily-reset-pt");
  });
});

describe("Miesięczna kolejka Non-Stop 24/7 (0,00 PLN) z checkpointami i przełącznikiem 1-klik", () => {
  it("ma 260 unikalnych zadań w 13 kategoriach (Round-Robin) i generuje kolejną epokę audytu", () => {
    expect(MONTH_LONG_PROMPT_CATALOG.length).toBe(260);
    const ids = new Set(MONTH_LONG_PROMPT_CATALOG.map((t: { id: string }) => t.id));
    expect(ids.size).toBe(260);
    const cats = new Set(MONTH_LONG_PROMPT_CATALOG.map((t: { category: string }) => t.category));
    expect(cats.size).toBe(13);
    const epoch2 = buildMonthLongPromptCatalog(2);
    expect(epoch2.length).toBe(260);
    expect(epoch2[0].id).toContain("_e2");
  });

  it("zapisuje checkpoint WAITING_FOR_FREE_QUOTA przy 429, zatrzymuje wyłącznikiem enabled=false i wznawia po odnowieniu", async () => {
    const repo = makeTempGitRepo({ "src/a.js": "export const x = 1;\n" });
    try {
      let ready = true;
      let calls = 0;
      const fakePool = {
        getQuotaRenewalStatus: () => ({
          anyReadyNow: ready,
          readyProviders: ready ? ["nvidia"] : [],
          earliestResetMs: ready ? null : Date.now() + 60_000,
          earliestResetIso: ready ? null : new Date(Date.now() + 60_000).toISOString(),
          cooldownProviders: ready ? [] : [{ id: "nvidia", resetAtIso: new Date(Date.now() + 60_000).toISOString(), remainingSec: 60 }],
        }),
      };
      const q = createNonstopAutonomousQueue({
        repoRoot: repo,
        providerPool: fakePool,
        freeMeshRunner: async ({ worktreePath }: { worktreePath: string }) => {
          calls += 1;
          if (calls === 1) {
            ready = false;
            return { ok: false, quotaExhausted: true, error: "HTTP 429 rate limit exceeded" };
          }
          fs.writeFileSync(path.join(worktreePath, "src/a.js"), "export const x = 2;\n", "utf8");
          return { ok: true, provider: "nvidia", model: "qwen/qwen4-35b-a3b" };
        },
        verifyRunner: async () => ({ ok: true, stage: "verified", output: "PASS" }),
      });

      const r1 = await q.runTick({ force: false });
      expect(r1.pausedForQuota).toBe(true);
      expect(q.getStatus().queueState).toBe("WAITING_FOR_FREE_QUOTA");
      expect(q.getStatus().counts.waitingQuota).toBe(1);

      // Wyłącznik 1-klik blokuje kolejną pracę
      q.updateConfig({ enabled: false });
      expect(q.getStatus().queueState).toBe("PAUSED_BY_USER");
      const rPaused = await q.runTick({ force: false });
      expect(rPaused.started).toBe(false);

      // Wznowienie po odnowieniu limitu free kończy dokładnie to samo zadanie i wdraża zmianę
      ready = true;
      q.updateConfig({ enabled: true });
      const r2 = await q.runTick({ force: false });
      expect(r2.ok).toBe(true);
      expect(r2.taskStatus).toBe("COMPLETED");
      expect(fs.readFileSync(path.join(repo, "src/a.js"), "utf8")).toBe("export const x = 2;\n");

      // Własny prompt trafia na początek kolejki
      const enq = q.enqueueCustomTask({ title: "Priorytetowe zadanie", prompt: "Dodaj test", priorityFront: true });
      expect(enq.ok).toBe(true);
      expect(q.getStatus().upcomingTasks[0].title).toBe("Priorytetowe zadanie");
      q.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("odrzuca zmiany naruszające bezpieczeństwo (SKIPPED_SAFE) i zostawia główne repozytorium nietknięte", async () => {
    const repo = makeTempGitRepo({ "src/b.js": "export const ok = true;\n" });
    try {
      const fakePool = {
        getQuotaRenewalStatus: () => ({
          anyReadyNow: true,
          readyProviders: ["nvidia"],
          earliestResetMs: null,
          earliestResetIso: null,
          cooldownProviders: [],
        }),
      };
      const q = createNonstopAutonomousQueue({
        repoRoot: repo,
        providerPool: fakePool,
        freeMeshRunner: async ({ worktreePath }: { worktreePath: string }) => {
          fs.writeFileSync(path.join(worktreePath, "src/b.js"), "export const bad = true;\n", "utf8");
          return { ok: true, provider: "nvidia", model: "qwen/qwen4-35b-a3b" };
        },
        verifyRunner: async () => ({ ok: false, stage: "vitest", output: "FAIL test" }),
      });
      const r = await q.runTick({ force: false });
      expect(r.taskStatus).toBe("SKIPPED_SAFE");
      expect(fs.readFileSync(path.join(repo, "src/b.js"), "utf8")).toBe("export const ok = true;\n");
      q.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("komendy głosowe 0 ms i klasyfikacja uprawnień RISK dla forge_nonstop_queue działają poprawnie", () => {
    expect(isClassified("forge_nonstop_queue")).toBe(true);
    expect(riskOf("forge_nonstop_queue")).toBe("write");
    expect(parseLocalToolCommand("wyłącz autonomiczną pracę nad jarvisem")).toEqual({
      name: "ui_command",
      input: { type: "nonstop_queue", action: "disable" },
    });
    expect(parseLocalToolCommand("włącz kolejkę 24/7")).toEqual({
      name: "ui_command",
      input: { type: "nonstop_queue", action: "enable" },
    });
    expect(parseLocalToolCommand("status kolejki 24/7")).toEqual({
      name: "ui_command",
      input: { type: "nonstop_queue", action: "status" },
    });
  });
});

describe("Forge 10.5 — Nowe narzędzia ACI, modele free (SiliconFlow/Nemotron 550B) i własna Ollama", () => {
  it("batch_read_files, find_symbols, move_file i rollbackRun działają bezpiecznie oraz przekierowują binarki dev", async () => {
    const repo = makeTempGitRepo({
      "src/alpha.js": "export function helloAlpha() { return 1; }\n",
      "src/beta.js": "export const betaValue = 42;\n",
    });
    try {
      const ws = createForgeWorkspace({ repoRoot: repo, runId: "aci-105" });
      const batch = await ws.executeTool("batch_read_files", { paths: ["src/alpha.js", "src/beta.js"] });
      expect(batch.ok).toBe(true);
      expect(batch.count).toBe(2);
      expect(batch.files[0].ok).toBe(true);
      expect(batch.files[1].content).toContain("betaValue");

      const syms = await ws.executeTool("find_symbols", { query: "helloAlpha" });
      expect(syms.ok).toBe(true);
      expect(syms.symbols.some((s: { path: string }) => s.path === "src/alpha.js")).toBe(true);

      const moved = await ws.executeTool("move_file", { from_path: "src/beta.js", to_path: "src/gamma.js" });
      expect(moved.ok).toBe(true);
      expect(fs.existsSync(path.join(repo, "src/beta.js"))).toBe(false);
      expect(fs.existsSync(path.join(repo, "src/gamma.js"))).toBe(true);

      const rb = ws.rollbackRun();
      expect(rb.ok).toBe(true);
      expect(fs.existsSync(path.join(repo, "src/beta.js"))).toBe(true);
      expect(fs.existsSync(path.join(repo, "src/gamma.js"))).toBe(false);

      const pol = evaluateCommandPolicy("vitest", ["run", "--maxWorkers=1"], repo);
      expect(pol.ok).toBe(true);
      expect(pol.command).toBe("npx");
      expect(pol.args).toContain("--no-install");
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("własne modele Ollama: walidacja SSRF, aktualizacja ról oraz endpointy HTTP /api/ollama/*", async () => {
    const repo = makeTempGitRepo({ "src/a.js": "export const a = 1;\n" });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-oll-rt-"));
    const srv = createForgeServer({ defaultRepoRoot: repo, port: 0, runtimeDir });
    try {
      const { url, token } = await srv.start();
      const ssrf = srv.pool.updateOllamaConfig({ endpoint: "http://169.254.169.254/latest/meta-data" });
      expect(ssrf.ok).toBe(false);

      const postCfg = await fetch(`${url}/api/ollama/config`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Forge-Token": token,
          "X-Forge-Client": "jarvis-ui",
        },
        body: JSON.stringify({ addModel: "qwen2.5-coder:14b", activeModel: "qwen2.5-coder:14b" }),
      });
      expect(postCfg.status).toBe(200);
      const cfgJson = await postCfg.json();
      expect(cfgJson.ok).toBe(true);
      expect(cfgJson.customModels).toContain("qwen2.5-coder:14b");
      expect(cfgJson.roleModels.developer).toBe("qwen2.5-coder:14b");

      const getRes = await fetch(`${url}/api/ollama/models?probe=0`, {
        headers: { "X-Forge-Token": token, "X-Forge-Client": "jarvis-ui" },
      });
      expect(getRes.status).toBe(200);
      const getJson = await getRes.json();
      expect(getJson.customModels).toContain("qwen2.5-coder:14b");
    } finally {
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
  });

  it("nowi darmowi giganci: nvidia/nemotron-3-ultra-550b-a55b i siliconflow są dozwoleni w zero_cost", () => {
    expect(FORGE_PROVIDERS.nvidia.roleModels.architect).toBe("nvidia/nemotron-3-ultra-550b-a55b");
    expect(FORGE_PROVIDERS.nvidia.fallbackModels).toContain("nvidia/nemotron-3-ultra-550b-a55b");
    expect(FORGE_PROVIDERS.siliconflow).toBeTruthy();
    expect(FORGE_PROVIDERS.siliconflow.costTier).toBe("free_api");
    expect(isAllowedByCostPolicy(FORGE_PROVIDERS.siliconflow, "Qwen/Qwen2.5-Coder-7B-Instruct", "zero_cost").ok).toBe(true);
  });

  it("resetSkippedTasks i loadNonstopQueueState przywracają błędnie pominięte zadania (local-cpu no-files-modified)", () => {
    const repo = makeTempGitRepo({ "src/c.js": "export const c = 1;\n" });
    try {
      const q1 = createNonstopAutonomousQueue({ repoRoot: repo, providerPool: null });
      const fp = path.join(repo, ".jarvis-forge", "nonstop-queue.json");
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      raw.tasks[0].status = "SKIPPED_SAFE";
      raw.tasks[0].lastModel = "local-cpu/deterministic-verifier";
      raw.tasks[0].lastError = "no-files-modified";
      raw.tasks[1].status = "SKIPPED_SAFE";
      raw.tasks[1].lastModel = "nvidia/qwen4-35b-a3b";
      raw.tasks[1].lastError = "other fail";
      fs.writeFileSync(fp, JSON.stringify(raw, null, 2));
      q1.shutdown();

      const q2 = createNonstopAutonomousQueue({ repoRoot: repo, providerPool: null });
      const st2 = q2.getStatus();
      // Zadanie #0 zresetowane automatycznie, #1 nadal SKIPPED_SAFE
      expect(st2.counts.skippedSafe).toBe(1);
      const rst = q2.resetSkippedTasks();
      expect(rst.resetCount).toBe(1);
      expect(q2.getStatus().counts.skippedSafe).toBe(0);
      q2.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("autoCommitVerified tworzy atomowy commit Git po PASS i zostawia czyste drzewo robocze", async () => {
    const repo = makeTempGitRepo({ "src/ok.js": "export const v = 1;\n" });
    try {
      const fakePool = {
        getQuotaRenewalStatus: () => ({
          anyReadyNow: true,
          readyProviders: ["nvidia"],
          earliestResetMs: null,
          earliestResetIso: null,
          cooldownProviders: [],
        }),
      };
      const q = createNonstopAutonomousQueue({
        repoRoot: repo,
        providerPool: fakePool,
        freeMeshRunner: async ({ worktreePath }: { worktreePath: string }) => {
          fs.writeFileSync(path.join(worktreePath, "src/ok.js"), "export const v = 2;\n", "utf8");
          return { ok: true, provider: "nvidia", model: "qwen/qwen4-35b-a3b" };
        },
        verifyRunner: async () => ({ ok: true, stage: "verified", output: "PASS" }),
      });
      const r = await q.runTick({ force: false });
      expect(r.taskStatus).toBe("COMPLETED");
      const st = q.getStatus();
      expect(st.lastCommitSha).toBeTruthy();
      const logOut = execFileSync("git", ["log", "-1", "--pretty=%s"], { cwd: repo, encoding: "utf8" });
      expect(logOut).toContain("chore(forge-24x7):");
      const dirtyOut = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })
        .split(/\r?\n/)
        .filter((l) => l && !l.includes(".jarvis-forge"));
      expect(dirtyOut).toEqual([]);
      q.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("createIsolatedWorktree bezpiecznie sprząta osierocony katalog worktree o tym samym taskId", () => {
    const repo = makeTempGitRepo({ "src/wt.js": "export const w = 1;\n" });
    const storageDir = path.join(repo, ".jarvis-forge");
    try {
      const staleDir = path.join(storageDir, "worktrees", "nsq-stale-test");
      fs.mkdirSync(staleDir, { recursive: true });
      fs.writeFileSync(path.join(staleDir, "leftover.txt"), "stale", "utf8");
      const wt = createIsolatedWorktree({ repoRoot: repo, storageDir, taskId: "nsq-stale-test" });
      expect(fs.existsSync(wt.worktreePath)).toBe(true);
      expect(fs.existsSync(path.join(wt.worktreePath, "src/wt.js"))).toBe(true);
      expect(fs.existsSync(path.join(wt.worktreePath, "leftover.txt"))).toBe(false);
      cleanupWorktree(wt);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("loadNonstopQueueState migruje schemat 1.0.0 do 2.1.0 zachowując COMPLETED i custom", () => {
    const repo = makeTempGitRepo({ "src/m.js": "export const m = 1;\n" });
    try {
      const fp = path.join(repo, ".jarvis-forge", "nonstop-queue.json");
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, JSON.stringify({
        schemaVersion: "1.0.0",
        epoch: 1,
        tasks: [
          { id: "voice_pl_stt_01_e1", status: "COMPLETED", attempts: 1, lastModel: "nvidia/qwen4-35b-a3b", custom: false },
          { id: "voice_pl_stt_02_e1", status: "SKIPPED_SAFE", attempts: 1, lastError: "old prompt", custom: false },
          { id: "custom_123", order: 0, title: "Moje zadanie", prompt: "Zrób coś", status: "PENDING", custom: true },
        ],
      }, null, 2));
      const q = createNonstopAutonomousQueue({ repoRoot: repo, providerPool: null });
      const st = q.getStatus();
      expect(st.counts.total).toBe(261); // 260 katalogowych + 1 custom
      expect(st.counts.completed).toBe(1);
      expect(st.counts.skippedSafe).toBe(0);
      expect(st.upcomingTasks[0].id).toBe("custom_123");
      q.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("POST /api/providers/save-key zapisuje klucz do .env (0600) bez wycieku surowej wartości", async () => {
    const repo = makeTempGitRepo({ "src/k.js": "export const k = 1;\n" });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-sk-rt-"));
    const tmpEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-sk-env-"));
    const tmpEnvPath = path.join(tmpEnvDir, ".env");
    fs.writeFileSync(tmpEnvPath, "# Komentarz użytkownika\nEXISTING_FLAG=true\n", "utf8");
    const prevDotEnv = process.env.FORGE_DOTENV_PATH;
    process.env.FORGE_DOTENV_PATH = tmpEnvPath;
    const srv = createForgeServer({ defaultRepoRoot: repo, port: 0, runtimeDir });
    const fakeGroqKey = "gsk_TestSaveKeyFakeValue1234567890abcdef"; // secret-scan-allow
    try {
      const { url, token } = await srv.start();
      const res = await fetch(`${url}/api/providers/save-key`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Forge-Token": token,
          "X-Forge-Client": "jarvis-ui",
        },
        body: JSON.stringify({ providerId: "groq", apiKey: fakeGroqKey }),
      });
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expect(rawText).not.toContain(fakeGroqKey);
      const json = JSON.parse(rawText);
      expect(json.ok).toBe(true);
      expect(json.providerId).toBe("groq");
      expect(json.envName).toBe("GROQ_API_KEY");
      expect(json.keyPoolSize).toBe(1);
      const envContent = fs.readFileSync(tmpEnvPath, "utf8");
      expect(envContent).toContain("# Komentarz użytkownika");
      expect(envContent).toContain("EXISTING_FLAG=true");
      expect(envContent).toContain(`GROQ_API_KEY=${fakeGroqKey}`);
      const mode = fs.statSync(tmpEnvPath).mode & 0o777;
      expect(mode).toBe(0o600);
      const groqAcc = json.accounts.find((a: { id: string }) => a.id === "groq_free");
      expect(groqAcc?.connected).toBe(true);
    } finally {
      if (prevDotEnv === undefined) delete process.env.FORGE_DOTENV_PATH;
      else process.env.FORGE_DOTENV_PATH = prevDotEnv;
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
      fs.rmSync(tmpEnvDir, { recursive: true, force: true });
    }
  });

  it("Forge 12.0: pamięć kognitywna łączy fakty, profile plików, Nadzorca dopisuje bezpieczne zadania, a /api/health naprawia connection.json", async () => {
    const repo = makeTempGitRepo({
      "src/demo.ts": "export const ok = true;\n",
      "tests/demo.test.ts": "import { it, expect } from 'vitest'; it('ok', () => expect(true).toBe(true));\n",
    });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-v12-rt-"));
    const srv = createForgeServer({ defaultRepoRoot: repo, port: 0, runtimeDir });
    try {
      const mem = createExperienceMemory(repo);
      mem.recordFactLink({
        subject: "src/demo.ts",
        relation: "wymaga_es2019",
        object: "zero lookbehind",
        files: ["src/demo.ts"],
      });
      mem.updateFileProfile("src/demo.ts", {
        passed: true,
        testFiles: ["tests/demo.test.ts"],
      });
      const brief = mem.synthesizeCognitiveBrief({ goal: "demo es2019", files: ["src/demo.ts"] });
      expect(brief.facts.length).toBeGreaterThanOrEqual(2);
      expect(brief.fileProfiles.length).toBe(1);
      expect(fs.existsSync(mem.digestPath)).toBe(true);
      const md = fs.readFileSync(mem.digestPath, "utf8");
      expect(md).toContain("Pamięć Kognitywna");
      expect(md).toContain("src/demo.ts");

      const retryDiag = diagnoseFailureForRetry({
        task: { title: "Test demo", targetFiles: ["src/demo.ts"], verifyTestFile: "tests/demo.test.ts" },
        stage: "verify",
        errorOutput: "no-files-modified",
        changedFiles: [],
        memory: mem,
      });
      expect(retryDiag).toContain("edit_file");
      expect(retryDiag).toContain("tests/demo.test.ts");

      const enqueued: Array<{ title: string }> = [];
      const fakePool = {
        invokeForRole: async () => ({
          provider: "nvidia",
          model: "nvidia/nemotron-3-ultra-550b-a55b",
          content: JSON.stringify({
            coherenceScore: 91,
            verdictPl: "Architektura spójna.",
            facts: [{ subject: "src/demo.ts", relation: "powiazany_z", object: "tests/demo.test.ts", files: ["src/demo.ts"] }],
            lessons: [],
            imperfections: [
              { title: "Zablokowana ścieżka", prompt: "nie rób", targetFiles: [".env"], verifyTestFile: "tests/demo.test.ts" },
              { title: "Dodaj test brzegowy", prompt: "Sprawdź przypadek null w demo.ts", targetFiles: ["src/demo.ts"], verifyTestFile: "tests/demo.test.ts" },
            ],
          }),
        }),
      };
      const supReport = await runSupervisorReviewCycle({
        repoRoot: repo,
        providerPool: fakePool,
        memory: mem,
        recentTasks: [{ id: "t1", title: "Demo", status: "COMPLETED", changedFiles: ["src/demo.ts"], verifyTestFile: "tests/demo.test.ts" }],
        enqueueTaskFn: (payload: { title: string }) => {
          enqueued.push(payload);
          return { ok: true, task: { id: "sup_1", title: payload.title } };
        },
      });
      expect(supReport.usedLlm).toBe(true);
      expect(supReport.coherenceScore).toBe(91);
      expect(enqueued.length).toBe(1);
      expect(enqueued[0].title).toContain("Dodaj test brzegowy");

      // Telemetria limitów i samonaprawa connection.json
      const tel = srv.pool.getQuotaTelemetry({ costPolicy: "zero_cost" });
      expect(Array.isArray(tel)).toBe(true);
      expect(tel.some((x: { id: string }) => x.id === "nvidia")).toBe(true);

      const { url } = await srv.start();
      const connPath = path.join(runtimeDir, "connection.json");
      expect(fs.existsSync(connPath)).toBe(true);
      fs.unlinkSync(connPath);
      expect(fs.existsSync(connPath)).toBe(false);
      const hRes = await fetch(`${url}/api/health`);
      expect(hRes.status).toBe(200);
      expect(fs.existsSync(connPath)).toBe(true);
    } finally {
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
  });

  it("Forge 13.0: singleton pamięci bez wyścigu, Watchdog self-heal, szybkie binarki, safeRevert i Apex Omni-Router", () => {
    const repo = makeTempGitRepo({
      "src/x.js": "export const x = 1;\n",
    });
    try {
      // Singleton pamięci w jednym procesie Node (brak utraty faktów!)
      const m1 = createExperienceMemory(repo);
      const m2 = createExperienceMemory(repo);
      expect(m1).toBe(m2);
      m1.recordFactLink({ subject: "src/x.js", relation: "test_link", object: "ok" });
      m2.recordModelOutcome({ provider: "nvidia", model: "qwen", role: "developer", ok: true });
      expect(m1.getSnapshot().facts.length).toBe(1);
      expect(Object.keys(m2.getSnapshot().modelStats).length).toBe(1);

      // Watchdog: usuwa osierocony katalog worktree
      const staleWt = path.join(repo, ".jarvis-forge", "worktrees", "nsq-old-123");
      fs.mkdirSync(staleWt, { recursive: true });
      const pastDate = new Date(Date.now() - 5 * 60_000);
      fs.utimesSync(staleWt, pastDate, pastDate);
      const healed = healRepoAndWorktrees(repo);
      expect(healed.ok).toBe(true);
      expect(healed.healedActions.length).toBeGreaterThanOrEqual(1);
      expect(fs.existsSync(staleWt)).toBe(false);

      // Szybka binarka lokalna
      const bin = resolveFastLocalBin(process.cwd(), "vitest");
      expect(typeof bin.cmd).toBe("string");

      // Inspect + safeRevert (odrzuca zwykłe commity, cofa wyłącznie chore(forge-24x7):)
      const initCommits = inspectRecentForgeCommits(repo, 3);
      expect(initCommits.length).toBe(1);
      expect(initCommits[0].canSafeRevert).toBe(false);
      expect(safeRevertForgeCommit(repo, initCommits[0].fullSha).ok).toBe(false);

      fs.writeFileSync(path.join(repo, "src/x.js"), "export const x = 2;\n", "utf8");
      execFileSync("git", ["add", "src/x.js"], { cwd: repo, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "chore(forge-24x7): podbij x [test_1]"], { cwd: repo, stdio: "ignore" });
      const afterCommits = inspectRecentForgeCommits(repo, 3);
      expect(afterCommits[0].canSafeRevert).toBe(true);
      const rev = safeRevertForgeCommit(repo, afterCommits[0].shortSha);
      expect(rev.ok).toBe(true);
      expect(fs.readFileSync(path.join(repo, "src/x.js"), "utf8")).toBe("export const x = 1;\n");

      // Apex Frontier Omni-Router
      const apexPaid = resolveApexFrontierCascade({ goal: "Przebuduj architekturę IPC", mode: "paid_cloud", sessionBudgetCapUsd: 3 });
      expect(apexPaid.costPolicy).toBe("allow_paid");
      expect(apexPaid.userApprovedPaidRequired).toBe(true);
      expect(apexPaid.stages.length).toBe(4);
      const apexComp = resolveApexFrontierCascade({ goal: "Porównaj", mode: "competitive_dual" });
      expect(apexComp.competitiveDualWorktree).toBe(true);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
