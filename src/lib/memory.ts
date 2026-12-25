import { store, uid } from "./store";
import { fetchTimeout, appTokenHeader } from "./http";
import { embedLocal, localEmbedUsable, LOCAL_EMBED_TAG } from "./localEmbed";
import { durability, memoryScore } from "./memoryScore";
import { mmrSelect, reciprocalRankFusion, keywordScore } from "./rag";
import { activeMemoryFacts, buildCoreMemoryBlock, invalidateConflictingFacts, normalizeFactTopic } from "./coreMemory";
import type { MemoryFact } from "../types";

// Tag modelu embeddingów — porównujemy tylko wektory z tego samego modelu (różne wymiary).
const CLOUD_EMBED_TAG = "cloud:gemini-004";
const OLLAMA_EMBED_TAG = "local:ollama-embed";

/** Czy preferować embeddingi on-device (ustawienie włączone + lokalny embedder użyteczny). */
function localEmbedOn(): boolean {
  return !!store.settings.localEmbeddings && localEmbedUsable();
}

/** Tag, którego embeddingów oczekujemy w tej chwili (do doboru, co reindeksować). */
function intendedEmbedTag(): string {
  if (localEmbedOn()) return LOCAL_EMBED_TAG;
  const s = store.settings;
  if ((!s.keys?.gemini?.trim() || s.onDeviceOnly) && s.ollamaUrl?.trim()) return OLLAMA_EMBED_TAG;
  return CLOUD_EMBED_TAG;
}

interface Embedded {
  vectors: number[][];
  tag: string;
}

// === Pamięć autonomiczna (semantyczna) ===
// Fakty o użytkowniku są indeksowane wektorami (Gemini text-embedding-004, Ollama embeddings lub
// on-device Transformers.js) i pobierane przez podobieństwo kosinusowe. Brak źródła lub chwilowy
// błąd NIGDY nie zatrzaskuje embeddingów na stałe — krótki backoff resetuje się od razu po zmianie konfiguracji.

const MAX_FACTS = 25; // budżet faktów wstrzykiwanych do promptu
const MAX_STORED = 300; // twardy limit pamięci (chroni przed nieograniczonym wzrostem)

// --- Embeddingi ---

let embedBackoffUntil = 0;
let lastEmbedConfigSig = "";
const EMBED_BACKOFF_MS = 30_000;

/** Zresetuj backoff embeddingów (np. w testach lub po zmianie klucza/Ollamy). */
export function resetEmbedBackoff(): void {
  embedBackoffUntil = 0;
  lastEmbedConfigSig = "";
}

function currentEmbedConfigSig(): string {
  const s = store.settings;
  return `${s.keys?.gemini || ""}|${s.ollamaUrl || ""}|${s.proxyUrl || ""}|${s.onDeviceOnly ? 1 : 0}`;
}

function isEmbedInBackoff(): boolean {
  const sig = currentEmbedConfigSig();
  if (sig !== lastEmbedConfigSig) {
    lastEmbedConfigSig = sig;
    embedBackoffUntil = 0; // zmiana klucza / Ollamy / proxy od razu odblokowuje embeddingi!
  }
  return Date.now() < embedBackoffUntil;
}

