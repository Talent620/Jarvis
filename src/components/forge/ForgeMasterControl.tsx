import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CircleDot,
  Clock3,
  FileCode2,
  GitBranch,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Square,
  TestTube2,
} from "lucide-react";
import type { ForgeProviderStatus, ForgeRunState } from "../../lib/forgeClient";
import { PHASE_LABEL } from "./forgeTypes";

export interface ForgeMasterControlProps {
  activeRun: ForgeRunState | null;
  providers: ForgeProviderStatus[];
  branch: string | null;
  onResume: () => void | Promise<void>;
  onPause: () => void | Promise<void>;
  onStop: () => void | Promise<void>;
  onShowDiff: () => void;
  onShowLogs: () => void;
  onShowAgents: () => void;
  onShowTests: () => void;
  onRollback: () => void;
}

const RUNNING_STATUSES = ["queued", "scouting", "planning", "executing", "verifying", "debugging", "reviewing"];

const ROLE_LABELS: Record<string, string> = {
  architect: "Architekt",
  developer: "Programista",
  debugger: "Diagnosta",
  reviewer: "Recenzent",
  verifier: "Tester",
  scout: "Analityk",
};

function statusPresentation(status: string): { label: string; tone: string } {
  if (["scouting", "planning", "queued"].indexOf(status) !== -1) return { label: PHASE_LABEL[status] || status, tone: "sky" };
  if (["executing"].indexOf(status) !== -1) return { label: "PRACA AKTYWNA", tone: "blue" };
  if (["verifying", "reviewing", "debugging"].indexOf(status) !== -1) return { label: PHASE_LABEL[status] || status, tone: "sky" };
  if (status === "completed") return { label: "PASS", tone: "green" };
  if (status === "waiting_approval" || status === "paused") return { label: PHASE_LABEL[status] || status, tone: "amber" };
  if (["failed", "blocked", "cancelled"].indexOf(status) !== -1) return { label: PHASE_LABEL[status] || status, tone: "red" };
  return { label: "UNKNOWN", tone: "muted" };
}

