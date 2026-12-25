#!/usr/bin/env node
/**
 * JARVIS 7.0 — Nieśmiertelna Kopia w Chmurze (3 lustra: GitHub Private Vault + Google Drive + USB)
 *
 * Uruchamiany automatycznie po każdym wdrożeniu (`scripts/deploy-jarvis.sh`),
 * po każdym commicie (`.githooks/post-commit` z `--skip-release`) oraz z UI/HUD/Tray.
 *
 * Bezpieczeństwo:
 * - Zero powłoki shell (`execFileSync` z tablicą argumentów).
 * - Twarda bramka `node scripts/secret-scan.mjs --all` PRZED jakimkolwiek wysłaniem.
 * - Pamięć Live Voice eksportowana wyłącznie po redakcji wszystkich wzorców kluczy/haseł.
 * - Pliki robocze w RAM (`/dev/shm/jarvis-runtime/cloud-backup`, fallback `os.tmpdir()`) i sprzątane po wysłaniu.
 *
 * Użycie:
 *   node scripts/cloud-sync.mjs [--reason <nazwa>] [--skip-release] [--include-public] [--json] [--dry-run]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const PRIVATE_REPO_SLUG = "Talent620/JARVIS-PRIVATE";
const PRIVATE_REPO_URL = `https://github.com/${PRIVATE_REPO_SLUG}.git`;
const PRIVATE_REMOTE_NAME = "private-cloud";
const ROLLING_BRANCH = "jarvis7-latest-backup";
const RELEASE_TAG = "jarvis7-cloud-snapshot";
const GDRIVE_REMOTE = "gdrive:JARVIS_IMMORTAL_BACKUP";
const PENDRIVE_REPO_DIR = "/media/qw/JARVIS_MIGRACJA/JARVIS/zrodla/Jarvis";
const PENDRIVE_MIRROR_DIR = "/media/qw/JARVIS_MIGRACJA/JARVIS/zrodla/Jarvis/.jarvis-cloud-mirror";
const STATUS_FILE = path.join(os.homedir(), ".config", "jarvis", "cloud-backup-status.json");

const CLOUD_SECRET_RES = [
  /sk-or-v1-[A-Za-z0-9]{16,}/g,
  /sk-ant-(?:api|sid)[A-Za-z0-9_-]{16,}/g,
  /sk-(?:proj-|svcacct-|admin-)[A-Za-z0-9_-]{16,}/g,
  /sk-[A-Za-z0-9_-]{24,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /ya29\.[0-9A-Za-z_.-]{16,}/g,
  /1\/\/[0-9A-Za-z_-]{16,}/g,
  /(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{30,}/g,
  /gsk_[A-Za-z0-9]{20,}/g,
  /hf_[A-Za-z0-9]{16,}/g,
  /tvly-[A-Za-z0-9_-]{16,}/g,
  /xai-[A-Za-z0-9_-]{16,}/g,
  /nvapi-[A-Za-z0-9_-]{16,}/g,
  /csk-[A-Za-z0-9_-]{16,}/g,
  /mstrl_[A-Za-z0-9_-]{16,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
  /eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}/g,
];

/** Pure: redaguje wszelkie wzorce kluczy API, tokenów i kluczy prywatnych przed zapisem w chmurze. */
export function redactCloudSnapshotText(text) {
  let out = String(text || "");
  for (const re of CLOUD_SECRET_RES) {
    out = out.replace(re, "[REDACTED]");
  }
  return out;
}

