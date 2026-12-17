/**
 * JARVIS Omni-Owner v3.2 — Jedno Źródło Prawdy Backlogu Forge (Faza 2).
 *
 * Przechowuje zgłoszenia `do poprawy` / `/fix` w tabeli SQLite `forge_backlog`,
 * automatycznie powiązane z:
 *  - `experienceMemory.mjs` (Pamięć Blizn),
 *  - `worldGraph.mjs` (encja zadania i statusy `TODO`, `IN_WORKTREE`, `READY_TO_APPLY`, `VERIFIED`),
 *  - jednokierunkowym eksportem do pliku `FORGE_BACKLOG.md`.
 */

import path from "node:path";
import { atomicWriteFileSync } from "../core/paths.mjs";

export const BACKLOG_STATUSES = Object.freeze(["TODO", "IN_WORKTREE", "READY_TO_APPLY", "VERIFIED"]);

export function createBacklogStore({ db, graph, scars, exportDir } = {}) {
  async function init() {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS forge_backlog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'TODO',
        scar_id INTEGER,
        graph_entity_id TEXT,
        snapshot_json TEXT NOT NULL DEFAULT '{}',
        worktree_id TEXT,
        trace_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_forge_backlog_status ON forge_backlog(status, id DESC);
    `);
  }

  async function listItems({ status, limit = 100 } = {}) {
    const rows = status
      ? await db.all("SELECT * FROM forge_backlog WHERE status = ? ORDER BY id DESC LIMIT ?", status, limit)
      : await db.all("SELECT * FROM forge_backlog ORDER BY id DESC LIMIT ?", limit);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      scarId: r.scar_id,
      graphEntityId: r.graph_entity_id,
      snapshot: JSON.parse(r.snapshot_json || "{}"),
      worktreeId: r.worktree_id,
      traceId: r.trace_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async function exportMarkdown(targetDir = exportDir) {
    if (!targetDir) return null;
    const items = await listItems({ limit: 500 });
    const lines = [
      "# JARVIS FORGE BACKLOG (eksport jednokierunkowy z SQLite)",
      "",
      `> Ostatnia aktualizacja: ${new Date().toISOString()} · Pozycji: ${items.length}`,
      "",
    ];
    for (const item of items) {
      const snap = item.snapshot || {};
      const ctxInfo = [
        snap.activeView ? `widok: \`${snap.activeView}\`` : "",
        snap.gitBranch ? `gałąź: \`${snap.gitBranch}\`` : "",
        snap.commitSha ? `commit: \`${String(snap.commitSha).slice(0, 7)}\`` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      lines.push(`- **[${item.status}] #${item.id}** — ${item.title}`);
      if (ctxInfo) lines.push(`  - Kontekst: ${ctxInfo}`);
      if (item.scarId || item.graphEntityId) {
        lines.push(`  - Powiązania: Blizna #${item.scarId ?? "—"} · Graf \`${item.graphEntityId ?? "—"}\``);
      }
      if (Array.isArray(snap.recentErrors) && snap.recentErrors.length > 0) {
        lines.push(`  - Ostatni błąd: \`${String(snap.recentErrors[snap.recentErrors.length - 1]).slice(0, 140)}\``);
      }
    }
    const outPath = path.join(path.resolve(targetDir), "FORGE_BACKLOG.md");
    atomicWriteFileSync(outPath, `${lines.join("\n")}\n`, { mode: 0o644 });
    return outPath;
  }

  async function addFixItem({ title, description, snapshot = {}, traceId = null, targetExportDir = exportDir } = {}) {
    const cleanDesc = String(description || title || "").trim();
    const cleanTitle = String(title || cleanDesc.slice(0, 100)).trim();
    const now = new Date().toISOString();

    let scarId = null;
    if (scars && typeof scars.recordScar === "function") {
      const errSnippet = Array.isArray(snapshot.recentErrors) && snapshot.recentErrors.length > 0
        ? ` | ${snapshot.recentErrors[snapshot.recentErrors.length - 1]}`
        : "";
      const sRes = await scars.recordScar({
        symptom: `FORGE_FIX: ${cleanTitle}${errSnippet}`,
        environment: { activeView: snapshot.activeView || "unknown", branch: snapshot.gitBranch || "unknown" },
        rootCause: cleanDesc,
        fixProcedure: "Oczekuje na izolowany patch w Git Worktree.",
      });
      scarId = sRes.id;
    }

    const graphEntityId = `forge_fix_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    if (graph && typeof graph.upsertEntity === "function") {
      await graph.upsertEntity({
        id: graphEntityId,
        kind: "forge_fix",
        name: cleanTitle,
        attrs: { activeView: snapshot.activeView || null, commitSha: snapshot.commitSha || null },
      });
      await graph.assert({
        subject: graphEntityId,
        predicate: "backlog_status",
        value: "TODO",
        tier: 4,
        sourceRef: "instant-reflex-fix",
      });
    }

    const r = await db.run(
      `INSERT INTO forge_backlog (title, description, status, scar_id, graph_entity_id, snapshot_json, trace_id, created_at, updated_at)
       VALUES (?, ?, 'TODO', ?, ?, ?, ?, ?, ?)`,
      cleanTitle,
      cleanDesc,
      scarId,
      graphEntityId,
      JSON.stringify(snapshot || {}),
      traceId,
      now,
      now,
    );
    const id = Number(r.lastInsertRowid);
    const exportedPath = await exportMarkdown(targetExportDir);
    return { id, title: cleanTitle, description: cleanDesc, status: "TODO", scarId, graphEntityId, exportedPath };
  }

  async function updateStatus(id, nextStatus, { worktreeId, traceId, targetExportDir = exportDir } = {}) {
    if (!BACKLOG_STATUSES.includes(nextStatus)) {
      const err = new Error(`Nieznany status backlogu: ${nextStatus}`);
      err.code = "INVALID_BACKLOG_STATUS";
      throw err;
    }
    const existing = await db.get("SELECT * FROM forge_backlog WHERE id = ?", id);
    if (!existing) return { ok: false, reason: "NOT_FOUND" };
    const now = new Date().toISOString();
    await db.run(
      "UPDATE forge_backlog SET status = ?, worktree_id = COALESCE(?, worktree_id), trace_id = COALESCE(?, trace_id), updated_at = ? WHERE id = ?",
      nextStatus,
      worktreeId || null,
      traceId || null,
      now,
      id,
    );
    if (graph && existing.graph_entity_id) {
      await graph.assert({
        subject: existing.graph_entity_id,
        predicate: "backlog_status",
        value: nextStatus,
        tier: 1,
        sourceRef: traceId || "forge-live-patch",
      });
    }
    const exportedPath = await exportMarkdown(targetExportDir);
    return { ok: true, id, status: nextStatus, exportedPath };
  }

  return { init, addFixItem, updateStatus, listItems, exportMarkdown };
}
