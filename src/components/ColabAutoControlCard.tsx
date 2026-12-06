import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  COLAB_AUTO_MODEL_CATALOG,
  buildColabOAuthAuthorizeUrl,
  exchangeColabOAuthCode,
  getColabAccountInfo,
  getColabAutoState,
  hasColabApiCredentials,
  importGoogleTokenJsonToSettings,
  startAndConnectColabAuto,
  stopActiveColabRuntime,
  subscribeColabAutoState,
  syncKeysFromGoogleAccount,
  type ColabAccountInfo,
  type ColabAutoState,
  type ColabGpuTarget,
} from "../lib/colabAutoLauncher";
import {
  getColabStatus,
  shortModelLabel,
  subscribeColabStatus,
  type ColabRuntimeStatus,
} from "../lib/colabConnect";
import { store } from "../lib/store";
import { toast } from "../lib/toast";

interface ColabAutoControlCardProps {
  compact?: boolean;
  onConnected?: () => void;
  onClosePanel?: () => void;
}

interface DesktopColabUiBridge {
  colabMcpCall?: unknown;
  colabCliStatus?: () => Promise<{ ok: boolean; installed?: boolean; signedIn?: boolean; tokenDetected?: boolean; tokenPath?: string }>;
  colabCliInstall?: () => Promise<{ ok: boolean; output?: string; error?: string }>;
  colabOAuthConnect?: (clientId: string, clientSecret: string) => Promise<{ ok: boolean; refresh_token?: string; access_token?: string; error?: string }>;
  colabReadLocalToken?: () => Promise<{ ok: boolean; clientId?: string; clientSecret?: string; refreshToken?: string; quotaProject?: string; source?: string; error?: string }>;
}

function desktopBridge(): DesktopColabUiBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { jarvisDesktop?: DesktopColabUiBridge };
  return w.jarvisDesktop || null;
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Nie udało się odczytać pliku."));
    reader.readAsText(file, "utf-8");
  });
}

/**
 * Panel autonomicznego uruchamiania i łączenia Google Colab GPU bez wychodzenia z JARVIS-a
 * (Android APK przez oficjalne Google Colab MCP API + Ubuntu Desktop przez MCP API / google-colab-cli).
 */
