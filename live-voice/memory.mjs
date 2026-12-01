/**
 * JARVIS LIVE — Pamięć krótkoterminowa i długoterminowa (SQLite WAL + FTS5 + opcjonalny ChromaDB).
 *
 * - Oddziela pamięć krótkoterminową (`sessions` + `turns`, odtwarzane po restarcie/rozłączeniu)
 *   od wyselekcjonowanej pamięci długoterminowej (`memories` + `memories_fts`).
 * - Selektywna ekstrakcja faktów odrzuca szum ("ok", "cześć", "dzięki") i utrwala wyłącznie
 *   projekty, ustalenia, preferencje, parametry sprzętowe/elektroniczne i rozwiązania błędów.
 * - Automatyczne podsumowywanie długich rozmów (> 12 tur) bez utraty ustaleń.
 * - Hybrydowe wyszukiwanie RAG: SQLite FTS5 BM25 + lokalne wektory trigramowe (kosinus) +
 *   opcjonalny most HTTP do lokalnego serwera ChromaDB (`CHROMA_URL`).
 * - Pełny CRUD do przeglądania, edycji i usuwania wspomnień z UI oraz głosu.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  // Środowisko starsze niż Node 22.5 (np. wbudowany Node 20 w Electron 33 bez systemowego Node 22)
  // — przełączamy się płynnie na atomowy magazyn JSON z tym samym API RAG/sesji.
  DatabaseSync = null;
}

const NOISE_ONLY_RE = /^(?:cześć|hej|siema|witaj|halo|ok|okej|dobra|jasne|super|fajnie|dzięki|dziękuję|rozumiem|tak|nie|mhm|aha|yhm|stop|stój|przerwij|cisza)[!?. ]*$/i;

const EXPLICIT_REMEMBER_RE = /\b(?:zapamiętaj(?:\s+proszę)?|zapisz\s+(?:w\s+pamięci|ustaleni|to)|zanotuj(?:\s+sobie)?)(?:\s*[:,]|\s+że|\s+iż)?\s+(.+)/i;
const PREFERENCE_RE = /\b(?:wolę|preferuję|zawsze\s+(?:używaj|odpowiadaj|rób)|nigdy\s+nie|mój\s+ulubiony|moja\s+ulubiona)\b/i;
const DECISION_RE = /\b(?:ustaliliśmy|ustalamy|decyzja|postanowiliśmy|wybieramy|przechodzimy\s+na|termin|deadline)\b/i;
const HARDWARE_TECH_RE = /\b(?:stm32|esp32|atmega|płytka|prototyp|gpio|i2c|spi|uart|mosfet|zasilanie|błąd|naprawiliśmy|repozytorium|projekt|architektura)\b/i;

function normalizePl(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9\s._-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lekki, w pełni lokalny wektor trigramowy (64-wymiarowy, znormalizowany L2) do wyszukiwania
 * semantyczno-leksykalnego nawet bez zewnętrznego serwera embeddingów / ChromaDB.
 */
