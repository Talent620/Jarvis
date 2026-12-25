/**
 * ForgeContextualInspector — inteligentny prawy inspektor kontekstowy (Misja, Agent, Plik, Ślad, Polityka, Pamięć).
 * 100% ES2019 safe.
 */
import type {
  ForgeCliHarnessInfo,
  ForgeGuardrailConfig,
  ForgeHardwareProfile,
  ForgeMemorySnapshot,
  ForgeModelRouteResponse,
  ForgeProviderStatus,
  ForgeRunState,
} from "../../lib/forgeClient";
import type { ForgeTraceBundle, GenomeRuleRecord } from "../../lib/omni/omniClient";
import { computeDiffStats } from "./DiffSyntaxView";
import { formatForgeMissionDisplay } from "../../lib/forgeMissionDisplay";
import {
  DIFFICULTY_LABEL,
  formatDurationLimit,
  normalizeMissionStatus,
  PRIVACY_POLICY_PL,
  PROVIDER_STATUS_PL,
  TEAM_LABEL,
  TIER_LABEL,
  type ForgeInspectorMode,
} from "./forgeTypes";

export interface ForgeContextualInspectorProps {
  mode: ForgeInspectorMode;
  onChangeMode: (mode: ForgeInspectorMode) => void;
  activeRun: ForgeRunState | null;
  selectedFilePath: string;
  displayedDiffText: string;
  watchdogClassification: string;
  activeTraceBundle: ForgeTraceBundle | null;
  liveRoute: ForgeModelRouteResponse;
  harnesses: ForgeCliHarnessInfo[];
  providers: ForgeProviderStatus[];
  hardware: ForgeHardwareProfile | null;
  guardrails: ForgeGuardrailConfig | null;
  memory: ForgeMemorySnapshot | null;
  genomeRules: GenomeRuleRecord[];
}

