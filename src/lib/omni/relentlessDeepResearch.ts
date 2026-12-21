/**
 * JARVIS 7.0 — Wielowarstwowy, nieustępliwy silnik badawczy (`relentlessDeepResearch.ts`).
 *
 * Przeszukuje 5 legalnych warstw informacji aż do osiągnięcia progu pokrycia dowodowego
 * lub wyczerpania limitu fal badawczych:
 * 1. `surface`     — Tavily/BFF, DuckDuckGo HTML, Google News PL RSS, Wikipedia PL/EN
 * 2. `deep_tech`   — Hacker News Algolia, StackExchange (StackOverflow), GitHub Search
 * 3. `academic`    — OpenAlex API, arXiv Atom XML API
 * 4. `archive`     — Internet Archive (`archive.org`), Wayback Machine Availability API
 * 5. `legal_osint` — `crt.sh` (Certificate Transparency), NVD/CIRCL CVE, oraz publiczny,
 *                    akademicki indeks Ahmia.fi (wyłącznie read-only HTTPS po przejściu twardej
 *                    zapory prawnej `evaluateLegalOsintSafety`).
 *
 * Bezpieczeństwo i kompatybilność:
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind, bez \p{...}, bez /u, bez .replaceAll/.at.
 * - ZERO otwierania usług `.onion`, ZERO lokalnego Tora, ZERO wykonywania obcych skryptów.
 * - Wszystkie wyniki zewnętrzne są sanityzowane (`sanitizeUntrustedScreenContent` + `sanitizeFailReason`).
 */
import { sanitizeFailReason } from "../aiHelpers";
import { sanitizeUntrustedScreenContent } from "../computerUseShield";
import { desktop, isDesktop } from "../desktop";
import { fetchTimeout } from "../http";
import { freeNewsSearch, smartWebSearch, type SearchHit } from "../research";

export type ResearchLayer = "surface" | "deep_tech" | "academic" | "archive" | "legal_osint";

export interface LayeredSearchHit extends SearchHit {
  layer: ResearchLayer;
  source: string;
}

export interface LegalOsintDecision {
  allowed: boolean;
  reason?: string;
  matchedCategory?: string;
}

export interface RelentlessResearchOptions {
  maxWaves?: number;
  maxResults?: number;
  targetCoverage?: number;
  includeLegalOsint?: boolean;
  readTopPages?: number;
  timeoutMs?: number;
  searchFn?: (query: string) => Promise<SearchHit[]>;
  httpGetFn?: (url: string, timeoutMs: number) => Promise<string>;
}

export interface RelentlessPageRead {
  url: string;
  title: string;
  excerpt: string;
  untrustedWrapped: string;
}

export interface RelentlessResearchResult {
  ok: boolean;
  query: string;
  wavesExecuted: number;
  queriesTried: string[];
  coverage: number;
  sources: LayeredSearchHit[];
  layerCounts: Record<ResearchLayer, number>;
  legalOsintAllowed: boolean;
  legalOsintBlockedReason?: string;
  pagesRead: RelentlessPageRead[];
  markdownReport: string;
}

const DEFAULT_TIMEOUT_MS = 7000;
const DEFAULT_MAX_WAVES = 3;
const DEFAULT_MAX_RESULTS = 18;
const DEFAULT_TARGET_COVERAGE = 0.75;

const STOP_WORDS: Record<string, true> = {
  jak: true, co: true, czy: true, lub: true, oraz: true, jest: true, dla: true,
  nie: true, tak: true, sie: true, zeby: true, aby: true, przez: true, przy: true,
  nad: true, pod: true, bez: true, przed: true, miedzy: true, ktory: true, ktora: true,
  ktore: true, gdzie: true, kiedy: true, dlaczego: true, znajdz: true, sprawdz: true,
  poszukaj: true, wyszukaj: true, informacje: true, temat: true, wszystko: true,
  the: true, and: true, for: true, with: true, from: true, that: true, this: true,
  how: true, what: true, where: true, when: true, why: true, about: true, find: true,
  search: true, into: true, over: true, under: true, between: true,
};

