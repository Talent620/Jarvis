/**
 * JARVIS 7.0 — Lokalny „Mózg Twoich Plików” (Offline SQLite FTS5 + pdftotext)
 *
 * Używa wbudowanego w Ubuntu `python3` (sqlite3 z FTS5 + unicode61 remove_diacritics 2 + bm25)
 * oraz `/usr/bin/pdftotext` — zero natywnych addonów C++, zero ryzyka SIGILL bez AVX2.
 * Bezpieczeństwo: twardy filtr plików wrażliwych (.env, klucze SSH, hasła, tokeny),
 * parametryzowane zapytania SQL przez JSON na stdin, ograniczenie I/O dla USB 3.0.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const SECRET_ENV_NAME_RE =
  /(?:_API_KEY|_API_KEYS|_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY|_PASSWD|^JARVIS_VAULT_|^TELEGRAM_BOT_TOKEN$|^GH_TOKEN$|^GITHUB_TOKEN$)/i;
const SECRET_ENV_VALUE_RE =
  /^(?:nvapi-|gsk_|xai-|csk-|mstrl_|sk-ant-|sk-or-v1-|AIza|tvly-|KGAT_|__jarvis_main_vault__:)/;

function buildSanitizedChildEnv(baseEnv = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(baseEnv || {})) {
    if (v === undefined || v === null) continue;
    if (SECRET_ENV_NAME_RE.test(k)) continue;
    if (SECRET_ENV_VALUE_RE.test(String(v).trim())) continue;
    out[k] = String(v);
  }
  return out;
}

const FTS5_RESERVED_OPS = new Set(["AND", "OR", "NOT", "NEAR"]);

/**
 * Oczyszcza surowe zapytanie użytkownika pod kątem bezpiecznej składni SQLite FTS5 MATCH:
 * usuwa operatory (`AND`, `OR`, `NOT`, `NEAR`), cudzysłowy, dwukropki, gwiazdki, nawiasy i `^`.
 */
function sanitizeFts5Query(rawQuery, maxTokens = 8) {
  const cleaned = String(rawQuery || "").replace(/["*:()^]+/g, " ").trim();
  const rawTokens = cleaned.match(/[0-9A-Za-z\u00C0-\u024F]{2,}/g) || [];
  const tokens = [];
  for (let i = 0; i < rawTokens.length && tokens.length < maxTokens; i += 1) {
    const t = rawTokens[i];
    if (FTS5_RESERVED_OPS.has(t.toUpperCase())) continue;
    tokens.push(t);
  }
  const andQuery = tokens.map((t) => `"${t}"*`).join(" AND ");
  const orQuery = tokens.map((t) => `"${t}"*`).join(" OR ");
  return { tokens, andQuery, orQuery };
}

const ALLOWED_EXTS = new Set([
  ".txt", ".md", ".pdf", ".csv", ".json", ".html", ".htm", ".xml",
  ".js", ".mjs", ".cjs", ".ts", ".tsx", ".py", ".sh",
  ".yml", ".yaml", ".ini", ".conf", ".log", ".sql",
  ".gcode", ".gco", ".kicad_sch", ".net",
]);

const SKIP_DIRS = new Set([
  ".git", "node_modules", ".cache", "__pycache__", "dist", "build", ".venv", "venv", ".next",
]);

const SENSITIVE_NAME_RE = /(^\.env(\.|$)|\.pem$|\.key$|\.p12$|\.pfx$|\.kdbx$|^id_rsa|^id_ed25519|^id_ecdsa|credential|secret|password|haslo|hasło|token|apikey|api_key|private[_-]?key)/i;

function isSensitivePath(filePath) {
  const norm = String(filePath || "").replace(/\\/g, "/");
  const parts = norm.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (SKIP_DIRS.has(part.toLowerCase()) && i < parts.length - 1) return true;
  }
  const base = parts[parts.length - 1] || "";
  return SENSITIVE_NAME_RE.test(base);
}

function defaultRoots() {
  const home = os.homedir();
  const candidates = ["Dokumenty", "Documents", "Pobrane", "Downloads", "Pulpit", "Desktop"];
  return candidates.map((d) => path.join(home, d)).filter((p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  });
}

function extractPdfText(filePath, maxChars = 32000, timeoutMs = 2200) {
  return new Promise((resolve) => {
    execFile(
      "pdftotext",
      ["-q", "-f", "1", "-l", "8", filePath, "-"],
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, encoding: "utf8", env: buildSanitizedChildEnv() },
      (err, stdout) => {
        if (err || !stdout) return resolve("");
        resolve(String(stdout).replace(/\s+/g, " ").trim().slice(0, maxChars));
      },
    );
  });
}

