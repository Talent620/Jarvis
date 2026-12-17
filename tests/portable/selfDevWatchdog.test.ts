import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import { assertSelfDevPathsAllowed, isKernelPathProtected } from "../../portable/selfdev/protectedPaths.mjs";
import { createTokenMiser } from "../../portable/selfdev/tokenMiser.mjs";
import { BREAKER_STATES, createCircuitBreaker } from "../../portable/selfdev/circuitBreaker.mjs";
import { createMissionWorktree, repairMovedWorktrees } from "../../portable/selfdev/worktreeManager.mjs";
import { createMissionControl } from "../../portable/selfdev/missionControl.mjs";
import { createBootWatchdog } from "../../launcher/boot-watchdog.mjs";
import { runLauncher } from "../../launcher/jarvis-launcher.mjs";

const tempDirs: string[] = [];

function mkTmp(prefix = "jarvis-p6-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("JARVIS Omni P6 — Self-Development Engine, Przenośne Worktree i Boot Watchdog", () => {
  it("1. protectedPaths blokuje modyfikację jądra z R2 oraz zezwala tylko przy R0 + ownerApproved", () => {
    expect(isKernelPathProtected("portable/core/vault.mjs")).toBe(true);
    expect(isKernelPathProtected("launcher/boot-watchdog.mjs")).toBe(true);
    expect(isKernelPathProtected("../../etc/shadow")).toBe(true);
    expect(isKernelPathProtected("src/components/WorldBrainWorkspace.tsx")).toBe(false);

    expect(() =>
      assertSelfDevPathsAllowed(["portable/core/vault.mjs"], { ring: "R2_AUTONOMOUS_SAFE", ownerApproved: false }),
    ).toThrow(/KERNEL_PATH_PROTECTED|chronionych/i);

    const ok = assertSelfDevPathsAllowed(["portable/core/vault.mjs"], { ring: "R0_KERNEL_LOCKED", ownerApproved: true });
    expect(ok.ok).toBe(true);
  });

  it("2. TokenMiser kontroluje limit tokenów, limit powtórzeń i wydatek 0 USD", () => {
    const miser = createTokenMiser({ maxTokensPerMission: 1000, maxRetriesPerStep: 1, costLimitUsd: 0 });
    const s1 = miser.recordUsage("m1", { tokens: 600, stepId: "edit", retry: false });
    expect(s1.remainingTokens).toBe(400);

    expect(() => miser.assertWithinBudget("m1", 500)).toThrow(/TOKEN_BUDGET_EXCEEDED|budżetu/i);
    expect(() => miser.recordUsage("m1", { tokens: 10, usd: 0.01 })).toThrow(/wydatku|SPEND/i);

    miser.recordUsage("m1", { tokens: 100, stepId: "lint", retry: true });
    expect(() => miser.recordUsage("m1", { tokens: 100, stepId: "lint", retry: true })).toThrow(/powtórzeń|RETRY/i);

    const win = miser.buildCompactWindow("a\nb\nc\nd\ne\nf\ng", 4, 1);
    expect(win).toBe("3: c\n4: d\n5: e");
  });

  it("3. CircuitBreaker otwiera się po powtarzającej się sygnaturze awarii i wymaga zgody właściciela do resetu", () => {
    const cb = createCircuitBreaker({ maxConsecutiveFailures: 3, maxSameSignature: 2, cooldownMs: 60000 });
    expect(cb.allowAttempt(1000).allowed).toBe(true);

    cb.recordFailure("TS2304 line 42 missing name", 2000);
    expect(cb.status(2000).state).toBe(BREAKER_STATES.CLOSED);

    // Drugi raz ta sama sygnatura (inna liczba linii) otwiera breaker natychmiast
    cb.recordFailure("TS2304 line 88 missing name", 3000);
    expect(cb.status(3000).state).toBe(BREAKER_STATES.OPEN);
    expect(cb.allowAttempt(4000).allowed).toBe(false);

    expect(() => cb.forceReset({ ownerConfirmed: false })).toThrow();
    const afterReset = cb.forceReset({ ownerConfirmed: true });
    expect(afterReset.state).toBe(BREAKER_STATES.CLOSED);
  });

  it("4. worktreeManager naprawia zerwane ścieżki .git po przeniesieniu pendrive'a na inny punkt montowania", () => {
    const oldUsb = mkTmp("usb-mount-a-");
    const newUsb = mkTmp("usb-mount-b-");
    const oldRepo = path.join(oldUsb, "repo");
    const oldWtDir = path.join(oldUsb, "cache", "worktrees");
    fs.mkdirSync(oldRepo, { recursive: true });

    execFileSync("git", ["-C", oldRepo, "init"], { stdio: "ignore" });
    execFileSync("git", ["-C", oldRepo, "config", "user.email", "test@jarvis.local"], { stdio: "ignore" });
    execFileSync("git", ["-C", oldRepo, "config", "user.name", "JARVIS Test"], { stdio: "ignore" });
    fs.writeFileSync(path.join(oldRepo, "README.md"), "base\n", "utf8");
    execFileSync("git", ["-C", oldRepo, "add", "README.md"], { stdio: "ignore" });
    execFileSync("git", ["-C", oldRepo, "commit", "-m", "init"], { stdio: "ignore" });

    const wt = createMissionWorktree({ repoDir: oldRepo, worktreesDir: oldWtDir, missionId: "m-usb" });
    expect(fs.existsSync(path.join(wt.worktreePath, "README.md"))).toBe(true);

    // Symulacja odmontowania pendrive'a i podłączenia pod nową ścieżką newUsb
    fs.cpSync(oldUsb, newUsb, { recursive: true });
    fs.rmSync(oldUsb, { recursive: true, force: true });

    const newRepo = path.join(newUsb, "repo");
    const newWtDir = path.join(newUsb, "cache", "worktrees");
    const newWtPath = path.join(newWtDir, "m-usb");

    const rep = repairMovedWorktrees(newRepo, newWtDir);
    expect(rep.repaired.length).toBe(1);

    const statusOut = execFileSync("git", ["-C", newWtPath, "status", "--short"], { encoding: "utf8" });
    expect(statusOut).toBe("");
  });

  it("5. Boot Watchdog wykrywa pętlę 3 crashów startowych i automatycznie robi rollback do poprzedniego zdrowego wydania", async () => {
    const root = mkTmp("jarvis-wd-");
    initPortableRoot(root);

    const mc = createMissionControl({ root });
    const m1 = mc.createMission({ title: "Wydanie 3.0.0 bazowe", targetPaths: ["src/App.tsx"] });
    mc.advanceMission(m1.id, { stepName: "build", tokensUsed: 200, success: true });
    mc.completeMission(m1.id, { version: "3.0.0", commitSha: "aaaa1111" });

    const wd = createBootWatchdog({ root, maxCrashes: 3 });
    wd.beginBootAttempt();
    wd.markHealthy();

    // Nowa wersja 3.0.1 ma regresję startową
    const m2 = mc.createMission({ title: "Wydanie 3.0.1 wadliwe", targetPaths: ["src/App.tsx"] });
    mc.completeMission(m2.id, { version: "3.0.1", commitSha: "bbbb2222" });

    // 3 kolejne nieudane starty
    wd.beginBootAttempt();
    wd.recordCrash(1);
    wd.beginBootAttempt();
    wd.recordCrash(1);
    wd.beginBootAttempt();
    const third = wd.recordCrash(139);

    expect(third.rollback?.ok).toBe(true);
    expect(third.rollback?.restored?.version).toBe("3.0.0");
    expect(third.releaseState.current?.version).toBe("3.0.0");

    const check = await runLauncher(["--check", "--root", root]);
    expect(check.ok).toBe(true);
    expect(check.releaseState.current.version).toBe("3.0.0");
  });
});
