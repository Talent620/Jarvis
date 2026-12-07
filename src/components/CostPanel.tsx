import { useEffect, useMemo, useState } from "react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { toast } from "../lib/toast";
import { store } from "../lib/store";
import { primaryKey } from "../lib/keys";
import { fetchOpenRouterCredits, isLowBalance, type Credits } from "../lib/openrouterBalance";
import {
  loadUsage,
  within,
  totals,
  breakdown,
  forecastMonthlyUsd,
  budgetStatus,
  clearUsage,
  parsePricingOverrides,
  type Totals,
} from "../lib/usageTelemetry";
import { getRouteLog } from "../lib/modelRouter";
import {
  clearColabTelemetry,
  getColabBudgetConfig,
  getColabUsageSummary,
  pushLiveColabLimits,
  setActualColabBalance,
  setColabBudgetConfig,
  subscribeColabTelemetry,
} from "../lib/colabTelemetry";
import {
  checkActiveColabHealth,
  disconnectColab,
  getColabBaseUrl,
  isColabConfigured,
  shortModelLabel,
  shutdownColabServerNow,
} from "../lib/colabConnect";
import { buildPersonalTrainingDatasetJsonl, COLAB_TRAINER_NOTEBOOK_URL } from "../lib/modelHub";

const DAY = 86_400_000;
const usd = (n: number) => (n >= 0.005 ? `$${n.toFixed(2)}` : n > 0 ? "<$0.01" : "$0.00");
const num = (n: number) => n.toLocaleString("pl-PL");
const ACCOUNT_SLOTS = ["Konto 1", "Konto 2", "Konto 3", "Konto 4", "Konto 5"];

