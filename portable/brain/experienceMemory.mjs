// JARVIS Omni-Owner v3.0 — „Pamięć Blizn” (doświadczenia z rozwiązanych awarii).
// Sygnatura objawu jest znormalizowana (bez liczb, ścieżek, hexów, UUID, URL), dzięki czemu ten sam
// błąd z innymi numerami/ścieżkami trafia w tę samą bliznę. Wpisy z taint EXTERNAL_UNTRUSTED
// trafiają do kwarantanny i nie są zwracane przez findScars.

import { toAsyncDb } from "../core/sqliteQueue.mjs";

export const UNTRUSTED_TAINT = "EXTERNAL_UNTRUSTED";

/** Normalizacja tekstu objawu do stabilnej sygnatury. */
export function symptomSignature(text) {
  let s = String(text || "").toLowerCase();
  s = s
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, " ") // UUID
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/g, " ") // URL / URI
    .replace(/(?:[a-z]:)?(?:[\\/][\w@%+=:,.~-]+){2,}[\\/]?/g, " ") // ścieżki unix/windows (≥ 2 segmenty)
    .replace(/~[\\/][\w@%+=:,./~-]*/g, " ") // ścieżki domowe
    .replace(/\b0x[0-9a-f]+\b/g, " ") // hex z prefiksem
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{6,}\b/g, " ") // długie hexy (hashe, adresy)
    .replace(/\d+(?:[.,:]\d+)*/g, " ") // liczby, wersje, godziny, porty
    .replace(/[^\p{L}\s_-]+/gu, " ")
    .replace(/(?:^|\s)[-_]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function tokens(sig) {
  return new Set(
    String(sig || "")
      .split(" ")
      .map((t) => t.replace(/^[-_]+|[-_]+$/g, ""))
      .filter((t) => t.length >= 2),
  );
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS experience_scars (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symptom_signature TEXT NOT NULL,
  symptom_example TEXT,
  environment TEXT NOT NULL DEFAULT '{}',
  root_cause TEXT NOT NULL,
  fix_procedure TEXT NOT NULL,
  anti_patterns TEXT NOT NULL DEFAULT '[]',
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  taint TEXT,
  quarantined INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_applied_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_scars_sig ON experience_scars(symptom_signature);
CREATE INDEX IF NOT EXISTS idx_scars_quarantine ON experience_scars(quarantined);
`;

function parseJson(s, fallback) {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

function rowToScar(r) {
  return {
    id: r.id,
    signature: r.symptom_signature,
    environment: parseJson(r.environment, {}),
    rootCause: r.root_cause,
    fixProcedure: r.fix_procedure,
    antiPatterns: parseJson(r.anti_patterns, []),
    successCount: r.success_count,
    failureCount: r.failure_count,
    occurrenceCount: r.occurrence_count,
    taint: r.taint || null,
    quarantined: r.quarantined === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastAppliedAt: r.last_applied_at || null,
  };
}

/** Ogranicza przykład objawu (bez zapisu potencjalnie wrażliwych ścieżek/liczb w pełnej długości). */
function exampleOf(text) {
  return String(text || "").slice(0, 300);
}

export function createExperienceMemory(dbIn) {
  const db = toAsyncDb(dbIn);

  async function init() {
    await db.exec(SCHEMA);
    return { ok: true };
  }

  /**
   * Zapis blizny. Ta sama sygnatura + przyczyna (zaufane) → aktualizacja (occurrence_count++, scalenie anty-wzorców).
   * taint EXTERNAL_UNTRUSTED → kwarantanna.
   */
  async function recordScar({ symptom, environment = {}, rootCause, fixProcedure, antiPatterns = [], taint } = {}) {
    const signature = symptomSignature(symptom);
    if (!signature) throw Object.assign(new Error("Pusta sygnatura objawu."), { code: "INVALID_SCAR" });
    if (!rootCause || !fixProcedure) throw Object.assign(new Error("Blizna wymaga rootCause i fixProcedure."), { code: "INVALID_SCAR" });
    const quarantined = taint === UNTRUSTED_TAINT ? 1 : 0;
    const now = new Date().toISOString();
    return db.transaction((tx) => {
      if (!quarantined) {
        const existing = tx.get(
          "SELECT * FROM experience_scars WHERE symptom_signature = ? AND root_cause = ? AND quarantined = 0 LIMIT 1",
          signature,
          String(rootCause),
        );
        if (existing) {
          const merged = [...new Set([...parseJson(existing.anti_patterns, []), ...antiPatterns.map(String)])];
          tx.run(
            "UPDATE experience_scars SET fix_procedure = ?, anti_patterns = ?, environment = ?, occurrence_count = occurrence_count + 1, updated_at = ? WHERE id = ?",
            String(fixProcedure),
            JSON.stringify(merged),
            JSON.stringify({ ...parseJson(existing.environment, {}), ...environment }),
            now,
            existing.id,
          );
          return { id: existing.id, signature, quarantined: false, merged: true };
        }
      }
      const r = tx.run(
        `INSERT INTO experience_scars (symptom_signature, symptom_example, environment, root_cause, fix_procedure, anti_patterns, taint, quarantined, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        signature,
        exampleOf(symptom),
        JSON.stringify(environment || {}),
        String(rootCause),
        String(fixProcedure),
        JSON.stringify(antiPatterns.map(String)),
        taint || null,
        quarantined,
        now,
        now,
      );
      return { id: Number(r.lastInsertRowid), signature, quarantined: quarantined === 1, merged: false };
    });
  }

  /** Wyszukiwanie blizn: ranking Jaccard tokenów sygnatury + bonus za skuteczność (success_count). */
  async function findScars(symptom, { limit = 5, minScore = 0.35, environment } = {}) {
    const q = tokens(symptomSignature(symptom));
    if (!q.size) return [];
    const rows = await db.all("SELECT * FROM experience_scars WHERE quarantined = 0");
    const out = [];
    for (const r of rows) {
      const j = jaccard(q, tokens(r.symptom_signature));
      if (j < minScore) continue;
      let envBonus = 0;
      if (environment && typeof environment === "object") {
        const env = parseJson(r.environment, {});
        const keys = Object.keys(environment);
        if (keys.length) envBonus = (0.05 * keys.filter((k) => env[k] === environment[k]).length) / keys.length;
      }
      const reliability = Math.log1p(r.success_count) * 0.08 - Math.log1p(r.failure_count) * 0.05;
      out.push({ ...rowToScar(r), jaccard: Number(j.toFixed(4)), score: Number((j + reliability + envBonus).toFixed(4)) });
    }
    out.sort((a, b) => b.score - a.score || b.successCount - a.successCount);
    return out.slice(0, limit);
  }

  async function markApplied(id, { success = true } = {}) {
    const col = success ? "success_count" : "failure_count";
    const r = await db.run(
      `UPDATE experience_scars SET ${col} = ${col} + 1, last_applied_at = ?, updated_at = ? WHERE id = ?`,
      new Date().toISOString(),
      new Date().toISOString(),
      id,
    );
    return { ok: Number(r.changes) === 1 };
  }

  async function listScars({ includeQuarantined = false, limit = 500 } = {}) {
    const rows = await db.all(
      `SELECT * FROM experience_scars ${includeQuarantined ? "" : "WHERE quarantined = 0"} ORDER BY updated_at DESC, id DESC LIMIT ?`,
      limit,
    );
    return rows.map(rowToScar);
  }

  /** Zwolnienie z kwarantanny — wyłącznie po jawnym potwierdzeniu właściciela. */
  async function releaseFromQuarantine(id, { ownerConfirmed = false } = {}) {
    if (ownerConfirmed !== true) {
      throw Object.assign(new Error("Zwolnienie z kwarantanny wymaga potwierdzenia właściciela."), { code: "OWNER_CONFIRMATION_REQUIRED" });
    }
    const r = await db.run(
      "UPDATE experience_scars SET quarantined = 0, taint = 'OWNER_REVIEWED', updated_at = ? WHERE id = ?",
      new Date().toISOString(),
      id,
    );
    return { ok: Number(r.changes) === 1 };
  }

  return { init, recordScar, findScars, markApplied, listScars, releaseFromQuarantine };
}
