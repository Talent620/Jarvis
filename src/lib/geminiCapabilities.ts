// === Rejestr możliwości i modeli Gemini (capability-aware) ===
// Pobiera listę modeli z oficjalnego endpointu, cache'uje w IndexedDB (≤24 h) i wnioskuje
// możliwości każdego modelu (generateContent, wizja, function calling, structured output,
// tryb myślenia). Dzięki temu JARVIS dobiera NAJLEPSZY faktycznie dostępny model, ale NIE
// psuje się, gdy Google zmieni ofertę (brak sieci/listy → fallback do znanych modeli).
// Czyste funkcje (parse/infer/pick) są testowalne bez sieci. S9-safe (bez /u, \p, lookbehind).

import { idbGet, idbSet, idbAvailable } from "./db";
import { fetchTimeout } from "./http";
import type { ReasoningProfile } from "./providers/types";

export type IntelligenceMode = "economy" | "balanced" | "maximum";
export type ThinkingKind = "none" | "budget" | "level"; // 2.5 → budget, 3 → level

export interface GeminiModelCaps {
  id: string; // bez prefiksu "models/", np. "gemini-2.5-flash"
  generateContent: boolean;
  vision: boolean;
  functionCalling: boolean;
  structuredOutput: boolean;
  thinking: ThinkingKind;
  preview: boolean; // preview/exp/experimental — tylko po opt-in
  inputTokenLimit?: number;
}

// Fallback, gdy brak sieci/listy — pewne, stabilne modele (spójne z registry providerów).
export const FALLBACK_GEMINI_MODELS: GeminiModelCaps[] = [
  { id: "gemini-2.5-flash", generateContent: true, vision: true, functionCalling: true, structuredOutput: true, thinking: "budget", preview: false },
  { id: "gemini-2.5-flash-lite", generateContent: true, vision: true, functionCalling: true, structuredOutput: true, thinking: "budget", preview: false },
  { id: "gemini-2.5-pro", generateContent: true, vision: true, functionCalling: true, structuredOutput: true, thinking: "budget", preview: false },
  { id: "gemini-2.0-flash", generateContent: true, vision: true, functionCalling: true, structuredOutput: true, thinking: "none", preview: false },
];

const CACHE_KEY = "gemini.models.v1";
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 h

/** Pure: czy id modelu to wersja preview/experimental (niestabilna)? */
export function isPreviewModel(id: string): boolean {
  return /preview|experimental|\bexp\b|-exp-/.test(id);
}

/** Pure: tryb myślenia wg rodziny modelu (3 → poziom, 2.5 → budżet, reszta → brak). */
export function thinkingKindFor(id: string): ThinkingKind {
  if (/gemini-3/.test(id)) return "level";
  if (/gemini-2\.5/.test(id)) return "budget";
  return "none";
}

/** Pure: czy model wspiera natywne Google Search grounding (aktualne dane ze źródłami)? */
export function supportsGrounding(modelId: string): boolean {
  return /gemini-(1\.5|2\.|2-|3)/.test(modelId) || /gemini-(flash|pro)/.test(modelId);
}

/**
 * Pure: wyłuskaj PRAWDZIWE źródła z groundingMetadata odpowiedzi Gemini (nie wymyślamy źródeł).
 * Zwraca [] gdy brak metadata — wtedy caller użyje zwykłego narzędzia research/web.
 */
export function parseGroundingCitations(data: unknown): { title: string; url: string }[] {
  const meta = (data as any)?.candidates?.[0]?.groundingMetadata;
  const chunks = meta?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const out: { title: string; url: string }[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    const web = c?.web;
    const url = web?.uri || web?.url;
    if (!url || typeof url !== "string" || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: (typeof web.title === "string" && web.title) || url, url });
  }
  return out;
}