/** Embeddingi przez lokalną Ollamę (/api/embed lub /api/embeddings) — 0 USD, w pełni offline. */
async function embedOllama(endpoint: string, texts: string[]): Promise<number[][] | null> {
  const base = endpoint.replace(/\/+$/, "");
  const model = "nomic-embed-text";
  const { reportOutcome } = await import("./autocore/gateway");
  const t0 = Date.now();
  try {
    // 1) Nowszy batch endpoint Ollama >=0.2 (/api/embed)
    const rBatch = await fetchTimeout(`${base}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, input: texts }),
    }, 15000);
    if (rBatch.ok) {
      const d = await rBatch.json().catch(() => null);
      if (Array.isArray(d?.embeddings) && d.embeddings.length === texts.length && Array.isArray(d.embeddings[0]) && d.embeddings[0].length > 0) {
        reportOutcome("ollama", model, "local", true, { latencyMs: Date.now() - t0 });
        return d.embeddings as number[][];
      }
    }
    // 2) Klasyczny endpoint /api/embeddings (pojedynczy prompt)
    const out: number[][] = [];
    for (const t of texts) {
      const r = await fetchTimeout(`${base}/api/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, prompt: t }),
      }, 15000);
      if (!r.ok) throw new Error(`ollama embed ${r.status}`);
      const d = await r.json();
      if (!Array.isArray(d?.embedding) || !d.embedding.length) return null;
      out.push(d.embedding);
    }
    reportOutcome("ollama", model, "local", true, { latencyMs: Date.now() - t0 });
    return out;
  } catch (e) {
    reportOutcome("ollama", model, "local", false, { error: e });
    return null;
  }
}

/** Embeddingi zdalne/serwerowe (Gemini, lokalna Ollama lub proxy) albo null — BEZ trwałego zatrzaskiwania. */
async function embedRemoteOrOllama(texts: string[]): Promise<Embedded | null> {
  if (isEmbedInBackoff()) return null;

  const { resolveService, reportOutcome } = await import("./autocore/gateway");
  const svc = resolveService("embed");
  const key = svc.provider === "gemini" && svc.allowed ? svc.apiKey : "";
  const proxy = store.settings.proxyUrl?.trim();

  try {
    if (key) {
      const t0 = Date.now();
      const out: number[][] = [];
      let totalChars = 0;
      for (const t of texts) {
        totalChars += t.length;
        const r = await fetchTimeout(
          "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent",
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ model: "models/text-embedding-004", content: { parts: [{ text: t }] } }),
          },
          20000,
        );
        if (!r.ok) {
          const err = Object.assign(new Error(`embed ${r.status}`), { status: r.status });
          reportOutcome("gemini", "text-embedding-004", key, false, { error: err });
          throw err;
        }
        const d = await r.json();
        out.push(d?.embedding?.values || []);
      }
      reportOutcome("gemini", "text-embedding-004", key, true, { latencyMs: Date.now() - t0, units: Math.max(1, totalChars) });
      return { vectors: out, tag: CLOUD_EMBED_TAG };
    }
    if (svc.provider === "ollama" && svc.allowed && svc.endpoint) {
      const ollVecs = await embedOllama(svc.endpoint, texts);
      if (ollVecs) return { vectors: ollVecs, tag: OLLAMA_EMBED_TAG };
      embedBackoffUntil = Date.now() + EMBED_BACKOFF_MS;
      return null;
    }
    if (proxy && !store.settings.onDeviceOnly) {
      const r = await fetchTimeout(`${proxy.replace(/\/$/, "")}/v1/embed`, {
        method: "POST",
        headers: { "content-type": "application/json", ...appTokenHeader() },
        body: JSON.stringify({ texts }),
      }, 20000);
      if (!r.ok) throw new Error(`embed ${r.status}`);
      const d = await r.json();
      return Array.isArray(d?.vectors) ? { vectors: d.vectors, tag: CLOUD_EMBED_TAG } : null;
    }
  } catch {
    embedBackoffUntil = Date.now() + EMBED_BACKOFF_MS;
    return null; // chwilowy backoff 30 s — nie zatrzaskujemy na stałe!
  }
  return null;
}

/**
 * Zwraca wektory + tag modelu. PREFERUJE on-device (Transformers.js/WebGPU), a gdy
 * niedostępne/nieudane → płynnie spada do Gemini lub lokalnej Ollamy.
 */
async function embedBatch(texts: string[]): Promise<Embedded | null> {
  if (!texts.length) return null;
  if (localEmbedOn()) {
    const v = await embedLocal(texts);
    if (v && v.length === texts.length && v[0]?.length) return { vectors: v, tag: LOCAL_EMBED_TAG };
    // null/niepełne → fallback do chmury/Ollamy poniżej
  }
  return embedRemoteOrOllama(texts);
}

