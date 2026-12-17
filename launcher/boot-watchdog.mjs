/**
 * JARVIS Portable Omni-Owner Edition — Zewnętrzny Boot Watchdog (Etap P6).
 *
 * Działa na zewnątrz procesu Electron. Śledzi próby uruchomienia w `<root>/releases/boot-state.json`.
 * Jeżeli aplikacja zaliczy `maxCrashes` kolejnych awarii (domyślnie 3) przed sygnałem `markHealthy()`,
 * automatycznie przywraca poprzednie zdrowe wydanie przez `rollbackToPrevious()`.
 */

import fs from "node:fs";
import path from "node:path";
import { atomicWriteFileSync } from "../portable/core/paths.mjs";
import { createReleaseRegistry } from "../portable/selfdev/releases.mjs";

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { consecutiveCrashes: 0, inFlightBoot: false, lastRollbackAt: null, events: [] };
  }
}

export function createBootWatchdog({ root, maxCrashes = 3 } = {}) {
  if (!root) throw new Error("BootWatchdog wymaga ścieżki `root`.");
  const releases = createReleaseRegistry(root);
  const stateFile = path.join(releases.dir, "boot-state.json");

  function saveState(s) {
    fs.mkdirSync(releases.dir, { recursive: true });
    atomicWriteFileSync(stateFile, JSON.stringify(s, null, 2));
  }

  /** Wywoływane przed startem Electrona. Zlicza niedomknięte starty (crashe) i wykonuje rollback przy >= maxCrashes. */
  function beginBootAttempt() {
    const state = readState(stateFile);
    if (state.inFlightBoot) {
      state.consecutiveCrashes += 1;
    }

    let rollback = null;
    if (state.consecutiveCrashes >= maxCrashes) {
      rollback = releases.rollbackToPrevious({
        reason: `boot_crash_loop_${state.consecutiveCrashes}_failures`,
      });
      state.events.push({
        ts: new Date().toISOString(),
        kind: rollback.ok ? "AUTO_ROLLBACK_DONE" : "AUTO_ROLLBACK_FAILED",
        consecutiveCrashes: state.consecutiveCrashes,
      });
      if (rollback.ok) {
        state.consecutiveCrashes = 0;
        state.lastRollbackAt = new Date().toISOString();
      }
    }

    state.inFlightBoot = true;
    state.lastBootStartAt = new Date().toISOString();
    saveState(state);
    return { state, rollback, releaseState: releases.getState() };
  }

  /** Jawne zaraportowanie awarii konkretnej próby uruchomienia (np. niezerowy kod wyjścia przed ready). */
  function recordCrash(exitCode = 1) {
    const state = readState(stateFile);
    state.inFlightBoot = false;
    state.consecutiveCrashes += 1;
    state.events.push({
      ts: new Date().toISOString(),
      kind: "BOOT_CRASH",
      exitCode,
      consecutiveCrashes: state.consecutiveCrashes,
    });

    let rollback = null;
    if (state.consecutiveCrashes >= maxCrashes) {
      rollback = releases.rollbackToPrevious({
        reason: `boot_crash_loop_${state.consecutiveCrashes}_failures`,
      });
      state.events.push({
        ts: new Date().toISOString(),
        kind: rollback.ok ? "AUTO_ROLLBACK_DONE" : "AUTO_ROLLBACK_FAILED",
        consecutiveCrashes: state.consecutiveCrashes,
      });
      if (rollback.ok) {
        state.consecutiveCrashes = 0;
        state.lastRollbackAt = new Date().toISOString();
      }
    }
    saveState(state);
    return { state, rollback, releaseState: releases.getState() };
  }

  /** Wywoływane gdy JARVIS osiągnie stabilny stan gotowości (`healthy`). */
  function markHealthy() {
    const state = readState(stateFile);
    state.inFlightBoot = false;
    state.consecutiveCrashes = 0;
    state.lastHealthyAt = new Date().toISOString();
    saveState(state);
    const release = releases.markBootHealthy();
    return { state, release };
  }

  function getStatus() {
    return {
      bootState: readState(stateFile),
      releaseState: releases.getState(),
      maxCrashes,
    };
  }

  return { beginBootAttempt, recordCrash, markHealthy, getStatus, releases };
}
