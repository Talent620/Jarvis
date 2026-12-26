// === JARVIS FORGE — Prosty Kokpit 4 Zakladek (wzorzec: jarvis-forge-omega-preview.html) ===
// 100% ES2019 safe (Chrome 79 / S9). Prosty polski jezyk bez zargonu.

import { useState } from "react";
import { Check, Pause, Pin, Play, Power, RotateCcw, Stethoscope, Trash2, X } from "lucide-react";
import type {
  ForgeBeaconStatus,
  ForgeChangeCard,
  ForgeChangesSnapshot,
  ForgePreFlightEstimate,
  ForgeQuotaHudSnapshot,
  ForgeSecondBrainEntry,
} from "../../lib/forgeQuotaClient";

import ForgeTaskBoardView from "./ForgeTaskBoardView";

export type SimpleCockpitTab = "autonomy" | "backlog" | "task" | "limits" | "memory";

const HUMAN_STEPS = ["1. Czyta", "2. Plan", "3. Zmiana", "4. Testy", "5. Gotowe"];

const SAMPLE_GOALS = [
  "Popraw kolor i odstępy przycisków w górnym pasku",
  "Sprawdź plik .env i prywatne klucze dostępu klienta",
  "Dodaj test sprawdzający polskie komunikaty błędów",
];

function certaintyTextPl(rel: string): string {
  if (rel === "POTWIERDZONA") return "Pewne (z serwera)";
  if (rel === "SZACOWANA") return "Szacowane";
  return "Brak danych";
}

function statusPillPl(status: string, cooldownSec: number, enabled: boolean): { text: string; cls: string } {
  if (!enabled) return { text: "Wyłączony", cls: "is-warn" };
  if (cooldownSec > 0) return { text: `Odpoczywa (${cooldownSec} s)`, cls: "is-warn" };
  if (status === "ready") return { text: "Gotowy", cls: "is-ok" };
  if (status === "billing_quarantine") return { text: "Brak środków", cls: "is-danger" };
  if (status === "auth_error") return { text: "Błąd klucza", cls: "is-danger" };
  return { text: "Niepodłączony", cls: "is-cyan" };
}