async function embedText(text: string): Promise<{ vector: number[]; tag: string } | null> {
  const e = await embedBatch([text]);
  return e && e.vectors[0]?.length ? { vector: e.vectors[0], tag: e.tag } : null;
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  const na = Math.sqrt(dot(a, a));
  const nb = Math.sqrt(dot(b, b));
  return na && nb ? dot(a, b) / (na * nb) : 0;
}

// --- Indeksowanie (uzupełnianie brakujących wektorów w tle) ---

let indexingPromise: Promise<void> | null = null;

/** Dolicza wektory dla faktów bez wektora LUB policzonych innym modelem. Bezpieczne „w tle". */
export async function ensureIndexed(): Promise<void> {
  while (indexingPromise) {
    await indexingPromise;
  }
  if (isEmbedInBackoff() && !localEmbedOn()) return; // chwilowy backoff (resetuje się przy zmianie konfiguracji)
  const want = intendedEmbedTag();
  const pending = activeMemoryFacts(store.data.memory).filter((m) => !m.embedding?.length || m.embModel !== want);
  if (!pending.length) return;
  const run = (async () => {
    const e = await embedBatch(pending.map((m) => `${m.key}: ${m.value}`));
    if (!e) return;
    store.setData((d) => {
      for (let i = 0; i < pending.length; i++) {
        const f = d.memory.find((x) => x.id === pending[i].id);
        if (f && e.vectors[i]?.length) { f.embedding = e.vectors[i]; f.embModel = e.tag; }
      }
    });
  })();
  indexingPromise = run;
  try {
    await run;
  } finally {
    if (indexingPromise === run) indexingPromise = null;
  }
}

// --- Zapis faktu (z unieważnieniem wektora + bi-temporal + reindeksacją) ---

/** Usuń pojedynczy fakt po id (Centrum Pamięci — kontrola użytkownika). */
export function deleteFact(id: string): void {
  store.setData((d) => { d.memory = d.memory.filter((m) => m.id !== id); });
  cachedFacts = null;
  scopedCachedFacts.clear();
}

/** Przypnij/odepnij fakt (przypięte nie są kasowane przy limicie). */
export function setFactPinned(id: string, pinned: boolean): void {
  store.setData((d) => { const m = d.memory.find((x) => x.id === id); if (m) m.pinned = pinned; });
  cachedFacts = null;
  scopedCachedFacts.clear();
}

/** Oznacz/odznacz fakt jako „NA ZAWSZE” (przy włączeniu także automatycznie przypina). */
export function setFactForever(id: string, forever: boolean): void {
  store.setData((d) => {
    const m = d.memory.find((x) => x.id === id);
    if (m) {
      m.forever = forever;
      if (forever) {
        m.pinned = true;
        m.useCount = Math.max(5, m.useCount || 0);
      }
      m.updatedAt = Date.now();
    }
  });
  cachedFacts = null;
  scopedCachedFacts.clear();
}

const MEMORY_STOP_WORDS = new Set<string>([
  "to", "ze", "i", "w", "z", "na", "do", "od", "po", "o", "u", "a", "nie", "sie", "jest",
  "mam", "moj", "moja", "moje", "moim", "mojego", "mojej", "moich", "tym", "wszystko", "prosze",
  "zawsze", "nigdy", "oraz", "ale", "czy", "jak", "juz", "te", "ten", "ta", "ktory",
  "zapomnij", "usun", "wykasuj", "pamieci",
]);

