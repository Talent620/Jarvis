/**
 * JARVIS OMNI-OWNER v3.2 — Stały Pasek Pulsu Systemu (Zero-Cost & Telemetry Ribbon).
 * Wyświetla blokadę 0.00 PLN, aktywny model i privacyTier, mikro-wykres dostępnego limitu
 * z linią rezerwy 35%, RTT IPC (ms), stan Worktree, przełącznik gęstości / Zen Stage
 * oraz żywy przycisk `Probe Free API`. 100% ES2019 safe.
 */
import { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, Maximize2, Minimize2, ShieldCheck, Zap } from "lucide-react";
import { MAX_AUTONOMOUS_SPEND } from "../../lib/omni/freeApiNetwork";
import {
  getLastIpcRttMs,
  omniInvoke,
  subscribeIpcTelemetry,
  toggleTacticalDensity,
  toggleZenStage,
  useTacticalLayoutState,
  type ProbeFreeProvidersResult,
  type QuotaLedgerRow,
} from "../../lib/omni/omniClient";

interface ForgeStatusSummary {
  worktreesBase?: string;
  tracesCount?: number;
  backlogCount?: number;
}

export interface ZeroCostTelemetryRibbonProps {
  compact?: boolean;
  onProbeCompleted?: (res: ProbeFreeProvidersResult) => void;
}

