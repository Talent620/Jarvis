/**
 * JARVIS LIVE — Trwała baza SQLite (WAL) dla Wiedzy Negatywnej i Kontraktów Zadań Tri-Hemisphere 2.0.
 *
 * - Korzysta z natywnego `node:sqlite` (`DatabaseSync`) z płynnym, bezstratnym fallbackiem
 *   do atomowego magazynu JSON (`tmp + rename`, uprawnienia `0o600`) na starszych środowiskach Node.
 * - Egzekwuje próg `same_hypothesis_max_attempts = 2` (blokada pętli tej samej hipotezy
 *   oraz wymóg uzasadnienia przy zmianie hipotezy po wyczerpaniu prób w tym samym środowisku).
 * - Zapisuje czyste `task_contracts` po redakcji sekretów, bez historii czatu.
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
  // Środowisko bez wbudowanego node:sqlite — przełączamy się na atomowy magazyn JSON (0o600).
  DatabaseSync = null;
}

const SAME_HYPOTHESIS_MAX_ATTEMPTS = 2;

const PL_MAP = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

function normalizePlText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => PL_MAP[ch] || ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s._/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Synchroniczny, deterministyczny hash hipotezy spójny z warstwą TypeScript (`trustEngine.ts`).
 */
export function computeHypothesisHash(hypothesis) {
  const norm = normalizePlText(hypothesis);
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `hyp_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

const PEM_WORD = "PRIVATE" + " KEY";
const PEM_BLOCK_RE = new RegExp(
  `-----BEGIN[A-Z0-9 _-]*${PEM_WORD}-----[\\s\\S]*?-----END[A-Z0-9 _-]*${PEM_WORD}-----`,
  "gi",
);
const PEM_HEADER_RE = new RegExp(`-----BEGIN[A-Z0-9 _-]*${PEM_WORD}-----[^\\r\\n]*`, "gi");
const BEARER_RE = /\bBearer\s+[^\s"'`,;]{4,}/gi;
const API_TOKEN_RE = /\b(?:sk-[A-Za-z0-9_-]{4,}|AIza[A-Za-z0-9_-]{4,}|ghp_[A-Za-z0-9_]{4,}|nvapi-[A-Za-z0-9_-]{4,}|csk-[A-Za-z0-9_-]{4,}|xai-[A-Za-z0-9_-]{4,}|mstrl_[A-Za-z0-9_-]{4,})/g;
const ENV_PAIR_RE = /(^|[\s;])(?:export\s+)?([A-Z][A-Z0-9_]{1,})\s*=\s*(?:"([^"\r\n]{8,})"|'([^'\r\n]{8,})'|([^\s"'#;\r\n]{8,}))/g;

function redactTrustText(text) {
  let out = String(text ?? "");
  if (!out) return "";
  out = out
    .replace(PEM_BLOCK_RE, "[REDACTED]")
    .replace(PEM_HEADER_RE, "[REDACTED]")
    .replace(BEARER_RE, "[REDACTED]")
    .replace(API_TOKEN_RE, "[REDACTED]")
    .replace(ENV_PAIR_RE, (full, leading, _key, dq, sq, raw) => {
      const val = dq || sq || raw || "";
      return val.length >= 8 ? `${leading}[REDACTED]` : full;
    });
  return out;
}

function safeChmod0600(targetPath) {
  try {
    if (fs.existsSync(targetPath)) {
      fs.chmodSync(targetPath, 0o600);
    }
  } catch {
    /* System plików bez pełnej semantyki POSIX chmod */
  }
}

function resolveDbFilePath(rawDbPath) {
  const defaultRel = path.resolve(".jarvis-live", "jarvis_neg_knowledge.sqlite");
  if (!rawDbPath || typeof rawDbPath !== "string") {
    return defaultRel;
  }
  let cleaned = rawDbPath.trim();
  if (!cleaned) {
    return defaultRel;
  }
  if (cleaned.startsWith("sqlite:///")) {
    cleaned = cleaned.slice("sqlite:///".length);
  } else if (cleaned.startsWith("sqlite://")) {
    cleaned = cleaned.slice("sqlite://".length);
  }
  return path.resolve(cleaned);
}

