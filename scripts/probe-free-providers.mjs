#!/usr/bin/env node
/**
 * JARVIS CLI — Sprawdza i aktywuje wszystkie darmowe klucze API (0.00 PLN)
 * zapisane w ~/.config/jarvis/.env lub zmiennych środowiskowych oraz zapisuje stan w free_quota_ledger.
 */
import path from "node:path";
import { detectPortableRoot, initPortableRoot, hasMarker } from "../portable/core/paths.mjs";
import { closeAllDbs, openSerializedDb, toAsyncDb } from "../portable/core/sqliteQueue.mjs";
import { createQuotaLedger } from "../portable/brain/quotaLedger.mjs";

const detected = detectPortableRoot({ startDir: process.cwd() });
if (!hasMarker(detected.root)) initPortableRoot(detected.root);
const db = toAsyncDb(openSerializedDb(path.join(detected.root, "profile", "world-brain.sqlite"), { fsType: "ext4" }));

try {
  const ledger = createQuotaLedger(db);
  await ledger.init();
  const res = await ledger.probeFreeProviders();
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
} finally {
  await closeAllDbs();
}