// Ekran „Koszty AI i Statystyki Colab GPU": telemetria zużycia CU w Google Colab z limitami
// użytkownika + koszty chmurowe (dziś/7/30 dni), prognoza i budżet. Dane lokalne (localStorage).
export default function CostPanel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const [tick, setTick] = useState(0); // odśwież po wyczyszczeniu / zmianie budżetu
  const [budget, setBudget] = useState(String(store.settings.aiMonthlyBudgetUsd || ""));
  const [pricing, setPricing] = useState(store.settings.aiPricingOverrides || "");
  const [credits, setCredits] = useState<Credits | null>(null);

  const initColabCfg = getColabBudgetConfig();
  const [poolCu, setPoolCu] = useState(String(initColabCfg.totalPoolCu));
  const [sessionCu, setSessionCu] = useState(String(initColabCfg.sessionLimitCu));
  const [dailyCu, setDailyCu] = useState(String(initColabCfg.dailyLimitCu));
  const [monthlyCu, setMonthlyCu] = useState(String(initColabCfg.monthlyLimitCu));
  const [idleMinLimit, setIdleMinLimit] = useState(String(initColabCfg.idleShutdownMinutes ?? 20));
  const [autoDisconnectCu, setAutoDisconnectCu] = useState(initColabCfg.autoDisconnectOnLimit);
  const [smartCuSaver, setSmartCuSaver] = useState(Boolean(initColabCfg.smartCuSaver));
  const [accountSlot, setAccountSlot] = useState(initColabCfg.activeAccountLabel);
  const [balanceInput, setBalanceInput] = useState("");

  useEffect(() => {
    const off = subscribeColabTelemetry(() => setTick((t) => t + 1));
    if (isColabConfigured()) void checkActiveColabHealth(4000, { silent: true });
    const iv = setInterval(() => {
      if (isColabConfigured() && document.visibilityState === "visible") {
        void checkActiveColabHealth(4000, { silent: true });
      }
    }, 15_000);
    return () => {
      off();
      clearInterval(iv);
    };
  }, []);

  // Saldo OpenRouter (Faza 6 — tylko odczyt, bez płatności). Pobierane, gdy jest klucz.
  useEffect(() => {
    const key = primaryKey("openrouter");
    if (key) void fetchOpenRouterCredits(key).then(setCredits);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const colabStats = useMemo(() => getColabUsageSummary(store.settings.modalUrl), [tick]);

  const data = useMemo(() => {
    const all = loadUsage();
    const now = Date.now();
    return {
      today: totals(within(all, now - DAY)),
      week: totals(within(all, now - 7 * DAY)),
      month: totals(within(all, now - 30 * DAY)),
      byProvider: breakdown(within(all, now - 30 * DAY), "provider"),
      byModel: breakdown(within(all, now - 30 * DAY), "model"),
      forecast: forecastMonthlyUsd(all, now),
      empty: all.length === 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const bud = budgetStatus(data.month.costUsd, store.settings.aiMonthlyBudgetUsd || 0);

  const saveBudget = () => {
    const v = Math.max(0, Number(budget) || 0);
    store.setSettings({ aiMonthlyBudgetUsd: v });
    setTick((t) => t + 1);
    toast(v > 0 ? `✅ Budżet chmury: $${v}/mies.` : "Budżet chmury wyłączony");
  };

  const saveColabLimits = async () => {
    const cfg = setColabBudgetConfig({
      totalPoolCu: Math.max(0, Number(poolCu) || 0),
      sessionLimitCu: Math.max(0, Number(sessionCu) || 0),
      dailyLimitCu: Math.max(0, Number(dailyCu) || 0),
      monthlyLimitCu: Math.max(0, Number(monthlyCu) || 0),
      idleShutdownMinutes: Math.max(0, Math.round(Number(idleMinLimit) || 0)),
      autoDisconnectOnLimit: autoDisconnectCu,
      smartCuSaver,
      activeAccountLabel: accountSlot,
    });
    let liveSync = "";
    if (isColabConfigured()) {
      const r = await pushLiveColabLimits({
        baseUrl: getColabBaseUrl(),
        token: String(store.settings.keys?.modal || "").trim(),
        cuLimit: cfg.sessionLimitCu,
        idleStopMin: cfg.idleShutdownMinutes,
      });
      if (r.ok) liveSync = " · zsynchronizowano z działającym Colabem!";
    }
    setTick((t) => t + 1);
    toast(`✅ Zapisano limity Colab CU (${cfg.activeAccountLabel})${liveSync}`);
  };

  const renderProgress = (label: string, spent: number, limit: number) => {
    if (limit <= 0) return null;
    const pct = Math.min(100, Math.round((spent / limit) * 100));
    const color = pct >= 100 ? "var(--danger,#ff6b6b)" : pct >= 80 ? "var(--gold)" : "var(--ok,#22c55e)";
    return (
      <div style={{ margin: "6px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
          <span>{label}</span>
          <strong className="num-tab">{spent} / {limit} CU ({pct}%)</strong>
        </div>
        <div style={{ height: 7, borderRadius: 4, background: "var(--surface-2)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${pct}%`, background: color }} />
        </div>
      </div>
    );
  };

  const sumRow = (label: string, t: Totals) => (
    <div className="status-row" key={label}>
      <div className="status-main">
        <div className="status-title">{label}</div>
        <div className="status-detail">
          {t.calls} wywołań · {num(t.inputTokens)} in / {num(t.outputTokens)} out tok
        </div>
      </div>
      <strong style={{ fontSize: 15 }}>{usd(t.costUsd)}</strong>
    </div>
  );

  const breakdownList = (title: string, map: Record<string, Totals>) => {
    const rows = Object.entries(map).sort((a, b) => b[1].costUsd - a[1].costUsd);
    if (!rows.length) return null;
    return (
      <>
        <h3 style={{ margin: "18px 0 6px", fontSize: 14 }}>{title}</h3>
        {rows.map(([k, t]) => (
          <div className="status-row" key={k}>
            <div className="status-main">
              <div className="status-title" style={{ wordBreak: "break-all" }}>{k}</div>
              <div className="status-detail">{t.calls} wywołań · {num(t.inputTokens + t.outputTokens)} tok</div>
            </div>
            <span>{usd(t.costUsd)}</span>
          </div>
        ))}
      </>
    );
  };

  const recent = getRouteLog().slice(0, 8);

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide" role="dialog" aria-modal="true" aria-label="Koszty AI i Statystyki Colab" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>📊 Statystyki Colab & Koszty AI</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          {/* === SEKCJA 1: GOOGLE COLAB GPU — STATYSTYKI, KALKULATOR GODZIN I LIMITY CU === */}
          <div
            className="journal-card"
            style={{
              padding: "12px 14px",
              marginBottom: 14,
              border: colabStats.limits.exceeded
                ? "1px solid var(--danger,#ff6b6b)"
                : colabStats.limits.warning
                  ? "1px solid var(--gold)"
                  : "1px solid rgba(56, 189, 248, 0.35)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <strong style={{ fontSize: 14 }}>🚀 Google Colab GPU — Saldo, Statystyki i Limity CU</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {colabStats.balanceSource === "cli_real"
                  ? "Rzeczywiste saldo (Google Colab CLI)"
                  : colabStats.balanceSource === "manual"
                    ? "Saldo wpisane ręcznie"
                    : colabStats.balanceSource === "configured_budget"
                      ? "Pozostały budżet lokalny"
                      : "Saldo konta nieznane"}: <b style={{ color: colabStats.remainingPoolCu === null ? "var(--muted)" : "var(--ok,#4ade80)" }}>{colabStats.remainingPoolCu ?? "—"} CU</b>
                {colabStats.activeGpuHoursLeft !== null && colabStats.activeRateCuPerHour > 0 ? ` · ~${colabStats.activeGpuHoursLeft} h (${colabStats.activeRateCuPerHour} CU/h, ${colabStats.envelopes?.activeGpuRate.provenance === "measured_delta" ? "skalibrowane" : "ręczne"})` : " · prognoza godzin nieznana"}
              </span>
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
              {colabStats.balanceSource === "cli_real"
                ? `Rzeczywiste saldo z \`colab usage\` (${colabStats.envelopes?.realAccountBalance.stale ? "wymaga odświeżenia" : "świeży odczyt"}). Lokalny budżet i ręczna kalibracja są trzymane osobno.`
                : colabStats.balanceSource === "manual"
                  ? "Saldo wpisane ręcznie; odejmowane są lokalne dane o zużyciu, które mogą być szacunkowe."
                  : colabStats.balanceSource === "configured_budget"
                    ? "To lokalny limit ochronny, nie saldo konta Google. Runtime Colab nie udostępnia salda konta."
                    : "Runtime Colab ani CLI nie dostarczyły jeszcze salda konta; użycie i stawka mogą być nieznane albo szacunkowe."}
            </div>

            <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
              <input
                type="number"
                min="0"
                step="0.1"
                value={balanceInput}
                onChange={(e) => setBalanceInput(e.target.value)}
                placeholder="Wpisz saldo odczytane w Google Colab; nie jest pobierane automatycznie"
                style={{ flex: 1, minWidth: 180, fontSize: 12 }}
              />
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, padding: "6px 10px", fontSize: 12 }}
                disabled={!balanceInput.trim()}
                onClick={() => {
                  const val = Number(balanceInput.replace(",", "."));
                  if (!Number.isFinite(val) || val < 0) {
                    toast("⚠ Podaj poprawną liczbę Compute Units (np. 1147.8).");
                    return;
                  }
                  const cfg = setActualColabBalance(val);
                  setPoolCu(String(cfg.totalPoolCu));
                  setBalanceInput("");
                  setTick((t) => t + 1);
                  toast(`Zapisano ręcznie odczytane saldo Colab: ${val.toFixed(2)} CU`);
                }}
              >
                ⚡ Ustaw aktualne saldo
              </button>
            </div>

            {colabStats.limits.reason && (
              <div style={{ marginTop: 6, fontSize: 12, color: colabStats.limits.exceeded ? "#fca5a5" : "var(--gold)" }}>
                ⚠ {colabStats.limits.reason}
              </div>
            )}

            <div className="status-row" style={{ marginTop: 8 }}>
              <div className="status-main">
                <div className="status-title">Zużycie CU ({colabStats.usageMeasurement})</div>
                <div className="status-detail">
                  Dziś: <b>{colabStats.todayCu} CU</b> · 7 dni: <b>{colabStats.weekCu} CU</b> · 30 dni: <b>{colabStats.monthCu} CU</b> · łącznie: <b>{colabStats.allTimeCu} CU</b>
                </div>
              </div>
              <div className="status-detail" style={{ textAlign: "right" }}>
                {colabStats.totalCalls} zapytań · {num(colabStats.totalTokens)} tok
                {colabStats.avgLatencyMs > 0 ? ` · śr. ${colabStats.avgLatencyMs} ms` : ""}
              </div>
            </div>

            {colabStats.activeSession && (
              <div className="status-row">
                <div className="status-main">
                  <div className="status-title">🟢 Aktywna sesja ({colabStats.activeSession.accountLabel})</div>
                  <div className="status-detail">
                    {colabStats.activeSession.gpu} · {shortModelLabel(colabStats.activeSession.model)} · {colabStats.activeSession.calls} zapytań
                  </div>
                </div>
                <strong className="num-tab">{colabStats.activeSession.cuSpent} CU</strong>
              </div>
            )}

            {renderProgress("Zużycie względem lokalnego budżetu", colabStats.allTimeCu, colabStats.config.totalPoolCu)}
            {colabStats.activeSession && renderProgress("Limit sesji", colabStats.activeSession.cuSpent, colabStats.config.sessionLimitCu)}
            {renderProgress("Limit dzienny", colabStats.todayCu, colabStats.config.dailyLimitCu)}
            {renderProgress("Limit miesięczny", colabStats.monthCu, colabStats.config.monthlyLimitCu)}

            {/* Kalkulator pozostałych godzin per GPU */}
            <div style={{ marginTop: 10 }}>
              <div className="status-detail" style={{ marginBottom: 4 }}>
                ⏱ Prognoza godzin na podstawie skonfigurowanej stawki i salda/budżetu:
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {colabStats.hoursRemaining.map((h) => (
                  <span key={h.gpu} className="live-badge" title={h.rateCuPerHour !== null ? `Ręczna stawka ${h.rateCuPerHour} CU / godz.` : "Brak znanej stawki dla tego GPU"}>
                    {h.gpu}: <b>{h.hours !== null && h.rateCuPerHour !== null ? `~${h.hours} h` : "nieznane"}</b>
                  </span>
                ))}
              </div>
            </div>

            {/* Etykieta organizacyjna; nie oznacza wykrytego konta Google. */}
            <div style={{ marginTop: 10 }}>
              <div className="status-detail" style={{ marginBottom: 4 }}>🏷 Etykieta organizacyjna sesji (nie odczytuje kont Google):</div>
              <div className="chips" style={{ flexWrap: "wrap", gap: 6 }}>
                {ACCOUNT_SLOTS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    className={`chip ${accountSlot === slot ? "on" : ""}`}
                    onClick={() => {
                      setAccountSlot(slot);
                      setColabBudgetConfig({ activeAccountLabel: slot });
                      setTick((t) => t + 1);
                    }}
                  >
                    {slot}
                  </button>
                ))}
              </div>
            </div>

            {/* Własne limity użytkownika */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
              <label style={{ fontSize: 11 }}>
                Mój lokalny limit budżetu (CU, nie saldo konta)
                <input className="input" inputMode="decimal" value={poolCu} onChange={(e) => setPoolCu(e.target.value)} style={{ marginTop: 3 }} />
              </label>
              <label style={{ fontSize: 11 }}>
                Limit na sesję (CU, 0=brak)
                <input className="input" inputMode="decimal" value={sessionCu} onChange={(e) => setSessionCu(e.target.value)} style={{ marginTop: 3 }} />
              </label>
              <label style={{ fontSize: 11 }}>
                Limit dzienny (CU, 0=brak)
                <input className="input" inputMode="decimal" value={dailyCu} onChange={(e) => setDailyCu(e.target.value)} style={{ marginTop: 3 }} />
              </label>
              <label style={{ fontSize: 11 }}>
                Limit miesięczny (CU, 0=brak)
                <input className="input" inputMode="decimal" value={monthlyCu} onChange={(e) => setMonthlyCu(e.target.value)} style={{ marginTop: 3 }} />
              </label>
              <label style={{ fontSize: 11, gridColumn: "1 / -1" }}>
                ⏱ Auto-Idle Stop na Colabie (min bezczynności, 0 = wyłączony)
                <input className="input" inputMode="numeric" value={idleMinLimit} onChange={(e) => setIdleMinLimit(e.target.value)} style={{ marginTop: 3 }} />
              </label>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoDisconnectCu}
                onChange={(e) => setAutoDisconnectCu(e.target.checked)}
              />
              <span>🛡 Automatycznie odłącz Google Colab po osiągnięciu limitu i przełącz na zapas (Ollama / darmowe API)</span>
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={smartCuSaver}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSmartCuSaver(next);
                  setColabBudgetConfig({ smartCuSaver: next });
                  setTick((t) => t + 1);
                  toast(next ? "🌿 Włączono Smart CU-Saver — proste pytania pójdą na 0-CU zapas, trudne na Colab GPU." : "⚡ Wyłączono Smart CU-Saver — wszystko leci prosto na Colab GPU.");
                }}
              />
              <span>🌿 Hybrydowy Smart CU-Saver (proste krótkie pytania kieruj na 0-CU refleks/lokalny, a kod, obrazy, bez cenzury i trudne zadania na Colab GPU)</span>
            </label>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <button type="button" className="btn primary" style={{ marginTop: 0, width: "auto", padding: "8px 14px", fontSize: 12 }} onClick={() => void saveColabLimits()}>
                💾 Zapisz limity Colab
              </button>
              {isColabConfigured() && (
                <>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12 }}
                    onClick={() => void checkActiveColabHealth(4500).then((st) => toast(st.state === "online" ? `🟢 Odświeżono: ${st.cuSpent ?? 0} CU (${st.latencyMs} ms)` : `🔴 ${st.error || "Colab offline"}`))}
                  >
                    🔄 Odśwież live
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12, borderColor: "rgba(239,68,68,0.45)", color: "#fca5a5" }}
                    onClick={async () => {
                      const out = await shutdownColabServerNow();
                      setTick((t) => t + 1);
                      toast(out.message);
                    }}
                  >
                    ⏹ Zatrzymaj serwer Colab
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12 }}
                    onClick={async () => {
                      await disconnectColab();
                      setTick((t) => t + 1);
                      toast("🔌 Odłączono Colab GPU.");
                    }}
                  >
                    🔌 Odłącz teraz
                  </button>
                </>
              )}
              {colabStats.totalSessions > 0 && (
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12 }}
                  onClick={() => {
                    if (confirm("Wyzerować historię statystyk Google Colab?")) {
                      clearColabTelemetry();
                      setTick((t) => t + 1);
                      toast("Wyczyszczono historię statystyk Colab.");
                    }
                  }}
                >
                  🗑 Wyzeruj statystyki Colab
                </button>
              )}
            </div>

            {colabStats.byGpu.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <div className="status-detail" style={{ marginBottom: 4 }}>Zużycie wg GPU i konta:</div>
                {colabStats.byGpu.map((g) => (
                  <div className="status-row" key={g.key}>
                    <div className="status-main">
                      <div className="status-title">{g.key}</div>
                      <div className="status-detail">{g.sessions} sesji · {g.calls} zapytań · {num(g.tokens)} tok</div>
                    </div>
                    <strong className="num-tab">{g.cuSpent} CU</strong>
                  </div>
                ))}
                {colabStats.byAccount.length > 1 && colabStats.byAccount.map((acc) => (
                  <div className="status-row" key={acc.key}>
                    <div className="status-main">
                      <div className="status-title">🏷 {acc.key}</div>
                      <div className="status-detail">{acc.sessions} sesji · {acc.calls} zapytań</div>
                    </div>
                    <strong className="num-tab">{acc.cuSpent} CU</strong>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* === SEKCJA 1B: WŁASNY MODEL JARVIS-A (QLoRA -> GGUF NA ZAWSZE NA UBUNTU) === */}
          <div className="journal-card" style={{ padding: "11px 14px", marginBottom: 14, border: "1px solid rgba(34, 197, 94, 0.32)" }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
              🎓 Własny, prywatny model JARVIS-a (QLoRA → GGUF na Ubuntu za 0 zł)
            </div>
            <p className="muted" style={{ fontSize: 12, margin: "0 0 8px" }}>
              Wykorzystaj ~4–12 CU z puli Ultra, aby wytrenować własny model na swoim stylu i celach. Eksport automatycznie usuwa sekrety i klucze API.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12 }}
                onClick={() => {
                  const { jsonl, examplesCount } = buildPersonalTrainingDatasetJsonl();
                  const blob = new Blob([jsonl], { type: "application/jsonl;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "jarvis-training.jsonl";
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  setTimeout(() => URL.revokeObjectURL(url), 2000);
                  toast(`📤 Pobrano jarvis-training.jsonl (${examplesCount} przykładów, bez sekretów).`);
                }}
              >
                📤 Pobierz dane treningowe (.jsonl)
              </button>
              <a
                className="btn primary"
                href={COLAB_TRAINER_NOTEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                style={{ marginTop: 0, width: "auto", padding: "8px 12px", fontSize: 12, textDecoration: "none", display: "inline-flex", alignItems: "center" }}
              >
                🚀 Otwórz Trener QLoRA w Colab
              </a>
            </div>
          </div>

          {/* === SEKCJA 2: KOSZTY CHMUROWYCH API (USD) === */}
          <h3 style={{ margin: "10px 0 6px", fontSize: 14 }}>💸 Koszty API chmurowych (USD)</h3>
          {credits && (
            <div
              className="status-row"
              style={{
                border: isLowBalance(credits.remaining, store.settings.openrouterLowBalanceUsd)
                  ? "1px solid var(--danger,#ff6b6b)"
                  : undefined,
                borderRadius: 8,
                padding: 8,
                marginBottom: 8,
              }}
            >
              <div className="status-main">
                <div className="status-title">OpenRouter — saldo</div>
                <div className="status-detail">
                  zużyto {usd(credits.usage)} z {usd(credits.total)}
                  {isLowBalance(credits.remaining, store.settings.openrouterLowBalanceUsd) ? " · ⚠ niskie saldo" : ""}
                </div>
              </div>
              <strong className="num-tab" style={{ fontSize: 15 }}>{usd(credits.remaining)}</strong>
            </div>
          )}
          {data.empty ? (
            <p className="muted" style={{ marginTop: 0 }}>
              Brak danych o płatnych wywołaniach chmurowych. Koszty pojawią się po pierwszych odpowiedziach modeli
              raportujących tokeny (Claude, Gemini, Groq i zgodne z OpenAI).
            </p>
          ) : (
            <>
              {sumRow("Dziś", data.today)}
              {sumRow("Ostatnie 7 dni", data.week)}
              {sumRow("Ostatnie 30 dni", data.month)}

              <h3 style={{ margin: "18px 0 6px", fontSize: 14 }}>Prognoza i budżet</h3>
              <div className="status-row">
                <div className="status-main">
                  <div className="status-title">Prognoza / miesiąc</div>
                  <div className="status-detail">run-rate z 7 dni × 30</div>
                </div>
                <strong className="num-tab">{usd(data.forecast)}</strong>
              </div>
              {store.settings.aiMonthlyBudgetUsd > 0 && (
                <div style={{ margin: "8px 0 4px" }}>
                  <div
                    style={{ height: 8, borderRadius: 4, background: "var(--surface-2)", overflow: "hidden" }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.min(100, bud.pct * 100).toFixed(0)}%`,
                        background: bud.over ? "var(--danger,#ff6b6b)" : bud.warn ? "var(--gold)" : "var(--ok,#4caf50)",
                      }}
                    />
                  </div>
                  <div className="status-detail" style={{ marginTop: 4 }}>
                    {usd(bud.spentUsd)} z ${bud.budgetUsd}/mies. ({(bud.pct * 100).toFixed(0)}%)
                    {bud.over ? " · ⛔ przekroczono" : bud.warn ? " · ⚠ blisko limitu" : ""}
                  </div>
                </div>
              )}
              <div style={{ display: "flex", gap: 8, margin: "8px 0 4px", alignItems: "center" }}>
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder="Budżet $/mies. (0 = brak)"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button className="btn" style={{ maxWidth: 120 }} onClick={saveBudget}>Zapisz</button>
              </div>
              {/* 🧠 Rezerwa dla mózgu — zawsze X% budżetu zostaje dla czatu/Szefa. */}
              <div style={{ display: "flex", gap: 8, margin: "4px 0 6px", alignItems: "center" }}>
                <span style={{ fontSize: 13, flex: 1 }}>🧠 Rezerwa dla mózgu: <b>{store.settings.brainReservePct ?? 35}%</b></span>
                <input
                  type="range" min={0} max={70} step={5}
                  value={store.settings.brainReservePct ?? 35}
                  onChange={(e) => { store.setSettings({ brainReservePct: Number(e.target.value) }); setTick((t) => t + 1); }}
                  style={{ flex: 1 }}
                  aria-label="Rezerwa budżetu dla mózgu (procent)"
                />
              </div>
              <p className="muted" style={{ fontSize: 11, margin: "0 0 6px" }}>
                Gdy zużycie wejdzie w rezerwę, pomocnicze AI (generatory, weryfikacja) przechodzi na <b>darmowe</b> modele — płatny limit zostaje dla mózgu. {store.settings.aiMonthlyBudgetUsd > 0 ? "" : "Najpierw ustaw budżet wyżej."}
              </p>
              {credits && (
                <div style={{ display: "flex", gap: 8, margin: "4px 0", alignItems: "center" }}>
                  <input
                    className="input"
                    inputMode="decimal"
                    placeholder="Alert salda OpenRouter $ (0 = off)"
                    defaultValue={store.settings.openrouterLowBalanceUsd || ""}
                    onChange={(e) => store.setSettings({ openrouterLowBalanceUsd: Math.max(0, Number(e.target.value) || 0) })}
                    style={{ flex: 1 }}
                  />
                </div>
              )}

              <details style={{ marginTop: 6 }}>
                <summary className="status-detail" style={{ cursor: "pointer" }}>Cennik (nadpisz, JSON)</summary>
                <textarea
                  className="input"
                  rows={3}
                  spellCheck={false}
                  placeholder={'{"claude-opus-4-8":{"in":15,"out":75}}'}
                  value={pricing}
                  onChange={(e) => setPricing(e.target.value)}
                  style={{ width: "100%", marginTop: 6, fontFamily: "monospace", fontSize: 12 }}
                />
                <button
                  className="btn"
                  style={{ marginTop: 6, maxWidth: 160 }}
                  onClick={() => {
                    const t = pricing.trim();
                    if (t && parsePricingOverrides(t) === undefined) {
                      toast("⚠ Niepoprawny JSON cennika — nie zapisano.");
                      return;
                    }
                    store.setSettings({ aiPricingOverrides: t });
                    setTick((x) => x + 1);
                    toast("✅ Cennik zapisany (działa od kolejnych wywołań).");
                  }}
                >
                  Zapisz cennik
                </button>
              </details>

              {breakdownList("Wg dostawcy (30 dni)", data.byProvider)}
              {breakdownList("Wg modelu (30 dni)", data.byModel)}

              {recent.length > 0 && (
                <>
                  <h3 style={{ margin: "18px 0 6px", fontSize: 14 }}>Ostatnie decyzje routera</h3>
                  {recent.map((r, i) => (
                    <div className="status-detail" key={i} style={{ padding: "2px 0", wordBreak: "break-all" }}>
                      {r.fellBack ? "↪ " : ""}{r.provider}/{r.model} · {r.kind} — {r.reason}
                    </div>
                  ))}
                </>
              )}

              <button
                className="btn"
                style={{ marginTop: 18 }}
                onClick={() => {
                  if (confirm("Wyczyścić historię kosztów chmury? (nieodwracalne)")) {
                    clearUsage();
                    setTick((t) => t + 1);
                    toast("Wyczyszczono historię kosztów.");
                  }
                }}
              >
                🗑 Wyczyść historię kosztów chmury
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