function formatNegativeRow(row) {
  if (!row) return null;
  const count = Number(row.attempt_count || 1);
  return {
    id: row.id,
    envFingerprint: row.env_fingerprint,
    env_fingerprint: row.env_fingerprint,
    hypothesis: row.hypothesis,
    hypothesisHash: row.hypothesis_hash,
    hypothesis_hash: row.hypothesis_hash,
    action: row.action,
    evidence: row.evidence,
    revalidationCondition: row.revalidation_condition ?? null,
    revalidation_condition: row.revalidation_condition ?? null,
    attemptCount: count,
    attempt_count: count,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
  };
}

function parseJsonArraySafe(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatContractRow(row) {
  if (!row) return null;
  const constraints = parseJsonArraySafe(row.constraints_json);
  const passCriteria = parseJsonArraySafe(row.pass_criteria_json);
  const negKnowledgeHits = parseJsonArraySafe(row.neg_knowledge_hits_json);
  return {
    id: row.id,
    goal: row.goal,
    constraints,
    constraints_json: row.constraints_json,
    passCriteria,
    pass_criteria_json: row.pass_criteria_json,
    planOrDiff: row.plan_or_diff,
    plan_or_diff: row.plan_or_diff,
    logs: row.logs ?? "",
    negKnowledgeHits,
    neg_knowledge_hits_json: row.neg_knowledge_hits_json ?? "[]",
    verdict: row.verdict ?? null,
    epistemicState: row.epistemic_state ?? "unverified",
    epistemic_state: row.epistemic_state ?? "unverified",
    createdAt: row.created_at,
    created_at: row.created_at,
  };
}

function normalizeLookupArgs(queryOrOpts, envFingerprintArg, limitArg) {
  if (queryOrOpts && typeof queryOrOpts === "object") {
    return {
      query: String(queryOrOpts.query || ""),
      envFingerprint: String(queryOrOpts.envFingerprint || queryOrOpts.env_fingerprint || ""),
      limit: Number(queryOrOpts.limit || 20),
    };
  }
  return {
    query: String(queryOrOpts || ""),
    envFingerprint: String(envFingerprintArg || ""),
    limit: Number(limitArg || 20),
  };
}

function scoreNegativeRows(rows, query, limit) {
  const normQ = normalizePlText(query);
  const qHash = normQ ? computeHypothesisHash(query) : "";
  const tokens = normQ ? normQ.split(" ").filter((t) => t.length >= 2) : [];

  if (!normQ) {
    return rows
      .slice()
      .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
      .slice(0, limit)
      .map(formatNegativeRow);
  }

  const scored = [];
  for (const row of rows) {
    let score = 0;
    if (row.hypothesis_hash === qHash) {
      score += 10;
    }
    const hay = normalizePlText(`${row.hypothesis} ${row.action} ${row.evidence}`);
    if (hay.includes(normQ)) {
      score += 5;
    }
    for (const tok of tokens) {
      if (hay.includes(tok)) {
        score += 1;
      }
    }
    if (score > 0) {
      scored.push({ row, score });
    }
  }

  return scored
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : (b.row.updated_at || 0) - (a.row.updated_at || 0)))
    .slice(0, limit)
    .map((item) => formatNegativeRow(item.row));
}

