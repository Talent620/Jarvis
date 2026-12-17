/**
 * JARVIS Portable Omni-Owner Edition — Idle Insight Worker (Etap P3).
 *
 * Analizuje w stanie bezczynności bazę World Brain bez zużywania tokenów LLM:
 * - wykrywa nierozwiązane fakty sporne (contested),
 * - sygnalizuje blizny oczekujące w kwarantannie (taint EXTERNAL_UNTRUSTED),
 * - wykrywa powtarzające się nieskuteczne naprawy oraz puste obszary wiedzy.
 */

/**
 * Uruchamia lekki audyt stanu wiedzy w World Brain.
 * Zwraca listę ustrukturyzowanych spostrzeżeń do pokazania właścicielowi w UI lub Pulsie Dnia.
 */
export async function runIdleInsights({ graph, scars, kv, maxInsights = 10 } = {}) {
  const insights = [];
  const cap = Math.max(1, Math.min(50, Number(maxInsights) || 10));

  let contested = [];
  if (graph && typeof graph.listContested === "function") {
    contested = await graph.listContested({ limit: 50 });
    for (const f of contested) {
      if (insights.length >= cap) break;
      insights.push({
        id: `contested-${f.id}`,
        kind: "CONTESTED_FACT",
        severity: "warn",
        title: `Fakt sporny: ${f.subject}.${f.predicate}`,
        detail: `Propozycja T${f.tier} (${f.tierName}) = ${JSON.stringify(f.value)} oczekuje na rozstrzygnięcie wobec faktu o wyższym zaufaniu.`,
        targetId: f.id,
        suggestedAction: "Zweryfikuj w Konsoli Pamięci lub wycofaj fakt sporny.",
      });
    }
  }

  let quarantinedCount = 0;
  let failingScarsCount = 0;
  if (scars && typeof scars.listScars === "function") {
    const allScars = await scars.listScars({ includeQuarantined: true, limit: 200 });
    for (const s of allScars) {
      if (s.quarantined) {
        quarantinedCount += 1;
        if (insights.length < cap) {
          insights.push({
            id: `quarantine-${s.id}`,
            kind: "QUARANTINED_SCAR",
            severity: "warn",
            title: `Blizna #${s.id} w kwarantannie (${s.taint || "EXTERNAL_UNTRUSTED"})`,
            detail: `Objaw: ${s.symptomExample} -> proponowana naprawa wymaga ręcznej akceptacji właściciela.`,
            targetId: s.id,
            suggestedAction: "Zatwierdź lub odrzuć bliznę w zakładce Pamięć Blizn.",
          });
        }
      } else if (s.failureCount >= 2 && s.successCount === 0) {
        failingScarsCount += 1;
        if (insights.length < cap) {
          insights.push({
            id: `scar-fail-${s.id}`,
            kind: "REPEATED_FAILURE_SCAR",
            severity: "info",
            title: `Nieskuteczna procedura blizny #${s.id}`,
            detail: `Procedura dla „${s.symptomExample}” zawiodła ${s.failureCount}× bez ani jednego sukcesu.`,
            targetId: s.id,
            suggestedAction: "Zaktualizuj procedurę naprawczą lub dodaj anty-wzorzec.",
          });
        }
      }
    }
  }

  let vaultStats = null;
  if (kv && typeof kv.stats === "function") {
    vaultStats = await kv.stats();
    if (vaultStats.documents === 0 && insights.length < cap) {
      insights.push({
        id: "kv-empty",
        kind: "EMPTY_KNOWLEDGE_VAULT",
        severity: "info",
        title: "Knowledge Vault jest pusty",
        detail: "Nie zindeksowano jeszcze dokumentów projektu w hybrydowym indeksie FTS5 + RRF.",
        suggestedAction: "Zaindeksuj katalog docs/ lub własne notatki w World Brain.",
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    insights,
    counts: {
      total: insights.length,
      contested: contested.length,
      quarantinedScars: quarantinedCount,
      failingScars: failingScarsCount,
      documents: vaultStats ? vaultStats.documents : 0,
    },
  };
}
