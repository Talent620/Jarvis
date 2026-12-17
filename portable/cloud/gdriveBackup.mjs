/**
 * JARVIS Portable Omni-Owner Edition — Google Drive Cloud Backup Module (Etap P9).
 *
 * Przygotowuje i lokalnie weryfikuje 4-częściową paczkę ratunkową:
 *   1. repo.bundle (pełne repozytorium Git zweryfikowane `git bundle verify`)
 *   2. profile.jvault (zaszyfrowana kapsuła profilu zweryfikowana `verifyCapsuleRestore`)
 *   3. RESTORE_INSTRUCTIONS_PL.md (polska instrukcja odtworzenia krok po kroku)
 *   4. SHA256SUMS.txt (sumy SHA-256 pierwszych 3 plików zgodne z `sha256sum -c`)
 *
 * Hasło kapsuły NIGDY nie jest zapisywane do żadnego pliku paczki.
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { exportCapsule, verifyCapsuleRestore } from "../core/jvault.mjs";

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function listCandidateFiles(dir, exts) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

/** Weryfikuje sumy SHA-256 zapisane w `SHA256SUMS.txt` wewnątrz katalogu `outDir`. */
export function verifyStagedChecksums(outDir) {
  const sumsPath = path.join(outDir, "SHA256SUMS.txt");
  if (!fs.existsSync(sumsPath)) {
    return { ok: false, error: "Brak pliku SHA256SUMS.txt", checked: [] };
  }
  const lines = fs
    .readFileSync(sumsPath, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const checked = [];
  for (const line of lines) {
    const m = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!m) return { ok: false, error: `Niepoprawny wiersz sumy: ${line}`, checked };
    const expected = m[1].toLowerCase();
    const fname = m[2].trim();
    const fpath = path.join(outDir, fname);
    if (!fs.existsSync(fpath)) return { ok: false, error: `Brak pliku ${fname}`, checked };
    const actual = sha256File(fpath);
    const match = actual === expected;
    checked.push({ name: fname, expected, actual, match });
    if (!match) return { ok: false, error: `Niezgodność SHA-256 dla ${fname}`, checked };
  }
  return { ok: checked.length >= 3, checked };
}

/** Buduje i lokalnie weryfikuje 4-częściową paczkę backupową do wysłania na Google Drive. */
export async function stageCloudBackupBundle({
  repoDir,
  portableRoot,
  outDir,
  capsulePassword,
  label = "v3.0",
  kdf,
} = {}) {
  const pass = String(capsulePassword || "");
  if (pass.length < 10) {
    const err = new Error("Hasło kapsuły .jvault musi mieć co najmniej 10 znaków.");
    err.code = "WEAK_CAPSULE_PASSWORD";
    throw err;
  }

  const absRepo = path.resolve(repoDir);
  const absRoot = path.resolve(portableRoot);
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });

  const commitSha = execFileSync("git", ["-C", absRepo, "rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 10000,
  }).trim();

  // 1. repo.bundle + verify
  const bundlePath = path.join(absOut, "repo.bundle");
  execFileSync("git", ["-C", absRepo, "bundle", "create", bundlePath, "--all"], {
    timeout: 60000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  execFileSync("git", ["-C", absRepo, "bundle", "verify", bundlePath], {
    timeout: 30000,
    stdio: ["ignore", "pipe", "pipe"],
  });

  // 2. profile.jvault + verifyCapsuleRestore
  const profileDir = path.join(absRoot, "profile");
  const vaultDir = path.join(absRoot, "vault");
  const dbFiles = listCandidateFiles(profileDir, [".sqlite"]);
  const extraFiles = [
    ...listCandidateFiles(vaultDir, [".jvs"]),
    ...listCandidateFiles(path.join(profileDir, "prefs"), [".json"]),
  ];
  const markerFile = path.join(absRoot, ".jarvis-portable-root");
  if (fs.existsSync(markerFile)) extraFiles.push(markerFile);

  const capsulePath = path.join(absOut, "profile.jvault");
  await exportCapsule({
    root: absRoot,
    dbFiles,
    extraFiles,
    password: pass,
    outPath: capsulePath,
    kdf,
  });
  const capCheck = await verifyCapsuleRestore({ capsulePath, password: pass });
  if (!capCheck.ok) {
    const err = new Error("Weryfikacja świeżo utworzonej kapsuły .jvault nie powiodła się.");
    err.code = "CAPSULE_VERIFY_FAILED";
    throw err;
  }

  // 3. RESTORE_INSTRUCTIONS_PL.md (zero hasła w treści!)
  const restoreDocPath = path.join(absOut, "RESTORE_INSTRUCTIONS_PL.md");
  const docContent = [
    `# Instrukcja Odtworzenia JARVIS Omni-Owner (${label})`,
    "",
    `- **Wersja / Etykieta:** ${label}`,
    `- **Commit HEAD:** \`${commitSha}\``,
    `- **Data utworzenia:** ${new Date().toISOString()}`,
    "",
    "## 1. Weryfikacja integralności paczki (SHA-256)",
    "```bash",
    "sha256sum -c SHA256SUMS.txt",
    "```",
    "",
    "## 2. Odtworzenie repozytorium Git z `repo.bundle`",
    "```bash",
    "git bundle verify repo.bundle",
    "git clone repo.bundle jarvis-restored",
    "cd jarvis-restored && npm install",
    "```",
    "",
    "## 3. Odszyfrowanie kapsuły profilu (`profile.jvault`)",
    "Hasło kapsuły nie jest przechowywane w chmurze — podaj je wyłącznie lokalnie:",
    "```bash",
    "node -e 'import(\"./portable/core/jvault.mjs\").then(m => m.restoreCapsule({ capsulePath: \"../profile.jvault\", password: process.env.CAPSULE_PASS, targetDir: \"./restored-profile\" }))'",
    "```",
    "",
  ].join("\n");
  fs.writeFileSync(restoreDocPath, docContent, { encoding: "utf8", mode: 0o600 });

  // 4. SHA256SUMS.txt dla pierwszych 3 plików
  const partNames = ["repo.bundle", "profile.jvault", "RESTORE_INSTRUCTIONS_PL.md"];
  const sumLines = [];
  const fileEntries = [];
  for (const name of partNames) {
    const p = path.join(absOut, name);
    const hex = sha256File(p);
    const stat = fs.statSync(p);
    sumLines.push(`${hex}  ${name}`);
    fileEntries.push({ name, path: p, size: stat.size, sha256: hex });
  }
  const sumsPath = path.join(absOut, "SHA256SUMS.txt");
  fs.writeFileSync(sumsPath, `${sumLines.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
  const sumsStat = fs.statSync(sumsPath);
  fileEntries.push({ name: "SHA256SUMS.txt", path: sumsPath, size: sumsStat.size, sha256: sha256File(sumsPath) });

  const sumCheck = verifyStagedChecksums(absOut);
  if (!sumCheck.ok) {
    const err = new Error(`Weryfikacja SHA256SUMS.txt nie powiodła się: ${sumCheck.error}`);
    err.code = "CHECKSUM_VERIFY_FAILED";
    throw err;
  }

  return {
    ok: true,
    outDir: absOut,
    label,
    commitSha,
    files: fileEntries,
    verified: {
      gitBundle: true,
      jvaultCapsule: true,
      capsuleEntryCount: capCheck.entries,
      checksums: true,
    },
  };
}
