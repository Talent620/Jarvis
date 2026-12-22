import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { applySearchReplaceEdits } from "../forge/workspace.mjs";
import {
  createWeakPointsEvolutionEngine,
  verifyEvolutionIdea,
} from "../forge/weak-points-evolution.mjs";
import { createForgeServer } from "../forge/server.mjs";
import { createProviderPool } from "../forge/providers.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function makeTempRepo(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-wp-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@jarvis.local"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "JARVIS WP Test"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  return dir;
}

describe("Forge 16.0 — Słabe punkty, łączenie faktów i bramka pomysłów Forge -> JARVIS", () => {
  it("edit_file zwraca podgląd ±2 linii przy wielokrotnym dopasowaniu search", () => {
    const text = [
      "const a = 1;",
      "const marker = true;",
      "return a;",
      "const b = 2;",
      "const marker = true;",
      "return b;",
    ].join("\n");
    expect(() => applySearchReplaceEdits(text, [{ search: "const marker = true;", replace: "const marker = false;" }]))
      .toThrowError(/Kontekst przy linii 2[\s\S]*return a;[\s\S]*Kontekst przy linii 5[\s\S]*return b;/);
  });

  it("5-punktowa bramka verifyEvolutionIdea przepuszcza atomowe pomysły i odrzuca ryzykowne/zbyt szerokie", () => {
    const okForge = verifyEvolutionIdea({
      repoRoot: REPO_ROOT,
      candidate: {
        titlePl: "Ulepsz komunikat błędu dla pustej nazwy narzędzia",
        prompt: "Dodaj krótką polską wskazówkę i test jednostkowy.",
        targetFiles: ["forge/workspace.mjs"],
        verifyTestFile: "tests/forgeWeakPointsEvolution.test.ts",
      },
      existingTasks: [],
    });
    expect(okForge.verifiedGood).toBe(true);
    expect(okForge.rolloutStage).toBe("STAGE_1_FORGE");
    expect(okForge.score).toBe(100);

    const okJarvis = verifyEvolutionIdea({
      repoRoot: REPO_ROOT,
      candidate: {
        titlePl: "Dodaj nowy synonim pogody w parserze głosowym",
        prompt: "Mała zmiana z testem regresyjnym.",
        targetFiles: ["src/lib/localToolCommands.ts"],
        verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
      },
      existingTasks: [],
    });
    expect(okJarvis.verifiedGood).toBe(true);
    expect(okJarvis.rolloutStage).toBe("STAGE_2_JARVIS");

    const badWide = verifyEvolutionIdea({
      repoRoot: REPO_ROOT,
      candidate: {
        titlePl: "Rozbij cały plik localToolCommands.ts na moduły",
        prompt: "Wyodrębnij wszystkie regex-y do tablicy PATTERNS",
        targetFiles: ["src/lib/localToolCommands.ts"],
        verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
      },
      existingTasks: [],
    });
    expect(badWide.verifiedGood).toBe(false);
    expect(badWide.checks.atomicScope).toBe(false);

    const badProtected = verifyEvolutionIdea({
      repoRoot: REPO_ROOT,
      candidate: {
        titlePl: "Zmień plik chroniony",
        targetFiles: [".env"],
        verifyTestFile: "tests/forgeWeakPointsEvolution.test.ts",
      },
      existingTasks: [],
    });
    expect(badProtected.verifiedGood).toBe(false);
    expect(badProtected.checks.filesSafe).toBe(false);
  });

  it("rejestruje błąd -> automatycznie kolejkuje poprawkę -> po sukcesie zapisuje rozwiązanie i zamyka błąd", () => {
    const repo = makeTempRepo({
      "forge/sample.mjs": "export const ok = 1;\n",
      "tests/forgeSample.test.ts": "import { it, expect } from 'vitest'; it('ok', () => expect(1).toBe(1));\n",
    });
    try {
      const engine = createWeakPointsEvolutionEngine({ repoRoot: repo });
      const enqueued: Array<{ id: string; title: string; category: string; priorityFront: boolean }> = [];
      const enqueueFn = (p: { title: string; category: string; priorityFront: boolean }) => {
        const task = { id: `auto_${enqueued.length + 1}`, title: p.title, category: p.category, priorityFront: p.priorityFront };
        enqueued.push(task);
        return { ok: true, task };
      };

      const failOut = engine.ingestTaskFailure({
        task: {
          id: "t_demo",
          title: "Poprawka walidacji",
          category: "forge_resilience_tests",
          targetFiles: ["forge/sample.mjs"],
          verifyTestFile: "tests/forgeSample.test.ts",
        },
        stage: "vitest",
        errorOutput: "AssertionError: oczekiwano 2",
        enqueueTaskFn: enqueueFn,
        existingTasks: [],
      });
      expect(failOut?.queuedFix).toBeTruthy();
      expect(enqueued.length).toBe(1);
      expect(enqueued[0].priorityFront).toBe(true); // STAGE_1_FORGE!

      engine.ingestTaskSuccess({
        task: {
          id: enqueued[0].id,
          title: enqueued[0].title,
          changedFiles: ["tests/forgeSample.test.ts"],
          verifyTestFile: "tests/forgeSample.test.ts",
        },
        commitSha: "c0ffee1",
        repairUsed: true,
        previousError: "AssertionError: oczekiwano 2",
      });

      const snap = engine.getSnapshot();
      const resolved = snap.detectedErrors.find((e: { linkedTaskId?: string | null }) => e.linkedTaskId === enqueued[0].id);
      expect(resolved?.status).toBe("RESOLVED");
      expect(snap.errorBornSolutions.some((s: { commitSha?: string | null }) => s.commitSha === "c0ffee1")).toBe(true);
      expect(snap.verifiedIdeas.some((i: { status: string }) => i.status === "IMPLEMENTED")).toBe(true);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("obsługuje endpointy HTTP /api/weak-points, /analyze, /propose i /config", async () => {
    const repo = makeTempRepo({
      "forge/mod.mjs": "export const x = 1;\n",
      "tests/forgeMod.test.ts": "import { it, expect } from 'vitest'; it('ok', () => expect(1).toBe(1));\n",
    });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-wp-rt-"));
    const pool = createProviderPool({ env: {}, runtimeKeys: {} });
    const srv = createForgeServer({
      host: "127.0.0.1",
      port: 0,
      defaultRepoRoot: repo,
      runtimeDir,
      providerPool: pool,
    });
    const started = await srv.start();
    const hdr = { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` };
    try {
      const rGet = await fetch(`${started.url}/api/weak-points`, { headers: hdr });
      expect(rGet.status).toBe(200);
      const getJson = await rGet.json();
      expect(getJson.ok).toBe(true);
      expect(getJson.detectedErrors.length).toBeGreaterThanOrEqual(2);
      expect(getJson.errorBornSolutions.length).toBeGreaterThanOrEqual(2);

      const rProp = await fetch(`${started.url}/api/weak-points/propose`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          titlePl: "Dodaj asercję dla wartości zerowej",
          rationalePl: "Chroni moduł przed regresją brzegową.",
          targetFiles: ["forge/mod.mjs"],
          verifyTestFile: "tests/forgeMod.test.ts",
        }),
      });
      expect(rProp.status).toBe(200);
      const propJson = await rProp.json();
      expect(propJson.verification.verifiedGood).toBe(true);
      expect(propJson.idea.rolloutStage).toBe("STAGE_1_FORGE");
      expect(propJson.idea.status).toBe("VERIFIED_QUEUED");

      const rCfg = await fetch(`${started.url}/api/weak-points/config`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ autoEnqueueVerified: false }),
      });
      expect(rCfg.status).toBe(200);
      expect((await rCfg.json()).config.autoEnqueueVerified).toBe(false);

      const rScan = await fetch(`${started.url}/api/weak-points/analyze`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({}),
      });
      expect(rScan.status).toBe(200);
      expect((await rScan.json()).ok).toBe(true);
    } finally {
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
  });
});