function formatTime(value?: string | null): string {
  if (!value) return "Brak danych";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Brak danych";
  return date.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatElapsed(startedAt?: string, finishedAt?: string | null, now = Date.now()): string {
  const start = startedAt ? new Date(startedAt).getTime() : NaN;
  if (!Number.isFinite(start)) return "Brak danych";
  const end = finishedAt ? new Date(finishedAt).getTime() : now;
  if (!Number.isFinite(end) || end < start) return "Brak danych";
  const seconds = Math.floor((end - start) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min ${remainder} s`;
}

function providerForRun(run: ForgeRunState, providers: ForgeProviderStatus[]): ForgeProviderStatus | null {
  const providerId = String(run.activeExecutor?.provider || "").toLowerCase().split("/")[0];
  if (!providerId) return null;
  return providers.find((provider) => provider.id.toLowerCase() === providerId) || null;
}

function quotaLabel(provider: ForgeProviderStatus | null): string {
  if (!provider) return "Brak telemetry limitu";
  if (provider.status === "billing_quarantine") return "Kwarantanna rozliczeń";
  if (provider.status === "auth_error") return "Wymaga OAuth / autoryzacji";
  if (provider.status === "cooldown") return "Limit osiągnięty · cooldown";
  if (provider.status === "blocked_by_policy" || provider.status === "blocked_by_privacy") return "Zablokowany polityką";
  if (provider.status !== "ready") return provider.statusReason || "Dostawca niedostępny";
  if (provider.rateLimit?.remainingRequests === "0" || provider.rateLimit?.remainingTokens === "0") {
    return "Limit osiągnięty · brak pozostałej puli";
  }
  if (provider.rateLimit?.remainingRequests !== undefined && provider.rateLimit.remainingRequests !== null) {
    return `${provider.rateLimit.remainingRequests} żądań pozostało`;
  }
  if (provider.rateLimit?.remainingTokens !== undefined && provider.rateLimit.remainingTokens !== null) {
    return `${provider.rateLimit.remainingTokens} tokenów pozostało`;
  }
  return "Dostawca gotowy · saldo limitu nieudostępnione";
}

function costLabel(run: ForgeRunState): string {
  const tier = run.activeExecutor?.costTier;
  if (run.costPolicy === "local_only" && tier === "local") return "0,00 PLN · model lokalny";
  if (run.costPolicy === "zero_cost" && (tier === "local" || tier === "free_api")) {
    return `0,00 PLN · tier ${tier}`;
  }
  return "Koszt: brak potwierdzenia";
}

function nextStepFor(run: ForgeRunState): string {
  const plan = Array.isArray(run.plan) ? run.plan : [];
  const pending = plan.find((step) => step.status === "pending");
  if (pending) return pending.title;
  if (run.status === "waiting_approval" && run.pendingDecision?.title) return run.pendingDecision.title;
  if (run.status === "completed") return "Misja zakończona";
  if (run.status === "paused") return "Wznowienie z zapisanego checkpointu";
  const active = plan.find((step) => step.status === "active");
  if (active) return `Kolejny krok nie został zapisany · obecnie: ${active.title}`;
  return "Brak zapisanego następnego kroku";
}

export default function ForgeMasterControl({
  activeRun,
  providers,
  branch,
  onResume,
  onPause,
  onStop,
  onShowDiff,
  onShowLogs,
  onShowAgents,
  onShowTests,
  onRollback,
}: ForgeMasterControlProps) {
  const [now, setNow] = useState(Date.now());
  const run = activeRun;
  const shouldTrackClock = Boolean(run && RUNNING_STATUSES.indexOf(run.status) !== -1);

  useEffect(() => {
    if (!shouldTrackClock) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [shouldTrackClock]);

  const status = run ? statusPresentation(run.status) : { label: "BRAK MISJI", tone: "muted" };
  const progress = run && Number.isFinite(run.progressPct) && run.progressPct >= 0 && run.progressPct <= 100
    ? Math.round(run.progressPct)
    : null;
  const activeProvider = run ? providerForRun(run, providers) : null;
  const actions = run && Array.isArray(run.recentActions) ? run.recentActions.slice(0, 3) : [];
  const plan = run && Array.isArray(run.plan) ? run.plan.slice(0, 4) : [];
  const files = run && Array.isArray(run.modifiedFiles) ? run.modifiedFiles.slice(0, 4) : [];
  const testResults = run && Array.isArray(run.testResults) ? run.testResults : [];
  const isAgentWorking = Boolean(run && ["scouting", "planning", "executing", "verifying", "debugging", "reviewing"].indexOf(run.status) !== -1);
  const canPause = Boolean(run && RUNNING_STATUSES.indexOf(run.status) !== -1);
  const hasResumeOption = Boolean(run?.pendingDecision?.required && run.pendingDecision.options?.indexOf("resume") !== -1);
  const canResume = Boolean(run && (
    (run.status === "paused" && (!run.pendingDecision?.required || hasResumeOption)) ||
    (run.status === "blocked" && hasResumeOption)
  ));
  const canStop = Boolean(run && RUNNING_STATUSES.indexOf(run.status) !== -1);
  const canRollback = Boolean(run && files.length > 0 && !run.rolledBackAt);
  const providersUsed = run && Array.isArray(run.providersUsed) ? run.providersUsed : [];

  return (
    <section className="forge-blue-control" aria-label="JARVIS Forge — Master Control" data-testid="forge-master-control">
      <header className="forge-blue-control__head">
        <div className="forge-blue-control__brand">
          <span className="forge-blue-control__eyebrow">JARVIS FORGE</span>
          <h2>MASTER CONTROL</h2>
          <p>Stan misji i sterowanie wykonaniem</p>
        </div>
        <div className="forge-blue-control__live">
          <span className={`forge-blue-control__status is-${status.tone}`}>
            <CircleDot size={13} aria-hidden="true" />
            {status.label}
          </span>
          {run && <code title={run.id}>{run.id}</code>}
        </div>
      </header>

      <div className="forge-blue-control__mission">
        <div className="forge-blue-control__mission-copy">
          <span className="forge-blue-control__label">NAZWA MISJI</span>
          <strong>{run ? run.goal : "Brak zapisanej misji Forge"}</strong>
          <span className="forge-blue-control__doing">
            <Activity size={14} aria-hidden="true" />
            {run?.recentActions?.[0]?.text || (run ? (PHASE_LABEL[run.status] || run.status) : "Połącz z backendem Forge, aby odczytać stan.")}
          </span>
          {run?.pendingDecision?.required && (
            <div className="forge-blue-control__decision" role="alert">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                <b>{run.pendingDecision.title}</b> {run.pendingDecision.reason}
                {run.status === "paused" && run.pendingDecision.kind === "time_limit" && run.pendingDecision.options?.indexOf("resume") !== -1
                  ? " Możesz wznowić zapisany checkpoint."
                  : ""}
                {run.status === "blocked" && run.pendingDecision.options?.indexOf("resume") !== -1
                  ? " Możesz wznowić po rozwiązaniu blokady."
                  : ""}
              </span>
            </div>
          )}
        </div>
        <div className="forge-blue-control__progress" aria-label="Postęp misji">
          <div className="forge-blue-control__progress-head">
            <span className="forge-blue-control__label">POSTĘP Z BACKENDU</span>
            <strong>{progress === null ? "UNKNOWN" : `${progress}%`}</strong>
          </div>
          <div className="forge-blue-control__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress === null ? undefined : progress}>
            {progress !== null && <span style={{ width: `${progress}%` }} />}
          </div>
          <div className="forge-blue-control__stage">
            <span>{run ? (PHASE_LABEL[run.status] || run.phase || run.status) : "Brak aktywnego etapu"}</span>
            <span>{run ? `${run.iteration}/${run.maxIterations} iteracji` : "—"}</span>
          </div>
        </div>
      </div>

      <div className="forge-blue-control__metrics">
        <div className="forge-blue-control__metric">
          <span className="forge-blue-control__label"><Bot size={13} aria-hidden="true" /> AKTYWNY AGENT</span>
          <strong>{isAgentWorking && run?.activeRole ? (ROLE_LABELS[run.activeRole] || run.activeRole) : "Brak aktywnego agenta"}</strong>
          <small>{run?.activeExecutor ? `${isAgentWorking ? "Teraz" : "Ostatni"}: ${run.activeExecutor.provider} · ${run.activeExecutor.model}` : "Model i provider nieustalone"}</small>
        </div>
        <div className="forge-blue-control__metric">
          <span className="forge-blue-control__label"><ShieldCheck size={13} aria-hidden="true" /> STATUS LIMITU</span>
          <strong title={activeProvider?.statusReason || undefined}>{quotaLabel(activeProvider)}</strong>
          <small>{run ? costLabel(run) : "Koszt: brak danych"}</small>
        </div>
        <div className="forge-blue-control__metric">
          <span className="forge-blue-control__label"><Clock3 size={13} aria-hidden="true" /> CZAS PRACY</span>
          <strong>{run ? formatElapsed(run.startedAt, run.finishedAt, now) : "Brak danych"}</strong>
          <small>Ostatnia aktywność: {run ? formatTime(run.updatedAt) : "Brak danych"}</small>
        </div>
        <div className="forge-blue-control__metric">
          <span className="forge-blue-control__label"><GitBranch size={13} aria-hidden="true" /> GIT I WORKTREE</span>
          <strong>{branch || "Gałąź: UNKNOWN"}</strong>
          <small title={run?.worktreePath || run?.repoRoot || undefined}>{run?.worktreePath || run?.repoRoot || "Worktree: brak danych"}</small>
        </div>
      </div>

      <div className="forge-blue-control__lower">
        <div className="forge-blue-control__section">
          <div className="forge-blue-control__section-head"><ListChecks size={15} aria-hidden="true" /><span>NASTĘPNY KROK</span></div>
          <p>{run ? nextStepFor(run) : "Brak kroku z checkpointu"}</p>
          <div className="forge-blue-control__step-list">
            {plan.map((step) => (
              <div key={step.id} className={`forge-blue-control__step is-${step.status}`}>
                <span>{step.status === "done" ? "✓" : step.status === "active" ? "●" : "○"}</span>
                <span>{step.title}</span>
              </div>
            ))}
            {plan.length === 0 && <span className="forge-blue-control__empty">Brak kroków zapisanych w backendzie.</span>}
          </div>
        </div>

        <div className="forge-blue-control__section">
          <div className="forge-blue-control__section-head"><FileCode2 size={15} aria-hidden="true" /><span>PLIKI MISJI</span><b>{run?.modifiedFiles?.length || 0}</b></div>
          <div className="forge-blue-control__file-list">
            {files.map((file) => (
              <div key={file.path} title={file.path}>
                <span>{file.action}</span><code>{file.path}</code>
              </div>
            ))}
            {files.length === 0 && <span className="forge-blue-control__empty">Brak zmienionych plików w stanie misji.</span>}
          </div>
          {providersUsed.length > 1 && (
            <div className="forge-blue-control__route" title={providersUsed.join(" → ")}>
              Failover: {providersUsed.join(" → ")}
            </div>
          )}
        </div>

        <div className="forge-blue-control__section forge-blue-control__events">
          <div className="forge-blue-control__section-head"><ScrollText size={15} aria-hidden="true" /><span>OSTATNIE ZDARZENIA</span></div>
          {actions.map((action, index) => (
            <div className="forge-blue-control__event" key={`${action.at}-${action.role}-${index}`}>
              <time>{formatTime(action.at)}</time>
              <span>{action.text}</span>
            </div>
          ))}
          {actions.length === 0 && <span className="forge-blue-control__empty">Brak zdarzeń w pamięci misji.</span>}
        </div>
      </div>

      <div className="forge-blue-control__actions" role="group" aria-label="Sterowanie misją Forge">
        <button type="button" className="is-primary" disabled={!canResume} onClick={() => void onResume()}><Play size={15} aria-hidden="true" />WZNÓW MISJĘ</button>
        <button type="button" disabled={!canPause} onClick={() => void onPause()}><Pause size={15} aria-hidden="true" />WSTRZYMAJ</button>
        <button type="button" className="is-danger" disabled={!canStop} onClick={() => void onStop()}><Square size={14} aria-hidden="true" />ZATRZYMAJ</button>
        <button type="button" disabled={!run || !run.modifiedFiles?.length} onClick={onShowDiff}><FileCode2 size={15} aria-hidden="true" />PODGLĄD DIFF</button>
        <button type="button" disabled={!run || !run.recentActions?.length} onClick={onShowLogs}><ScrollText size={15} aria-hidden="true" />LOGI</button>
        <button type="button" onClick={onShowAgents}><Bot size={15} aria-hidden="true" />AGENTY</button>
        <button type="button" disabled={!run || testResults.length === 0} onClick={onShowTests}><TestTube2 size={15} aria-hidden="true" />TESTY {testResults.length > 0 ? `(${testResults.length})` : ""}</button>
        <button type="button" className="is-warning" disabled={!canRollback} onClick={onRollback}><RotateCcw size={15} aria-hidden="true" />ROLLBACK</button>
      </div>
      <div className="forge-blue-control__foot">
        <span><ShieldCheck size={13} aria-hidden="true" /> Stan i postęp pochodzą z zapisanej misji Forge.</span>
        <span><Clock3 size={13} aria-hidden="true" /> Próby testów: {testResults.filter((test) => test.ok).length}/{testResults.length}</span>
      </div>
    </section>
  );
}