function readTextFileSafe(filePath, maxChars = 32000) {
  try {
    const buf = fs.readFileSync(filePath);
    const probeLen = Math.min(buf.length, 4096);
    for (let i = 0; i < probeLen; i++) {
      if (buf[i] === 0) return ""; // plik binarny
    }
    return buf.toString("utf8").replace(/\s+/g, " ").trim().slice(0, maxChars);
  } catch {
    return "";
  }
}

const PY_FTS_SCRIPT = [
  "import json, os, re, sqlite3, sys, time",
  "payload = json.load(sys.stdin)",
  "db_path = payload['dbPath']",
  "op = payload['op']",
  "os.makedirs(os.path.dirname(db_path), exist_ok=True)",
  "conn = sqlite3.connect(db_path, timeout=10.0)",
  "conn.execute('PRAGMA journal_mode=WAL')",
  "conn.execute('PRAGMA synchronous=NORMAL')",
  "conn.execute('CREATE TABLE IF NOT EXISTS docs_meta (path TEXT PRIMARY KEY, title TEXT, ext TEXT, size INTEGER, mtime_ms REAL, indexed_at INTEGER)')",
  "conn.execute(\"CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(path UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2')\")",
  "if op == 'meta':",
  "    rows = conn.execute('SELECT path, size, mtime_ms FROM docs_meta').fetchall()",
  "    out = {'ok': True, 'meta': {r[0]: [r[1], r[2]] for r in rows}}",
  "elif op == 'apply':",
  "    now_ms = int(time.time() * 1000)",
  "    for p in payload.get('removePaths', []):",
  "        conn.execute('DELETE FROM docs_meta WHERE path = ?', (p,))",
  "        conn.execute('DELETE FROM docs_fts WHERE path = ?', (p,))",
  "    for d in payload.get('upserts', []):",
  "        conn.execute('DELETE FROM docs_fts WHERE path = ?', (d['path'],))",
  "        conn.execute('INSERT INTO docs_fts (path, title, body) VALUES (?, ?, ?)', (d['path'], d['title'], d['body']))",
  "        conn.execute('INSERT OR REPLACE INTO docs_meta (path, title, ext, size, mtime_ms, indexed_at) VALUES (?, ?, ?, ?, ?, ?)', (d['path'], d['title'], d['ext'], d['size'], d['mtimeMs'], now_ms))",
  "    conn.commit()",
  "    total = conn.execute('SELECT COUNT(*) FROM docs_meta').fetchone()[0]",
  "    out = {'ok': True, 'totalIndexed': total}",
  "elif op == 'search':",
  "    q_raw = str(payload.get('query', '') or '').strip()",
  "    limit = max(1, min(30, int(payload.get('limit', 8) or 8)))",
  "    reserved = {'AND', 'OR', 'NOT', 'NEAR'}",
  "    pre_tokens = payload.get('tokens')",
  "    if isinstance(pre_tokens, list):",
  "        tokens = [str(t) for t in pre_tokens if len(str(t)) >= 2 and str(t).upper() not in reserved][:8]",
  "    else:",
  "        tokens = [t for t in re.findall(r'[0-9A-Za-z\\u00C0-\\u024F]{2,}', q_raw) if t.upper() not in reserved][:8]",
  "    if not tokens:",
  "        out = {'ok': True, 'results': []}",
  "    else:",
  "        fts_q = ' AND '.join('\"' + t.replace('\"', '') + '\"*' for t in tokens)",
  "        sql = \"SELECT f.path, f.title, m.ext, snippet(docs_fts, 2, '[', ']', '…', 14), m.size, m.mtime_ms, bm25(docs_fts, 2.0, 1.0) AS score FROM docs_fts f JOIN docs_meta m ON m.path = f.path WHERE docs_fts MATCH ? ORDER BY score LIMIT ?\"",
  "        rows = []",
  "        try:",
  "            rows = conn.execute(sql, (fts_q, limit)).fetchall()",
  "            if not rows and len(tokens) > 1:",
  "                fts_or = ' OR '.join('\"' + t.replace('\"', '') + '\"*' for t in tokens)",
  "                rows = conn.execute(sql, (fts_or, limit)).fetchall()",
  "        except sqlite3.OperationalError:",
  "            try:",
  "                fts_or = ' OR '.join('\"' + t.replace('\"', '') + '\"*' for t in tokens)",
  "                rows = conn.execute(sql, (fts_or, limit)).fetchall()",
  "            except sqlite3.OperationalError:",
  "                rows = []",
  "        out = {'ok': True, 'results': [{'path': r[0], 'title': r[1], 'ext': r[2], 'snippet': r[3] or '', 'size': r[4], 'mtimeMs': r[5], 'score': round(float(r[6]), 4)} for r in rows]}",
  "elif op == 'status':",
  "    row = conn.execute('SELECT COUNT(*), COALESCE(MAX(indexed_at), 0) FROM docs_meta').fetchone()",
  "    out = {'ok': True, 'totalDocs': int(row[0] or 0), 'lastIndexedAt': int(row[1] or 0)}",
  "else:",
  "    out = {'ok': False, 'error': 'unknown_op'}",
  "conn.close()",
  "print(json.dumps(out, ensure_ascii=False))",
].join("\n");

