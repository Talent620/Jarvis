/**
 * JARVIS Omni-Owner v3.2 — Safe Live-Patch & Izolowany Git Worktree (Faza 2).
 *
 * - Tworzy izolowany `git worktree` pod `<repoDir>/.jarvis/worktrees/live-<id>`.
 * - Tworzy symlink do głównego `<repoDir>/node_modules`.
 * - Kolejkuje weryfikację kompilacji do maksymalnie 1 workera naraz (ochrona 8 GB RAM).
 * - Twardo odrzuca błędny kod TS (`exitCode !== 0`) przed głównym drzewem.
 * - Rozróżnia płynny Hot-Swap (`src/**`) od zmian wymagających Watchdoga (`electron/**`, `portable/**`, `launcher/**`, `*.py`).
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { assertSelfDevPathsAllowed } from "../selfdev/protectedPaths.mjs";

let compileChain = Promise.resolve();

/** Kolejka 1 równoległego workera kompilacji dla ochrony RAM (8 GB DDR3). */
function withCompileMutex(fn) {
  const next = compileChain.then(fn, fn);
  compileChain = next.catch(() => {});
  return next;
}

function runGit(repoDir, args) {
  return execFileSync("git", ["-C", repoDir, ...args], {
    encoding: "utf8",
    timeout: 20000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function classifyPatchDelivery(changedFiles = []) {
  const needsRestart = changedFiles.some((f) => {
    const clean = String(f || "").replace(/\\/g, "/");
    return (
      clean.startsWith("electron/") ||
      clean.startsWith("portable/") ||
      clean.startsWith("launcher/") ||
      clean.endsWith(".py")
    );
  });
  return needsRestart ? "READY_TO_APPLY" : "HOT_SWAP_READY";
}

export function applyTextSearchReplace(originalContent, searchText, replaceText) {
  const src = String(originalContent || "").replace(/\r\n/g, "\n");
  const first = src.indexOf(searchText);
  if (first < 0) {
    return { ok: false, code: "SEARCH_BLOCK_NOT_FOUND", content: originalContent };
  }
  const second = src.indexOf(searchText, first + searchText.length);
  if (second >= 0) {
    return { ok: false, code: "AMBIGUOUS_SEARCH_BLOCK", content: originalContent };
  }
  return {
    ok: true,
    content: src.slice(0, first) + replaceText + src.slice(first + searchText.length),
  };
}

export function createLivePatchManager({ repoDir, root, flightRecorder } = {}) {
  const absRepo = path.resolve(repoDir || process.cwd());
  const worktreesBase = path.join(absRepo, ".jarvis", "worktrees");
  const buildInfoFile = path.join(path.resolve(root || path.join(absRepo, ".jarvis")), "cache", "livepatch.tsbuildinfo");

  async function testPatchInWorktree({
    patchId,
    files = [],
    ring = "R2_AUTONOMOUS_SAFE",
    ownerApproved = false,
    verifyCommand,
    traceId = `live-${Date.now()}`,
  }) {
    const relPaths = files.map((f) => String(f.path || "").replace(/\\/g, "/"));
    assertSelfDevPathsAllowed(relPaths, { ring, ownerApproved });

    const id = String(patchId || Date.now()).replace(/[^a-zA-Z0-9_-]+/g, "-");
    const wtName = `live-${id}`;
    const wtDir = path.join(worktreesBase, wtName);
    const branch = `live-patch/${wtName}`;

    fs.mkdirSync(worktreesBase, { recursive: true });
    runGit(absRepo, ["worktree", "add", "-b", branch, wtDir, "HEAD"]);

    // Dowiązanie symboliczne do głównego node_modules (zero ponownej instalacji)
    const mainNodeModules = path.join(absRepo, "node_modules");
    const wtNodeModules = path.join(wtDir, "node_modules");
    let symlinkCreated = false;
    if (fs.existsSync(mainNodeModules) && !fs.existsSync(wtNodeModules)) {
      fs.symlinkSync(mainNodeModules, wtNodeModules, process.platform === "win32" ? "junction" : "dir");
      symlinkCreated = true;
    }

    // Zastosuj zmiany w izolowanym worktree
    for (const f of files) {
      const target = path.join(wtDir, String(f.path));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (typeof f.search === "string" && typeof f.replace === "string") {
        const cur = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
        const applied = applyTextSearchReplace(cur, f.search, f.replace);
        if (!applied.ok) {
          throw Object.assign(new Error(`Nie udało się dopasować SEARCH w ${f.path} (${applied.code})`), { code: applied.code });
        }
        fs.writeFileSync(target, applied.content, "utf8");
      } else if (typeof f.content === "string") {
        fs.writeFileSync(target, f.content, "utf8");
      }
    }

    const diff = runGit(wtDir, ["diff"]);
    const t0 = Date.now();
    const compileResult = await withCompileMutex(async () => {
      if (typeof verifyCommand === "function") {
        return verifyCommand(wtDir);
      }
      fs.mkdirSync(path.dirname(buildInfoFile), { recursive: true });
      const tscBin = path.join(absRepo, "node_modules", ".bin", "tsc");
      const hasTsc = fs.existsSync(tscBin);
      if (!hasTsc) {
        return { exitCode: 1, stdout: "", stderr: "Brak lokalnego ./node_modules/.bin/tsc" };
      }
      const res = spawnSync(
        tscBin,
        ["--noEmit", "--incremental", "--tsBuildInfoFile", buildInfoFile],
        {
          cwd: wtDir,
          encoding: "utf8",
          timeout: 120000,
        },
      );
      return {
        exitCode: res.status ?? 1,
        stdout: res.stdout || "",
        stderr: `${res.stderr || ""}\n${res.stdout || ""}`.trim(),
      };
    });
    const durationMs = Date.now() - t0;

    if (flightRecorder) {
      flightRecorder.recordExecution({
        traceId,
        step: "worktree_typecheck",
        gitDiff: diff,
        exitCode: compileResult.exitCode,
        stderr: compileResult.stderr || "",
        verificationArtifact: { wtDir, symlinkCreated, deliveryMode: compileResult.exitCode === 0 ? classifyPatchDelivery(relPaths) : "REJECTED" },
        durationMs,
      });
    }

    if (compileResult.exitCode !== 0) {
      return {
        ok: false,
        appliedToMain: false,
        status: "REJECTED_BY_TYPECHECK",
        exitCode: compileResult.exitCode,
        stderr: compileResult.stderr,
        worktreePath: wtDir,
        branch,
        symlinkCreated,
        traceId,
      };
    }

    const deliveryMode = classifyPatchDelivery(relPaths);
    return {
      ok: true,
      appliedToMain: false,
      status: deliveryMode,
      exitCode: 0,
      diff,
      files: relPaths,
      worktreePath: wtDir,
      branch,
      symlinkCreated,
      traceId,
    };
  }

  /** Zastosowanie zweryfikowanego patcha z worktree na główne drzewo z kopią rollbacku. */
  function applyVerifiedWorktree(worktreePath, relFiles = []) {
    const backups = [];
    try {
      for (const rel of relFiles) {
        const srcFile = path.join(worktreePath, rel);
        const dstFile = path.join(absRepo, rel);
        backups.push({
          rel,
          existed: fs.existsSync(dstFile),
          content: fs.existsSync(dstFile) ? fs.readFileSync(dstFile) : null,
        });
        fs.mkdirSync(path.dirname(dstFile), { recursive: true });
        fs.copyFileSync(srcFile, dstFile);
      }
      return { ok: true, delivery: classifyPatchDelivery(relFiles), filesApplied: relFiles.slice(), backups };
    } catch (err) {
      for (const b of backups.reverse()) {
        const dst = path.join(absRepo, b.rel);
        if (b.existed && b.content) fs.writeFileSync(dst, b.content);
        else if (!b.existed && fs.existsSync(dst)) fs.unlinkSync(dst);
      }
      return { ok: false, error: err?.message || String(err) };
    }
  }

  function cleanupWorktree(worktreePath, branch) {
    try {
      runGit(absRepo, ["worktree", "remove", "--force", worktreePath]);
    } catch {
      fs.rmSync(worktreePath, { recursive: true, force: true });
    }
    if (branch) {
      try {
        runGit(absRepo, ["branch", "-D", branch]);
      } catch {
        /* ignoruj */
      }
    }
    return { ok: true };
  }

  return { testPatchInWorktree, applyVerifiedWorktree, cleanupWorktree, worktreesBase };
}
