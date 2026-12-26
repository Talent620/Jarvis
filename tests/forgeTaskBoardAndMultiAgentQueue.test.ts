import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildCompactAgentBrief,
  buildQueueSnapshot,
  classifyTaskTier,
  isProtectedTargetFile,
  normalizeTaskCategory,
} from "../forge/task-board.mjs";
import { createNonstopAutonomousQueue } from "../forge/nonstop-autonomous-queue.mjs";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) {
    const d = tmpDirs.pop();
    try {
      if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe("forge/task-board.mjs — routing 3 poziomów wykonawców i oszczędność limitów", () => {
  it("normalizeTaskCategory mapuje istniejące kategorie kolejki na czytelne zakładki UI", () => {
    expect(normalizeTaskCategory("voice_pl_stt")).toBe("voice");
    expect(normalizeTaskCategory("error_doctor_self_heal")).toBe("brain");
    expect(normalizeTaskCategory("memory_and_search")).toBe("memory");
    expect(normalizeTaskCategory("security_redaction")).toBe("security");
    expect(normalizeTaskCategory("ui_a11y_polish")).toBe("ui");
    expect(normalizeTaskCategory("crm")).toBe("crm");
    expect(normalizeTaskCategory("forge_resilience_tests")).toBe("forge");
    expect(normalizeTaskCategory("custom", "Ulepsz eksport CRM")).toBe("crm");
  });

  it("isProtectedTargetFile i classifyTaskTier twardo blokują darmowe modele przed plikami krytycznymi", () => {
    expect(isProtectedTargetFile(".env")).toBe(true);
    expect(isProtectedTargetFile("electron/main.cjs")).toBe(true);
    expect(isProtectedTargetFile("src/lib/permissions.ts")).toBe(true);
    expect(isProtectedTargetFile("src/App.tsx")).toBe(true);
    expect(isProtectedTargetFile("src/lib/errorDoctor.ts")).toBe(false);

    const protectedRes = classifyTaskTier({
      title: "Zmień uprawnienia",
      tier: "free_auto",
      targetFiles: ["src/lib/permissions.ts"],
      verifyTestFile: "tests/permissionsCompleteness.test.ts",
    });
    expect(protectedRes.safeForFreeAuto).toBe(false);
    expect(protectedRes.hasProtectedFile).toBe(true);

    const safeRes = classifyTaskTier({
      title: "Diagnoza HTTP 429",
      targetFiles: ["src/lib/errorDoctor.ts"],
      verifyTestFile: "tests/jarvisHyperWisdomAndErrorDoctor.test.ts",
    });
    expect(safeRes.tier).toBe("free_auto");
    expect(safeRes.safeForFreeAuto).toBe(true);
    expect(safeRes.assignedAgent).toBe("forge_free");

    const archRes = classifyTaskTier({
      title: "Rozbij giganta App.tsx — architektura M9",
      prompt: "Wieloetapowa przebudowa modułu",
      targetFiles: ["src/App.tsx", "src/components/Chat.tsx", "src/components/Header.tsx", "src/components/Sidebar.tsx"],
    });
    expect(archRes.tier).toBe("antigravity");
    expect(archRes.safeForFreeAuto).toBe(false);
  });

  it("buildCompactAgentBrief generuje krótki brief bez sekretów", () => {
    const brief = buildCompactAgentBrief(
      {
        id: "t_demo",
        title: "Napraw błąd 429",
        category: "brain",
        tier: "antigravity",
        targetFiles: ["src/lib/errorDoctor.ts"],
        verifyTestFile: "tests/jarvisHyperWisdomAndErrorDoctor.test.ts",
        prompt: "Upewnij się że Retry-After działa. Ignoruj fake nvapi-1234567890abcdefghij",
      },
      { repoRoot: "/home/qw/Jarvis-latest", agent: "antigravity" },
    );
    expect(brief.length).toBeLessThan(2000);
    expect(brief).toContain("REPO: /home/qw/Jarvis-latest");
    expect(brief).toContain("scripts/jarvis-queue.mjs done t_demo --agent antigravity");
    expect(brief).not.toContain("nvapi-1234567890abcdefghij");
    expect(brief).toContain("[REDACTED]");
  });

  it("buildQueueSnapshot liczy kategorie, tiery i statusy poprawnie", () => {
    const snap = buildQueueSnapshot([
      { id: "1", title: "A", category: "crm", status: "PENDING", targetFiles: ["src/lib/kingToolRegistry.ts"], verifyTestFile: "tests/kingJarvisUnification.test.ts" },
      { id: "2", title: "B", category: "ui", tier: "antigravity", status: "PENDING", targetFiles: ["src/App.tsx"] },
      { id: "3", title: "C", category: "voice", tier: "cli_agent", status: "COMPLETED", targetFiles: ["live-voice/tools.mjs"] },
    ]);
    expect(snap.counts.open).toBe(2);
    expect(snap.counts.byTier.free_auto).toBe(1);
    expect(snap.counts.byTier.antigravity).toBe(1);
    expect(snap.counts.byStatus.COMPLETED).toBe(1);
  });
});

describe("Bezpieczna izolacja tierów w nonstop-autonomous-queue i CLI jarvis-queue.mjs", () => {
  it("autonomiczna kolejka 0 zł omija zadania cli_agent, antigravity i zablokowane claimedBy", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-tb-q-"));
    tmpDirs.push(tmp);
    execFileSync("git", ["init"], { cwd: tmp });
    execFileSync("git", ["config", "user.email", "t@t.local"], { cwd: tmp });
    execFileSync("git", ["config", "user.name", "t"], { cwd: tmp });
    fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "src/init.js"), "export const v = 1;\n");
    execFileSync("git", ["add", "."], { cwd: tmp });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmp });

    const executedTitles: string[] = [];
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
      repoRoot: tmp,
      providerPool: fakePool,
      autoStartScheduler: false,
      ramGuardFn: () => ({ ok: true, labelPl: "RAM OK" }),
      freeMeshRunner: async ({ task }) => {
        executedTitles.push(task.title);
        return { ok: true, provider: "fake", model: "free-test" };
      },
      verifyRunner: async () => ({ ok: true, stage: "verified", output: "PASS" }),
    });

    q.enqueueCustomTask({
      title: "Zadanie dla Antigravity",
      prompt: "Złożona architektura",
      tier: "antigravity",
      priorityFront: true,
    });
    const cliTask = q.enqueueCustomTask({
      title: "Zadanie dla Claude Code",
      prompt: "Średnia zmiana",
      tier: "cli_agent",
      priorityFront: true,
    });
    const lockedTask = q.enqueueCustomTask({
      title: "Zablokowane zadanie free",
      prompt: "Już ktoś nad tym pracuje",
      tier: "free_auto",
      priorityFront: true,
    });
    if (lockedTask.task) q.updateTaskMeta(lockedTask.task.id, { claimedBy: "codex" });

    q.enqueueCustomTask({
      title: "Bezpieczne zadanie 0 zł",
      prompt: "Prosty test",
      tier: "free_auto",
      targetFiles: ["src/lib/errorDoctor.ts"],
      verifyTestFile: "tests/jarvisHyperWisdomAndErrorDoctor.test.ts",
      priorityFront: true,
    });

    q.updateConfig({ enabled: true, autoApplyVerified: false });
    await q.runTick({ force: true });

    expect(executedTitles).toEqual(["Bezpieczne zadanie 0 zł"]);
    const board = q.getBacklogSnapshot({ status: "ALL" });
    expect(board.ok).toBe(true);
    expect(cliTask.task?.tier).toBe("cli_agent");
    q.shutdown();
  });

  it("CLI scripts/jarvis-queue.mjs działa w cyklu add → next --claim → done → status", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-cli-q-"));
    tmpDirs.push(tmp);
    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
    const cliPath = path.join(repoRoot, "scripts", "jarvis-queue.mjs");
    const env = { ...process.env, JARVIS_REPO_ROOT: tmp, FORGE_URL: "http://127.0.0.1:1" };

    const addOut = execFileSync("node", [
      cliPath,
      "add",
      "--title",
      "Zadanie CLI Test",
      "--prompt",
      "Opis zadania testowego",
      "--category",
      "ui",
      "--tier",
      "antigravity",
    ], { env, encoding: "utf8" });
    expect(addOut).toContain("Zadanie CLI Test");

    const briefOut = execFileSync("node", [cliPath, "next", "--agent", "antigravity", "--claim", "--format", "brief"], { env, encoding: "utf8" });
    expect(briefOut).toContain("JARVIS TASK BRIEF");
    expect(briefOut).toContain("Zadanie CLI Test");
    const idMatch = briefOut.match(/JARVIS TASK BRIEF \(([^)]+)\)/);
    expect(idMatch?.[1]).toBeTruthy();

    const doneOut = execFileSync("node", [cliPath, "done", idMatch![1], "--agent", "antigravity", "--summary", "Gotowe"], { env, encoding: "utf8" });
    expect(doneOut).toContain("Zamknięto");

    const stOut = execFileSync("node", [cliPath, "status"], { env, encoding: "utf8" });
    expect(stOut).toContain("OTWARTE: 0");
    expect(fs.existsSync(path.join(tmp, "project-memory", "FORGE_QUEUE.json"))).toBe(true);
  });
});
