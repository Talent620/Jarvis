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
import { isProviderAllowedForZeroCost, remapRetiredModel } from "../forge/daily-free-improver.mjs";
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
  it("ma 120 unikalnych zadań w 10 kategoriach i generuje kolejną epokę audytu", () => {
    expect(MONTH_LONG_PROMPT_CATALOG.length).toBe(120);
    const ids = new Set(MONTH_LONG_PROMPT_CATALOG.map((t: { id: string }) => t.id));
    expect(ids.size).toBe(120);
    const cats = new Set(MONTH_LONG_PROMPT_CATALOG.map((t: { category: string }) => t.category));
    expect(cats.size).toBe(10);
    const epoch2 = buildMonthLongPromptCatalog(2);
    expect(epoch2.length).toBe(120);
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
