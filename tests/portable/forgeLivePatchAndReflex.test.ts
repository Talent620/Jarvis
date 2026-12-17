import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import { closeAllDbs, openSerializedDb, toAsyncDb } from "../../portable/core/sqliteQueue.mjs";
import { createWorldGraph } from "../../portable/brain/worldGraph.mjs";
import { createExperienceMemory } from "../../portable/brain/experienceMemory.mjs";
import { createFlightRecorder } from "../../portable/forge/flightRecorder.mjs";
import { createBacklogStore } from "../../portable/forge/backlogStore.mjs";
import { createLivePatchManager } from "../../portable/forge/livePatch.mjs";
import { createBootWatchdog } from "../../launcher/boot-watchdog.mjs";
import { parseLocalToolCommand } from "../../src/lib/localToolCommands";
import {
  pushContextErrorLine,
  resetContextSnapshotForTests,
  setContextSnapshotMeta,
} from "../../src/lib/contextSnapshotBuffer";

const tmpDirs: string[] = [];

function mkTmp(prefix = "jarvis-faza2-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  resetContextSnapshotForTests();
  await closeAllDbs();
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("FAZA 2 — Flight Recorder JSONL, Komenda /fix & Safe Live-Patch Worktree", () => {
  it("1. komenda /fix i 'zapisz do poprawy' w Instant Reflex parsują się < 50 ms ze snapshotem 25 błędów", () => {
    setContextSnapshotMeta({ activeView: "forge", gitBranch: "feat/jarvis-omni-owner-v3", commitSha: "abc1234" });
    for (let i = 1; i <= 30; i++) {
      pushContextErrorLine(`IPC error #${i}: ECONNREFUSED`);
    }

    const t0 = performance.now();
    const cmd1 = parseLocalToolCommand("/fix Napraw błąd eksportu kapsuły");
    const cmd2 = parseLocalToolCommand("zapisz do poprawy: Przycisk Hot-Swap nie odświeża");
    const cmd3 = parseLocalToolCommand("zapisz w do poprawy Pasek pulsu ucina etykietę");
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(50);
    expect(cmd1?.name).toBe("forge_capture_fix");
    expect(cmd2?.name).toBe("forge_capture_fix");
    expect(cmd3?.name).toBe("forge_capture_fix");

    if (cmd1 && cmd1.name === "forge_capture_fix") {
      expect(cmd1.input.description).toBe("Napraw błąd eksportu kapsuły");
      expect(cmd1.input.snapshot.activeView).toBe("forge");
      expect(cmd1.input.snapshot.recentErrors).toHaveLength(25);
      expect(cmd1.input.snapshot.recentErrors[24]).toContain("#30");
    }
  });

  it("2. BacklogStore zapisuje w SQLite + experienceMemory + worldGraph oraz eksportuje FORGE_BACKLOG.md", async () => {
    const root = mkTmp();
    initPortableRoot(root);
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "wb-f2.sqlite"), { fsType: "ext4" }));
    const graph = createWorldGraph(db);
    const scars = createExperienceMemory(db);
    await graph.init();
    await scars.init();

    const backlog = createBacklogStore({ db, graph, scars, exportDir: root });
    await backlog.init();

    const added = await backlog.addFixItem({
      title: "Usprawnić kaskadę 413",
      description: "Gdy kontekst przekracza okno Groq, przełącz na Gemini Flash",
      snapshot: { activeView: "forge", gitBranch: "main", commitSha: "deadbee", recentErrors: ["HTTP 413 Payload Too Large"] },
      traceId: "tr-fix-1",
    });

    expect(added.id).toBeGreaterThanOrEqual(1);
    expect(added.scarId).toBeGreaterThanOrEqual(1);
    expect(added.graphEntityId).toContain("forge_fix_");

    const upd = await backlog.updateStatus(added.id, "VERIFIED", { traceId: "tr-fix-1" });
    expect(upd.ok).toBe(true);

    const md = fs.readFileSync(path.join(root, "FORGE_BACKLOG.md"), "utf8");
    expect(md).toContain("[VERIFIED]");
    expect(md).toContain("Usprawnić kaskadę 413");
    expect(md).toContain("HTTP 413 Payload Too Large");

    const facts = await graph.currentFacts(added.graphEntityId);
    expect(facts.find((f: { predicate: string; value: string }) => f.predicate === "backlog_status")?.value).toBe("VERIFIED");
  });

  it("3. Flight Recorder JSONL wiąże warstwy po traceId, filtruje szum node_modules i rotuje pliki", () => {
    const root = mkTmp();
    const rec = createFlightRecorder(root, { maxBytes: 220 });

    rec.recordRouting({
      traceId: "tr-900",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      privacyTier: "ZERO_RETENTION_API",
      limitState: "EXACT",
      ttftMs: 185,
    });
    rec.recordExecution({
      traceId: "tr-900",
      step: "tsc",
      exitCode: 1,
      stderr: "src/App.tsx(12,3): error TS2304\n    at /home/u/repo/node_modules/vitest/dist/run.js:42",
    });
    // Zapisz drugi większy wpis aby wymusić rotację routing.jsonl -> routing.jsonl.1
    rec.recordRouting({
      traceId: "tr-901",
      provider: "gemini",
      model: "gemini-2.5-flash",
      switchReason: "429_FALLBACK_WITH_REALLY_LONG_DETAIL_TO_TRIGGER_ROTATION_LIMIT",
    });

    expect(fs.existsSync(`${rec.routingFile}.1`)).toBe(true);
    const trace = rec.queryByTraceId("tr-900");
    expect(trace.routing).toHaveLength(1);
    expect(trace.execution).toHaveLength(1);
    expect(trace.execution[0].stderr).not.toContain("node_modules");
    expect(trace.execution[0].stderr).toContain("TS2304");
  });

  it("4. Safe Live-Patch tworzy izolowane worktree z symlinkiem node_modules i twardo blokuje błędny kod TS przed głównym drzewem", async () => {
    const root = mkTmp("jarvis-lp-root-");
    const repo = path.join(root, "repo");
    fs.mkdirSync(repo, { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.mkdirSync(path.join(repo, "node_modules", "fake"), { recursive: true });
    fs.writeFileSync(path.join(repo, "node_modules", "fake", "index.js"), "module.exports = 1;\n", "utf8");
    fs.writeFileSync(path.join(repo, "src", "demo.ts"), "export const val: number = 1;\n", "utf8");

    execFileSync("git", ["-C", repo, "init"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "config", "user.email", "test@jarvis.local"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "config", "user.name", "JARVIS"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "add", "src/demo.ts"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "commit", "-m", "base"], { stdio: "ignore" });

    const rec = createFlightRecorder(root);
    const mgr = createLivePatchManager({ repoDir: repo, root, flightRecorder: rec });

    // A) Celowo błędny kod TS (np. syntax / type error) -> verifyCommand zwraca exitCode=2 -> zablokowane!
    const bad = await mgr.testPatchInWorktree({
      patchId: "bad-ts",
      traceId: "tr-bad",
      files: [{ path: "src/demo.ts", content: "export const val: number = 'NOT_A_NUMBER';\n" }],
      verifyCommand: (wtDir: string) => {
        const txt = fs.readFileSync(path.join(wtDir, "src", "demo.ts"), "utf8");
        const isValid = txt.includes("= 1") || txt.includes("= 42");
        return isValid
          ? { exitCode: 0, stdout: "", stderr: "" }
          : { exitCode: 2, stdout: "", stderr: "src/demo.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'." };
      },
    });
    expect(bad.ok).toBe(false);
    expect(bad.appliedToMain).toBe(false);
    expect(bad.status).toBe("REJECTED_BY_TYPECHECK");
    expect(bad.symlinkCreated).toBe(true);
    expect(fs.lstatSync(path.join(bad.worktreePath, "node_modules")).isSymbolicLink()).toBe(true);
    // Główne drzewo NIETKNIĘTE!
    expect(fs.readFileSync(path.join(repo, "src", "demo.ts"), "utf8")).toBe("export const val: number = 1;\n");
    mgr.cleanupWorktree(bad.worktreePath, bad.branch);

    // B) Poprawna zmiana w src/ -> HOT_SWAP_READY + zmiana w electron/ -> READY_TO_APPLY
    const goodUi = await mgr.testPatchInWorktree({
      patchId: "good-ui",
      traceId: "tr-good",
      files: [{ path: "src/demo.ts", search: "val: number = 1;", replace: "val: number = 42;" }],
      verifyCommand: () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
    });
    expect(goodUi.ok).toBe(true);
    expect(goodUi.status).toBe("HOT_SWAP_READY");
    const appRes = mgr.applyVerifiedWorktree(goodUi.worktreePath, goodUi.files);
    expect(appRes.ok).toBe(true);
    expect(fs.readFileSync(path.join(repo, "src", "demo.ts"), "utf8")).toBe("export const val: number = 42;\n");
    mgr.cleanupWorktree(goodUi.worktreePath, goodUi.branch);

    // C) Etapowy timeout watchdoga i stash przy brudnym drzewie
    const wdRoot = mkTmp("jarvis-wd2-");
    initPortableRoot(wdRoot);
    const wd = createBootWatchdog({ root: wdRoot, maxCrashes: 2 });
    const sig = wd.notifyBooting({ stage: "preload_init", timeoutMs: 22000, now: 1000 });
    expect(sig.deadlineMs).toBe(23000);
    expect(wd.isBootTimedOut(15000)).toBe(false);
    expect(wd.isBootTimedOut(25000)).toBe(true);

    fs.writeFileSync(path.join(repo, "untracked.txt"), "dirty\n", "utf8");
    const rb = wd.rollbackRepoWithStash({ repoDir: repo });
    expect(rb.stashed).toBe(true);
    expect(fs.existsSync(path.join(repo, "untracked.txt"))).toBe(false);
  });
});