export default function ZeroCostTelemetryRibbon({
  compact = false,
  onProbeCompleted,
}: ZeroCostTelemetryRibbonProps) {
  const layout = useTacticalLayoutState();
  const [rows, setRows] = useState<QuotaLedgerRow[]>([]);
  const [forgeStatus, setForgeStatus] = useState<ForgeStatusSummary | null>(null);
  const [ipcRttMs, setIpcRttMs] = useState<number>(() => getLastIpcRttMs());
  const [probing, setProbing] = useState(false);
  const [probeSummary, setProbeSummary] = useState<string>("");

  const loadTelemetry = useCallback(async () => {
    const [qRes, fRes] = await Promise.all([
      omniInvoke<QuotaLedgerRow[]>("quota.snapshot"),
      omniInvoke<ForgeStatusSummary>("forge.status"),
    ]);
    if (qRes.ok && Array.isArray(qRes.result)) {
      setRows(qRes.result);
    }
    if (fRes.ok && fRes.result) {
      setForgeStatus(fRes.result);
    }
    setIpcRttMs(Math.max(qRes.rttMs, fRes.rttMs));
  }, []);

  useEffect(() => {
    void loadTelemetry();
    const unsub = subscribeIpcTelemetry((ms) => setIpcRttMs(ms));
    return unsub;
  }, [loadTelemetry]);

  const handleProbeFreeApi = async () => {
    if (probing) return;
    setProbing(true);
    setProbeSummary("");
    try {
      const res = await omniInvoke<ProbeFreeProvidersResult>("quota.probeFreeProviders", {});
      if (res.ok && res.result) {
        const verified = (res.result.results || []).filter((r) => r.status === "ACTIVE_VERIFIED").length;
        const total = (res.result.results || []).length;
        setProbeSummary(`Probe: ${verified}/${total} ACTIVE_VERIFIED (${res.rttMs} ms)`);
        if (onProbeCompleted) onProbeCompleted(res.result);
        await loadTelemetry();
      } else {
        setProbeSummary(res.error || "Brak mostu Omni lub timeout Probe.");
      }
    } finally {
      setProbing(false);
    }
  };

  // Wybierz główny aktywny model free do prezentacji w pasku pulsu.
  const activeRow =
    rows.find((r) => r.status === "ACTIVE_VERIFIED") ||
    rows[0] ||
    null;

  // Wylicz procent dostępnego darmowego budżetu RPD (minimum 0%, maksimum 100%).
  const availablePct = activeRow && activeRow.rpd_limit > 0
    ? Math.max(0, Math.min(100, Math.round(((activeRow.rpd_limit - activeRow.rpd_used) / activeRow.rpd_limit) * 100)))
    : 100;

  const barData = rows.length > 0
    ? rows.slice(0, 6).map((r) => {
        const lim = Math.max(1, r.rpd_limit || 100);
        return Math.max(4, Math.min(100, Math.round(((lim - (r.rpd_used || 0)) / lim) * 100)));
      })
    : [100, 92, 85, 78];

  const verifiedCount = rows.filter((r) => r.status === "ACTIVE_VERIFIED").length;
  const zeroLockText = `${MAX_AUTONOMOUS_SPEND.toFixed(2)} PLN LOCK`;

  return (
    <div
      className={`ots-ribbon${compact ? " is-compact" : ""}`}
      role="region"
      aria-label="Pasek Pulsu Systemu 0.00 PLN"
      data-testid="zero-cost-telemetry-ribbon"
    >
      <div className="ots-ribbon-group">
        <span className="ots-pill is-emerald" data-testid="ots-zero-lock-badge">
          <ShieldCheck size={12} aria-hidden="true" />
          <span className="ots-tabular">{zeroLockText}</span>
        </span>

        <span className="ots-pill is-cyan" title="Aktywny model free oraz klasa prywatności">
          <Cpu size={12} aria-hidden="true" />
          <span>
            {activeRow ? `${activeRow.provider_id}/${activeRow.model_id}` : "ollama/local-free"}
          </span>
          <span className="ots-tabular" style={{ opacity: 0.8 }}>
            · {activeRow ? activeRow.privacy_tier : "LOCAL_ONLY"}
          </span>
        </span>

        <div
          className="ots-mini-chart-wrap"
          title={`Dostępny budżet free: ${availablePct}% (żelazna rezerwa 35% dla właściciela)`}
        >
          <span className="ots-tabular" style={{ fontSize: 10.5, color: "#94a3b8" }}>
            Free {availablePct}%
          </span>
          <svg
            width="64"
            height="18"
            viewBox="0 0 64 18"
            aria-label="Wykres dostępnego limitu 0 zł z linią rezerwy 35%"
          >
            {barData.map((pct, idx) => {
              const h = Math.max(2, Math.round((pct / 100) * 16));
              const fill = pct <= 35 ? "#f59e0b" : "#10b981";
              return (
                <rect
                  key={`b-${idx}`}
                  x={2 + idx * 10}
                  y={17 - h}
                  width="7"
                  height={h}
                  rx="1"
                  fill={fill}
                  opacity="0.9"
                />
              );
            })}
            {/* Pozioma linia żelaznej rezerwy bezpieczeństwa 35% (liczonej od dołu: 17 - 0.35*16 ≈ 11.4) */}
            <line
              x1="0"
              y1="11.4"
              x2="64"
              y2="11.4"
              stroke="#f59e0b"
              strokeWidth="1"
              strokeDasharray="2 2"
              data-testid="ots-reserve-35-line"
            />
          </svg>
          <span className="ots-tabular" style={{ fontSize: 10, color: "#fcd34d" }}>
            R35%
          </span>
        </div>
      </div>

      <div className="ots-ribbon-group">
        <span className="ots-pill ots-tabular" data-testid="ots-ipc-rtt" title="Opóźnienie IPC Omni Bridge">
          <Activity size={12} aria-hidden="true" />
          <span>IPC {ipcRttMs} ms</span>
        </span>

        <span className="ots-pill ots-tabular" title="Ślady Flight Recorder i pozycje backlogu">
          <span>
            Worktree: {forgeStatus ? `${forgeStatus.tracesCount || 0} śladów · ${forgeStatus.backlogCount || 0} /fix` : "gotowe"}
          </span>
        </span>

        {rows.length > 0 && (
          <span className={`ots-pill ots-tabular ${verifiedCount > 0 ? "is-emerald" : "is-amber"}`}>
            {verifiedCount}/{rows.length} free
          </span>
        )}

        {probeSummary && (
          <span className="ots-pill is-cyan ots-tabular" data-testid="ots-probe-summary">
            {probeSummary}
          </span>
        )}

        <button
          type="button"
          className="ots-ribbon-btn"
          onClick={() => void handleProbeFreeApi()}
          disabled={probing}
          data-testid="ots-probe-free-btn"
          title="Ping autoryzacyjny kluczy 0.00 PLN w Sejfie"
        >
          <Zap size={12} aria-hidden="true" />
          <span>{probing ? "Sondowanie…" : "Probe Free API"}</span>
        </button>

        <button
          type="button"
          className={`ots-ribbon-btn${layout.density === "expanded" ? " is-active" : ""}`}
          onClick={() => toggleTacticalDensity()}
          data-testid="ots-density-toggle-btn"
          title="Przełącz gęstość układu (Compact Tactical / Expanded Studio)"
        >
          <span>{layout.density === "compact" ? "Compact Tactical" : "Expanded Studio"}</span>
        </button>

        <button
          type="button"
          className={`ots-ribbon-btn${layout.zenStage ? " is-active" : ""}`}
          onClick={() => toggleZenStage()}
          data-testid="ots-zen-toggle-btn"
          title="Przełącz tryb Zen Stage"
        >
          {layout.zenStage ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}
          <span>Zen Stage</span>
        </button>
      </div>
    </div>
  );
}