function foldPlSimple(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/[^a-z0-9\s_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Pure: utwórz czysty klucz snake_case z dowolnego zdania/faktu. */
export function deriveMemoryKey(text: string): string {
  const folded = foldPlSimple(text).replace(/_/g, " ");
  const words = folded
    .split(" ")
    .filter((w) => w.length >= 2 && !MEMORY_STOP_WORDS.has(w))
    .slice(0, 4);
  if (!words.length) {
    const fallback = folded.split(" ").filter(Boolean).slice(0, 3);
    return fallback.length ? fallback.join("_").slice(0, 42) : "fakt_trwaly";
  }
  return words.join("_").slice(0, 42);
}

/** Zapisz fakt w pamięci „NA ZAWSZE” (najwyższy priorytet, nigdy nie wygasa, odporny na nadpisanie przez auto-ekstrakcję). */
export function rememberForever(
  keyOrText: string,
  value?: string,
  opts?: { projectId?: string },
): MemoryFact {
  const rawKey = String(keyOrText || "").trim();
  const rawVal = value !== undefined && String(value).trim().length > 0 ? String(value).trim() : "";
  const finalVal = rawVal || rawKey;
  const finalKey = rawVal && rawKey ? rawKey : deriveMemoryKey(finalVal);
  const projectId = opts && opts.projectId ? opts.projectId : undefined;
  const now = Date.now();
  let saved: MemoryFact = {
    id: uid(),
    key: finalKey,
    value: finalVal,
    projectId,
    pinned: true,
    forever: true,
    createdAt: now,
    updatedAt: now,
    valid_from: now,
    useCount: 5,
    lastUsedAt: now,
  };
  store.setData((d) => {
    d.memory = d.memory || [];
    const topic = normalizeFactTopic(finalKey);
    const existing = d.memory.find(
      (m) =>
        !m.invalid_at &&
        (m.projectId || "") === (projectId || "") &&
        (m.key === finalKey || (topic.length > 0 && normalizeFactTopic(m.key) === topic)),
    );
    if (existing) {
      existing.key = finalKey;
      existing.value = finalVal;
      existing.pinned = true;
      existing.forever = true;
      existing.valid_from = now;
      existing.invalid_at = undefined;
      existing.updatedAt = now;
      existing.lastUsedAt = now;
      existing.useCount = Math.max(5, (existing.useCount || 0) + 1);
      existing.embedding = undefined;
      existing.embModel = undefined;
      saved = existing;
    } else {
      d.memory.unshift(saved);
    }
    invalidateConflictingFacts(
      d.memory,
      { id: saved.id, key: finalKey, value: finalVal, projectId },
      now,
      { allowOverwriteForever: true },
    );
    pruneMemoryStore(d);
  });
  cachedFacts = null;
  scopedCachedFacts.clear();
  void ensureIndexed();
  return saved;
}

/** Zwróć wszystkie aktywne fakty oznaczone jako „NA ZAWSZE” lub przypięte. */
export function listForeverMemories(): MemoryFact[] {
  return activeMemoryFacts(store.data.memory || [])
    .filter((m) => Boolean(m.forever || m.pinned))
    .sort(
      (a, b) =>
        Number(Boolean(b.forever)) - Number(Boolean(a.forever)) ||
        (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
    );
}

export interface ForgetMemoryResult {
  removedFacts: MemoryFact[];
  removedOpenLoops: number;
  removedLessons: number;
  totalRemoved: number;
}

function cleanForgetQuery(raw: string): string {
  return foldPlSimple(raw)
    .replace(/^(?:(?:hej|ok|ej)\s+)?(?:jarvis\s+)?(?:zapomnij|usun\s+z\s+pamieci|wykasuj\s+z\s+pamieci|forget)\s+/g, "")
    .replace(/^(?:wszystko\s+o|o\s+tym\s+ze|to\s+ze|o|ze)\s+/g, "")
    .replace(/^(?:moj|moja|moje|moim|mojego|mojej|moich)\s+/g, "")
    .replace(/_/g, " ")
    .trim();
}

function tokenMatchesPolish(norm: string, tok: string): boolean {
  if (norm.indexOf(tok) >= 0) return true;
  if (tok.length >= 5 && norm.indexOf(tok.slice(0, tok.length - 2)) >= 0) return true;
  return false;
}

function matchesForgetText(candidate: string, cleanedQuery: string, queryTokens: string[]): boolean {
  const norm = foldPlSimple(candidate).replace(/_/g, " ");
  if (!norm || !cleanedQuery) return false;
  if (norm.indexOf(cleanedQuery) >= 0) return true;
  if (queryTokens.length >= 1) {
    let hits = 0;
    for (let i = 0; i < queryTokens.length; i++) {
      if (tokenMatchesPolish(norm, queryTokens[i])) hits++;
    }
    if (queryTokens.length === 1 && hits === 1) return true;
    if (queryTokens.length >= 2 && hits / queryTokens.length >= 0.5) return true;
  }
  return false;
}

/**
 * Twardo usuwa z pamięci wszystkie fakty pasujące do zapytania (włącznie z `pinned` i `forever`,
 * bo polecenie właściciela ma absolutny priorytet), a także pasujące `open_loops` i `user_lessons`.
 */
export function forgetMemoryByQuery(query: string): ForgetMemoryResult {
  const raw = String(query || "").trim();
  const cleaned = cleanForgetQuery(raw);
  if (!cleaned) {
    return { removedFacts: [], removedOpenLoops: 0, removedLessons: 0, totalRemoved: 0 };
  }
  const queryTopic = normalizeFactTopic(raw);
  const cleanedTopic = normalizeFactTopic(cleaned);
  const queryTokens = cleaned.split(" ").filter((t) => t.length >= 3 && !MEMORY_STOP_WORDS.has(t));

  const removedFacts: MemoryFact[] = [];
  let removedOpenLoops = 0;
  let removedLessons = 0;

  store.setData((d) => {
    const keptFacts: MemoryFact[] = [];
    const curFacts = d.memory || [];
    for (let i = 0; i < curFacts.length; i++) {
      const m = curFacts[i];
      const fTopic = normalizeFactTopic(m.key);
      const exactMatch = m.key === raw || (queryTopic.length > 0 && fTopic === queryTopic) || (cleanedTopic.length > 0 && fTopic === cleanedTopic);
      const textMatch = matchesForgetText(`${m.key} ${m.value}`, cleaned, queryTokens);
      if (exactMatch || textMatch) {
        removedFacts.push(m);
      } else {
        keptFacts.push(m);
      }
    }
    d.memory = keptFacts;

    if (Array.isArray(d.open_loops) && d.open_loops.length) {
      const before = d.open_loops.length;
      d.open_loops = d.open_loops.filter(
        (l) => !matchesForgetText(`${l.topic || ""} ${l.promise || ""}`, cleaned, queryTokens),
      );
      removedOpenLoops = before - d.open_loops.length;
    }

    if (Array.isArray(d.user_lessons) && d.user_lessons.length) {
      const before = d.user_lessons.length;
      d.user_lessons = d.user_lessons.filter(
        (l) => !matchesForgetText(`${l.rule || ""} ${l.source || ""}`, cleaned, queryTokens),
      );
      removedLessons = before - d.user_lessons.length;
    }
  });

  cachedFacts = null;
  scopedCachedFacts.clear();
  return {
    removedFacts,
    removedOpenLoops,
    removedLessons,
    totalRemoved: removedFacts.length + removedOpenLoops + removedLessons,
  };
}

/** Zwolnij pomocniczy cache wektorów dziennika w RAM (wywoływane przez RAM Guard). */
export function clearMemoryAuxCache(): void {
  auxVecs.clear();
}

/** Edytuj wartość faktu (zmiana treści → przelicz wektor + odśwież valid_from). */
export function editFact(id: string, value: string): void {
  store.setData((d) => {
    const m = d.memory.find((x) => x.id === id);
    if (m && m.value !== value) {
      m.value = value;
      m.valid_from = Date.now();
      m.invalid_at = undefined;
      m.embedding = undefined;
      m.embModel = undefined;
    }
  });
  cachedFacts = null;
  scopedCachedFacts.clear();
  void ensureIndexed();
}

function pruneMemoryStore(d: { memory: MemoryFact[] }): void {
  if (d.memory.length <= MAX_STORED) return;
  const keep = d.memory.filter((m) => (m.forever || m.pinned) && !m.invalid_at);
  const rest = d.memory
    .filter((m) => !((m.forever || m.pinned) && !m.invalid_at))
    .sort((a, b) => {
      // Aktywne fakty zawsze przed historycznymi (unieważnionymi).
      const aActive = a.invalid_at ? 0 : 1;
      const bActive = b.invalid_at ? 0 : 1;
      return bActive - aActive || durability(b) - durability(a);
    })
    .slice(0, Math.max(0, MAX_STORED - keep.length));
  d.memory = [...keep, ...rest].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Zapamiętaj/zaktualizuj fakt z automatycznym unieważnianiem (invalid_at) sprzecznych faktów
 * o tym samym temacie (np. miasto vs miasto_zamieszkania) zamiast duplikowania ich w RAG.
 */
export function rememberFact(key: string, value: string, projectId?: string): void {
  const now = Date.now();
  store.setData((d) => {
    const existing = d.memory.find(
      (m) => m.key === key && (m.projectId || "") === (projectId || "") && !m.invalid_at,
    );
    let targetId: string;
    if (existing) {
      targetId = existing.id;
      if (existing.value !== value) {
        existing.value = value;
        existing.valid_from = now;
        existing.invalid_at = undefined;
        existing.embedding = undefined; // treść się zmieniła — przelicz wektor
        existing.embModel = undefined;
      }
      // Wzmocnienie: ponowne wspomnienie tego samego faktu czyni go trwalszym.
      existing.useCount = (existing.useCount || 0) + 1;
      existing.lastUsedAt = now;
    } else {
      targetId = uid();
      d.memory.unshift({
        id: targetId,
        key,
        value,
        projectId,
        createdAt: now,
        valid_from: now,
        useCount: 1,
        lastUsedAt: now,
      });
    }
    invalidateConflictingFacts(d.memory, { id: targetId, key, value, projectId }, now);
    pruneMemoryStore(d);
  });
  void ensureIndexed();
}

/**
 * Zapis bi-temporal z pełną historią zmian: poprzedni sprzeczny fakt dostaje `invalid_at = now`
 * i `superseded_by = newId`, a nowy fakt dostaje `valid_from = now`. RAG czyta tylko aktywne.
 */
export function rememberTemporalFact(
  key: string,
  value: string,
  opts: { projectId?: string; now?: number; pinned?: boolean } = {},
): MemoryFact {
  const now = opts.now ?? Date.now();
  const created: MemoryFact = {
    id: uid(),
    key,
    value,
    projectId: opts.projectId,
    pinned: opts.pinned,
    createdAt: now,
    valid_from: now,
    useCount: 1,
    lastUsedAt: now,
  };
  store.setData((d) => {
    invalidateConflictingFacts(d.memory, created, now);
    d.memory.unshift(created);
    pruneMemoryStore(d);
  });
  void ensureIndexed();
  return created;
}

// --- Pobieranie trafnych faktów ---

function sortByFreshness(facts: MemoryFact[]): MemoryFact[] {
  return [...facts].sort(
    (a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false) || b.createdAt - a.createdAt,
  );
}

/**
 * Wybiera najtrafniejsze AKTYWNE fakty dla zapytania (pomija fakty z invalid_at).
 * Przypięte zawsze wchodzą; resztę dobiera podobieństwem semantycznym / świeżością.
 */
async function retrieve(query: string, pid: string): Promise<MemoryFact[]> {
  const all = activeMemoryFacts(store.data.memory).filter((m) => !m.projectId || m.projectId === pid);
  void ensureIndexed(); // uzupełnij indeks w tle (nie blokujemy odpowiedzi)
  if (all.length <= MAX_FACTS) return sortByFreshness(all);

  const q = query.trim() ? await embedText(query) : null;
  if (!q) return sortByFreshness(all).slice(0, MAX_FACTS);
  const qv = q.vector;

  // Porównujemy tylko wektory z tego samego modelu co zapytanie (zgodny wymiar).
  const pinned = all.filter((m) => m.pinned);
  const indexed = all.filter((m) => !m.pinned && m.embedding?.length && m.embModel === q.tag);
  const unindexed = all.filter((m) => !m.pinned && !(m.embedding?.length && m.embModel === q.tag));
  const now = Date.now();
  const slots = Math.max(0, MAX_FACTS - pinned.length);
  const byId = new Map(indexed.map((m) => [m.id, m]));
  const semIds = [...indexed]
    .sort((a, b) => memoryScore(b, cosine(qv, b.embedding!), now) - memoryScore(a, cosine(qv, a.embedding!), now))
    .map((m) => m.id);
  const lexIds = [...indexed]
    .sort((a, b) => keywordScore(query, `${b.key} ${b.value}`) - keywordScore(query, `${a.key} ${a.value}`))
    .map((m) => m.id);
  const fused = reciprocalRankFusion([semIds, lexIds]);
  const reranked = mmrSelect(
    fused.map((f) => { const m = byId.get(f.id)!; return { id: f.id, relevance: f.score, vector: m.embedding, fact: m }; }),
    slots,
    0.7,
  ).map((x) => x.fact);

  const result: MemoryFact[] = [...pinned, ...reranked];
  for (const m of sortByFreshness(unindexed)) {
    if (result.length >= MAX_FACTS) break;
    result.push(m);
  }
  const chosen = result.slice(0, MAX_FACTS);
  reinforceUsed(chosen); // przypomnienie = wzmocnienie (pamięć ludzka)
  return chosen;
}

/** Wzmocnij wspomnienia faktycznie przypomniane (bump useCount/lastUsedAt) — jeden zapis. */
function reinforceUsed(facts: MemoryFact[]): void {
  if (!facts.length) return;
  const ids = new Set(facts.map((f) => f.id));
  const now = Date.now();
  store.setData((d) => {
    for (const m of d.memory) if (ids.has(m.id)) { m.useCount = (m.useCount || 0) + 1; m.lastUsedAt = now; }
  });
}

// --- Most do promptu (synchronicznego systemPrompt) ---

let cachedFacts: MemoryFact[] | null = null;
const scopedCachedFacts = new Map<string, MemoryFact[]>();
let activeMemoryScopeId: string | null = null;

export function setActiveMemoryScopeId(scopeId: string | null): void {
  activeMemoryScopeId = scopeId;
}

export function clearMemoryScope(scopeId: string): void {
  scopedCachedFacts.delete(scopeId);
  if (activeMemoryScopeId === scopeId) activeMemoryScopeId = null;
}

/** Przygotuj kontekst pamięci dla zapytania (wywołać przed systemPrompt). */
export async function prepareMemoryContext(query: string, scopeId?: string): Promise<void> {
  const sid = scopeId || activeMemoryScopeId;
  try {
    const facts = await retrieve(query, store.settings.activeProjectId || "");
    if (sid) {
      scopedCachedFacts.set(sid, facts);
    } else {
      cachedFacts = facts;
    }
  } catch {
    if (sid) {
      scopedCachedFacts.delete(sid);
    } else {
      cachedFacts = null; // fallback w memoryBlock()
    }
  }
}

/** Kompaktowy blok Core Memory (twardy limit max 30% budżetu kontekstu). */
export function coreMemoryBlock(totalContextBudgetChars = 4000): string {
  const pid = store.settings.activeProjectId || "";
  const scoped = activeMemoryFacts(store.data.memory).filter((m) => !m.projectId || m.projectId === pid);
  return buildCoreMemoryBlock(scoped, totalContextBudgetChars).block;
}

/** Sformatowany blok aktywnych faktów (Core Memory ≤ 30% budżetu + kontekst semantyczny). */
export function memoryBlock(totalContextBudgetChars = 4000, scopeId?: string): string {
  const pid = store.settings.activeProjectId || "";
  const activeScoped = activeMemoryFacts(store.data.memory).filter((m) => !m.projectId || m.projectId === pid);
  const core = buildCoreMemoryBlock(activeScoped, totalContextBudgetChars);
  const sid = scopeId || activeMemoryScopeId;
  const sourceFacts = (sid && scopedCachedFacts.has(sid) ? scopedCachedFacts.get(sid) : cachedFacts) ?? null;
  const scopedCached = sourceFacts ? sourceFacts.filter((m) => !m.projectId || m.projectId === pid) : null;
  const facts = activeMemoryFacts(scopedCached ?? sortByFreshness(activeScoped).slice(0, MAX_FACTS));
  if (!facts.length && !core.block) return "";
  const coreIds = new Set(core.included.map((f) => f.id));
  const extra = facts.filter((f) => !coreIds.has(f.id));
  const parts: string[] = [];
  if (core.block) parts.push(core.block);
  if (extra.length) {
    parts.push("Dodatkowe aktywne fakty (RAG):\n" + extra.map((m) => `- ${m.key}: ${m.value}`).join("\n"));
  }
  return "\n\n" + parts.join("\n\n");
}

// === Pamięć ewoluująca: semantyczny dobór wpisów dziennika ===
// Udostępnione wpisy dziennika są wektoryzowane w tle (cache w RAM — wektory
// dziennika nie puchną w localStorage) i do promptu trafiają te NAJTRAFNIEJSZE
// dla bieżącego pytania, a nie po prostu pierwsze z brzegu. JARVIS sam „łączy
// kropki" między rozmową a przemyśleniami użytkownika.

const auxVecs = new Map<string, number[]>(); // journalId → wektor (sesyjny cache)
const AUX_CAP = 60; // ile wpisów maksymalnie indeksujemy (koszty/limit czasu)
let auxIndexing = false;

function auxKey(id: string, updatedAt: number, tag: string): string {
  return `${id}:${updatedAt}:${tag}`;
}

async function ensureJournalIndexed(): Promise<void> {
  if (auxIndexing) return;
  if (isEmbedInBackoff() && !localEmbedOn()) return;
  const tag = intendedEmbedTag();
  const shared = (store.data.journal || []).filter((j) => j.shared).slice(0, AUX_CAP);
  const pending = shared.filter((j) => !auxVecs.has(auxKey(j.id, j.updatedAt, tag)));
  if (!pending.length) return;
  auxIndexing = true;
  try {
    const e = await embedBatch(pending.map((j) => `${j.title}\n${j.body}`.slice(0, 800)));
    if (!e) return;
    pending.forEach((j, i) => {
      if (e.vectors[i]?.length) auxVecs.set(auxKey(j.id, j.updatedAt, e.tag), e.vectors[i]);
    });
  } finally {
    auxIndexing = false;
  }
}

/**
 * Zwraca id udostępnionych wpisów dziennika w kolejności trafności do zapytania
 * (semantycznie), albo null gdy indeks niedostępny — wtedy brain użyje kolejności
 * naturalnej. Wywoływane przed budową promptu, razem z prepareMemoryContext.
 */
export async function rankJournal(query: string): Promise<string[] | null> {
  const shared = (store.data.journal || []).filter((j) => j.shared);
  if (shared.length <= 3 || !query.trim()) return null; // mało wpisów — bez kosztów
  void ensureJournalIndexed();
  const q = await embedText(query);
  if (!q) return null;
  const scored = shared
    .map((j) => ({ id: j.id, score: cosine(q.vector, auxVecs.get(auxKey(j.id, j.updatedAt, q.tag)) || []) }))
    .sort((a, b) => b.score - a.score);
  return scored.map((s) => s.id);
}
