/**
 * ForgeOperationsDock — dolny panel operacyjny z zakładkami w jednym rzędzie,
 * maksymalizacją na pełny obszar roboczy i sygnalizacją błędów. 100% ES2019 safe.
 */
import { useState } from "react";
import { AlertCircle, Check, Copy, Maximize2, Minimize2, Terminal } from "lucide-react";
import type {
  ForgeDaemonJob,
  ForgeGuardrailConfig,
  ForgeHarnessRunResponse,
  ForgeRunState,
} from "../../lib/forgeClient";
import type { ForgeTraceBundle } from "../../lib/omni/omniClient";
import { PRIVACY_POLICY_PL, type ForgeDockTab } from "./forgeTypes";

export interface ForgeOperationsDockProps {
  activeTab: ForgeDockTab;
  onChangeTab: (tab: ForgeDockTab) => void;
  maximized: boolean;
  onToggleMaximize: () => void;
  activeRun: ForgeRunState | null;
  harnessResult: ForgeHarnessRunResponse | null;
  daemonJobs: ForgeDaemonJob[];
  activeTraceBundle: ForgeTraceBundle | null;
  connected: boolean;
  guardrails: ForgeGuardrailConfig | null;
  accountsConnected: number;
  accountsTotal: number;
  harnessesReady: number;
  harnessesTotal: number;
}

