// JARVIS Omni-Owner v3.0 — Graf Świata (bi-temporalny, z hierarchią zaufania źródeł).
// Asercje mają czas ważności (valid_from/valid_until) i czas zapisu (recorded_at).
// Nowa asercja zamyka poprzednią TYLKO gdy ma tier tak samo lub bardziej zaufany;
// mniej zaufana (np. AI_INFERRED wobec tierów 1–4) zapisuje się jako `contested`.

import { toAsyncDb } from "../core/sqliteQueue.mjs";

export const SOURCE_TIERS = Object.freeze({
  VERIFIED_TELEMETRY: 1,
  VERIFIED_DOCUMENTATION: 2,
  STRUCTURED_DB: 3,
  USER_EXPLICIT: 4,
  EXTERNAL_SOURCE: 5,
  AI_INFERRED: 6,
});
const TIER_NAMES = Object.freeze(Object.fromEntries(Object.entries(SOURCE_TIERS).map(([k, v]) => [v, k])));

export function tierName(tier) {
  return TIER_NAMES[tier] || "UNKNOWN";
}

/** Nazwa lub liczba → numer tieru 1–6 (rzuca przy nieznanym). */
export function normalizeTier(tier) {
  const n = typeof tier === "number" ? tier : SOURCE_TIERS[String(tier || "").toUpperCase()];
  if (!Number.isInteger(n) || n < 1 || n > 6) {
    const err = new Error(`Nieznany poziom źródła: ${tier}`);
    err.code = "INVALID_SOURCE_TIER";
    throw err;
  }
  return n;
}

function iso(ts) {
  if (ts === undefined || ts === null) return new Date().toISOString();
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) {
    const err = new Error(`Nieprawidłowy znacznik czasu: ${ts}`);
    err.code = "INVALID_TIMESTAMP";
    throw err;
  }
  return d.toISOString();
}

