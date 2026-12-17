#!/usr/bin/env node
/**
 * JARVIS Portable Omni-Owner Edition — Zewnętrzny Launcher z Boot Watchdogiem (Etap P6).
 *
 * Tryby:
 *   --check [--root <dir>]   Sprawdza stan watchdog i aktualnego wydania bez odpalania GUI.
 *   --root <dir>             Katalog korzenia przenośnego USB.
 */

import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { detectPortableRoot, initPortableRoot, hasMarker } from "../portable/core/paths.mjs";
import { createBootWatchdog } from "./boot-watchdog.mjs";

export function parseLauncherArgs(argv) {
  const out = { checkOnly: false, root: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check" || a === "--dry-run") out.checkOnly = true;
    else if (a === "--root" && argv[i + 1]) out.root = argv[++i];
  }
  return out;
}

export async function runLauncher(argv = process.argv.slice(2)) {
  const opts = parseLauncherArgs(argv);
  const detected = opts.root ? { root: path.resolve(opts.root) } : detectPortableRoot();
  if (!hasMarker(detected.root)) initPortableRoot(detected.root);

  const wd = createBootWatchdog({ root: detected.root, maxCrashes: 3 });
  if (opts.checkOnly) {
    return { ok: true, mode: "check", ...wd.getStatus() };
  }

  const boot = wd.beginBootAttempt();
  const appDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const electronBin = path.join(appDir, "node_modules", ".bin", "electron");

  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(electronBin, [appDir], {
      stdio: "inherit",
      env: { ...process.env, JARVIS_PORTABLE_ROOT: detected.root },
    });
    child.on("exit", (code) => {
      const ranMs = Date.now() - started;
      if (code === 0 && ranMs >= 4000) {
        resolve({ ok: true, code: 0, healthy: wd.markHealthy(), boot });
      } else {
        resolve({ ok: false, code: code ?? 1, crashed: wd.recordCrash(code ?? 1), boot });
      }
    });
    child.on("error", (err) => {
      resolve({ ok: false, error: err.message, crashed: wd.recordCrash(127), boot });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runLauncher().then((res) => {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (!res.ok) process.exitCode = 1;
  });
}
