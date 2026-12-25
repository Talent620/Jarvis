/**
 * ETAP 2 — Jedna Pamięć Króla (SQLite WAL + FTS5, 5 warstw, migracja wyłącznie kopiująca).
 *
 * Warstwy: facts | episodes | procedures | preferences | neg_knowledge.
 * Uprawnienia pliku: 0o600. Zero kasowania źródeł przy migracji.
 * Zero wycieków sekretów — przed zapisem redaguje znane wzorce kluczy/tokenów.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  DatabaseSync = null;
}

const VALID_LAYERS = new Set(["facts", "episodes", "procedures", "preferences", "neg_knowledge"]);
const REDACT_RE = /\b(?:nvapi-|gsk_|xai-|csk-|mstrl_|sk-ant-|sk-or-v1-|sk-|AIza|tvly-|Bearer\s+)[A-Za-z0-9._-]{10,}/gi;

function sanitizeSecretText(input) {
  return String(input || "").replace(REDACT_RE, "[REDACTED]");
}

function normalizePl(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9\s._-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hashContent(layer, content) {
  const norm = normalizePl(content);
  return crypto.createHash("sha256").update(`${layer}:${norm}`).digest("hex").slice(0, 32);
}

function defaultVaultPath() {
  return path.join(os.homedir(), ".config", "jarvis-ai-assistant", "king-memory", "king-memory.sqlite");
}

function createKingMemoryVault(opts = {}) {
  const dbPath = opts.dbPath || defaultVaultPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  const fallbackJsonPath = `${dbPath}.fallback.json`;

  let db = null;
  let storageKind = "json_fallback";
  let memRows = [];

  if (DatabaseSync) {
    try {
      db = new DatabaseSync(dbPath);
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA busy_timeout = 3000;");
      db.exec(`
        CREATE TABLE IF NOT EXISTS king_entries (
          id TEXT PRIMARY KEY,
          layer TEXT NOT NULL,
          topic TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL,
          norm_text TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'manual',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          confidence REAL NOT NULL DEFAULT 0.8,
          privacy_flag TEXT NOT NULL DEFAULT 'local_only',
          forever INTEGER NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL,
          UNIQUE(layer, content_hash)
        );
      `);
      try {
        db.exec(`
          CREATE VIRTUAL TABLE IF NOT EXISTS king_entries_fts USING fts5(
            id UNINDEXED,
            layer UNINDEXED,
            topic,
            norm_text,
            tokenize='unicode61 remove_diacritics 2'
          );
        `);
      } catch {
        // FTS5 optional in exotic builds
      }
      try { fs.chmodSync(dbPath, 0o600); } catch { /* ignore */ }
      storageKind = "sqlite_wal_fts5";
    } catch {
      db = null;
      storageKind = "json_fallback";
    }
  }

  function loadJson() {
    try {
      if (fs.existsSync(fallbackJsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(fallbackJsonPath, "utf8"));
        if (Array.isArray(parsed)) memRows = parsed;
      }
    } catch {
      memRows = [];
    }
  }

  function saveJson() {
    const tmp = `${fallbackJsonPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(memRows, null, 2) + "\n", { mode: 0o600 });
    fs.renameSync(tmp, fallbackJsonPath);
  }

  if (!db) loadJson();

  function countEntries() {
    if (db) {
      const row = db.prepare("SELECT COUNT(*) AS c FROM king_entries").get();
      return Number(row?.c || 0);
    }
    return memRows.length;
  }

  function upsertEntry({
    layer = "facts",
    topic = "",
    content = "",
    source = "manual",
    confidence = 0.8,
    privacyFlag = "local_only",
    forever = 0,
    nowIso = new Date().toISOString(),
  } = {}) {
    const safeLayer = VALID_LAYERS.has(layer) ? layer : "facts";
    const safeContent = sanitizeSecretText(String(content || "").trim()).slice(0, 4000);
    if (!safeContent) return { ok: false, inserted: false, deduplicated: false, reason: "empty" };
    const safeTopic = sanitizeSecretText(String(topic || "").trim()).slice(0, 180);
    const safeSource = String(source || "manual").slice(0, 120);
    const safePrivacy = privacyFlag === "cloud_safe" ? "cloud_safe" : "local_only";
    const safeConf = Math.max(0, Math.min(1, Number(confidence) || 0.8));
    const safeForever = forever ? 1 : 0;
    const normText = normalizePl(`${safeTopic} ${safeContent}`);
    const contentHash = hashContent(safeLayer, safeContent);
    const id = `km_${contentHash.slice(0, 16)}`;

    if (db) {
      const existing = db.prepare("SELECT id, forever, confidence FROM king_entries WHERE layer = ? AND content_hash = ?").get(safeLayer, contentHash);
      if (existing) {
        const nextForever = Math.max(Number(existing.forever || 0), safeForever);
        const nextConf = Math.max(Number(existing.confidence || 0), safeConf);
        db.prepare("UPDATE king_entries SET updated_at = ?, forever = ?, confidence = ?, privacy_flag = ? WHERE id = ?")
          .run(nowIso, nextForever, nextConf, safePrivacy, existing.id);
        return { ok: true, id: existing.id, inserted: false, deduplicated: true };
      }
      db.prepare(`
        INSERT INTO king_entries (id, layer, topic, content, norm_text, source, created_at, updated_at, confidence, privacy_flag, forever, content_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, safeLayer, safeTopic, safeContent, normText, safeSource, nowIso, nowIso, safeConf, safePrivacy, safeForever, contentHash);
      try {
        db.prepare("INSERT INTO king_entries_fts (id, layer, topic, norm_text) VALUES (?, ?, ?, ?)")
          .run(id, safeLayer, safeTopic, normText);
      } catch { /* ignore if FTS table unavailable */ }
      return { ok: true, id, inserted: true, deduplicated: false };
    }

    const found = memRows.find((r) => r.layer === safeLayer && r.content_hash === contentHash);
    if (found) {
      found.updated_at = nowIso;
      found.forever = Math.max(Number(found.forever || 0), safeForever);
      found.confidence = Math.max(Number(found.confidence || 0), safeConf);
      found.privacy_flag = safePrivacy;
      saveJson();
      return { ok: true, id: found.id, inserted: false, deduplicated: true };
    }
    memRows.push({
      id,
      layer: safeLayer,
      topic: safeTopic,
      content: safeContent,
      norm_text: normText,
      source: safeSource,
      created_at: nowIso,
      updated_at: nowIso,
      confidence: safeConf,
      privacy_flag: safePrivacy,
      forever: safeForever,
      content_hash: contentHash,
    });
    saveJson();
    return { ok: true, id, inserted: true, deduplicated: false };
  }

  function rememberForever(text, source = "owner_command") {
    return upsertEntry({
      layer: "facts",
      topic: "forever",
      content: text,
      source,
      confidence: 1.0,
      privacyFlag: "local_only",
      forever: 1,
    });
  }

  function recordNegativeKnowledge({ questionTopic = "", reasonPl = "Brak potwierdzonego źródła.", source = "truth_guard" } = {}) {
    return upsertEntry({
      layer: "neg_knowledge",
      topic: questionTopic,
      content: reasonPl,
      source,
      confidence: 1.0,
      privacyFlag: "local_only",
      forever: 0,
    });
  }

  function mapRow(r) {
    return {
      id: r.id,
      layer: r.layer,
      topic: r.topic,
      content: r.content,
      source: r.source,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      confidence: Number(r.confidence),
      privacyFlag: r.privacy_flag,
      forever: Boolean(r.forever),
    };
  }

  function forgetMatching(query) {
    const q = normalizePl(query);
    if (!q || q.length < 2) return { ok: false, deletedCount: 0, reason: "query_too_short" };
    if (db) {
      const rows = db.prepare("SELECT id, norm_text FROM king_entries").all();
      const ids = rows.filter((r) => String(r.norm_text || "").includes(q)).map((r) => r.id);
      for (const id of ids) {
        db.prepare("DELETE FROM king_entries WHERE id = ?").run(id);
        try { db.prepare("DELETE FROM king_entries_fts WHERE id = ?").run(id); } catch { /* ignore */ }
      }
      return { ok: true, deletedCount: ids.length };
    }
    const before = memRows.length;
    memRows = memRows.filter((r) => !String(r.norm_text || "").includes(q));
    const deletedCount = before - memRows.length;
    if (deletedCount > 0) saveJson();
    return { ok: true, deletedCount };
  }

  function queryVault(query, { layer = null, limit = 12, allowCloud = false } = {}) {
    const lim = Math.max(1, Math.min(200, Number(limit) || 12));
    const qNorm = normalizePl(query);
    const privacySql = allowCloud ? "AND privacy_flag = 'cloud_safe'" : "";
    const layerSql = layer && VALID_LAYERS.has(layer) ? "AND layer = ?" : "";

    if (db) {
      if (!qNorm) {
        const params = [];
        if (layerSql) params.push(layer);
        params.push(lim);
        const rows = db.prepare(
          `SELECT * FROM king_entries WHERE 1=1 ${layerSql} ${privacySql} ORDER BY forever DESC, updated_at DESC LIMIT ?`,
        ).all(...params);
        return rows.map(mapRow);
      }
      const tokens = qNorm.split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
      if (tokens.length > 0) {
        try {
          const matchExpr = tokens.map((t) => `"${t}"*`).join(" OR ");
          const params = [matchExpr];
          if (layerSql) params.push(layer);
          params.push(lim);
          const rows = db.prepare(`
            SELECT e.* FROM king_entries_fts f
            JOIN king_entries e ON e.id = f.id
            WHERE king_entries_fts MATCH ?
            ${layerSql.replace("layer =", "e.layer =")}
            ${privacySql.replace("privacy_flag", "e.privacy_flag")}
            ORDER BY e.forever DESC, bm25(king_entries_fts) ASC
            LIMIT ?
          `).all(...params);
          if (rows.length > 0) return rows.map(mapRow);
        } catch {
          // fallback below
        }
      }
      const allParams = [];
      if (layerSql) allParams.push(layer);
      const allRows = db.prepare(
        `SELECT * FROM king_entries WHERE 1=1 ${layerSql} ${privacySql} ORDER BY forever DESC, updated_at DESC`,
      ).all(...allParams);
      return allRows.filter((r) => String(r.norm_text || "").includes(qNorm)).slice(0, lim).map(mapRow);
    }

    return memRows
      .filter((r) => (!layer || r.layer === layer))
      .filter((r) => (!allowCloud || r.privacy_flag === "cloud_safe"))
      .filter((r) => (!qNorm || String(r.norm_text || "").includes(qNorm)))
      .slice(0, lim)
      .map(mapRow);
  }

  function whatDoYouKnowAboutMe({ limit = 50, allowCloudExport = false } = {}) {
    const entries = queryVault("", { limit, allowCloud: allowCloudExport });
    const byLayer = {
      facts: [],
      episodes: [],
      procedures: [],
      preferences: [],
      neg_knowledge: [],
    };
    for (const e of entries) {
      if (byLayer[e.layer]) byLayer[e.layer].push(e);
    }
    return {
      totalReturned: entries.length,
      totalStored: countEntries(),
      cloudFiltered: Boolean(allowCloudExport),
      byLayer,
      entries,
    };
  }

  /**
   * Migracja WYŁĄCZNIE kopiująca — źródła są otwierane tylko do odczytu i nigdy nie są modyfikowane.
   * Zwraca WYŁĄCZNIE liczniki (zero prywatnych treści w raporcie!).
   */
  function migrateCopyOnlyFromLegacyStores({
    liveMemorySqlitePath = null,
    negKnowledgeSqlitePath = null,
    goalsPathA = null,
    goalsPathB = null,
    forgeMemoryJsonPath = null,
    openJarvisMemoryMdPath = null,
    browserFacts = [],
  } = {}) {
    const beforeCount = countEntries();
    let importedCount = 0;
    let deduplicatedCount = 0;
    const perSourceCounts = {};

    const track = (srcName, res) => {
      if (!res || !res.ok) return;
      perSourceCounts[srcName] = (perSourceCounts[srcName] || 0) + (res.inserted ? 1 : 0);
      if (res.inserted) importedCount += 1;
      else if (res.deduplicated) deduplicatedCount += 1;
    };

    // 1) browserFacts passed from caller (IndexedDB / localStorage snapshot)
    for (const f of Array.isArray(browserFacts) ? browserFacts : []) {
      const content = typeof f === "string" ? f : (f?.content || f?.text || "");
      track("browser_memory", upsertEntry({
        layer: f?.layer || "facts",
        topic: f?.topic || "browser",
        content,
        source: "legacy_browser_copy",
        confidence: f?.confidence ?? 0.8,
        privacyFlag: "local_only",
        forever: f?.forever ? 1 : 0,
      }));
    }

    // 2) goals-v1.json (two legacy paths)
    for (const [label, gp] of [["goals_primary", goalsPathA], ["goals_durable", goalsPathB]]) {
      if (!gp || !fs.existsSync(gp)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(gp, "utf8"));
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.goals) ? raw.goals : [];
        for (const g of list) {
          const text = String(g?.title || g?.goal || g?.text || "").trim();
          if (!text) continue;
          track(label, upsertEntry({
            layer: "episodes",
            topic: "goal",
            content: text,
            source: label,
            confidence: 0.9,
            privacyFlag: "local_only",
          }));
        }
      } catch { /* ignore unreadable json */ }
    }

    // 3) Forge memory.json lessons
    if (forgeMemoryJsonPath && fs.existsSync(forgeMemoryJsonPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(forgeMemoryJsonPath, "utf8"));
        for (const l of Array.isArray(raw?.lessons) ? raw.lessons : []) {
          const text = String(l?.fixSummary || l?.errorSignature || "").trim();
          if (!text) continue;
          track("forge_lessons", upsertEntry({
            layer: "procedures",
            topic: String(l?.id || "lesson"),
            content: text,
            source: "legacy_forge_memory",
            confidence: 0.85,
            privacyFlag: "local_only",
          }));
        }
      } catch { /* ignore */ }
    }

    // 4) OpenJarvis MEMORY.md (non-empty lines, read-only)
    if (openJarvisMemoryMdPath && fs.existsSync(openJarvisMemoryMdPath)) {
      try {
        const lines = fs.readFileSync(openJarvisMemoryMdPath, "utf8").split("\n");
        for (const line of lines) {
          if (/^\s*#/.test(line)) continue;
          const clean = line.replace(/^[-*]+\s*/, "").trim();
          if (clean.length < 4) continue;
          track("openjarvis_md", upsertEntry({
            layer: "facts",
            topic: "openjarvis",
            content: clean,
            source: "legacy_openjarvis_md",
            confidence: 0.7,
            privacyFlag: "local_only",
          }));
        }
      } catch { /* ignore */ }
    }

    // 5) Read-only copy from legacy SQLite stores if DatabaseSync exists
    if (DatabaseSync && liveMemorySqlitePath && fs.existsSync(liveMemorySqlitePath)) {
      let srcDb = null;
      try {
        srcDb = new DatabaseSync(liveMemorySqlitePath, { readOnly: true });
        const tables = srcDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
        if (tables.includes("memories")) {
          const rows = srcDb.prepare("SELECT * FROM memories LIMIT 500").all();
          for (const r of rows) {
            const text = String(r.content || r.text || r.value || "").trim();
            if (!text) continue;
            track("live_memory_sqlite", upsertEntry({
              layer: "facts",
              topic: String(r.category || r.kind || "live"),
              content: text,
              source: "legacy_live_memory_sqlite",
              confidence: 0.85,
              privacyFlag: "local_only",
              forever: r.pinned || r.forever ? 1 : 0,
            }));
          }
        }
      } catch { /* ignore read-only probe issues */ } finally {
        try { if (srcDb) srcDb.close(); } catch { /* ignore */ }
      }
    }

    if (DatabaseSync && negKnowledgeSqlitePath && fs.existsSync(negKnowledgeSqlitePath)) {
      let negDb = null;
      try {
        negDb = new DatabaseSync(negKnowledgeSqlitePath, { readOnly: true });
        const tables = negDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
        for (const tbl of tables) {
          if (tbl.includes("fts") || tbl.startsWith("sqlite_")) continue;
          try {
            const rows = negDb.prepare(`SELECT * FROM "${tbl}" LIMIT 200`).all();
            for (const r of rows) {
              const text = String(r.reason || r.note || r.content || r.topic || "").trim();
              if (!text) continue;
              track("neg_knowledge_sqlite", recordNegativeKnowledge({
                questionTopic: String(r.topic || r.query || "unknown"),
                reasonPl: text,
                source: "legacy_neg_knowledge",
              }));
            }
          } catch { /* skip virtual/unsupported */ }
        }
      } catch { /* ignore */ } finally {
        try { if (negDb) negDb.close(); } catch { /* ignore */ }
      }
    }

    return {
      ok: true,
      storageKind,
      beforeCount,
      importedCount,
      deduplicatedCount,
      afterCount: countEntries(),
      perSourceCounts,
    };
  }

  function close() {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }
  }

  return {
    storageKind,
    dbPath,
    upsertEntry,
    rememberForever,
    recordNegativeKnowledge,
    forgetMatching,
    queryVault,
    whatDoYouKnowAboutMe,
    migrateCopyOnlyFromLegacyStores,
    countEntries,
    close,
  };
}

module.exports = {
  createKingMemoryVault,
  normalizePl,
  sanitizeSecretText,
};
