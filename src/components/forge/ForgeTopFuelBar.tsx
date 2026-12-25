// === JARVIS FORGE — Staly Gorny Pasek Paliwa i Trybow (prosty polski jezyk) ===
// 100% ES2019 safe (Chrome 79 / S9).

import { Fuel, Lock, Moon, Shield, Sun } from "lucide-react";
import type {
  ForgeInfinityMode,
  ForgeQuotaHudSnapshot,
  ForgeQuotaReliability,
  ForgeUiVerbosity,
} from "../../lib/forgeQuotaClient";
import { formatLiveCountdownPl } from "./useForgeQuotaHud";
import type { ForgeThemeMode } from "./useForgeViewPrefs";

const MODE_OPTIONS: Array<{ id: ForgeInfinityMode; label: string; title: string }> = [
  { id: "FREE_LOCK", label: "Za darmo (0 zł)", title: "Wylacznie lokalne i zweryfikowane darmowe modele (OpenRouter tylko :free)" },
  { id: "LOCAL_ONLY", label: "Tylko mój komputer", title: "0 bajtow na zewnatrz — tylko lokalna Ollama / LAN" },
  { id: "SUBSCRIPTION", label: "Moje abonamenty", title: "Oficjalne integracje posiadanych abonamentow CLI/OAuth + lokalna Ollama" },
  { id: "HYBRID", label: "Darmowe + płatny zapas", title: "Darmowe jako baza + eskalacja do platnych tylko w zatwierdzonym budzecie" },
];

const VERBOSITY_OPTIONS: Array<{ id: ForgeUiVerbosity; label: string; title: string }> = [
  { id: "basic", label: "Prosty", title: "Zero szumu: 4 proste zakladki, karty zmian Przed -> Po i cofanie 1-klik (Alt+1)" },
  { id: "advanced", label: "Szczegółowy", title: "Pelny widok inzynierski: diff, testy, subagenty i kolejka (Alt+2)" },
  { id: "diagnostic", label: "Techniczny", title: "Surowe naglowki limitow, sandbox bwrap i slady JSONL (Alt+3)" },
];

function reliabilityBadgeClass(rel: ForgeQuotaReliability): string {
  if (rel === "POTWIERDZONA") return "is-ok";
  if (rel === "SZACOWANA") return "is-cyan";
  return "is-warn";
}

function certaintyLabelPl(rel: ForgeQuotaReliability): string {
  if (rel === "POTWIERDZONA") return "Pewne (z serwera)";
  if (rel === "SZACOWANA") return "Szacowane";
  return "Brak danych";
}

function formatFuelSummary(hud: ForgeQuotaHudSnapshot | null): { text: string; reliability: ForgeQuotaReliability } {
  const pf = hud ? hud.primaryFuel : null;
  if (!pf) {
    return { text: "Brak danych", reliability: "NIEZNANA" };
  }
  if (pf.providerId === "ollama" && pf.status === "ready") {
    return { text: "Bez limitu", reliability: "POTWIERDZONA" };
  }
  if (pf.remainingPct === null || pf.remainingPct === undefined) {
    return {
      text: `Brak danych · sesja: ${pf.sessionCalls || 0}`,
      reliability: pf.reliability || "NIEZNANA",
    };
  }
  return {
    text: `${pf.remainingPct}% · ${certaintyLabelPl(pf.reliability)}`,
    reliability: pf.reliability,
  };
}