export function computeLocalEmbedding(text, dims = 64) {
  const norm = normalizePl(text);
  const vec = new Array(dims).fill(0);
  if (!norm) return vec;
  const padded = ` ${norm} `;
  for (let i = 0; i < padded.length - 2; i++) {
    const tri = padded.slice(i, i + 3);
    let h = 2166136261;
    for (let j = 0; j < tri.length; j++) {
      h ^= tri.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dims;
    vec[idx] += 1;
  }
  let mag = 0;
  for (const v of vec) mag += v * v;
  mag = Math.sqrt(mag) || 1;
  return vec.map((v) => Number((v / mag).toFixed(5)));
}

export function cosineSim(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/**
 * Selektywna ekstrakcja faktów wartych trwałego zapisania (NIGDY nie zapisuje śmieci/pogawędki).
 */
export function extractSelectiveFacts(userText, _assistantText = "") {
  const clean = String(userText || "").trim();
  if (!clean || clean.length < 14 || NOISE_ONLY_RE.test(clean)) return [];

  const extracted = [];
  const explicitMatch = clean.match(EXPLICIT_REMEMBER_RE);
  if (explicitMatch && explicitMatch[1] && explicitMatch[1].trim().length >= 8) {
    const body = explicitMatch[1].trim().slice(0, 320);
    const category = HARDWARE_TECH_RE.test(body)
      ? "technical"
      : DECISION_RE.test(body)
        ? "decision"
        : PREFERENCE_RE.test(body)
          ? "preference"
          : "project";
    extracted.push({
      category,
      key: normalizePl(body).split(" ").slice(0, 6).join("_").slice(0, 48) || "ustalenie",
      content: body,
      importance: 0.95,
    });
    return extracted;
  }

  // Automatyczna ekstrakcja bez jawnego „zapamiętaj” wyłącznie dla zdań z twardą informacją
  if (PREFERENCE_RE.test(clean) && clean.length >= 18) {
    extracted.push({
      category: "preference",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.8,
    });
  } else if (DECISION_RE.test(clean) && clean.length >= 22) {
    extracted.push({
      category: "decision",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.85,
    });
  } else if (HARDWARE_TECH_RE.test(clean) && /\b(używam|korzystam|mamy|pracuję nad|podpięty|podłączony|pin|gpio|płytk|napięci)\b/i.test(clean)) {
    extracted.push({
      category: "technical",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.82,
    });
  }

  return extracted;
}

/**
 * Opcjonalny most HTTP do ChromaDB (gdy użytkownik uruchomi ChromaDB na CHROMA_URL, np. http://127.0.0.1:8000).
 * Degraduje cicho do lokalnego SQLite + FTS5 + wektorów bez rzucania błędów.
 */
function createChromaAdapter(chromaUrl = process.env.CHROMA_URL || "") {
  const base = String(chromaUrl || "").trim().replace(/\/+$/, "");
  let collectionId = null;

  async function ensureCollection() {
    if (!base) return null;
    if (collectionId) return collectionId;
    try {
      const r = await fetch(`${base}/api/v1/collections`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "jarvis_live_memory", get_or_create: true }),
        signal: AbortSignal.timeout(1500),
      });
      if (!r.ok) return null;
      const data = await r.json();
      collectionId = data?.id || null;
      return collectionId;
    } catch {
      return null;
    }
  }

  return {
    enabled: Boolean(base),
    url: base || null,
    async upsert(id, content, metadata, embedding) {
      const cid = await ensureCollection();
      if (!cid) return false;
      try {
        const r = await fetch(`${base}/api/v1/collections/${cid}/upsert`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ids: [id],
            documents: [content],
            metadatas: [metadata],
            embeddings: [embedding],
          }),
          signal: AbortSignal.timeout(1500),
        });
        return r.ok;
      } catch {
        return false;
      }
    },
    async query(embedding, topK = 5) {
      const cid = await ensureCollection();
      if (!cid) return [];
      try {
        const r = await fetch(`${base}/api/v1/collections/${cid}/query`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query_embeddings: [embedding], n_results: topK }),
          signal: AbortSignal.timeout(1500),
        });
        if (!r.ok) return [];
        const data = await r.json();
        const ids = data?.ids?.[0] || [];
        const docs = data?.documents?.[0] || [];
        const dists = data?.distances?.[0] || [];
        return ids.map((id, i) => ({
          id: String(id),
          content: String(docs[i] || ""),
          score: Math.max(0, 1 - Number(dists[i] ?? 0.5)),
        }));
      } catch {
        return [];
      }
    },
    async remove(id) {
      const cid = await ensureCollection();
      if (!cid) return false;
      try {
        const r = await fetch(`${base}/api/v1/collections/${cid}/delete`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: [id] }),
          signal: AbortSignal.timeout(1500),
        });
        return r.ok;
      } catch {
        return false;
      }
    },
  };
}

