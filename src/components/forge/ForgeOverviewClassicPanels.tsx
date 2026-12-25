// === JARVIS FORGE — Klasyczne panele sekcji Przeglad (wydzielone z ForgeWorkspace.tsx) ===
// Zachowuje wszystkie data-testid, aria-label i klasy CSS bez zmian. 100% ES2019 safe.

import { Pause, Play, Square } from "lucide-react";
import { formatForgeMissionDisplay } from "../../lib/forgeMissionDisplay";
import type {
  ApexRouterMode,
  ForgeAccountInfo,
  ForgeApexPreview,
  ForgeCliHarnessInfo,
  ForgeDaemonJob,
  ForgeGuardrailConfig,
  ForgeHarnessId,
  ForgeHarnessMode,
  ForgeMemorySnapshot,
  ForgeModelCatalogItem,
  ForgeModelRouteResponse,
  ForgeNonstopQueueStatus,
  ForgeOllamaModelsState,
  ForgeRunState,
  RepoPrivacyPolicy,
} from "../../lib/forgeClient";
import type { ForgeQuotaHudSnapshot, ForgeUiVerbosity } from "../../lib/forgeQuotaClient";
import {
  DAEMON_STATUS_PL,
  ENGINE_CARDS,
  EXAMPLES,
  FREE_CREATION_PRESETS,
  normalizeMissionStatus,
  STEP_ICON,
  type ForgeInspectorMode,
  type ForgeNavSection,
} from "./forgeTypes";

export interface ForgeOverviewClassicPanelsProps {
  verbosity: ForgeUiVerbosity;
  quotaHudSnapshot: ForgeQuotaHudSnapshot | null;
  connected: boolean;
  repoPath: string;
  onChangeRepoPath: (v: string) => void;
  showModelGuide: boolean;
  onToggleModelGuide: () => void;
  modelGuideFilter: "all" | "free" | "ultra" | "fast" | "deep" | "review";
  onChangeModelGuideFilter: (v: "all" | "free" | "ultra" | "fast" | "deep" | "review") => void;
  modelCatalog: ForgeModelCatalogItem[];
  filteredModelCatalog: ForgeModelCatalogItem[];
  onPickCatalogModel: (item: ForgeModelCatalogItem) => void;
  showGuardrails: boolean;
  onToggleGuardrails: () => void;
  guardrails: ForgeGuardrailConfig | null;
  activeGuardRulesCount: number;
  savingGuards: boolean;
  onSaveGuardrails: (patch: { repoPrivacyPolicy?: RepoPrivacyPolicy; enabledRuleIds?: string[] }) => void;
  ollamaState: ForgeOllamaModelsState | null;
  showAccounts: boolean;
  onToggleAccounts: () => void;
  accounts: ForgeAccountInfo[];
  accountsConnectedCount: number;
  harnesses: ForgeCliHarnessInfo[];
  harnessesReadyCount: number;
  readyCount: number;
  loggingInId: string;
  onLoginHarness: (id: string) => void;
  apexRouterEnabled: boolean;
  onSetApexRouterEnabled: (updater: (v: boolean) => boolean) => void;
  autoRouterEnabled: boolean;
  onSetAutoRouterEnabled: (val: boolean | ((v: boolean) => boolean)) => void;
  preferZeroCostRouter: boolean;
  onSetPreferZeroCostRouter: (updater: (v: boolean) => boolean) => void;
  apexMode: ApexRouterMode;
  onChangeApexMode: (mode: ApexRouterMode) => void;
  apexBudgetUsd: number;
  onChangeApexBudgetUsd: (usd: number) => void;
  apexPreview: ForgeApexPreview | null;
  liveRoute: ForgeModelRouteResponse;
  selectedEngine: ForgeHarnessId;
  onSelectEngine: (id: ForgeHarnessId) => void;
  engineMode: ForgeHarnessMode;
  onChangeEngineMode: (mode: ForgeHarnessMode) => void;
  agyModel: string;
  onChangeAgyModel: (model: string) => void;
  fullAutonomy: boolean;
  onToggleFullAutonomy: () => void;
  goal: string;
  onChangeGoal: (v: string) => void;
  launching: boolean;
  harnessRunning: boolean;
  enqueuingBg: boolean;
  onLaunch: () => void;
  onEnqueueBackground: () => void;
  nonstopStatus: ForgeNonstopQueueStatus | null;
  nonstopBusy: boolean;
  nonstopFormOpen: boolean;
  onToggleNonstopFormOpen: () => void;
  nonstopTitle: string;
  onChangeNonstopTitle: (v: string) => void;
  nonstopPrompt: string;
  onChangeNonstopPrompt: (v: string) => void;
  onToggleNonstopQueue: (enabled: boolean) => void;
  onToggleNonstopAutoApply: (enabled: boolean) => void;
  onToggleNonstopAutoCommit: (enabled: boolean) => void;
  onTriggerNonstopTick: () => void;
  onResetSkippedNonstop: () => void;
  onAddNonstopCustomTask: () => void;
  supervisorBusy: boolean;
  onRunSupervisorReview: () => void;
  daemonJobs: ForgeDaemonJob[];
  daemonRunningCount: number;
  daemonReadyCount: number;
  onViewDaemonDiff: (job: ForgeDaemonJob) => void;
  onRequestApplyDaemonJob: (jobId: string) => void;
  onDaemonDiscard: (jobId: string) => void;
  notice: string;
  activeRun: ForgeRunState | null;
  activeBusy: boolean;
  needsUserDecision: boolean;
  deciding: boolean;
  verdictLabel: string;
  showAttempts: boolean;
  onToggleShowAttempts: () => void;
  onDecision: (decision: "approve" | "reject") => void;
  onPause: () => void;
  onCancel: () => void;
  onResume: () => void;
  onRequestRollback: (run: ForgeRunState) => void;
  onDismissActiveRun: () => void;
  centerTab: "diff" | "plan" | "memory";
  onChangeCenterTab: (tab: "diff" | "plan" | "memory") => void;
  memory: ForgeMemorySnapshot | null;
  tracesCount: number;
  evolutionCount: number;
  onSetActiveSection: (section: ForgeNavSection) => void;
  onSetInspectorMode: (mode: ForgeInspectorMode) => void;
}

