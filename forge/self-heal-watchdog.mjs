/**
 * JARVIS FORGE 13.0 — Autonomiczny Watchdog Samonaprawy, Szybkie Binarki Lokalne i Wehikuł Czasu Git.
 *
 * Zapewnia:
 * 1. `healRepoAndWorktrees(repoRoot)` — wykrywa i usuwa martwy `.git/index.lock` (>60 s bez żywego `git`),
 *    wykonuje `git worktree prune` oraz sprząta osierocone katalogi `nsq-*`.
 * 2. `resolveFastLocalBin(repoRoot, binName)` — uruchamia lokalne `node_modules/.bin/<bin>` zamiast
 *    wolnego `npx` (~2 s oszczędności na każdym uruchomieniu ESLint/Vitest!).
 * 3. `checkBaselineTestHealth(worktreePath, verifyTestFile, runCmdFn)` — cache'owane sprawdzenie, czy
 *    test bazowy przechodzi na czystym `HEAD`, żeby kolejka sama naprawiła zepsuty test zamiast mielić 20 tur.
 * 4. `inspectRecentForgeCommits(repoRoot, limit)` — dane dla pionierskiego panelu „Rentgen Zmian & Wehikuł Czasu”.
 * 5. `safeRevertForgeCommit(repoRoot, commitSha)` — bezpieczny revert 1-klik wyłącznie dla `chore(forge-24x7):`.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { redactDeep, sanitizeChildEnv } from "./security.mjs";

const PROTECTED_FILES = new Set([
  "android/app/capacitor.build.gradle",
  "android/capacitor.settings.gradle",
  "package-lock.json",
  "electron-builder.json",
]);

function isProtectedCommitPath(relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!norm) return true;
  if (PROTECTED_FILES.has(norm)) return true;
  if (/(^|\/)\.env($|\.)/i.test(norm)) return true;
  if (/\.(?:jvs|jvault|keystore|jks|sqlite|db|apk)$/i.test(norm)) return true;
  return false;
}

function isGitProcessRunning() {
  try {
    const out = execFileSync("ps", ["-eo", "comm="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    });
    return out.split(/\r?\n/).some((line) => line.trim() === "git");
  } catch {
    return false;
  }
}

/**
 * Autonomiczna samonaprawa repozytorium: martwy `.git/index.lock` oraz osierocone worktree `nsq-*`.
 */
export function healRepoAndWorktrees(repoRoot, { activeWorktreePaths = new Set(), maxLockAgeMs = 60_000 } = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const healedActions = [];
  const env = sanitizeChildEnv(process.env);

  // 1. Sprawdź martwy `.git/index.lock`
  const lockPath = path.join(root, ".git", "index.lock");
  try {
    if (fs.existsSync(lockPath)) {
      const stat = fs.statSync(lockPath);
      const ageMs = Date.now() - stat.mtimeMs;
      if (ageMs >= maxLockAgeMs && !isGitProcessRunning()) {
        fs.unlinkSync(lockPath);
        healedActions.push(`Usunięto osieroconą blokadę .git/index.lock (wiek: ${Math.round(ageMs / 1000)} s).`);
      }
    }
  } catch { /* ignore */ }

  // 2. Posprzątaj nieużywane worktree `nsq-*` (z zachowaniem aktywnych!)
  const wtBase = path.join(root, ".jarvis-forge", "worktrees");
  try {
    if (fs.existsSync(wtBase)) {
      for (const name of fs.readdirSync(wtBase)) {
        if (!name.startsWith("nsq-")) continue;
        const abs = path.join(wtBase, name);
        if (activeWorktreePaths.has(abs)) continue;
        try {
          const stat = fs.statSync(abs);
          // Usuwaj tylko katalogi starsze niż 2 minuty, żeby nie naruszać świeżo startującego kroku
          if (Date.now() - stat.mtimeMs < 120_000) continue;
          const nm = path.join(abs, "node_modules");
          try {
            if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm);
          } catch { /* ignore */ }
          try {
            execFileSync("git", ["worktree", "remove", "--force", abs], {
              cwd: root,
              env,
              stdio: ["ignore", "ignore", "ignore"],
              timeout: 8000,
            });
          } catch { /* fallback rm */ }
          fs.rmSync(abs, { recursive: true, force: true });
          healedActions.push(`Usunięto osierocone worktree: ${name}`);
        } catch { /* ignore single entry */ }
      }
    }
  } catch { /* ignore */ }

  // 3. `git worktree prune`
  try {
    execFileSync("git", ["worktree", "prune"], {
      cwd: root,
      env,
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 8000,
    });
  } catch { /* ignore */ }

  return {
    ok: true,
    healedActions,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Zwraca najszybszą dostępną lokalną binarkę (`node_modules/.bin/<name>`) bez narzutu `npx`.
 */
export function resolveFastLocalBin(repoRoot, binName) {
  const safeName = String(binName || "").replace(/[^A-Za-z0-9._-]/g, "");
  if (!safeName) return { cmd: "npx", prefixArgs: ["--no-install"] };
  const root = path.resolve(repoRoot || process.cwd());
  const candidates = [
    path.join(root, "node_modules", ".bin", safeName),
    path.resolve(root, "..", "Jarvis", "node_modules", ".bin", safeName),
    path.resolve(root, "..", "..", "..", "node_modules", ".bin", safeName),
  ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand)) {
        fs.accessSync(cand, fs.constants.X_OK);
        return { cmd: cand, prefixArgs: [] };
      }
    } catch { /* try next */ }
  }
  return { cmd: "npx", prefixArgs: ["--no-install", safeName] };
}

const baselineCache = new Map(); // `${baseHead}|${verifyTestFile}` -> { baselineOk, output }

