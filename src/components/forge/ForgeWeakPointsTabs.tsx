/**
 * ForgeWeakPointsTabs — 4 zakładki słabych punktów w Zadaniach:
 * 1) Wykryte błędy i słabe punkty
 * 2) Lepsze rozwiązania odkryte przy błędach
 * 3) Odkrycia z łączenia faktów
 * 4) Zweryfikowane pomysły rozwoju (ETAP 1: FORGE -> ETAP 2: JARVIS)
 * 100% ES2019 safe. Zero-Blur CSS.
 */
import { useState } from "react";
import type { ForgeWeakPointsSnapshot } from "../../lib/forgeClient";

type WeakPointTabId = "errors" | "solutions" | "facts" | "ideas";

export interface ForgeWeakPointsTabsProps {
  connected: boolean;
  snapshot: ForgeWeakPointsSnapshot | null;
  busy: boolean;
  onRefresh: () => void;
  onAnalyzeNow: () => void;
  onToggleAutoEnqueue: (enabled: boolean) => void;
  onProposeIdea: (payload: {
    titlePl: string;
    rationalePl: string;
    targetFiles: string[];
    verifyTestFile: string;
  }) => Promise<boolean>;
}

function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export default function ForgeWeakPointsTabs({
  connected,
  snapshot,
  busy,
  onRefresh,
  onAnalyzeNow,
  onToggleAutoEnqueue,
  onProposeIdea,
}: ForgeWeakPointsTabsProps) {
  const [activeTab, setActiveTab] = useState<WeakPointTabId>("errors");
  const [showPropose, setShowPropose] = useState(false);
  const [ideaTitle, setIdeaTitle] = useState("");
  const [ideaRationale, setIdeaRationale] = useState("");
  const [ideaFiles, setIdeaFiles] = useState("forge/workspace.mjs");
  const [ideaTest, setIdeaTest] = useState("tests/forgeWeakPointsEvolution.test.ts");

  const errors = snapshot?.detectedErrors || [];
  const solutions = snapshot?.errorBornSolutions || [];
  const facts = snapshot?.factDiscoveries || [];
  const ideas = snapshot?.verifiedIdeas || [];
  const autoOn = snapshot?.config?.autoEnqueueVerified !== false;

  const submitIdea = async () => {
    if (!ideaTitle.trim()) return;
    const files = ideaFiles
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await onProposeIdea({
      titlePl: ideaTitle.trim(),
      rationalePl: ideaRationale.trim() || ideaTitle.trim(),
      targetFiles: files,
      verifyTestFile: ideaTest.trim(),
    });
    if (ok) {
      setIdeaTitle("");
      setIdeaRationale("");
      setShowPropose(false);
      setActiveTab("ideas");
    }
  };

  return (
    <div className="fmf-wp-wrap" data-testid="forge-weak-points-panel">
      <section className="fmf-section-card" aria-label="Centrum słabych punktów i ewolucji AI">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">SŁABE PUNKTY · ŁĄCZENIE FAKTÓW · POTOK FORGE → JARVIS</div>
            <div className="fmf-section-title">🔍 Wykryte błędy, lepsze rozwiązania i zweryfikowane pomysły</div>
            <p className="fmf-section-lead">
              Każda wykryta niedoskonałość i każde odkrycie z łączenia faktów przechodzi przez 5-punktową bramkę weryfikacji
              (bezpieczne pliki, realny test, atomowy zakres, brak duplikatu, etap). Najpierw rozwijamy <strong>FORGE</strong>, a potem <strong>JARVIS</strong>.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="fmf-btn fmf-btn-primary"
              style={{ minHeight: 38 }}
              disabled={busy || !connected}
              onClick={onAnalyzeNow}
              data-testid="wp-scan-now-btn"
            >
              {busy ? "Skanuję…" : "🔍 Szukaj słabych punktów i łącz fakty"}
            </button>
            <button
              type="button"
              className={`fmf-btn${autoOn ? " is-active-autonomy" : ""}`}
              style={{ minHeight: 38 }}
              disabled={busy || !connected}
              onClick={() => onToggleAutoEnqueue(!autoOn)}
              data-testid="wp-auto-enqueue-toggle"
            >
              {autoOn ? "🟢 Auto-zadania: WŁ." : "⏸ Auto-zadania: WYŁ."}
            </button>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 38 }}
              onClick={() => setShowPropose((v) => !v)}
            >
              {showPropose ? "Ukryj formularz" : "➕ Zweryfikuj pomysł"}
            </button>
            <button type="button" className="fmf-btn" style={{ minHeight: 38 }} disabled={busy} onClick={onRefresh}>
              ↻ Odśwież
            </button>
          </div>
        </div>

        <div className="fmf-wp-pipeline ots-tabular">
          <span className="fmf-badge is-ok">ETAP 1: FORGE ({snapshot?.summary?.forgeIdeas ?? 0} pomysłów)</span>
          <span aria-hidden="true" style={{ color: "#32d989", fontWeight: 700 }}>→</span>
          <span className="fmf-badge is-cyan">ETAP 2: JARVIS ({snapshot?.summary?.jarvisIdeas ?? 0} pomysłów)</span>
          <span className="fmf-badge is-warn">Otwarte błędy: {snapshot?.summary?.openErrors ?? 0}</span>
          <span className="fmf-badge is-ok">W kolejce: {snapshot?.summary?.queuedIdeas ?? 0}</span>
        </div>

        <div className="fmf-wp-tablist" role="tablist" aria-label="Zakładki słabych punktów">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "errors"}
            className={`fmf-btn${activeTab === "errors" ? " is-active-autonomy" : ""}`}
            onClick={() => setActiveTab("errors")}
            data-testid="wp-tab-errors"
          >
            🔴 Wykryte błędy ({errors.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "solutions"}
            className={`fmf-btn${activeTab === "solutions" ? " is-active-autonomy" : ""}`}
            onClick={() => setActiveTab("solutions")}
            data-testid="wp-tab-solutions"
          >
            💡 Lepsze rozwiązania ({solutions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "facts"}
            className={`fmf-btn${activeTab === "facts" ? " is-active-autonomy" : ""}`}
            onClick={() => setActiveTab("facts")}
            data-testid="wp-tab-facts"
          >
            🔗 Łączenie faktów ({facts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "ideas"}
            className={`fmf-btn${activeTab === "ideas" ? " is-active-autonomy" : ""}`}
            onClick={() => setActiveTab("ideas")}
            data-testid="wp-tab-ideas"
          >
            🚀 Zweryfikowane pomysły ({ideas.length})
          </button>
        </div>
      </section>

      {showPropose && (
        <section className="fmf-section-card fmf-new-project-card" data-testid="wp-propose-form">
          <div className="fmf-section-kicker">5-PUNKTOWA BRAMKA WERYFIKACJI POMYSŁU</div>
          <div className="fmf-new-project-grid">
            <label className="fmf-field-label">
              Tytuł pomysłu / udoskonalenia
              <input
                type="text"
                className="fmf-ollama-input"
                placeholder="Np. Dodaj krótki komunikat błędu dla pustej ścieżki w module X"
                value={ideaTitle}
                onChange={(e) => setIdeaTitle(e.target.value)}
              />
            </label>
            <label className="fmf-field-label">
              Dlaczego to poprawia Forge lub JARVIS-a
              <textarea
                className="fmf-deck-textarea"
                rows={2}
                value={ideaRationale}
                onChange={(e) => setIdeaRationale(e.target.value)}
                placeholder="Krótkie uzasadnienie i oczekiwany efekt…"
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
              <label className="fmf-field-label">
                Pliki docelowe (po przecinku, maks. 3)
                <input
                  type="text"
                  className="fmf-ollama-input"
                  value={ideaFiles}
                  onChange={(e) => setIdeaFiles(e.target.value)}
                />
              </label>
              <label className="fmf-field-label">
                Istniejący plik testowy w tests/
                <input
                  type="text"
                  className="fmf-ollama-input"
                  value={ideaTest}
                  onChange={(e) => setIdeaTest(e.target.value)}
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="fmf-btn fmf-btn-primary"
                disabled={busy || !connected || !ideaTitle.trim()}
                onClick={() => void submitIdea()}
              >
                🛡 Przepuść przez bramkę i kolejkuj
              </button>
              <button type="button" className="fmf-btn" onClick={() => setShowPropose(false)}>Anuluj</button>
            </div>
          </div>
        </section>
      )}

      {activeTab === "errors" && (
        <section className="fmf-section-card fmf-wp-list">
          {errors.length === 0 ? (
            <div className="fmf-xray-empty">Brak zarejestrowanych błędów. Kliknij „Szukaj słabych punktów i łącz fakty”.</div>
          ) : errors.map((e) => (
            <article key={e.id} className="fmf-wp-card">
              <div className="fmf-wp-card-head">
                <span className={`fmf-badge ${e.status === "RESOLVED" ? "is-ok" : e.status === "QUEUED" ? "is-cyan" : "is-danger"}`}>
                  {e.status === "RESOLVED" ? "✅ ROZWIĄZANY" : e.status === "QUEUED" ? "🔄 W KOLEJCE" : "🔴 WYKRYTY"}
                </span>
                <span className={`fmf-badge ${e.targetArea === "FORGE" ? "is-ok" : "is-cyan"}`}>{e.targetArea}</span>
                <span className="fmf-account-sub">{e.file} · {fmtDate(e.updatedAt)}</span>
              </div>
              <strong>{e.titlePl}</strong>
              <div className="fmf-wp-detail"><strong>Objaw:</strong> {e.symptomPl}</div>
              <div className="fmf-wp-detail"><strong>Przyczyna:</strong> {e.rootCausePl}</div>
              {e.resolvedCommitSha && <div className="fmf-checklist-evidence">Wdrożono: <code>{e.resolvedCommitSha}</code></div>}
            </article>
          ))}
        </section>
      )}

      {activeTab === "solutions" && (
        <section className="fmf-section-card fmf-wp-list">
          {solutions.length === 0 ? (
            <div className="fmf-xray-empty">Brak zapisanych rozwiązań odkrytych przy błędach.</div>
          ) : solutions.map((s) => (
            <article key={s.id} className="fmf-wp-card is-solution">
              <div className="fmf-wp-card-head">
                <span className={`fmf-badge ${s.status === "APPLIED" ? "is-ok" : "is-cyan"}`}>{s.status}</span>
                <span className={`fmf-badge ${s.targetArea === "FORGE" ? "is-ok" : "is-cyan"}`}>{s.targetArea}</span>
                <span className="fmf-account-sub">{fmtDate(s.discoveredAt)}</span>
              </div>
              <strong>💡 {s.betterSolutionPl}</strong>
              <div className="fmf-wp-detail"><strong>Wyzwolone przez błąd:</strong> {s.triggerErrorPl}</div>
              <div className="fmf-wp-detail"><strong>Dlaczego lepsze:</strong> {s.whyBetterPl}</div>
              {s.commitSha && <div className="fmf-checklist-evidence">Commit / wersja: <code>{s.commitSha}</code></div>}
            </article>
          ))}
        </section>
      )}

      {activeTab === "facts" && (
        <section className="fmf-section-card fmf-wp-list">
          {facts.length === 0 ? (
            <div className="fmf-xray-empty">Brak odkryć z łączenia faktów. Uruchom skan powyżej.</div>
          ) : facts.map((f) => (
            <article key={f.id} className="fmf-wp-card is-fact">
              <div className="fmf-wp-card-head">
                <span className={`fmf-badge ${f.status === "APPLIED" ? "is-ok" : "is-cyan"}`}>{f.status} · {f.confidencePct}%</span>
                <span className={`fmf-badge ${f.targetArea === "FORGE" ? "is-ok" : "is-cyan"}`}>{f.targetArea}</span>
                <span className="fmf-account-sub">{fmtDate(f.discoveredAt)}</span>
              </div>
              <div className="fmf-wp-detail"><strong>Fakt A:</strong> {f.factAPl}</div>
              <div className="fmf-wp-detail"><strong>Fakt B:</strong> {f.factBPl}</div>
              <strong>🔗 Wniosek: {f.combinedInsightPl}</strong>
              <div className="fmf-harmony-inv"><strong>Proponowany krok:</strong> {f.proposedActionPl}</div>
            </article>
          ))}
        </section>
      )}

      {activeTab === "ideas" && (
        <section className="fmf-section-card fmf-wp-list">
          {ideas.length === 0 ? (
            <div className="fmf-xray-empty">
              Brak jeszcze ocenionych pomysłów — kliknij „Szukaj słabych punktów i łącz fakty” lub „Zweryfikuj pomysł”, aby bramka 5 warunków oceniła nowe ulepszenia.
            </div>
          ) : ideas.map((idea) => (
            <article key={idea.id} className={`fmf-wp-card ${idea.verification?.verifiedGood ? "is-solution" : "is-rejected"}`}>
              <div className="fmf-wp-card-head">
                <span className={`fmf-badge ${idea.rolloutStage === "STAGE_1_FORGE" ? "is-ok" : "is-cyan"}`}>
                  {idea.rolloutStage === "STAGE_1_FORGE" ? "ETAP 1: FORGE" : "ETAP 2: JARVIS"}
                </span>
                <span className={`fmf-badge ${idea.status === "IMPLEMENTED" || idea.status === "VERIFIED_QUEUED" ? "is-ok" : idea.status === "REJECTED_BY_GATE" ? "is-danger" : "is-warn"}`}>
                  {idea.status} · {idea.verification?.score ?? 0}/100
                </span>
                <span className="fmf-account-sub">{fmtDate(idea.createdAt)}</span>
              </div>
              <strong>🚀 {idea.titlePl}</strong>
              <div className="fmf-wp-detail">{idea.rationalePl}</div>
              <div className="fmf-checklist-evidence">
                Bramka: {idea.verification?.reasonPl || "—"}
                {idea.targetFiles.length > 0 ? ` · Pliki: ${idea.targetFiles.join(", ")}` : ""}
              </div>
              <div className="fmf-wp-checks">
                <span className={`fmf-badge ${idea.verification?.checks.filesSafe ? "is-ok" : "is-danger"}`}>Pliki</span>
                <span className={`fmf-badge ${idea.verification?.checks.hasRealTest ? "is-ok" : "is-danger"}`}>Test</span>
                <span className={`fmf-badge ${idea.verification?.checks.atomicScope ? "is-ok" : "is-danger"}`}>Atomowość</span>
                <span className={`fmf-badge ${idea.verification?.checks.notDuplicate ? "is-ok" : "is-danger"}`}>Unikalność</span>
                <span className={`fmf-badge ${idea.verification?.checks.stageAssigned ? "is-ok" : "is-danger"}`}>Etap</span>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