/** Pure: buduje krótkie polskie podsumowanie stanu wszystkich luster chmurowych. */
export function summarizeCloudBackupStatus(status) {
  if (!status || typeof status !== "object") {
    return "Brak jeszcze kopii w chmurze.";
  }
  const parts = [];
  const mirrors = status.mirrors || {};
  if (mirrors.githubPrivate?.ok) {
    parts.push("GitHub Private ✓");
  } else if (mirrors.githubPrivate?.attempted) {
    parts.push("GitHub Private ✕");
  }
  if (mirrors.googleDrive?.ok) {
    parts.push("Google Drive ✓");
  } else if (mirrors.googleDrive?.needsAuth) {
    parts.push("Google Drive (wymaga logowania)");
  }
  if (mirrors.pendrive?.ok) {
    parts.push("USB ✓");
  }
  const shortSha = status.shortCommit || (status.commit ? String(status.commit).slice(0, 7) : "?");
  const when = status.updatedAt ? new Date(status.updatedAt).toLocaleString("pl-PL") : "?";
  return `Commit ${shortSha} (${when}) · ${parts.join(" · ") || "brak luster"}`;
}

function runCmd(cmd, args, opts = {}) {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd: opts.cwd || REPO_ROOT,
      encoding: "utf8",
      timeout: opts.timeoutMs || 120_000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout: String(stdout || "").trim(), stderr: "" };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err?.stdout || "").trim(),
      stderr: String(err?.stderr || err?.message || err).trim(),
      code: typeof err?.status === "number" ? err.status : 1,
    };
  }
}

function resolveWorkDir() {
  try {
    if (fs.existsSync("/dev/shm") && fs.statSync("/dev/shm").isDirectory()) {
      return path.join("/dev/shm", "jarvis-runtime", "cloud-backup");
    }
  } catch {
    /* fallback */
  }
  return path.join(os.tmpdir(), "jarvis-cloud-backup");
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return { sha256: hash.digest("hex"), bytes: buf.length };
}