function slug(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS world_entities (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  attrs_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS world_relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  src_id TEXT NOT NULL,
  rel_type TEXT NOT NULL,
  dst_id TEXT NOT NULL,
  source_tier INTEGER NOT NULL,
  confidence REAL NOT NULL,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_world_rel_src ON world_relations(src_id, valid_until);
CREATE INDEX IF NOT EXISTS idx_world_rel_dst ON world_relations(dst_id, valid_until);
CREATE TABLE IF NOT EXISTS world_assertions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id TEXT NOT NULL,
  predicate TEXT NOT NULL,
  object_json TEXT NOT NULL,
  source_tier INTEGER NOT NULL CHECK (source_tier BETWEEN 1 AND 6),
  source_ref TEXT,
  confidence REAL NOT NULL,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  recorded_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','superseded','contested','retracted')),
  superseded_by INTEGER,
  retract_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_world_assert_sp ON world_assertions(subject_id, predicate, status);
CREATE TABLE IF NOT EXISTS world_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject_id TEXT,
  assertion_id INTEGER,
  payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_world_events_subject ON world_events(subject_id, ts);
`;

function rowToFact(r) {
  let value;
  try {
    value = JSON.parse(r.object_json);
  } catch {
    value = r.object_json;
  }
  return {
    id: r.id,
    subject: r.subject_id,
    predicate: r.predicate,
    value,
    tier: r.source_tier,
    tierName: tierName(r.source_tier),
    sourceRef: r.source_ref || null,
    confidence: r.confidence,
    validFrom: r.valid_from,
    validUntil: r.valid_until || null,
    recordedAt: r.recorded_at,
    status: r.status,
    supersededBy: r.superseded_by || null,
  };
}

/** Graf świata na danej bazie (uchwyt `openSerializedDb` lub `DatabaseSync`). */
export function createWorldGraph(dbIn) {
  const db = toAsyncDb(dbIn);

  async function init() {
    await db.exec(SCHEMA);
    return { ok: true };
  }

  function logEvent(tx, kind, subjectId, assertionId, payload) {
    tx.run(
      "INSERT INTO world_events (ts, kind, subject_id, assertion_id, payload_json) VALUES (?, ?, ?, ?, ?)",
      new Date().toISOString(),
      kind,
      subjectId || null,
      assertionId || null,
      JSON.stringify(payload || {}),
    );
  }

  function ensureEntityTx(tx, id) {
    const row = tx.get("SELECT id FROM world_entities WHERE id = ?", id);
    if (!row) {
      const now = new Date().toISOString();
      const idx = id.indexOf(":");
      tx.run(
        "INSERT INTO world_entities (id, kind, name, attrs_json, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?)",
        id,
        idx > 0 ? id.slice(0, idx) : "thing",
        idx > 0 ? id.slice(idx + 1) : id,
        now,
        now,
      );
    }
  }

  async function upsertEntity({ id, kind = "thing", name, attrs = {} } = {}) {
    if (!id && !name) throw Object.assign(new Error("Encja wymaga id lub name."), { code: "INVALID_ENTITY" });
    const entityId = id || `${slug(kind)}:${slug(name)}`;
    const now = new Date().toISOString();
    await db.transaction((tx) => {
      const existing = tx.get("SELECT attrs_json FROM world_entities WHERE id = ?", entityId);
      if (existing) {
        const merged = { ...JSON.parse(existing.attrs_json || "{}"), ...attrs };
        tx.run(
          "UPDATE world_entities SET kind = ?, name = COALESCE(?, name), attrs_json = ?, updated_at = ? WHERE id = ?",
          kind,
          name || null,
          JSON.stringify(merged),
          now,
          entityId,
        );
      } else {
        tx.run(
          "INSERT INTO world_entities (id, kind, name, attrs_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          entityId,
          kind,
          name || entityId,
          JSON.stringify(attrs),
          now,
          now,
        );
      }
      logEvent(tx, existing ? "entity_updated" : "entity_created", entityId, null, { kind });
    });
    return entityId;
  }

  async function getEntity(id) {
    const r = await db.get("SELECT * FROM world_entities WHERE id = ?", id);
    return r ? { id: r.id, kind: r.kind, name: r.name, attrs: JSON.parse(r.attrs_json || "{}") } : null;
  }

  /** Relacja między encjami (bi-temporalna). Ta sama aktywna relacja jest odświeżana, nie duplikowana. */
  async function relate({ from, type, to, tier = SOURCE_TIERS.USER_EXPLICIT, confidence = 0.9, validFrom } = {}) {
    if (!from || !type || !to) throw Object.assign(new Error("Relacja wymaga from, type, to."), { code: "INVALID_RELATION" });
    const t = normalizeTier(tier);
    const vf = iso(validFrom);
    return db.transaction((tx) => {
      ensureEntityTx(tx, from);
      ensureEntityTx(tx, to);
      const existing = tx.get(
        "SELECT id, source_tier FROM world_relations WHERE src_id = ? AND rel_type = ? AND dst_id = ? AND valid_until IS NULL",
        from,
        type,
        to,
      );
      if (existing) {
        if (t <= existing.source_tier) {
          tx.run("UPDATE world_relations SET source_tier = ?, confidence = ? WHERE id = ?", t, confidence, existing.id);
        }
        return { id: existing.id, created: false };
      }
      const r = tx.run(
        "INSERT INTO world_relations (src_id, rel_type, dst_id, source_tier, confidence, valid_from, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        from,
        type,
        to,
        t,
        confidence,
        vf,
        new Date().toISOString(),
      );
      logEvent(tx, "relation_created", from, null, { type, to });
      return { id: Number(r.lastInsertRowid), created: true };
    });
  }

  /**
   * Asercja faktu. Zwraca { id, status: active|contested|confirmed, superseded: [ids] }.
   * AI_INFERRED (6) nigdy nie nadpisuje tierów 1–4 — trafia jako `contested`.
   */
  async function assert({ subject, predicate, value, tier, confidence, sourceRef, validFrom } = {}) {
    if (!subject || !predicate) throw Object.assign(new Error("Asercja wymaga subject i predicate."), { code: "INVALID_ASSERTION" });
    const t = normalizeTier(tier === undefined ? SOURCE_TIERS.USER_EXPLICIT : tier);
    const conf = typeof confidence === "number" ? Math.max(0, Math.min(1, confidence)) : t <= 4 ? 0.95 : t === 5 ? 0.7 : 0.5;
    const vf = iso(validFrom);
    const objectJson = JSON.stringify(value === undefined ? null : value);
    return db.transaction((tx) => {
      ensureEntityTx(tx, subject);
      const now = new Date().toISOString();
      const actives = tx.all(
        "SELECT * FROM world_assertions WHERE subject_id = ? AND predicate = ? AND status = 'active' AND valid_until IS NULL ORDER BY id",
        subject,
        predicate,
      );
      // Potwierdzenie: ta sama wartość z tym samym lub lepszym tierem — bez nowego wiersza.
      const same = actives.find((a) => a.object_json === objectJson && t <= a.source_tier);
      if (same && actives.length === 1) {
        tx.run(
          "UPDATE world_assertions SET source_tier = ?, confidence = MAX(confidence, ?), source_ref = COALESCE(?, source_ref) WHERE id = ?",
          t,
          conf,
          sourceRef || null,
          same.id,
        );
        logEvent(tx, "assertion_confirmed", subject, same.id, { predicate, tier: t });
        return { id: same.id, status: "confirmed", superseded: [] };
      }
      const blockers = actives.filter((a) => a.source_tier < t);
      const status = blockers.length ? "contested" : "active";
      const r = tx.run(
        `INSERT INTO world_assertions (subject_id, predicate, object_json, source_tier, source_ref, confidence, valid_from, recorded_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        subject,
        predicate,
        objectJson,
        t,
        sourceRef || null,
        conf,
        vf,
        now,
        status,
      );
      const id = Number(r.lastInsertRowid);
      const superseded = [];
      if (status === "active") {
        for (const a of actives) {
          const until = vf > a.valid_from ? vf : a.valid_from;
          tx.run(
            "UPDATE world_assertions SET status = 'superseded', valid_until = ?, superseded_by = ? WHERE id = ?",
            until,
            id,
            a.id,
          );
          superseded.push(a.id);
        }
      }
      logEvent(tx, status === "active" ? "assertion_active" : "assertion_contested", subject, id, {
        predicate,
        tier: t,
        superseded,
        blockedBy: blockers.map((b) => b.id),
      });
      return { id, status, superseded };
    });
  }

  /** Bieżące fakty podmiotu (aktywne) wraz z zakwestionowanymi alternatywami. */
  async function currentFacts(subject) {
    const rows = await db.all(
      "SELECT * FROM world_assertions WHERE subject_id = ? AND status IN ('active','contested') AND valid_until IS NULL ORDER BY predicate, source_tier, id",
      subject,
    );
    const active = rows.filter((r) => r.status === "active").map(rowToFact);
    const contested = rows.filter((r) => r.status === "contested").map(rowToFact);
    return active.map((f) => ({ ...f, contested: contested.filter((c) => c.predicate === f.predicate) }));
  }

  /** Stan historyczny: fakty ważne w chwili `ts` (opcjonalnie wg wiedzy zapisanej do `recordedBefore`). */
  async function factsAt(subject, ts, { recordedBefore } = {}) {
    const at = iso(ts);
    const rec = recordedBefore ? iso(recordedBefore) : "9999-12-31T23:59:59.999Z";
    const rows = await db.all(
      `SELECT * FROM world_assertions
       WHERE subject_id = ? AND status IN ('active','superseded')
         AND valid_from <= ? AND (valid_until IS NULL OR valid_until > ?) AND recorded_at <= ?
       ORDER BY predicate, source_tier, id DESC`,
      subject,
      at,
      at,
      rec,
    );
    const byPredicate = new Map();
    for (const r of rows) if (!byPredicate.has(r.predicate)) byPredicate.set(r.predicate, rowToFact(r));
    return [...byPredicate.values()];
  }

  /** Sąsiedzi encji (BFS po aktywnych relacjach, oba kierunki). */
  async function neighbors(id, { depth = 1, relType } = {}) {
    const seen = new Set([id]);
    let frontier = [id];
    const out = [];
    for (let d = 1; d <= Math.max(1, depth) && frontier.length; d++) {
      const next = [];
      for (const cur of frontier) {
        const rels = await db.all(
          `SELECT r.*, e.kind AS e_kind, e.name AS e_name, CASE WHEN r.src_id = ? THEN 'out' ELSE 'in' END AS direction
           FROM world_relations r
           JOIN world_entities e ON e.id = CASE WHEN r.src_id = ? THEN r.dst_id ELSE r.src_id END
           WHERE (r.src_id = ? OR r.dst_id = ?) AND r.valid_until IS NULL`,
          cur,
          cur,
          cur,
          cur,
        );
        for (const r of rels) {
          if (relType && r.rel_type !== relType) continue;
          const other = r.direction === "out" ? r.dst_id : r.src_id;
          if (seen.has(other)) continue;
          seen.add(other);
          next.push(other);
          out.push({ id: other, kind: r.e_kind, name: r.e_name, relType: r.rel_type, direction: r.direction, depth: d, via: cur });
        }
      }
      frontier = next;
    }
    return out;
  }

  /** Wycofanie faktu; jeśli był aktywny — przywraca bezpośredniego poprzednika. */
  async function retractFact(id, { reason = "owner_request" } = {}) {
    return db.transaction((tx) => {
      const a = tx.get("SELECT * FROM world_assertions WHERE id = ?", id);
      if (!a) return { ok: false, reason: "NOT_FOUND" };
      if (a.status === "retracted") return { ok: true, alreadyRetracted: true, restored: null };
      tx.run(
        "UPDATE world_assertions SET status = 'retracted', valid_until = COALESCE(valid_until, ?), retract_reason = ? WHERE id = ?",
        new Date().toISOString(),
        String(reason).slice(0, 200),
        id,
      );
      let restored = null;
      if (a.status === "active") {
        const prev = tx.get(
          "SELECT id FROM world_assertions WHERE superseded_by = ? AND status = 'superseded' ORDER BY id DESC LIMIT 1",
          id,
        );
        if (prev) {
          tx.run("UPDATE world_assertions SET status = 'active', valid_until = NULL, superseded_by = NULL WHERE id = ?", prev.id);
          restored = prev.id;
        }
      }
      logEvent(tx, "assertion_retracted", a.subject_id, id, { reason, restored });
      return { ok: true, restored };
    });
  }

  /** „Skąd to wiesz?” — źródło, tier, pewność i historia tego predykatu. */
  async function explainFact(id) {
    const r = await db.get("SELECT * FROM world_assertions WHERE id = ?", id);
    if (!r) return null;
    const fact = rowToFact(r);
    const history = (
      await db.all("SELECT * FROM world_assertions WHERE subject_id = ? AND predicate = ? ORDER BY valid_from, id", r.subject_id, r.predicate)
    ).map(rowToFact);
    const events = await db.all("SELECT ts, kind, payload_json FROM world_events WHERE assertion_id = ? ORDER BY id", id);
    return {
      fact,
      source: { tier: fact.tier, tierName: fact.tierName, ref: fact.sourceRef, confidence: fact.confidence, recordedAt: fact.recordedAt },
      history,
      events: events.map((e) => ({ ts: e.ts, kind: e.kind, payload: JSON.parse(e.payload_json || "{}") })),
      summary: `${fact.subject}.${fact.predicate} = ${JSON.stringify(fact.value)} — źródło ${fact.tierName}${
        fact.sourceRef ? ` (${fact.sourceRef})` : ""
      }, pewność ${Math.round(fact.confidence * 100)}%, status ${fact.status}`,
    };
  }

  /** Wszystkie bieżące spory (dla insightWorker / UI). */
  async function listContested({ limit = 100 } = {}) {
    const rows = await db.all(
      "SELECT * FROM world_assertions WHERE status = 'contested' AND valid_until IS NULL ORDER BY id DESC LIMIT ?",
      limit,
    );
    return rows.map(rowToFact);
  }

  return { init, upsertEntity, getEntity, relate, assert, currentFacts, factsAt, neighbors, retractFact, explainFact, listContested };
}