/**
 * Sprawdza jednorazowo na dany `HEAD SHA`, czy plik testowy przechodzi na czystym drzewie roboczym.
 */
export async function checkBaselineTestHealth({ repoRoot, worktreePath, baseHead, verifyTestFile, runCmdFn }) {
  if (!verifyTestFile || !worktreePath || !fs.existsSync(path.join(worktreePath, verifyTestFile))) {
    return { baselineOk: true, cached: true, output: "" };
  }
  const cacheKey = `${baseHead || "HEAD"}|${verifyTestFile}`;
  if (baselineCache.has(cacheKey)) {
    return { ...baselineCache.get(cacheKey), cached: true };
  }
  const bin = resolveFastLocalBin(repoRoot || worktreePath, "vitest");
  const args = [...bin.prefixArgs, "run", "--maxWorkers=1", verifyTestFile];
  const res = await runCmdFn(bin.cmd, args, worktreePath, 60_000);
  const entry = { baselineOk: Boolean(res?.ok), output: String(res?.output || "").slice(0, 1400) };
  if (baselineCache.size > 80) baselineCache.clear();
  baselineCache.set(cacheKey, entry);
  return { ...entry, cached: false };
}

/**
 * Pobiera ostatnie commity z podsumowaniem plików (+/-), skróconym diffem i flagą `canSafeRevert`.
 * Używane przez pionierski panel „Rentgen Zmian (Blast-Radius X-Ray) & Wehikuł Czasu Git”.
 */
export function inspectRecentForgeCommits(repoRoot, limit = 8) {
  const root = path.resolve(repoRoot || process.cwd());
  const env = sanitizeChildEnv(process.env);
  const maxN = Math.max(1, Math.min(20, Number(limit) || 8));
  try {
    const logRaw = execFileSync("git", ["log", `-n`, String(maxN), "--pretty=format:%h|%H|%s|%cr"], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    }).trim();
    if (!logRaw) return [];

    const commits = [];
    for (const line of logRaw.split(/\r?\n/)) {
      const parts = line.split("|");
      if (parts.length < 4) continue;
      const [shortSha, fullSha, subject, relTime] = parts;
      if (!/^[0-9a-f]{7,40}$/i.test(fullSha || "")) continue;

      let numstatRaw = "";
      try {
        numstatRaw = execFileSync("git", ["show", "--numstat", "--format=", fullSha], {
          cwd: root,
          env,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 8000,
        }).trim();
      } catch { /* ignore */ }

      const files = [];
      let totalAdded = 0;
      let totalDeleted = 0;
      let touchesProtected = false;
      for (const ns of numstatRaw ? numstatRaw.split(/\r?\n/) : []) {
        const cols = ns.split("\t");
        if (cols.length < 3) continue;
        const added = Number(cols[0]) || 0;
        const deleted = Number(cols[1]) || 0;
        const filePath = cols.slice(2).join("\t").trim();
        if (!filePath) continue;
        if (isProtectedCommitPath(filePath)) touchesProtected = true;
        totalAdded += added;
        totalDeleted += deleted;
        files.push({
          path: filePath,
          added,
          deleted,
          isTest: /(?:^|\/)tests\/|\.test\.(?:ts|tsx|js|mjs)$/i.test(filePath),
        });
      }

      let diffPatch = "";
      try {
        diffPatch = execFileSync("git", ["show", "--format=", "--patch", "-U2", fullSha], {
          cwd: root,
          env,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 8000,
        }).slice(0, 5600);
      } catch { /* ignore */ }

      const isAutonomous = String(subject || "").startsWith("chore(forge-24x7):");
      commits.push({
        shortSha,
        fullSha,
        subject: String(redactDeep(subject).value || ""),
        relTime,
        isAutonomous,
        canSafeRevert: isAutonomous && !touchesProtected,
        totalAdded,
        totalDeleted,
        filesCount: files.length,
        files: files.slice(0, 12),
        diffPatch: String(redactDeep(diffPatch).value || ""),
      });
    }
    return commits;
  } catch {
    return [];
  }
}

/**
 * Bezpieczne cofnięcie 1-klik wyłącznie autonomicznego commita `chore(forge-24x7):`.
 */
export function safeRevertForgeCommit(repoRoot, commitSha) {
  const root = path.resolve(repoRoot || process.cwd());
  const sha = String(commitSha || "").trim();
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
    return { ok: false, error: "Nieprawidłowy format identyfikatora commit SHA." };
  }
  const env = sanitizeChildEnv(process.env);
  try {
    const subject = execFileSync("git", ["show", "-s", "--format=%s", sha], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
    if (!subject.startsWith("chore(forge-24x7):")) {
      return { ok: false, error: "Ze względów bezpieczeństwa cofnąć 1 kliknięciem można wyłącznie commity autonomiczne chore(forge-24x7):." };
    }
    const nameOnly = execFileSync("git", ["show", "--name-only", "--format=", sha], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
    const touched = nameOnly ? nameOnly.split(/\r?\n/).filter(Boolean) : [];
    const protectedHit = touched.find(isProtectedCommitPath);
    if (protectedHit) {
      return { ok: false, error: `Commit dotyka pliku chronionego (${protectedHit}) — odmowa automatycznego cofnięcia.` };
    }
    execFileSync("git", ["revert", "--no-edit", sha], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20_000,
    });
    const newHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    }).trim();
    return { ok: true, revertedSha: sha, newHeadSha: newHead, subject };
  } catch (e) {
    try {
      execFileSync("git", ["revert", "--abort"], {
        cwd: root,
        env,
        stdio: ["ignore", "ignore", "ignore"],
        timeout: 8000,
      });
    } catch { /* ignore */ }
    return { ok: false, error: `Konflikt lub błąd przy cofaniu commita: ${e instanceof Error ? e.message : String(e)}` };
  }
}
