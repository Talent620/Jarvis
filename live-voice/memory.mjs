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

export const EXPLICIT_FOREVER_RE = /\bzapami[ęe]taj(?:\s+to)?\s+na\s+(?:zawsze|sta[łl]e)(?:\s*[:,]|\s+[żz]e|\s+i[żz])?\s+(.+)/i;
export const EXPLICIT_FORGET_RE = /^(?:(?:hej|ok|ej)\s+)?(?:jarvis[, ]+)?(?:zapomnij|usu[ńn]\s+z\s+pami[ęe]ci|wykasuj\s+z\s+pami[ęe]ci)(?:\s+wszystko\s+o|\s+o\s+tym\s+[żz]e|\s+o|\s+[żz]e|\s*[:,])?\s+(.+)/i;
const EXPLICIT_REMEMBER_RE = /\b(?:zapamiętaj(?:\s+proszę)?|zapisz\s+(?:w\s+pamięci|ustaleni|to)|zanotuj(?:\s+sobie)?)(?:\s*[:,]|\s+że|\s+iż)?\s+(.+)/i;
const PREFERENCE_RE = /\b(?:wolę|preferuję|zawsze\s+(?:używaj|odpowiadaj|rób)|nigdy\s+nie|mój\s+ulubiony|moja\s+ulubiona)\b/i;
const DECISION_RE = /\b(?:ustaliliśmy|ustalamy|decyzja|postanowiliśmy|wybieramy|przechodzimy\s+na|termin|deadline)\b/i;
const HARDWARE_TECH_RE = /\b(?:stm32|esp32|atmega|płytka|prototyp|gpio|i2c|spi|uart|mosfet|zasilanie|błąd|naprawiliśmy|repozytorium|projekt|architektura)\b/i;
const INTEREST_HOBBY_RE = /\b(?:lubi[ęe]|uwielbiam|interesuj[ęe]\s+si[ęe]|pasjonuj[ęe]\s+si[ęe]|kr[ęe]ci\s+mnie|ostatnio\s+(?:ogl[ąa]dam|czytam|s[łl]ucham|gram)|moje\s+hobby|moj[ae]\s+pasj[ae])\b/i;
const OPINION_DEBATE_RE = /\b(?:uwa[żz]am[, ]+[żz]e|moim\s+zdaniem|s[ąa]dz[ęe][, ]+[żz]e|dla\s+mnie\s+wa[żz]ne\s+jest|nie\s+znosz[ęe]|denerwuje\s+mnie)\b/i;
const PERSONAL_STORY_RE = /\b(?:mam\s+na\s+imi[ęe]|mieszkam\s+w|pracuj[ęe]\s+jako|planuj[ęe]|marz[ęe]\s+o)\b/i;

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

