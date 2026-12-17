// JARVIS Omni-Owner v3.0 — Skarbiec Wiedzy (hybrydowe wyszukiwanie bez AVX2).
// FTS5 z tokenizerem `unicode61 tokenchars '-_./+'` (symbole techniczne jak E88L-RX-651 są jednym tokenem)
// + wektory feature hashing 256-wym. (Float32Array, L2) + fuzja RRF (k=60), opcjonalnie z boostem grafu.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { toAsyncDb } from "../core/sqliteQueue.mjs";
import { toJarvisUri } from "../core/paths.mjs";

export const EMBED_DIM = 256;
export const RRF_K = 60;
export const CHUNK_SIZE = 800;
export const TEXT_EXTENSIONS = Object.freeze([".md", ".txt", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".csv"]);
export const EXCLUDED_DIRS = Object.freeze(["node_modules", ".git", "dist", "build", "cache", "proc", "sys"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Wektory: feature hashing (FNV-1a 32-bit), słowa + trigramy znakowe, normalizacja L2.
// ---------------------------------------------------------------------------

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function foldText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l");
}

/** Tokeny techniczne: litery/cyfry + łączniki -_./+ wewnątrz tokenu (bez interpunkcji na końcach). */
export function techTokens(text) {
  const raw = foldText(text).match(/[\p{L}\p{N}][\p{L}\p{N}\-_./+]*/gu) || [];
  return raw.map((t) => t.replace(/[-_./+]+$/g, "")).filter(Boolean);
}

function addFeature(vec, feature, weight) {
  const h = fnv1a(feature);
  const idx = h % EMBED_DIM;
  const sign = (h >>> 16) & 1 ? 1 : -1;
  vec[idx] += sign * weight;
}

/** Osadzenie tekstu: Float32Array(256), L2 = 1 (lub wektor zerowy dla pustego tekstu). */
export function embedText(text) {
  const vec = new Float32Array(EMBED_DIM);
  for (const tok of techTokens(text)) {
    addFeature(vec, `w:${tok}`, 1);
    // Części tokenów złożonych (E88L-RX-651 → e88l, rx, 651) wzmacniają częściowe trafienia.
    const parts = tok.split(/[-_./+]+/).filter(Boolean);
    if (parts.length > 1) for (const p of parts) addFeature(vec, `p:${p}`, 0.5);
    const padded = `^${tok}$`;
    for (let i = 0; i + 3 <= padded.length; i++) addFeature(vec, `g:${padded.slice(i, i + 3)}`, 0.25);
  }
  let norm = 0;
  for (let i = 0; i < EMBED_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < EMBED_DIM; i++) vec[i] /= norm;
  return vec;
}

export function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function vecToBlob(v) {
  return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
}

function blobToVec(b) {
  const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return new Float32Array(copy.buffer);
}

// ---------------------------------------------------------------------------
// Chunking i zapytania FTS5
// ---------------------------------------------------------------------------

/** Podział na fragmenty ~800 znaków (granice akapitów, potem białe znaki). */
export function chunkText(text, size = CHUNK_SIZE) {
  const clean = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return [];
  const paras = clean.split(/\n{2,}/);
  const chunks = [];
  let cur = "";
  const pushHard = (p) => {
    let rest = p;
    while (rest.length > size) {
      let cut = rest.lastIndexOf(" ", size);
      if (cut < size * 0.5) cut = size;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    return rest;
  };
  for (const p of paras) {
    const para = p.trim();
    if (!para) continue;
    if ((cur ? cur.length + 2 : 0) + para.length <= size) {
      cur = cur ? `${cur}\n\n${para}` : para;
      continue;
    }
    if (cur) chunks.push(cur);
    cur = para.length > size ? pushHard(para) : para;
  }
  if (cur) chunks.push(cur);
  return chunks.filter(Boolean);
}

/** Tekst indeksowany w FTS: bez interpunkcji przyklejonej na końcach tokenów (np. „IRFZ44N.”). */
function ftsText(text) {
  return foldText(text).replace(/[-_./+]+(?=\s|$|[,;:!?()[\]{}"'])/g, " ");
}

/** Bezpieczne zapytanie MATCH: każdy token cytowany jako fraza + prefiks, łączone OR. */
export function buildFtsQuery(query) {
  const toks = [...new Set(techTokens(query))].slice(0, 24);
  if (!toks.length) return null;
  return toks.map((t) => `"${t.replace(/"/g, '""')}"${t.length >= 3 ? "*" : ""}`).join(" OR ");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv_documents (
  uri TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_date TEXT,
  mtime_ms INTEGER,
  size INTEGER,
  sha256 TEXT,
  kind TEXT,
  indexed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kv_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uri TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  vector BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kv_chunks_uri ON kv_chunks(uri);
CREATE VIRTUAL TABLE IF NOT EXISTS kv_fts USING fts5(
  body, title,
  tokenize = "unicode61 tokenchars '-_./+'"
);
`;

function titleFrom(text, fallback) {
  const m = /^\s*#{1,6}\s+(.+)$/m.exec(String(text || ""));
  return (m ? m[1] : fallback || "bez tytułu").trim().slice(0, 200);
}

function commandAvailable(cmd) {
  try {
    execFileSync(cmd, ["-v"], { stdio: "ignore", timeout: 3000 });
    return true;
  } catch (err) {
    return err && err.code !== "ENOENT";
  }
}

/** Ekstrakcja tekstu z pliku; { text } lub { skip: powód }. */
function extractText(file, ext) {
  if (TEXT_EXTENSIONS.includes(ext)) return { text: fs.readFileSync(file, "utf8"), kind: ext.slice(1) };
  if (ext === ".pdf") {
    if (!commandAvailable("pdftotext")) return { skip: "PDFTOTEXT_UNAVAILABLE: zainstaluj poppler-utils, aby indeksować PDF" };
    try {
      const text = execFileSync("pdftotext", ["-q", "-enc", "UTF-8", file, "-"], { encoding: "utf8", timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
      return { text, kind: "pdf" };
    } catch {
      return { skip: "PDF_EXTRACT_FAILED: nie udało się odczytać PDF" };
    }
  }
  if (ext === ".docx") {
    if (!commandAvailable("unzip")) return { skip: "UNZIP_UNAVAILABLE: zainstaluj unzip, aby indeksować DOCX" };
    try {
      const xml = execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8", timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
      const text = xml
        .replace(/<\/w:p>/g, "\n\n")
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<[^>]+>/g, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
      return { text, kind: "docx" };
    } catch {
      return { skip: "DOCX_EXTRACT_FAILED: nie udało się odczytać DOCX" };
    }
  }
  return { skip: "UNSUPPORTED_EXTENSION" };
}

export function createKnowledgeVault(dbIn) {
  const db = toAsyncDb(dbIn);

  async function init() {
    await db.exec(SCHEMA);
    return { ok: true };
  }

  function removeUriTx(tx, uri) {
    const ids = tx.all("SELECT id FROM kv_chunks WHERE uri = ?", uri);
    for (const { id } of ids) tx.run("DELETE FROM kv_fts WHERE rowid = ?", id);
    tx.run("DELETE FROM kv_chunks WHERE uri = ?", uri);
    tx.run("DELETE FROM kv_documents WHERE uri = ?", uri);
    return ids.length;
  }

  /** Indeksuje tekst pod danym URI (zastępuje poprzednią wersję dokumentu). */
  async function indexText({ uri, title, text, sourceDate, mtimeMs = null, size = null, sha256 = null, kind = "text" } = {}) {
    if (!uri) throw Object.assign(new Error("indexText wymaga uri."), { code: "INVALID_URI" });
    const chunks = chunkText(text);
    const docTitle = title || titleFrom(text, uri.split("/").pop());
    const date = sourceDate ? new Date(sourceDate).toISOString() : new Date().toISOString();
    const digest = sha256 || crypto.createHash("sha256").update(String(text || "")).digest("hex");
    return db.transaction((tx) => {
      removeUriTx(tx, uri);
      tx.run(
        "INSERT INTO kv_documents (uri, title, source_date, mtime_ms, size, sha256, kind, indexed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        uri,
        docTitle,
        date,
        mtimeMs,
        size,
        digest,
        kind,
        new Date().toISOString(),
      );
      chunks.forEach((chunk, i) => {
        const r = tx.run(
          "INSERT INTO kv_chunks (uri, chunk_index, text, vector) VALUES (?, ?, ?, ?)",
          uri,
          i,
          chunk,
          vecToBlob(embedText(`${docTitle}\n${chunk}`)),
        );
        tx.run("INSERT INTO kv_fts (rowid, body, title) VALUES (?, ?, ?)", Number(r.lastInsertRowid), ftsText(chunk), ftsText(docTitle));
      });
      return { uri, title: docTitle, chunks: chunks.length };
    });
  }

  async function removeUri(uri) {
    const removed = await db.transaction((tx) => removeUriTx(tx, uri));
    return { ok: true, removedChunks: removed };
  }

  /**
   * Przyrostowe indeksowanie katalogu (mtime + rozmiar → sha256). Pomija katalogi wykluczone i dowiązania.
   * @param {string} dir
   * @param {{ root?: string, prune?: boolean, maxFileBytes?: number }} opts
   */
  async function indexDirectory(dir, { root, prune = true, maxFileBytes = MAX_FILE_BYTES } = {}) {
    const base = path.resolve(dir);
    const result = { indexed: 0, unchanged: 0, skipped: [], removed: 0, files: 0 };
    const seen = new Set();
    const uriOf = (abs) => {
      if (root) {
        try {
          return toJarvisUri(root, abs);
        } catch {}
      }
      return `file://${abs}`;
    };
    const stack = [base];
    while (stack.length) {
      const cur = stack.pop();
      let entries;
      try {
        entries = fs.readdirSync(cur, { withFileTypes: true });
      } catch {
        result.skipped.push({ path: cur, reason: "DIR_UNREADABLE" });
        continue;
      }
      for (const e of entries) {
        const abs = path.join(cur, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) {
          if (!EXCLUDED_DIRS.includes(e.name)) stack.push(abs);
          continue;
        }
        if (!e.isFile()) continue;
        const ext = path.extname(e.name).toLowerCase();
        if (!TEXT_EXTENSIONS.includes(ext) && ext !== ".pdf" && ext !== ".docx") continue;
        result.files += 1;
        const uri = uriOf(abs);
        seen.add(uri);
        let st;
        try {
          st = fs.statSync(abs);
        } catch {
          result.skipped.push({ path: abs, reason: "STAT_FAILED" });
          continue;
        }
        if (st.size > maxFileBytes) {
          result.skipped.push({ path: abs, reason: "FILE_TOO_LARGE" });
          continue;
        }
        const prev = await db.get("SELECT mtime_ms, size, sha256 FROM kv_documents WHERE uri = ?", uri);
        const mtimeMs = Math.floor(st.mtimeMs);
        if (prev && prev.mtime_ms === mtimeMs && prev.size === st.size) {
          result.unchanged += 1;
          continue;
        }
        const digest = crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
        if (prev && prev.sha256 === digest) {
          await db.run("UPDATE kv_documents SET mtime_ms = ?, size = ? WHERE uri = ?", mtimeMs, st.size, uri);
          result.unchanged += 1;
          continue;
        }
        const ex = extractText(abs, ext);
        if (ex.skip) {
          result.skipped.push({ path: abs, reason: ex.skip });
          continue;
        }
        await indexText({
          uri,
          title: titleFrom(ex.text, e.name),
          text: ex.text,
          sourceDate: st.mtime,
          mtimeMs,
          size: st.size,
          sha256: digest,
          kind: ex.kind,
        });
        result.indexed += 1;
      }
    }
    if (prune) {
      const prefix = uriOf(base);
      const docs = await db.all("SELECT uri FROM kv_documents WHERE uri = ? OR uri LIKE ? ESCAPE '\\'", prefix, `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`);
      for (const { uri } of docs) {
        if (!seen.has(uri)) {
          await removeUri(uri);
          result.removed += 1;
        }
      }
    }
    return result;
  }

  /**
   * Wyszukiwanie hybrydowe: BM25 (FTS5) + cosinus (feature hashing) [+ lista URI z grafu], fuzja RRF k=60.
   * @param {string} query
   * @param {{ limit?: number, graphUris?: string[], candidates?: number }} opts
   */
  async function search(query, { limit = 8, graphUris = [], candidates = 50 } = {}) {
    const started = performance.now();
    const fused = new Map();
    const add = (id, list, rank) => {
      const e = fused.get(id) || { id, score: 0, ranks: {} };
      e.score += 1 / (RRF_K + rank);
      e.ranks[list] = rank;
      fused.set(id, e);
    };
    const match = buildFtsQuery(query);
    let bm25Rows = [];
    if (match) {
      bm25Rows = await db.all("SELECT rowid AS id, bm25(kv_fts) AS score FROM kv_fts WHERE kv_fts MATCH ? ORDER BY score LIMIT ?", match, candidates);
      bm25Rows.forEach((r, i) => add(r.id, "bm25", i + 1));
    }
    const qv = embedText(query);
    const vecRows = await db.all("SELECT id, uri, vector FROM kv_chunks");
    const scored = [];
    for (const r of vecRows) {
      const c = cosine(qv, blobToVec(r.vector));
      if (c > 0.1) scored.push({ id: r.id, uri: r.uri, c });
    }
    scored.sort((a, b) => b.c - a.c);
    scored.slice(0, candidates).forEach((r, i) => add(r.id, "vector", i + 1));
    if (graphUris && graphUris.length) {
      const rankByUri = new Map(graphUris.map((u, i) => [u, i + 1]));
      for (const r of vecRows) {
        const rank = rankByUri.get(r.uri);
        if (rank) add(r.id, "graph", rank);
      }
    }
    const top = [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit);
    const results = [];
    for (const f of top) {
      const row = await db.get(
        "SELECT c.id, c.uri, c.chunk_index, c.text, d.title, d.source_date FROM kv_chunks c JOIN kv_documents d ON d.uri = c.uri WHERE c.id = ?",
        f.id,
      );
      if (!row) continue;
      const citation = { uri: row.uri, title: row.title, sourceDate: row.source_date, chunk: row.text };
      results.push({
        chunkId: row.id,
        uri: row.uri,
        title: row.title,
        sourceDate: row.source_date,
        chunkIndex: row.chunk_index,
        chunk: row.text,
        score: Number(f.score.toFixed(6)),
        ranks: f.ranks,
        citation,
      });
    }
    return Object.assign(results, { tookMs: performance.now() - started, ftsQuery: match });
  }

  async function stats() {
    const d = await db.get("SELECT COUNT(*) AS n FROM kv_documents");
    const c = await db.get("SELECT COUNT(*) AS n FROM kv_chunks");
    const f = await db.get("SELECT COUNT(*) AS n FROM kv_fts");
    return { documents: d.n, chunks: c.n, ftsRows: f.n, dim: EMBED_DIM };
  }

  return { init, indexText, indexDirectory, search, stats, removeUri };
}
