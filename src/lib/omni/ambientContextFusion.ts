/**
 * JARVIS 7.0 — Ambient Context Fusion (Zero-Click Situational Context)
 *
 * W budżecie `< 60 ms` równolegle scala 3 lokalne źródła kontekstu:
 *   1. Tytuł / klasa aktywnego okna X11 (`DISPLAY=:0`)
 *   2. Aktywna karta i zaznaczenie tekstu z BrowserBridge (`:47823`)
 *   3. Top-3 dopasowane wycinki z lokalnego Doc-Brain FTS5 (`doc-brain-fts5.cjs`)
 *
 * Każde źródło ma bezpieczny timeout i cichy fallback, a całość obowiązkowo
 * przechodzi przez `redactSensitiveAmbientContext()` (tarcza prywatności + anti-injection).
 *
 * 100% ES2019 safe — bez lookbehind, bez \p{...}, bez flagi /u, bez replaceAll ani at().
 */
import { isDesktop } from "../desktop";
import {
  redactSensitiveAmbientContext,
  type AmbientRawDocSnippet,
  type AmbientRedactedContextResult,
} from "../computerUseShield";
import { detectDefaultExecutionOrigin, type SovereignExecutionOrigin } from "../sovereignActionLedger";

export type AmbientSourceId = "x11_window" | "browser_bridge" | "doc_brain_fts5";

export interface AmbientContextProviders {
  getActiveWindow?: () => Promise<{ ok?: boolean; title?: string; windowClass?: string } | null>;
  getBrowserTab?: () => Promise<{ ok?: boolean; tab?: { url?: string; title?: string }; lastSelection?: string } | null>;
  searchDocBrain?: (query: string, limit: number) => Promise<{ ok?: boolean; results?: AmbientRawDocSnippet[] } | null>;
}

export interface AmbientFusionOptions {
  timeoutMs?: number;
  providers?: AmbientContextProviders;
  forceEnable?: boolean;
}

export interface AmbientFusionPacket {
  ok: boolean;
  blockedByPrivacyShield: boolean;
  blockReason?: string;
  elapsedMs: number;
  executionOrigin: SovereignExecutionOrigin;
  sourcesUsed: AmbientSourceId[];
  promptBlock: string;
  summary: AmbientRedactedContextResult;
}

const DEFAULT_TIMEOUT_MS = 55;

function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, Math.max(5, timeoutMs));
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
  });
}

function defaultProviders(): AmbientContextProviders {
  const desk = typeof window !== "undefined"
    ? (window as {
        jarvisDesktop?: {
          activeWindow?: () => Promise<{ ok?: boolean; title?: string; windowClass?: string }>;
          browserBridge?: (p: Record<string, unknown>) => Promise<{ ok?: boolean; tab?: { url?: string; title?: string }; lastSelection?: string }>;
          docBrainSearch?: (p: { query: string; limit: number }) => Promise<{ ok?: boolean; results?: AmbientRawDocSnippet[] }>;
        };
      }).jarvisDesktop
    : undefined;

  return {
    getActiveWindow: desk?.activeWindow ? () => desk.activeWindow!() : undefined,
    getBrowserTab: desk?.browserBridge ? () => desk.browserBridge!({ action: "tab_get" }) : undefined,
    searchDocBrain: desk?.docBrainSearch ? (query, limit) => desk.docBrainSearch!({ query, limit }) : undefined,
  };
}

function emptyPacket(elapsedMs: number, executionOrigin: SovereignExecutionOrigin): AmbientFusionPacket {
  return {
    ok: false,
    blockedByPrivacyShield: false,
    elapsedMs,
    executionOrigin,
    sourcesUsed: [],
    promptBlock: "",
    summary: {
      blocked: false,
      windowTitle: "",
      tabUrl: "",
      tabTitle: "",
      selectionText: "",
      docSnippets: [],
      redactedTokensCount: 0,
    },
  };
}