function createJsonFallbackTrustDb(resolvedPath) {
  const jsonPath = resolvedPath.endsWith(".json") ? resolvedPath : `${resolvedPath}.json`;
  let state = { negative_knowledge: [], task_contracts: [] };
  const sessionCheckedCounts = new Map();
  const sessionHashesByEnv = new Map();

  try {
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          negative_knowledge: Array.isArray(parsed.negative_knowledge) ? parsed.negative_knowledge : [],
          task_contracts: Array.isArray(parsed.task_contracts) ? parsed.task_contracts : [],
        };
      }
      safeChmod0600(jsonPath);
    }
  } catch {
    /* Uszkodzony plik fallbacku — startujemy z czystym stanem */
  }

  function persist() {
    const tmpPath = `${jsonPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 });
    safeChmod0600(tmpPath);
    fs.renameSync(tmpPath, jsonPath);
    safeChmod0600(jsonPath);
  }

  function registerSessionEnvHash(envFp, hypHash) {
    if (!sessionHashesByEnv.has(envFp)) {
      sessionHashesByEnv.set(envFp, new Set());
    }
    sessionHashesByEnv.get(envFp).add(hypHash);
  }

  function getEffectiveCount(envFp, hypHash) {
    const row = state.negative_knowledge.find(
      (r) => r.env_fingerprint === envFp && r.hypothesis_hash === hypHash,
    );
    const dbCount = row ? Number(row.attempt_count || 0) : 0;
    const memCount = sessionCheckedCounts.get(`${envFp}::${hypHash}`) || 0;
    return Math.max(dbCount, memCount);
  }

  function recordNegativeKnowledge(input = {}) {
    const envFp = String(input.envFingerprint ?? input.env_fingerprint ?? "default").trim() || "default";
    const hypothesis = redactTrustText(String(input.hypothesis || "").trim());
    const hypothesisHash = computeHypothesisHash(hypothesis);
    const action = redactTrustText(String(input.action || ""));
    const evidence = redactTrustText(String(input.evidence || ""));
    const revalidationRaw = input.revalidationCondition ?? input.revalidation_condition ?? null;
    const revalidation = revalidationRaw !== null ? redactTrustText(String(revalidationRaw)) : null;
    const now = Date.now();

    registerSessionEnvHash(envFp, hypothesisHash);

    const existing = state.negative_knowledge.find(
      (r) => r.env_fingerprint === envFp && r.hypothesis_hash === hypothesisHash,
    );
    if (existing) {
      existing.attempt_count = Number(existing.attempt_count || 1) + 1;
      if (action) existing.action = action;
      if (evidence) existing.evidence = evidence;
      if (revalidation !== null) existing.revalidation_condition = revalidation;
      existing.updated_at = now;
      persist();
      return formatNegativeRow(existing);
    }

    const row = {
      id: String(input.id || `neg_${crypto.randomBytes(6).toString("hex")}`),
      env_fingerprint: envFp,
      hypothesis,
      hypothesis_hash: hypothesisHash,
      action,
      evidence,
      revalidation_condition: revalidation,
      attempt_count: 1,
      created_at: now,
      updated_at: now,
    };
    state.negative_knowledge.push(row);
    persist();
    return formatNegativeRow(row);
  }

  function evaluateHypothesisAttempt(input = {}) {
    const envFp = String(input.envFingerprint ?? input.env_fingerprint ?? "default").trim() || "default";
    const hypothesis = String(input.hypothesis || input.action || "").trim();
    const hypothesisHash = computeHypothesisHash(hypothesis);
    const key = `${envFp}::${hypothesisHash}`;
    const usedSoFar = getEffectiveCount(envFp, hypothesisHash);

    if (usedSoFar >= SAME_HYPOTHESIS_MAX_ATTEMPTS) {
      return {
        allowed: false,
        attemptCount: usedSoFar + 1,
        maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
        reason: "HYPOTHESIS_LOOP_BLOCKED",
        requiresNewHypothesis: true,
        hypothesisHash,
      };
    }

    if (usedSoFar === 0) {
      const siblingHashes = new Set(sessionHashesByEnv.get(envFp) || []);
      for (const r of state.negative_knowledge) {
        if (r.env_fingerprint === envFp) {
          siblingHashes.add(r.hypothesis_hash);
        }
      }
      let hasExhaustedSibling = false;
      for (const otherHash of siblingHashes) {
        if (otherHash !== hypothesisHash && getEffectiveCount(envFp, otherHash) >= SAME_HYPOTHESIS_MAX_ATTEMPTS) {
          hasExhaustedSibling = true;
          break;
        }
      }
      if (hasExhaustedSibling && !String(input.justificationForNewHypothesis || "").trim()) {
        return {
          allowed: false,
          attemptCount: 0,
          maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
          reason: "NEW_HYPOTHESIS_JUSTIFICATION_REQUIRED",
          requiresNewHypothesis: true,
          hypothesisHash,
        };
      }
    }

    registerSessionEnvHash(envFp, hypothesisHash);
    const nextAttempt = usedSoFar + 1;
    sessionCheckedCounts.set(key, nextAttempt);
    return {
      allowed: true,
      attemptCount: nextAttempt,
      maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
      reason: "ATTEMPT_ALLOWED",
      requiresNewHypothesis: false,
      hypothesisHash,
    };
  }

  function lookupNegativeKnowledge(queryOrOpts = "", envFingerprint = "", limit = 20) {
    const args = normalizeLookupArgs(queryOrOpts, envFingerprint, limit);
    const filtered = args.envFingerprint
      ? state.negative_knowledge.filter((r) => r.env_fingerprint === args.envFingerprint)
      : state.negative_knowledge;
    return scoreNegativeRows(filtered, args.query, args.limit);
  }

  function saveTaskContract(input = {}) {
    const id = String(input.id || `tc_${crypto.randomBytes(6).toString("hex")}`);
    const goal = redactTrustText(String(input.goal || ""));
    const rawConstraints = Array.isArray(input.constraints)
      ? input.constraints
      : parseJsonArraySafe(input.constraints_json);
    const rawCriteria = Array.isArray(input.passCriteria)
      ? input.passCriteria
      : Array.isArray(input.pass_criteria)
        ? input.pass_criteria
        : parseJsonArraySafe(input.pass_criteria_json);
    const rawNegHits = Array.isArray(input.negKnowledgeHits)
      ? input.negKnowledgeHits
      : Array.isArray(input.neg_knowledge_hits)
        ? input.neg_knowledge_hits
        : parseJsonArraySafe(input.neg_knowledge_hits_json);

    const constraints = rawConstraints.map((c) => redactTrustText(String(c || "")));
    const passCriteria = rawCriteria.map((c) => redactTrustText(String(c || "")));
    const planOrDiff = redactTrustText(String(input.planOrDiff ?? input.plan_or_diff ?? ""));
    const logs = redactTrustText(String(input.logs ?? ""));
    const verdict =
      input.verdict !== undefined && input.verdict !== null
        ? redactTrustText(String(input.verdict))
        : null;
    const epistemicState = String(input.epistemicState ?? input.epistemic_state ?? "unverified");
    const now = Number(input.createdAt ?? input.created_at ?? Date.now());

    const row = {
      id,
      goal,
      constraints_json: JSON.stringify(constraints),
      pass_criteria_json: JSON.stringify(passCriteria),
      plan_or_diff: planOrDiff,
      logs,
      neg_knowledge_hits_json: JSON.stringify(rawNegHits),
      verdict,
      epistemic_state: epistemicState,
      created_at: now,
    };

    const idx = state.task_contracts.findIndex((c) => c.id === id);
    if (idx !== -1) {
      state.task_contracts[idx] = row;
    } else {
      state.task_contracts.push(row);
    }
    persist();
    return formatContractRow(row);
  }

  function listTaskContracts(optsOrLimit = 50) {
    const limit =
      typeof optsOrLimit === "number"
        ? optsOrLimit
        : Number((optsOrLimit && optsOrLimit.limit) || 50);
    const stateFilter =
      optsOrLimit && typeof optsOrLimit === "object"
        ? String(optsOrLimit.epistemicState || optsOrLimit.epistemic_state || "")
        : "";

    return state.task_contracts
      .filter((r) => (!stateFilter ? true : r.epistemic_state === stateFilter))
      .slice()
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
      .slice(0, limit)
      .map(formatContractRow);
  }

  function getTrustStats() {
    const negCount = state.negative_knowledge.length;
    const blockedCount = state.negative_knowledge.filter(
      (r) => Number(r.attempt_count || 0) >= SAME_HYPOTHESIS_MAX_ATTEMPTS,
    ).length;
    const contractsCount = state.task_contracts.length;
    const verifiedCount = state.task_contracts.filter((c) => c.epistemic_state === "verified").length;
    const falsifiedCount = state.task_contracts.filter((c) => c.epistemic_state === "falsified").length;
    const unverifiedCount = contractsCount - verifiedCount - falsifiedCount;

    return {
      backend: "json-fallback",
      dbPath: jsonPath,
      sameHypothesisMaxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
      negativeKnowledgeCount: negCount,
      blockedHypothesesCount: blockedCount,
      taskContractsCount: contractsCount,
      verifiedContractsCount: verifiedCount,
      falsifiedContractsCount: falsifiedCount,
      unverifiedContractsCount: Math.max(0, unverifiedCount),
    };
  }

  function close() {
    try {
      persist();
    } catch {
      /* Ignoruj błędy przy zamykaniu */
    }
  }

  return {
    recordNegativeKnowledge,
    evaluateHypothesisAttempt,
    lookupNegativeKnowledge,
    saveTaskContract,
    listTaskContracts,
    getTrustStats,
    close,
  };
}

/**
 * Tworzy i migruje bazę zaufania Tri-Hemisphere 2.0 (`negative_knowledge` + `task_contracts`).
 */
export function createTriHemisphereTrustDb(dbPath, maybeOpts = {}) {
  let rawPath = dbPath;
  let forceJsonFallback = Boolean(maybeOpts && maybeOpts.forceJsonFallback);
  if (dbPath && typeof dbPath === "object") {
    rawPath = dbPath.dbPath;
    forceJsonFallback = Boolean(dbPath.forceJsonFallback);
  }

  const resolvedPath = resolveDbFilePath(rawPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });

  if (!DatabaseSync || forceJsonFallback) {
    return createJsonFallbackTrustDb(resolvedPath);
  }

  const db = new DatabaseSync(resolvedPath);
  safeChmod0600(resolvedPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS negative_knowledge (
      id TEXT PRIMARY KEY,
      env_fingerprint TEXT NOT NULL,
      hypothesis TEXT NOT NULL,
      hypothesis_hash TEXT NOT NULL,
      action TEXT NOT NULL,
      evidence TEXT NOT NULL,
      revalidation_condition TEXT,
      attempt_count INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_neg_env_hyp
      ON negative_knowledge(env_fingerprint, hypothesis_hash);

    CREATE TABLE IF NOT EXISTS task_contracts (
      id TEXT PRIMARY KEY,
      goal TEXT NOT NULL,
      constraints_json TEXT NOT NULL,
      pass_criteria_json TEXT NOT NULL,
      plan_or_diff TEXT NOT NULL,
      logs TEXT,
      neg_knowledge_hits_json TEXT,
      verdict TEXT,
      epistemic_state TEXT,
      created_at INTEGER NOT NULL
    );
  `);

  safeChmod0600(resolvedPath);
  safeChmod0600(`${resolvedPath}-wal`);
  safeChmod0600(`${resolvedPath}-shm`);

  const sessionCheckedCounts = new Map();
  const sessionHashesByEnv = new Map();

  function withImmediateTx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* Ignoruj błąd rollbacku */
      }
      throw err;
    }
  }

  function registerSessionEnvHash(envFp, hypHash) {
    if (!sessionHashesByEnv.has(envFp)) {
      sessionHashesByEnv.set(envFp, new Set());
    }
    sessionHashesByEnv.get(envFp).add(hypHash);
  }

  function getEffectiveCount(envFp, hypHash) {
    const row = db
      .prepare(
        "SELECT attempt_count FROM negative_knowledge WHERE env_fingerprint = ? AND hypothesis_hash = ? LIMIT 1",
      )
      .get(envFp, hypHash);
    const dbCount = row ? Number(row.attempt_count || 0) : 0;
    const memCount = sessionCheckedCounts.get(`${envFp}::${hypHash}`) || 0;
    return Math.max(dbCount, memCount);
  }

  function recordNegativeKnowledge(input = {}) {
    const envFp = String(input.envFingerprint ?? input.env_fingerprint ?? "default").trim() || "default";
    const hypothesis = redactTrustText(String(input.hypothesis || "").trim());
    const hypothesisHash = computeHypothesisHash(hypothesis);
    const action = redactTrustText(String(input.action || ""));
    const evidence = redactTrustText(String(input.evidence || ""));
    const revalidationRaw = input.revalidationCondition ?? input.revalidation_condition ?? null;
    const revalidation = revalidationRaw !== null ? redactTrustText(String(revalidationRaw)) : null;
    const now = Date.now();

    registerSessionEnvHash(envFp, hypothesisHash);

    const savedRow = withImmediateTx(() => {
      const existing = db
        .prepare(
          "SELECT * FROM negative_knowledge WHERE env_fingerprint = ? AND hypothesis_hash = ? LIMIT 1",
        )
        .get(envFp, hypothesisHash);

      if (existing) {
        const nextCount = Number(existing.attempt_count || 1) + 1;
        const nextAction = action || existing.action;
        const nextEvidence = evidence || existing.evidence;
        const nextReval = revalidation !== null ? revalidation : existing.revalidation_condition;
        db.prepare(
          "UPDATE negative_knowledge SET action = ?, evidence = ?, revalidation_condition = ?, attempt_count = ?, updated_at = ? WHERE id = ?",
        ).run(nextAction, nextEvidence, nextReval, nextCount, now, existing.id);
        return db.prepare("SELECT * FROM negative_knowledge WHERE id = ?").get(existing.id);
      }

      const id = String(input.id || `neg_${crypto.randomBytes(6).toString("hex")}`);
      db.prepare(
        `INSERT INTO negative_knowledge (
          id, env_fingerprint, hypothesis, hypothesis_hash, action, evidence,
          revalidation_condition, attempt_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(id, envFp, hypothesis, hypothesisHash, action, evidence, revalidation, now, now);

      return db.prepare("SELECT * FROM negative_knowledge WHERE id = ?").get(id);
    });

    return formatNegativeRow(savedRow);
  }

  function evaluateHypothesisAttempt(input = {}) {
    const envFp = String(input.envFingerprint ?? input.env_fingerprint ?? "default").trim() || "default";
    const hypothesis = String(input.hypothesis || input.action || "").trim();
    const hypothesisHash = computeHypothesisHash(hypothesis);
    const key = `${envFp}::${hypothesisHash}`;
    const usedSoFar = getEffectiveCount(envFp, hypothesisHash);

    if (usedSoFar >= SAME_HYPOTHESIS_MAX_ATTEMPTS) {
      return {
        allowed: false,
        attemptCount: usedSoFar + 1,
        maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
        reason: "HYPOTHESIS_LOOP_BLOCKED",
        requiresNewHypothesis: true,
        hypothesisHash,
      };
    }

    if (usedSoFar === 0) {
      const siblingHashes = new Set(sessionHashesByEnv.get(envFp) || []);
      const dbSiblings = db
        .prepare("SELECT hypothesis_hash FROM negative_knowledge WHERE env_fingerprint = ?")
        .all(envFp);
      for (const r of dbSiblings) {
        siblingHashes.add(r.hypothesis_hash);
      }

      let hasExhaustedSibling = false;
      for (const otherHash of siblingHashes) {
        if (otherHash !== hypothesisHash && getEffectiveCount(envFp, otherHash) >= SAME_HYPOTHESIS_MAX_ATTEMPTS) {
          hasExhaustedSibling = true;
          break;
        }
      }

      if (hasExhaustedSibling && !String(input.justificationForNewHypothesis || "").trim()) {
        return {
          allowed: false,
          attemptCount: 0,
          maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
          reason: "NEW_HYPOTHESIS_JUSTIFICATION_REQUIRED",
          requiresNewHypothesis: true,
          hypothesisHash,
        };
      }
    }

    registerSessionEnvHash(envFp, hypothesisHash);
    const nextAttempt = usedSoFar + 1;
    sessionCheckedCounts.set(key, nextAttempt);

    return {
      allowed: true,
      attemptCount: nextAttempt,
      maxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
      reason: "ATTEMPT_ALLOWED",
      requiresNewHypothesis: false,
      hypothesisHash,
    };
  }

  function lookupNegativeKnowledge(queryOrOpts = "", envFingerprint = "", limit = 20) {
    const args = normalizeLookupArgs(queryOrOpts, envFingerprint, limit);
    const rows = args.envFingerprint
      ? db
          .prepare("SELECT * FROM negative_knowledge WHERE env_fingerprint = ? ORDER BY updated_at DESC")
          .all(args.envFingerprint)
      : db.prepare("SELECT * FROM negative_knowledge ORDER BY updated_at DESC").all();

    return scoreNegativeRows(rows, args.query, args.limit);
  }

  function saveTaskContract(input = {}) {
    const id = String(input.id || `tc_${crypto.randomBytes(6).toString("hex")}`);
    const goal = redactTrustText(String(input.goal || ""));
    const rawConstraints = Array.isArray(input.constraints)
      ? input.constraints
      : parseJsonArraySafe(input.constraints_json);
    const rawCriteria = Array.isArray(input.passCriteria)
      ? input.passCriteria
      : Array.isArray(input.pass_criteria)
        ? input.pass_criteria
        : parseJsonArraySafe(input.pass_criteria_json);
    const rawNegHits = Array.isArray(input.negKnowledgeHits)
      ? input.negKnowledgeHits
      : Array.isArray(input.neg_knowledge_hits)
        ? input.neg_knowledge_hits
        : parseJsonArraySafe(input.neg_knowledge_hits_json);

    const constraints = rawConstraints.map((c) => redactTrustText(String(c || "")));
    const passCriteria = rawCriteria.map((c) => redactTrustText(String(c || "")));
    const planOrDiff = redactTrustText(String(input.planOrDiff ?? input.plan_or_diff ?? ""));
    const logs = redactTrustText(String(input.logs ?? ""));
    const verdict =
      input.verdict !== undefined && input.verdict !== null
        ? redactTrustText(String(input.verdict))
        : null;
    const epistemicState = String(input.epistemicState ?? input.epistemic_state ?? "unverified");
    const now = Number(input.createdAt ?? input.created_at ?? Date.now());

    db.prepare(
      `INSERT OR REPLACE INTO task_contracts (
        id, goal, constraints_json, pass_criteria_json, plan_or_diff,
        logs, neg_knowledge_hits_json, verdict, epistemic_state, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      goal,
      JSON.stringify(constraints),
      JSON.stringify(passCriteria),
      planOrDiff,
      logs,
      JSON.stringify(rawNegHits),
      verdict,
      epistemicState,
      now,
    );

    const saved = db.prepare("SELECT * FROM task_contracts WHERE id = ?").get(id);
    return formatContractRow(saved);
  }

  function listTaskContracts(optsOrLimit = 50) {
    const limit =
      typeof optsOrLimit === "number"
        ? optsOrLimit
        : Number((optsOrLimit && optsOrLimit.limit) || 50);
    const stateFilter =
      optsOrLimit && typeof optsOrLimit === "object"
        ? String(optsOrLimit.epistemicState || optsOrLimit.epistemic_state || "")
        : "";

    const rows = stateFilter
      ? db
          .prepare(
            "SELECT * FROM task_contracts WHERE epistemic_state = ? ORDER BY created_at DESC LIMIT ?",
          )
          .all(stateFilter, limit)
      : db
          .prepare("SELECT * FROM task_contracts ORDER BY created_at DESC LIMIT ?")
          .all(limit);

    return rows.map(formatContractRow);
  }

  function getTrustStats() {
    const negCount = Number(
      db.prepare("SELECT COUNT(*) AS c FROM negative_knowledge").get()?.c || 0,
    );
    const blockedCount = Number(
      db
        .prepare("SELECT COUNT(*) AS c FROM negative_knowledge WHERE attempt_count >= ?")
        .get(SAME_HYPOTHESIS_MAX_ATTEMPTS)?.c || 0,
    );
    const contractsCount = Number(
      db.prepare("SELECT COUNT(*) AS c FROM task_contracts").get()?.c || 0,
    );
    const verifiedCount = Number(
      db
        .prepare("SELECT COUNT(*) AS c FROM task_contracts WHERE epistemic_state = 'verified'")
        .get()?.c || 0,
    );
    const falsifiedCount = Number(
      db
        .prepare("SELECT COUNT(*) AS c FROM task_contracts WHERE epistemic_state = 'falsified'")
        .get()?.c || 0,
    );
    const unverifiedCount = Math.max(0, contractsCount - verifiedCount - falsifiedCount);

    return {
      backend: "sqlite",
      dbPath: resolvedPath,
      sameHypothesisMaxAttempts: SAME_HYPOTHESIS_MAX_ATTEMPTS,
      negativeKnowledgeCount: negCount,
      blockedHypothesesCount: blockedCount,
      taskContractsCount: contractsCount,
      verifiedContractsCount: verifiedCount,
      falsifiedContractsCount: falsifiedCount,
      unverifiedContractsCount: unverifiedCount,
    };
  }

  function close() {
    sessionCheckedCounts.clear();
    sessionHashesByEnv.clear();
    try {
      db.close();
    } catch {
      /* Ignoruj błędy zamykania bazy */
    }
  }

  return {
    recordNegativeKnowledge,
    evaluateHypothesisAttempt,
    lookupNegativeKnowledge,
    saveTaskContract,
    listTaskContracts,
    getTrustStats,
    close,
  };
}
