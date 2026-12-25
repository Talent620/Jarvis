// === JARVIS FORGE — Rozwijany 1-klikiem Kokpit Limitow i Estymator Pre-Flight ===
// 100% ES2019 safe.

import { Pin, Power, RefreshCw, X } from "lucide-react";
import type {
  ForgePreFlightEstimate,
  ForgeProviderQuotaCard,
  ForgeQuotaHudSnapshot,
  ForgeUiVerbosity,
} from "../../lib/forgeQuotaClient";

function cardStateLabel(p: ForgeProviderQuotaCard): { text: string; cls: string } {
  if (!p.enabled) return { text: "WYŁĄCZONY", cls: "is-warn" };
  if (p.id === "ollama" && p.status === "ready") return { text: "LOKALNY ∞", cls: "is-ok" };
  if (p.cooldownRemainingSec > 0) return { text: `COOLDOWN ${p.cooldownRemainingSec}s`, cls: "is-warn" };
  if (p.remainingPct === 0) return { text: "WYCZERPANY", cls: "is-danger" };
  if (p.status === "ready") return { text: "GOTOWY", cls: "is-ok" };
  if (p.status === "billing_quarantine") return { text: "BLOKADA 402", cls: "is-danger" };
  if (p.status === "auth_error") return { text: "BŁĄD KLUCZA", cls: "is-danger" };
  return { text: "BRAK KLUCZA", cls: "is-cyan" };
}

function reliabilityBadgeCls(rel: string): string {
  if (rel === "POTWIERDZONA") return "is-ok";
  if (rel === "SZACOWANA") return "is-cyan";
  return "is-warn";
}

function barPct(val: number | null, limit: number | null): number | null {
  if (val === null || limit === null || limit <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((val / limit) * 100)));
}

export default function ForgeQuotaDrawer({
  open,
  hud,
  goal,
  preflight,
  verbosity,
  onClose,
  onRefresh,
  onToggleProvider,
  onRunPreflight,
}: {
  open: boolean;
  hud: ForgeQuotaHudSnapshot | null;
  goal: string;
  preflight: ForgePreFlightEstimate | null;
  verbosity: ForgeUiVerbosity;
  onClose: () => void;
  onRefresh: () => void;
  onToggleProvider: (providerId: string, patch: { enabled?: boolean; pinned?: boolean }) => void;
  onRunPreflight: (goal: string) => void;
}) {
  if (!open) return null;
  const providers = hud ? hud.providers : [];

  return (
    <section
      className="omega-quota-drawer"
      aria-label="Kokpit limitow dostawcow AI"
      data-testid="omega-quota-drawer"
    >
      <div className="omega-drawer-head">
        <div>
          <div className="fmf-section-kicker">
            NEURAL FUEL QUOTA ENGINE · {hud ? hud.storageKind : "sqlite"} · {hud ? hud.modeLabelPl : "FREE LOCK"}
          </div>
          <div className="fmf-section-title">
            Limity dostawców ({providers.length} aktywnych w polityce · {hud ? hud.readyCount : 0} gotowych)
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="omega-pill-btn"
            style={{ minHeight: 36 }}
            onClick={() => onRunPreflight(goal)}
            data-testid="omega-run-preflight-btn"
          >
            Estymuj Pre-Flight
          </button>
          <button
            type="button"
            className="omega-pill-btn"
            style={{ minHeight: 36 }}
            onClick={onRefresh}
            aria-label="Odswiez limity"
          >
            <RefreshCw size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="omega-pill-btn"
            style={{ minHeight: 36 }}
            onClick={onClose}
            aria-label="Zamknij kokpit limitow"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {preflight && (
        <div className="omega-preflight-box" data-testid="omega-preflight-result">
          <strong>Pre-Flight:</strong> {preflight.verdictPl} (~{preflight.estimatedInputTokens} tok IN / ~{preflight.estimatedOutputTokens} tok OUT)
        </div>
      )}

      <div className="omega-quota-grid">
        {providers.map((p) => {
          const st = cardStateLabel(p);
          const rpmPct = p.momentary ? barPct(p.momentary.rpmRemaining, p.momentary.rpmLimit) : null;
          const dailyPct = p.daily && p.daily.neuronsLimit
            ? barPct(p.daily.neuronsLimit - (p.daily.neuronsUsed || 0), p.daily.neuronsLimit)
            : (p.daily ? barPct(p.daily.rpdRemaining, p.daily.rpdLimit) : null);

          return (
            <div key={p.id} className="omega-quota-card" data-testid={`omega-provider-card-${p.id}`}>
              <div className="omega-quota-card-head">
                <strong style={{ fontSize: 12.5 }}>{p.label}</strong>
                <span className={`fmf-badge ${st.cls}`}>{st.text}</span>
              </div>

              <div className="omega-quota-meta">
                <span className={`fmf-badge ${reliabilityBadgeCls(p.reliability)}`}>
                  {p.reliability}
                </span>
                <span className="ots-tabular" style={{ fontSize: 11, opacity: 0.85 }}>
                  {p.remainingPct === null
                    ? `Brak danych · sesja: ${p.sessionCalls}`
                    : `${p.reliability === "SZACOWANA" ? "~" : ""}${p.remainingPct}% pozostalo`}
                </span>
              </div>

              <div className="omega-meter-row">
                <span className="omega-meter-label">Chwilowy (RPM/TPM): {p.momentary ? p.momentary.labelPl : "Brak danych"}</span>
                {rpmPct !== null && (
                  <div className="omega-meter-track">
                    <div className="omega-meter-fill" style={{ width: `${rpmPct}%` }} />
                  </div>
                )}
              </div>

              <div className="omega-meter-row">
                <span className="omega-meter-label">
                  Dobowy: {p.cloudflareNeurons
                    ? `${p.cloudflareNeurons.used}/${p.cloudflareNeurons.limit} Neurons`
                    : (p.daily && p.daily.rpdLimit !== null && p.daily.rpdRemaining !== null
                      ? `${p.daily.rpdRemaining}/${p.daily.rpdLimit} RPD`
                      : (p.id === "ollama" ? "Bez limitu" : "Brak danych"))}
                </span>
                {dailyPct !== null && (
                  <div className="omega-meter-track">
                    <div className="omega-meter-fill is-daily" style={{ width: `${dailyPct}%` }} />
                  </div>
                )}
              </div>

              <div className="omega-quota-foot">
                <span>{p.resetWindowLabelPl}</span>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className={`omega-icon-btn${p.pinned ? " is-active" : ""}`}
                    title={p.pinned ? "Odepnij dostawce" : "Przypnij jako glowny"}
                    onClick={() => onToggleProvider(p.id, { pinned: !p.pinned })}
                  >
                    <Pin size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`omega-icon-btn${!p.enabled ? " is-danger" : ""}`}
                    title={p.enabled ? "Wylacz dostawce" : "Wlacz dostawce"}
                    onClick={() => onToggleProvider(p.id, { enabled: !p.enabled })}
                  >
                    <Power size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {verbosity === "diagnostic" && p.rawHeaders && (
                <pre className="omega-raw-headers" data-testid={`omega-raw-headers-${p.id}`}>
                  {JSON.stringify(p.rawHeaders, null, 2)}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
