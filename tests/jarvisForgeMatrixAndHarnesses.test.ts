// @vitest-environment jsdom
import { describe, expect, it, afterEach } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

import { createProviderPool, FORGE_PROVIDERS } from "../forge/providers.mjs";
import {
  getHarnessesAndAccountsStatus,
  runCliHarness,
  SUPPORTED_HARNESS_IDS,
} from "../forge/cli-harnesses.mjs";
import {
  buildGuardrailPromptBlock,
  loadGuardrailConfig,
  saveGuardrailConfig,
  validateWorktreeSafety,
} from "../forge/guardrail-prompts.mjs";
import { createBackgroundForgeDaemon } from "../forge/background-daemon.mjs";
import { createForgeServer } from "../forge/server.mjs";
import ForgeWorkspace from "../src/components/ForgeWorkspace";

const tempDirs: string[] = [];
function makeTmp(prefix = "forge-matrix-"): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  return {
    host,
    unmount: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("JARVIS FORGE 8.0 — Provider Mesh 2026, Key Pool, 402 Quarantine & 410 Remap", () => {
  it("aktualizuje modele NVIDIA/Cohere/Cerebras i obsługuje NVIDIA_API_KEYS", () => {
    expect(FORGE_PROVIDERS.nvidia.envKeys).toContain("NVIDIA_API_KEYS");
    expect(FORGE_PROVIDERS.nvidia.roleModels.developer).toBe("qwen/qwen4-35b-a3b");
    expect(FORGE_PROVIDERS.nvidia.roleModels.reviewer).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(FORGE_PROVIDERS.cohere.roleModels.debugger).toBe("command-a-03-2025");
    expect(FORGE_PROVIDERS.cerebras.roleModels.developer).toBe("qwen-3.8-27b");
    expect(FORGE_PROVIDERS.cerebras.roleModels.architect).toBe("gpt-oss-120b");
    expect(FORGE_PROVIDERS.cerebras.extraHeaders?.["User-Agent"]).toBeTruthy();
  });

  it("dzieli pulę kluczy po przecinku, rotuje przy 429, oznacza 402 jako billing_quarantine i ponawia 410", async () => {
    const seenAuth: string[] = [];
    const seenModels: string[] = [];
    let reqCount = 0;

    const mockSrv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => { body += c.toString("utf8"); });
      req.on("end", () => {
        reqCount += 1;
        const parsed = body ? JSON.parse(body) : {};
        seenAuth.push(String(req.headers.authorization || ""));
        seenModels.push(String(parsed.model || ""));

        if (req.url === "/pool429") {
          if (reqCount === 1) {
            res.writeHead(429, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: { message: "Rate limit" } }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok-second-key" } }] }));
          return;
        }
        if (req.url === "/gone410") {
          if (parsed.model === "old-retired-model") {
            res.writeHead(410, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: { message: "Model gone" } }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok-remapped" } }] }));
          return;
        }
        if (req.url === "/pay402") {
          res.writeHead(402, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Payment required" } }));
        }
      });
    });

    await new Promise<void>((resolve) => mockSrv.listen(0, "127.0.0.1", () => resolve()));
    const { port } = mockSrv.address() as { port: number };
    try {
      const pool = createProviderPool({
        env: {},
        runtimeKeys: {
          pool_test: "keyA, keyB",
          gone_test: "keyG",
          pay_test: "keyP",
        },
        customProviders: {
          pool_test: {
            id: "pool_test",
            label: "Pool Test",
            costTier: "free_api",
            protocol: "openai",
            endpoint: `http://127.0.0.1:${port}/pool429`,
            requiresKey: true,
            envKeys: [],
            roleModels: { architect: "m1", developer: "m1", debugger: "m1", reviewer: "m1" },
            rolePriority: { architect: 90, developer: 90, debugger: 90, reviewer: 90 },
          },
        },
      });
      // Override protocol on test spec only to verify HTTP key-pool rotation
      const pool2 = createProviderPool({
        env: {},
        runtimeKeys: {
          nvidia: "fake-nv-1,fake-nv-2",
          cohere: "fake-co",
          cerebras: "fake-cb",
        },
      });
      const matrix = await pool2.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false });
      const nv = matrix.find((p: { id: string }) => p.id === "nvidia");
      expect(nv?.keyPoolSize).toBe(2);
      expect(nv?.status).toBe("ready");
      expect(nv?.defaultModel).toBe("qwen/qwen4-35b-a3b");

      // Direct check on 429 retry + 410 remap + 402 quarantine via custom HTTP endpoints
      const savedEp = FORGE_PROVIDERS.nvidia.endpoint;
      const savedCbEp = FORGE_PROVIDERS.cerebras.endpoint;
      const savedCoEp = FORGE_PROVIDERS.cohere.endpoint;
      const savedCoModel = FORGE_PROVIDERS.cohere.roleModels.developer;
      try {
        FORGE_PROVIDERS.nvidia.endpoint = `http://127.0.0.1:${port}/pool429`;
        FORGE_PROVIDERS.cohere.endpoint = `http://127.0.0.1:${port}/gone410`;
        FORGE_PROVIDERS.cohere.roleModels.developer = "new-catalog-model";
        FORGE_PROVIDERS.cerebras.endpoint = `http://127.0.0.1:${port}/pay402`;

        const pHttp = createProviderPool({
          env: {},
          runtimeKeys: { nvidia: "nvA,nvB", cohere: "coA", cerebras: "cbA" },
        });
        // 1) 429 retries alternate key in pool
        const r1 = await pHttp.invokeForRole("developer", {
          system: "sys",
          messages: [{ role: "user", content: "hi" }],
          preferredProvider: "nvidia",
        });
        expect(r1.content).toBe("ok-second-key");
        expect(seenAuth.slice(0, 2)).toEqual(["Bearer nvA", "Bearer nvB"]);

        // 2) 410 auto-remaps to catalog model
        const r2 = await pHttp.invokeForRole("developer", {
          system: "sys",
          messages: [{ role: "user", content: "hi" }],
          preferredProvider: "cohere",
          preferredModel: "old-retired-model",
        });
        expect(r2.content).toBe("ok-remapped");
        expect(r2.model).toBe("new-catalog-model");
        expect(seenModels).toContain("old-retired-model");
        expect(seenModels).toContain("new-catalog-model");

        // 3) 402 puts provider in billing_quarantine (and excludes healthy backups to confirm reject)
        await expect(
          pHttp.invokeForRole("developer", {
            system: "sys",
            messages: [{ role: "user", content: "hi" }],
            preferredProvider: "cerebras",
            excludeProviders: ["nvidia", "cohere"],
          }),
        ).rejects.toThrow();
        const mAfter = await pHttp.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false });
        const cb = mAfter.find((p: { id: string }) => p.id === "cerebras");
        expect(cb?.status).toBe("billing_quarantine");
      } finally {
        FORGE_PROVIDERS.nvidia.endpoint = savedEp;
        FORGE_PROVIDERS.cerebras.endpoint = savedCbEp;
        FORGE_PROVIDERS.cohere.endpoint = savedCoEp;
        FORGE_PROVIDERS.cohere.roleModels.developer = savedCoModel;
      }
      expect(pool).toBeTruthy();
    } finally {
      await new Promise<void>((resolve) => mockSrv.close(() => resolve()));
    }
  });
});