export default function ForgeTopFuelBar({
  hud,
  nowMs,
  busyMode,
  drawerOpen,
  verbosity,
  themeMode,
  calmBanner,
  onChangeMode,
  onToggleDrawer,
  onChangeVerbosity,
  onToggleTheme,
}: {
  hud: ForgeQuotaHudSnapshot | null;
  nowMs: number;
  busyMode: boolean;
  drawerOpen: boolean;
  verbosity: ForgeUiVerbosity;
  themeMode: ForgeThemeMode;
  calmBanner?: string;
  onChangeMode: (mode: ForgeInfinityMode) => void;
  onToggleDrawer: () => void;
  onChangeVerbosity: (v: ForgeUiVerbosity) => void;
  onToggleTheme: () => void;
}) {
  const activeMode: ForgeInfinityMode = hud ? hud.infinityMode : "FREE_LOCK";
  const fuel = formatFuelSummary(hud);
  const pf = hud ? hud.primaryFuel : null;
  const resetIso = pf && pf.daily ? pf.daily.resetAtIso : null;
  const liveCountdown = pf && pf.cooldownRemainingSec > 0
    ? `Odpoczywa (${pf.cooldownRemainingSec} s)`
    : (resetIso ? `Odnowienie za ${formatLiveCountdownPl(resetIso, nowMs)}` : (pf && pf.warsawReset ? `Odnowienie za ${pf.warsawReset.countdownPl}` : "Bez odnowienia"));
  const warsawClock = pf && pf.warsawReset ? pf.warsawReset.warsawClockPl : "—";
  const momentaryLabel = pf && pf.momentary ? pf.momentary.labelPl : "Brak danych";
  const costPln = hud ? hud.sessionCostPln.toFixed(2).split(".").join(",") : "0,00";
  const privacyShort = hud && hud.privacyPolicy === "private_client_repo" ? "100% prywatne" : "Bezpieczne (bez haseł)";
  const sandboxShort = hud && hud.sandboxStatus && hud.sandboxStatus.supported ? "Izolacja OS" : "Tylko polityka";

  return (
    <div className="omega-fuel-shell" data-testid="forge-top-fuel-bar">
      <div className="omega-fuel-bar" role="region" aria-label="Gorny pasek trybow i limitow Forge">
        <div className="omega-mode-group" role="group" aria-label="Tryb korzystania z modeli">
          <Lock size={13} aria-hidden="true" />
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={busyMode}
              title={opt.title}
              aria-pressed={activeMode === opt.id}
              className={`omega-pill-btn${activeMode === opt.id ? " is-active" : ""}`}
              onClick={() => onChangeMode(opt.id)}
              data-testid={`omega-mode-${opt.id}`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="omega-fuel-stats">
          <span className="omega-stat" title="Aktywny model i glowny wskaznik limitu">
            <Fuel size={13} aria-hidden="true" />
            <strong className="omega-model-name">{hud ? hud.activeModel : "Łączenie…"}</strong>
            <span className={`fmf-badge ${reliabilityBadgeClass(fuel.reliability)}`} data-testid="omega-primary-fuel-badge">
              {fuel.text}
            </span>
          </span>

          <span className="omega-stat ots-tabular" title="Limit chwilowy">
            <span className="omega-stat-k">Chwilowy:</span> {momentaryLabel}
          </span>

          <span className="omega-stat ots-tabular" title="Odnowienie w strefie czasu polskiego">
            {liveCountdown}
            {warsawClock && warsawClock !== "—" ? ` (o ${warsawClock})` : ""}
          </span>

          <span className="omega-stat ots-tabular" data-testid="omega-session-cost">
            Wydano: {costPln} zł
          </span>

          <span className="omega-stat" title={`Prywatnosc: ${privacyShort} · Komendy: ${sandboxShort}`}>
            <Shield size={12} aria-hidden="true" />
            <span>{privacyShort} · {sandboxShort}</span>
          </span>
        </div>

        <div className="omega-bar-actions">
          <div className="omega-mode-group" role="group" aria-label="Poziom szczegolowosci widoku">
            {VERBOSITY_OPTIONS.map((v) => (
              <button
                key={v.id}
                type="button"
                title={v.title}
                aria-pressed={verbosity === v.id}
                className={`omega-pill-btn${verbosity === v.id ? " is-active" : ""}`}
                onClick={() => onChangeVerbosity(v.id)}
                data-testid={`omega-verbosity-${v.id}`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="omega-pill-btn"
            title={themeMode === "dark" ? "Przelacz na jasny motyw" : "Przelacz na ciemny motyw"}
            aria-label="Przelacz motyw jasny lub ciemny"
            onClick={onToggleTheme}
            data-testid="omega-theme-toggle"
          >
            {themeMode === "dark" ? <Sun size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className={`omega-pill-btn is-drawer-btn${drawerOpen ? " is-active" : ""}`}
            aria-expanded={drawerOpen}
            onClick={onToggleDrawer}
            data-testid="omega-quota-drawer-toggle"
          >
            Limity
          </button>
        </div>
      </div>

      {calmBanner && (
        <div className="omega-calm-banner" role="status" data-testid="omega-calm-failover-banner">
          {calmBanner}
        </div>
      )}
    </div>
  );
}
