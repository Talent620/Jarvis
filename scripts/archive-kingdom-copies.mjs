#!/usr/bin/env node
/**
 * ETAP 7 — Planer bezstratnej archiwizacji starych kopii Jarvisa i ~/.config/*jarvis*.
 *
 * TWARDA ZASADA: NIGDY niczego nie kasuje!
 * Domyślnie działa w trybie `--dry-run`. Aby utworzyć archiwum tar.gz + sumę sha256,
 * właściciel musi jawnie podać `--execute --target-dir <katalog>`.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const HOME = os.homedir();
const execute = process.argv.includes("--execute");
const targetIdx = process.argv.indexOf("--target-dir");
const targetDir = targetIdx >= 0 && process.argv[targetIdx + 1] ? process.argv[targetIdx + 1] : null;

const CANDIDATES = [
  path.join(HOME, "JARVIS_7", "JARVIS_7_SCALONY_2026-12-22"),
  path.join(HOME, "JARVIS-GEMINI-LITE"),
  "/mnt/ai_space/JARVIS_CODE_FREE_20261008",
  "/mnt/ai_space/JARVIS_MISSION_20260912/INTEGRATION/JARVIS",
  "/mnt/ai_space/JARVIS_CHAT_TERMINAL_20261003",
  "/mnt/ai_space/JARVIS_UDOO_NEXUS",
  path.join(HOME, ".config", "jarvis-ai-assistant.backup-20261016-073544"),
];

const existing = CANDIDATES.filter((p) => fs.existsSync(p));
const summary = {
  mode: execute ? "execute_archive_only_no_delete" : "dry_run",
  candidateCount: existing.length,
  candidates: existing,
  createdArchives: [],
  deletedCount: 0,
  notePl: "Ten skrypt nigdy nie usuwa plików źródłowych — tworzy wyłącznie archiwum tar.gz + manifest SHA-256 po jawnym --execute --target-dir <ścieżka>.",
};

if (execute) {
  if (!targetDir) {
    process.stderr.write("STOP: Podaj --target-dir <katalog> dla trybu --execute.\n");
    process.exit(1);
  }
  fs.mkdirSync(targetDir, { recursive: true });
  for (const src of existing) {
    const base = path.basename(src).replace(/[^A-Za-z0-9._-]/g, "_");
    const outFile = path.join(targetDir, `${base}.tar.gz`);
    execFileSync("tar", ["-czf", outFile, "-C", path.dirname(src), path.basename(src)], { stdio: "pipe" });
    const buf = fs.readFileSync(outFile);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    fs.writeFileSync(`${outFile}.sha256`, `${sha256}  ${path.basename(outFile)}\n`, "utf8");
    summary.createdArchives.push({ src, archive: outFile, bytes: buf.length, sha256 });
  }
}

process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
