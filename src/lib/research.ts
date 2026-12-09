// Realne wyszukiwanie w sieci (Tavily) — wspólny silnik dla Łowcy Okazji i innych funkcji,
// które potrzebują PRAWDZIWYCH wyników (nie zmyślonych przez model). Czyste funkcje pomocnicze
// (grounding) są testowalne; samo zapytanie sieciowe jest cienkie i odporne na błędy.
import { Capacitor } from "@capacitor/core";
import { desktop, isDesktop } from "./desktop";
import { store } from "./store";
import { fetchTimeout, appTokenHeader } from "./http";

export interface SearchHit { title: string; url: string; content: string }

/** Czy mamy realne wyszukiwanie w sieci? Klucz Tavily LUB skonfigurowany BFF (klucz po stronie serwera). */
export function hasWebSearch(): boolean {
  return !!(store.settings.tavilyApiKey?.trim() || store.settings.proxyUrl?.trim());
}

/** Pure: znormalizuj wyniki Tavily do trafień (tytuł/URL/treść), tylko http(s), bez duplikatów URL. */
function mapResults(arr: unknown): SearchHit[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const r of arr as { title?: string; url?: string; content?: string }[]) {
    const url = String(r?.url || "");
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue; // odsiej nie-http i powtórki domen/URLi
    seen.add(url);
    out.push({ title: String(r?.title || url), url, content: String(r?.content || "") });
  }
  return out;
}

/**
 * Realne wyszukiwanie → lista trafień. Najpierw przez BFF (`/v1/search`) gdy jest proxy: to działa na
 * telefonie/web (api.tavily.com bywa blokowane CORS-em) i pozwala trzymać klucz po stronie serwera.
 * Gdy proxy nie ma albo zwróci pusto — wywołanie bezpośrednie kluczem użytkownika (desktop/Electron).
 * Pusta lista przy braku konfiguracji/błędzie (graceful).
 */
export async function tavilySearch(query: string, opts: { maxResults?: number; depth?: "basic" | "advanced" } = {}): Promise<SearchHit[]> {
  if (!query.trim()) return [];
  const s = store.settings;
  const max = opts.maxResults ?? 8;
  const proxy = s.proxyUrl?.trim();
  // 1) Przez BFF — bez problemów z CORS, klucz Tavily po stronie serwera (env TAVILY_API_KEY).
  if (proxy) {
    try {
      const res = await fetchTimeout(
        `${proxy.replace(/\/$/, "")}/v1/search`,
        { method: "POST", headers: { "content-type": "application/json", ...appTokenHeader() }, body: JSON.stringify({ query, max_results: max }) },
        12000,
      );
      const data = await res.json().catch(() => null);
      const hits = mapResults(data?.results);
      if (hits.length) return hits;
    } catch {
      /* spróbuj bezpośrednio niżej */
    }
  }
  // 2) Bezpośrednio do Tavily kluczem użytkownika — przez bramkę budżetu AutoCore.
  const { resolveService, reportOutcome } = await import("./autocore/gateway");
  const svc = resolveService("search");
  const key = svc.allowed ? svc.apiKey : "";
  if (!key) return [];
  const depth = opts.depth ?? "advanced";
  const t0 = Date.now();
  try {
    const res = await fetchTimeout(
      "https://api.tavily.com/search",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ api_key: key, query, max_results: max, include_answer: false, search_depth: depth }),
      },
      12000,
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      reportOutcome("tavily", depth, key, false, { error: new Error(`Tavily ${res.status}`) });
      return [];
    }
    reportOutcome("tavily", depth, key, true, { latencyMs: Date.now() - t0, units: 1 });
    return mapResults(data.results);
  } catch (e) {
    reportOutcome("tavily", depth, key, false, { error: e });
    return [];
  }
}

/** Pure: blok „REALNE WYNIKI" do wstrzyknięcia w prompt, by model wyłuskał oferty z prawdziwych danych. */
export function groundingBlock(hits: SearchHit[], max = 10): string {
  if (!hits.length) return "";
  const lines = hits.slice(0, max).map((h, i) => `[${i + 1}] ${h.title}\n${h.content.slice(0, 280)}\n${h.url}`);
  return "\n\nREALNE WYNIKI WYSZUKIWANIA (korzystaj z tych danych i URLi — NIE wymyślaj linków ani cen):\n" + lines.join("\n\n");
}

function stripHtmlTags(raw: string): string {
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

function decodeDdgRedirect(href: string): string {
  const raw = String(href || "").trim();
  const m = raw.match(/[?&]uddg=([^&]+)/i);
  if (m && m[1]) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      /* ignore */
    }
  }
  if (raw.startsWith("//")) return `https:${raw}`;
  return raw;
}

/**
 * Bezkluczowe wyszukiwanie publiczne (działa od razu bez klucza Tavily):
 * 1) DuckDuckGo HTML (na Androidzie APK przez CapacitorHttp oraz na serwerze/desktopie),
 * 2) Wikipedia PL + EN z `origin=*` (pełne wsparcie CORS w każdej przeglądarce i APK).
 */