export default function ForgeOverviewClassicPanels(props: ForgeOverviewClassicPanelsProps) {
  const {
    verbosity,
    quotaHudSnapshot,
    connected,
    repoPath,
    onChangeRepoPath,
    showModelGuide,
    onToggleModelGuide,
    modelGuideFilter,
    onChangeModelGuideFilter,
    modelCatalog,
    filteredModelCatalog,
    onPickCatalogModel,
    showGuardrails,
    onToggleGuardrails,
    guardrails,
    activeGuardRulesCount,
    savingGuards,
    onSaveGuardrails,
    ollamaState,
    showAccounts,
    onToggleAccounts,
    accounts,
    accountsConnectedCount,
    harnesses,
    harnessesReadyCount,
    readyCount,
    loggingInId,
    onLoginHarness,
    apexRouterEnabled,
    onSetApexRouterEnabled,
    autoRouterEnabled,
    onSetAutoRouterEnabled,
    preferZeroCostRouter,
    onSetPreferZeroCostRouter,
    apexMode,
    onChangeApexMode,
    apexBudgetUsd,
    onChangeApexBudgetUsd,
    apexPreview,
    liveRoute,
    selectedEngine,
    onSelectEngine,
    engineMode,
    onChangeEngineMode,
    agyModel,
    onChangeAgyModel,
    fullAutonomy,
    onToggleFullAutonomy,
    goal,
    onChangeGoal,
    launching,
    harnessRunning,
    enqueuingBg,
    onLaunch,
    onEnqueueBackground,
    nonstopStatus,
    nonstopBusy,
    nonstopFormOpen,
    onToggleNonstopFormOpen,
    nonstopTitle,
    onChangeNonstopTitle,
    nonstopPrompt,
    onChangeNonstopPrompt,
    onToggleNonstopQueue,
    onToggleNonstopAutoApply,
    onToggleNonstopAutoCommit,
    onTriggerNonstopTick,
    onResetSkippedNonstop,
    onAddNonstopCustomTask,
    supervisorBusy,
    onRunSupervisorReview,
    daemonJobs,
    daemonRunningCount,
    daemonReadyCount,
    onViewDaemonDiff,
    onRequestApplyDaemonJob,
    onDaemonDiscard,
    notice,
    activeRun,
    activeBusy,
    needsUserDecision,
    deciding,
    verdictLabel,
    showAttempts,
    onToggleShowAttempts,
    onDecision,
    onPause,
    onCancel,
    onResume,
    onRequestRollback,
    onDismissActiveRun,
    centerTab,
    onChangeCenterTab,
    memory,
    tracesCount,
    evolutionCount,
    onSetActiveSection,
    onSetInspectorMode,
  } = props;

  const attemptsList = activeRun?.attemptHistory || [];

  return (
    <>
      {verbosity === "diagnostic" && quotaHudSnapshot && (
        <section className="fmf-section-card" aria-label="Diagnostyka sandboxa i magazynu" data-testid="omega-diagnostic-panel">
          <div className="fmf-section-kicker">TRYB DIAGNOSTYCZNY · SANDBOX & QUOTA SQLITE</div>
          <div style={{ fontSize: 12, lineHeight: 1.5 }}>
            <div>Sandbox <code>run_command</code>: <strong>{quotaHudSnapshot.sandboxStatus.mode}</strong> ({quotaHudSnapshot.sandboxStatus.reason || "ok"})</div>
            <div>Magazyn limitów: <strong>{quotaHudSnapshot.storageKind}</strong> · Gotowych dostawców: <strong>{quotaHudSnapshot.readyCount}</strong></div>
          </div>
        </section>
      )}
      <div className="fmf-focus-bar">
        <div style={{ display: "flex", flex: "1 1 260px", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            aria-label="Katalog repozytorium"
            value={repoPath}
            onChange={(e) => onChangeRepoPath(e.target.value)}
            placeholder="Ścieżka repozytorium…"
            style={{ width: "100%", maxWidth: 520, minWidth: 220, minHeight: 36, fontSize: 13, padding: "0 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-primary)", color: "var(--smw-text-primary)" }}
          />
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="fmf-btn" onClick={onToggleModelGuide} data-testid="forge-toggle-model-guide-btn">
            {showModelGuide ? "Ukryj przewodnik modeli" : `📚 Modele: który do czego (${modelCatalog.length})`}
          </button>
          <button type="button" className="fmf-btn" onClick={onToggleGuardrails} data-testid="forge-toggle-guardrails-btn">
            {showGuardrails ? "Ukryj prompty ochronne" : `🛡 Prompty ochronne (${activeGuardRulesCount})`}
          </button>
          <button type="button" className="fmf-btn" onClick={() => onSetActiveSection("providers")} data-testid="forge-open-ollama-btn">
            🦙 Własne Ollama ({(ollamaState?.installedModels.length || 0) + (ollamaState?.customModels.length || 0)})
          </button>
          <button type="button" className="fmf-btn" onClick={() => onSetActiveSection("providers")} data-testid="forge-open-apikey-vault-btn">
            🔑 Dodaj darmowy klucz API
          </button>
          <button type="button" className="fmf-btn" onClick={onToggleAccounts} data-testid="forge-toggle-accounts-btn">
            {showAccounts ? "Ukryj konta" : `Pokaż konta (${accountsConnectedCount}/${accounts.length || 10})`}
          </button>
        </div>
      </div>

      {showGuardrails && (
        <section className="fmf-section-card" aria-label="Stałe Prompty Ochronne" data-testid="forge-guardrails-panel">
          <div className="fmf-section-head">
            <div>
              <div className="fmf-section-kicker">OCHRONA REPOZYTORIUM · WSTRZYKIWANE DO KAŻDEGO SILNIKA</div>
              <div className="fmf-section-title">Stałe Prompty Ochronne i Polityka Prywatności</div>
            </div>
            <select
              aria-label="Polityka prywatności repozytorium"
              value={guardrails?.repoPrivacyPolicy || "eea_safe_free"}
              onChange={(e) => onSaveGuardrails({ repoPrivacyPolicy: e.target.value as RepoPrivacyPolicy })}
              style={{ minHeight: 34, fontSize: 13, padding: "0 10px", borderRadius: 6 }}
            >
              <option value="eea_safe_free">EOG Safe Free (domyślny)</option>
              <option value="public_sandbox">Public Sandbox (pełna darmowa pula)</option>
              <option value="private_client_repo">Private Client Repo (tylko Ollama)</option>
            </select>
          </div>
          <div className="fmf-guardrail-list">
            {(guardrails?.rules || []).map((rule) => (
              <label key={rule.id} className="fmf-guardrail-item">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={savingGuards}
                  onChange={() => {
                    const next = (guardrails?.rules || [])
                      .map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                      .filter((r) => r.enabled)
                      .map((r) => r.id);
                    onSaveGuardrails({ enabledRuleIds: next });
                  }}
                />
                <span>
                  <strong style={{ display: "block", fontSize: 13 }}>{rule.label}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{rule.description}</span>
                </span>
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="fmf-section-card" aria-label="Status kont i autoryzacji" data-testid="forge-accounts-bar">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">KONTA I POŁĄCZENIA</div>
            <div className="fmf-section-title">
              Matrix autoryzacji ({accountsConnectedCount}/{accounts.length || 13} kont · {harnessesReadyCount}/{harnesses.length || 7} silników CLI)
            </div>
          </div>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 34, fontSize: 12 }}
            onClick={onToggleAccounts}
          >
            {showAccounts ? "Zwiń kafelki kont" : "Rozwiń kafelki kont"}
          </button>
        </div>
        {showAccounts && (
          accounts.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Kliknij <strong>„Sprawdź konta”</strong>, aby zweryfikować sesje OAuth i klucze z RAM serwera Forge (:3220).
            </p>
          ) : (
            <div className="fmf-accounts-grid">
              {accounts.map((acc) => {
                const badgeCls = acc.connected ? "is-ok" : acc.status === "billing_quarantine" ? "is-warn" : "is-cyan";
                return (
                  <div key={acc.id} className={`fmf-account-card${acc.connected ? " is-connected" : acc.status === "billing_quarantine" ? " is-quarantine" : ""}`}>
                    <div className="fmf-account-head">
                      <span>{acc.label}</span>
                      <span className={`fmf-badge ${badgeCls}`}>{acc.costBadge}</span>
                    </div>
                    <div className="fmf-account-sub">{acc.detail}</div>
                    {acc.canLoginInteractive && acc.loginHarnessId && !acc.connected && (
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 44, fontSize: 12 }}
                        disabled={loggingInId === acc.loginHarnessId}
                        onClick={() => onLoginHarness(acc.loginHarnessId!)}
                        data-testid={`forge-login-${acc.loginHarnessId}`}
                      >
                        {loggingInId === acc.loginHarnessId ? "Otwieram terminal…" : "🔑 Zaloguj OAuth"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        )}
      </section>

      <section className="fmf-section-card fmf-router-card" aria-label="Auto-Router Złożoności Modeli" data-testid="forge-auto-router-bar">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">INTELIGENTNY DOBÓR MODELU · FREE 0,00 PLN ⇄ APEX FRONTIER</div>
            <div className="fmf-section-title">
              {apexRouterEnabled
                ? "👑 Sovereign Apex Omni-Router: RADA FLAGOWCÓW"
                : (autoRouterEnabled ? "🧭 Auto-Router Złożoności: AKTYWNY (0,00 PLN)" : "🎯 Tryb ręcznego wyboru silnika")}
            </div>
            <p className="fmf-section-lead">
              {apexRouterEnabled
                ? "4-mózgowa kaskada: Architekt Strategiczny → Chirurg Kodu (Worktree) → Kontr-Recenzent innej rodziny → Weryfikacja lub Turniej 2 Worktree."
                : "Ocenia trudność opisu (0–100) i dobiera najlepszy silnik. Przełącz na Apex Omni-Router, aby uruchomić Radę Flagowców (Ultra + Codex + opcjonalnie Paid Cloud)."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`fmf-btn${apexRouterEnabled ? " fmf-btn-apex" : ""}`}
              onClick={() => {
                onSetApexRouterEnabled((v) => {
                  const next = !v;
                  if (next) onSetPreferZeroCostRouter(() => false);
                  return next;
                });
              }}
              data-testid="forge-apex-paid-router-toggle"
            >
              {apexRouterEnabled ? "👑 Apex Paid / Ultra: WŁ." : "👑 Przełącz na Płatny / Apex Router"}
            </button>
            <button
              type="button"
              className={`fmf-btn${autoRouterEnabled ? " is-active-router" : ""}`}
              onClick={() => onSetAutoRouterEnabled((v) => !v)}
              data-testid="forge-auto-router-toggle"
            >
              {autoRouterEnabled ? "🧭 Auto-Router: WŁ." : "🧭 Wróć do Auto-Routera"}
            </button>
            <button
              type="button"
              className={`fmf-btn${preferZeroCostRouter ? " is-active-free" : ""}`}
              onClick={() => {
                onSetPreferZeroCostRouter((v) => {
                  const next = !v;
                  if (next) onSetApexRouterEnabled(() => false);
                  return next;
                });
              }}
              data-testid="forge-zero-cost-router-toggle"
            >
              {preferZeroCostRouter ? "💸 Tylko 0,00 PLN: WŁ." : "💸 Tryb 0,00 PLN (WYŁ.)"}
            </button>
          </div>
        </div>

        {apexRouterEnabled && (
          <div className="fmf-apex-panel" data-testid="forge-apex-cascade-panel">
            <div className="fmf-apex-modes">
              <button
                type="button"
                className={`fmf-btn${apexMode === "ultra_codex" ? " fmf-btn-primary" : ""}`}
                onClick={() => onChangeApexMode("ultra_codex")}
              >
                👑 Pakiet Ultra + Codex (0 PLN dopłat)
              </button>
              <button
                type="button"
                className={`fmf-btn${apexMode === "paid_cloud" ? " fmf-btn-apex" : ""}`}
                onClick={() => onChangeApexMode("paid_cloud")}
              >
                💎 Pełny Paid Cloud + Ultra (limit sesji)
              </button>
              <button
                type="button"
                className={`fmf-btn${apexMode === "competitive_dual" ? " fmf-btn-primary" : ""}`}
                onClick={() => onChangeApexMode("competitive_dual")}
              >
                ⚔ Turniej 2 Worktree (wybiera najlepszy PASS)
              </button>
              {apexMode === "paid_cloud" && (
                <label className="fmf-apex-cap ots-tabular">
                  Bezpiecznik sesji:
                  <select
                    aria-label="Maksymalny budżet sesji płatnego routera USD"
                    value={apexBudgetUsd}
                    onChange={(e) => onChangeApexBudgetUsd(Number(e.target.value) || 2)}
                  >
                    <option value={1}>$1.00</option>
                    <option value={2}>$2.00</option>
                    <option value={5}>$5.00</option>
                    <option value={10}>$10.00</option>
                  </select>
                </label>
              )}
            </div>
            <div className="fmf-apex-stages">
              {(apexPreview?.stages || [
                { step: 1, rolePl: "Architekt Strategiczny", model: "Claude Opus 5.5 / Gemini Orchestrator", whyPl: "Plan wieloplikowy i ochrona kontraktów." },
                { step: 2, rolePl: "Chirurg Kodu", model: "Claude Sonnet 5.5 / Gemini 4 Hydrogen", whyPl: "Precyzyjna edycja w izolowanym Git Worktree." },
                { step: 3, rolePl: "Kontr-Recenzent", model: "OpenAI Codex Review / Cohere Command-A", whyPl: "Niezależna recenzja innej rodziny modeli." },
                { step: 4, rolePl: "Weryfikator / Turniej", model: apexMode === "competitive_dual" ? "2 × równoległe Worktree" : "ES2019 + ESLint + Vitest + Commit", whyPl: "Wygrywa wyłącznie 100% zielonych testów." },
              ]).map((st) => (
                <div key={st.step} className="fmf-apex-stage">
                  <div className="fmf-status-label">ETAP {st.step} · {st.rolePl}</div>
                  <strong style={{ fontSize: 12.5 }}>{st.model}</strong>
                  <span className="muted" style={{ fontSize: 11.5 }}>{st.whyPl}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="fmf-route-box" data-testid="forge-route-recommendation">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span className="fmf-badge is-cyan">
              Trudność: {liveRoute.difficulty.labelPl} ({liveRoute.difficulty.score}/100)
            </span>
            <span className="fmf-badge is-warn">Typ: {liveRoute.intent.labelPl}</span>
            <span className={`fmf-badge ${liveRoute.recommended.zeroCostStrict ? "is-ok" : "is-cyan"}`}>
              {liveRoute.recommended.costBadge}
            </span>
            <span className="fmf-badge is-ok">{liveRoute.recommended.speedLabelPl}</span>
          </div>
          <div style={{ fontSize: 14, color: "var(--smw-text-primary)", fontWeight: 700 }}>
            Dobrany model: <span>{liveRoute.recommended.title}</span>
          </div>
          <div className="fmf-account-sub">
            <strong>Dlaczego:</strong> {liveRoute.recommended.reasonPl}
          </div>
        </div>
      </section>

      {showModelGuide && (
        <section className="fmf-section-card" aria-label="Przewodnik wyboru modeli Forge" data-testid="forge-model-guide-panel">
          <div className="fmf-section-head">
            <div>
              <div className="fmf-section-kicker">PORADNIK INŻYNIERSKI · KTÓRY MODEL DO CZEGO</div>
              <div className="fmf-section-title">Katalog {modelCatalog.length} profili modeli</div>
            </div>
            <div className="fmf-focus-tabs">
              {[
                { id: "all", label: "Wszystkie" },
                { id: "free", label: "0,00 PLN Free" },
                { id: "ultra", label: "Ultra & Sub" },
                { id: "fast", label: "⚡ Szybkie" },
                { id: "deep", label: "🧠 Architektura" },
                { id: "review", label: "🔍 Review" },
              ].map((fTab) => (
                <button
                  key={fTab.id}
                  type="button"
                  className={`fmf-focus-tab${modelGuideFilter === fTab.id ? " is-active" : ""}`}
                  onClick={() => onChangeModelGuideFilter(fTab.id as typeof modelGuideFilter)}
                >
                  {fTab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="fmf-model-guide-grid">
            {filteredModelCatalog.map((item) => {
              const isCurrent = !autoRouterEnabled
                && selectedEngine === item.engine
                && (!item.agyModel || agyModel === item.agyModel);
              return (
                <article
                  key={item.id}
                  className={`fmf-model-card${item.zeroCostStrict ? " is-free" : " is-ultra"}${isCurrent ? " is-selected" : ""}`}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{item.shortLabel}</strong>
                    <span className={`fmf-badge ${item.zeroCostStrict ? "is-ok" : "is-warn"}`}>{item.costBadge}</span>
                  </div>
                  <div className="fmf-account-sub">{item.speedLabelPl} · {item.providerLabel}</div>
                  <div className="fmf-model-desc"><span className="fmf-model-tag-ok">Do czego najlepszy:</span> {item.bestForPl}</div>
                  <div className="fmf-model-desc"><span className="fmf-model-tag-warn">Kiedy unikać:</span> {item.avoidWhenPl}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 4 }}>
                    <span className="fmf-proto-tag">{item.engine}</span>
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 44, padding: "4px 10px", fontSize: 12 }}
                      onClick={() => onPickCatalogModel(item)}
                      data-testid={`forge-pick-model-${item.id}`}
                    >
                      {isCurrent ? "✓ Wybrany" : "Wybierz ten model"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="fmf-section-card" aria-label="Silniki kodowania" data-testid="forge-engines-grid">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">KROK 1 · WYBIERZ SILNIK KODOWANIA</div>
            <div className="fmf-section-title">9 zintegrowanych trybów (darmowe, Ultra i CLI)</div>
            <p className="fmf-section-lead">
              Kliknij kartę, aby przełączyć się na ręczny wybór silnika. Do codziennej darmowej pracy najlepiej sprawdza się Free Autopilot, a do trudnej architektury — Antigravity lub Claude Opus 5.5 (Ultra).
            </p>
          </div>
          <span className="fmf-badge is-cyan">
            AKTYWNY: {ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine}
          </span>
        </div>
        <div className="fmf-engines-grid">
          {ENGINE_CARDS.map((card) => {
            const liveInfo = harnesses.find((h) => h.id === card.id);
            const badgeText = card.id === "forge_free_mesh"
              ? (readyCount > 0 ? `GOTOWY · ${readyCount}` : "AUTO 0 PLN")
              : card.id === "arena"
                ? "DO 3 SILNIKÓW"
                : liveInfo ? liveInfo.statusLabel : card.cost;
            const badgeCls = card.id === "forge_free_mesh" || card.id === "arena" || liveInfo?.status === "ready"
              ? "fmf-badge is-ok"
              : liveInfo?.status === "needs_login" ? "fmf-badge is-warn" : "fmf-badge is-cyan";
            return (
              <button
                key={card.id}
                type="button"
                className={`fmf-engine-card${card.ultra ? " is-ultra" : ""}${selectedEngine === card.id ? " is-selected" : ""}`}
                onClick={() => {
                  onSetAutoRouterEnabled(false);
                  onSelectEngine(card.id);
                  onChangeEngineMode(card.defaultMode);
                  if (card.id === "claude_ultra") onChangeAgyModel("claude-opus-5-5-high");
                  if (card.id === "antigravity" && agyModel.indexOf("claude-") === 0) onChangeAgyModel("gemini-4-neon-high");
                  onSetInspectorMode("agent");
                }}
                data-testid={`forge-engine-${card.id}`}
              >
                <div className="fmf-engine-top">
                  <span className="fmf-engine-name">{card.icon} {card.name}</span>
                  <span className="fmf-proto-tag">{card.proto}</span>
                </div>
                <span className="fmf-engine-desc">{card.desc}</span>
                <div className="fmf-engine-meta">
                  <span>{liveInfo?.version || card.cost}</span>
                  <span className={badgeCls}>{badgeText}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
        <div className="ots-zone-head">
          <label htmlFor="forge-goal-input" className="ots-zone-kicker">
            KROK 2 · OPISZ ZADANIE ({autoRouterEnabled ? `Auto: ${liveRoute.recommended.shortLabel}` : (ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine)})
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {(selectedEngine === "antigravity" || selectedEngine === "claude_ultra") && (
              <select
                aria-label="Wybierz model Google AI Ultra"
                value={agyModel}
                onChange={(e) => onChangeAgyModel(e.target.value)}
                style={{ minHeight: 34, fontSize: 13, padding: "0 8px", borderRadius: 6 }}
              >
                <option value="gemini-4-neon-high">Gemini 4 Neon (High)</option>
                <option value="gemini-4-hydrogen-high">Gemini 4 Hydrogen (High)</option>
                <option value="gemini-pro-orchestrator-neon">Orchestrator (Neon)</option>
                <option value="claude-opus-5-5-high">Claude Opus 5.5 (High)</option>
                <option value="claude-sonnet-5-5-high">Claude Sonnet 5.5 (High)</option>
              </select>
            )}
            {selectedEngine !== "forge_free_mesh" && selectedEngine !== "arena" && (
              <select
                aria-label="Tryb wykonania silnika CLI"
                value={engineMode}
                onChange={(e) => onChangeEngineMode(e.target.value as ForgeHarnessMode)}
                style={{ minHeight: 34, fontSize: 13, padding: "0 8px", borderRadius: 6 }}
              >
                <option value="read_only">Tylko odczyt / Analiza</option>
                <option value="plan">Plan architektury</option>
                <option value="write">Edycja kodu (worktree)</option>
                {selectedEngine === "codex" && <option value="review">Codex Code Review</option>}
              </select>
            )}
            <span className="ots-pill is-emerald ots-tabular">0,00 PLN DEFAULT</span>
            <button
              type="button"
              className={`fmf-btn${fullAutonomy ? " is-active-autonomy" : ""}`}
              style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
              onClick={onToggleFullAutonomy}
              data-testid="forge-full-autonomy-toggle"
              title="Pełna autonomia narzędzi jak Antigravity (nadal chroni limit 0,00 PLN i sekrety)"
            >
              {fullAutonomy ? "⚡ Pełna Autonomia: WŁ." : "🛡 Pełna Autonomia: WYŁ."}
            </button>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <textarea
            id="forge-goal-input"
            className="ta forge-goal-ta"
            style={{ flex: "1 1 340px", minHeight: 64, fontSize: 14, background: "var(--smw-bg-root)", color: "var(--smw-text-primary)", border: "1px solid var(--smw-border-strong)", borderRadius: 8, padding: 10 }}
            value={goal}
            onChange={(e) => onChangeGoal(e.target.value)}
            placeholder="Co mam zbudować, naprawić, przejrzeć lub porównać w repozytorium?"
            disabled={launching || harnessRunning}
          />
          <button
            type="button"
            className="fmf-btn fmf-btn-primary"
            style={{ minHeight: 46, padding: "10px 18px", fontSize: 14 }}
            disabled={!connected || launching || harnessRunning || (!goal.trim() && !(selectedEngine === "codex" && engineMode === "review"))}
            onClick={onLaunch}
          >
            <Play size={15} aria-hidden="true" />{" "}
            <span>
              {launching || harnessRunning
                ? "Pracuję…"
                : autoRouterEnabled
                  ? `Uruchom (Auto: ${liveRoute.recommended.shortLabel})`
                  : selectedEngine === "forge_free_mesh"
                    ? "Uruchom Autopilot"
                    : selectedEngine === "arena"
                      ? "Uruchom Arenę"
                      : `Uruchom ${ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name.split(" ")[0] || "Silnik"}`}
            </span>
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 46, padding: "10px 14px", fontSize: 13.5 }}
            disabled={!connected || enqueuingBg || !goal.trim()}
            onClick={onEnqueueBackground}
            data-testid="forge-enqueue-bg-btn"
          >
            {enqueuingBg ? "Dodaję…" : "🔄 Wyślij w tle (Worktree)"}
          </button>
        </div>
        <div className="fmf-presets-row">
          {FREE_CREATION_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="fmf-preset-chip"
              onClick={() => {
                onSetAutoRouterEnabled(false);
                onSelectEngine(preset.engine);
                onChangeEngineMode(preset.mode);
                onChangeGoal(preset.prompt);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {!activeRun && (
          <div className="chips" style={{ flexWrap: "wrap" }}>
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className="chip" onClick={() => onChangeGoal(ex)}>
                {ex}
              </button>
            ))}
          </div>
        )}
      </div>

      <section className="fmf-section-card" aria-label="Autonomiczna kolejka 24/7" data-testid="forge-nonstop-panel">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">
              AUTONOMICZNA PRACA 24/7 · 0,00 PLN · EPOKA #{nonstopStatus?.epoch ?? 1}
            </div>
            <div className="fmf-section-title">
              Wielodniowa kolejka ulepszania JARVIS-a ({nonstopStatus?.counts?.completed ?? 0}/{nonstopStatus?.counts?.total ?? 240})
            </div>
            <p className="fmf-section-lead">
              Cykl pracy: izolowane Git Worktree → weryfikacja ES2019, ESLint i Vitest → atomowy commit Git (bez <code>git push</code>). Gdy darmowe limity się skończą, zapisuje checkpoint i sam wznawia po resecie 429.
            </p>
          </div>
          <span className={`fmf-badge ${!(nonstopStatus?.config?.enabled ?? false) ? "is-warn" : nonstopStatus?.queueState === "WAITING_FOR_FREE_QUOTA" ? "is-warn" : nonstopStatus?.queueState === "RUNNING" ? "is-ok" : "is-cyan"}`}>
            {!nonstopStatus
              ? "ŁADOWANIE STANU…"
              : !nonstopStatus.config?.enabled
                ? "WYŁĄCZONO — LIMITY DLA CIEBIE"
                : nonstopStatus.queueState === "WAITING_FOR_FREE_QUOTA"
                  ? `CZEKA NA LIMIT (${nonstopStatus.nextQuotaResumeAt ? new Date(nonstopStatus.nextQuotaResumeAt).toLocaleTimeString("pl-PL") : "auto"})`
                  : nonstopStatus.queueState === "RUNNING"
                    ? "PRACUJE W WORKTREE"
                    : nonstopStatus.queueState === "YIELDING_TO_USER"
                      ? "USTĘPUJE TWOJEJ MISJI"
                      : "GOTOWA (AUTO-WZNAWIANIE)"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={`fmf-btn${nonstopStatus?.config?.enabled ? " fmf-btn-primary" : ""}`}
            style={{ minHeight: 44, fontSize: 12.5 }}
            disabled={nonstopBusy}
            onClick={() => onToggleNonstopQueue(!(nonstopStatus?.config?.enabled ?? false))}
            data-testid="forge-nonstop-autonomy-toggle"
          >
            {nonstopStatus?.config?.enabled
              ? "🟢 Autonomiczna praca 24/7: WŁ. (Wyłącz, by zachować limity free)"
              : "⏸ Autonomiczna praca 24/7: WYŁ. (Kliknij, by wznowić)"}
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 44, fontSize: 12.5 }}
            disabled={nonstopBusy}
            onClick={() => onToggleNonstopAutoApply(!(nonstopStatus?.config?.autoApplyVerified ?? true))}
            data-testid="forge-nonstop-autoapply-toggle"
          >
            {nonstopStatus?.config?.autoApplyVerified !== false
              ? "✅ Auto-wdrażaj zweryfikowane: WŁ."
              : "🛡 Auto-wdrażaj zweryfikowane: WYŁ."}
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 44, fontSize: 12.5 }}
            disabled={nonstopBusy}
            onClick={() => onToggleNonstopAutoCommit(!(nonstopStatus?.config?.autoCommitVerified ?? true))}
            data-testid="forge-nonstop-autocommit-toggle"
          >
            {nonstopStatus?.config?.autoCommitVerified !== false
              ? "💾 Auto-commit Git: WŁ."
              : "⏸ Auto-commit Git: WYŁ."}
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 44, fontSize: 12.5 }}
            disabled={nonstopBusy || nonstopStatus?.queueState === "RUNNING"}
            onClick={onTriggerNonstopTick}
            data-testid="forge-nonstop-tick-btn"
          >
            ▶ Uruchom 1 krok teraz
          </button>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 44, fontSize: 12.5 }}
            onClick={onToggleNonstopFormOpen}
            data-testid="forge-nonstop-add-toggle"
          >
            {nonstopFormOpen ? "Zamknij formularz" : "➕ Dodaj własny prompt"}
          </button>
          {(nonstopStatus?.counts?.skippedSafe || 0) > 0 && (
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 44, fontSize: 12.5 }}
              disabled={nonstopBusy}
              onClick={onResetSkippedNonstop}
              data-testid="forge-nonstop-reset-skipped-btn"
            >
              🔄 Przywróć pominięte ({nonstopStatus?.counts?.skippedSafe || 0})
            </button>
          )}
        </div>
        <div className="fmf-nonstop-progress" role="progressbar" aria-valuenow={nonstopStatus?.counts?.completed ?? 0} aria-valuemin={0} aria-valuemax={nonstopStatus?.counts?.total ?? 120} aria-label="Postęp kolejki 24/7">
          <div
            className="fmf-nonstop-progress-fill"
            style={{
              width: `${Math.min(100, Math.round(((nonstopStatus?.counts?.completed ?? 0) / Math.max(1, nonstopStatus?.counts?.total ?? 120)) * 100))}%`,
            }}
          />
        </div>
        <div className="fmf-nonstop-stats-row ots-tabular">
          <span className="fmf-nonstop-stat">✅ Ukończone: {nonstopStatus?.counts?.completed ?? 0}</span>
          <span className="fmf-nonstop-stat">⏳ W kolejce: {nonstopStatus?.counts?.pending ?? 0}</span>
          <span className="fmf-nonstop-stat">📦 Do zastosowania: {nonstopStatus?.counts?.readyToApply ?? 0}</span>
          <span className="fmf-nonstop-stat">🛡 Pominięte: {nonstopStatus?.counts?.skippedSafe ?? 0}</span>
          {nonstopStatus?.lastCommitSha && (
            <span className="fmf-nonstop-stat">💾 Ostatni commit: <code>{nonstopStatus.lastCommitSha}</code></span>
          )}
        </div>
        {(nonstopStatus?.recentTasks || []).length > 0 && (
          <div style={{ display: "grid", gap: 3, marginTop: 2 }}>
            <div className="fmf-account-sub" style={{ fontWeight: 600 }}>Ostatnio przetworzone:</div>
            {(nonstopStatus?.recentTasks || []).slice(0, 4).map((t) => (
              <div key={t.id} className="fmf-account-sub ots-tabular">
                • <strong>{t.status}</strong> — {t.title}
                {t.lastCommitSha ? <span className="muted"> · commit: <code>{t.lastCommitSha}</code></span> : null}
                {t.lastModel ? <span className="muted"> · model: <code>{t.lastModel}</code></span> : null}
              </div>
            ))}
          </div>
        )}
        {nonstopStatus?.lastSummary && (
          <div className="fmf-account-sub ots-tabular" style={{ marginTop: 4 }}>
            {nonstopStatus.lastSummary}
            {" · "}W kolejce: {nonstopStatus.counts?.pending ?? 0}
            {" · "}Aktywne darmowe API: {nonstopStatus.quotaStatus?.readyProviders?.length ? nonstopStatus.quotaStatus.readyProviders.join(", ") : "odnawianie limitu"}
          </div>
        )}
        {nonstopFormOpen && (
          <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
            <input
              type="text"
              value={nonstopTitle}
              onChange={(e) => onChangeNonstopTitle(e.target.value)}
              placeholder="Krótki tytuł zadania (np. Popraw test walidatora)"
              aria-label="Tytuł własnego zadania w kolejce 24/7"
              style={{ minHeight: 44, padding: "0 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-root)", color: "var(--smw-text-primary)" }}
            />
            <textarea
              value={nonstopPrompt}
              onChange={(e) => onChangeNonstopPrompt(e.target.value)}
              placeholder="Opisz dokładny cel i plik docelowy (darmowe modele 0,00 PLN)…"
              aria-label="Treść promptu w kolejce 24/7"
              rows={3}
              style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-root)", color: "var(--smw-text-primary)", resize: "vertical" }}
            />
            <div>
              <button
                type="button"
                className="fmf-btn fmf-btn-primary"
                style={{ minHeight: 44, fontSize: 12.5 }}
                disabled={nonstopBusy || !nonstopTitle.trim() || !nonstopPrompt.trim()}
                onClick={onAddNonstopCustomTask}
              >
                Dodaj na początek kolejki 24/7
              </button>
            </div>
          </div>
        )}
        {(nonstopStatus?.upcomingTasks || []).length > 0 && (
          <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
            <div className="fmf-account-sub" style={{ fontWeight: 600 }}>Najbliższe w kolejce (0,00 PLN):</div>
            {(nonstopStatus?.upcomingTasks || []).slice(0, 3).map((t) => (
              <div key={t.id} className="fmf-account-sub ots-tabular">
                • <strong>#{t.order}</strong> {t.title} <span className="muted">({t.categoryLabelPl})</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="fmf-section-card" aria-label="Pozostałe limity darmowych API i czas resetu" data-testid="forge-quota-reset-panel">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">TELEMETRIA LIMITÓW NA ŻYWO · 0,00 PLN</div>
            <div className="fmf-section-title">⏱ Pozostałe limity darmowych API i czas resetu</div>
            <p className="fmf-section-lead">
              Pokazuje rzeczywisty stan każdej puli darmowej, pozostałe zapytania (gdy API zwraca nagłówki HTTP), licznik wywołań w sesji oraz dokładny czas resetu limitu 429.
            </p>
          </div>
          <span className="fmf-badge is-ok ots-tabular">
            Gotowe pule: {nonstopStatus?.quotaStatus?.readyProviders?.length ?? 0}
          </span>
        </div>
        <div className="fmf-quota-grid">
          {(nonstopStatus?.quotaTelemetry || []).map((q) => {
            const badgeCls = q.status === "ready" ? "is-ok" : q.status === "cooldown" ? "is-warn" : q.status === "not_configured" ? "is-cyan" : "is-danger";
            const resetTimeLabel = q.resetAtIso ? new Date(q.resetAtIso).toLocaleTimeString("pl-PL") : null;
            const statusText = q.status === "ready"
              ? "🟢 GOTOWY"
              : q.status === "cooldown"
                ? `⏳ COOLDOWN ${q.cooldownRemainingSec}s`
                : q.status === "billing_quarantine"
                  ? "402 BRAK ŚRODKÓW"
                  : q.status === "auth_error"
                    ? "BŁĄD KLUCZA"
                    : "NIEPODŁĄCZONY";
            return (
              <div key={q.id} className={`fmf-quota-card${q.status === "ready" ? " is-ready" : q.status === "cooldown" ? " is-cooldown" : ""}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13 }}>{q.label}{q.keyPoolSize > 1 ? ` (×${q.keyPoolSize})` : ""}</strong>
                  <span className={`fmf-badge ${badgeCls} ots-tabular`}>{statusText}</span>
                </div>
                <div className="fmf-account-sub ots-tabular">
                  {q.cloudflareNeurons
                    ? `Pozostało: ${q.cloudflareNeurons.remaining}/${q.cloudflareNeurons.limit} Neurons`
                    : q.remainingRequests !== null
                      ? `Pozostało: ${q.remainingRequests}${q.limitRequests !== null ? `/${q.limitRequests}` : ""} zapytań`
                      : `Sesja: ${q.sessionCalls} wywołań · błędy 429: ${q.sessionRateLimits}`}
                </div>
                <div className="fmf-account-sub ots-tabular">
                  {resetTimeLabel && q.status === "cooldown"
                    ? `Reset limitu o ${resetTimeLabel} (${q.isDailyLimit ? "dobowy" : "chwilowy"})`
                    : q.resetWindowLabelPl}
                </div>
              </div>
            );
          })}
          {(!nonstopStatus?.quotaTelemetry || nonstopStatus.quotaTelemetry.length === 0) && (
            <div className="fmf-account-sub">Dane telemetrii limitów pojawią się po połączeniu z serwerem Forge (:3220).</div>
          )}
        </div>
      </section>

      <section className="fmf-section-card" aria-label="Model Nadzorujący i Pamięć Kognitywna" data-testid="forge-supervisor-memory-panel">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">OBSERVER / CRITIC · GRAF PAMIĘCI KOGNITYWNEJ · 0,00 PLN</div>
            <div className="fmf-section-title">
              🧠 Model Nadzorujący i ucząca się pamięć faktów
            </div>
            <p className="fmf-section-lead">
              Co 3 ukończone zadania (lub po 2 pominięciach) Nadzorca (<code>Nemotron-3 Ultra 550B / Command-A</code>) ocenia spójność zmian, łączy fakty w graf wiedzy (<code>FORGE_COGNITIVE_MEMORY.md</code>) i sam dopisuje znalezione niedoskonałości do kolejki 24/7.
            </p>
          </div>
          <button
            type="button"
            className="fmf-btn"
            style={{ minHeight: 44, fontSize: 12.5 }}
            disabled={supervisorBusy || !connected}
            onClick={onRunSupervisorReview}
            data-testid="forge-run-supervisor-btn"
          >
            {supervisorBusy ? "Analizuję zmiany…" : "🔍 Audyt Nadzorcy teraz"}
          </button>
        </div>
        <div className="fmf-nonstop-stats-row ots-tabular">
          <span className="fmf-nonstop-stat">📘 Lekcje FAIL→PASS: {nonstopStatus?.cognitiveStats?.lessonsCount ?? 0}</span>
          <span className="fmf-nonstop-stat">🕸 Połączone fakty: {nonstopStatus?.cognitiveStats?.factsCount ?? 0}</span>
          <span className="fmf-nonstop-stat">📄 Profile plików: {nonstopStatus?.cognitiveStats?.fileProfilesCount ?? 0}</span>
          <span className="fmf-nonstop-stat">🔍 Wnioski Nadzorcy: {nonstopStatus?.cognitiveStats?.insightsCount ?? 0}</span>
        </div>
        {nonstopStatus?.lastSupervisorReport && (
          <div className="fmf-route-box" style={{ marginTop: 4 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span className="fmf-badge is-ok ots-tabular">
                Spójność: {nonstopStatus.lastSupervisorReport.coherenceScore ?? "—"}/100
              </span>
              <span className="fmf-badge is-cyan">
                {nonstopStatus.lastSupervisorReport.reviewerModel || "critic"}
              </span>
              <span className="fmf-badge is-warn ots-tabular">
                +{(nonstopStatus.lastSupervisorReport.factsAdded ?? 0)} faktów · +{(nonstopStatus.lastSupervisorReport.queuedTasks?.length ?? 0)} zadań
              </span>
            </div>
            <div className="fmf-account-sub">{nonstopStatus.lastSupervisorReport.verdictPl}</div>
          </div>
        )}
      </section>

      <section className="fmf-section-card" aria-label="Kolejka Pracy w Tle" data-testid="forge-daemon-panel">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">DEMON TŁA · IZOLOWANE GIT WORKTREE + AUTO-FAILOVER</div>
            <div className="fmf-section-title">Kolejka zadań w tle ({daemonJobs.length})</div>
          </div>
          <span className={`fmf-badge ${daemonReadyCount > 0 ? "is-ok" : "is-cyan"}`}>
            {daemonRunningCount} PRACUJE · {daemonReadyCount} GOTOWE
          </span>
        </div>
        {daemonJobs.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Brak zadań w tle. Kliknij <strong>„Wyślij w tle (Worktree)”</strong> — modele popracują w bezpiecznej kopii repozytorium.
          </p>
        ) : (
          <div className="fmf-daemon-list">
            {daemonJobs.slice(0, 6).map((job) => {
              const bCls = job.status === "READY_TO_APPLY" || job.status === "APPLIED"
                ? "fmf-badge is-ok"
                : job.status === "QUARANTINED_SAFE" || job.status === "FAILED"
                  ? "fmf-badge is-danger" : "fmf-badge is-warn";
              return (
                <div key={job.id} className="fmf-daemon-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{job.goal}</strong>
                    <span className={bCls}>{DAEMON_STATUS_PL[job.status] || job.status}</span>
                  </div>
                  <div className="fmf-account-sub">
                    Silnik: <code>{job.activeEngine || job.requestedEngine}</code>
                    {job.failoverUsed ? " · ⇄ auto-failover" : ""}
                    {job.changedFiles.length > 0 ? ` · plików: ${job.changedFiles.length}` : ""}
                  </div>
                  {job.error && <div style={{ fontSize: 12.5, color: "#f5aaaa" }}>⚠ {job.error}</div>}
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {job.diff && (
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 44, fontSize: 12 }}
                        onClick={() => onViewDaemonDiff(job)}
                      >
                        Podgląd Diff
                      </button>
                    )}
                    {job.status === "READY_TO_APPLY" && (
                      <button
                        type="button"
                        className="fmf-btn fmf-btn-primary"
                        style={{ minHeight: 44, fontSize: 12 }}
                        onClick={() => onRequestApplyDaemonJob(job.id)}
                      >
                        ✅ Zastosuj do repozytorium
                      </button>
                    )}
                    {(job.status === "READY_TO_APPLY" || job.status === "QUARANTINED_SAFE") && (
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 44, fontSize: 12 }}
                        onClick={() => onDaemonDiscard(job.id)}
                      >
                        🗑 Odrzuć
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {notice && <p className="notice" role="status">ℹ {notice}</p>}

      {activeRun && (
        <div className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
          {needsUserDecision && activeRun.pendingDecision && (
            <div className="forge-card forge-decision-card" role="alert" data-testid="autopilot-decision-card">
              <div className="forge-row-between">
                <div className="forge-kicker" style={{ color: "#e0a64b" }}>⚠ WYMAGANA DECYZJA UŻYTKOWNIKA</div>
                <span className="fmf-badge is-warn">{activeRun.pendingDecision.kind}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 14.5, marginTop: 4 }}>{activeRun.pendingDecision.title}</div>
              <div style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 4 }}>{activeRun.pendingDecision.reason}</div>
              <div className="forge-actions-row">
                {activeRun.status === "waiting_approval" && activeRun.pendingDecision.kind !== "budget_escalation" && (
                  <button type="button" className="fmf-btn fmf-btn-primary" disabled={deciding} onClick={() => onDecision("approve")}>
                    {deciding ? "⏳ Przetwarzam…" : "✅ Zatwierdź i wykonaj"}
                  </button>
                )}
                {activeRun.status === "waiting_approval" && (
                  <button type="button" className="fmf-btn" disabled={deciding} onClick={() => onDecision("reject")}>
                    🛑 Odrzuć operację
                  </button>
                )}
                {!activeBusy && (activeRun.status === "blocked" || activeRun.status === "paused") && (
                  <button type="button" className="fmf-btn fmf-btn-primary" onClick={onResume}>
                    ▶ Wznów z checkpointu
                  </button>
                )}
                {!activeBusy && activeRun.modifiedFiles.length > 0 && (
                  <button type="button" className="fmf-btn" onClick={() => onRequestRollback(activeRun)}>
                    ↩ Cofnij zmiany
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="forge-row-between">
            <div>
              <div className="ots-zone-kicker">AKTYWNA MISJA</div>
              {(() => {
                const md = formatForgeMissionDisplay(activeRun.goal);
                return (
                  <>
                    <div className="forge-goal-title">{md.titlePl}</div>
                    {md.hasTechnicalPrompt && (
                      <details style={{ marginTop: 4 }}>
                        <summary style={{ cursor: "pointer", fontSize: 11.5, opacity: 0.78 }}>
                          Pokaż instrukcję techniczną dla modelu
                        </summary>
                        <pre style={{ whiteSpace: "pre-wrap", fontSize: 11, maxHeight: 180, overflowY: "auto", marginTop: 6, opacity: 0.85 }}>
                          {md.technicalPrompt}
                        </pre>
                      </details>
                    )}
                  </>
                );
              })()}
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              {activeBusy && (
                <>
                  <button type="button" className="ows-tool-btn" onClick={onPause}><Pause size={13} /> Pauza</button>
                  <button type="button" className="ows-tool-btn" onClick={onCancel}><Square size={13} /> Przerwij</button>
                </>
              )}
              {!activeBusy && (activeRun.status === "paused" || activeRun.status === "blocked") && (
                <button type="button" className="ows-tool-btn is-on" onClick={onResume}><Play size={13} /> Wznów</button>
              )}
              {!activeBusy && (
                <button
                  type="button"
                  className="ows-tool-btn"
                  onClick={onDismissActiveRun}
                  data-testid="forge-dismiss-run-btn"
                  title="Zamknij kartę tej misji na ekranie głównym (historia pozostaje w zakładce Misje)"
                >
                  ✕ Zamknij kartę misji
                </button>
              )}
              <span className={normalizeMissionStatus(activeRun.status).badgeClass}>
                {normalizeMissionStatus(activeRun.status).code}
              </span>
            </div>
          </div>
          <div className="forge-progress-wrap" aria-label="Postęp zadania">
            <div className="forge-progress-bar" style={{ width: `${Math.max(4, activeRun.progressPct)}%` }} />
          </div>
          {activeRun.finalResult && (
            <div className={`forge-subcard ${activeRun.status === "completed" ? "forge-ok" : "forge-warn"}`} data-testid="autopilot-verdict-card">
              <div className="forge-row-between">
                <span className="ots-zone-kicker">WYNIK KOŃCOWY</span>
                {verdictLabel && <span className={normalizeMissionStatus(activeRun.status).badgeClass}>{verdictLabel}</span>}
              </div>
              <div style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 4 }}>{activeRun.finalResult}</div>
              {attemptsList.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={onToggleShowAttempts}>
                    {showAttempts ? "Ukryj próby" : `Historia prób (${attemptsList.length})`}
                  </button>
                  {showAttempts && (
                    <div className="forge-list" style={{ marginTop: 6 }}>
                      {attemptsList.map((att) => (
                        <div key={`${att.attempt}-${att.at}`} className="forge-list-item ots-tabular">
                          <span>{att.ok ? "✅" : "❌"} Próba #{att.attempt} · {att.strategy} · {att.provider}/{att.model}</span>
                          <span className="muted">{att.testsPassed}/{att.testsTotal}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="ows-step-bar">
            <button type="button" className={`ows-step-pill${centerTab === "diff" ? " is-active" : ""}`} onClick={() => onChangeCenterTab("diff")}>
              Edytor Diff ({activeRun.modifiedFiles.length})
            </button>
            <button type="button" className={`ows-step-pill${centerTab === "plan" ? " is-active" : ""}`} onClick={() => onChangeCenterTab("plan")}>
              Etapy planu ({activeRun.plan.length})
            </button>
            <button type="button" className={`ows-step-pill${centerTab === "memory" ? " is-active" : ""}`} onClick={() => onChangeCenterTab("memory")}>
              Pamięć i Lekcje ({memory?.lessons.length || 0})
            </button>
          </div>
          {centerTab === "plan" && activeRun.plan.length > 0 && (
            <div className="forge-list">
              {activeRun.plan.map((s) => (
                <div key={s.id} className="forge-list-item">
                  <span>{STEP_ICON[s.status] || "○"} <b>{s.id}.</b> {s.title}</span>
                  <span className="muted">{s.role}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="fmf-quick-jump-bar" aria-label="Szybkie przejścia do sekcji Forge">
        <span className="fmf-section-kicker" style={{ marginRight: 6 }}>SZYBKIE PRZEJŚCIA:</span>
        <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => onSetActiveSection("review")}>
          🔍 Code Review & Diff ({(activeRun?.modifiedFiles.length || 0) + daemonReadyCount})
        </button>
        <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => onSetActiveSection("evidence")}>
          📋 Dowody & Ślady ({tracesCount + (activeRun?.testResults.length || 0)})
        </button>
        <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => onSetActiveSection("evolution")}>
          🧬 Ewolucja ({evolutionCount})
        </button>
        <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => onSetActiveSection("providers")}>
          🦙 Własne Modele Ollama
        </button>
      </div>
    </>
  );
}
