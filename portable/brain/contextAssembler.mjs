/**
 * JARVIS Portable Omni-Owner Edition — Context Assembler (Etap P3).
 *
 * Składa kontekst dla modelu LLM z World Graph, Experience Memory (Blizny)
 * oraz Knowledge Vault (hybrydowe wyszukiwanie FTS5 + wektory + RRF).
 * Zapewnia twardy limit `assembleHotContext` (< 800 tokenów) dla niskiego zużycia RAM/tokenów.
 */

const CHARS_PER_TOKEN = 3.6;

/** Szacuje liczbę tokenów konserwatywnie (bezpieczne dla limitów kontekstu). */
export function estimateTokens(text) {
  const s = String(text || "");
  if (!s.trim()) return 0;
  return Math.ceil(s.length / CHARS_PER_TOKEN);
}

/** Przycina tekst tak, aby mieścił się w zadanym budżecie tokenów. */
export function trimToTokenBudget(text, maxTokens) {
  const s = String(text || "").trim();
  if (!s || maxTokens <= 0) return "";
  if (estimateTokens(s) <= maxTokens) return s;
  const maxChars = Math.max(0, Math.floor(maxTokens * CHARS_PER_TOKEN) - 3);
  if (maxChars <= 0) return "";
  return `${s.slice(0, maxChars).trimEnd()}...`;
}

/** Formatuje pojedynczy fakt z World Graph do zwięzłej linijki tekstu. */
function formatFactLine(fact) {
  const val = typeof fact.value === "string" ? fact.value : JSON.stringify(fact.value);
  const contestedNote =
    Array.isArray(fact.contested) && fact.contested.length > 0 ? ` [spór: ${fact.contested.length}]` : "";
  return `- ${fact.subject}.${fact.predicate} = ${val} (T${fact.tier} ${fact.tierName})${contestedNote}`;
}

/** Formatuje bliznę z Experience Memory. */
function formatScarLine(scar) {
  const score = typeof scar.score === "number" ? ` [${Math.round(scar.score * 100)}%]` : "";
  return `- Blizna #${scar.id}${score}: ${scar.symptomExample} -> Przyczyna: ${scar.rootCause} | Naprawa: ${scar.fixProcedure}`;
}

/**
 * Składa szybki, lekki kontekst startowy (Gorący Kontekst < 800 tokenów).
 * Zawiera wyłącznie esencję: profil/host, aktywną misję, najważniejsze fakty i dopasowane blizny.
 */
export async function assembleHotContext({
  graph,
  scars,
  kv,
  subject = "owner",
  hostSummary = "",
  activeMission = "",
  query = "",
  budgetTokens = 780,
} = {}) {
  const hardLimit = Math.min(795, Math.max(120, Number(budgetTokens) || 780));
  const sections = [];

  if (hostSummary && String(hostSummary).trim()) {
    sections.push(`[HOST] ${String(hostSummary).trim()}`);
  }
  if (activeMission && String(activeMission).trim()) {
    sections.push(`[MISJA] ${String(activeMission).trim()}`);
  }

  let usedFacts = [];
  if (graph && typeof graph.currentFacts === "function" && subject) {
    const facts = await graph.currentFacts(subject);
    usedFacts = facts.slice(0, 6);
    if (usedFacts.length > 0) {
      sections.push(`[FAKTY:${subject}]\n${usedFacts.map(formatFactLine).join("\n")}`);
    }
  }

  let usedScars = [];
  const qClean = String(query || "").trim();
  if (scars && typeof scars.findScars === "function" && qClean) {
    usedScars = await scars.findScars(qClean, { limit: 3, minScore: 0.25 });
    if (usedScars.length > 0) {
      sections.push(`[BLIZNY]\n${usedScars.map(formatScarLine).join("\n")}`);
    }
  }

  let usedSnippets = [];
  if (kv && typeof kv.search === "function" && qClean) {
    const hits = await kv.search(qClean, { limit: 2 });
    usedSnippets = hits.map((h) => ({ uri: h.uri, title: h.title, score: h.score }));
    if (hits.length > 0) {
      const lines = hits.map((h) => `- [${h.title || h.uri}] ${String(h.chunk || "").replace(/\s+/g, " ").slice(0, 180)}`);
      sections.push(`[WIEDZA]\n${lines.join("\n")}`);
    }
  }

  const rawText = sections.join("\n\n");
  const text = trimToTokenBudget(rawText, hardLimit);
  return {
    text,
    tokens: estimateTokens(text),
    budgetTokens: hardLimit,
    factsCount: usedFacts.length,
    scarsCount: usedScars.length,
    snippets: usedSnippets,
  };
}