function runPyFts(payload, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const child = execFile(
      "python3",
      ["-c", PY_FTS_SCRIPT],
      { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, encoding: "utf8", env: buildSanitizedChildEnv() },
      (err, stdout, stderr) => {
        if (err) {
          return resolve({ ok: false, error: String((stderr || err.message || "python_fts_error")).slice(0, 240) });
        }
        try {
          resolve(JSON.parse(String(stdout || "{}")));
        } catch {
          resolve({ ok: false, error: "invalid_fts_json" });
        }
      },
    );
    if (child && child.stdin) {
      try {
        child.stdin.write(JSON.stringify(payload));
        child.stdin.end();
      } catch {
        /* ignore */
      }
    }
  });
}

function walkFiles(roots, maxFiles, maxFileBytes, maxDepth = 4) {
  const found = [];
  const seen = new Set();

  const walk = (dir, depth) => {
    if (found.length >= maxFiles || depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (let i = 0; i < entries.length; i++) {
      if (found.length >= maxFiles) break;
      const ent = entries[i];
      const name = ent.name;
      if (!name || name.startsWith(".env") || (name.startsWith(".") && name !== ".config")) continue;
      if (ent.isDirectory() && SKIP_DIRS.has(name.toLowerCase())) continue;
      const full = path.join(dir, name);
      if (seen.has(full) || isSensitivePath(full)) continue;
      seen.add(full);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(name).toLowerCase();
        if (!ALLOWED_EXTS.has(ext)) continue;
        try {
          const st = fs.statSync(full);
          if (st.size <= 0 || st.size > maxFileBytes) continue;
          found.push({ path: full, title: name, ext, size: st.size, mtimeMs: Math.round(st.mtimeMs) });
        } catch {
          /* ignore */
        }
      }
    }
  };

  for (let i = 0; i < roots.length; i++) {
    walk(roots[i], 0);
  }
  return found;
}

