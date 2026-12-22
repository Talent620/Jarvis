/**
 * ForgeEvolutionCenter — Centrum Ewolucji (wyraźnie oddzielone sugestie AI, kwarantanna Shadow,
 * oczekujące /fix, gotowe w Worktree oraz wdrożone zmiany). 100% ES2019 safe.
 */
import { useState } from "react";
import { CheckCircle2, RefreshCw, ShieldAlert, Sparkles, Wrench, XCircle } from "lucide-react";
import type { ForgeDaemonJob, ForgeDailyImproverFinding, ForgeDailyImproverStatus, ForgeNonstopQueueStatus } from "../../lib/forgeClient";
import type {
  CapabilityGapRecord,
  ForgeBacklogRecord,
  GenomeRuleRecord,
  OpportunityCardRecord,
  ShadowCapabilityRecord,
} from "../../lib/omni/omniClient";

export interface ForgeEvolutionCenterProps {
  evolutionTab: "backlog" | "shadow" | "opportunity" | "daily_free";
  onChangeTab: (tab: "backlog" | "shadow" | "opportunity" | "daily_free") => void;
  fixInput: string;
  onChangeFixInput: (val: string) => void;
  onSubmitFix: () => void;
  backlogItems: ForgeBacklogRecord[];
  shadowCards: ShadowCapabilityRecord[];
  gapsList: CapabilityGapRecord[];
  genomeRules: GenomeRuleRecord[];
  opportunities: OpportunityCardRecord[];
  rejectedByCriticCount: number;
  scanningOpps: boolean;
  daemonJobs: ForgeDaemonJob[];
  onShadowFeedback: (shadowId: string, approved: boolean) => void;
  onCrystallizeGap: (gap: CapabilityGapRecord) => void;
  onScanOpportunities: () => void;
  onPreviewOpportunity: (opp: OpportunityCardRecord) => void;
  dailyImproverStatus?: ForgeDailyImproverStatus | null;
  runningDailyImprover?: boolean;
  onRunDailyImprover?: () => void;
  onToggleDailyImprover?: (enabled: boolean) => void;
  onQueueDailyFinding?: (finding: ForgeDailyImproverFinding) => void;
  nonstopQueueStatus?: ForgeNonstopQueueStatus | null;
  onToggleNonstopQueue?: (enabled: boolean) => void;
  onToggleNonstopAutoApply?: (autoApply: boolean) => void;
  onTriggerNonstopTick?: () => void;
}