export default function ForgeSimpleCockpit({
  connected = true,
  beacon,
  hud,
  changes,
  goal,
  onChangeGoal,
  autoEnabled,
  autoApplyVerified,
  preflight,
  memoryEntries,
  pingResults,
  busy,
  onToggleAuto,
  onToggleApplyMode,
  onResetBreaker,
  onRunNow,
  onAddQueueTop,
  onApplyChange,
  onDiscardChange,
  onRevertChange,
  onToggleProvider,
  onPingAllFree,
  onDeleteMemory,
  onRunPreflight,
  onNotify,
}: {
  connected?: boolean;
  beacon: ForgeBeaconStatus | null;
  hud: ForgeQuotaHudSnapshot | null;
  changes: ForgeChangesSnapshot | null;
  goal: string;
  onChangeGoal: (v: string) => void;
  autoEnabled: boolean;
  autoApplyVerified: boolean;
  preflight: ForgePreFlightEstimate | null;
  memoryEntries: ForgeSecondBrainEntry[];
  pingResults: Array<{ id: string; label: string; ok: boolean; detailPl: string }>;
  busy: boolean;
  onToggleAuto: (enabled: boolean) => void;
  onToggleApplyMode: (askBeforeApply: boolean) => void;
  onResetBreaker: () => void;
  onRunNow: () => void;
  onAddQueueTop: () => void;
  onApplyChange: (taskId: string) => void;
  onDiscardChange: (taskId: string) => void;
  onRevertChange: (taskId: string, sha: string | null) => void;
  onToggleProvider: (providerId: string, patch: { enabled?: boolean; pinned?: boolean }) => void;
  onPingAllFree: () => void;
  onDeleteMemory: (id: string) => void;
  onRunPreflight: (goalText: string) => void;
  onNotify?: (msg: string, sev?: "info" | "ok" | "warn" | "error") => void;
}) {
  const [tab, setTab] = useState<SimpleCockpitTab>("autonomy");
  const [selectedId, setSelectedId] = useState<string>("");
  const [previewMode, setPreviewMode] = useState<"human" | "code">("human");

  const cards: ForgeChangeCard[] = changes ? changes.cards : [];
  const selectedCard: ForgeChangeCard | null =
    cards.find((c) => c.id === selectedId) || (cards.length > 0 ? cards[0] : null);
  const currentStep = beacon ? beacon.task.step : 0;
  const taskPct = beacon ? beacon.progress.taskPct : 0;
  const queuePct = beacon ? beacon.progress.queuePct : 0;
  const failures = beacon ? Number(beacon.consecutiveFailures || 0) : 0;
  const isStoppedSafe = beacon ? beacon.state === "stopped_safe" : false;
  const providers = hud ? hud.providers : [];

  return (
    <div className="fsc-root" data-testid="forge-simple-cockpit">
      <nav className="fsc-tabs" role="tablist" aria-label="Glowne zakladki Forge">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "autonomy"}
          className={`fsc-tab${tab === "autonomy" ? " is-active" : ""}`}
          onClick={() => setTab("autonomy")}
          data-testid="fsc-tab-autonomy"
        >
          Autonomia na żywo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "backlog"}
          className={`fsc-tab${tab === "backlog" ? " is-active" : ""}`}
          onClick={() => setTab("backlog")}
          data-testid="fsc-tab-backlog"
        >
          Lista zadań
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "task"}
          className={`fsc-tab${tab === "task" ? " is-active" : ""}`}
          onClick={() => setTab("task")}
          data-testid="fsc-tab-task"
        >
          Zleć własne zadanie
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "limits"}
          className={`fsc-tab${tab === "limits" ? " is-active" : ""}`}
          onClick={() => setTab("limits")}
          data-testid="fsc-tab-limits"
        >
          Ile limitu mi zostało
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "memory"}
          className={`fsc-tab${tab === "memory" ? " is-active" : ""}`}
          onClick={() => setTab("memory")}
          data-testid="fsc-tab-memory"
        >
          Pamięć i ustawienia
        </button>
      </nav>

      {tab === "backlog" && (
        <div className="fsc-section">
          <ForgeTaskBoardView
            connected={connected}
            autoEnabled={autoEnabled}
            onToggleAuto={onToggleAuto}
            onNotify={onNotify}
          />
        </div>
      )}

      {tab === "autonomy" && (
        <div className="fsc-section">
          <div className="fsc-summary-bar">
            <div className="fsc-summary-chips">
              <strong>Podsumowanie sesji:</strong>
              <span className="fmf-badge is-ok ots-tabular">{changes ? changes.appliedCount : 0} wgrane</span>
              <span className="fmf-badge is-warn ots-tabular">{changes ? changes.waitingCount : 0} czeka na Twój klik</span>
              <span className="ots-tabular">Koszt: <strong>{beacon ? beacon.engine.costPl : "0,00 zł"}</strong></span>
            </div>
            <button
              type="button"
              className="omega-pill-btn"
              style={{ minHeight: 36 }}
              onClick={() => onToggleApplyMode(autoApplyVerified)}
              data-testid="fsc-apply-mode-toggle"
            >
              {autoApplyVerified ? "Wgrywaj samo po 100% testów" : "Pytaj mnie przed wgraniem (Poczekalnia)"}
            </button>
          </div>

          <div className="fsc-card">
            <div className="fsc-card-head">
              <div>
                <div className="fsc-meta-row ots-tabular">
                  <span className={`fmf-badge ${isStoppedSafe ? "is-danger" : autoEnabled ? "is-ok" : "is-warn"}`}>
                    {beacon ? beacon.headlinePl : "GOTOWY DO PRACY"}
                  </span>
                  <span>{beacon && beacon.ramGuard ? beacon.ramGuard.labelPl : "RAM: sprawdzam"}</span>
                  <span>Bezpiecznik: {failures}/3 porażek z rzędu</span>
                </div>
                <h2 className="fsc-title">
                  {beacon && beacon.task.total > 0
                    ? `Zadanie ${beacon.task.index} z ${beacon.task.total}: ${beacon.task.titlePl}`
                    : "Gotowy do uruchomienia kolejki zadań"}
                </h2>
                <p className="fsc-doing">
                  <strong>Co dokładnie teraz robi:</strong> {beacon ? beacon.doingPl : "Czeka na start lub nowe zadanie."}
                </p>
              </div>
              <div className="fsc-actions">
                {isStoppedSafe ? (
                  <button
                    type="button"
                    className="fsc-primary-btn"
                    onClick={onResetBreaker}
                    data-testid="fsc-reset-breaker-btn"
                  >
                    <Play size={14} aria-hidden="true" /> Zresetuj bezpiecznik
                  </button>
                ) : (
                  <button
                    type="button"
                    className="fsc-primary-btn"
                    disabled={busy}
                    onClick={() => onToggleAuto(!autoEnabled)}
                    data-testid="fsc-toggle-auto-btn"
                  >
                    {autoEnabled ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    {autoEnabled ? "Wstrzymaj pracę" : "Wznów pracę"}
                  </button>
                )}
              </div>
            </div>

            <div className="fsc-bars-grid">
              <div className="fsc-bar-box">
                <div className="fsc-bar-head ots-tabular">
                  <span>Postęp bieżącego zadania</span>
                  <strong>Krok {currentStep} z 5 · {taskPct}%</strong>
                </div>
                <div className="beacon-track">
                  <div className="beacon-fill" style={{ width: `${taskPct}%`, background: "#3b82f6" }} />
                </div>
                <div className="fsc-steps-row">
                  {HUMAN_STEPS.map((label, idx) => (
                    <span
                      key={label}
                      className={`fsc-step-pill${idx + 1 < currentStep ? " is-done" : idx + 1 === currentStep ? " is-now" : ""}`}
                    >
                      {idx + 1 < currentStep ? "✓ " : ""}{label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="fsc-bar-box">
                <div className="fsc-bar-head ots-tabular">
                  <span>Postęp całej kolejki</span>
                  <strong>{beacon && beacon.counts ? `${beacon.counts.completed + beacon.counts.waitingApply} z ${beacon.counts.total}` : "0 z 0"} · {queuePct}%</strong>
                </div>
                <div className="beacon-track">
                  <div className="beacon-fill" style={{ width: `${queuePct}%` }} />
                </div>
                <div className="fsc-bar-foot ots-tabular">
                  <span>Silnik: {beacon ? beacon.engine.namePl : "Ollama (0 zł)"}</span>
                  <span>Bezpieczna kopia robocza aktywna</span>
                </div>
              </div>
            </div>
          </div>

          <div className="fsc-changes-grid">
            <div className="fsc-card">
              <h3 className="fsc-subtitle">Karty zmian (Poczekalnia i historia)</h3>
              {cards.length === 0 ? (
                <p className="fsc-muted">Brak gotowych kart zmian. Gdy Forge ukończy krok, pojawi się tutaj z podglądem Przed → Po.</p>
              ) : (
                <div className="fsc-changes-list">
                  {cards.map((c) => (
                    <div
                      key={c.id}
                      role="button"
                      tabIndex={0}
                      className={`fsc-change-card${selectedCard && selectedCard.id === c.id ? " is-selected" : ""}`}
                      onClick={() => setSelectedId(c.id)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSelectedId(c.id); }}
                      data-testid={`fsc-change-card-${c.taskId}`}
                    >
                      <div className="fsc-card-head">
                        <strong>{c.titlePl}</strong>
                        <span className={`fmf-badge ${c.status === "waiting" ? "is-warn" : c.status === "applied" ? "is-ok" : "is-cyan"}`}>
                          {c.status === "waiting" ? "Czeka na klik" : c.status === "applied" ? "Wgrana" : c.status === "reverted" ? "Cofnięta" : "Odrzucona"}
                        </span>
                      </div>
                      <p className="fsc-small">{c.whatPl}</p>
                      <div className="fsc-checks">
                        {c.checks.map((chk) => (
                          <span key={chk} className="fmf-badge is-ok">{chk}</span>
                        ))}
                      </div>
                      <div className="fsc-actions">
                        {c.status === "waiting" && (
                          <>
                            <button
                              type="button"
                              className="fsc-primary-btn"
                              onClick={(e) => { e.stopPropagation(); onApplyChange(c.taskId); }}
                            >
                              <Check size={13} aria-hidden="true" /> Zatwierdź i wgraj
                            </button>
                            <button
                              type="button"
                              className="omega-pill-btn"
                              style={{ minHeight: 36 }}
                              onClick={(e) => { e.stopPropagation(); onDiscardChange(c.taskId); }}
                            >
                              <X size={13} aria-hidden="true" /> Odrzuć
                            </button>
                          </>
                        )}
                        {c.status === "applied" && c.commitSha && (
                          <button
                            type="button"
                            className="omega-pill-btn"
                            style={{ minHeight: 36 }}
                            onClick={(e) => { e.stopPropagation(); onRevertChange(c.taskId, c.commitSha); }}
                          >
                            <RotateCcw size={13} aria-hidden="true" /> Cofnij tę zmianę
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="fsc-card">
              <div className="fsc-card-head">
                <h3 className="fsc-subtitle">Podgląd zmiany (Przed → Po)</h3>
                <div className="omega-mode-group">
                  <button
                    type="button"
                    className={`omega-pill-btn${previewMode === "human" ? " is-active" : ""}`}
                    onClick={() => setPreviewMode("human")}
                  >
                    Po ludzku
                  </button>
                  <button
                    type="button"
                    className={`omega-pill-btn${previewMode === "code" ? " is-active" : ""}`}
                    onClick={() => setPreviewMode("code")}
                  >
                    Dokładny kod
                  </button>
                </div>
              </div>
              {!selectedCard ? (
                <p className="fsc-muted">Wybierz kartę zmiany z listy obok.</p>
              ) : previewMode === "human" ? (
                <div className="fsc-preview-body">
                  <div className="fsc-preview-box">
                    <span className="fsc-k">PO CO</span>
                    <div>{selectedCard.whyPl}</div>
                  </div>
                  <div className="fsc-preview-box is-before">
                    <span className="fsc-k">PRZED ZMIANĄ</span>
                    <div>{selectedCard.beforeHumanPl}</div>
                  </div>
                  <div className="fsc-preview-box is-after">
                    <span className="fsc-k">PO ZMIANIE</span>
                    <div>{selectedCard.afterHumanPl}</div>
                  </div>
                </div>
              ) : (
                <pre className="omega-raw-headers" style={{ maxHeight: 320 }}>
                  {selectedCard.codeDiff || "Brak zapisanego diffu tekstowego dla tej zmiany."}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "task" && (
        <div className="fsc-card">
          <h2 className="fsc-title">Zleć własne zadanie</h2>
          <p className="fsc-muted">Napisz zwykłym językiem, co ma zrobić. Przed startem sprawdzisz koszt i szacowane zużycie.</p>
          <textarea
            rows={4}
            value={goal}
            onChange={(e) => onChangeGoal(e.target.value)}
            placeholder="Np. Popraw komunikat błędu w ustawieniach i dopisz test..."
            className="fsc-textarea"
            aria-label="Opis zadania dla Forge"
          />
          <div className="fsc-actions">
            {SAMPLE_GOALS.map((s) => (
              <button key={s} type="button" className="omega-pill-btn" onClick={() => onChangeGoal(s)}>
                {s}
              </button>
            ))}
          </div>
          {preflight && (
            <div className="omega-preflight-box">{preflight.verdictPl}</div>
          )}
          <div className="fsc-actions">
            <button type="button" className="fsc-primary-btn" onClick={onRunNow} disabled={busy || !goal.trim()}>
              Zacznij teraz
            </button>
            <button type="button" className="omega-pill-btn" style={{ minHeight: 38 }} onClick={onAddQueueTop} disabled={busy || !goal.trim()}>
              Dodaj na szczyt kolejki nocnej
            </button>
            <button type="button" className="omega-pill-btn" style={{ minHeight: 38 }} onClick={() => onRunPreflight(goal)}>
              Sprawdź przed startem
            </button>
          </div>
        </div>
      )}

      {tab === "limits" && (
        <div className="fsc-card">
          <div className="fsc-card-head">
            <div>
              <h2 className="fsc-title">Ile limitu mi zostało</h2>
              <p className="fsc-muted">Każdy silnik ma źródło pewności: Pewne (z serwera), Szacowane albo Brak danych.</p>
            </div>
            <button type="button" className="fsc-primary-btn" onClick={onPingAllFree} data-testid="fsc-ping-all-btn">
              <Stethoscope size={14} aria-hidden="true" /> Przetestuj połączenia (0 zł)
            </button>
          </div>
          {pingResults.length > 0 && (
            <div className="fsc-ping-list">
              {pingResults.map((r) => (
                <span key={r.id} className={`fmf-badge ${r.ok ? "is-ok" : "is-warn"}`}>
                  {r.label}: {r.detailPl}
                </span>
              ))}
            </div>
          )}
          <div className="omega-quota-grid">
            {providers.map((p) => {
              const st = statusPillPl(p.status, p.cooldownRemainingSec, p.enabled);
              return (
                <div key={p.id} className="omega-quota-card">
                  <div className="omega-quota-card-head">
                    <strong>{p.label}</strong>
                    <span className={`fmf-badge ${st.cls}`}>{st.text}</span>
                  </div>
                  <div className="omega-quota-meta">
                    <span className="fmf-badge is-cyan">{certaintyTextPl(p.reliability)}</span>
                    <span className="ots-tabular">
                      {p.remainingPct === null ? `Brak danych · sesja: ${p.sessionCalls}` : `${p.remainingPct}% zostało`}
                    </span>
                  </div>
                  <div className="fsc-small">Chwilowy: {p.momentary ? p.momentary.labelPl : "Brak danych"}</div>
                  <div className="fsc-small">{p.resetWindowLabelPl}</div>
                  <div className="fsc-actions">
                    <button
                      type="button"
                      className={`omega-icon-btn${p.pinned ? " is-active" : ""}`}
                      aria-label={p.pinned ? `Odepnij ${p.label}` : `Przypnij ${p.label}`}
                      onClick={() => onToggleProvider(p.id, { pinned: !p.pinned })}
                    >
                      <Pin size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={`omega-icon-btn${!p.enabled ? " is-danger" : ""}`}
                      aria-label={p.enabled ? `Wyłącz ${p.label}` : `Włącz ${p.label}`}
                      onClick={() => onToggleProvider(p.id, { enabled: !p.enabled })}
                    >
                      <Power size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "memory" && (
        <div className="fsc-changes-grid">
          <div className="fsc-card">
            <h2 className="fsc-title">Ochrona komputera i bezpieczniki</h2>
            <div className="fsc-preview-box">
              <strong>Bezpiecznik 3 porażek</strong>
              <div className="fsc-small">Zatrzymuje pracę po 3 nieudanych krokach z rzędu ({failures}/3).</div>
            </div>
            <div className="fsc-preview-box">
              <strong>Ochrona pamięci RAM i dysku</strong>
              <div className="fsc-small">{beacon && beacon.ramGuard ? `${beacon.ramGuard.labelPl} (próg ${beacon.ramGuard.thresholdMb} MB)` : "Aktywna"}</div>
            </div>
            <div className="fsc-preview-box">
              <strong>Izolacja komend (sandbox)</strong>
              <div className="fsc-small">{hud && hud.sandboxStatus && hud.sandboxStatus.supported ? "Aktywna izolacja OS (bubblewrap bez sieci)." : "Tylko polityka ścieżek (brak userns w jądrze)."}</div>
            </div>
          </div>

          <div className="fsc-card">
            <h2 className="fsc-title">Pamięć projektu (lokalna, FTS5)</h2>
            {memoryEntries.length === 0 ? (
              <p className="fsc-muted">Brak zapisanych wpisów pamięci.</p>
            ) : (
              <div className="fsc-changes-list">
                {memoryEntries.slice(0, 12).map((m) => (
                  <div key={m.id} className="fsc-preview-box">
                    <div className="fsc-card-head">
                      <strong>{m.title}</strong>
                      <button
                        type="button"
                        className="omega-icon-btn"
                        aria-label={`Usuń wpis ${m.title}`}
                        onClick={() => onDeleteMemory(m.id)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </div>
                    <div className="fsc-small">{m.body}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
