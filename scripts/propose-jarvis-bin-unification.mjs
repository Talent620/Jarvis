#!/usr/bin/env node
/**
 * ETAP 1 — Bezpieczna propozycja rozwiązania kolizji nazw `~/.local/bin/jarvis` (OpenJarvis vs Jarvis-latest).
 * Domyślnie WYŁĄCZNIE odczyt i wypisanie komend — nic nie zmienia bez jawnej flagi `--apply-approved`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const BIN_DIR = path.join(HOME, ".local", "bin");
const JARVIS_START = path.join(BIN_DIR, "jarvis-start");
const JARVIS_BIN = path.join(BIN_DIR, "jarvis");
const OPENJARVIS_BIN = path.join(BIN_DIR, "openjarvis");

const applyApproved = process.argv.includes("--apply-approved");

const jarvisStartExists = fs.existsSync(JARVIS_START);
let jarvisTarget = null;
try {
  if (fs.existsSync(JARVIS_BIN)) {
    const st = fs.lstatSync(JARVIS_BIN);
    jarvisTarget = st.isSymbolicLink() ? fs.readlinkSync(JARVIS_BIN) : "regular-file";
  }
} catch {
  jarvisTarget = null;
}

const hasCollision = Boolean(jarvisTarget && jarvisTarget.includes("openjarvis"));

const plan = {
  jarvisStartExists,
  jarvisBin: JARVIS_BIN,
  jarvisBinTarget: jarvisTarget,
  hasCollision,
  proposedCommands: hasCollision
    ? [
      `mv "${JARVIS_BIN}" "${OPENJARVIS_BIN}"`,
      `ln -s "${JARVIS_START}" "${JARVIS_BIN}"`,
    ]
    : [],
  notePl: hasCollision
    ? "Wykryto kolizję: `jarvis` uruchamia OpenJarvis zamiast Jarvis-latest. Nic nie zmieniono — powyższe komendy zachowują oba programy bez kasowania."
    : "Brak kolizji nazw — `~/.local/bin/jarvis-start` jest jedynym aktywnym launcherem Jarvis-latest.",
};

if (applyApproved && hasCollision) {
  if (fs.existsSync(OPENJARVIS_BIN)) {
    process.stderr.write(`STOP: ${OPENJARVIS_BIN} już istnieje — nie nadpisuję.\n`);
    process.exit(1);
  }
  fs.renameSync(JARVIS_BIN, OPENJARVIS_BIN);
  fs.symlinkSync(JARVIS_START, JARVIS_BIN);
  plan.applied = true;
} else {
  plan.applied = false;
}

process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
