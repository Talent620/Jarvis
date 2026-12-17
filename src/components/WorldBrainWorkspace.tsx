import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Brain, Database, FileSearch, GitBranch, Lightbulb, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktopApi } from "../lib/desktop";
import { setDirty, usePersistentState } from "../lib/workspaceState";

type BrainTab = "graph" | "scars" | "vault" | "console";

interface FactItem {
  id: number;
  subject: string;
  predicate: string;
  value: unknown;
  tier: number;
  tierName: string;
  confidence: number;
  sourceRef?: string | null;
  status: string;
  validFrom: string;
  contested?: FactItem[];
}

interface ScarItem {
  id: number;
  symptomSignature: string;
  symptomExample: string;
  rootCause: string;
  fixProcedure: string;
  successCount: number;
  failureCount: number;
  quarantined: boolean;
  taint?: string | null;
  score?: number;
}

interface VaultHit {
  chunkId: number;
  uri: string;
  title?: string;
  chunk: string;
  score: number;
  ranks: Record<string, number>;
}

interface InsightItem {
  id: string;
  kind: string;
  severity: string;
  title: string;
  detail: string;
  suggestedAction?: string;
}

async function callOmni<T>(method: string, params: Record<string, unknown> = {}): Promise<{ ok: boolean; result?: T; error?: string }> {
  const api = desktopApi();
  if (!api || typeof api.omniCall !== "function") {
    return { ok: false, error: "Brak mostu desktopowego Electron (omniCall)." };
  }
  try {
    const res = await api.omniCall(method, params);
    return res as { ok: boolean; result?: T; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export default function WorldBrainWorkspace({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = usePersistentState<BrainTab>("worldBrain", "tab", "graph");
  const [subject, setSubject] = usePersistentState("worldBrain", "subject", "owner");
  const [predicate, setPredicate] = usePersistentState("worldBrain", "predicate", "");
  const [factValue, setFactValue] = usePersistentState("worldBrain", "factValue", "");
  const [factTier, setFactTier] = usePersistentState<number>("worldBrain", "factTier", 4);
  const [kvQuery, setKvQuery] = usePersistentState("worldBrain", "kvQuery", "");
  const [scarQuery, setScarQuery] = usePersistentState("worldBrain", "scarQuery", "");
  const [cmdText, setCmdText] = usePersistentState("worldBrain", "cmdText", "");

  const [facts, setFacts] = useState<FactItem[]>([]);
  const [contested, setContested] = useState<FactItem[]>([]);
  const [explanation, setExplanation] = useState<string>("");
  const [scars, setScars] = useState<ScarItem[]>([]);
  const [vaultStats, setVaultStats] = useState<{ documents: number; chunks: number; ftsRows: number; dim: number } | null>(null);
  const [vaultHits, setVaultHits] = useState<VaultHit[]>([]);
  const [vaultMeta, setVaultMeta] = useState<{ tookMs: number; ftsQuery: string } | null>(null);
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [hotPreview, setHotPreview] = useState<{ text: string; tokens: number } | null>(null);
  const [cmdResult, setCmdResult] = useState<string>("");
  const [statusError, setStatusError] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const hasUnsaved = Boolean(predicate.trim() || factValue.trim() || cmdText.trim());
  useEffect(() => {
    setDirty("worldBrain", hasUnsaved);
  }, [hasUnsaved]);

  const refreshAll = useCallback(async () => {
    setBusy(true);
    setStatusError("");
    try {
      const [fRes, cRes, sRes, vRes, iRes] = await Promise.all([
        callOmni<FactItem[]>("graph.currentFacts", { subject: subject.trim() || "owner" }),
        callOmni<FactItem[]>("graph.listContested", { limit: 25 }),
        callOmni<ScarItem[]>("scars.list", { includeQuarantined: true, limit: 50 }),
        callOmni<{ documents: number; chunks: number; ftsRows: number; dim: number }>("kv.stats", {}),
        callOmni<{ insights: InsightItem[] }>("insight.run", { maxInsights: 15 }),
      ]);
      if (!fRes.ok && fRes.error) {
        setStatusError(fRes.error);
      } else {
        setFacts(Array.isArray(fRes.result) ? fRes.result : []);
        setContested(Array.isArray(cRes.result) ? cRes.result : []);
        setScars(Array.isArray(sRes.result) ? sRes.result : []);
        if (vRes.result) setVaultStats(vRes.result);
        if (iRes.result && Array.isArray(iRes.result.insights)) setInsights(iRes.result.insights);
      }
    } finally {
      setBusy(false);
    }
  }, [subject]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleAddFact = async () => {
    const p = predicate.trim();
    const v = factValue.trim();
    if (!p || !v) return;
    setBusy(true);
    try {
      await callOmni("graph.assert", {
        subject: subject.trim() || "owner",
        predicate: p,
        value: v,
        tier: factTier,
        sourceRef: "world-brain-ui",
      });
      setPredicate("");
      setFactValue("");
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleExplainFact = async (id: number) => {
    const res = await callOmni<{ summary?: string }>("graph.explainFact", { id });
    if (res.ok && res.result && res.result.summary) {
      setExplanation(res.result.summary);
    } else if (res.error) {
      setExplanation(res.error);
    }
  };

  const handleRetractFact = async (id: number) => {
    await callOmni("graph.retractFact", { id, reason: "owner_ui_retract" });
    await refreshAll();
  };

  const handleSearchScars = async () => {
    const q = scarQuery.trim();
    if (!q) {
      await refreshAll();
      return;
    }
    const res = await callOmni<ScarItem[]>("scars.find", { symptom: q, limit: 20, minScore: 0.2 });
    if (res.ok && Array.isArray(res.result)) setScars(res.result);
  };

  const handleReleaseScar = async (id: number) => {
    await callOmni("scars.release", { id, ownerConfirmed: true });
    await refreshAll();
  };

  const handleVaultSearch = async () => {
    const q = kvQuery.trim();
    if (!q) return;
    const res = await callOmni<{ items: VaultHit[]; tookMs: number; ftsQuery: string }>("kv.search", { query: q, limit: 12 });
    if (res.ok && res.result) {
      setVaultHits(res.result.items || []);
      setVaultMeta({ tookMs: res.result.tookMs || 0, ftsQuery: res.result.ftsQuery || "" });
    }
  };

  const handleRunCommand = async () => {
    const q = cmdText.trim();
    if (!q) return;
    const parsedRes = await callOmni<{ action: string; text?: string; predicate?: string; value?: string; query?: string } | null>(
      "memory.parseCommand",
      { input: q },
    );
    const parsed = parsedRes.result;
    if (!parsed) {
      const hot = await callOmni<{ text: string; tokens: number }>("context.hot", {
        subject: subject.trim() || "owner",
        query: q,
      });
      if (hot.ok && hot.result) setHotPreview(hot.result);
      setCmdResult("Rozpoznano jako zapytanie kontekstowe — zaktualizowano Gorący Kontekst.");
      return;
    }
    if (parsed.action === "remember") {
      await callOmni("graph.assert", {
        subject: subject.trim() || "owner",
        predicate: parsed.predicate || "note",
        value: parsed.value || parsed.text || q,
        tier: 4,
        sourceRef: "voice-or-console",
      });
      setCmdText("");
      setCmdResult("Zapisano w Grafie Stanu Świata jako fakt T4 (USER_EXPLICIT).");
      await refreshAll();
      return;
    }
    if (parsed.action === "explain") {
      const cur = facts[0];
      if (cur) await handleExplainFact(cur.id);
      setCmdResult("Wyjaśniono pochodzenie najnowszego faktu.");
      return;
    }
    if (parsed.action === "retract") {
      const target = facts.find((f) => String(f.predicate).toLowerCase().indexOf((parsed.query || "").toLowerCase()) >= 0);
      if (target) {
        await handleRetractFact(target.id);
        setCmdResult("Wycofano pasujący fakt #" + target.id + ".");
      } else {
        setCmdResult("Nie znaleziono aktywnego faktu pasującego do: " + (parsed.query || q));
      }
    }
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
        Moduły World Brain
      </div>
      {(
        [
          { id: "graph", label: "Graf Stanu Świata", icon: GitBranch, badge: String(facts.length) },
          { id: "scars", label: "Pamięć Blizn", icon: ShieldAlert, badge: String(scars.length) },
          { id: "vault", label: "Knowledge Vault", icon: FileSearch, badge: vaultStats ? String(vaultStats.documents) : "0" },
          { id: "console", label: "Konsola & Insights", icon: Lightbulb, badge: String(insights.length) },
        ] as { id: BrainTab; label: string; icon: typeof GitBranch; badge: string }[]
      ).map((item) => {
        const Icon = item.icon;
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`btn${active ? " primary" : " ghost"}`}
            style={{ justifyContent: "space-between", minHeight: 44, marginTop: 0, display: "flex", alignItems: "center", width: "100%" }}
            onClick={() => setTab(item.id)}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Icon size={15} /> {item.label}
            </span>
            <span className="tag">{item.badge}</span>
          </button>
        );
      })}

      <div className="journal-card" style={{ padding: 10, marginTop: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Knowledge Vault FTS5+RRF</div>
        <div className="muted" style={{ fontSize: 11.5 }}>
          Dokumenty: <b>{vaultStats ? vaultStats.documents : "—"}</b>
          <br />
          Fragmenty: <b>{vaultStats ? vaultStats.chunks : "—"}</b>
          <br />
          Wymiar wektora: <b>{vaultStats ? vaultStats.dim : 256}</b>
        </div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>„Skąd to wiesz?” — Pochodzenie faktu</div>
      <div className="journal-card" style={{ padding: 10, fontSize: 12 }}>
        {explanation || "Kliknij „Wyjaśnij” przy dowolnym fakcie, aby zobaczyć tier źródła, czas zapisu i historię zmian."}
      </div>

      <div style={{ fontSize: 12, fontWeight: 700 }}>Fakty sporne ({contested.length})</div>
      {contested.length === 0 ? (
        <div className="muted" style={{ fontSize: 11.5 }}>Brak nierozwiązanych konfliktów wiedzy.</div>
      ) : (
        contested.map((c) => (
          <div key={c.id} className="journal-card" style={{ padding: 10, borderColor: "var(--warn)" }}>
            <div style={{ fontSize: 12, fontWeight: 700 }}>
              #{c.id} {c.subject}.{c.predicate}
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              T{c.tier} ({c.tierName}) = {JSON.stringify(c.value)}
            </div>
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 44, marginTop: 6, width: "100%" }}
              onClick={() => void handleRetractFact(c.id)}
            >
              Wycofaj sporną hipotezę
            </button>
          </div>
        ))
      )}
    </div>
  );

  return (
    <Modal ariaLabel="World Brain — Bi-temporalny graf, Blizny i Knowledge Vault" className="panel-xl ows-hosted" dirty={hasUnsaved} onClose={onClose}>
      <WorkspaceLayout
        moduleId="worldBrain"
        title="World Brain · Pamięć, Graf Świata i Knowledge Vault"
        subtitle="Bi-temporalny graf z 6 tierami zaufania, Pamięć Blizn odporna na taint oraz hybrydowe wyszukiwanie FTS5 + wektory + RRF"
        breadcrumbs={["JARVIS", "Pamięć", "World Brain"]}
        saveStatus={hasUnsaved ? "dirty" : "saved"}
        leftLabel="Warstwy Pamięci"
        rightLabel="Pochodzenie i Spory"
        defaultPanes={{ left: 250, right: 310, bottom: 150 }}
        left={leftPane}
        right={rightPane}
        toolbar={
          <button
            type="button"
            className="ows-tool-btn"
            style={{ minHeight: 44 }}
            disabled={busy}
            onClick={() => void refreshAll()}
          >
            <RefreshCw size={14} /> {busy ? "Odświeżam…" : "Odśwież dane"}
          </button>
        }
        onClose={onClose}
      >
        {statusError && (
          <div className="journal-card" style={{ padding: 10, marginBottom: 12, borderColor: "var(--warn)", display: "flex", gap: 8, alignItems: "center" }}>
            <AlertTriangle size={16} />
            <span style={{ fontSize: 12 }}>{statusError}</span>
          </div>
        )}

        {tab === "graph" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                <Brain size={15} /> Zapisz lub zbadaj fakt w Grafie Stanu Świata
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Podmiot (np. owner, optiplex7010)"
                  style={{ flex: "1 1 160px" }}
                />
                <input
                  value={predicate}
                  onChange={(e) => setPredicate(e.target.value)}
                  placeholder="Predykat (np. preferred_mcu)"
                  style={{ flex: "1 1 160px" }}
                />
                <input
                  value={factValue}
                  onChange={(e) => setFactValue(e.target.value)}
                  placeholder="Wartość (np. ESP32-S3)"
                  style={{ flex: "1 1 180px" }}
                />
                <select value={factTier} onChange={(e) => setFactTier(Number(e.target.value))} style={{ minHeight: 44 }}>
                  <option value={1}>T1 Telemetria</option>
                  <option value={2}>T2 Dokumentacja</option>
                  <option value={3}>T3 Baza/Plik</option>
                  <option value={4}>T4 Właściciel</option>
                  <option value={5}>T5 WWW zewnętrzne</option>
                  <option value={6}>T6 Hipoteza AI</option>
                </select>
                <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} onClick={() => void handleAddFact()}>
                  Zapisz fakt
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              {facts.length === 0 ? (
                <div className="muted" style={{ fontSize: 12.5 }}>Brak aktywnych faktów dla podmiotu „{subject}”.</div>
              ) : (
                facts.map((f) => (
                  <div key={f.id} className="journal-card" style={{ padding: 10, display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {f.subject}.{f.predicate} = <span>{typeof f.value === "string" ? f.value : JSON.stringify(f.value)}</span>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        Tier {f.tier} ({f.tierName}) · ważny od {f.validFrom}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="btn ghost" style={{ minHeight: 44, marginTop: 0 }} onClick={() => void handleExplainFact(f.id)}>
                        Wyjaśnij
                      </button>
                      <button type="button" className="btn ghost" style={{ minHeight: 44, marginTop: 0 }} onClick={() => void handleRetractFact(f.id)}>
                        Wycofaj
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "scars" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                value={scarQuery}
                onChange={(e) => setScarQuery(e.target.value)}
                placeholder="Szukaj po objawie błędu (np. ECONNREFUSED 127.0.0.1:8080)…"
                style={{ flex: "1 1 280px" }}
              />
              <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} onClick={() => void handleSearchScars()}>
                Dopasuj blizny
              </button>
            </div>
            {scars.length === 0 ? (
              <div className="muted" style={{ fontSize: 12.5 }}>Brak zapisanych blizn pasujących do zapytania.</div>
            ) : (
              scars.map((s) => (
                <div key={s.id} className="journal-card" style={{ padding: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>#{s.id} {s.symptomExample}</strong>
                    <span className="tag">{s.quarantined ? "KWARANTANNA (" + (s.taint || "UNTRUSTED") + ")" : "Aktywna · ✓" + s.successCount + " / ✕" + s.failureCount}</span>
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}><b>Przyczyna:</b> {s.rootCause}</div>
                  <div style={{ fontSize: 12, marginTop: 2 }}><b>Procedura:</b> {s.fixProcedure}</div>
                  {s.quarantined && (
                    <button
                      type="button"
                      className="btn ghost"
                      style={{ minHeight: 44, marginTop: 6 }}
                      onClick={() => void handleReleaseScar(s.id)}
                    >
                      Zatwierdź i zwolnij z kwarantanny
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "vault" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                value={kvQuery}
                onChange={(e) => setKvQuery(e.target.value)}
                placeholder="Szukaj symbolu technicznego lub pojęcia (np. IRFZ44N, E88L-RX-651, RRF)…"
                style={{ flex: "1 1 280px" }}
                onKeyDown={(e) => { if (e.key === "Enter") void handleVaultSearch(); }}
              />
              <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} onClick={() => void handleVaultSearch()}>
                <Database size={14} /> Szukaj hybrydowo
              </button>
            </div>
            {vaultMeta && (
              <div className="muted" style={{ fontSize: 11.5 }}>
                Czas wyszukiwania: <b>{vaultMeta.tookMs.toFixed(2)} ms</b> · Zapytanie FTS5: <code>{vaultMeta.ftsQuery || "—"}</code>
              </div>
            )}
            {vaultHits.map((h) => (
              <div key={h.chunkId} className="journal-card" style={{ padding: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 700 }}>
                  <span>{h.title || h.uri}</span>
                  <span>RRF {h.score}</span>
                </div>
                <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>{h.uri}</div>
                <div style={{ fontSize: 12 }}>{h.chunk}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "console" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="journal-card" style={{ padding: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                <Sparkles size={15} /> Konsola poleceń pamięci i Gorącego Kontekstu
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  value={cmdText}
                  onChange={(e) => setCmdText(e.target.value)}
                  placeholder="Np. „Zapamiętaj że preferowany tranzystor = IRFZ44N” albo zapytaj o kontekst…"
                  style={{ flex: "1 1 300px" }}
                  onKeyDown={(e) => { if (e.key === "Enter") void handleRunCommand(); }}
                />
                <button type="button" className="btn primary" style={{ minHeight: 44, marginTop: 0, width: "auto" }} onClick={() => void handleRunCommand()}>
                  Wykonaj
                </button>
              </div>
              {cmdResult && <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{cmdResult}</div>}
              {hotPreview && (
                <pre style={{ fontSize: 11.5, marginTop: 8, whiteSpace: "pre-wrap" }}>
                  {"[" + hotPreview.tokens + " tok / limit 800]\n" + hotPreview.text}
                </pre>
              )}
            </div>

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Spostrzeżenia Idle Insight Worker ({insights.length})</div>
              {insights.length === 0 ? (
                <div className="muted" style={{ fontSize: 12 }}>Brak alertów spójności w World Brain.</div>
              ) : (
                insights.map((ins) => (
                  <div key={ins.id} className="journal-card" style={{ padding: 10, marginBottom: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>{ins.title}</div>
                    <div style={{ fontSize: 12 }}>{ins.detail}</div>
                    {ins.suggestedAction && <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>{ins.suggestedAction}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </WorkspaceLayout>
    </Modal>
  );
}