describe("JARVIS FORGE 8.0 — CLI Harnesses & Server Routes", () => {
  it("zwraca bezpieczną matrycę kont i silników bez wycieku sekretów", () => {
    const fakeSecret = "nvapi-TestOnlyFakeKeyDoNotLeak1234567890"; // secret-scan-allow
    const snap = getHarnessesAndAccountsStatus({
      runtimeKeys: { nvidia: fakeSecret, cohere: "fakeCohere1234567890" },
    });
    expect(snap.ok).toBe(true);
    expect(snap.harnesses.map((h: { id: string }) => h.id)).toEqual([
      "antigravity",
      "claude_ultra",
      "codex",
      "gemini_cli",
      "opencode",
      "qwen_code",
      "claude_code",
    ]);
    expect(snap.accounts.length).toBeGreaterThanOrEqual(7);
    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain(fakeSecret);
    expect(serialized).not.toContain("fakeCohere1234567890");
    expect(SUPPORTED_HARNESS_IDS.has("arena")).toBe(true);
  });

  it("odrzuca nieznane harnessId przez runCliHarness i HTTP /api/harnesses/run", async () => {
    const direct = await runCliHarness({
      harnessId: "bash_escape",
      prompt: "id",
      repoRoot: process.cwd(),
    });
    expect(direct.ok).toBe(false);
    expect(String(direct.error || "")).toMatch(/Niedozwolony|Nieznany/);

    const repo = makeTmp();
    const srv = createForgeServer({ defaultRepoRoot: repo, port: 0, runtimeDir: "" });
    const started = await srv.start();
    try {
      const stRes = await fetch(`${started.url}/api/harnesses/status`, {
        headers: { "X-Forge-Token": started.token, "X-Forge-Client": "jarvis-ui" },
      });
      expect(stRes.status).toBe(200);
      const stJson = await stRes.json();
      expect(stJson.ok).toBe(true);
      expect(Array.isArray(stJson.harnesses)).toBe(true);
      expect(Array.isArray(stJson.accounts)).toBe(true);

      const badRun = await fetch(`${started.url}/api/harnesses/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forge-Token": started.token,
          "X-Forge-Client": "jarvis-ui",
        },
        body: JSON.stringify({ harnessId: "evil_cmd", prompt: "whoami" }),
      });
      expect(badRun.status).toBe(400);
      const badJson = await badRun.json();
      expect(badJson.ok).toBe(false);
    } finally {
      await srv.close();
    }
  });
});

describe("JARVIS FORGE 8.0 — Matrix Sovereign Cyber-Foundry UI & Guards", () => {
  it("renderuje motyw is-matrix-foundry, 7 silników, pasek kont i przełącza motyw bez błędów canvas w jsdom", () => {
    const m = mount(React.createElement(ForgeWorkspace, { onClose: () => {} }));
    const panel = m.host.querySelector(".panel.ows-hosted.forge-panel");
    expect(panel).toBeTruthy();
    expect(panel?.classList.contains("is-matrix-foundry")).toBe(true);
    expect(m.host.querySelector('[data-testid="forge-matrix-hero"]')).toBeTruthy();
    expect(m.host.querySelector('[data-testid="forge-engines-grid"]')).toBeTruthy();
    expect(m.host.querySelector('[data-testid="forge-accounts-bar"]')).toBeTruthy();

    for (const eng of ["forge_free_mesh", "antigravity", "claude_ultra", "codex", "gemini_cli", "opencode", "qwen_code", "claude_code", "arena"]) {
      expect(m.host.querySelector(`[data-testid="forge-engine-${eng}"]`)).toBeTruthy();
    }
    expect(m.host.querySelector('[data-testid="forge-open-window-btn"]')).toBeTruthy();
    expect(m.host.querySelector('[data-testid="forge-live-status-strip"]')).toBeTruthy();
    expect(m.host.querySelector('[data-testid="forge-daemon-panel"]')).toBeTruthy();

    const guardToggle = m.host.querySelector('[data-testid="forge-toggle-guardrails-btn"]') as HTMLButtonElement;
    flushSync(() => guardToggle.click());
    expect(m.host.querySelector('[data-testid="forge-guardrails-panel"]')).toBeTruthy();

    const themeBtn = m.host.querySelector('[data-testid="forge-matrix-theme-toggle"]') as HTMLButtonElement;
    expect(themeBtn).toBeTruthy();
    flushSync(() => themeBtn.click());
    expect(m.host.querySelector(".forge-panel")?.classList.contains("is-matrix-foundry")).toBe(false);
    flushSync(() => themeBtn.click());
    expect(m.host.querySelector(".forge-panel")?.classList.contains("is-matrix-foundry")).toBe(true);
    m.unmount();

    // Standalone window mode renders without Modal wrapper
    const m2 = mount(React.createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    expect(m2.host.querySelector(".forge-panel.is-standalone-ide")).toBeTruthy();
    expect(m2.host.querySelector('[data-testid="forge-open-window-btn"]')).toBeFalsy();
    m2.unmount();
  });

  it("Forge 9.0: wycofuje GitHub Models, aktualizuje Gemini 3.8, egzekwuje private_client_repo, parsuje x-ratelimit-*", async () => {
    expect(FORGE_PROVIDERS.github.deprecated).toBe(true);
    expect(FORGE_PROVIDERS.gemini.roleModels.developer).toBe("gemini-3.8-flash");
    expect(FORGE_PROVIDERS.gemini.roleModels.reviewer).toBe("gemini-3.5-flash-lite");
    expect(FORGE_PROVIDERS.gemini.privacyNote).toContain("EOG");

    const pool = createProviderPool({
      env: {},
      runtimeKeys: { nvidia: "nv1", github: "ghp_dummy", gemini: "AIzaDummy" },
    });
    const mDefault = await pool.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false });
    expect(mDefault.find((p: { id: string }) => p.id === "github")?.status).toBe("retired");
    expect(mDefault.find((p: { id: string }) => p.id === "nvidia")?.status).toBe("ready");

    const mPrivate = await pool.getProviderMatrix({
      costPolicy: "zero_cost",
      repoPrivacyPolicy: "private_client_repo",
      privacyAllowlist: [],
      probeLocal: false,
    });
    expect(mPrivate.find((p: { id: string }) => p.id === "nvidia")?.status).toBe("blocked_by_privacy");
    expect(mPrivate.find((p: { id: string }) => p.id === "gemini")?.status).toBe("blocked_by_privacy");

    const mPrivateAllowed = await pool.getProviderMatrix({
      costPolicy: "zero_cost",
      repoPrivacyPolicy: "private_client_repo",
      privacyAllowlist: ["nvidia"],
      probeLocal: false,
    });
    expect(mPrivateAllowed.find((p: { id: string }) => p.id === "nvidia")?.status).toBe("ready");

    // Rate-limit headers telemetry check
    const savedEp = FORGE_PROVIDERS.nvidia.endpoint;
    const rlSrv = http.createServer((_req, res) => {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "x-ratelimit-remaining-requests": "39",
        "x-ratelimit-limit-requests": "40",
        "x-ratelimit-remaining-tokens": "12000",
      });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok-rl" } }] }));
    });
    await new Promise<void>((r) => rlSrv.listen(0, "127.0.0.1", () => r()));
    const { port } = rlSrv.address() as { port: number };
    try {
      FORGE_PROVIDERS.nvidia.endpoint = `http://127.0.0.1:${port}/chat`;
      const pRl = createProviderPool({ env: {}, runtimeKeys: { nvidia: "nv1" } });
      await pRl.invokeForRole("developer", { system: "s", messages: [{ role: "user", content: "hi" }], preferredProvider: "nvidia" });
      const mat = await pRl.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false });
      expect(mat.find((p: { id: string }) => p.id === "nvidia")?.rateLimit?.remainingRequests).toBe("39");
    } finally {
      FORGE_PROVIDERS.nvidia.endpoint = savedEp;
      await new Promise<void>((r) => rlSrv.close(() => r()));
    }
  });

  it("Forge 9.0: guardrails i demon pracy w tle (izolowane git worktree + auto-failover)", async () => {
    const repo = makeTmp("forge-daemon-");
    fs.mkdirSync(path.join(repo, "src/styles"), { recursive: true });
    fs.writeFileSync(path.join(repo, "src/hello.ts"), "export const greet = () => 'hi';\n", "utf8");
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "forge9@jarvis.local"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Forge 9"], { cwd: repo });
    execFileSync("git", ["add", "."], { cwd: repo });
    execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });

    const savedCfg = saveGuardrailConfig(repo, {
      customPromptText: "Zawsze zachowuj proste eksporty.",
      repoPrivacyPolicy: "eea_safe_free",
    });
    expect(loadGuardrailConfig(repo).customPromptText).toContain("proste eksporty");
    expect(buildGuardrailPromptBlock(savedCfg)).toContain("es2019_skia_safe");

    // Walidator wykrywa blur/oklab i ES2019
    fs.writeFileSync(path.join(repo, "src/styles/bad.css"), ".x { backdrop-filter: blur(8px); background: linear-gradient(in oklab, red, blue); }\n", "utf8");
    fs.writeFileSync(path.join(repo, "src/bad.ts"), "export const f = (s: string) => s.replaceAll('a','b');\n", "utf8");
    const badCheck = validateWorktreeSafety(repo, ["src/styles/bad.css", "src/bad.ts"]);
    expect(badCheck.ok).toBe(false);
    expect(badCheck.violations.length).toBeGreaterThanOrEqual(3);
    fs.unlinkSync(path.join(repo, "src/styles/bad.css"));
    fs.unlinkSync(path.join(repo, "src/bad.ts"));

    // Demon tła: pierwszy silnik pada -> auto-failover na drugi -> READY_TO_APPLY -> główne repo nietknięte do momentu apply!
    const calls: string[] = [];
    const daemon = createBackgroundForgeDaemon({
      defaultRepoRoot: repo,
      harnessRunner: async ({ harnessId, repoRoot: wtPath }: { harnessId: string; repoRoot: string }) => {
        calls.push(harnessId);
        if (harnessId === "opencode") {
          return { ok: false, exitCode: 1, stderr: "rate limit 429" };
        }
        fs.writeFileSync(path.join(wtPath, "src/hello.ts"), "export const greet = () => 'hello forge 9';\n", "utf8");
        return { ok: true, exitCode: 0, stdout: "Zaktualizowano greet()", durationMs: 42 };
      },
    });
    try {
      const enq = daemon.enqueue({
        goal: "Zmień tekst powitania",
        engine: "opencode",
        fallbackEngines: ["qwen_code"],
        repoRoot: repo,
      });
      expect(enq.ok).toBe(true);
      await daemon.waitForIdle();
      const jobs = daemon.listJobs();
      expect(calls).toEqual(["opencode", "qwen_code"]);
      expect(jobs[0].failoverUsed).toBe(true);
      expect(jobs[0].status).toBe("READY_TO_APPLY");
      // Główne repo wciąż ma starą treść przed apply!
      expect(fs.readFileSync(path.join(repo, "src/hello.ts"), "utf8")).toContain("'hi'");

      const applied = daemon.applyJob(jobs[0].id);
      expect(applied.ok).toBe(true);
      expect(fs.readFileSync(path.join(repo, "src/hello.ts"), "utf8")).toContain("'hello forge 9'");
    } finally {
      daemon.shutdown();
    }
  });

  it("nowe/zmienione pliki są zgodne z ES2019 i CSS spełnia Zero-Blur / Zero-Oklab / Zero-CSS4", () => {
    const root = path.resolve(__dirname, "..");
    for (const rel of [
      "src/lib/forgeClient.ts",
      "src/components/forge/MatrixRainHeader.tsx",
      "src/components/ForgeWorkspace.tsx",
    ]) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      expect(src, rel).not.toMatch(/\(\?<[=!]/);
      expect(src, rel).not.toMatch(/\\p\{/);
      expect(src, rel).not.toMatch(/\.replaceAll\(/);
      expect(src, rel).not.toMatch(/\.at\(/);
    }

    const cssDir = path.join(root, "src/styles");
    for (const f of fs.readdirSync(cssDir).filter((x) => x.endsWith(".css"))) {
      const stripped = fs.readFileSync(path.join(cssDir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(stripped, f).not.toMatch(/(?:-webkit-)?backdrop-filter\s*:\s*blur/i);
    }
    const matrixCss = fs.readFileSync(path.join(cssDir, "forgeMatrixFoundry.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(matrixCss).not.toMatch(/:has\(|:where\(/);
    expect(matrixCss).not.toMatch(/\bin\s+oklab\b|\bin\s+oklch\b/i);
  });
});