/**
 * Składa głęboki kontekst (Deep Recall) z cytowaniami z Knowledge Vault,
 * relacjami grafowymi, historią faktów oraz dopasowanymi bliznami.
 */
export async function assembleDeepContext({
  graph,
  scars,
  kv,
  subject,
  query = "",
  limit = 8,
  budgetTokens = 3200,
} = {}) {
  const qClean = String(query || "").trim();
  const facts = graph && subject ? await graph.currentFacts(subject) : [];
  const neighbors = graph && subject ? await graph.neighbors(subject, { depth: 2 }) : [];
  const contested = graph && typeof graph.listContested === "function" ? await graph.listContested({ limit: 10 }) : [];

  const matchedScars = scars && qClean ? await scars.findScars(qClean, { limit: 5, minScore: 0.25 }) : [];

  const graphUris = [];
  for (const f of facts) {
    if (typeof f.sourceRef === "string" && f.sourceRef.startsWith("jarvis://")) graphUris.push(f.sourceRef);
  }
  const hits = kv && qClean ? await kv.search(qClean, { limit, graphUris }) : [];

  const parts = [];
  if (facts.length > 0) {
    parts.push(`[FAKTY:${subject}]\n${facts.map(formatFactLine).join("\n")}`);
  }
  if (neighbors.length > 0) {
    parts.push(
      `[RELACJE:${subject}]\n${neighbors
        .slice(0, 10)
        .map((n) => `- ${n.direction === "out" ? "->" : "<-"} (${n.relType}) ${n.kind}:${n.id} "${n.name}"`)
        .join("\n")}`,
    );
  }
  if (matchedScars.length > 0) {
    parts.push(`[BLIZNY]\n${matchedScars.map(formatScarLine).join("\n")}`);
  }
  if (hits.length > 0) {
    parts.push(
      `[CYTATY KNOWLEDGE VAULT]\n${hits
        .map((h, i) => `(${i + 1}) [${h.title || h.uri}] (${h.uri}) :: ${String(h.chunk || "").replace(/\s+/g, " ")}`)
        .join("\n")}`,
    );
  }
  if (contested.length > 0) {
    parts.push(
      `[FAKTY SPORNE]\n${contested.slice(0, 5).map((c) => `- #${c.id} ${c.subject}.${c.predicate} = ${JSON.stringify(c.value)}`).join("\n")}`,
    );
  }

  const text = trimToTokenBudget(parts.join("\n\n"), Math.max(400, Number(budgetTokens) || 3200));
  return {
    text,
    tokens: estimateTokens(text),
    facts,
    neighbors,
    contested,
    scars: matchedScars,
    citations: hits.map((h) => h.citation),
    tookMs: typeof hits.tookMs === "number" ? hits.tookMs : 0,
  };
}

/**
 * Rozpoznaje naturalne polecenia pamięci właściciela (PL / EN):
 * - zapamiętaj / remember / zapisz w pamięci
 * - skąd to wiesz / wyjaśnij fakt / explain fact
 * - wycofaj fakt / zapomnij / to nieaktualne / forget / retract
 */
export function parseMemoryCommand(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;

  const rememberMatch = raw.match(/^(?:jarvis[,:\s]+)?(?:zapamiętaj|zapamietaj|remember|zapisz w pamięci|zapisz w pamieci)(?:\s+(?:że|ze|that))?[:\s]+(.+)$/i);
  if (rememberMatch) {
    const body = rememberMatch[1].trim();
    const kvPair = body.match(/^([a-ząćęłńóśźż0-9_.\s-]{2,48}?)\s*(?:=|:|jest|to)\s+(.+)$/i);
    return {
      action: "remember",
      raw,
      text: body,
      predicate: kvPair ? kvPair[1].trim().toLowerCase() : "note",
      value: kvPair ? kvPair[2].trim() : body,
    };
  }

  const explainMatch = raw.match(/^(?:jarvis[,:\s]+)?(?:skąd to wiesz|skad to wiesz|wyjaśnij fakt|wyjasnij fakt|explain fact|why do you think|dlaczego uważasz)[:?\s]*(.*)$/i);
  if (explainMatch) {
    return {
      action: "explain",
      raw,
      query: explainMatch[1].trim(),
    };
  }

  const retractMatch = raw.match(/^(?:jarvis[,:\s]+)?(?:wycofaj fakt|zapomnij|to nieaktualne|forget|retract(?:\s+fact)?)[:\s]+(.+)$/i);
  if (retractMatch) {
    return {
      action: "retract",
      raw,
      query: retractMatch[1].trim(),
    };
  }

  return null;
}
