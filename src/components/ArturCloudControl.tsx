import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowDownToLine, Check, CircleHelp, Cloud, Cpu, ExternalLink, Gauge, LockKeyhole, LogOut, Play, RotateCw, Shield, Square, Thermometer, Wifi, X } from "lucide-react";
import {
  getCloudControlJob,
  getCloudControlStatus,
  pairCloudControl,
  saveCloudControlBudget,
  submitCloudControlAction,
  logoutCloudControl,
  downloadCloudColabNotebook,
  type CloudControlJob,
  type CloudControlSnapshot,
} from "../lib/cloudControlClient";
import { setColabBudgetConfig } from "../lib/colabTelemetry";
import "../styles/cloudControl.css";

const SERVICE_LABELS: Record<string, string> = {
  jarvisCore: "JARVIS CORE",
  forge: "FORGE",
  liveVoice: "LIVE VOICE",
  cloudDesktop: "CLOUD DESKTOP",
  colab: "COLAB",
  tailscale: "TAILSCALE TUNNEL",
  privateProxy: "PRIVATE API",
  localGpu: "LOCAL GPU",
  remoteGpu: "REMOTE GPU",
};
const STATE_LABELS: Record<string, string> = {
  online: "ONLINE", offline: "OFFLINE", error: "ERROR", starting: "STARTING", degraded: "DEGRADED", unknown: "UNKNOWN",
};
const TERMINAL_JOBS = new Set(["completed", "error"]);