export default function ColabAutoControlCard({ compact = false, onConnected, onClosePanel }: ColabAutoControlCardProps) {
  const [autoState, setAutoState] = useState<ColabAutoState>(() => getColabAutoState());
  const [colabStatus, setColabStatus] = useState<ColabRuntimeStatus>(() => getColabStatus());
  const [gpu, setGpu] = useState<ColabGpuTarget>(() => store.settings.colabPreferredGpu || "AUTO");
  const [model, setModel] = useState<string>(
    () => store.settings.colabPreferredModel || COLAB_AUTO_MODEL_CATALOG[0].id,
  );
  const [autoStart, setAutoStart] = useState<boolean>(() => Boolean(store.settings.colabAutoStart));
  const [idleMin, setIdleMin] = useState<number>(() => store.settings.colabIdleStopMinutes ?? 45);
  const [quotaProject, setQuotaProject] = useState<string>(() => store.settings.colabQuotaProject || "");
  const [clientId, setClientId] = useState<string>(
    () => store.settings.colabOAuthClientId || store.settings.googleClientId || "",
  );
  const [clientSecret, setClientSecret] = useState<string>(
    () => store.settings.colabOAuthClientSecret || store.settings.googleClientSecret || "",
  );
  const [tokenJsonInput, setTokenJsonInput] = useState<string>("");
  const [oauthCodeInput, setOauthCodeInput] = useState<string>("");
  const [showAuthBox, setShowAuthBox] = useState<boolean>(() => !hasColabApiCredentials());
  const [accountInfo, setAccountInfo] = useState<ColabAccountInfo | null>(null);
  const [cliStatus, setCliStatus] = useState<{ installed: boolean; signedIn: boolean; tokenDetected: boolean } | null>(null);
  const [busy, setBusy] = useState<"" | "start" | "stop" | "check" | "auth" | "cli-install" | "sync">("");
  const [feedback, setFeedback] = useState<string>("");
  const tokenFileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  const isDesktop = Boolean(desktopBridge()?.colabMcpCall || desktopBridge()?.colabCliStatus);
  const isAuthed = hasColabApiCredentials() || Boolean(cliStatus?.signedIn || cliStatus?.tokenDetected);

  useEffect(() => {
    mountedRef.current = true;
    const off1 = subscribeColabAutoState(setAutoState);
    const off2 = subscribeColabStatus(setColabStatus);
    const desk = desktopBridge();
    if (desk?.colabCliStatus) {
      void desk.colabCliStatus().then((st) => {
        if (st?.ok && mountedRef.current) {
          setCliStatus({
            installed: Boolean(st.installed),
            signedIn: Boolean(st.signedIn),
            tokenDetected: Boolean(st.tokenDetected),
          });
          if (st.signedIn || st.tokenDetected) setShowAuthBox(false);
        }
      }).catch(() => {});
    }
    if (hasColabApiCredentials()) {
      const sNow = store.settings;
      if (!sNow.keys?.modal?.trim() || !sNow.keys?.gemini?.trim() || !sNow.colabQuotaProject?.trim()) {
        void syncKeysFromGoogleAccount({ silent: true }).then((syncRes) => {
          if (!syncRes?.ok || !mountedRef.current) return;
          if (syncRes.quotaProject) setQuotaProject(syncRes.quotaProject);
          onConnected?.();
        });
      }
    }
    return () => {
      mountedRef.current = false;
      off1();
      off2();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedModelMeta =
    COLAB_AUTO_MODEL_CATALOG.find((m) => m.id === model) || COLAB_AUTO_MODEL_CATALOG[0];

  const handleGpuChange = (next: ColabGpuTarget) => {
    setGpu(next);
    store.setSettings({ colabPreferredGpu: next });
  };

  const handleModelChange = (next: string) => {
    setModel(next);
    store.setSettings({ colabPreferredModel: next });
  };

  const handleAutoStartToggle = () => {
    const next = !autoStart;
    setAutoStart(next);
    store.setSettings({ colabAutoStart: next });
    toast(next ? "⚡ Auto-start Colab włączony — uruchomi się sam po otwarciu JARVIS-a!" : "Auto-start Colab wyłączony.");
  };

  const handleIdleChange = (next: number) => {
    setIdleMin(next);
    store.setSettings({ colabIdleStopMinutes: next });
  };

  const handleStartAndConnect = async () => {
    if (busy) return;
    setBusy("start");
    setFeedback("🚀 Uruchamiam Google Colab GPU w tle — możesz już wyjść z Ustawień!");
    try {
      const res = await startAndConnectColabAuto({
        gpu,
        model,
        idleStopMinutes: idleMin,
      });
      toast(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
      if (mountedRef.current) {
        setFeedback(res.ok ? `✅ ${res.message}` : `❌ ${res.message}`);
        if (res.ok && onConnected) onConnected();
      }
    } finally {
      if (mountedRef.current) setBusy("");
    }
  };

  const handleStop = async () => {
    if (busy) return;
    setBusy("stop");
    setFeedback("⏹ Zatrzymuję serwer i zwalniam GPU Colab…");
    try {
      const res = await stopActiveColabRuntime();
      setFeedback(res.message);
      toast(res.message);
    } finally {
      setBusy("");
    }
  };

  const handleCheckAccount = async () => {
    if (busy) return;
    setBusy("check");
    setFeedback("🔍 Sprawdzam konto Google Colab i dostępne karty GPU…");
    try {
      const info = await getColabAccountInfo();
      setAccountInfo(info);
      if (info.ok) {
        const gpus = info.specs
          .filter((s) => s.variant === "VARIANT_GPU" && s.eligible)
          .map((s) => s.accelerator);
        const uniqGpus = Array.from(new Set(gpus));
        const msg = `🟢 Połączono (${info.subscriptionTier || info.via}) · GPU: ${uniqGpus.join(", ") || "aktywne"} · Aktywne maszyny: ${info.runtimes.length}`;
        setFeedback(msg);
        toast(msg);
      } else {
        setFeedback(`⚠ ${info.error || "Nie udało się sprawdzić konta Colab."}`);
      }
    } finally {
      setBusy("");
    }
  };

  const handleSyncKeysFromGoogle = async (silent = false) => {
    if (!silent) {
      if (busy) return;
      setBusy("sync");
      setFeedback("🔐 Pobieram Modal 72B, klucze Gemini i projekt Colab z Google…");
    }
    try {
      const syncRes = await syncKeysFromGoogleAccount({ silent, force: !silent });
      if (!mountedRef.current) return;
      if (syncRes.quotaProject) setQuotaProject(syncRes.quotaProject);
      if (syncRes.ok) {
        onConnected?.();
        if (!silent || syncRes.modalConfigured || syncRes.geminiCount > 0) {
          setFeedback(syncRes.message);
          toast(syncRes.message);
        }
      } else if (!silent) {
        setFeedback(syncRes.message);
        toast(syncRes.message);
      }
    } finally {
      if (!silent && mountedRef.current) setBusy("");
    }
  };

  const applyTokenJsonRaw = (raw: string, sourceLabel?: string) => {
    const res = importGoogleTokenJsonToSettings(raw);
    if (res.ok) {
      const typedQuota = quotaProject.trim();
      if (typedQuota && !res.quotaProject) {
        store.setSettings({ colabQuotaProject: typedQuota });
      }
      setTokenJsonInput("");
      if (res.quotaProject) setQuotaProject(res.quotaProject);
      if (res.clientId) setClientId(res.clientId);
      setAutoStart(true);
      setShowAuthBox(false);
      const fromFile = sourceLabel ? ` z pliku ${sourceLabel}` : "";
      setFeedback(`✅ ${res.message}${fromFile} Pobieram Modal 72B i klucze Google…`);
      toast(`✅ ${res.message}${fromFile}`);
      void handleSyncKeysFromGoogle(true);
    } else {
      setFeedback(`❌ ${res.message}`);
    }
  };

  const handleImportTokenJson = () => {
    applyTokenJsonRaw(tokenJsonInput);
  };

  const handleTokenFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await readFileAsText(file);
      applyTokenJsonRaw(raw, file.name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Nie udało się odczytać pliku.";
      setFeedback(`❌ Błąd odczytu pliku ${file.name}: ${msg}`);
    }
  };

  const handleImportLocalDesktopToken = async () => {
    const desk = desktopBridge();
    if (!desk?.colabReadLocalToken) return;
    setBusy("auth");
    try {
      const loc = await desk.colabReadLocalToken();
      if (loc?.ok && loc.refreshToken && loc.clientId) {
        store.setSettings({
          colabOAuthClientId: loc.clientId,
          colabOAuthClientSecret: loc.clientSecret || "",
          colabOAuthRefreshToken: loc.refreshToken,
          ...(loc.quotaProject ? { colabQuotaProject: loc.quotaProject } : {}),
          colabAutoStart: true,
        });
        setClientId(loc.clientId);
        if (loc.quotaProject) setQuotaProject(loc.quotaProject);
        setAutoStart(true);
        setShowAuthBox(false);
        setFeedback(`✅ Zaimportowano lokalny token Google z ${loc.source || "Ubuntu"}! Pobieram klucze Modal i Gemini…`);
        toast("✅ Zaimportowano lokalny token Google Colab!");
        void handleSyncKeysFromGoogle(true);
      } else {
        setFeedback(`ℹ ${loc?.error || "Brak lokalnego token.json — zaloguj się przez Colab CLI lub OAuth poniżej."}`);
      }
    } finally {
      setBusy("");
    }
  };

  const handleDesktopOAuthLoopback = async () => {
    const desk = desktopBridge();
    if (!desk?.colabOAuthConnect) return;
    const cid = clientId.trim();
    const csec = clientSecret.trim();
    if (!cid) {
      setFeedback("⚠ Wpisz najpierw Google OAuth Client ID (z Google Cloud Console).");
      return;
    }
    setBusy("auth");
    setFeedback("🌐 Otwieram okno logowania Google w przeglądarce…");
    try {
      const r = await desk.colabOAuthConnect(cid, csec);
      if (r?.ok && (r.refresh_token || r.access_token)) {
        store.setSettings({
          colabOAuthClientId: cid,
          colabOAuthClientSecret: csec,
          ...(r.refresh_token ? { colabOAuthRefreshToken: r.refresh_token } : {}),
          ...(r.access_token ? { colabOAuthAccessToken: r.access_token } : {}),
          ...(quotaProject.trim() ? { colabQuotaProject: quotaProject.trim() } : {}),
          colabAutoStart: true,
        });
        setAutoStart(true);
        setShowAuthBox(false);
        setFeedback("✅ Konto Google połączone! Pobieram Modal 72B i klucze Gemini…");
        toast("✅ Konto Google Colab połączone!");
        void handleSyncKeysFromGoogle(true);
      } else {
        setFeedback(`❌ ${r?.error || "Logowanie Google przerwane."}`);
      }
    } finally {
      setBusy("");
    }
  };

  const handleOpenManualOAuth = () => {
    const cid = clientId.trim();
    if (!cid) {
      setFeedback("⚠ Wpisz Google OAuth Client ID przed otwarciem zgody Google.");
      return;
    }
    const url = buildColabOAuthAuthorizeUrl({ clientId: cid, redirectUri: "http://localhost:8085" });
    window.open(url, "_blank", "noopener,noreferrer");
    setFeedback("🌐 Zatwierdź dostęp Google, a następnie skopiuj kod (lub cały URL z paska adresu localhost:8085/?code=…) i wklej poniżej.");
  };

  const handleExchangeManualCode = async () => {
    setBusy("auth");
    try {
      const res = await exchangeColabOAuthCode({
        clientId,
        clientSecret,
        code: oauthCodeInput,
        redirectUri: "http://localhost:8085",
      });
      if (res.ok) {
        if (quotaProject.trim()) store.setSettings({ colabQuotaProject: quotaProject.trim() });
        setOauthCodeInput("");
        setAutoStart(true);
        setShowAuthBox(false);
        setFeedback(`✅ ${res.message} Pobieram Modal 72B i klucze Gemini…`);
        toast(`✅ ${res.message}`);
        void handleSyncKeysFromGoogle(true);
      } else {
        setFeedback(`❌ ${res.message}`);
      }
    } finally {
      setBusy("");
    }
  };

  const handleInstallCli = async () => {
    const desk = desktopBridge();
    if (!desk?.colabCliInstall) return;
    setBusy("cli-install");
    setFeedback("📦 Instaluję oficjalny google-colab-cli (Apache-2.0)…");
    try {
      const r = await desk.colabCliInstall();
      if (r.ok) {
        setFeedback("✅ Zainstalowano google-colab-cli! Uruchom raz w terminalu `colab sessions`, aby zalogować konto Google, albo użyj OAuth poniżej.");
        toast("✅ Zainstalowano google-colab-cli");
      } else {
        setFeedback(`❌ Instalacja nie powiodła się: ${r.error || "sprawdź pip3 / uv"}`);
      }
    } finally {
      setBusy("");
    }
  };

  const isRunningPhase =
    autoState.phase === "checking" ||
    autoState.phase === "authenticating" ||
    autoState.phase === "allocating_gpu" ||
    autoState.phase === "booting_server" ||
    autoState.phase === "waiting_tunnel" ||
    autoState.phase === "connecting";

  const statusBadge =
    colabStatus.state === "online"
      ? `🟢 ONLINE (${colabStatus.gpu || "GPU"} · ${shortModelLabel(colabStatus.model)})`
      : isRunningPhase
        ? `🟡 ${autoState.message || "Uruchamiam Colab…"} (${autoState.pct}%)`
        : isAuthed
          ? "⚡ Gotowy do samo-uruchamiania (1 klik / auto-start)"
          : "🔑 Wymaga jednorazowego połączenia konta Google";

  return (
    <div
      style={{
        marginTop: compact ? 8 : 10,
        marginBottom: compact ? 8 : 10,
        padding: compact ? "10px 11px" : "12px 14px",
        borderRadius: 12,
        border: colabStatus.state === "online" ? "1px solid rgba(34,197,94,0.45)" : "1px solid rgba(56,189,248,0.34)",
        background: "rgba(10, 18, 34, 0.72)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 700, fontSize: compact ? 13 : 14, color: "#e0f2fe" }}>
          🚀 Google Colab GPU — w pełni autonomiczny
        </div>
        <span style={{ fontSize: 12, fontWeight: 600, color: colabStatus.state === "online" ? "#4ade80" : "#93c5fd" }}>
          {statusBadge}
        </span>
      </div>

      <div className="muted" style={{ fontSize: 12, lineHeight: 1.4 }}>
        {colabStatus.state === "online"
          ? `Połączono (${selectedModelMeta.label}). Możesz pisać i rozmawiać na żywo!`
          : isAuthed
            ? `Konto Google podłączone${autoStart ? " · uruchamia się automatycznie w tle" : ""}. Kliknij start — możesz wyjść z aplikacji podczas ładowania.`
            : "Podłącz raz konto Google poniżej (plik token.json), a potem Colab uruchamia się już sam bez Twojego udziału."}
      </div>

      {/* Pasek postępu podczas samo-uruchamiania */}
      {isRunningPhase && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ width: "100%", height: 7, borderRadius: 99, background: "rgba(148,163,184,0.22)", overflow: "hidden" }}>
            <div
              style={{
                width: `${Math.max(8, Math.min(100, autoState.pct))}%`,
                height: "100%",
                background: "linear-gradient(90deg, #38bdf8, #22c55e)",
                transition: "width 0.35s ease",
              }}
            />
          </div>
          <div style={{ fontSize: 11.5, color: "#7dd3fc" }}>
            ⚡ Ładowanie działa w tle — możesz wyjść z ustawień lub przełączyć aplikację (dokończy automatycznie po powrocie).
          </div>
        </div>
      )}

      {/* Główne przyciski 1-klik (prosto i czytelnie) */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          className="btn primary"
          disabled={Boolean(busy) || isRunningPhase}
          onClick={() => void handleStartAndConnect()}
          style={{ flex: "1 1 180px", marginTop: 0, fontSize: 12.5, minHeight: 44 }}
        >
          {busy === "start" || isRunningPhase
            ? `⏳ Ładuję w tle… (${autoState.pct || 10}%)`
            : colabStatus.state === "online"
              ? "✓ Colab gotowy (sprawdź / przełącz)"
              : "🚀 Uruchom Colab GPU (1 klik)"}
        </button>

        {isRunningPhase && onClosePanel && (
          <button
            type="button"
            className="btn"
            onClick={onClosePanel}
            style={{
              flex: "1 1 150px",
              marginTop: 0,
              fontSize: 12,
              minHeight: 44,
              borderColor: "rgba(56,189,248,0.55)",
              color: "#7dd3fc",
            }}
          >
            ↩ Wróć do czatu (ładuj w tle)
          </button>
        )}

        {(colabStatus.state === "online" || Boolean(store.settings.colabActiveRuntimeName)) && (
          <button
            type="button"
            className="btn"
            disabled={Boolean(busy)}
            onClick={() => void handleStop()}
            style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12, borderColor: "rgba(248,113,113,0.45)", color: "#fca5a5" }}
          >
            {busy === "stop" ? "⏳ Wyłączam…" : "⏹ Zatrzymaj GPU"}
          </button>
        )}

        {!isAuthed && (
          <button
            type="button"
            className="btn"
            onClick={() => setShowAuthBox((v) => !v)}
            style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12 }}
          >
            {showAuthBox ? "▲ Ukryj logowanie" : "🔑 Połącz konto Google"}
          </button>
        )}
      </div>

      {/* Opcje modelu, karty GPU, auto-startu i konta — zwinięte dla prostoty */}
      <details style={{ marginTop: 2 }}>
        <summary className="muted" style={{ cursor: "pointer", fontSize: 12, padding: "4px 0" }}>
          ⚙ Zmień model, kartę GPU, auto-start lub konto Google ▾
        </summary>
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <div style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "repeat(auto-fit, minmax(150px, 1fr))", gap: 6 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "#94a3b8" }}>
              Karta GPU
              <select
                value={gpu}
                onChange={(e) => handleGpuChange(e.target.value as ColabGpuTarget)}
                style={{ fontSize: 12, padding: "6px 8px", borderRadius: 8, minHeight: 44 }}
              >
                <option value="AUTO">✨ AUTO (L4 → A100 → T4)</option>
                <option value="L4">⚡ NVIDIA L4 (24 GB · ~4.8 CU/h)</option>
                <option value="A100">👑 NVIDIA A100 (40/80 GB · 35B/70B)</option>
                <option value="T4">💚 NVIDIA T4 (16 GB · ~1.9 CU/h)</option>
                <option value="H100">🚀 NVIDIA H100 (80 GB · turbo)</option>
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "#94a3b8" }}>
              Model AI
              <select
                value={model}
                onChange={(e) => handleModelChange(e.target.value)}
                style={{ fontSize: 12, padding: "6px 8px", borderRadius: 8, minHeight: 44 }}
              >
                {COLAB_AUTO_MODEL_CATALOG.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.badge} {m.label}
                  </option>
                ))}
              </select>
            </label>

            {!compact && (
              <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "#94a3b8" }}>
                Auto-wyłączanie (oszczędzaj CU)
                <select
                  value={idleMin}
                  onChange={(e) => handleIdleChange(Number(e.target.value))}
                  style={{ fontSize: 12, padding: "6px 8px", borderRadius: 8, minHeight: 44 }}
                >
                  <option value={20}>Po 20 min ciszy</option>
                  <option value={45}>Po 45 min ciszy (zalecane)</option>
                  <option value={90}>Po 90 min ciszy</option>
                  <option value={180}>Po 3 godzinach</option>
                </select>
              </label>
            )}
          </div>

          <div className="muted" style={{ fontSize: 11.5 }}>
            {selectedModelMeta.badge} {selectedModelMeta.tagline}
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn"
              onClick={handleAutoStartToggle}
              style={{
                width: "auto",
                marginTop: 0,
                minHeight: 44,
                fontSize: 12,
                borderColor: autoStart ? "rgba(34,197,94,0.5)" : undefined,
                color: autoStart ? "#86efac" : undefined,
              }}
            >
              {autoStart ? "⚡ Auto-start: WŁ." : "⚡ Auto-start: WYŁ."}
            </button>

            {!compact && (
              <button
                type="button"
                className="btn"
                disabled={Boolean(busy)}
                onClick={() => void handleCheckAccount()}
                style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12 }}
              >
                {busy === "check" ? "⏳…" : "🔍 Sprawdź konto"}
              </button>
            )}

            {isAuthed && (
              <button
                type="button"
                className="btn"
                disabled={Boolean(busy)}
                onClick={() => void handleSyncKeysFromGoogle(false)}
                style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12 }}
              >
                {busy === "sync" ? "⏳ Pobieram…" : "🔑 Pobierz Modal i klucze z Google"}
              </button>
            )}

            <button
              type="button"
              className="btn"
              onClick={() => setShowAuthBox((v) => !v)}
              style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12 }}
            >
              {showAuthBox ? "▲ Ukryj logowanie Google" : isAuthed ? "🔑 Zmień konto Google ✓" : "🔑 Połącz konto Google"}
            </button>
          </div>
        </div>
      </details>

      {/* Zwijalny panel jednorazowego logowania do Google Colab API / CLI */}
      {showAuthBox && (
        <div
          style={{
            marginTop: 4,
            padding: 10,
            borderRadius: 10,
            background: "rgba(2, 6, 23, 0.72)",
            border: "1px solid rgba(148,163,184,0.22)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 600, color: "#bae6fd" }}>
            🔑 Jednorazowe logowanie do oficjalnego Google Colab API (bez otwierania przeglądarki na co dzień)
          </div>

          {isDesktop && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void handleImportLocalDesktopToken()}>
                📥 Wykryj lokalny token Ubuntu (colab-cli / gcloud)
              </button>
              {!cliStatus?.installed && (
                <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void handleInstallCli()}>
                  {busy === "cli-install" ? "⏳ Instaluję…" : "📦 Zainstaluj Colab CLI"}
                </button>
              )}
              {cliStatus?.installed && (
                <span className="muted" style={{ fontSize: 11 }}>
                  {cliStatus.signedIn ? "🟢 Colab CLI zalogowany" : "ℹ Colab CLI zainstalowany — zaloguj raz: `colab sessions`"}
                </span>
              )}
            </div>
          )}

          {/* Szybki 1-klik import token.json (działa na Android APK i Ubuntu!) */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="muted" style={{ fontSize: 11.5 }}>
              <b>Najszybciej (Android & Ubuntu):</b> wybierz plik <code>colab-token.json</code> / <code>token.json</code> (albo wklej jego treść poniżej — JARVIS sam odświeża token na stałe):
            </span>
            <input
              ref={tokenFileInputRef}
              type="file"
              accept=".json,.txt,application/json,text/plain,*/*"
              onChange={(e) => void handleTokenFilePick(e)}
              style={{ display: "none" }}
            />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn primary"
                onClick={() => tokenFileInputRef.current?.click()}
                style={{ fontSize: 12.5, minHeight: 44, padding: "8px 14px" }}
              >
                📂 Wybierz plik token.json
              </button>
              <input
                type="text"
                value={quotaProject}
                onChange={(e) => {
                  setQuotaProject(e.target.value);
                  store.setSettings({ colabQuotaProject: e.target.value.trim() });
                }}
                placeholder="ID projektu GCP (np. moj-projekt-123)"
                spellCheck={false}
                style={{ flex: "1 1 200px", fontSize: 12, padding: "8px 10px", minHeight: 44, borderRadius: 8 }}
              />
            </div>
            <textarea
              rows={2}
              value={tokenJsonInput}
              onChange={(e) => setTokenJsonInput(e.target.value)}
              placeholder='Lub wklej JSON: {"client_id":"...","client_secret":"...","refresh_token":"1//..."}'
              spellCheck={false}
              style={{ fontSize: 11.5, fontFamily: "monospace", padding: 6, borderRadius: 8 }}
            />
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn primary"
                disabled={!tokenJsonInput.trim()}
                onClick={handleImportTokenJson}
                style={{ fontSize: 12, minHeight: 44 }}
              >
                ✅ Zapisz wklejony token Google Colab
              </button>
            </div>
          </div>

          {/* Alternatywnie: bezpośredni przepływ Google OAuth 2.0 (Client ID + Secret) */}
          <details style={{ marginTop: 2 }}>
            <summary style={{ cursor: "pointer", fontSize: 11.5, color: "#93c5fd" }}>
              Albo zaloguj bezpośrednio przez własne Google OAuth Client ID / Secret
            </summary>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
              <input
                type="text"
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  store.setSettings({ colabOAuthClientId: e.target.value.trim() });
                }}
                placeholder="Google OAuth Client ID (…apps.googleusercontent.com)"
                spellCheck={false}
                style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8 }}
              />
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => {
                  setClientSecret(e.target.value);
                  store.setSettings({ colabOAuthClientSecret: e.target.value.trim() });
                }}
                placeholder="Google OAuth Client Secret (opcjonalny dla Android/Desktop)"
                spellCheck={false}
                style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8 }}
              />
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {isDesktop ? (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={Boolean(busy)}
                    onClick={() => void handleDesktopOAuthLoopback()}
                    style={{ fontSize: 12 }}
                  >
                    🔐 Zaloguj Google Colab (1-klik Ubuntu)
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={handleOpenManualOAuth} style={{ fontSize: 12 }}>
                    🌐 1. Otwórz zgodę Google (zakres colaboratory)
                  </button>
                )}
              </div>
              {!isDesktop && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={oauthCodeInput}
                    onChange={(e) => setOauthCodeInput(e.target.value)}
                    placeholder="2. Wklej kod autoryzacji albo cały URL localhost:8085/?code=…"
                    spellCheck={false}
                    style={{ flex: "1 1 200px", fontSize: 12, padding: "5px 8px", borderRadius: 8 }}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    disabled={Boolean(busy) || !oauthCodeInput.trim()}
                    onClick={() => void handleExchangeManualCode()}
                    style={{ fontSize: 12 }}
                  >
                    ✅ Zakończ logowanie
                  </button>
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {/* Informacja zwrotna / lista wykrytych zasobów */}
      {(feedback || autoState.message) && (
        <div
          className="muted"
          style={{
            fontSize: 11.5,
            color: autoState.phase === "error" || feedback.startsWith("❌") ? "#fca5a5" : "#cbd5e1",
            wordBreak: "break-word",
          }}
        >
          {feedback || autoState.message}
        </div>
      )}

      {accountInfo?.ok && accountInfo.runtimes.length > 0 && !compact && (
        <div className="muted" style={{ fontSize: 11 }}>
          Aktywne maszyny Colab:{" "}
          {accountInfo.runtimes.map((r) => `${r.accelerator || "CPU"} (${r.name.split("/").pop()})`).join(", ")}
        </div>
      )}
    </div>
  );
}