/** Pure: wywnioskuj możliwości z surowego wpisu modelu z API. */
export function inferCaps(raw: { name?: string; supportedGenerationMethods?: string[]; inputTokenLimit?: number }): GeminiModelCaps | null {
  const full = (raw?.name || "").trim();
  const id = full.replace(/^models\//, "");
  if (!id || !/^gemini/.test(id)) return null; // pomijamy embeddingi/aqa/imagen/veo/tts itp.
  const methods = raw.supportedGenerationMethods || [];
  const generateContent = methods.length ? methods.includes("generateContent") : true;
  // Modele czatu Gemini (1.5+/2.x/3) są multimodalne i wspierają narzędzia + structured output.
  const modern = /gemini-(1\.5|2\.|2-|3)/.test(id) || /gemini-(flash|pro)/.test(id);
  return {
    id,
    generateContent,
    vision: true,
    functionCalling: modern,
    structuredOutput: modern,
    thinking: thinkingKindFor(id),
    preview: isPreviewModel(id),
    inputTokenLimit: raw.inputTokenLimit,
  };
}

/** Pure: zamień surową odpowiedź endpointu /models na listę możliwości (tylko modele czatu). */
export function parseGeminiModels(rawList: unknown): GeminiModelCaps[] {
  const arr = (rawList as { models?: unknown[] })?.models;
  if (!Array.isArray(arr)) return [];
  const out: GeminiModelCaps[] = [];
  for (const m of arr) {
    const caps = inferCaps(m as any);
    if (caps && caps.generateContent) out.push(caps);
  }
  return out;
}

/**
 * Pure: wybierz model do trybu inteligencji. Stabilne najpierw (preview tylko po opt-in).
 * economy → najszybszy/najtańszy; balanced → flash; maximum → najmocniejszy dostępny.
 * Nie używa aliasu "latest". Gdy nic nie pasuje — null (caller użyje fallbacku).
 */
export function pickGeminiModel(models: GeminiModelCaps[], mode: IntelligenceMode, allowPreview = false): string | null {
  const usable = models.filter((m) => m.generateContent && (allowPreview || !m.preview) && !/latest/.test(m.id));
  if (!usable.length) return null;
  const score = (m: GeminiModelCaps): number => {
    let s = 0;
    if (/pro/.test(m.id)) s += 100; // pro = najmocniejszy
    else if (/flash-lite/.test(m.id)) s += 30;
    else if (/flash/.test(m.id)) s += 60;
    // nowsza rodzina wyżej
    if (/gemini-3/.test(m.id)) s += 40;
    else if (/gemini-2\.5/.test(m.id)) s += 20;
    else if (/gemini-2/.test(m.id)) s += 10;
    return s;
  };
  if (mode === "maximum") {
    return [...usable].sort((a, b) => score(b) - score(a))[0].id;
  }
  if (mode === "economy") {
    // Najtańszy/najszybszy: preferuj flash-lite, potem flash, najmniejszy score.
    const lite = usable.find((m) => /flash-lite/.test(m.id) && /gemini-2\.5/.test(m.id))
      || usable.find((m) => /flash-lite/.test(m.id));
    if (lite) return lite.id;
    return [...usable].sort((a, b) => score(a) - score(b))[0].id;
  }
  // balanced — najlepszy flash (nie-pro, nie-lite), preferuj 2.5.
  const flash = usable.find((m) => /gemini-2\.5-flash$/.test(m.id))
    || usable.find((m) => /flash$/.test(m.id) && !/lite/.test(m.id))
    || usable.find((m) => /flash/.test(m.id) && !/lite/.test(m.id));
  return (flash || [...usable].sort((a, b) => score(b) - score(a))[0]).id;
}

/**
 * Pure: zbuduj `thinkingConfig` Gemini z profilu rozumowania, z CAPABILITY GATE —
 * model bez myślenia (none) dostaje null (nie wysyłamy nieobsługiwanego pola).
 * Gemini 3 → thinkingLevel; Gemini 2.5 → thinkingBudget (tokeny; high = dynamiczny -1).
 */
export function geminiThinkingConfig(modelId: string, profile: ReasoningProfile): Record<string, unknown> | null {
  const kind = thinkingKindFor(modelId);
  if (kind === "none") return null; // capability gate
  if (kind === "level") {
    const level = profile === "high" ? "high" : profile === "medium" ? "medium" : "low";
    return { thinkingLevel: level };
  }
  // budget (Gemini 2.5): high → dynamiczny (-1), medium → 2048, low → 512, minimal → 0.
  const budget = profile === "high" ? -1 : profile === "medium" ? 2048 : profile === "low" ? 512 : 0;
  return { thinkingBudget: budget };
}

/** Pobierz listę modeli z API (mockowalne przez fetchImpl). Rzuca przy 401/429/sieci. */
export async function fetchGeminiModels(
  apiKey: string,
  fetchImpl: (url: string) => Promise<Response> = (u) => fetchTimeout(u, {}, 12000),
): Promise<GeminiModelCaps[]> {
  const key = (apiKey || "").trim();
  if (!key) throw new Error("Brak klucza Gemini");
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}&pageSize=200`);
  if (!res.ok) throw new Error(`Gemini /models: HTTP ${res.status}`);
  const json = await res.json();
  return parseGeminiModels(json);
}

interface CacheRecord { at: number; models: GeminiModelCaps[] }

/**
 * Lista modeli z cache (≤24 h) albo z sieci, z bezpiecznym fallbackiem.
 * Brak sieci/listy/IDB → zawsze zwraca przynajmniej FALLBACK_GEMINI_MODELS (JARVIS nie blokuje się).
 */
export async function getGeminiModels(apiKey: string, now = Date.now(), forceRefresh = false): Promise<GeminiModelCaps[]> {
  if (!apiKey?.trim()) return FALLBACK_GEMINI_MODELS;
  if (!forceRefresh && idbAvailable()) {
    try {
      const cached = await idbGet<CacheRecord>(CACHE_KEY);
      if (cached && Array.isArray(cached.models) && cached.models.length && now - cached.at < MAX_AGE_MS) {
        return cached.models;
      }
    } catch { /* cache niedostępny — pobierz/fallback */ }
  }
  try {
    const models = await fetchGeminiModels(apiKey);
    if (models.length) {
      if (idbAvailable()) { try { await idbSet(CACHE_KEY, { at: now, models } as CacheRecord); } catch { /* ignore */ } }
      return models;
    }
  } catch { /* sieć/401/429 — fallback niżej */ }
  // Ostatnia deska ratunku: znane, stabilne modele (nie blokujemy JARVIS-a).
  return FALLBACK_GEMINI_MODELS;
}

// === Modele Gemini Live (audio↔audio, BidiGenerateContent) ===
// Google regularnie wycofuje snapshoty Live (np. preview-MM-RRRR). Zamiast zaszywać jeden identyfikator,
// pytamy endpoint /models, które modele TEN klucz faktycznie obsługuje przez `bidiGenerateContent`
// i wybieramy najnowszy (native audio / live). Wynik = POTWIERDZONY dostęp (lista z API dla klucza),
// a nie deklaracja. Cache w localStorage (synchroniczny odczyt przy otwarciu okna rozmowy).

export type GeminiLiveAccess = "confirmed" | "none" | "unknown";

export interface GeminiLiveModels {
  access: GeminiLiveAccess;
  /** Pełna nazwa z prefiksem "models/" — główny model rozmowy. */
  primary: string;
  /** Pełna nazwa z prefiksem "models/" — zapasowy model przy odrzuceniu głównego. */
  fallback: string;
  /** Wszystkie modele Live dostępne dla klucza (posortowane od najlepszego). */
  available: string[];
}

export const DEFAULT_LIVE_PRIMARY = "models/gemini-2.5-flash-native-audio-latest";
export const DEFAULT_LIVE_FALLBACK = "models/gemini-2.5-flash-native-audio-preview-12-2025";
const LIVE_CACHE_KEY = "jarvis.geminiLiveModels.v1";
const LIVE_CACHE_OK_MS = 12 * 60 * 60 * 1000;
const LIVE_CACHE_NONE_MS = 60 * 60 * 1000;

/** Pure: skrót klucza (djb2) — cache nie przechowuje klucza, tylko jego nieodwracalny odcisk. */
export function liveKeyFingerprint(apiKey: string): string {
  const s = String(apiKey || "").trim();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

/** Pure: punktacja modelu Live — nowsza rodzina > native audio > alias latest/GA > preview; exp/lite niżej. */
export function scoreGeminiLiveModel(name: string): number {
  const id = String(name || "").replace(/^models\//, "").toLowerCase();
  const ver = /gemini-(\d+(?:\.\d+)?)/.exec(id);
  let s = ver ? parseFloat(ver[1]) * 100 : 0;
  if (/native-audio/.test(id)) s += 20;
  else if (/live/.test(id)) s += 10;
  if (/latest$/.test(id)) s += 6;
  if (!isPreviewModel(id)) s += 4;
  if (/flash-lite|-lite\b/.test(id)) s -= 8;
  if (/\bexp\b|-exp-|experimental/.test(id)) s -= 15;
  return s;
}

/** Pure: z surowej odpowiedzi /models wyłuskaj modele rozmowy na żywo (bidiGenerateContent, bez TTS/obrazów). */
export function parseGeminiLiveModels(rawList: unknown): string[] {
  const arr = (rawList as { models?: unknown[] })?.models;
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const m of arr) {
    const raw = m as { name?: string; supportedGenerationMethods?: string[] };
    const full = String(raw?.name || "").trim();
    const methods = Array.isArray(raw?.supportedGenerationMethods) ? raw.supportedGenerationMethods : [];
    if (!full || methods.indexOf("bidiGenerateContent") < 0) continue;
    // Każdy model Gemini z bidiGenerateContent nadaje się do Live (nazwy bez „live” też — brak fałszywego „none”).
    if (!/gemini/i.test(full)) continue;
    if (/tts|image|embedding|thinking-dialog|transcribe|translate|robotics|extended-thinking/i.test(full)) continue;
    out.push(full.indexOf("models/") === 0 ? full : `models/${full}`);
  }
  return out.sort((a, b) => scoreGeminiLiveModel(b) - scoreGeminiLiveModel(a));
}

/** Pure: wybór głównego i zapasowego modelu z listy dostępnych (gdy lista pusta → domyślne). */
export function pickGeminiLiveModels(available: string[], access: GeminiLiveAccess): GeminiLiveModels {
  const sorted = available.slice().sort((a, b) => scoreGeminiLiveModel(b) - scoreGeminiLiveModel(a));
  if (!sorted.length) {
    return { access, primary: DEFAULT_LIVE_PRIMARY, fallback: DEFAULT_LIVE_FALLBACK, available: [] };
  }
  const primary = sorted[0];
  const fallback = sorted.find((n) => n !== primary) || primary;
  return { access, primary, fallback, available: sorted };
}

/** Pure: czytelna etykieta modelu do napisów, np. "models/gemini-4-live" → "Gemini 4 Live". */
export function geminiLiveModelLabel(name: string): string {
  const id = String(name || "").replace(/^models\//, "");
  const ver = /gemini-(\d+(?:\.\d+)?)/.exec(id);
  const v = ver ? ` ${ver[1]}` : "";
  if (/native-audio/i.test(id)) return `Gemini${v} Native Audio`;
  if (/flash-live/i.test(id)) return `Gemini${v} Flash Live`;
  return `Gemini${v} Live`;
}

interface LiveCacheRecord {
  at: number;
  fp: string;
  access: GeminiLiveAccess;
  available: string[];
}

function readLiveCache(): LiveCacheRecord | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LIVE_CACHE_KEY) : null;
    if (!raw) return null;
    const rec = JSON.parse(raw) as LiveCacheRecord;
    return rec && typeof rec.at === "number" && Array.isArray(rec.available) ? rec : null;
  } catch {
    return null;
  }
}

/**
 * Synchroniczny odczyt ostatniego potwierdzenia dostępu do Gemini Live dla klucza (bez sieci).
 * Brak/nieświeży cache → access "unknown" i modele domyślne.
 */
export function getCachedGeminiLiveModels(apiKey: string, now = Date.now()): GeminiLiveModels {
  const rec = readLiveCache();
  const fp = liveKeyFingerprint(apiKey);
  if (rec && rec.fp === fp) {
    const ttl = rec.access === "confirmed" ? LIVE_CACHE_OK_MS : LIVE_CACHE_NONE_MS;
    if (now - rec.at < ttl) return pickGeminiLiveModels(rec.available, rec.access);
  }
  return pickGeminiLiveModels([], "unknown");
}

/**
 * Potwierdź dostęp do modeli Live dla klucza (GET /v1beta/models) i zapisz wynik w cache.
 * Błąd sieci/limitu → "unknown" (nie blokujemy — sesja spróbuje modeli domyślnych).
 * 400/401/403 lub lista bez modeli Live → "none" (okno rozmowy od razu wybierze tryb rozmowy).
 */
export async function resolveGeminiLiveModels(
  apiKey: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetchTimeout(u, i || {}, 4000),
  now = Date.now(),
): Promise<GeminiLiveModels> {
  const key = String(apiKey || "").trim();
  if (!key) return pickGeminiLiveModels([], "none");
  const isVaultHandle = key.indexOf("__jarvis_main_vault__:") === 0;
  let result: GeminiLiveModels;
  try {
    let res: Response;
    if (isVaultHandle) {
      const isElectron = typeof window !== "undefined" && Boolean((window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop);
      if (isElectron) {
        // W Electronie onBeforeSendHeaders wstrzykuje prawdziwy klucz `x-goog-api-key` po stronie procesu głównego.
        res = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
          headers: { "x-goog-api-key": key },
        });
      } else {
        // W trybie przeglądarkowym pytamy lokalny przekaźnik :3230 (bez ujawniania klucza).
        res = await fetchImpl("http://127.0.0.1:3230/api/gemini-live/models", {
          headers: { "X-Live-Client": "jarvis-ui" },
        });
      }
    } else {
      res = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
        headers: { "x-goog-api-key": key },
      });
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      result = pickGeminiLiveModels([], "none");
    } else if (!res.ok) {
      return getCachedGeminiLiveModels(key, now);
    } else {
      const live = parseGeminiLiveModels(await res.json());
      result = pickGeminiLiveModels(live, live.length ? "confirmed" : "none");
    }
  } catch {
    return getCachedGeminiLiveModels(key, now);
  }
  try {
    if (typeof localStorage !== "undefined") {
      const rec: LiveCacheRecord = { at: now, fp: liveKeyFingerprint(key), access: result.access, available: result.available };
      localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(rec));
    }
  } catch {
    /* brak storage — wynik i tak zwracamy */
  }
  return result;
}