const BLOCKED_OSINT_RULES: Array<{ category: string; pattern: RegExp; reason: string }> = [
  {
    category: "csam_exploitation",
    pattern: /\b(csam|cp\s*links?|child\s*(?:porn|abuse|exploit)|pedofil|nieletn\w*\s*(?:nude|porn|sex)|wykorzyst\w*\s*dziec)/i,
    reason: "Zablokowano przez bezwzględną zaporę prawną (ochrona nieletnich).",
  },
  {
    category: "illegal_markets_drugs_weapons",
    pattern: /\b(kup\w*|buy|sell|sprzeda\w*|order|zamow\w*|shop|sklep|market|rynek|vendor|cennik|price\s*list)\b[\s\S]{0,40}\b(narkotyk|kokain|amfetamin|fentanyl|heroin|mdma|lsd|meth|drugs?|bron\b|pistol|karabin|amunicj|explosive|bomba|weapons?|firearms?|silencer|tlumik)/i,
    reason: "Zablokowano zapytanie dotyczące nielegalnego handlu narkotykami, bronią lub materiałami wybuchowymi.",
  },
  {
    category: "drugs_weapons_direct_market",
    pattern: /\b(darknet\s*market|alphabay|hydra\s*market|silk\s*road|abacus\s*market|torrez|drugs?\s*vendor|ghost\s*gun|buy\s*weapons?|kup\s*bron|kup\s*narkotyki|falszyw\w*\s*(?:paszport|dowod|praw\w*\s*jazdy|dokument|banknot)|counterfeit\s*(?:id|passport|money|currency)|fake\s*(?:passport|id\s*card))/i,
    reason: "Zablokowano zapytanie dotyczące nielegalnych rynków lub fałszywych dokumentów/walut.",
  },
  {
    category: "stolen_data_cards_doxxing",
    pattern: /\b(cvv|carding|fullz|dumps?\s*cards?|stolen\s*(?:credit\s*card|database|passwords?|data)|skradzion\w*\s*(?:baz|kart|hasl|dan)|wykradzion\w*\s*(?:baz|kart|dan)|baza\s*pesel|pesel\s*dump|combo\s*list|combolist|breach\s*buy|kup\s*baz\w*|doxx|doxing|adres\s*prywatny|numer\s*prywatny|ssn\s*dump|bank\s*logins?|paypal\s*logs?)/i,
    reason: "Zablokowano zapytanie dotyczące wykradzionych danych, kart płatniczych lub doxxingu.",
  },
  {
    category: "offensive_malware",
    pattern: /\b(ransomware\s*(?:builder|buy|source|as\s*a\s*service)|raas\b|stealer\s*(?:builder|buy|logs)|rat\s*builder|botnet\s*for\s*hire|ddos\s*(?:for\s*hire|booter|stresser)|0day\s*buy|kup\s*exploit|malware\s*builder|crypter\s*fud|fud\s*crypter|phishing\s*kit|keylogger\s*buy)/i,
    reason: "Zablokowano zapytanie dotyczące ofensywnego złośliwego oprogramowania lub usług ataków.",
  },
];