export default function ForgeContextualInspector({
  mode,
  onChangeMode,
  activeRun,
  selectedFilePath,
  displayedDiffText,
  watchdogClassification,
  activeTraceBundle,
  liveRoute,
  harnesses,
  providers,
  hardware,
  guardrails,
  memory,
  genomeRules,
}: ForgeContextualInspectorProps) {
  const tabs: Array<{ id: ForgeInspectorMode; label: string }> = [
    { id: "mission", label: "Misja" },
    { id: "agent", label: "Agent" },
    { id: "file", label: "Plik" },
    { id: "trace", label: "Ślad" },
    { id: "provider", label: "Polityka" },
    { id: "memory", label: "Pamięć" },
  ];

  const diffStats = computeDiffStats(displayedDiffText);
  const runStatus = activeRun ? normalizeMissionStatus(activeRun.status) : null;

  return (
    <div className="smw-inspector-panel" data-testid="forge-contextual-inspector">
      <div className="smw-inspector-tabs" role="tablist" aria-label="Kontekst inspektora Forge">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            className="smw-inspector-tab"
            onClick={() => onChangeMode(t.id)}
            data-testid={`forge-inspector-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mode === "mission" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">INSPEKTOR MISJI</div>
          {!activeRun ? (
            <p className="muted" style={{ margin: 0 }}>
              Brak aktywnej misji. Opisz cel zadania w panelu głównym lub wyślij zadanie do kolejki Git worktree.
            </p>
          ) : (
            <>
              {(() => {
                const md = formatForgeMissionDisplay(activeRun.goal);
                return (
                  <div>
                    {md.categoryPl && (
                      <div style={{ fontSize: 10.5, opacity: 0.78, marginBottom: 3, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                        {md.categoryPl}
                      </div>
                    )}
                    <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.4 }}>{md.titlePl}</div>
                    {md.hasTechnicalPrompt && (
                      <details style={{ marginTop: 6 }}>
                        <summary style={{ cursor: "pointer", fontSize: 11.5, opacity: 0.8 }}>
                          Pokaż instrukcję techniczną dla modelu
                        </summary>
                        <pre style={{ whiteSpace: "pre-wrap", fontSize: 11, maxHeight: 180, overflowY: "auto", marginTop: 6, opacity: 0.85 }}>
                          {md.technicalPrompt}
                        </pre>
                      </details>
                    )}
                  </div>
                );
              })()}
              {runStatus && <span className={runStatus.badgeClass}>{runStatus.code} · {runStatus.labelPl}</span>}
              <div className="smw-kv-row">
                <span className="smw-kv-key">Postęp</span>
                <span className="smw-kv-val">{activeRun.progressPct}% ({activeRun.iteration}/{activeRun.maxIterations})</span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Limit czasu</span>
                <span className="smw-kv-val">{formatDurationLimit(activeRun.maxDurationMs)}</span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Trudność</span>
                <span className="smw-kv-val">
                  {activeRun.difficulty ? (DIFFICULTY_LABEL[activeRun.difficulty.level] || activeRun.difficulty.level) : "—"}
                </span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Tier</span>
                <span className="smw-kv-val">
                  {activeRun.activeIntelligenceTier ? (TIER_LABEL[activeRun.activeIntelligenceTier] || activeRun.activeIntelligenceTier) : "auto"}
                </span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Zespół</span>
                <span className="smw-kv-val">
                  {activeRun.teamComposition ? (TEAM_LABEL[activeRun.teamComposition.teamPattern] || activeRun.teamComposition.teamPattern) : "—"}
                </span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Izolacja</span>
                <span className="smw-kv-val">{activeRun.worktreePath ? "Git Worktree" : "Katalog roboczy"}</span>
              </div>
            </>
          )}
        </div>
      )}

      {mode === "agent" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">INSPEKTOR AGENTA & ROUTERA</div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Rekomendacja</span>
            <span className="smw-kv-val">{liveRoute.recommended.shortLabel}</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Koszt</span>
            <span className="smw-kv-val">{liveRoute.recommended.costBadge}</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Typ zadania</span>
            <span className="smw-kv-val">{liveRoute.intent.labelPl}</span>
          </div>
          <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>{liveRoute.recommended.reasonPl}</p>
          <div className="fmf-section-kicker" style={{ marginTop: 6 }}>Silniki CLI ({harnesses.filter((h) => h.status === "ready").length}/{harnesses.length})</div>
          {harnesses.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Brak danych CLI — połącz z serwerem Forge (:3220).</p>
          ) : (
            <div style={{ display: "grid", gap: 5 }}>
              {harnesses.map((h) => (
                <div key={h.id} className="smw-kv-row">
                  <span className="smw-kv-key">{h.shortLabel}</span>
                  <span className={`fmf-badge ${h.status === "ready" ? "is-ok" : h.status === "needs_login" ? "is-warn" : "is-cyan"}`}>
                    {h.statusLabel}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === "file" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">INSPEKTOR PLIKU & ŁATKI</div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Plik</span>
            <span className="smw-kv-val">{selectedFilePath || "brak wyboru"}</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Statystyki diff</span>
            <span className="smw-kv-val">+{diffStats.added} / -{diffStats.removed}</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Watchdog</span>
            <span className="smw-kv-val">{watchdogClassification}</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Powiązane testy</span>
            <span className="smw-kv-val">
              {activeRun
                ? `${activeRun.testResults.filter((t) => t.ok).length}/${activeRun.testResults.length} PASS`
                : "brak danych"}
            </span>
          </div>
        </div>
      )}

      {mode === "trace" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">INSPEKTOR ŚLADU JSONL</div>
          {!activeTraceBundle ? (
            <p className="muted" style={{ margin: 0 }}>Brak wybranego śladu Flight Recordera.</p>
          ) : (
            <>
              <div className="smw-kv-row">
                <span className="smw-kv-key">traceId</span>
                <span className="smw-kv-val">{activeTraceBundle.traceId}</span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Routing</span>
                <span className="smw-kv-val">{activeTraceBundle.routing.length} wpisów</span>
              </div>
              <div className="smw-kv-row">
                <span className="smw-kv-key">Execution</span>
                <span className="smw-kv-val">{activeTraceBundle.execution.length} kroków</span>
              </div>
              {activeTraceBundle.routing[0] && (
                <div className="smw-kv-row">
                  <span className="smw-kv-key">TTFT</span>
                  <span className="smw-kv-val">{activeTraceBundle.routing[0].ttftMs} ms</span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {mode === "provider" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">POLITYKA KOSZTÓW I SPRZĘT</div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Limit kosztowy</span>
            <span className="fmf-badge is-ok">0,00 PLN TWARDY</span>
          </div>
          <div className="smw-kv-row">
            <span className="smw-kv-key">Prywatność</span>
            <span className="smw-kv-val">{PRIVACY_POLICY_PL[guardrails?.repoPrivacyPolicy || "eea_safe_free"]}</span>
          </div>
          {hardware && (
            <div className="smw-kv-row">
              <span className="smw-kv-key">Sprzęt</span>
              <span className="smw-kv-val">{hardware.cpuCores} vCPU · {hardware.freeRamGb}/{hardware.totalRamGb} GB RAM</span>
            </div>
          )}
          <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
            {providers.slice(0, 6).map((p) => (
              <div key={p.id} className="smw-kv-row">
                <span className="smw-kv-key">{p.label}</span>
                <span className={`fmf-badge ${p.status === "ready" ? "is-ok" : "is-warn"}`}>
                  {PROVIDER_STATUS_PL[p.status] || p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === "memory" && (
        <div className="smw-kv-card">
          <div className="fmf-section-kicker">PAMIĘĆ, LEKCJE I GENOM</div>
          <div className="muted" style={{ fontWeight: 700 }}>OwnerExpectationGenome ({genomeRules.length})</div>
          {genomeRules.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Brak aktywnych reguł genomu.</p>
          ) : (
            genomeRules.slice(0, 4).map((r) => (
              <div key={r.key} className="muted" style={{ fontSize: 12.5 }}>• {r.ruleText}</div>
            ))
          )}
          <div className="muted" style={{ fontWeight: 700, marginTop: 6 }}>
            Lekcje repo ({memory?.lessons.length || 0}) · ADR ({memory?.decisions.length || 0})
          </div>
          {memory?.lessons.slice(0, 4).map((l) => (
            <div key={l.id} style={{ fontSize: 12.5 }}>
              <strong>[{l.id}]</strong> {l.fixSummary}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