function createJsonFallbackMemoryStore({ resolvedPath, chroma }) {
  const jsonPath = resolvedPath.endsWith(".json") ? resolvedPath : `${resolvedPath}.json`;
  let state = { nextTurnId: 1, sessions: {}, turns: [], memories: [] };
  try {
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          nextTurnId: Number(parsed.nextTurnId || 1),
          sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
          turns: Array.isArray(parsed.turns) ? parsed.turns : [],
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        };
      }
    }
  } catch {
    /* uszkodzony plik — zaczynamy czysto */
  }

  function persist() {
    try {
      const tmp = `${jsonPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
      fs.renameSync(tmp, jsonPath);
    } catch {
      /* ignore */
    }
  }

  function ensureSession(sessionId, { title = "Sesja głosowa", mode = "auto" } = {}) {
    const id = String(sessionId || "default");
    if (state.sessions[id]) return state.sessions[id];
    const now = Date.now();
    state.sessions[id] = { id, title, mode, summary: "", created_at: now, updated_at: now };
    persist();
    return state.sessions[id];
  }

  function listSessions(limit = 20) {
    return Object.values(state.sessions)
      .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
      .slice(0, limit);
  }

  function summarizeSessionIfNeeded(sessionId) {
    const all = state.turns.filter((t) => t.session_id === sessionId);
    if (all.length <= 12) return "";
    const older = all.slice(0, Math.max(0, all.length - 8));
    if (!older.length) return "";
    const bullets = older
      .slice(-8)
      .map((t) => {
        const who = t.role === "user" ? "Użytkownik" : "JARVIS";
        const snippet = String(t.content || "").replace(/\s+/g, " ").trim().slice(0, 120);
        return `- ${who}: ${snippet}${t.interrupted ? " [przerwano]" : ""}`;
      })
      .join("\n");
    if (state.sessions[sessionId]) {
      state.sessions[sessionId].summary = bullets;
      state.sessions[sessionId].updated_at = Date.now();
      persist();
    }
    return bullets;
  }

  function saveTurn(sessionId, { role, content, spokenText = "", interrupted = false, mode = "FAST", model = "", latencyMs = 0 }) {
    const sess = ensureSession(sessionId);
    const now = Date.now();
    const id = state.nextTurnId++;
    state.turns.push({
      id,
      session_id: sess.id,
      role,
      content: String(content || ""),
      spoken_text: String(spokenText || content || ""),
      interrupted: interrupted ? 1 : 0,
      mode,
      model,
      latency_ms: Math.round(latencyMs || 0),
      created_at: now,
    });
    if (state.turns.length > 2000) state.turns = state.turns.slice(-2000);
    sess.updated_at = now;
    summarizeSessionIfNeeded(sess.id);
    persist();
    return id;
  }

  function getSessionHistory(sessionId, limit = 16) {
    const sess = ensureSession(sessionId);
    const rows = state.turns.filter((t) => t.session_id === sess.id).slice(-limit);
    return {
      session: sess,
      turns: rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        spokenText: r.spoken_text,
        interrupted: Boolean(r.interrupted),
        mode: r.mode,
        model: r.model,
        latencyMs: r.latency_ms,
        createdAt: r.created_at,
      })),
    };
  }

  function toPublicMem(r) {
    return {
      id: r.id,
      category: r.category,
      key: r.key,
      content: r.content,
      importance: r.importance,
      sourceSession: r.source_session,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function getMemoryById(id) {
    const r = state.memories.find((m) => m.id === id);
    return r ? toPublicMem(r) : null;
  }

  function addMemory({ category = "project", key = "", content, importance = 0.8, sourceSession = "" }) {
    const cleanContent = String(content || "").trim();
    if (!cleanContent || cleanContent.length < 4 || NOISE_ONLY_RE.test(cleanContent)) return null;
    const cleanCat = ["project", "decision", "preference", "technical", "task"].includes(category) ? category : "project";
    const cleanKey = (String(key || "").trim() || normalizePl(cleanContent).split(" ").slice(0, 5).join("_")).slice(0, 64);
    const emb = computeLocalEmbedding(`${cleanKey} ${cleanContent}`);
    const now = Date.now();

    for (const row of state.memories) {
      if (row.category !== cleanCat) continue;
      if (normalizePl(row.content) === normalizePl(cleanContent) || cosineSim(emb, row.embedding || []) >= 0.92) {
        row.content = cleanContent;
        row.importance = Math.max(row.importance || 0, importance);
        row.embedding = emb;
        row.updated_at = now;
        persist();
        void chroma.upsert(row.id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
        return toPublicMem(row);
      }
    }

    const id = `mem_${crypto.randomBytes(6).toString("hex")}`;
    const item = {
      id,
      category: cleanCat,
      key: cleanKey,
      content: cleanContent,
      importance,
      source_session: sourceSession,
      embedding: emb,
      created_at: now,
      updated_at: now,
    };
    state.memories.push(item);
    persist();
    void chroma.upsert(id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
    return toPublicMem(item);
  }

  function listMemories({ category = "", limit = 100 } = {}) {
    return state.memories
      .filter((m) => (!category ? true : m.category === category))
      .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
      .slice(0, limit)
      .map(toPublicMem);
  }

  function updateMemory(id, { content, category, key, importance } = {}) {
    const row = state.memories.find((m) => m.id === id);
    if (!row) return null;
    if (typeof content === "string" && content.trim()) row.content = content.trim();
    if (typeof category === "string" && category.trim()) row.category = category.trim();
    if (typeof key === "string" && key.trim()) row.key = key.trim();
    if (typeof importance === "number") row.importance = importance;
    row.embedding = computeLocalEmbedding(`${row.key} ${row.content}`);
    row.updated_at = Date.now();
    persist();
    void chroma.upsert(id, row.content, { category: row.category, key: row.key }, row.embedding);
    return toPublicMem(row);
  }

  function deleteMemory(id) {
    const before = state.memories.length;
    state.memories = state.memories.filter((m) => m.id !== id);
    if (state.memories.length < before) {
      persist();
      void chroma.remove(id);
      return true;
    }
    return false;
  }

  async function retrieveContext(query, topK = 5) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return [];
    const qEmb = computeLocalEmbedding(cleanQ);
    const tokens = normalizePl(cleanQ).split(" ").filter((w) => w.length >= 3).slice(0, 8);
    const scoreMap = new Map();
    const byId = new Map();

    for (const r of state.memories) {
      byId.set(r.id, r);
      const hay = normalizePl(`${r.key} ${r.content}`);
      let lexHits = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) lexHits += 1;
      }
      if (lexHits > 0) {
        scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + (lexHits / Math.max(1, tokens.length)) * 0.75);
      }
      const sim = cosineSim(qEmb, r.embedding || []);
      if (sim > 0.16) {
        scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + sim * (0.7 + 0.3 * Number(r.importance || 0.7)));
      }
    }

    if (chroma.enabled) {
      const chromaHits = await chroma.query(qEmb, topK);
      chromaHits.forEach((hit, idx) => {
        if (byId.has(hit.id)) {
          scoreMap.set(hit.id, (scoreMap.get(hit.id) || 0) + 0.8 / (idx + 2));
        }
      });
    }

    return [...scoreMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topK)
      .map(([id, score]) => {
        const r = byId.get(id);
        if (!r) return null;
        return {
          id: r.id,
          category: r.category,
          key: r.key,
          content: r.content,
          importance: r.importance,
          score: Number(score.toFixed(3)),
        };
      })
      .filter(Boolean);
  }

  return {
    ensureSession,
    listSessions,
    saveTurn,
    getSessionHistory,
    summarizeSessionIfNeeded,
    addMemory,
    getMemoryById,
    listMemories,
    updateMemory,
    deleteMemory,
    retrieveContext,
    extractAndPersist(sessionId, userText, assistantText = "") {
      const facts = extractSelectiveFacts(userText, assistantText);
      const saved = [];
      for (const f of facts) {
        const item = addMemory({ ...f, sourceSession: sessionId });
        if (item) saved.push(item);
      }
      return saved;
    },
    stats() {
      return {
        backend: chroma.enabled ? "json-fallback+vectors+chromadb" : "json-fallback+vectors",
        dbPath: jsonPath,
        chromaConnected: chroma.enabled,
        memoriesCount: state.memories.length,
        sessionsCount: Object.keys(state.sessions).length,
        turnsCount: state.turns.length,
      };
    },
    close() {
      persist();
    },
  };
}

export function createLiveMemoryStore({ dbPath, chromaUrl, forceJsonFallback = false } = {}) {
  const resolvedPath = dbPath || path.resolve(".jarvis-live", "memory.sqlite");
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const chroma = createChromaAdapter(chromaUrl);
  if (!DatabaseSync || forceJsonFallback) {
    return createJsonFallbackMemoryStore({ resolvedPath, chroma });
  }
  const db = new DatabaseSync(resolvedPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'Sesja głosowa',
      mode TEXT NOT NULL DEFAULT 'auto',
      summary TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS turns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      spoken_text TEXT NOT NULL DEFAULT '',
      interrupted INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'FAST',
      model TEXT NOT NULL DEFAULT '',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_turns_session ON turns(session_id, id);

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'project',
      key TEXT NOT NULL,
      content TEXT NOT NULL,
      importance REAL NOT NULL DEFAULT 0.75,
      source_session TEXT NOT NULL DEFAULT '',
      embedding_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      id UNINDEXED,
      category,
      key,
      content
    );
  `);

  function ensureSession(sessionId, { title = "Sesja głosowa", mode = "auto" } = {}) {
    const id = String(sessionId || "default");
    const now = Date.now();
    const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    if (row) return row;
    db.prepare(
      "INSERT INTO sessions (id, title, mode, summary, created_at, updated_at) VALUES (?, ?, ?, '', ?, ?)",
    ).run(id, title, mode, now, now);
    return db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  }

  function listSessions(limit = 20) {
    return db.prepare("SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?").all(limit);
  }

  function saveTurn(sessionId, { role, content, spokenText = "", interrupted = false, mode = "FAST", model = "", latencyMs = 0 }) {
    const sess = ensureSession(sessionId);
    const now = Date.now();
    const res = db
      .prepare(
        "INSERT INTO turns (session_id, role, content, spoken_text, interrupted, mode, model, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(sess.id, role, String(content || ""), String(spokenText || content || ""), interrupted ? 1 : 0, mode, model, Math.round(latencyMs || 0), now);
    db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(now, sess.id);
    summarizeSessionIfNeeded(sess.id);
    return Number(res.lastInsertRowid);
  }

  function getSessionHistory(sessionId, limit = 16) {
    const sess = ensureSession(sessionId);
    const rows = db
      .prepare("SELECT * FROM turns WHERE session_id = ? ORDER BY id DESC LIMIT ?")
      .all(sess.id, limit)
      .reverse();
    return {
      session: sess,
      turns: rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        spokenText: r.spoken_text,
        interrupted: Boolean(r.interrupted),
        mode: r.mode,
        model: r.model,
        latencyMs: r.latency_ms,
        createdAt: r.created_at,
      })),
    };
  }

  /**
   * Automatyczne skondensowane podsumowanie długiej rozmowy (> 12 tur), zachowujące ustalenia.
   */
  function summarizeSessionIfNeeded(sessionId) {
    const countRow = db.prepare("SELECT COUNT(*) as c FROM turns WHERE session_id = ?").get(sessionId);
    if (!countRow || countRow.c <= 12) return "";
    const older = db
      .prepare("SELECT role, content, interrupted FROM turns WHERE session_id = ? ORDER BY id ASC LIMIT ?")
      .all(sessionId, Math.max(0, countRow.c - 8));
    if (!older.length) return "";
    const bullets = older
      .slice(-8)
      .map((t) => {
        const who = t.role === "user" ? "Użytkownik" : "JARVIS";
        const snippet = String(t.content || "").replace(/\s+/g, " ").trim().slice(0, 120);
        return `- ${who}: ${snippet}${t.interrupted ? " [przerwano]" : ""}`;
      })
      .join("\n");
    db.prepare("UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?").run(bullets, Date.now(), sessionId);
    return bullets;
  }

  function addMemory({ category = "project", key = "", content, importance = 0.8, sourceSession = "" }) {
    const cleanContent = String(content || "").trim();
    if (!cleanContent || cleanContent.length < 4 || NOISE_ONLY_RE.test(cleanContent)) {
      return null;
    }
    const cleanCat = ["project", "decision", "preference", "technical", "task"].includes(category) ? category : "project";
    const cleanKey = (String(key || "").trim() || normalizePl(cleanContent).split(" ").slice(0, 5).join("_")).slice(0, 64);
    const emb = computeLocalEmbedding(`${cleanKey} ${cleanContent}`);
    const now = Date.now();

    // Deduplikacja po bardzo podobnej treści lub identycznym kluczu w tej samej kategorii
    const existing = db.prepare("SELECT id, content, embedding_json FROM memories WHERE category = ?").all(cleanCat);
    for (const row of existing) {
      let rowEmb = [];
      try { rowEmb = JSON.parse(row.embedding_json); } catch { /* ignore */ }
      if (normalizePl(row.content) === normalizePl(cleanContent) || cosineSim(emb, rowEmb) >= 0.92) {
        db.prepare("UPDATE memories SET content = ?, importance = MAX(importance, ?), embedding_json = ?, updated_at = ? WHERE id = ?")
          .run(cleanContent, importance, JSON.stringify(emb), now, row.id);
        db.prepare("DELETE FROM memories_fts WHERE id = ?").run(row.id);
        db.prepare("INSERT INTO memories_fts (id, category, key, content) VALUES (?, ?, ?, ?)").run(row.id, cleanCat, cleanKey, cleanContent);
        void chroma.upsert(row.id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
        return getMemoryById(row.id);
      }
    }

    const id = `mem_${crypto.randomBytes(6).toString("hex")}`;
    db.prepare(
      "INSERT INTO memories (id, category, key, content, importance, source_session, embedding_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, cleanCat, cleanKey, cleanContent, importance, sourceSession, JSON.stringify(emb), now, now);
    db.prepare("INSERT INTO memories_fts (id, category, key, content) VALUES (?, ?, ?, ?)").run(id, cleanCat, cleanKey, cleanContent);
    void chroma.upsert(id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
    return getMemoryById(id);
  }

  function getMemoryById(id) {
    const r = db.prepare("SELECT id, category, key, content, importance, source_session, created_at, updated_at FROM memories WHERE id = ?").get(id);
    if (!r) return null;
    return {
      id: r.id,
      category: r.category,
      key: r.key,
      content: r.content,
      importance: r.importance,
      sourceSession: r.source_session,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function listMemories({ category = "", limit = 100 } = {}) {
    const rows = category
      ? db.prepare("SELECT id, category, key, content, importance, source_session, created_at, updated_at FROM memories WHERE category = ? ORDER BY updated_at DESC LIMIT ?").all(category, limit)
      : db.prepare("SELECT id, category, key, content, importance, source_session, created_at, updated_at FROM memories ORDER BY updated_at DESC LIMIT ?").all(limit);
    return rows.map((r) => ({
      id: r.id,
      category: r.category,
      key: r.key,
      content: r.content,
      importance: r.importance,
      sourceSession: r.source_session,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  function updateMemory(id, { content, category, key, importance } = {}) {
    const existing = getMemoryById(id);
    if (!existing) return null;
    const nextContent = typeof content === "string" && content.trim() ? content.trim() : existing.content;
    const nextCat = typeof category === "string" && category.trim() ? category.trim() : existing.category;
    const nextKey = typeof key === "string" && key.trim() ? key.trim() : existing.key;
    const nextImp = typeof importance === "number" ? importance : existing.importance;
    const emb = computeLocalEmbedding(`${nextKey} ${nextContent}`);
    const now = Date.now();
    db.prepare("UPDATE memories SET category = ?, key = ?, content = ?, importance = ?, embedding_json = ?, updated_at = ? WHERE id = ?")
      .run(nextCat, nextKey, nextContent, nextImp, JSON.stringify(emb), now, id);
    db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
    db.prepare("INSERT INTO memories_fts (id, category, key, content) VALUES (?, ?, ?, ?)").run(id, nextCat, nextKey, nextContent);
    void chroma.upsert(id, nextContent, { category: nextCat, key: nextKey }, emb);
    return getMemoryById(id);
  }

  function deleteMemory(id) {
    const info = db.prepare("DELETE FROM memories WHERE id = ?").run(id);
    db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
    void chroma.remove(id);
    return info.changes > 0;
  }

  async function retrieveContext(query, topK = 5) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return [];
    const qEmb = computeLocalEmbedding(cleanQ);
    const tokens = normalizePl(cleanQ)
      .split(" ")
      .filter((w) => w.length >= 3)
      .slice(0, 8);

    const scoreMap = new Map();

    // 1. SQLite FTS5 BM25
    if (tokens.length) {
      const ftsExpr = tokens.map((t) => `"${t.replace(/"/g, "")}"*`).join(" OR ");
      try {
        const ftsRows = db
          .prepare("SELECT id, bm25(memories_fts) as rank FROM memories_fts WHERE memories_fts MATCH ? ORDER BY rank LIMIT ?")
          .all(ftsExpr, topK * 2);
        ftsRows.forEach((r, idx) => {
          scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + 1.0 / (idx + 2));
        });
      } catch {
        /* fallback na kosinus poniżej */
      }
    }

    // 2. Lokalny wektor kosinusowy w SQLite
    const allRows = db.prepare("SELECT id, category, key, content, importance, embedding_json, updated_at FROM memories").all();
    const byId = new Map();
    for (const r of allRows) {
      byId.set(r.id, r);
      let emb = [];
      try { emb = JSON.parse(r.embedding_json); } catch { /* ignore */ }
      const sim = cosineSim(qEmb, emb);
      if (sim > 0.16) {
        scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + sim * (0.7 + 0.3 * Number(r.importance || 0.7)));
      }
    }

    // 3. Opcjonalny ChromaDB (hybrydowe połączenie wyników RRF)
    if (chroma.enabled) {
      const chromaHits = await chroma.query(qEmb, topK);
      chromaHits.forEach((hit, idx) => {
        if (byId.has(hit.id)) {
          scoreMap.set(hit.id, (scoreMap.get(hit.id) || 0) + 0.8 / (idx + 2));
        }
      });
    }

    return [...scoreMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, topK)
      .map(([id, score]) => {
        const r = byId.get(id);
        if (!r) return null;
        return {
          id: r.id,
          category: r.category,
          key: r.key,
          content: r.content,
          importance: r.importance,
          score: Number(score.toFixed(3)),
        };
      })
      .filter(Boolean);
  }

  function stats() {
    const memCount = db.prepare("SELECT COUNT(*) as c FROM memories").get()?.c || 0;
    const sessCount = db.prepare("SELECT COUNT(*) as c FROM sessions").get()?.c || 0;
    const turnCount = db.prepare("SELECT COUNT(*) as c FROM turns").get()?.c || 0;
    return {
      backend: chroma.enabled ? "sqlite+fts5+chromadb" : "sqlite+fts5+vectors",
      dbPath: resolvedPath,
      chromaConnected: chroma.enabled,
      memoriesCount: memCount,
      sessionsCount: sessCount,
      turnsCount: turnCount,
    };
  }

  function close() {
    try { db.close(); } catch { /* ignore */ }
  }

  return {
    ensureSession,
    listSessions,
    saveTurn,
    getSessionHistory,
    summarizeSessionIfNeeded,
    addMemory,
    getMemoryById,
    listMemories,
    updateMemory,
    deleteMemory,
    retrieveContext,
    extractAndPersist(sessionId, userText, assistantText = "") {
      const facts = extractSelectiveFacts(userText, assistantText);
      const saved = [];
      for (const f of facts) {
        const item = addMemory({ ...f, sourceSession: sessionId });
        if (item) saved.push(item);
      }
      return saved;
    },
    stats,
    close,
  };
}