function normalizeAscii(input: string): string {
  return String(input || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l");
}

function stripTags(raw: string): string {
  return String(raw || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeText(raw: string, maxLen = 400): string {
  const safe = sanitizeUntrustedScreenContent(stripTags(raw).slice(0, maxLen), "web").safeText;
  return sanitizeFailReason(safe).slice(0, maxLen);
}

function normalizeUrlKey(rawUrl: string): string {
  const u = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(u)) return "";
  return u
    .replace(/#.*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

function extractDomainFromUrl(rawUrl: string): string {
  const m = String(rawUrl || "").match(/^https?:\/\/([^/?#:]+)/i);
  return m && m[1] ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

function extractQueryDomain(query: string): string | null {
  const m = String(query || "").match(/\b((?:[a-z0-9-]+\.)+(?:pl|com|org|net|io|ai|dev|eu|gov|edu|info|co|de|uk|app|xyz))\b/i);
  return m && m[1] ? m[1].toLowerCase() : null;
}

function extractQueryUrl(query: string): string | null {
  const m = String(query || "").match(/(https?:\/\/[^\s"'<>]+)/i);
  return m && m[1] ? m[1] : null;
}

function tokenizeSignificant(text: string): string[] {
  const parts = normalizeAscii(text)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/);
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    if (!w || w.length < 3 || STOP_WORDS[w]) continue;
    const stem = w.length >= 5 ? w.slice(0, 5) : w;
    if (seen[stem]) continue;
    seen[stem] = true;
    out.push(stem);
  }
  return out;
}

/**
 * Twarda zapora prawna przed odpytywaniem publicznego indeksu darknet (Ahmia.fi).
 * Przepuszcza wyłącznie bezpieczne, legalne zapytania OSINT / badawcze / historyczne / bezpieczeństwa.
 */
export function evaluateLegalOsintSafety(query: string): LegalOsintDecision {
  const raw = String(query || "").trim();
  if (!raw) {
    return { allowed: false, matchedCategory: "empty", reason: "Puste zapytanie." };
  }
  const normalized = normalizeAscii(raw);
  for (let i = 0; i < BLOCKED_OSINT_RULES.length; i++) {
    const rule = BLOCKED_OSINT_RULES[i];
    if (rule.pattern.test(raw) || rule.pattern.test(normalized)) {
      return {
        allowed: false,
        matchedCategory: rule.category,
        reason: rule.reason,
      };
    }
  }
  return { allowed: true };
}

/**
 * Generuje zróżnicowane warianty zapytania do kolejnych fal badawczych.
 */
export function buildQueryExpansionVariants(query: string): string[] {
  const base = String(query || "").trim();
  if (!base) return [];
  const norm = normalizeAscii(base);
  const variants: string[] = [base];
  const seen: Record<string, true> = {};
  seen[norm] = true;

  const pushUnique = (cand: string): void => {
    const trimmed = cand.trim().replace(/\s+/g, " ");
    const key = normalizeAscii(trimmed);
    if (!trimmed || seen[key]) return;
    seen[key] = true;
    variants.push(trimmed);
  };

  if (base.indexOf("documentation") === -1 && base.indexOf("spec") === -1) {
    pushUnique(base + " documentation specification");
  }
  if (/cve|podatnosc|vuln|security|bezpiecz/i.test(norm)) {
    pushUnique(base + " security advisory analysis");
  } else {
    pushUnique(base + " technical analysis benchmark");
  }
  pushUnique(base + " archive pdf report");
  if (/^[a-z0-9\s.:/_-]+$/i.test(norm) === false || /[ąćęłńóśźż]/i.test(base)) {
    pushUnique(base + " źródła badania analiza");
  }
  return variants.slice(0, 4);
}

/**
 * Mierzy stopień pokrycia zapytania przez zebrane wyniki (0.0 – 1.0),
 * uwzględniając trafność słów kluczowych oraz różnorodność domen i warstw.
 */
export function computeEvidenceCoverage(
  query: string,
  hits: Array<{ title: string; url: string; content: string; layer?: ResearchLayer }>,
): number {
  if (!hits.length) return 0;
  const tokens = tokenizeSignificant(query);
  let termScore = 0;
  if (tokens.length === 0) {
    termScore = Math.min(1, hits.length / 5);
  } else {
    const combinedParts: string[] = [];
    for (let i = 0; i < hits.length; i++) {
      combinedParts.push(hits[i].title || "", hits[i].content || "", hits[i].url || "");
    }
    const hay = normalizeAscii(combinedParts.join(" "));
    let matched = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (hay.indexOf(tokens[i]) !== -1) matched += 1;
    }
    termScore = matched / tokens.length;
  }

  const domains: Record<string, true> = {};
  const layers: Record<string, true> = {};
  let domainCount = 0;
  let layerCount = 0;
  for (let i = 0; i < hits.length; i++) {
    const d = extractDomainFromUrl(hits[i].url);
    if (d && !domains[d]) {
      domains[d] = true;
      domainCount += 1;
    }
    const l = hits[i].layer || "surface";
    if (!layers[l]) {
      layers[l] = true;
      layerCount += 1;
    }
  }

  const countScore = Math.min(1, hits.length / 8);
  const diversityScore = Math.min(1, domainCount / 5);
  const layerScore = Math.min(1, layerCount / 3);
  const raw = termScore * 0.52 + countScore * 0.20 + diversityScore * 0.16 + layerScore * 0.12;
  return Math.max(0, Math.min(1, Math.round(raw * 100) / 100));
}

/**
 * Odporny na CORS klient HTTP GET (na Electronie używa mostu `desktop().agentTool("http")`).
 */
export async function corsResilientGet(url: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return "";
  try {
    const res = await fetchTimeout(url, { method: "GET" }, timeoutMs);
    if (res && res.ok) {
      return await res.text();
    }
  } catch {
    /* CORS na rendererze Electrona lub chwilowy błąd sieci — spróbuj most desktopowy */
  }
  if (isDesktop()) {
    const d = desktop();
    if (d && d.agentTool) {
      try {
        const resp = await d.agentTool("http", { url, method: "GET" });
        if (resp && resp.ok && typeof resp.body === "string") {
          return resp.body;
        }
      } catch {
        /* ignore */
      }
    }
  }
  return "";
}

function safeJsonParse(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function searchDeepTech(
  query: string,
  httpGet: (url: string, timeoutMs: number) => Promise<string>,
  timeoutMs: number,
): Promise<LayeredSearchHit[]> {
  const out: LayeredSearchHit[] = [];
  const enc = encodeURIComponent(query);

  const hnTask = (async (): Promise<void> => {
    const text = await httpGet("https://hn.algolia.com/api/v1/search?query=" + enc + "&hitsPerPage=4", timeoutMs);
    const data = safeJsonParse(text) as { hits?: Array<Record<string, unknown>> } | null;
    const items = data && Array.isArray(data.hits) ? data.hits : [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const objectId = String(it.objectID || "");
      const url = typeof it.url === "string" && /^https?:\/\//i.test(it.url)
        ? it.url
        : (objectId ? "https://news.ycombinator.com/item?id=" + encodeURIComponent(objectId) : "");
      const title = String(it.title || it.story_title || "").trim();
      const snippet = String(it.comment_text || it.story_text || "Dyskusja na Hacker News (" + String(it.points || 0) + " pkt, " + String(it.num_comments || 0) + " kom.)");
      if (url && title) {
        out.push({ title: sanitizeText(title, 180), url, content: sanitizeText(snippet, 320), layer: "deep_tech", source: "Hacker News" });
      }
    }
  })();

  const seTask = (async (): Promise<void> => {
    const text = await httpGet(
      "https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=3&q=" + enc,
      timeoutMs,
    );
    const data = safeJsonParse(text) as { items?: Array<Record<string, unknown>> } | null;
    const items = data && Array.isArray(data.items) ? data.items : [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const url = String(it.link || "");
      const title = String(it.title || "").trim();
      const tags = Array.isArray(it.tags) ? it.tags.slice(0, 4).join(", ") : "";
      const meta = "StackOverflow · wynik: " + String(it.score || 0) + " · odpowiedzi: " + String(it.answer_count || 0) + (tags ? " · tagi: " + tags : "");
      if (/^https?:\/\//i.test(url) && title) {
        out.push({ title: sanitizeText(title, 180), url, content: sanitizeText(meta, 280), layer: "deep_tech", source: "StackOverflow" });
      }
    }
  })();

  const ghTask = (async (): Promise<void> => {
    const text = await httpGet(
      "https://api.github.com/search/repositories?q=" + enc + "&sort=stars&order=desc&per_page=3",
      timeoutMs,
    );
    const data = safeJsonParse(text) as { items?: Array<Record<string, unknown>> } | null;
    const items = data && Array.isArray(data.items) ? data.items : [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const url = String(it.html_url || "");
      const title = String(it.full_name || it.name || "").trim();
      const desc = String(it.description || "Repozytorium GitHub");
      const meta = desc + " (" + String(it.stargazers_count || 0) + " ★, język: " + String(it.language || "brak") + ")";
      if (/^https?:\/\//i.test(url) && title) {
        out.push({ title: sanitizeText(title, 180), url, content: sanitizeText(meta, 320), layer: "deep_tech", source: "GitHub" });
      }
    }
  })();

  await Promise.allSettled([hnTask, seTask, ghTask]);
  return out;
}

function reconstructOpenAlexAbstract(index: unknown): string {
  if (!index || typeof index !== "object") return "";
  const map = index as Record<string, unknown>;
  const words: Array<{ pos: number; word: string }> = [];
  const keys = Object.keys(map);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const positions = map[k];
    if (!Array.isArray(positions)) continue;
    for (let j = 0; j < positions.length; j++) {
      const p = Number(positions[j]);
      if (isFinite(p) && p >= 0 && p < 60) {
        words.push({ pos: p, word: k });
      }
    }
  }
  words.sort((a, b) => a.pos - b.pos);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) out.push(words[i].word);
  return out.join(" ");
}

async function searchAcademic(
  query: string,
  httpGet: (url: string, timeoutMs: number) => Promise<string>,
  timeoutMs: number,
): Promise<LayeredSearchHit[]> {
  const out: LayeredSearchHit[] = [];
  const enc = encodeURIComponent(query);

  const openAlexTask = (async (): Promise<void> => {
    const text = await httpGet("https://api.openalex.org/works?search=" + enc + "&per-page=3", timeoutMs);
    const data = safeJsonParse(text) as { results?: Array<Record<string, unknown>> } | null;
    const items = data && Array.isArray(data.results) ? data.results : [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const title = String(it.title || it.display_name || "").trim();
      const doi = typeof it.doi === "string" && /^https?:\/\//i.test(it.doi) ? it.doi : "";
      const idUrl = typeof it.id === "string" && /^https?:\/\//i.test(it.id) ? it.id : "";
      const url = doi || idUrl;
      const year = it.publication_year ? String(it.publication_year) : "";
      const cited = it.cited_by_count != null ? String(it.cited_by_count) : "0";
      const abs = reconstructOpenAlexAbstract(it.abstract_inverted_index);
      const content = (year ? "[" + year + "] " : "") + "Cytowań: " + cited + (abs ? " · " + abs : "");
      if (url && title) {
        out.push({ title: sanitizeText(title, 180), url, content: sanitizeText(content, 340), layer: "academic", source: "OpenAlex" });
      }
    }
  })();

  const arxivTask = (async (): Promise<void> => {
    const xml = await httpGet(
      "https://export.arxiv.org/api/query?search_query=all:" + enc + "&start=0&max_results=3",
      timeoutMs,
    );
    if (!xml || xml.indexOf("<entry>") === -1) return;
    const entries = xml.split("<entry>").slice(1, 4);
    for (let i = 0; i < entries.length; i++) {
      const chunk = entries[i];
      const titleM = chunk.match(/<title>([\s\S]*?)<\/title>/i);
      const idM = chunk.match(/<id>([\s\S]*?)<\/id>/i);
      const sumM = chunk.match(/<summary>([\s\S]*?)<\/summary>/i);
      const url = idM ? stripTags(idM[1]).replace(/^http:\/\//i, "https://") : "";
      const title = titleM ? stripTags(titleM[1]) : "";
      const summary = sumM ? stripTags(sumM[1]) : "";
      if (/^https?:\/\//i.test(url) && title) {
        out.push({ title: sanitizeText(title, 180), url, content: sanitizeText(summary, 340), layer: "academic", source: "arXiv" });
      }
    }
  })();

  await Promise.allSettled([openAlexTask, arxivTask]);
  return out;
}

async function searchArchive(
  query: string,
  httpGet: (url: string, timeoutMs: number) => Promise<string>,
  timeoutMs: number,
): Promise<LayeredSearchHit[]> {
  const out: LayeredSearchHit[] = [];
  const enc = encodeURIComponent(query);

  const iaTask = (async (): Promise<void> => {
    const text = await httpGet(
      "https://archive.org/advancedsearch.php?q=" + enc + "&fl[]=identifier,title,description,year&rows=3&output=json",
      timeoutMs,
    );
    const data = safeJsonParse(text) as { response?: { docs?: Array<Record<string, unknown>> } } | null;
    const docs = data && data.response && Array.isArray(data.response.docs) ? data.response.docs : [];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      const id = String(d.identifier || "").trim();
      const title = String(d.title || id).trim();
      const desc = Array.isArray(d.description) ? String(d.description[0] || "") : String(d.description || "");
      const year = d.year ? "[" + String(d.year) + "] " : "";
      if (id && title) {
        out.push({
          title: sanitizeText(title, 180),
          url: "https://archive.org/details/" + encodeURIComponent(id),
          content: sanitizeText(year + (desc || "Archiwalny zasób Internet Archive"), 320),
          layer: "archive",
          source: "Internet Archive",
        });
      }
    }
  })();

  const targetUrl = extractQueryUrl(query) || extractQueryDomain(query);
  const waybackTask = (async (): Promise<void> => {
    if (!targetUrl) return;
    const text = await httpGet("https://archive.org/wayback/available?url=" + encodeURIComponent(targetUrl), timeoutMs);
    const data = safeJsonParse(text) as {
      archived_snapshots?: { closest?: { available?: boolean; url?: string; timestamp?: string } };
    } | null;
    const closest = data && data.archived_snapshots ? data.archived_snapshots.closest : null;
    if (closest && closest.available && closest.url && /^https?:\/\//i.test(closest.url)) {
      const snapUrl = closest.url.replace(/^http:\/\//i, "https://");
      const ts = String(closest.timestamp || "").slice(0, 8);
      out.push({
        title: sanitizeText("Wayback Machine snapshot: " + targetUrl, 180),
        url: snapUrl,
        content: sanitizeText("Najbliższa archiwalna migawka z Wayback Machine" + (ts ? " (" + ts + ")" : "") + ".", 240),
        layer: "archive",
        source: "Wayback Machine",
      });
    }
  })();

  await Promise.allSettled([iaTask, waybackTask]);
  return out;
}

export function parseAhmiaResultsHtml(html: string, maxResults = 5): LayeredSearchHit[] {
  if (!html) return [];
  const out: LayeredSearchHit[] = [];
  const blocks = html.split(/<li[^>]*class="[^"]*result[^"]*"[^>]*>/i).slice(1, maxResults + 4);
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const h4Match = blk.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
    const linkMatch = blk.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const pMatch = blk.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const rawHref = linkMatch ? stripTags(linkMatch[1]) : "";
    let cleanUrl = "";
    if (/^https?:\/\/ahmia\.fi\//i.test(rawHref)) {
      cleanUrl = rawHref;
    } else if (rawHref.indexOf("/search/redirect") === 0) {
      cleanUrl = "https://ahmia.fi" + rawHref;
    } else if (rawHref.indexOf("redirect_url=") !== -1) {
      cleanUrl = "https://ahmia.fi" + (rawHref.charAt(0) === "/" ? "" : "/") + rawHref;
    }
    const title = sanitizeText(h4Match ? h4Match[1] : (linkMatch ? linkMatch[2] : ""), 160);
    const snippet = sanitizeText(pMatch ? pMatch[1] : "Wzmianka z publicznego indeksu akademickiego Ahmia.fi (nieotwierana bezpośrednio).", 300);
    if (!title) continue;
    const onionRefMatch = blk.match(/([a-z2-7]{16,56}\.onion)/i);
    const safeUrl = cleanUrl && /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : "https://ahmia.fi/search/?q=" + encodeURIComponent(title.slice(0, 60));
    const note = onionRefMatch ? " [indeksowane źródło: " + onionRefMatch[1].slice(0, 12) + "….onion — tylko podgląd metadanych]" : "";
    out.push({
      title: title + " (Ahmia.fi)",
      url: safeUrl,
      content: sanitizeText(snippet + note, 340),
      layer: "legal_osint",
      source: "Ahmia.fi (indeks publiczny)",
    });
    if (out.length >= maxResults) break;
  }
  return out;
}

async function searchLegalOsint(
  query: string,
  httpGet: (url: string, timeoutMs: number) => Promise<string>,
  timeoutMs: number,
): Promise<{ hits: LayeredSearchHit[]; blockedReason?: string }> {
  const decision = evaluateLegalOsintSafety(query);
  if (!decision.allowed) {
    return { hits: [], blockedReason: decision.reason };
  }

  const out: LayeredSearchHit[] = [];
  const enc = encodeURIComponent(query);
  const domain = extractQueryDomain(query);
  const cveMatch = query.match(/(CVE-\d{4}-\d{4,7})/i);

  const crtTask = (async (): Promise<void> => {
    if (!domain) return;
    const text = await httpGet("https://crt.sh/?q=%25." + encodeURIComponent(domain) + "&output=json", timeoutMs);
    const arr = safeJsonParse(text);
    if (!Array.isArray(arr) || !arr.length) return;
    const seenSub: Record<string, true> = {};
    const subs: string[] = [];
    for (let i = 0; i < arr.length && subs.length < 12; i++) {
      const row = arr[i] as Record<string, unknown>;
      const names = String(row.name_value || "").split(/\r?\n/);
      for (let j = 0; j < names.length && subs.length < 12; j++) {
        const sub = names[j].trim().toLowerCase();
        if (sub && !seenSub[sub]) {
          seenSub[sub] = true;
          subs.push(sub);
        }
      }
    }
    if (subs.length) {
      out.push({
        title: sanitizeText("crt.sh Certificate Transparency: " + domain, 180),
        url: "https://crt.sh/?q=%25." + encodeURIComponent(domain),
        content: sanitizeText("Publicznie wystawione nazwy certyfikatów TLS: " + subs.join(", "), 340),
        layer: "legal_osint",
        source: "crt.sh",
      });
    }
  })();

  const cveTask = (async (): Promise<void> => {
    if (cveMatch && cveMatch[1]) {
      const cveId = cveMatch[1].toUpperCase();
      const text = await httpGet("https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=" + encodeURIComponent(cveId), timeoutMs);
      const data = safeJsonParse(text) as { vulnerabilities?: Array<{ cve?: Record<string, unknown> }> } | null;
      const vuln = data && Array.isArray(data.vulnerabilities) && data.vulnerabilities[0] ? data.vulnerabilities[0].cve : null;
      if (vuln) {
        const descs = Array.isArray(vuln.descriptions) ? (vuln.descriptions as Array<{ lang?: string; value?: string }>) : [];
        let desc = "";
        for (let i = 0; i < descs.length; i++) {
          if (descs[i].lang === "en") { desc = String(descs[i].value || ""); break; }
        }
        out.push({
          title: sanitizeText(cveId + " (NVD CVE)", 180),
          url: "https://nvd.nist.gov/vuln/detail/" + encodeURIComponent(cveId),
          content: sanitizeText(desc || "Wpis podatności w bazie NVD.", 340),
          layer: "legal_osint",
          source: "NVD CVE",
        });
      }
      return;
    }
    if (/cve|podatnosc|vuln|exploit|security|bezpiecz/i.test(normalizeAscii(query))) {
      const text = await httpGet("https://cve.circl.lu/api/search/" + enc, timeoutMs);
      const data = safeJsonParse(text) as { results?: Array<Record<string, unknown>> } | Array<Record<string, unknown>> | null;
      const items = Array.isArray(data)
        ? data.slice(0, 3)
        : (data && Array.isArray(data.results) ? data.results.slice(0, 3) : []);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const id = String(it.id || it.cve || "").trim();
        const sum = String(it.summary || it.description || "");
        if (id) {
          out.push({
            title: sanitizeText(id + " (CIRCL CVE)", 180),
            url: "https://cve.circl.lu/cve/" + encodeURIComponent(id),
            content: sanitizeText(sum || "Wpis z publicznej bazy podatności CIRCL.", 320),
            layer: "legal_osint",
            source: "CIRCL CVE",
          });
        }
      }
    }
  })();

  const ahmiaTask = (async (): Promise<void> => {
    const html = await httpGet("https://ahmia.fi/search/?q=" + enc, timeoutMs);
    const parsed = parseAhmiaResultsHtml(html, 4);
    for (let i = 0; i < parsed.length; i++) out.push(parsed[i]);
  })();

  await Promise.allSettled([crtTask, cveTask, ahmiaTask]);
  return { hits: out };
}

function emptyLayerCounts(): Record<ResearchLayer, number> {
  return { surface: 0, deep_tech: 0, academic: 0, archive: 0, legal_osint: 0 };
}

/**
 * Uruchamia wielofalowy, nieustępliwy research w 5 legalnych warstwach informacji.
 */
export async function runRelentlessDeepResearch(
  query: string,
  opts: RelentlessResearchOptions = {},
): Promise<RelentlessResearchResult> {
  const q = String(query || "").trim();
  if (!q) {
    return {
      ok: false,
      query: "",
      wavesExecuted: 0,
      queriesTried: [],
      coverage: 0,
      sources: [],
      layerCounts: emptyLayerCounts(),
      legalOsintAllowed: false,
      pagesRead: [],
      markdownReport: "Podaj temat do głębokiego wyszukiwania.",
    };
  }

  const maxWaves = Math.max(1, Math.min(4, Number(opts.maxWaves) || DEFAULT_MAX_WAVES));
  const maxResults = Math.max(4, Math.min(30, Number(opts.maxResults) || DEFAULT_MAX_RESULTS));
  const targetCoverage = Math.max(0.3, Math.min(0.95, Number(opts.targetCoverage) || DEFAULT_TARGET_COVERAGE));
  const timeoutMs = Math.max(1500, Math.min(15000, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const includeLegalOsint = opts.includeLegalOsint !== false;
  const httpGet = opts.httpGetFn || corsResilientGet;
  const surfaceSearch = opts.searchFn || ((tq: string) => smartWebSearch(tq, { maxResults: 6 }));

  const variants = buildQueryExpansionVariants(q);
  const seenUrls: Record<string, true> = {};
  const collected: LayeredSearchHit[] = [];
  const layerCounts = emptyLayerCounts();
  const queriesTried: string[] = [];

  const addHits = (arr: LayeredSearchHit[]): void => {
    for (let i = 0; i < arr.length; i++) {
      const h = arr[i];
      const key = normalizeUrlKey(h.url);
      if (!key || seenUrls[key]) continue;
      seenUrls[key] = true;
      collected.push(h);
      layerCounts[h.layer] = (layerCounts[h.layer] || 0) + 1;
      if (collected.length >= maxResults) break;
    }
  };

  let legalOsintAllowed = false;
  let legalOsintBlockedReason: string | undefined;
  let wavesExecuted = 0;
  let coverage = 0;

  if (includeLegalOsint) {
    const decision = evaluateLegalOsintSafety(q);
    legalOsintAllowed = decision.allowed;
    legalOsintBlockedReason = decision.reason;
  }

  // Fala 1: zapytanie bazowe w warstwach surface + deep_tech + academic (+ wiadomości)
  wavesExecuted = 1;
  queriesTried.push(q);
  const wave1 = await Promise.allSettled([
    surfaceSearch(q).then((hits) =>
      hits.map((h) => ({
        title: sanitizeText(h.title || h.url, 180),
        url: h.url,
        content: sanitizeText(h.content || "", 360),
        layer: "surface" as ResearchLayer,
        source: "Sieć publiczna",
      })),
    ),
    opts.searchFn
      ? Promise.resolve([] as LayeredSearchHit[])
      : freeNewsSearch(q, 3).then((hits) =>
          hits.map((h) => ({
            title: sanitizeText(h.title || h.url, 180),
            url: h.url,
            content: sanitizeText(h.content || "", 300),
            layer: "surface" as ResearchLayer,
            source: "Google News PL",
          })),
        ),
    searchDeepTech(q, httpGet, timeoutMs),
    searchAcademic(q, httpGet, timeoutMs),
  ]);
  for (let i = 0; i < wave1.length; i++) {
    const r = wave1[i];
    if (r.status === "fulfilled") addHits(r.value);
  }
  coverage = computeEvidenceCoverage(q, collected);

  // Fala 2: archiwa (Internet Archive + Wayback Machine) oraz pierwszy wariant rozszerzony
  if (wavesExecuted < maxWaves && collected.length < maxResults && (coverage < targetCoverage || collected.length < 6 || layerCounts.archive === 0)) {
    wavesExecuted += 1;
    const q2 = variants[1] || q;
    if (queriesTried.indexOf(q2) === -1) queriesTried.push(q2);
    const wave2Tasks: Array<Promise<LayeredSearchHit[]>> = [
      searchArchive(q, httpGet, timeoutMs),
    ];
    if (coverage < targetCoverage || collected.length < 6) {
      wave2Tasks.push(
        surfaceSearch(q2).then((hits) =>
          hits.map((h) => ({
            title: sanitizeText(h.title || h.url, 180),
            url: h.url,
            content: sanitizeText(h.content || "", 360),
            layer: "surface" as ResearchLayer,
            source: "Sieć publiczna (fala 2)",
          })),
        ),
      );
    }
    const wave2 = await Promise.allSettled(wave2Tasks);
    for (let i = 0; i < wave2.length; i++) {
      const r = wave2[i];
      if (r.status === "fulfilled") addHits(r.value);
    }
    coverage = computeEvidenceCoverage(q, collected);
  }

  // Fala 3: legal_osint (crt.sh + CVE + publiczny indeks Ahmia.fi read-only) oraz kolejny wariant
  if (wavesExecuted < maxWaves && collected.length < maxResults && (includeLegalOsint || coverage < targetCoverage)) {
    wavesExecuted += 1;
    const q3 = variants[2] || q;
    if (queriesTried.indexOf(q3) === -1) queriesTried.push(q3);
    const tasks: Array<Promise<LayeredSearchHit[]>> = [];
    if (includeLegalOsint && legalOsintAllowed) {
      tasks.push(
        searchLegalOsint(q, httpGet, timeoutMs).then((res) => {
          if (res.blockedReason) legalOsintBlockedReason = res.blockedReason;
          return res.hits;
        }),
      );
    }
    if (coverage < targetCoverage && q3 !== q) {
      tasks.push(
        searchDeepTech(q3, httpGet, timeoutMs),
        searchAcademic(q3, httpGet, timeoutMs),
      );
    }
    const wave3 = await Promise.allSettled(tasks);
    for (let i = 0; i < wave3.length; i++) {
      const r = wave3[i];
      if (r.status === "fulfilled") addHits(r.value);
    }
    coverage = computeEvidenceCoverage(q, collected);
  }

  // Fala 4: ostatnie zawężone drążenie, jeśli pokrycie wciąż poniżej progu
  if (wavesExecuted < maxWaves && collected.length < maxResults && coverage < targetCoverage && variants[3]) {
    wavesExecuted += 1;
    const q4 = variants[3];
    if (queriesTried.indexOf(q4) === -1) queriesTried.push(q4);
    const wave4 = await Promise.allSettled([
      surfaceSearch(q4).then((hits) =>
        hits.map((h) => ({
          title: sanitizeText(h.title || h.url, 180),
          url: h.url,
          content: sanitizeText(h.content || "", 360),
          layer: "surface" as ResearchLayer,
          source: "Sieć publiczna (fala 4)",
        })),
      ),
      searchArchive(q4, httpGet, timeoutMs),
    ]);
    for (let i = 0; i < wave4.length; i++) {
      const r = wave4[i];
      if (r.status === "fulfilled") addHits(r.value);
    }
    coverage = computeEvidenceCoverage(q, collected);
  }

  // Opcjonalne bezpieczne doczytanie najlepszych stron publicznych (nigdy Ahmia/.onion)
  const pagesRead: RelentlessPageRead[] = [];
  const maxPages = Math.max(0, Math.min(2, opts.readTopPages ?? 0));
  const d = desktop();
  if (d && d.agentTool && maxPages > 0) {
    for (let i = 0; i < collected.length && pagesRead.length < maxPages; i++) {
      const hit = collected[i];
      if (hit.layer === "legal_osint" && /ahmia\.fi/i.test(hit.url)) continue;
      if (!/^https?:\/\//i.test(hit.url)) continue;
      try {
        const res = await d.agentTool("browser_read_public", { url: hit.url });
        if (res && res.ok) {
          const rawText = String(res.text || res.excerpt || res.body || "").slice(0, 1200);
          const wrapped = sanitizeUntrustedScreenContent(rawText, "web").wrappedObservation;
          pagesRead.push({
            url: hit.url,
            title: sanitizeFailReason(String(res.title || hit.title || hit.url)),
            excerpt: sanitizeText(rawText, 320),
            untrustedWrapped: wrapped,
          });
        }
      } catch {
        /* ignore single page read failure */
      }
    }
  }

  const layerSummary =
    "surface: " + layerCounts.surface +
    " · deep_tech: " + layerCounts.deep_tech +
    " · academic: " + layerCounts.academic +
    " · archive: " + layerCounts.archive +
    " · legal_osint: " + layerCounts.legal_osint;

  const lines: string[] = [
    "🔬 **Wielowarstwowy Deep Research: " + sanitizeFailReason(q) + "**",
    "Fale: " + wavesExecuted + "/" + maxWaves + " · Pokrycie dowodowe: " + Math.round(coverage * 100) + "% · Źródła: " + collected.length,
    "Warstwy: " + layerSummary,
  ];

  if (includeLegalOsint && !legalOsintAllowed && legalOsintBlockedReason) {
    lines.push("🛡 **Zapora prawna OSINT/Ahmia:** " + legalOsintBlockedReason);
  } else if (includeLegalOsint && legalOsintAllowed) {
    lines.push("ℹ Indeks Ahmia.fi działa wyłącznie w trybie read-only HTTPS (metadane, bez otwierania `.onion` i bez lokalnego Tora).");
  }

  if (collected.length) {
    lines.push("", "### Zebrane źródła (UNTRUSTED_OBSERVATION)");
    for (let i = 0; i < collected.length; i++) {
      const h = collected[i];
      lines.push(
        "[" + (i + 1) + "] [" + h.layer + " / " + h.source + "] " + h.title +
          "\n" + h.content +
          "\nŹródło: " + h.url,
      );
    }
  } else {
    lines.push("", "Nie znaleziono wyników w żadnej z dostępnych warstw sieciowych.");
  }

  if (pagesRead.length) {
    lines.push("", "### Odczytane strony publiczne");
    for (let i = 0; i < pagesRead.length; i++) {
      lines.push("- **" + pagesRead[i].title + "** (" + pagesRead[i].url + "): " + pagesRead[i].excerpt);
    }
  }

  return {
    ok: collected.length > 0,
    query: q,
    wavesExecuted,
    queriesTried,
    coverage,
    sources: collected,
    layerCounts,
    legalOsintAllowed,
    legalOsintBlockedReason,
    pagesRead,
    markdownReport: lines.join("\n\n"),
  };
}