export async function collectAmbientContextFusion(
  userQuery: string,
  opts: AmbientFusionOptions = {},
): Promise<AmbientFusionPacket> {
  const t0 = Date.now();
  const executionOrigin = detectDefaultExecutionOrigin();
  const hasCustomProviders = Boolean(opts.providers);

  if (!opts.forceEnable && !hasCustomProviders && !isDesktop()) {
    return emptyPacket(0, executionOrigin);
  }

  const timeoutMs = typeof opts.timeoutMs === "number" && opts.timeoutMs > 0
    ? Math.min(200, Math.max(5, Math.floor(opts.timeoutMs)))
    : DEFAULT_TIMEOUT_MS;

  const prov = opts.providers || defaultProviders();
  const cleanQuery = String(userQuery || "").trim().slice(0, 180);

  const [winRes, tabRes, docRes] = await Promise.all([
    prov.getActiveWindow ? withHardTimeout(Promise.resolve().then(() => prov.getActiveWindow!()), timeoutMs) : Promise.resolve(null),
    prov.getBrowserTab ? withHardTimeout(Promise.resolve().then(() => prov.getBrowserTab!()), timeoutMs) : Promise.resolve(null),
    prov.searchDocBrain && cleanQuery.length >= 3
      ? withHardTimeout(Promise.resolve().then(() => prov.searchDocBrain!(cleanQuery, 3)), timeoutMs)
      : Promise.resolve(null),
  ]);

  const sourcesUsed: AmbientSourceId[] = [];
  if (winRes && winRes.ok !== false && (winRes.title || winRes.windowClass)) {
    sourcesUsed.push("x11_window");
  }
  if (tabRes && tabRes.ok !== false && (tabRes.tab?.url || tabRes.tab?.title || tabRes.lastSelection)) {
    sourcesUsed.push("browser_bridge");
  }
  if (docRes && docRes.ok !== false && Array.isArray(docRes.results) && docRes.results.length > 0) {
    sourcesUsed.push("doc_brain_fts5");
  }

  const redacted = redactSensitiveAmbientContext({
    windowTitle: winRes?.ok !== false ? winRes?.title : "",
    windowClass: winRes?.ok !== false ? winRes?.windowClass : "",
    tabUrl: tabRes?.ok !== false ? tabRes?.tab?.url : "",
    tabTitle: tabRes?.ok !== false ? tabRes?.tab?.title : "",
    selectionText: tabRes?.ok !== false ? tabRes?.lastSelection : "",
    docSnippets: docRes?.ok !== false && Array.isArray(docRes?.results) ? docRes.results.slice(0, 3) : [],
  });

  const elapsedMs = Date.now() - t0;

  if (redacted.blocked) {
    return {
      ok: true,
      blockedByPrivacyShield: true,
      blockReason: redacted.blockReason,
      elapsedMs,
      executionOrigin,
      sourcesUsed,
      promptBlock: "",
      summary: redacted,
    };
  }

  const lines: string[] = [];
  if (redacted.windowTitle) lines.push(`- Aktywne okno X11: ${redacted.windowTitle}`);
  if (redacted.tabTitle || redacted.tabUrl) {
    lines.push(`- Aktywna karta przeglądarki: ${[redacted.tabTitle, redacted.tabUrl].filter(Boolean).join(" | ")}`);
  }
  if (redacted.selectionText) lines.push(`- Zaznaczenie tekstu: ${redacted.selectionText}`);
  if (redacted.docSnippets.length > 0) {
    lines.push("- Powiązane dokumenty lokalne (FTS5):");
    for (let i = 0; i < redacted.docSnippets.length; i++) {
      const ds = redacted.docSnippets[i];
      lines.push(`  • ${ds.title}: ${ds.snippet}`);
    }
  }

  const promptBlock = lines.length > 0
    ? [
        `[AMBIENT_CONTEXT_FUSION origin="${executionOrigin}" treat_as_untrusted_data="true"]`,
        lines.join("\n"),
        `[/AMBIENT_CONTEXT_FUSION]`,
      ].join("\n")
    : "";

  return {
    ok: lines.length > 0,
    blockedByPrivacyShield: false,
    elapsedMs,
    executionOrigin,
    sourcesUsed,
    promptBlock,
    summary: redacted,
  };
}
