/**
 * JARVIS Portable Omni-Owner Edition — Portable Git Worktree Manager (Etap P6).
 *
 * Zarządza izolowanymi `git worktree` dla misji Self-Dev oraz naprawia rozbite ścieżki
 * wskaźników `.git` po przeniesieniu pendrive'a USB pod inny punkt montowania.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

function git(repoDir, args) {
  return execFileSync("git", ["-C", repoDir, ...args], {
    encoding: "utf8",
    timeout: 15000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Tworzy izolowane worktree dla misji na nowej gałęzi od wskazanego commita/gałęzi. */
export function createMissionWorktree({ repoDir, worktreesDir, missionId, baseRef = "HEAD" }) {
  const safeId = String(missionId || "mission").replace(/[^a-zA-Z0-9._-]+/g, "-");
  const branch = `selfdev/${safeId}`;
  const worktreePath = path.resolve(worktreesDir, safeId);
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  git(repoDir, ["worktree", "add", "-b", branch, worktreePath, baseRef]);
  return { missionId: safeId, branch, worktreePath };
}

/**
 * Naprawia przeniesione `git worktree` po zmianie katalogu / punktu montowania pendrive'a.
 * Sprawdza każdy katalog w `worktreesDir`, w razie zerwanego pliku `.git` aktualizuje go
 * na rzeczywisty `<repoDir>/.git/worktrees/<name>` i uruchamia `git worktree repair`.
 */
export function repairMovedWorktrees(repoDir, worktreesDir) {
  const absRepo = path.resolve(repoDir);
  const absWorktrees = path.resolve(worktreesDir);
  if (!fs.existsSync(absWorktrees)) {
    return { repaired: [], totalChecked: 0 };
  }
  const entries = fs.readdirSync(absWorktrees, { withFileTypes: true }).filter((d) => d.isDirectory());
  const repaired = [];
  const repairTargets = [];

  for (const entry of entries) {
    const wtPath = path.join(absWorktrees, entry.name);
    const dotGit = path.join(wtPath, ".git");
    if (!fs.existsSync(dotGit)) continue;
    const raw = fs.readFileSync(dotGit, "utf8").trim();
    const expectedGitDir = path.join(absRepo, ".git", "worktrees", entry.name);
    if (raw.startsWith("gitdir:")) {
      const currentTarget = raw.slice("gitdir:".length).trim();
      if (!fs.existsSync(currentTarget) && fs.existsSync(expectedGitDir)) {
        fs.writeFileSync(dotGit, `gitdir: ${expectedGitDir}\n`, "utf8");
        const gitdirBack = path.join(expectedGitDir, "gitdir");
        fs.writeFileSync(gitdirBack, `${dotGit}\n`, "utf8");
        repaired.push({ name: entry.name, worktreePath: wtPath, targetGitDir: expectedGitDir });
      }
      repairTargets.push(wtPath);
    }
  }

  if (repairTargets.length > 0) {
    try {
      git(absRepo, ["worktree", "repair", ...repairTargets]);
    } catch {
      // Jeśli sam gitdir nie był jeszcze spięty przed ręczną poprawką, spróbujemy bez argumentów:
      git(absRepo, ["worktree", "repair"]);
    }
  }

  return { repaired, totalChecked: entries.length };
}

export function listManagedWorktrees(repoDir) {
  const out = git(repoDir, ["worktree", "list", "--porcelain"]);
  const blocks = out.split(/\n\s*\n/).filter(Boolean);
  return blocks.map((b) => {
    const rec = {};
    for (const line of b.split("\n")) {
      const sp = line.indexOf(" ");
      if (sp > 0) rec[line.slice(0, sp)] = line.slice(sp + 1);
      else rec[line] = true;
    }
    return rec;
  });
}

export function removeMissionWorktree(repoDir, worktreePath) {
  git(repoDir, ["worktree", "remove", "--force", path.resolve(worktreePath)]);
  return { ok: true, removed: path.resolve(worktreePath) };
}