export default function ForgeEvolutionCenter({
  evolutionTab,
  onChangeTab,
  fixInput,
  onChangeFixInput,
  onSubmitFix,
  backlogItems,
  shadowCards,
  gapsList,
  genomeRules,
  opportunities,
  rejectedByCriticCount,
  scanningOpps,
  daemonJobs,
  onShadowFeedback,
  onCrystallizeGap,
  onScanOpportunities,
  onPreviewOpportunity,
  dailyImproverStatus,
  runningDailyImprover,
  onRunDailyImprover,
  onToggleDailyImprover,
  onQueueDailyFinding,
  nonstopQueueStatus,
  onToggleNonstopQueue,
  onToggleNonstopAutoApply,
  onTriggerNonstopTick,
}: ForgeEvolutionCenterProps) {
  const [expandedSnapId, setExpandedSnapId] = useState<number | null>(null);

  const readyWorktreeCount = daemonJobs.filter((j) => j.status === "READY_TO_APPLY").length;
  const appliedCount = daemonJobs.filter((j) => j.status === "APPLIED").length
    + backlogItems.filter((b) => b.status === "VERIFIED").length;
  const pendingFixCount = backlogItems.filter((b) => b.status !== "VERIFIED").length;

  return (
    <section className="ots-surface-card" aria-label="Centrum Ewolucji" data-testid="ots-zone-c-evolution">
      <div className="ots-zone-head">
        <div>
          <div className="ots-zone-kicker">EVOLUTION & OPPORTUNITY CENTER (0,00 PLN)</div>
          <div className="fmf-section-title">Backlog /fix · Shadow Mode 5/5 · Opportunity Deck</div>
        </div>
      </div>

      {/* Wyraźne oddzielenie sugestii AI od faktycznie wdrożonych zmian */}
      <div className="smw-status-board" aria-label="Podział stanów ewolucji">
        <div className="smw-stat-card">
          <span className="smw-stat-label">Sugestie AI (propozycje)</span>
          <span className="smw-stat-num">{opportunities.length}</span>
        </div>
        <div className="smw-stat-card">
          <span className="smw-stat-label">Kwarantanna Shadow</span>
          <span className="smw-stat-num">{shadowCards.length}</span>
        </div>
        <div className="smw-stat-card">
          <span className="smw-stat-label">Oczekujące /fix</span>
          <span className="smw-stat-num">{pendingFixCount}</span>
        </div>
        <div className="smw-stat-card">
          <span className="smw-stat-label">Gotowe w Worktree</span>
          <span className="smw-stat-num" style={{ color: readyWorktreeCount > 0 ? "#32d989" : undefined }}>
            {readyWorktreeCount}
          </span>
        </div>
        <div className="smw-stat-card">
          <span className="smw-stat-label">Wdrożone / Verified</span>
          <span className="smw-stat-num" style={{ color: appliedCount > 0 ? "#32d989" : undefined }}>
            {appliedCount}
          </span>
        </div>
      </div>

      <div className="ots-bento-tabs" role="tablist" aria-label="Karty Centrum Ewolucji">
        <button
          type="button"
          role="tab"
          aria-label="Przejdź do listy elementów do poprawy"
          aria-selected={evolutionTab === "backlog"}
          style={{ minHeight: '44px' }} className={`ots-bento-tab ots-tabular${evolutionTab === "backlog" ? " is-active" : ""}`}
          onClick={() => onChangeTab("backlog")}
          data-testid="ots-tab-backlog"
        >
          <Wrench size={14} aria-hidden="true" />
          <span>Do poprawy ({backlogItems.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-label="Przejdź do trybu Shadow Mode"
          aria-selected={evolutionTab === "shadow"}
          className={`ots-bento-tab ots-tabular${evolutionTab === "shadow" ? " is-active" : ""}`}
          style={{ minHeight: 44 }}
          onClick={() => onChangeTab("shadow")}
          data-testid="ots-tab-shadow"
        >
          <ShieldAlert size={14} aria-hidden="true" />
          <span>Uczenie & Shadow Mode ({shadowCards.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-label="Przejdź do talii Opportunity Deck"
          aria-selected={evolutionTab === "opportunity"}
          className={`ots-bento-tab ots-tabular${evolutionTab === "opportunity" ? " is-active" : ""}`}
          style={{ minHeight: 44 }}
          onClick={() => onChangeTab("opportunity")}
          data-testid="ots-tab-opportunity"
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>Opportunity Deck ({opportunities.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={evolutionTab === "daily_free"}
          className={`ots-bento-tab ots-tabular${evolutionTab === "daily_free" ? " is-active" : ""}`}
          style={{ minHeight: 44 }}
          onClick={() => onChangeTab("daily_free")}
          data-testid="ots-tab-daily-free"
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Darmowe Limity (0,00 PLN)</span>
        </button>
      </div>

      {evolutionTab === "backlog" && (
        <div className="ots-bento-grid" data-testid="ots-backlog-panel">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              type="text"
              value={fixInput}
              onChange={(e) => onChangeFixInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSubmitFix();
                }
              }}
              placeholder="/fix Opisz usterkę do poprawy (0 tokenów, snapshot RAM)…"
              aria-label="Szybki wpis /fix do poprawy"
              style={{
                flex: "1 1 240px",
                minHeight: 38,
                padding: "0 12px",
                borderRadius: 6,
                border: "1px solid var(--smw-border-strong)",
                background: "var(--smw-bg-root)",
                color: "var(--smw-text-primary)",
                fontSize: 13.5,
              }}
              data-testid="ots-fix-input"
            />
            <button
              type="button"
              className="fmf-btn fmf-btn-primary"
              style={{ minHeight: 44 }}
              disabled={!fixInput.trim()}
              onClick={onSubmitFix}
              data-testid="ots-fix-submit-btn"
            >
              Zapisz do poprawy
            </button>
          </div>

          {backlogItems.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Brak pozycji do poprawy. Wpisz <code>/fix …</code> lub użyj palety <code>Ctrl+K</code>.
            </p>
          ) : (
            backlogItems.slice(0, 8).map((item) => {
              const snapOpen = expandedSnapId === item.id;
              const errCount = Array.isArray(item.snapshot?.recentErrors) ? item.snapshot.recentErrors.length : 0;
              return (
                <div key={`fix-${item.id}`} className="ots-bento-item" data-testid={`ots-backlog-item-${item.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{item.title}</strong>
                    <span className={`fmf-badge ${item.status === "VERIFIED" ? "is-ok" : "is-warn"}`}>
                      {item.status}
                    </span>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                      onClick={() => setExpandedSnapId(snapOpen ? null : item.id)}
                    >
                      contextSnapshot · widok: {item.snapshot?.activeView || "forge"} · błędów: {errCount}
                    </button>
                  </div>
                  {snapOpen && (
                    <div className="ots-tabular muted" style={{ fontSize: 12, background: "var(--smw-bg-root)", padding: 8, borderRadius: 6 }}>
                      <div>Branch: {item.snapshot?.gitBranch || "—"} · Commit: {item.snapshot?.commitSha || "HEAD"}</div>
                      {errCount > 0 && item.snapshot.recentErrors?.map((errLine, ei) => (
                        <div key={`se-${ei}`} style={{ color: "#f5aaaa" }}>• {errLine}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {evolutionTab === "shadow" && (
        <div className="ots-bento-grid" data-testid="ots-shadow-panel">
          {shadowCards.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Brak aktywnych kart kwarantanny Shadow Mode. Krystalizuj wykryte luki poniżej.
            </p>
          ) : (
            shadowCards.map((card) => {
              const threshold = card.threshold || 5;
              const isPromoted = card.status === "INSTANT_REFLEX";
              const dots = [0, 1, 2, 3, 4];
              return (
                <div key={card.id} className="ots-bento-item" data-testid={`ots-shadow-card-${card.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{card.title}</strong>
                    <span className={`fmf-badge ${isPromoted ? "is-ok" : card.rejections > 0 ? "is-danger" : "is-warn"}`}>
                      {card.status}
                    </span>
                  </div>
                  {card.description && (
                    <div className="muted" style={{ fontSize: 12.5 }}>{card.description}</div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div className="ots-shadow-dots ots-tabular" data-testid={`ots-shadow-progress-${card.id}`}>
                      {dots.map((d) => (
                        <span
                          key={`dot-${d}`}
                          className={`ots-dot${d < card.approvals ? (isPromoted ? " is-promoted" : " is-filled") : ""}`}
                        />
                      ))}
                      <span>{card.approvals}/{threshold} do Instant Reflex</span>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="ots-ribbon-btn is-active"
                        disabled={isPromoted}
                        onClick={() => onShadowFeedback(card.id, true)}
                        data-testid={`ots-shadow-approve-${card.id}`}
                      >
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>Zatwierdź</span>
                      </button>
                      <button
                        type="button"
                        className="ots-ribbon-btn"
                        onClick={() => onShadowFeedback(card.id, false)}
                        data-testid={`ots-shadow-reject-${card.id}`}
                      >
                        <XCircle size={13} aria-hidden="true" />
                        <span>Odrzuć</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {gapsList.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <div className="ots-zone-kicker" style={{ marginBottom: 6 }}>
                Wykryte Luki Kompetencyjne ({gapsList.length})
              </div>
              <div className="ots-bento-grid">
                {gapsList.slice(0, 4).map((g) => (
                  <div key={g.gapKey} className="ots-bento-item" style={{ padding: "8px 10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13 }}>
                        <strong className="ots-tabular">[{g.detector}]</strong> {g.summary}
                      </span>
                      {g.status === "OPEN" && (
                        <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => onCrystallizeGap(g)}>
                          Krystalizuj → Shadow
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {genomeRules.length > 0 && (
            <div className="smw-kv-card">
              <div className="ots-zone-kicker">OwnerExpectationGenome ({genomeRules.length} reguł)</div>
              {genomeRules.slice(0, 4).map((rule) => (
                <div key={rule.key} className="muted ots-tabular" style={{ fontSize: 12.5 }}>
                  • ({Math.round(rule.confidence * 100)}%) {rule.ruleText}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {evolutionTab === "opportunity" && (
        <div className="ots-bento-grid" data-testid="ots-opportunity-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="muted ots-tabular" style={{ fontSize: 12.5 }}>
              Odrzucono przez Jarvis Critic (brak dowodów/testu): {rejectedByCriticCount}
            </span>
            <button
              type="button"
              className="fmf-btn fmf-btn-primary"
              disabled={scanningOpps}
              onClick={onScanOpportunities}
              data-testid="ots-scan-opportunities-btn"
              aria-label="Skanuj okazje ulepszeń w repozytorium"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>{scanningOpps ? "Skanuję…" : "Skanuj okazje (0 tokenów)"}</span>
            </button>
          </div>

          {opportunities.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Brak zaakceptowanych okazji w tym skanie. Kliknij „Skanuj okazje”, aby przeszukać repozytorium i ślady JSONL.
            </p>
          ) : (
            opportunities.map((opp) => {
              const pct = Math.max(5, Math.min(100, Math.round((opp.confidence || 0.75) * 100)));
              return (
                <div key={opp.id} className="ots-bento-item" data-testid={`ots-opportunity-card-${opp.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{opp.title}</strong>
                    <span className="fmf-badge is-ok">Sugestia AI · {opp.estimatedGain}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>{opp.summary}</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="ots-pill ots-tabular">{opp.sourceFile}</span>
                    <span className="ots-pill is-amber ots-tabular">ryzyko: {opp.riskLevel}</span>
                    {opp.worktreeProof?.verified && (
                      <span className="fmf-badge is-ok">Worktree Build: PASS</span>
                    )}
                  </div>
                  <div className="ots-conf-bar" title={`Pewność Critic: ${pct}%`}>
                    <div className="ots-conf-fill" style={{ transform: `scaleX(${pct / 100})` }} />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="muted ots-tabular" style={{ fontSize: 12 }}>Pewność: {pct}% · Test: {opp.testMethod}</span>
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 32, fontSize: 12.5 }}
                      onClick={() => onPreviewOpportunity(opp)}
                      data-testid={`ots-opp-preview-${opp.id}`}
                    >
                      Podgląd łatki w Inspektorze
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
      {evolutionTab === "daily_free" && (
        <div className="ots-bento-grid" data-testid="ots-daily-free-panel">
          {nonstopQueueStatus && (
            <div className="ots-bento-item" data-testid="ots-nonstop-summary">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 13.5 }}>Kolejka 24/7 nad JARVIS-em (0,00 PLN · Epoka #{nonstopQueueStatus.epoch ?? 1})</strong>
                  <div className="muted ots-tabular" style={{ fontSize: 12 }}>
                    Ukończono: {nonstopQueueStatus.counts?.completed ?? 0}/{nonstopQueueStatus.counts?.total ?? 120}
                    {" · "}W kolejce: {nonstopQueueStatus.counts?.pending ?? 0}
                    {" · "}Gotowe w Worktree: {nonstopQueueStatus.counts?.readyToApply ?? 0}
                    {nonstopQueueStatus.nextQuotaResumeAt ? ` · Auto-wznowienie: ${new Date(nonstopQueueStatus.nextQuotaResumeAt).toLocaleTimeString("pl-PL")}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {onToggleNonstopQueue && (
                    <button
                      type="button"
                      className={`fmf-btn${nonstopQueueStatus.config?.enabled ? " fmf-btn-primary" : ""}`}
                      style={{ minHeight: 44, fontSize: 12 }}
                      onClick={() => onToggleNonstopQueue(!(nonstopQueueStatus.config?.enabled ?? true))}
                    >
                      {nonstopQueueStatus.config?.enabled ? "⏸ Wyłącz (zachowaj limity)" : "▶ Włącz 24/7"}
                    </button>
                  )}
                  {onToggleNonstopAutoApply && (
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 44, fontSize: 12 }}
                      onClick={() => onToggleNonstopAutoApply(!(nonstopQueueStatus.config?.autoApplyVerified ?? true))}
                    >
                      Auto-wdrażanie: {nonstopQueueStatus.config?.autoApplyVerified ? "WŁ." : "WYŁ."}
                    </button>
                  )}
                  {onTriggerNonstopTick && (
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 44, fontSize: 12 }}
                      onClick={onTriggerNonstopTick}
                    >
                      ▶ Następne zadanie
                    </button>
                  )}
                </div>
              </div>
              {nonstopQueueStatus.lastSummary && (
                <div className="muted" style={{ fontSize: 12 }}>{nonstopQueueStatus.lastSummary}</div>
              )}
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <strong style={{ fontSize: 13.5 }}>Codzienny Ulepszacz (Darmowe Limity · 0,00 PLN)</strong>
              <span className="muted ots-tabular" style={{ fontSize: 12 }}>
                Dzisiaj: {dailyImproverStatus?.todayQuota?.totalCalls ?? 0}/{dailyImproverStatus?.config?.maxCallsPerDay ?? 24} wywołań
                {" · "}Harmonogram: {dailyImproverStatus?.config?.enabled ? `CODZIENNIE ${dailyImproverStatus?.config?.dailyTime || "04:15"}` : "WYŁĄCZONY"}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {onToggleDailyImprover && (
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 38, fontSize: 12.5 }}
                  onClick={() => onToggleDailyImprover(!(dailyImproverStatus?.config?.enabled ?? true))}
                  data-testid="ots-daily-free-toggle-btn"
                >
                  {dailyImproverStatus?.config?.enabled ? "Wyłącz harmonogram" : "Włącz codziennie 04:15"}
                </button>
              )}
              {onRunDailyImprover && (
                <button
                  type="button"
                  className="fmf-btn fmf-btn-primary"
                  style={{ minHeight: 38, fontSize: 12.5 }}
                  disabled={Boolean(runningDailyImprover)}
                  onClick={onRunDailyImprover}
                  data-testid="ots-daily-free-run-btn"
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  <span>{runningDailyImprover ? "Analizuję darmowymi modelami…" : "Uruchom cykl teraz (0,00 PLN)"}</span>
                </button>
              )}
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(dailyImproverStatus?.providers || []).map((prov) => (
              <span
                key={prov.id}
                className={`fmf-badge ${prov.status === "READY_FREE" ? "is-ok" : prov.status === "BILLING_QUARANTINE" ? "is-danger" : "is-warn"}`}
                title={prov.quarantineReason || prov.models.join(", ")}
              >
                {prov.id}{prov.keyCount > 1 ? ` ×${prov.keyCount}` : ""}: {prov.status === "READY_FREE" ? "ONLINE FREE" : prov.status}
              </span>
            ))}
          </div>

          {dailyImproverStatus?.latestRun ? (
            <div className="ots-bento-grid">
              <div className="muted ots-tabular" style={{ fontSize: 12 }}>
                Ostatni cykl: <strong>{dailyImproverStatus.latestRun.focus}</strong> · Modele: {dailyImproverStatus.latestRun.modelsUsed.join(", ")} · Koszt: 0,00 PLN
              </div>
              {dailyImproverStatus.latestRun.findings.slice(0, 6).map((finding, idx) => (
                <div key={`dfi-${idx}`} className="ots-bento-item" data-testid={`ots-daily-finding-${idx}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13 }}>{finding.title}</strong>
                    <span className={`fmf-badge ${finding.approvedByCritic ? "is-ok" : "is-danger"}`}>
                      {finding.approvedByCritic ? `Krytyk OK · ${finding.priority}` : "Odrzucone"}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>{finding.targetFile} — {finding.problem}</div>
                  <div style={{ fontSize: 12.5 }}>{finding.solution}</div>
                  {finding.approvedByCritic && onQueueDailyFinding && (
                    <div>
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 38, fontSize: 12 }}
                        onClick={() => onQueueDailyFinding(finding)}
                      >
                        Zleć do Worktree
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              Brak zapisanych cykli w tym widoku. Kliknij „Uruchom cykl teraz (0,00 PLN)”, aby wykorzystać darmowe limity NVIDIA NIM i Cohere.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