export async function freeWebSearch(query: string, opts: { maxResults?: number } = {}): Promise<SearchHit[]> {
  const q = String(query || "").trim();
  if (!q) return [];
  const max = opts.maxResults ?? 6;
  const collected: SearchHit[] = [];

  // 1) DuckDuckGo HTML (świetne na Androidzie APK z CapacitorHttp.request — prawdziwe sklepy, strony, oferty)
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=pl-pl`;
    let html = "";
    const isNative = typeof Capacitor?.isNativePlatform === "function" && Capacitor.isNativePlatform();
    if (isNative) {
      const capMod = (await import("@capacitor/core")) as unknown as {
        CapacitorHttp?: { request: (opts: Record<string, unknown>) => Promise<{ status: number; data: unknown }> };
      };
      if (typeof capMod?.CapacitorHttp?.request === "function") {
        const capResp = await capMod.CapacitorHttp.request({
          url: ddgUrl,
          method: "GET",
          connectTimeout: 6500,
          readTimeout: 6500,
          responseType: "text",
        });
        if (capResp.status >= 200 && capResp.status < 300) {
          html = typeof capResp.data === "string" ? capResp.data : String(capResp.data || "");
        }
      }
    }
    if (!html) {
      try {
        const res = await fetchTimeout(ddgUrl, { method: "GET" }, 6500);
        if (res.ok) html = await res.text();
      } catch {
        /* CORS na rendererze Electrona lub offline — niżej fallback przez desktop HTTP adapter */
      }
    }
    if (!html && isDesktop()) {
      const d = desktop();
      if (d?.agentTool) {
        const bridgeResp = await d.agentTool("http", { url: ddgUrl, method: "GET" }).catch(() => null);
        if (bridgeResp?.ok && typeof bridgeResp.body === "string") {
          html = bridgeResp.body;
        }
      }
    }
    if (html) {
      const blocks = html.split(/class="result__body"/i).slice(1, max + 3);
      for (const blk of blocks) {
        const aMatch = blk.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!aMatch) continue;
        const url = decodeDdgRedirect(stripHtmlTags(aMatch[1]));
        const title = stripHtmlTags(aMatch[2]);
        const snipMatch = blk.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
        const content = snipMatch ? stripHtmlTags(snipMatch[1]) : "";
        if (/^https?:\/\//i.test(url) && !/duckduckgo\.com\/y\.js/i.test(url) && title) {
          collected.push({ title, url, content });
        }
        if (collected.length >= max) break;
      }
    }
  } catch {
    /* w przeglądarce web CORS może zablokować DDG — poniżej działa Wikipedia z origin=* */
  }

  if (collected.length >= max) return mapResults(collected).slice(0, max);

  // 2) Wikipedia PL (CORS `origin=*` — działa w 100% w przeglądarce i APK)
  for (const wikiHost of ["pl.wikipedia.org", "en.wikipedia.org"]) {
    if (collected.length >= max) break;
    try {
      const wUrl = `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&utf8=1&format=json&origin=*&srlimit=4`;
      const res = await fetchTimeout(wUrl, { method: "GET" }, 5500);
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.query?.search) ? data.query.search : [];
      for (const item of list) {
        const title = String(item?.title || "").trim();
        if (!title) continue;
        const url = `https://${wikiHost}/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
        const content = stripHtmlTags(String(item?.snippet || ""));
        collected.push({ title: `${title} (${wikiHost.startsWith("pl") ? "Wikipedia PL" : "Wikipedia"})`, url, content });
        if (collected.length >= max) break;
      }
    } catch {
      /* ignore */
    }
  }

  return mapResults(collected).slice(0, max);
}

/** Bezkluczowe najnowsze wiadomości (Google News PL RSS + fallback freeWebSearch). */
export async function freeNewsSearch(topic: string, maxResults = 6): Promise<SearchHit[]> {
  const q = String(topic || "").trim();
  if (!q) return [];
  const hits: SearchHit[] = [];
  try {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=pl&gl=PL&ceid=PL:pl`;
    const res = await fetchTimeout(rssUrl, { method: "GET" }, 6500);
    if (res.ok) {
      const xml = await res.text();
      const items = xml.split(/<item>/i).slice(1, maxResults + 2);
      for (const rawItem of items) {
        const endIdx = rawItem.indexOf("</item>");
        const chunk = endIdx >= 0 ? rawItem.slice(0, endIdx) : rawItem;
        const titleMatch = chunk.match(/<title>([\s\S]*?)<\/title>/i);
        const linkMatch = chunk.match(/<link>([\s\S]*?)<\/link>/i);
        const dateMatch = chunk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
        const srcMatch = chunk.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
        const title = titleMatch ? stripHtmlTags(titleMatch[1]) : "";
        const url = linkMatch ? stripHtmlTags(linkMatch[1]) : "";
        const meta = [srcMatch ? stripHtmlTags(srcMatch[1]) : "", dateMatch ? stripHtmlTags(dateMatch[1]) : ""]
          .filter(Boolean)
          .join(" · ");
        if (title && /^https?:\/\//i.test(url)) {
          hits.push({ title, url, content: meta || title });
        }
        if (hits.length >= maxResults) break;
      }
    }
  } catch {
    /* fallback niżej */
  }
  if (hits.length > 0) return mapResults(hits).slice(0, maxResults);
  return freeWebSearch(`wiadomości ${q}`, { maxResults });
}

/** Uniwersalne wyszukiwanie: najpierw BFF / Tavily (gdy skonfigurowane), a gdy pusto — darmowe źródła bez kluczy. */
export async function smartWebSearch(query: string, opts: { maxResults?: number } = {}): Promise<SearchHit[]> {
  if (hasWebSearch()) {
    const primary = await tavilySearch(query, opts);
    if (primary.length > 0) return primary;
  }
  return freeWebSearch(query, opts);
}