function createDocBrainFts5(opts = {}) {
  let hwLimits = { ftsMaxFiles: 600, ftsMaxPdfs: 40 };
  try {
    const { detectHardwareTier } = require("./hardware-tier.cjs");
    const hw = detectHardwareTier();
    if (hw && hw.ftsMaxFiles) hwLimits = hw;
  } catch {
    /* fallback Eco Legacy */
  }
  const dbPath = opts.dbPath || path.join(os.homedir(), ".config", "jarvis", "doc-brain-fts5.db");
  const baseRoots = Array.isArray(opts.roots) && opts.roots.length > 0 ? opts.roots : defaultRoots();
  const maxFileBytes = Number(opts.maxFileBytes) > 0 ? Number(opts.maxFileBytes) : 2 * 1024 * 1024;
  const maxFiles = Number(opts.maxFiles) > 0 ? Number(opts.maxFiles) : hwLimits.ftsMaxFiles;
  const maxPdfsPerRun = Number(opts.maxPdfsPerRun) > 0 ? Number(opts.maxPdfsPerRun) : hwLimits.ftsMaxPdfs;
  let runningIndex = null;

  async function ensureDirMode() {
    try {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    } catch {
      /* ignore */
    }
  }

  async function indexAll(callOpts = {}) {
    if (runningIndex) return runningIndex;
    const t0 = Date.now();
    const roots = Array.isArray(callOpts.roots) && callOpts.roots.length > 0 ? callOpts.roots : baseRoots;
    const force = Boolean(callOpts.force);

    runningIndex = (async () => {
      try {
        await ensureDirMode();
        const metaRes = await runPyFts({ dbPath, op: "meta" });
        const existing = metaRes && metaRes.ok && metaRes.meta ? metaRes.meta : {};
        const files = walkFiles(roots, maxFiles, maxFileBytes);
        const currentSet = new Set(files.map((f) => f.path));

        const removePaths = [];
        for (const p of Object.keys(existing)) {
          if (!currentSet.has(p) || isSensitivePath(p)) {
            removePaths.push(p);
          }
        }

        const upserts = [];
        let skippedUnchanged = 0;
        let pdfCount = 0;

        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const prev = existing[f.path];
          if (!force && Array.isArray(prev) && Number(prev[0]) === f.size && Math.round(Number(prev[1])) === f.mtimeMs) {
            skippedUnchanged += 1;
            continue;
          }
          let body = "";
          if (f.ext === ".pdf") {
            if (pdfCount >= maxPdfsPerRun) {
              skippedUnchanged += 1;
              continue;
            }
            pdfCount += 1;
            body = await extractPdfText(f.path, 32000, 2000);
          } else {
            body = readTextFileSafe(f.path, 32000);
          }
          if (!body) continue;
          upserts.push({
            path: f.path,
            title: f.title,
            ext: f.ext,
            size: f.size,
            mtimeMs: f.mtimeMs,
            body,
          });
        }

        const applyRes = await runPyFts({ dbPath, op: "apply", upserts, removePaths }, 25000);
        try {
          if (fs.existsSync(dbPath)) fs.chmodSync(dbPath, 0o600);
        } catch {
          /* ignore */
        }
        if (!applyRes.ok) {
          return { ok: false, error: applyRes.error || "index_apply_failed", durationMs: Date.now() - t0 };
        }
        return {
          ok: true,
          dbPath,
          roots,
          totalIndexed: Number(applyRes.totalIndexed) || 0,
          newlyIndexed: upserts.length,
          skippedUnchanged,
          removed: removePaths.length,
          pdfsParsed: pdfCount,
          durationMs: Math.max(1, Date.now() - t0),
        };
      } finally {
        runningIndex = null;
      }
    })();

    return runningIndex;
  }

  async function search(query, callOpts = {}) {
    const t0 = Date.now();
    const q = String(query || "").trim();
    if (!q) return { ok: true, query: "", durationMs: 0, results: [] };
    const safeQ = sanitizeFts5Query(q);
    if (!safeQ.tokens.length) return { ok: true, query: q, durationMs: Math.max(1, Date.now() - t0), results: [] };
    const limit = Math.max(1, Math.min(20, Number(callOpts.limit) || 8));
    const res = await runPyFts({ dbPath, op: "search", query: q, tokens: safeQ.tokens, limit }, 8000);
    if (!res.ok) {
      return { ok: false, query: q, durationMs: Date.now() - t0, results: [], error: res.error };
    }
    return {
      ok: true,
      query: q,
      durationMs: Math.max(1, Date.now() - t0),
      results: Array.isArray(res.results) ? res.results : [],
    };
  }

  async function status() {
    const res = await runPyFts({ dbPath, op: "status" }, 5000);
    return {
      ok: Boolean(res && res.ok),
      dbPath,
      totalDocs: Number(res && res.totalDocs) || 0,
      lastIndexedAt: Number(res && res.lastIndexedAt) || 0,
      roots: baseRoots,
      error: res && !res.ok ? res.error : undefined,
    };
  }

  async function indexSingleFile(filePath) {
    const t0 = Date.now();
    const resolved = path.resolve(String(filePath || ""));
    if (!resolved || isSensitivePath(resolved)) {
      return { ok: false, indexed: false, reason: "sensitive_or_empty", path: resolved };
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return { ok: false, indexed: false, reason: "unsupported_ext", path: resolved, ext };
    }
    let st;
    try {
      st = fs.statSync(resolved);
    } catch {
      return { ok: false, indexed: false, reason: "not_found", path: resolved };
    }
    if (!st.isFile() || st.size <= 0 || st.size > maxFileBytes) {
      return { ok: false, indexed: false, reason: "invalid_size", path: resolved, size: st.size };
    }
    await ensureDirMode();
    let body = "";
    if (ext === ".pdf") {
      body = await extractPdfText(resolved, 32000, 2500);
    } else {
      body = readTextFileSafe(resolved, 32000);
    }
    if (!body) {
      return { ok: false, indexed: false, reason: "empty_text", path: resolved, size: st.size };
    }
    const title = path.basename(resolved);
    const applyRes = await runPyFts({
      dbPath,
      op: "apply",
      upserts: [{
        path: resolved,
        title,
        ext,
        size: st.size,
        mtimeMs: Math.round(st.mtimeMs),
        body,
      }],
      removePaths: [],
    }, 10000);
    try {
      if (fs.existsSync(dbPath)) fs.chmodSync(dbPath, 0o600);
    } catch {
      /* ignore */
    }
    if (!applyRes || !applyRes.ok) {
      return { ok: false, indexed: false, reason: (applyRes && applyRes.error) || "apply_failed", path: resolved };
    }
    return {
      ok: true,
      indexed: true,
      path: resolved,
      title,
      ext,
      size: st.size,
      snippet: body.slice(0, 180),
      totalIndexed: Number(applyRes.totalIndexed) || 0,
      durationMs: Math.max(1, Date.now() - t0),
    };
  }

  return {
    indexAll,
    indexSingleFile,
    search,
    status,
    isSensitivePath,
    defaultRoots: baseRoots,
    dbPath,
  };
}

module.exports = {
  createDocBrainFts5,
  sanitizeFts5Query,
  isSensitivePath,
  defaultRoots,
};