export default function ForgeOperationsDock({
  activeTab,
  onChangeTab,
  maximized,
  onToggleMaximize,
  activeRun,
  harnessResult,
  daemonJobs,
  activeTraceBundle,
  connected,
  guardrails,
  accountsConnected,
  accountsTotal,
  harnessesReady,
  harnessesTotal,
}: ForgeOperationsDockProps) {
  const [expandedTest, setExpandedTest] = useState<Record<string, boolean>>({});
  const [copiedJson, setCopiedJson] = useState(false);

  const testResults = activeRun?.testResults || [];
  const passedTests = testResults.filter((t) => t.ok).length;
  const failedTests = testResults.length - passedTests;
  const actions = activeRun?.recentActions || [];
  const traceExecs = activeTraceBundle?.execution || [];
  const daemonErrs = daemonJobs.filter((j) => j.status === "FAILED" || j.status === "QUARANTINED_SAFE").length;
  const totalErrors = failedTests + daemonErrs + (harnessResult && !harnessResult.ok ? 1 : 0);

  const tabs: Array<{ id: ForgeDockTab; label: string; count?: number; hasError?: boolean }> = [
    { id: "terminal", label: "Terminal / CLI" },
    { id: "tests", label: "Wyniki testów", count: testResults.length, hasError: failedTests > 0 },
    { id: "logs", label: "Logi agentów", count: actions.length },
    { id: "trace", label: "Ślad wykonania", count: traceExecs.length },
    { id: "json", label: "JSON Recorder" },
    { id: "diagnostics", label: "Diagnostyka", hasError: !connected || daemonErrs > 0 },
  ];

  const handleCopyJson = () => {
    if (!activeTraceBundle) return;
    try {
      const text = JSON.stringify(activeTraceBundle, null, 2);
      if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
        void navigator.clipboard.writeText(text).catch(() => {});
      }
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className={`smw-ops-dock${maximized ? " is-maximized" : ""}`} data-testid="forge-operations-dock">
      <div className="smw-ops-head">
        <div className="smw-ops-tabs" role="tablist" aria-label="Zakładki panelu operacyjnego Forge">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className="smw-ops-tab"
              onClick={() => onChangeTab(tab.id)}
              data-testid={`forge-dock-tab-${tab.id}`}
            >
              {tab.id === "terminal" && <Terminal size={13} aria-hidden="true" />}
              <span>{tab.label}</span>
              {typeof tab.count === "number" && <span className="smw-nav-count">{tab.count}</span>}
              {tab.hasError && (
                <AlertCircle size={13} style={{ color: "#e06b6b" }} aria-label="Błędy" />
              )}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {totalErrors > 0 && (
            <span className="fmf-badge is-danger">{totalErrors} błędów</span>
          )}
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 30, padding: "4px 9px", fontSize: 12 }}
            onClick={onToggleMaximize}
            aria-label={maximized ? "Przywróć rozmiar panelu operacyjnego" : "Rozwiń panel operacyjny na pełny ekran"}
            data-testid="forge-dock-maximize-btn"
          >
            {maximized ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
            <span>{maximized ? "Przywróć" : "Pełny ekran"}</span>
          </button>
        </div>
      </div>

      <div className="smw-ops-body">
        {activeTab === "terminal" && (
          <div>
            {harnessResult ? (
              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong>{harnessResult.resolvedEngine || harnessResult.harnessId}</strong>
                  <span className={`fmf-badge ${harnessResult.ok ? "is-ok" : "is-danger"}`}>
                    {harnessResult.ok ? "SUKCES" : `BŁĄD (${harnessResult.exitCode ?? -1})`}
                  </span>
                </div>
                <pre className="fmf-terminal-pre">
                  {harnessResult.stdout || harnessResult.stderr || harnessResult.error || "(brak wyjścia)"}
                </pre>
              </div>
            ) : daemonJobs[0] && daemonJobs[0].events.length > 0 ? (
              <div style={{ display: "grid", gap: 6 }}>
                <strong style={{ fontSize: 13 }}>Ostatnie zadanie worktree: {daemonJobs[0].id}</strong>
                <pre className="fmf-terminal-pre">
                  {daemonJobs[0].events.map((ev) => `${ev.at.slice(11, 19)} [${ev.kind}] ${ev.summary}`).join("\n")}
                </pre>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Brak aktywnego wyjścia terminala. Uruchom wybrany silnik CLI lub wyślij zadanie do kolejki Git worktree.
              </p>
            )}
          </div>
        )}

        {activeTab === "tests" && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 700, fontSize: 13 }}>
              Wyniki testów: {passedTests}/{testResults.length} PASS
            </div>
            {testResults.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Brak wyników testów dla wybranego przebiegu.</p>
            ) : (
              <div style={{ display: "grid", gap: 6 }}>
                {testResults.map((t, idx) => {
                  const key = `${t.command}-${idx}`;
                  return (
                    <div key={key} className="smw-kv-card" style={{ padding: "8px 12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span className="ots-tabular">
                          {t.ok ? "✅" : "❌"} <code>{t.command}</code>{" "}
                          <span className="muted">(exit {t.code}, {t.durationMs} ms)</span>
                        </span>
                        <button
                          type="button"
                          className="fmf-btn"
                          style={{ minHeight: 28, padding: "2px 10px", fontSize: 12 }}
                          onClick={() => setExpandedTest((p) => ({ ...p, [key]: !p[key] }))}
                        >
                          {expandedTest[key] ? "Ukryj log" : "Pokaż log"}
                        </button>
                      </div>
                      {expandedTest[key] && (
                        <pre className="fmf-terminal-pre">{t.output || "(brak wyjścia)"}</pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "logs" && (
          <div>
            {actions.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Dziennik pojawi się po uruchomieniu misji Autopilota.</p>
            ) : (
              <div style={{ display: "grid", gap: 6 }}>
                {actions.slice(0, 30).map((a, idx) => (
                  <div key={`${a.at}-${idx}`} className="smw-kv-row" style={{ justifyContent: "flex-start", gap: 10 }}>
                    <span className="muted ots-tabular">{a.at.slice(11, 19)}</span>
                    <span className="fmf-badge is-cyan">{a.role}</span>
                    <span style={{ color: a.ok ? "var(--smw-text-primary)" : "var(--smw-error)" }}>
                      {a.ok ? "•" : "⚠"} {a.text}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "trace" && (
          <div>
            {traceExecs.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Brak kroków execution.jsonl dla wybranego śladu.</p>
            ) : (
              <div style={{ display: "grid", gap: 6 }}>
                {traceExecs.map((ex, i) => (
                  <div key={`${ex.traceId}-${i}`} className="smw-kv-card" style={{ padding: "8px 12px" }}>
                    <div className="smw-kv-row">
                      <span className="ots-tabular">
                        <strong style={{ color: ex.exitCode === 0 ? "#a9f0cc" : "#f5aaaa" }}>[{ex.step}]</strong>{" "}
                        exitCode={ex.exitCode} · {ex.durationMs} ms
                      </span>
                      {ex.verificationArtifact && <span className="fmf-badge is-cyan">{ex.verificationArtifact}</span>}
                    </div>
                    {ex.stderr && <pre className="fmf-terminal-pre" style={{ color: "#f5aaaa" }}>{ex.stderr}</pre>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "json" && (
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span className="muted">Surowy zapis Flight Recordera (JSONL Bundle)</span>
              <button
                type="button"
                className="fmf-btn"
                style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                disabled={!activeTraceBundle}
                onClick={handleCopyJson}
              >
                {copiedJson ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copiedJson ? "Skopiowano" : "Kopiuj JSON"}</span>
              </button>
            </div>
            {!activeTraceBundle ? (
              <p className="muted" style={{ margin: 0 }}>Wybierz ślad w Centrum Dowodów, aby zobaczyć jego surowy JSON.</p>
            ) : (
              <pre className="fmf-terminal-pre">{JSON.stringify(activeTraceBundle, null, 2)}</pre>
            )}
          </div>
        )}

        {activeTab === "diagnostics" && (
          <div className="smw-status-board">
            <div className="smw-stat-card">
              <span className="smw-stat-label">Serwer Forge (:3220)</span>
              <span className="smw-stat-num" style={{ color: connected ? "#32d989" : "#e0a64b" }}>
                {connected ? "ONLINE" : "OFFLINE"}
              </span>
            </div>
            <div className="smw-stat-card">
              <span className="smw-stat-label">Polityka kosztowa</span>
              <span className="smw-stat-num" style={{ color: "#32d989" }}>0,00 PLN</span>
            </div>
            <div className="smw-stat-card">
              <span className="smw-stat-label">Silniki CLI gotowe</span>
              <span className="smw-stat-num">{harnessesReady}/{harnessesTotal}</span>
            </div>
            <div className="smw-stat-card">
              <span className="smw-stat-label">Konta połączone</span>
              <span className="smw-stat-num">{accountsConnected}/{accountsTotal}</span>
            </div>
            <div className="smw-stat-card">
              <span className="smw-stat-label">Prywatność repo</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#edf4ef" }}>
                {PRIVACY_POLICY_PL[guardrails?.repoPrivacyPolicy || "eea_safe_free"]}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