function writeStatusAtomic(statusObj) {
  fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true, mode: 0o700 });
  const tmpPath = `${STATUS_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(statusObj, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, STATUS_FILE);
}

async function exportRedactedLiveMemory(outFile) {
  const dbPath = path.join(os.homedir(), ".config", "jarvis-ai-assistant", "jarvis-live", "memory.sqlite");
  let items = [];
  let source = "none";
  if (fs.existsSync(dbPath)) {
    try {
      const memMod = await import(path.join(REPO_ROOT, "live-voice", "memory.mjs"));
      if (typeof memMod.createLiveMemoryStore === "function") {
        const ms = memMod.createLiveMemoryStore({ dbPath });
        const rawItems = ms.listMemories({ limit: 500 });
        if (Array.isArray(rawItems)) {
          items = rawItems.map((it) => ({
            id: it.id,
            category: it.category,
            key: redactCloudSnapshotText(it.key || ""),
            content: redactCloudSnapshotText(it.content || ""),
            importance: it.importance,
            status: it.status,
            updated_at: it.updated_at,
          }));
          source = "live_voice_sqlite";
        }
        ms.close?.();
      }
    } catch {
      source = "live_voice_sqlite_error";
    }
  }
  const payload = {
    schema: 1,
    exportedAt: new Date().toISOString(),
    source,
    count: items.length,
    redacted: true,
    items,
  };
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  return { count: items.length, source };
}

function ensurePrivateRemote() {
  const getUrl = runCmd("git", ["remote", "get-url", PRIVATE_REMOTE_NAME]);
  if (!getUrl.ok) {
    runCmd("git", ["remote", "add", PRIVATE_REMOTE_NAME, PRIVATE_REPO_URL]);
  } else if (getUrl.stdout !== PRIVATE_REPO_URL) {
    runCmd("git", ["remote", "set-url", PRIVATE_REMOTE_NAME, PRIVATE_REPO_URL]);
  }
}

function parseArgs(argv) {
  const out = {
    reason: "manual",
    skipRelease: false,
    includePublic: false,
    json: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--skip-release") out.skipRelease = true;
    else if (a === "--include-public") out.includePublic = true;
    else if (a === "--json") out.json = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--reason" && argv[i + 1]) {
      out.reason = String(argv[++i]).slice(0, 64);
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const workDir = resolveWorkDir();

  // A) Bramka bezpieczeństwa — zero kluczy w chmurze
  const scan = runCmd("node", ["scripts/secret-scan.mjs", "--all"], { timeoutMs: 60_000 });
  if (!scan.ok) {
    const failObj = {
      ok: false,
      error: "secret_scan_failed",
      detail: (scan.stderr || scan.stdout).slice(0, 400),
      updatedAt: new Date().toISOString(),
    };
    if (args.json) console.log(JSON.stringify(failObj));
    else console.error("❌ Kopia w chmurze zatrzymana — wykryto potencjalny sekret:\n" + failObj.detail);
    process.exit(1);
  }

  const branchRes = runCmd("git", ["branch", "--show-current"]);
  const branch = branchRes.stdout || "HEAD";
  const commitRes = runCmd("git", ["rev-parse", "HEAD"]);
  const commit = commitRes.stdout;
  const shortCommit = commit.slice(0, 7);
  const nowIso = new Date().toISOString();

  // B) Pakiet odtworzeniowy w RAM
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });

  const bundlePath = path.join(workDir, "JARVIS_7_LATEST.bundle");
  const memPath = path.join(workDir, "jarvis-memory-redacted.json");
  const manifestPath = path.join(workDir, "JARVIS_CLOUD_MANIFEST.json");

  let bundleInfo = { sha256: "", bytes: 0 };
  let memInfo = { count: 0, source: "skipped" };

  try {
    const bundleRes = runCmd("git", ["bundle", "create", bundlePath, "HEAD"], { timeoutMs: 120_000 });
    if (!bundleRes.ok) {
      throw new Error(`git bundle create nie powiódł się: ${bundleRes.stderr || bundleRes.stdout}`);
    }
    bundleInfo = sha256File(bundlePath);
    memInfo = await exportRedactedLiveMemory(memPath);

    const manifest = {
      schema: 1,
      project: "JARVIS 7.0",
      commit,
      shortCommit,
      branch,
      timestamp: nowIso,
      reason: args.reason,
      bundleFile: "JARVIS_7_LATEST.bundle",
      bundleSha256: bundleInfo.sha256,
      bundleBytes: bundleInfo.bytes,
      memoryFile: "jarvis-memory-redacted.json",
      memoryCount: memInfo.count,
      memorySource: memInfo.source,
      restoreHint: "git clone JARVIS_7_LATEST.bundle Jarvis-latest && cd Jarvis-latest && npm ci && npm run build",
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });

    const mirrors = {
      githubPrivate: { attempted: false, ok: false, repo: PRIVATE_REPO_SLUG, branch, rollingBranch: ROLLING_BRANCH, releaseTag: RELEASE_TAG, releaseUrl: null, error: null },
      googleDrive: { attempted: false, ok: false, target: GDRIVE_REMOTE, needsAuth: false, hint: null, error: null },
      pendrive: { attempted: false, ok: false, target: PENDRIVE_MIRROR_DIR, error: null },
      githubPublic: { attempted: false, ok: false, error: null },
    };

    if (!args.dryRun) {
      // C) Lustro 1: Prywatne GitHub (Talent620/JARVIS-PRIVATE)
      mirrors.githubPrivate.attempted = true;
      ensurePrivateRemote();
      const isShallow = runCmd("git", ["rev-parse", "--is-shallow-repository"]).stdout === "true";
      let pushOk = false;
      if (!isShallow) {
        const pushBranch = branch !== "HEAD"
          ? runCmd("git", ["push", "--no-thin", PRIVATE_REMOTE_NAME, `HEAD:refs/heads/${branch}`], { timeoutMs: 180_000 })
          : { ok: true };
        const pushRolling = runCmd("git", ["push", "--no-thin", "--force", PRIVATE_REMOTE_NAME, `HEAD:refs/heads/${ROLLING_BRANCH}`], { timeoutMs: 180_000 });
        pushOk = Boolean(pushBranch.ok && pushRolling.ok);
        if (!pushOk) {
          mirrors.githubPrivate.branchPushWarning = (pushRolling.stderr || pushBranch.stderr || "push_failed").slice(0, 200);
        }
      } else {
        mirrors.githubPrivate.branchPushWarning = "shallow_repo_using_release_bundle";
      }
      mirrors.githubPrivate.branchPushed = pushOk;

      let releaseTarget = ROLLING_BRANCH;
      if (!pushOk) {
        const viewRepo = runCmd("gh", ["repo", "view", PRIVATE_REPO_SLUG, "--json", "defaultBranchRef", "-q", ".defaultBranchRef.name"], { timeoutMs: 20_000 });
        if (viewRepo.ok && viewRepo.stdout) {
          releaseTarget = viewRepo.stdout.trim();
        } else {
          releaseTarget = "feature/ui-redesign";
        }
      }

      if (!args.skipRelease) {
        const checkRel = runCmd("gh", ["release", "view", RELEASE_TAG, "-R", PRIVATE_REPO_SLUG, "--json", "url"], { timeoutMs: 30_000 });
        const notes = [
          "Automatyczna nieśmiertelna kopia JARVIS 7.0",
          "",
          `- Ostatnia aktualizacja: ${nowIso}`,
          `- Commit: \`${shortCommit}\` (\`${branch}\`)`,
          `- Powód: \`${args.reason}\``,
          `- Bundle SHA-256: \`${bundleInfo.sha256}\``,
          `- Rozmiar paczki: ${(bundleInfo.bytes / (1024 * 1024)).toFixed(1)} MB`,
          `- Odtworzenie na dowolnym PC: \`git clone JARVIS_7_LATEST.bundle Jarvis-latest && cd Jarvis-latest && npm ci && npm run build\``,
        ].join("\n");
        if (!checkRel.ok) {
          runCmd("gh", [
            "release", "create", RELEASE_TAG,
            "-R", PRIVATE_REPO_SLUG,
            "--target", releaseTarget,
            "--title", "JARVIS 7.0 — Nieśmiertelna Kopia Chmurowa",
            "--notes", notes,
          ], { timeoutMs: 45_000 });
        } else {
          runCmd("gh", [
            "release", "edit", RELEASE_TAG,
            "-R", PRIVATE_REPO_SLUG,
            "--notes", notes,
          ], { timeoutMs: 30_000 });
        }
        const uploadRes = runCmd("gh", [
          "release", "upload", RELEASE_TAG,
          bundlePath, manifestPath, memPath,
          "-R", PRIVATE_REPO_SLUG,
          "--clobber",
        ], { timeoutMs: 300_000 });
        if (uploadRes.ok) {
          mirrors.githubPrivate.releaseUrl = `https://github.com/${PRIVATE_REPO_SLUG}/releases/tag/${RELEASE_TAG}`;
          mirrors.githubPrivate.ok = true;
        } else {
          mirrors.githubPrivate.releaseError = (uploadRes.stderr || uploadRes.stdout).slice(0, 240);
          mirrors.githubPrivate.error = mirrors.githubPrivate.releaseError;
          mirrors.githubPrivate.ok = pushOk;
        }
      } else {
        mirrors.githubPrivate.ok = pushOk;
        if (pushOk) {
          mirrors.githubPrivate.releaseUrl = `https://github.com/${PRIVATE_REPO_SLUG}/releases/tag/${RELEASE_TAG}`;
        }
      }

      // D) Lustro 2: Google Drive przez rclone (jeśli skonfigurowany i zalogowany)
      const hasRclone = runCmd("which", ["rclone"]).ok;
      if (hasRclone) {
        mirrors.googleDrive.attempted = true;
        const probe = runCmd("rclone", ["lsd", "gdrive:"], { timeoutMs: 10_000 });
        if (probe.ok) {
          runCmd("rclone", ["mkdir", GDRIVE_REMOTE], { timeoutMs: 15_000 });
          const up1 = runCmd("rclone", ["copyto", bundlePath, `${GDRIVE_REMOTE}/JARVIS_7_LATEST.bundle`], { timeoutMs: 240_000 });
          const up2 = runCmd("rclone", ["copyto", manifestPath, `${GDRIVE_REMOTE}/JARVIS_CLOUD_MANIFEST.json`], { timeoutMs: 30_000 });
          const up3 = runCmd("rclone", ["copyto", memPath, `${GDRIVE_REMOTE}/jarvis-memory-redacted.json`], { timeoutMs: 30_000 });
          if (up1.ok && up2.ok && up3.ok) {
            mirrors.googleDrive.ok = true;
          } else {
            mirrors.googleDrive.error = (up1.stderr || up2.stderr || up3.stderr || "rclone_copy_failed").slice(0, 240);
          }
        } else {
          mirrors.googleDrive.needsAuth = true;
          mirrors.googleDrive.hint = "bash ~/Jarvis-latest/scripts/connect-google-drive-backup.sh";
          mirrors.googleDrive.error = "rclone_needs_oauth";
        }
      }

      // E) Lustro 3: Pendrive USB (jeśli zamontowany)
      if (fs.existsSync(PENDRIVE_REPO_DIR)) {
        mirrors.pendrive.attempted = true;
        try {
          if (branch !== "HEAD") {
            runCmd("git", ["push", "pendrive", `HEAD:refs/heads/${branch}`], { timeoutMs: 60_000 });
          }
          fs.mkdirSync(PENDRIVE_MIRROR_DIR, { recursive: true });
          fs.copyFileSync(bundlePath, path.join(PENDRIVE_MIRROR_DIR, "JARVIS_7_LATEST.bundle"));
          fs.copyFileSync(manifestPath, path.join(PENDRIVE_MIRROR_DIR, "JARVIS_CLOUD_MANIFEST.json"));
          fs.copyFileSync(memPath, path.join(PENDRIVE_MIRROR_DIR, "jarvis-memory-redacted.json"));
          mirrors.pendrive.ok = true;
        } catch (err) {
          mirrors.pendrive.error = String(err?.message || err).slice(0, 200);
        }
      }

      // F) Opcjonalne wypchnięcie na publiczny origin (tylko gdy jawnie poproszono)
      if (args.includePublic && branch !== "HEAD") {
        mirrors.githubPublic.attempted = true;
        const pub = runCmd("git", ["push", "origin", `HEAD:refs/heads/${branch}`], { timeoutMs: 120_000 });
        mirrors.githubPublic.ok = pub.ok;
        if (!pub.ok) mirrors.githubPublic.error = (pub.stderr || pub.stdout).slice(0, 200);
      }
    }

    const cloudOk = args.dryRun || mirrors.githubPrivate.ok || mirrors.googleDrive.ok;
    const status = {
      ok: cloudOk,
      dryRun: args.dryRun,
      reason: args.reason,
      updatedAt: nowIso,
      commit,
      shortCommit,
      branch,
      bundleSha256: bundleInfo.sha256,
      bundleBytes: bundleInfo.bytes,
      memoryCount: memInfo.count,
      mirrors,
    };
    status.summary = summarizeCloudBackupStatus(status);

    if (!args.dryRun) {
      writeStatusAtomic(status);
    }

    if (args.json) {
      console.log(JSON.stringify(status));
    } else {
      console.log(`${cloudOk ? "☁" : "❌"} JARVIS Cloud Sync: ${status.summary}`);
      if (mirrors.githubPrivate.releaseUrl) {
        console.log(`   🔒 GitHub Private Release: ${mirrors.githubPrivate.releaseUrl}`);
      }
      if (mirrors.googleDrive.needsAuth) {
        console.log(`   ℹ️ Google Drive nie jest jeszcze zalogowany — uruchom raz: ${mirrors.googleDrive.hint}`);
      }
    }
    process.exit(cloudOk ? 0 : 1);
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isEntry) {
  main().catch((err) => {
    console.error("Cloud sync error:", err?.message || err);
    process.exit(1);
  });
}