function formatBytes(bytes?: number | null): string {
  if (!Number.isFinite(bytes) || !bytes) return "—";
  const gb = bytes / 1024 ** 3;
  return `${gb >= 10 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
}
function formatDuration(seconds?: number | null): string {
  if (!Number.isFinite(seconds) || !seconds || seconds < 0) return "0 min";
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
function formatNumber(value?: number | null, digits = 1): string {
  return Number.isFinite(value) ? Number(value).toFixed(digits) : "—";
}
function StatusPill({ state }: { state?: string }) {
  const safe = state && state in STATE_LABELS ? state : "unknown";
  return <span className={`cloud-status cloud-status-${safe}`}><i />{STATE_LABELS[safe]}</span>;
}

export default function ArturCloudControl({ onOpenColabSettings }: { onOpenColabSettings?: () => void }) {
  const [snapshot, setSnapshot] = useState<CloudControlSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [paired, setPaired] = useState(false);
  const [pairCode, setPairCode] = useState("");
  const [pairError, setPairError] = useState("");
  const [error, setError] = useState("");
  const [activeJob, setActiveJob] = useState<CloudControlJob | null>(null);
  const [actionBusy, setActionBusy] = useState("");
  const [showColabForm, setShowColabForm] = useState(false);
  const [colabPairing, setColabPairing] = useState("");
  const [sessionLimit, setSessionLimit] = useState("10");
  const [monthlyLimit, setMonthlyLimit] = useState("0");
  const [sessionMinutes, setSessionMinutes] = useState("90");
  const [autoStopOnLimit, setAutoStopOnLimit] = useState(true);
  const [budgetNotice, setBudgetNotice] = useState("");
  const [notebookNotice, setNotebookNotice] = useState("");
  const pollingRef = useRef(false);
  const budgetLoadedRef = useRef(false);

  const refresh = useCallback(async (quiet = false) => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    try {
      const current = await getCloudControlStatus();
      setSnapshot(current);
      setPaired(true);
      setError("");
      setLoading(false);
    } catch (reason) {
      const e = reason as Error & { status?: number };
      if (e.status === 401) {
        setPaired(false);
        budgetLoadedRef.current = false;
        setError("");
      } else if (!quiet) {
        setError(e.message || "Nie można połączyć się z lokalnym Cloud Control API.");
      }
      setLoading(false);
    } finally { pollingRef.current = false; }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(true); }, 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!activeJob || TERMINAL_JOBS.has(activeJob.state)) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const job = await getCloudControlJob(activeJob.id);
        if (cancelled) return;
        setActiveJob(job);
        if (TERMINAL_JOBS.has(job.state)) {
          setActionBusy("");
          void refresh(true);
          return;
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
      if (!cancelled) timer = window.setTimeout(() => { void poll(); }, 900);
    };
    timer = window.setTimeout(() => { void poll(); }, 500);
    return () => { cancelled = true; if (timer) window.clearTimeout(timer); };
  }, [activeJob, refresh]);

  useEffect(() => {
    if (!snapshot || budgetLoadedRef.current) return;
    setSessionLimit(String(snapshot.colabBudget.sessionLimitCu));
    setMonthlyLimit(String(snapshot.colabBudget.monthlyLimitCu));
    setSessionMinutes(String(snapshot.colabBudget.sessionMaxMinutes));
    setAutoStopOnLimit(snapshot.colabBudget.autoStopOnLimit);
    budgetLoadedRef.current = true;
  }, [snapshot]);

  const serviceCards = useMemo(() => Object.entries(snapshot?.services || {}).map(([key, value]) => ({ key, label: SERVICE_LABELS[key] || key, value })), [snapshot]);
  const monthlyRemaining = snapshot?.colabBudget.monthlyRemainingCu ?? null;
  const monthlyUsed = snapshot?.colabBudget.monthlyUsedCu ?? 0;
  const remoteGpu = snapshot?.services.remoteGpu;
  const isTailnet = typeof window !== "undefined" && window.location.hostname.toLowerCase().endsWith(".ts.net");

  const openColabNotebook = async () => {
    // Open synchronously from the user gesture so mobile browsers do not block the Colab tab.
    window.open("https://colab.research.google.com/", "_blank", "noopener,noreferrer");
    setActionBusy("notebook");
    setNotebookNotice("");
    setError("");
    try {
      const blob = await downloadCloudColabNotebook();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "JARVIS_COLAB_LIVE_PHONE.ipynb";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      setNotebookNotice("Pobrano aktualny notebook z tego laptopa. W Colab wybierz Plik → Prześlij notebook i wskaż pobrany plik.");
    } catch (reason) {
      setError((reason as Error).message || "Nie udało się pobrać lokalnego notebooka Colab.");
    } finally {
      setActionBusy("");
    }
  };

  const beginAction = async (action: string, details: Record<string, unknown> = {}) => {
    setActionBusy(action);
    setError("");
    try {
      const accepted = await submitCloudControlAction(action, details);
      setActiveJob({ id: accepted.id, action: accepted.action, state: "running", startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, output: "Operacja przyjęta. Odświeżam stan…\n" });
    } catch (reason) {
      setActionBusy("");
      setError((reason as Error).message || "Nie udało się rozpocząć operacji.");
    }
  };

  const pair = async (event: React.FormEvent) => {
    event.preventDefault();
    setPairError("");
    try {
      await pairCloudControl(pairCode.trim());
      setPairCode("");
      setPaired(true);
      await refresh();
    } catch (reason) { setPairError((reason as Error).message || "Kod nie zadziałał."); }
  };

  const saveBudget = async () => {
    const session = Number(sessionLimit);
    const month = Number(monthlyLimit);
    const minutes = Number(sessionMinutes);
    if (!Number.isFinite(session) || session < 1 || session > 120 || !Number.isFinite(month) || month < 0 || month > 5000 || !Number.isFinite(minutes) || minutes < 15 || minutes > 180) {
      setBudgetNotice("Ustaw sesję 1–120 CU, miesiąc 0–5000 CU i czas 15–180 min.");
      return;
    }
    setBudgetNotice("Zapisuję limity na laptopie…");
    try {
      const saved = await saveCloudControlBudget({ sessionLimitCu: session, monthlyLimitCu: month, sessionMaxMinutes: minutes, autoStopOnLimit });
      setColabBudgetConfig({ sessionLimitCu: session, monthlyLimitCu: month, autoDisconnectOnLimit: autoStopOnLimit });
      setBudgetNotice(saved.workerUpdate === "applied"
        ? "Limity zapisane; aktywny worker potwierdził nowy limit CU i czasu."
        : "Limity zapisane na laptopie. Zostaną przekazane workerowi po odzyskaniu połączenia.");
      void refresh(true);
    } catch (reason) {
      setBudgetNotice((reason as Error).message || "Nie udało się zapisać limitów.");
    }
  };

  const remoteStop = () => {
    if (window.confirm("Zatrzymać kontrolowany runtime Colab? Zadania i GPU tego runtime'u zostaną zakończone.")) void beginAction("stop-remote");
  };

  if (!paired) {
    return (
      <main className="cloud-control-page">
        <header className="cloud-control-header">
          <div className="cloud-control-mark"><Activity size={21} /><span>ARTUR CLOUD CONTROL</span></div>
          <p>Bezpieczne, lokalne centrum sterowania JARVIS-em i workerem Colab.</p>
        </header>
        <section className="cloud-pair-card">
          <div className="cloud-pair-icon"><LockKeyhole size={24} /></div>
          <h1>Połącz to urządzenie</h1>
          <p>Na laptopie uruchom <code>npm run jarvis:cloud-desktop -- pair-code</code>, a następnie wpisz jednorazowy kod. Kod jest ważny 10 minut i można go użyć tylko raz.</p>
          <form onSubmit={pair}>
            <label htmlFor="cloud-pair-code">Kod parowania</label>
            <input id="cloud-pair-code" autoComplete="one-time-code" value={pairCode} onChange={(e) => setPairCode(e.target.value)} maxLength={128} required placeholder="Wklej kod z terminala laptopa" />
            {pairError && <p className="cloud-inline-error" role="alert">{pairError}</p>}
            <button type="submit" className="cloud-button cloud-button-primary"><Shield size={16} /> Bezpiecznie sparuj</button>
          </form>
          {error && <p className="cloud-inline-error">{error} Sprawdź, czy Cloud Control API działa na laptopie.</p>}
          <p className="cloud-pair-foot">Sesja przeglądarki działa 24 godziny. Dostęp zdalny wymaga urządzeń w tym samym tailnecie.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="cloud-control-page">
      <header className="cloud-control-header">
        <div>
          <div className="cloud-control-mark"><Activity size={21} /><span>ARTUR CLOUD CONTROL</span></div>
          <p>{snapshot?.host.hostname || "Lokalne centrum sterowania"} · aktualizacja co 5 s · panel {isTailnet ? "przez prywatny tailnet" : "lokalny"}</p>
        </div>
        <div className="cloud-header-actions">
          <span className="cloud-refresh-state">{loading ? "ŁĄCZENIE" : snapshot ? `ODŚWIEŻONO ${new Date(snapshot.sampledAt).toLocaleTimeString()}` : "BRAK ODCZYTU"}</span>
          <button type="button" className="cloud-icon-button" title="Rozłącz tę przeglądarkę" aria-label="Wyloguj Cloud Control" onClick={() => void logoutCloudControl().then(() => { budgetLoadedRef.current = false; setPaired(false); }).catch((e) => setError((e as Error).message))}><LogOut size={16} /></button>
        </div>
      </header>

      {(error || !snapshot) && <div className="cloud-error-banner" role="alert"><AlertTriangle size={17} />{error || "Oczekiwanie na pierwszy odczyt stanu."}</div>}

      <section className="cloud-service-grid" aria-label="Stan usług">
        {serviceCards.map(({ key, label, value }) => (
          <article className="cloud-service-card" key={key}>
            <div className="cloud-service-card-top"><span>{label}</span><StatusPill state={value.state} /></div>
            <strong>{key === "localGpu" ? String(value.name || (value.state === "offline" ? "Brak GPU" : "Nieznany sprzęt")) : key === "remoteGpu" ? String(value.name || "Worker Colab") : value.state === "online" ? "Gotowy" : value.state === "unknown" ? "Brak pomiaru" : "Niedostępny"}</strong>
            <small>{String(value.detail || (key === "colab" ? (value.state === "online" ? `model ${String(value.model || "unknown")}` : "Nie uruchamiam runtime'u automatycznie") : key === "tailscale" ? String(value.privateUrl || value.detail || "Nie włączono publicznego tunelu") : ""))}</small>
          </article>
        ))}
      </section>

      <section className="cloud-resource-grid" aria-label="Zasoby komputera">
        <article className="cloud-panel cloud-resource-panel">
          <div className="cloud-panel-title"><Cpu size={17} /> KOMPUTER LOKALNY <span>{snapshot?.host.cores || "?"} vCPU</span></div>
          <Metric label="CPU" value={snapshot?.resources.cpuPercent == null ? "—" : `${formatNumber(snapshot.resources.cpuPercent)}%`} pct={snapshot?.resources.cpuPercent} />
          <Metric label="GPU / VRAM" value={snapshot?.resources.gpu?.state === "online" ? `${snapshot.resources.gpu.name || "GPU"} · ${formatNumber(snapshot.resources.gpu.vramUsedMiB, 0)} / ${formatNumber(snapshot.resources.gpu.vramTotalMiB, 0)} MiB` : snapshot?.resources.gpu?.name || "Brak lokalnej telemetrii GPU"} pct={snapshot?.resources.gpu?.vramTotalMiB ? Number(snapshot.resources.gpu.vramUsedMiB || 0) / Number(snapshot.resources.gpu.vramTotalMiB) * 100 : null} />
          <Metric label="RAM" value={`${formatBytes(snapshot?.resources.memory?.usedBytes)} / ${formatBytes(snapshot?.resources.memory?.totalBytes)}`} pct={snapshot?.resources.memory?.percent} />
          <Metric label="DYSK /" value={`${formatBytes(snapshot?.resources.disk?.usedBytes)} / ${formatBytes(snapshot?.resources.disk?.totalBytes)}`} pct={snapshot?.resources.disk?.percent} />
          <div className="cloud-inline-metrics"><span><Thermometer size={14} /> CPU {snapshot?.resources.cpuTemperatureC == null ? "brak sensora" : `${formatNumber(snapshot.resources.cpuTemperatureC)}°C`}</span><span>Load {snapshot?.host.loadAvg?.[0]?.toFixed(2) ?? "—"}</span></div>
        </article>
        <article className="cloud-panel cloud-resource-panel">
          <div className="cloud-panel-title"><Cloud size={17} /> WORKER COLAB <span>{remoteGpu?.state === "online" ? "RUNTIME AKTYWNY" : "BEZ GPU"}</span></div>
          <Metric label="GPU / VRAM" value={remoteGpu?.state === "online" ? `${String(remoteGpu.name || "GPU")} · ${formatNumber(Number(remoteGpu.vramUsedGb), 1)} / ${formatNumber(Number(remoteGpu.vramTotalGb), 1)} GB` : "Nie wykryto aktywnej sesji"} pct={remoteGpu?.state === "online" && Number(remoteGpu.vramTotalGb) > 0 ? Number(remoteGpu.vramUsedGb) / Number(remoteGpu.vramTotalGb) * 100 : null} />
          <Metric label="CU SESJI" value={snapshot?.colabBudget.spentCu == null ? "Nieznane" : `${formatNumber(snapshot.colabBudget.spentCu, 2)} ${snapshot.colabBudget.measurement === "estimated" ? "(szacunek)" : ""}`} pct={snapshot?.colabBudget.sessionLimitCu && snapshot.colabBudget.spentCu != null ? snapshot.colabBudget.spentCu / snapshot.colabBudget.sessionLimitCu * 100 : null} />
          <div className="cloud-inline-metrics"><span>Czas sesji {formatDuration(snapshot?.colabBudget.sessionUptimeSec)}</span><span>Saldo Google: nieudostępnione</span></div>
          <div className="cloud-budget-note">Limit skonfigurowany: {snapshot?.colabBudget.sessionLimitCu ?? "—"} CU · worker: {snapshot?.colabBudget.workerSessionLimitCu ?? "niepołączony"} CU · pomiar: {snapshot?.colabBudget.measurement}</div>
          {snapshot?.colabBudget.autoStopTriggered && <div className="cloud-budget-alert">Żądanie zatrzymania workera: {snapshot.colabBudget.autoStopTriggered}</div>}
        </article>
      </section>

      <section className="cloud-control-grid">
        <article className="cloud-panel">
          <div className="cloud-panel-title"><Play size={16} /> STEROWANIE</div>
          <div className="cloud-action-grid">
            <button className="cloud-button cloud-button-primary" disabled={Boolean(actionBusy)} onClick={() => void beginAction("start")}><Play size={15} /> START JARVIS</button>
            <button className="cloud-button cloud-button-danger" disabled={Boolean(actionBusy)} onClick={() => { if (window.confirm("Zatrzymać lokalne usługi JARVIS Cloud Desktop?")) void beginAction("stop"); }}><Square size={15} /> STOP JARVIS</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("restart")}><RotateCw size={15} /> RESTART SERVICES</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("diagnostics")}><Activity size={15} /> SELF CHECK / DIAGNOSTICS</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("private-start")}><Wifi size={15} /> START PRIVATE TUNNEL</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("private-stop")}><X size={15} /> STOP PRIVATE TUNNEL</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => { setShowColabForm((v) => !v); setColabPairing(""); }}><Cloud size={15} /> CONNECT COLAB</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("disconnect-colab")}><X size={15} /> DISCONNECT COLAB</button>
            <button type="button" className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void openColabNotebook()}><ExternalLink size={15} /> OPEN COLAB NOTEBOOK</button>
            <button className="cloud-button" disabled={Boolean(actionBusy)} onClick={() => void beginAction("benchmark")}><Gauge size={15} /> RUN LIGHT BENCHMARK</button>
            <button className="cloud-button cloud-button-warning" disabled={!snapshot?.resources.power.supported.includes("power-saver") || Boolean(actionBusy)} onClick={() => void beginAction("profile", { profile: "eco" })}>ECO</button>
            <button className="cloud-button cloud-button-warning" disabled={!snapshot?.resources.power.supported.includes("balanced") || Boolean(actionBusy)} onClick={() => void beginAction("profile", { profile: "balanced" })}>BALANCED</button>
            <button className="cloud-button cloud-button-warning" disabled={!snapshot?.resources.power.supported.includes("performance") || Boolean(actionBusy)} title={snapshot?.resources.power.supported.includes("performance") ? "Odwracalny profil mocy systemu" : "Ten komputer nie zgłasza profilu performance; ustawienie pozostaje bez zmian."} onClick={() => void beginAction("profile", { profile: "max" })}>MAX PERFORMANCE</button>
            <button className="cloud-button cloud-button-danger cloud-action-wide" disabled={snapshot?.services.colab?.state !== "online" || Boolean(actionBusy)} onClick={remoteStop}><Square size={15} /> STOP ALL REMOTE JOBS</button>
          </div>
          {notebookNotice && <p className="cloud-muted" role="status">{notebookNotice}</p>}
          <p className="cloud-muted">Profil mocy działa tylko wtedy, gdy system udostępnia dany tryb. Nie zmieniam napięć, limitów termicznych ani BIOS.</p>
        </article>

        <article className="cloud-panel cloud-budget-panel">
          <div className="cloud-panel-title"><Shield size={16} /> CU GOVERNOR <span>LOKALNE LIMITY</span></div>
          <label>Limit jednej sesji (CU)<input type="number" min="1" max="120" step="0.5" value={sessionLimit} onChange={(e) => setSessionLimit(e.target.value)} /></label>
          <label>Skonfigurowany limit miesiąca (CU)<input type="number" min="0" max="5000" step="1" value={monthlyLimit} onChange={(e) => setMonthlyLimit(e.target.value)} /></label>
          <label>Maksymalny czas sesji (min)<input type="number" min="15" max="180" step="15" value={sessionMinutes} onChange={(e) => setSessionMinutes(e.target.value)} /></label>
          <label className="cloud-budget-toggle"><input type="checkbox" checked={autoStopOnLimit} onChange={(e) => setAutoStopOnLimit(e.target.checked)} /> Automatycznie zatrzymaj worker po limicie CU lub czasu</label>
          <button className="cloud-button cloud-button-primary" onClick={() => void saveBudget()}><Check size={15} /> ZAPISZ LIMITY</button>
          {budgetNotice && <p className="cloud-muted" role="status">{budgetNotice}</p>}
          <div className="cloud-cu-summary">
            <div><span>Zużycie miesiąca obserwowane przez laptop</span><strong>{formatNumber(monthlyUsed, 2)} CU (pomiar runtime)</strong></div>
            <div><span>Pozostały skonfigurowany budżet</span><strong>{monthlyRemaining == null ? "Limit miesięczny nieustawiony" : `${formatNumber(monthlyRemaining, 2)} CU`}</strong></div>
            <div><span>Źródło salda konta</span><strong>Google API nieudostępnione</strong></div>
          </div>
          {onOpenColabSettings && <button className="cloud-link-button" onClick={onOpenColabSettings}>Otwórz ustawienia providera i modeli Colab →</button>}
          <p className="cloud-muted">Konfiguracja i miesięczny dziennik są zapisane lokalnie, wspólne dla panelu laptopa i sparowanego telefonu. Worker dostaje limit przez uwierzytelnione /api/limits; watchdog sprawdza sesję co 30 s. Automatyczny STOP używa oszacowania CU z workerem i zachowuje 10% marginesu bezpieczeństwa. Google nie udostępnia w tym API wiarygodnego salda konta.</p>
        </article>
      </section>

      {showColabForm && <div className="cloud-form-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setShowColabForm(false); }}>
        <form className="cloud-colab-form" onSubmit={(event) => { event.preventDefault(); void beginAction("connect-colab", { pairing: colabPairing, maxCu: Number(sessionLimit) || 10 }).then(() => { setColabPairing(""); setShowColabForm(false); }); }}>
          <button type="button" className="cloud-icon-button cloud-form-close" aria-label="Zamknij" onClick={() => setShowColabForm(false)}><X size={17} /></button>
          <h2>Połącz aktywny worker Colab</h2>
          <p>Wklej jednorazowy adres <code>jarvis-colab://</code> pokazany przez notebook. Panel nie uruchamia płatnego GPU. Limit CU zostanie przypisany do tej sesji.</p>
          <label htmlFor="colab-pairing">Kod parowania Colab</label>
          <input id="colab-pairing" type="password" autoComplete="off" value={colabPairing} onChange={(e) => setColabPairing(e.target.value)} required maxLength={16_384} />
          <div className="cloud-colab-form-actions"><button type="button" className="cloud-button" onClick={() => setShowColabForm(false)}>ANULUJ</button><button type="submit" className="cloud-button cloud-button-primary" disabled={Boolean(actionBusy)}>ZAPISZ BEZPIECZNIE</button></div>
        </form>
      </div>}

      <section className="cloud-panel cloud-log-panel">
        <div className="cloud-panel-title"><Activity size={16} /> OPERACJE I DIAGNOSTYKA <span>{activeJob ? STATE_LABELS[activeJob.state] || activeJob.state.toUpperCase() : "GOTOWY"}</span></div>
        {activeJob ? <><div className="cloud-job-line"><strong>{activeJob.action}</strong><StatusPill state={activeJob.state === "completed" ? "online" : activeJob.state === "error" ? "error" : "starting"} /><small>{activeJob.finishedAt ? new Date(activeJob.finishedAt).toLocaleTimeString() : "operacja w toku"}</small></div><pre className="cloud-job-output">{activeJob.output || "Oczekiwanie na wynik…"}</pre></> : <p className="cloud-muted">Wybierz akcję albo uruchom SELF CHECK. Wyniki i zalecenia pojawią się tutaj.</p>}
        <details className="cloud-details"><summary>Aktywne procesy i usługi</summary><p>{snapshot?.activeServices.length ? snapshot.activeServices.join(" · ") : "Brak potwierdzonych usług"}</p><small>Cloud Control API i Forge są dostępne wyłącznie na loopback; zdalny panel działa tylko przez prywatny Tailscale Serve.</small></details>
      </section>

      {!snapshot?.resources.power.supported.includes("performance") && <div className="cloud-info-banner"><CircleHelp size={16} /> Ten runtime zgłasza profile: {snapshot?.resources.power.supported.join(", ") || "brak danych"}. MAX PERFORMANCE pozostaje wyłączony, dopóki system go nie udostępni.</div>}
      {actionBusy && <div className="cloud-busy-banner"><ArrowDownToLine size={15} /> Operacja <strong>{actionBusy}</strong> działa w tle; panel pozostaje responsywny.</div>}
    </main>
  );
}

function Metric({ label, value, pct }: { label: string; value: string; pct?: number | null }) {
  const validPct = Number.isFinite(pct) ? Math.min(100, Math.max(0, Number(pct))) : null;
  return <div className="cloud-metric"><div><span>{label}</span><strong>{value}</strong></div>{validPct != null && <div className="cloud-meter"><i style={{ width: `${validPct}%` }} /></div>}</div>;
}