const MEMORY_TOKEN_RE = /(?:sk-(?:ant|proj|live|svcacct|admin|test)-?[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{14,}|AIza[0-9A-Za-z_-]{12,}|gsk_[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[baprs]-[0-9A-Za-z-]{10,}|npm_[A-Za-z0-9]{8,}|pypi-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|xai-[A-Za-z0-9_-]{10,}|tvly-[A-Za-z0-9_-]{10,})/g;
const MEMORY_JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const MEMORY_PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;
const MEMORY_BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-+/=]{10,}/gi;
const MEMORY_CRED_KV_RE = /\b(?:moje\s+hasło|hasło|haslo|password|passwd|mój\s+pin|moj\s+pin|pin\s*kod|kod\s*pin|api[_-]?key|token\s+dostępu|klucz\s+prywatny|private\s+key|sekretny\s+klucz)\b(?:\s+[a-ząćęłńóśźżA-Z0-9._-]{1,20}){0,2}\s*[=:]\s*\S{3,}|\bpin\b\s*[=:]\s*\d{4,8}\b/gi;
const MEMORY_CRED_PHRASE_RE = /\b(?:moje\s+hasło|hasło|haslo|password|passwd|mój\s+pin|moj\s+pin|pin\s*kod|kod\s*pin|api[_-]?key|token\s+dostępu|klucz\s+prywatny|private\s+key|sekretny\s+klucz)\b(?:\s+(?!manager\b|policy\b|przewodni|marketing|jest\b|to\b)[a-ząćęłńóśźżA-Z0-9._-]{1,20}){0,3}\s+(?:to|jest|wynosi)\s+(?!(?:jest|to|w|na|do|nie|zawsze|nigdy|bardzo|często|ważn|podstaw|prost|trudn|krótk|dług|dobr|zły|złe|super|ok|wymagan|potrzebn|bezpieczn|chronion|szyfrowan|zaszyfrowan|hashowan|zapisan|ustawion|zmienion|włączon|wyłączon|najlepsz|świetn|tajemn)[a-ząćęłńóśźż]*\b)\S{3,}|\bpin\b\s+(?:to|jest|wynosi)\s+\d{4,8}\b/gi;
const MEMORY_SEED_PHRASE_RE = /\b(?:seed\s*phrase|fraza\s+odzyskiwania|mnemonic)\b(?:\s*(?:to|=|:))?\s*(?:[a-z]{3,}\s+){5,}[a-z]{3,}/gi;

function isValidPesel(digits) {
  if (!/^\d{11}$/.test(digits)) return false;
  const monthRaw = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  const month = monthRaw % 20;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const control = (10 - (sum % 10)) % 10;
  return control === Number(digits[10]);
}

function isValidLuhnCard(rawCandidate) {
  const digits = String(rawCandidate || "").replace(/[\s-]/g, "");
  if (digits.length < 13 || digits.length > 19 || !/^\d+$/.test(digits)) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function containsSensitiveMemoryData(text) {
  const s = String(text || "");
  if (!s) return false;
  MEMORY_TOKEN_RE.lastIndex = 0;
  MEMORY_JWT_RE.lastIndex = 0;
  MEMORY_PRIVATE_KEY_RE.lastIndex = 0;
  MEMORY_BEARER_RE.lastIndex = 0;
  MEMORY_CRED_KV_RE.lastIndex = 0;
  MEMORY_CRED_PHRASE_RE.lastIndex = 0;
  MEMORY_SEED_PHRASE_RE.lastIndex = 0;
  if (
    MEMORY_TOKEN_RE.test(s) ||
    MEMORY_JWT_RE.test(s) ||
    MEMORY_PRIVATE_KEY_RE.test(s) ||
    MEMORY_BEARER_RE.test(s) ||
    MEMORY_CRED_KV_RE.test(s) ||
    MEMORY_CRED_PHRASE_RE.test(s) ||
    MEMORY_SEED_PHRASE_RE.test(s)
  ) {
    return true;
  }
  for (const m of s.matchAll(/(?:^|[^\d])(\d{11})(?=[^\d]|$)/g)) {
    if (isValidPesel(m[1])) return true;
  }
  for (const m of s.matchAll(/(?:^|[^\d])((?:\d[ -]?){13,19})(?=[^\d]|$)/g)) {
    if (isValidLuhnCard(m[1])) return true;
  }
  return false;
}

export function redactSensitiveMemory(text) {
  let out = String(text || "");
  if (!out) return out;
  out = out
    .replace(MEMORY_PRIVATE_KEY_RE, "[REDACTED:PRIVATE_KEY]")
    .replace(MEMORY_JWT_RE, "[REDACTED:JWT]")
    .replace(MEMORY_TOKEN_RE, "[REDACTED:API_TOKEN]")
    .replace(MEMORY_BEARER_RE, "Bearer [REDACTED:TOKEN]")
    .replace(MEMORY_SEED_PHRASE_RE, "[REDACTED:SEED_PHRASE]")
    .replace(MEMORY_CRED_KV_RE, "[REDACTED:CREDENTIAL]")
    .replace(MEMORY_CRED_PHRASE_RE, "[REDACTED:CREDENTIAL]");
  out = out.replace(/(^|[^\d])(\d{11})(?=[^\d]|$)/g, (full, prefix, digits) =>
    isValidPesel(digits) ? `${prefix}[REDACTED:PESEL]` : full,
  );
  out = out.replace(/(^|[^\d])((?:\d[ -]?){13,19})(?=[^\d]|$)/g, (full, prefix, candidate) =>
    isValidLuhnCard(candidate) ? `${prefix}[REDACTED:CARD]` : full,
  );
  return out;
}

/**
 * Selektywna ekstrakcja faktów wartych trwałego zapisania (NIGDY nie zapisuje śmieci/pogawędki ani danych wrażliwych).
 */
export function extractSelectiveFacts(userText, _assistantText = "") {
  const clean = String(userText || "").trim();
  if (!clean || clean.length < 14 || NOISE_ONLY_RE.test(clean)) return [];
  if (containsSensitiveMemoryData(clean)) return [];

  const extracted = [];
  const explicitMatch = clean.match(EXPLICIT_REMEMBER_RE);
  if (explicitMatch && explicitMatch[1] && explicitMatch[1].trim().length >= 8) {
    const body = explicitMatch[1].trim().slice(0, 320);
    if (containsSensitiveMemoryData(body)) return [];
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
      source: "explicit_voice",
      confidence: 0.95,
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
      source: "auto_extract",
      confidence: 0.82,
    });
  } else if (DECISION_RE.test(clean) && clean.length >= 22) {
    extracted.push({
      category: "decision",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.85,
      source: "auto_extract",
      confidence: 0.86,
    });
  } else if (HARDWARE_TECH_RE.test(clean) && /\b(używam|korzystam|mamy|pracuję nad|podpięty|podłączony|pin|gpio|płytk|napięci)\b/i.test(clean)) {
    extracted.push({
      category: "technical",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.82,
      source: "auto_extract",
      confidence: 0.84,
    });
  } else if (PERSONAL_STORY_RE.test(clean) && clean.length >= 16) {
    extracted.push({
      category: "personal",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.8,
      source: "auto_extract",
      confidence: 0.82,
    });
  } else if (INTEREST_HOBBY_RE.test(clean) && clean.length >= 16) {
    extracted.push({
      category: "interest",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.78,
      source: "auto_extract",
      confidence: 0.8,
    });
  } else if (OPINION_DEBATE_RE.test(clean) && clean.length >= 20) {
    extracted.push({
      category: "opinion",
      key: normalizePl(clean).split(" ").slice(0, 5).join("_").slice(0, 48),
      content: clean.slice(0, 280),
      importance: 0.74,
      source: "auto_extract",
      confidence: 0.78,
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
        signal: AbortSignal.timeout(500),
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
          signal: AbortSignal.timeout(500),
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
          signal: AbortSignal.timeout(500),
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
          signal: AbortSignal.timeout(500),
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
    const safeContent = redactSensitiveMemory(String(content || ""));
    const safeSpoken = redactSensitiveMemory(String(spokenText || content || ""));
    state.turns.push({
      id,
      session_id: sess.id,
      role,
      content: safeContent,
      spoken_text: safeSpoken,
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
      source: r.source || "conversation",
      validAt: r.valid_at || r.created_at,
      invalidAt: r.invalid_at ?? null,
      confidence: typeof r.confidence === "number" ? r.confidence : (r.importance || 0.8),
      status: r.status || "active",
      contradictsId: r.contradicts_id || "",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function getMemoryById(id) {
    const r = state.memories.find((m) => m.id === id);
    return r ? toPublicMem(r) : null;
  }

  function addMemory({
    category = "project",
    key = "",
    content,
    importance = 0.8,
    sourceSession = "",
    source = "conversation",
    confidence = null,
    validAt = null,
  }) {
    const cleanContent = String(content || "").trim();
    if (!cleanContent || cleanContent.length < 4 || NOISE_ONLY_RE.test(cleanContent)) return null;
    if (containsSensitiveMemoryData(cleanContent)) return null;
    const cleanCat = ["project", "decision", "preference", "technical", "task"].includes(category) ? category : "project";
    const cleanKey = (String(key || "").trim() || normalizePl(cleanContent).split(" ").slice(0, 5).join("_")).slice(0, 64);
    const emb = computeLocalEmbedding(`${cleanKey} ${cleanContent}`);
    const now = Date.now();
    const effConfidence = typeof confidence === "number" ? confidence : Math.max(0.1, Math.min(1, Number(importance || 0.8)));

    const cleanNorm = normalizePl(cleanContent);
    for (const row of state.memories) {
      if ((row.status || "active") !== "active" || row.category !== cleanCat) continue;
      if (normalizePl(row.content) === cleanNorm) {
        row.content = cleanContent;
        row.importance = Math.max(row.importance || 0, importance);
        row.confidence = Math.max(row.confidence || 0, effConfidence);
        row.embedding = emb;
        row.updated_at = now;
        persist();
        void chroma.upsert(row.id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
        return toPublicMem(row);
      }
    }

    let contradictsId = "";
    for (const row of state.memories) {
      if ((row.status || "active") !== "active" || row.category !== cleanCat) continue;
      const sim = cosineSim(emb, row.embedding || []);
      const sameKey = Boolean(cleanKey && row.key === cleanKey);
      if ((sameKey && sim >= 0.45) || sim >= 0.8) {
        row.status = "superseded";
        row.invalid_at = now;
        row.updated_at = now;
        contradictsId = row.id;
        void chroma.remove(row.id);
        break;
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
      source: String(source || "conversation"),
      valid_at: Number(validAt || now),
      invalid_at: null,
      confidence: effConfidence,
      status: "active",
      contradicts_id: contradictsId,
      embedding: emb,
      created_at: now,
      updated_at: now,
    };
    state.memories.push(item);
    persist();
    void chroma.upsert(id, cleanContent, { category: cleanCat, key: cleanKey }, emb);
    return toPublicMem(item);
  }

  function listMemories({ category = "", includeSuperseded = false, limit = 100 } = {}) {
    return state.memories
      .filter((m) => (includeSuperseded || (m.status || "active") === "active") && (!category ? true : m.category === category))
      .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
      .slice(0, limit)
      .map(toPublicMem);
  }

  function updateMemory(id, { content, category, key, importance, source, confidence, status } = {}) {
    const row = state.memories.find((m) => m.id === id);
    if (!row) return null;
    if (typeof content === "string" && content.trim()) {
      if (containsSensitiveMemoryData(content.trim())) return null;
      row.content = content.trim();
    }
    if (typeof category === "string" && category.trim()) row.category = category.trim();
    if (typeof key === "string" && key.trim()) row.key = key.trim();
    if (typeof importance === "number") row.importance = importance;
    if (typeof source === "string" && source.trim()) row.source = source.trim();
    if (typeof confidence === "number") row.confidence = confidence;
    if (status === "active" || status === "superseded") {
      row.status = status;
      row.invalid_at = status === "superseded" ? Date.now() : null;
    }
    row.embedding = computeLocalEmbedding(`${row.key} ${row.content}`);
    row.updated_at = Date.now();
    persist();
    if ((row.status || "active") === "active") {
      void chroma.upsert(id, row.content, { category: row.category, key: row.key }, row.embedding);
    } else {
      void chroma.remove(id);
    }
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

  function rememberForever(text, sourceSession = "owner_forever") {
    const clean = String(text || "").trim();
    if (clean.length < 2) return null;
    const key = normalizePl(clean).split(" ").filter((w) => w.length >= 2).slice(0, 5).join("_").slice(0, 48) || "fakt_trwaly";
    return addMemory({
      category: "forever",
      key,
      content: clean.slice(0, 400),
      importance: 1.0,
      source: "owner_forever",
      confidence: 1.0,
      sourceSession,
    });
  }

  function forgetByQuery(query) {
    const cleanQ = normalizePl(query).replace(/^(?:wszystko o|o tym ze|o|ze)\s+/g, "").trim();
    if (!cleanQ) return { removed: 0, ids: [] };
    const tokens = cleanQ.split(" ").filter((w) => w.length >= 3);
    const removedIds = [];
    const kept = [];
    for (const m of state.memories) {
      const hay = normalizePl(`${m.key || ""} ${m.content || ""}`);
      let hit = hay.includes(cleanQ);
      if (!hit && tokens.length >= 2) {
        let count = 0;
        for (const t of tokens) if (hay.includes(t)) count += 1;
        if (count / tokens.length >= 0.6) hit = true;
      }
      if (hit) removedIds.push(m.id);
      else kept.push(m);
    }
    if (removedIds.length > 0) {
      state.memories = kept;
      persist();
      for (const id of removedIds) void chroma.remove(id);
    }
    return { removed: removedIds.length, ids: removedIds };
  }

  async function retrieveContext(query, topK = 5) {
    const cleanQ = String(query || "").trim();
    if (!cleanQ) return [];
    const qEmb = computeLocalEmbedding(cleanQ);
    const tokens = normalizePl(cleanQ).split(" ").filter((w) => w.length >= 3).slice(0, 8);
    const scoreMap = new Map();
    const byId = new Map();

    for (const r of state.memories) {
      if ((r.status || "active") !== "active") continue;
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
          confidence: r.confidence ?? r.importance,
          source: r.source || "conversation",
          validAt: r.valid_at || r.created_at,
          status: r.status || "active",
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
    rememberForever,
    forgetByQuery,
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
        memoriesCount: state.memories.filter((m) => (m.status || "active") === "active").length,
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
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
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
      source TEXT NOT NULL DEFAULT 'conversation',
      valid_at INTEGER NOT NULL DEFAULT 0,
      invalid_at INTEGER,
      confidence REAL NOT NULL DEFAULT 0.8,
      status TEXT NOT NULL DEFAULT 'active',
      contradicts_id TEXT NOT NULL DEFAULT '',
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

    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  function ensureColumn(table, column, ddl) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }

  ensureColumn("memories", "source", "TEXT NOT NULL DEFAULT 'conversation'");
  ensureColumn("memories", "valid_at", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("memories", "invalid_at", "INTEGER");
  ensureColumn("memories", "confidence", "REAL NOT NULL DEFAULT 0.8");
  ensureColumn("memories", "status", "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn("memories", "contradicts_id", "TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE memories SET valid_at = created_at WHERE valid_at = 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_memories_cat_status ON memories(category, status)");

  const embeddingCache = new Map();

  function withImmediateTx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch { /* ignore */ }
      throw err;
    }
  }

  function buildFtsKey(key) {
    const k = String(key || "").trim();
    const n = normalizePl(k);
    return n && n !== k.toLowerCase() ? `${k} ${n}` : k;
  }

  function buildFtsContent(content) {
    const c = String(content || "").trim();
    const n = normalizePl(c);
    return n ? `${c}\n${n}` : c;
  }

  function indexMemoryFts(id, category, key, content) {
    db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
    db.prepare("INSERT INTO memories_fts (id, category, key, content) VALUES (?, ?, ?, ?)")
      .run(id, category, buildFtsKey(key), buildFtsContent(content));
  }

  const ftsMeta = db.prepare("SELECT value FROM schema_meta WHERE key = 'fts_pl_norm'").get();
  if (!ftsMeta || ftsMeta.value !== "1") {
    withImmediateTx(() => {
      db.exec("DELETE FROM memories_fts");
      const activeRows = db.prepare("SELECT id, category, key, content FROM memories WHERE status = 'active'").all();
      const ins = db.prepare("INSERT INTO memories_fts (id, category, key, content) VALUES (?, ?, ?, ?)");
      for (const r of activeRows) {
        ins.run(r.id, r.category, buildFtsKey(r.key), buildFtsContent(r.content));
      }
      db.prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('fts_pl_norm', '1')").run();
    });
  }

  function getCachedEmbedding(row) {
    if (embeddingCache.has(row.id)) return embeddingCache.get(row.id);
    let emb = [];
    try { emb = JSON.parse(row.embedding_json); } catch { /* ignore */ }
    if (!Array.isArray(emb)) emb = [];
    embeddingCache.set(row.id, emb);
    return emb;
  }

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
    const safeContent = redactSensitiveMemory(String(content || ""));
    const safeSpoken = redactSensitiveMemory(String(spokenText || content || ""));
    const res = db
      .prepare(
        "INSERT INTO turns (session_id, role, content, spoken_text, interrupted, mode, model, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(sess.id, role, safeContent, safeSpoken, interrupted ? 1 : 0, mode, model, Math.round(latencyMs || 0), now);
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
      .prepare("SELECT role, content, interrupted FROM turns WHERE session_id = ? ORDER BY id DESC LIMIT 8 OFFSET 8")
      .all(sessionId)
      .reverse();
    if (!older.length) return "";
    const bullets = older
      .map((t) => {
        const who = t.role === "user" ? "Użytkownik" : "JARVIS";
        const snippet = redactSensitiveMemory(String(t.content || "")).replace(/\s+/g, " ").trim().slice(0, 120);
        return `- ${who}: ${snippet}${t.interrupted ? " [przerwano]" : ""}`;
      })
      .join("\n");
    db.prepare("UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?").run(bullets, Date.now(), sessionId);
    return bullets;
  }

  function toPublicMem(r) {
    if (!r) return null;
    return {
      id: r.id,
      category: r.category,
      key: r.key,
      content: r.content,
      importance: r.importance,
      sourceSession: r.source_session,
      source: r.source || "conversation",
      validAt: r.valid_at || r.created_at,
      invalidAt: r.invalid_at ?? null,
      confidence: typeof r.confidence === "number" ? r.confidence : (r.importance || 0.8),
      status: r.status || "active",
      contradictsId: r.contradicts_id || "",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function getMemoryById(id) {
    const r = db.prepare(
      "SELECT id, category, key, content, importance, source_session, source, valid_at, invalid_at, confidence, status, contradicts_id, created_at, updated_at FROM memories WHERE id = ?",
    ).get(id);
    return toPublicMem(r);
  }

  function addMemory({
    category = "project",
    key = "",
    content,
    importance = 0.8,
    sourceSession = "",
    source = "conversation",
    confidence = null,
    validAt = null,
  }) {
    const cleanContent = String(content || "").trim();
    if (!cleanContent || cleanContent.length < 4 || NOISE_ONLY_RE.test(cleanContent)) {
      return null;
    }
    if (containsSensitiveMemoryData(cleanContent)) {
      return null;
    }
    const cleanCat = ["project", "decision", "preference", "technical", "task"].includes(category) ? category : "project";
    const cleanKey = (String(key || "").trim() || normalizePl(cleanContent).split(" ").slice(0, 5).join("_")).slice(0, 64);
    const cleanNorm = normalizePl(cleanContent);
    const emb = computeLocalEmbedding(`${cleanKey} ${cleanContent}`);
    const now = Date.now();
    const effConfidence = typeof confidence === "number" ? confidence : Math.max(0.1, Math.min(1, Number(importance || 0.8)));

    const result = withImmediateTx(() => {
      const existing = db
        .prepare("SELECT id, key, content, embedding_json FROM memories WHERE category = ? AND status = 'active'")
        .all(cleanCat);

      // 1. Dokładna deduplikacja po znormalizowanej treści
      for (const row of existing) {
        if (normalizePl(row.content) === cleanNorm) {
          db.prepare(
            "UPDATE memories SET content = ?, importance = MAX(importance, ?), confidence = MAX(confidence, ?), embedding_json = ?, updated_at = ? WHERE id = ?",
          ).run(cleanContent, importance, effConfidence, JSON.stringify(emb), now, row.id);
          indexMemoryFts(row.id, cleanCat, row.key || cleanKey, cleanContent);
          return { action: "deduped", id: row.id, supersededId: "", emb };
        }
      }

      // 2. Detekcja sprzeczności przy aktualizacji wiedzy (wspólny klucz/wysokie podobieństwo tematyczne, inna treść)
      let contradictsId = "";
      for (const row of existing) {
        const rowEmb = getCachedEmbedding(row);
        const sim = cosineSim(emb, rowEmb);
        const sameKey = Boolean(cleanKey && row.key === cleanKey);
        if ((sameKey && sim >= 0.45) || sim >= 0.8) {
          contradictsId = row.id;
          db.prepare("UPDATE memories SET status = 'superseded', invalid_at = ?, updated_at = ? WHERE id = ?")
            .run(now, now, row.id);
          db.prepare("DELETE FROM memories_fts WHERE id = ?").run(row.id);
          break;
        }
      }

      const id = `mem_${crypto.randomBytes(6).toString("hex")}`;
      db.prepare(
        "INSERT INTO memories (id, category, key, content, importance, source_session, source, valid_at, invalid_at, confidence, status, contradicts_id, embedding_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'active', ?, ?, ?, ?)",
      ).run(
        id,
        cleanCat,
        cleanKey,
        cleanContent,
        importance,
        sourceSession,
        String(source || "conversation"),
        Number(validAt || now),
        effConfidence,
        contradictsId,
        JSON.stringify(emb),
        now,
        now,
      );
      indexMemoryFts(id, cleanCat, cleanKey, cleanContent);
      return { action: "inserted", id, supersededId: contradictsId, emb };
    });

    if (result.supersededId) {
      embeddingCache.delete(result.supersededId);
      void chroma.remove(result.supersededId);
    }
    embeddingCache.set(result.id, result.emb);
    void chroma.upsert(result.id, cleanContent, { category: cleanCat, key: cleanKey }, result.emb);
    return getMemoryById(result.id);
  }

  function listMemories({ category = "", includeSuperseded = false, limit = 100 } = {}) {
    const whereParts = [];
    const params = [];
    if (!includeSuperseded) {
      whereParts.push("status = 'active'");
    }
    if (category) {
      whereParts.push("category = ?");
      params.push(category);
    }
    const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
    const rows = db
      .prepare(
        `SELECT id, category, key, content, importance, source_session, source, valid_at, invalid_at, confidence, status, contradicts_id, created_at, updated_at FROM memories ${whereSql} ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(...params, limit);
    return rows.map(toPublicMem);
  }

  function updateMemory(id, { content, category, key, importance, source, confidence, status } = {}) {
    if (typeof content === "string" && content.trim() && containsSensitiveMemoryData(content.trim())) {
      return null;
    }
    const updated = withImmediateTx(() => {
      const existing = getMemoryById(id);
      if (!existing) return null;
      const nextContent = typeof content === "string" && content.trim() ? content.trim() : existing.content;
      const nextCat = typeof category === "string" && category.trim() ? category.trim() : existing.category;
      const nextKey = typeof key === "string" && key.trim() ? key.trim() : existing.key;
      const nextImp = typeof importance === "number" ? importance : existing.importance;
      const nextSource = typeof source === "string" && source.trim() ? source.trim() : existing.source;
      const nextConf = typeof confidence === "number" ? confidence : existing.confidence;
      const nextStatus = status === "active" || status === "superseded" ? status : existing.status;
      const now = Date.now();
      const nextInvalidAt = nextStatus === "superseded" ? (existing.invalidAt || now) : null;
      const emb = computeLocalEmbedding(`${nextKey} ${nextContent}`);

      db.prepare(
        "UPDATE memories SET category = ?, key = ?, content = ?, importance = ?, source = ?, confidence = ?, status = ?, invalid_at = ?, embedding_json = ?, updated_at = ? WHERE id = ?",
      ).run(nextCat, nextKey, nextContent, nextImp, nextSource, nextConf, nextStatus, nextInvalidAt, JSON.stringify(emb), now, id);
      if (nextStatus === "active") {
        indexMemoryFts(id, nextCat, nextKey, nextContent);
      } else {
        db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
      }
      return { nextCat, nextKey, nextContent, nextStatus, emb };
    });
    if (!updated) return null;

    if (updated.nextStatus === "active") {
      embeddingCache.set(id, updated.emb);
      void chroma.upsert(id, updated.nextContent, { category: updated.nextCat, key: updated.nextKey }, updated.emb);
    } else {
      embeddingCache.delete(id);
      void chroma.remove(id);
    }
    return getMemoryById(id);
  }

  function deleteMemory(id) {
    const deleted = withImmediateTx(() => {
      const info = db.prepare("DELETE FROM memories WHERE id = ?").run(id);
      db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
      return info.changes > 0;
    });
    if (deleted) embeddingCache.delete(id);
    void chroma.remove(id);
    return deleted;
  }

  function rememberForever(text, sourceSession = "owner_forever") {
    const clean = String(text || "").trim();
    if (clean.length < 2) return null;
    const key = normalizePl(clean).split(" ").filter((w) => w.length >= 2).slice(0, 5).join("_").slice(0, 48) || "fakt_trwaly";
    return addMemory({
      category: "forever",
      key,
      content: clean.slice(0, 400),
      importance: 1.0,
      source: "owner_forever",
      confidence: 1.0,
      sourceSession,
    });
  }

  function forgetByQuery(query) {
    const cleanQ = normalizePl(query).replace(/^(?:wszystko o|o tym ze|o|ze)\s+/g, "").trim();
    if (!cleanQ) return { removed: 0, ids: [] };
    const tokens = cleanQ.split(" ").filter((w) => w.length >= 3);
    const rows = db.prepare("SELECT id, key, content FROM memories").all();
    const removedIds = [];
    for (const r of rows) {
      const hay = normalizePl(`${r.key || ""} ${r.content || ""}`);
      let hit = hay.includes(cleanQ);
      if (!hit && tokens.length >= 2) {
        let count = 0;
        for (const t of tokens) if (hay.includes(t)) count += 1;
        if (count / tokens.length >= 0.6) hit = true;
      }
      if (hit) removedIds.push(r.id);
    }
    if (removedIds.length > 0) {
      withImmediateTx(() => {
        const delMem = db.prepare("DELETE FROM memories WHERE id = ?");
        const delFts = db.prepare("DELETE FROM memories_fts WHERE id = ?");
        for (const id of removedIds) {
          delMem.run(id);
          delFts.run(id);
        }
      });
      for (const id of removedIds) {
        embeddingCache.delete(id);
        void chroma.remove(id);
      }
    }
    return { removed: removedIds.length, ids: removedIds };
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

    // 1. Aktywne wspomnienia w SQLite + wektor kosinusowy z cache
    const allRows = db
      .prepare("SELECT id, category, key, content, importance, source, valid_at, confidence, status, embedding_json, updated_at FROM memories WHERE status = 'active'")
      .all();
    const byId = new Map();
    for (const r of allRows) {
      byId.set(r.id, r);
      const emb = getCachedEmbedding(r);
      const sim = cosineSim(qEmb, emb);
      if (sim > 0.16) {
        scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + sim * (0.7 + 0.3 * Number(r.importance || 0.7)));
      }
    }

    // 2. SQLite FTS5 BM25 (z obsługą polskiej litery ł/Ł poprzez znormalizowaną treść)
    if (tokens.length) {
      const ftsExpr = tokens.map((t) => `"${t.replace(/"/g, "")}"*`).join(" OR ");
      try {
        const ftsRows = db
          .prepare("SELECT id, bm25(memories_fts) as rank FROM memories_fts WHERE memories_fts MATCH ? ORDER BY rank LIMIT ?")
          .all(ftsExpr, topK * 2);
        ftsRows.forEach((r, idx) => {
          if (byId.has(r.id)) {
            scoreMap.set(r.id, (scoreMap.get(r.id) || 0) + 1.0 / (idx + 2));
          }
        });
      } catch {
        /* fallback na kosinus powyżej */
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
          confidence: typeof r.confidence === "number" ? r.confidence : r.importance,
          source: r.source || "conversation",
          validAt: r.valid_at || r.updated_at,
          status: r.status || "active",
          score: Number(score.toFixed(3)),
        };
      })
      .filter(Boolean);
  }

  function stats() {
    const memCount = db.prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'").get()?.c || 0;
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
    embeddingCache.clear();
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
    rememberForever,
    forgetByQuery,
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
