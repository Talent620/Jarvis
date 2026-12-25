// === JARVIS FORGE — Przyklejony pasek stanu FORGE BEACON (wzorzec: jarvis-forge-omega-preview.html) ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero blur.

import type { ForgeBeaconStatus } from "../../lib/forgeQuotaClient";

function formatEtaRangePl(range: { low: number; high: number } | null | undefined): string {
  if (!range) return "Brak danych";
  const fmt = (sec: number): string => {
    if (sec < 60) return `${Math.max(1, Math.round(sec))} s`;
    const m = Math.round(sec / 60);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
  };
  const lo = fmt(range.low);
  const hi = fmt(range.high);
  return lo === hi ? `~${lo}` : `${lo}–${hi}`;
}

function stateDotClass(state: string): string {
  if (state === "working" || state === "done") return "is-green";
  if (state === "waiting_quota" || state === "no_signal") return "is-amber";
  if (state === "stopped_safe" || state === "error") return "is-red";
  return "is-muted";
}

export default function ForgeStatusStrip({ beacon }: { beacon: ForgeBeaconStatus | null }) {
  const st = beacon ? beacon.state : "paused";
  const headline = beacon ? beacon.headlinePl : "ŁĄCZĘ Z FORGE…";
  const doing = beacon ? beacon.doingPl : "Pobieram aktualny stan pracy i kolejkę zadań.";
  const queuePct = beacon ? beacon.progress.queuePct : 0;
  const taskEta = beacon && beacon.eta ? formatEtaRangePl(beacon.eta.taskSec) : "uczę się";
  const queueEta = beacon && beacon.eta ? formatEtaRangePl(beacon.eta.queueSec) : "uczę się";
  const finishAt = beacon && beacon.eta && beacon.eta.finishAtLocal ? beacon.eta.finishAtLocal : "—";
  const sourceText = beacon && beacon.eta
    ? `${beacon.eta.certainty}: ${beacon.eta.basis}.`
    : "Brak danych o tempie — czekam na połączenie z serwerem Forge.";

  return (
    <div
      id="forge-status-strip"
      className={`beacon-strip is-state-${st}`}
      role="status"
      aria-live="polite"
      data-testid="forge-status-strip"
    >
      <div className="beacon-strip__lead">
        <span className={`beacon-dot ${stateDotClass(st)}`} aria-hidden="true" />
        <span className="beacon-strip__headline">{headline}</span>
      </div>

      <div className="beacon-strip__center">
        <div className="beacon-strip__doing">Teraz: {doing}</div>
        <div className="beacon-strip__progress">
          <div className="beacon-track" role="progressbar" aria-valuenow={queuePct} aria-valuemin={0} aria-valuemax={100}>
            <div className="beacon-fill" style={{ width: `${queuePct}%` }} />
          </div>
          <span className="beacon-pct ots-tabular">{queuePct}%</span>
        </div>
      </div>

      <div className="beacon-strip__eta ots-tabular">
        <div>
          <span className="beacon-eta-k">To zadanie</span>
          <strong className="beacon-eta-v">{taskEta}</strong>
        </div>
        <div>
          <span className="beacon-eta-k">Cała kolejka</span>
          <strong className="beacon-eta-v">{queueEta}</strong>
        </div>
        <div>
          <span className="beacon-eta-k">Koniec około</span>
          <strong className="beacon-eta-v">{finishAt}</strong>
        </div>
      </div>

      <div className="beacon-strip__source">{sourceText}</div>
    </div>
  );
}
