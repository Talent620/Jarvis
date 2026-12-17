// JARVIS Omni-Owner v3.0 — migracje profilu (wyłącznie addytywne) z migawką `backup()` przed zmianą.
// Tabela `profile_meta` jest dziennikiem migracji: jeden wiersz na zastosowaną migrację.

import fs from "node:fs";
import path from "node:path";
import { portableError } from "./paths.mjs";
import { toAsyncDb } from "./sqliteQueue.mjs";

export const PROFILE_SCHEMA_VERSION = 1;

const META_DDL = `CREATE TABLE IF NOT EXISTS profile_meta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_schema_version INTEGER NOT NULL,
  minimum_app_version TEXT,
  maximum_app_version TEXT,
  migration_id TEXT NOT NULL UNIQUE,
  backup_reference TEXT,
  applied_at TEXT NOT NULL
)`;

// Dozwolone instrukcje addytywne. Wszystko inne (DROP, DELETE, UPDATE, RENAME, DROP COLUMN…) jest odrzucane.
const ALLOWED_STMT = [
  /^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i,
  /^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TABLE\b/i,
  /^CREATE\s+VIRTUAL\s+TABLE\b/i,
  /^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?VIEW\b/i,
  /^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i,
  /^ALTER\s+TABLE\s+[\w"`[\].]+\s+ADD\s+(?:COLUMN\s+)?/i,
  /^INSERT\s+(?:OR\s+IGNORE\s+)?INTO\b/i,
];
const FORBIDDEN_ANYWHERE = /\b(?:DROP|DELETE|UPDATE|RENAME|TRUNCATE|REPLACE\s+INTO|VACUUM|DETACH|ATTACH)\b/i;

/** Prosty podział SQL na instrukcje (ignoruje średniki w literałach '...'). */
function splitStatements(sql) {
  const out = [];
  let cur = "";
  let inStr = false;
  let depthBeginEnd = 0;
  const wordAt = (i, word) => {
    const before = i === 0 ? " " : sql[i - 1];
    const after = sql[i + word.length] || " ";
    return !/\w/.test(before) && !/\w/.test(after) && sql.slice(i, i + word.length).toUpperCase() === word;
  };
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") inStr = !inStr;
    if (!inStr) {
      // Ciało wyzwalacza BEGIN … END zawiera średniki — nie dzielimy go.
      if (wordAt(i, "BEGIN") && /^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(cur.trim())) depthBeginEnd += 1;
      else if (wordAt(i, "END") && depthBeginEnd > 0) depthBeginEnd -= 1;
    }
    if (ch === ";" && !inStr && depthBeginEnd === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function stripComments(sql) {
  return sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Waliduje, że migracja jest addytywna; rzuca MIGRATION_NOT_ADDITIVE. */
export function assertAdditive(migration) {
  const sqlList = Array.isArray(migration.sql) ? migration.sql : [migration.sql];
  if (!sqlList.length || sqlList.some((s) => typeof s !== "string" || !s.trim())) {
    throw portableError("MIGRATION_INVALID", `Migracja ${migration.id} nie zawiera instrukcji SQL.`);
  }
  for (const block of sqlList) {
    for (const stmt of splitStatements(stripComments(block))) {
      const isTrigger = /^CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(stmt);
      const ok = ALLOWED_STMT.some((re) => re.test(stmt));
      // Wyzwalacze mogą zawierać UPDATE/DELETE w ciele (np. synchronizacja FTS) — to nie usuwa schematu.
      if (!ok || (!isTrigger && FORBIDDEN_ANYWHERE.test(stmt))) {
        throw portableError("MIGRATION_NOT_ADDITIVE", `Migracja ${migration.id} zawiera instrukcję nieaddytywną.`, {
          statement: stmt.slice(0, 120),
        });
      }
    }
  }
}

function parseSemver(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v || "").trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)];
}

/** Porównanie semver (prosty: major.minor.patch, bez prerelease). Zwraca -1/0/1 lub null. */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/** Zgodność profilu z wersją aplikacji. */
export function checkCompatibility(meta, appVersion) {
  if (!meta) return { compatible: true, reason: "NO_META" };
  if (parseSemver(appVersion) === null) return { compatible: false, reason: "INVALID_APP_VERSION" };
  if (meta.minimum_app_version && compareSemver(appVersion, meta.minimum_app_version) === -1) {
    return { compatible: false, reason: "APP_TOO_OLD", required: meta.minimum_app_version };
  }
  if (meta.maximum_app_version && compareSemver(appVersion, meta.maximum_app_version) === 1) {
    return { compatible: false, reason: "APP_TOO_NEW", maximum: meta.maximum_app_version };
  }
  return { compatible: true, reason: "OK", schemaVersion: meta.profile_schema_version };
}

/** Bieżący (najnowszy) wpis profile_meta lub null. */
export async function readProfileMeta(dbIn) {
  const db = toAsyncDb(dbIn);
  await db.exec(META_DDL);
  const row = await db.get("SELECT * FROM profile_meta ORDER BY profile_schema_version DESC, id DESC LIMIT 1");
  return row || null;
}

/**
 * Stosuje oczekujące migracje: [{ id, version, sql, minimumAppVersion?, maximumAppVersion? }].
 * Przed pierwszą zmianą wykonuje migawkę `backup()` do `backupDir`.
 */
export async function applyMigrations(dbIn, migrations, { appVersion, backupDir } = {}) {
  const db = toAsyncDb(dbIn);
  await db.exec(META_DDL);
  const list = [...(migrations || [])].sort((a, b) => a.version - b.version);
  const ids = new Set();
  for (const m of list) {
    if (!m || typeof m.id !== "string" || !Number.isInteger(m.version) || m.version < 1) {
      throw portableError("MIGRATION_INVALID", "Migracja wymaga pól id (string) i version (liczba całkowita ≥ 1).");
    }
    if (ids.has(m.id)) throw portableError("MIGRATION_INVALID", `Zduplikowany identyfikator migracji ${m.id}.`);
    ids.add(m.id);
    assertAdditive(m);
  }
  const current = await readProfileMeta(db);
  if (current && appVersion) {
    const compat = checkCompatibility(current, appVersion);
    if (!compat.compatible) {
      throw portableError("PROFILE_INCOMPATIBLE", `Profil niezgodny z wersją aplikacji ${appVersion} (${compat.reason}).`, {
        compatibility: compat,
      });
    }
  }
  const fromVersion = current ? Number(current.profile_schema_version) : 0;
  const appliedRows = await db.all("SELECT migration_id FROM profile_meta");
  const appliedIds = new Set(appliedRows.map((r) => r.migration_id));
  const pending = list.filter((m) => m.version > fromVersion && !appliedIds.has(m.id));
  if (!pending.length) return { applied: [], fromVersion, toVersion: fromVersion, backupReference: null };

  if (!backupDir) throw portableError("MIGRATION_BACKUP_DIR_REQUIRED", "Migracja wymaga katalogu migawek (backupDir).");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const snapName = `profile-v${fromVersion}-before-${pending[0].id.replace(/[^\w.-]/g, "_")}-${stamp}.sqlite`;
  const snapPath = path.join(path.resolve(backupDir), snapName);
  await db.backupTo(snapPath);
  if (!fs.existsSync(snapPath) || fs.statSync(snapPath).size === 0) {
    throw portableError("MIGRATION_BACKUP_FAILED", "Migawka przed migracją nie powstała — migracja przerwana.");
  }

  const applied = [];
  for (const m of pending) {
    await db.transaction((tx) => {
      const sqlList = Array.isArray(m.sql) ? m.sql : [m.sql];
      for (const s of sqlList) tx.exec(s);
      tx.run(
        `INSERT INTO profile_meta (profile_schema_version, minimum_app_version, maximum_app_version, migration_id, backup_reference, applied_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        m.version,
        m.minimumAppVersion || (current && current.minimum_app_version) || null,
        m.maximumAppVersion || null,
        m.id,
        snapName,
        new Date().toISOString(),
      );
    });
    applied.push(m.id);
  }
  return {
    applied,
    fromVersion,
    toVersion: pending[pending.length - 1].version,
    backupReference: snapName,
    backupPath: snapPath,
  };
}
