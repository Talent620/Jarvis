#!/usr/bin/env node
/**
 * Idempotentny importer 10 misji z forge/missions-pack-2026.json przez live API POST /api/projects.
 * - M1–M6: autoEnqueue: true (wg kolejności poziomu)
 * - M7–M10: autoEnqueue: false (najpierw kroki Strażnika; _meta zapisywane w notatniku projektu)
 */

import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = process.env.JARVIS_REPO_ROOT || "/home/qw/Jarvis-latest";
const PACK_PATH = process.env.FORGE_MISSIONS_PACK || path.join(REPO_ROOT, "forge", "missions-pack-2026.json");
const CONN_PATH = process.env.FORGE_CONNECTION_JSON || path.join(REPO_ROOT, ".jarvis-forge", "runtime", "connection.json");

async function api(baseUrl, token, method, pathname, body) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forge-Token": token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${method} ${pathname} -> HTTP ${res.status}: ${json.error || "blad"}`);
  }
  return json;
}

async function main() {
  const conn = JSON.parse(fs.readFileSync(CONN_PATH, "utf8"));
  const baseUrl = conn.url || `http://127.0.0.1:${conn.port || 3220}`;
  const token = String(conn.token || "");
  if (!token) throw new Error("Brak tokenu w connection.json");

  const missions = JSON.parse(fs.readFileSync(PACK_PATH, "utf8"));
  const existingSnap = await api(baseUrl, token, "GET", "/api/projects");
  const existingList = Array.isArray(existingSnap.projects) ? existingSnap.projects : [];
  const existingTitles = new Map(existingList.map((p) => [String(p.title || "").trim(), p]));

  const summary = [];
  for (const m of missions) {
    const title = String(m.title || "").trim();
    if (existingTitles.has(title)) {
      summary.push({ title, action: "skipped_existing", autoEnqueue: Boolean(m.autoEnqueue) });
      continue;
    }
    const created = await api(baseUrl, token, "POST", "/api/projects", {
      title: m.title,
      descriptionPl: m.descriptionPl,
      checklistItems: m.checklistItems,
      targetFiles: m.targetFiles,
      verifyTestFile: m.verifyTestFile,
      autoEnqueue: m.autoEnqueue === true,
    });
    const projectId = created.project?.id || null;
    if (projectId && m._meta) {
      const meta = m._meta;
      const acceptance = Array.isArray(meta.acceptance) ? meta.acceptance.join("; ") : "";
      const guardianChecks = Array.isArray(meta.guardianChecks) ? meta.guardianChecks.join("; ") : "";
      await api(baseUrl, token, "POST", "/api/projects/notebook", {
        projectId,
        whatPl: `Poziom ${meta.level || "?"} · Silnik: ${meta.engine || "Za darmo"} · Szac.: ${meta.estimate || "Brak danych"}`,
        whereFiles: Array.isArray(m.targetFiles) ? m.targetFiles : [],
        howItWorksPl: `Kryteria akceptacji: ${acceptance}`,
        supervisorNotesPl: `Kontrola Strażnika: ${guardianChecks}${meta.dependsOn ? ` | Zależność: ${meta.dependsOn}` : ""}`,
        updatedBy: "supervisor",
      });
    }
    summary.push({ title, action: "created", projectId, autoEnqueue: m.autoEnqueue === true });
  }

  process.stdout.write(JSON.stringify({ ok: true, count: summary.length, summary }, null, 2) + "\n");
}

main().catch((err) => {
  process.stderr.write(`IMPORT_ERROR: ${err.message}\n`);
  process.exit(1);
});
