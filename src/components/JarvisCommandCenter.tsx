import { useCallback, useEffect, useState } from "react";
import {
  getSupervisorState,
  pauseAutonomousSupervisor,
  repairAutonomousSystem,
  resumeAutonomousSupervisor,
  setAutoStopIdleResources,
  setSmartCuSaverEnabled,
  setSupervisorAutonomyProfile,
  startAutonomousSupervisor,
  stopAutonomousSupervisor,
  subscribeAutonomousSupervisor,
  switchSupervisorProvider,
  triggerGlobalEmergencyStop,
  type SupervisorState,
} from "../lib/autonomousSupervisor";
import {
  getEnginesSnapshot,
  getLiveConversationTopology,
  refreshAllEnginesStatus,
  restartManagedEngine,
  startManagedEngine,
  stopManagedEngine,
  subscribeEngineManager,
  type ManagedEngineState,
} from "../lib/engineManager";
import type { SupervisorProfile } from "../lib/permissions";
import {
  COLAB_AUTO_MODEL_CATALOG,
  getColabAutoState,
  getLastWorkingColabConfig,
  recoverColabTunnelIfRuntimeAlive,
  repairColabConnectionOneClick,
  startAndConnectColabAuto,
  stopActiveColabRuntime,
  subscribeColabAutoState,
  type ColabAutoState,
  type ColabGpuTarget,
} from "../lib/colabAutoLauncher";
import {
  clearManualColabCalibration,
  getColabBudgetConfig,
  getColabUsageSummary,
  setActualColabBalance,
  setColabBudgetConfig,
  setColabGpuRateManual,
  subscribeColabTelemetry,
  syncColabBalanceFromCli,
  type ColabGpuKey,
  type ColabUsageSummary,
} from "../lib/colabTelemetry";
import {
  buildKaggleBatchScript,
  checkKaggleAvailability,
  clearStoredKaggleCredentials,
  collectKaggleJobArtifacts,
  configureKaggleCredentials,
  getActiveKaggleTransportBadge,
  getKaggleQueueSummary,
  KAGGLE_BATCH_TEMPLATES,
  pollKaggleJob,
  resumeInterruptedKaggleJob,
  submitKaggleJob,
  subscribeKaggleProvider,
  syncKaggleCredentialsFromPairedHost,
} from "../lib/kaggleProvider";
import {
  getGlobalCostLedgerSummary,
  setCostOptimizationMode,
  subscribeGlobalCostLedger,
  type CostOptimizationMode,
} from "../lib/globalCostLedger";
import {
  getIntelligenceMeshSnapshot,
  routeWorkloadToMeshProvider,
  subscribeIntelligenceMesh,
  type MeshProviderId,
} from "../lib/intelligenceMesh";
import {
  getSessionCoordinatorSnapshot,
  subscribeSessionCoordinator,
} from "../lib/sessionCoordinator";
import {
  applyStagedUpdateNow,
  getAutoUpdaterState,
  rollbackPreviousVersionNow,
  runAutoUpdateCycle,
  subscribeAutoUpdater,
  type AutoUpdaterState,
} from "../lib/autoUpdater";
import { getDesktopRollbackStatus, installVerifiedDebWithUserConfirmation } from "../lib/updater";
import {
  applyHostMagicPairInput,
  buildHostMagicPairLink,
  clearHostBridgeEndpoints,
  connectDirectCloudTunnelOneClick,
  getHostBridgeConfig,
  resolveActiveHostBridge,
  subscribeHostBridge,
  type HostBridgeConfig,
  type HostBridgeResolution,
} from "../lib/hostBridgeResolver";
import {
  checkGithubApkUpdate,
  openLatestApkDownload,
  type GithubApkReleaseInfo,
} from "../lib/githubReleaseUpdater";
import {
  isDesktop,
  openOnPc,
  probeBrowserAwarenessOnPc,
  type BrowserAwarenessSnapshot,
} from "../lib/desktop";
import { JARVIS_VERSION } from "../lib/selfManifest";
import { CHANGELOG } from "../lib/changelog";
import { store } from "../lib/store";
import { toast } from "../lib/toast";
import { AutonomyOperatorDeck } from "./AutonomyOperatorDeck";
import "../styles/commandCenter.css";

const COLAB_11_STEPS = [
  "1. Sprawdzenie uwierzytelnienia Google",
  "2. Wykrycie istniejących runtime'ów",
  "3. Ponowne użycie działającego runtime'u",
  "4. Uruchomienie dozwolonego GPU runtime'u",
  "5. Otwarcie notebooka JARVIS LIVE",
  "6. Oczekiwanie na gotowość GPU",
  "7. Start serwera i tunelu",
  "8. Odbiór danych parowania",
  "9. Podłączenie Mózgu, STT i TTS",
  "10. Weryfikacja rzeczywistej odpowiedzi",
  "11. READY — pełna gotowość",
] as const;

export interface JarvisCommandCenterProps {
  onOpenLive?: () => void;
  onOpenCloudControl?: () => void;
  onOpenSettings?: () => void;
  onOpenForge?: () => void;
  onOpenIntegrations?: () => void;
  onOpenStarkBrief?: () => void;
}

function normalizeGpuTarget(g?: string | null): ColabGpuTarget {
  const u = String(g || "").toUpperCase();
  if (u.indexOf("A100") >= 0) return "A100";
  if (u.indexOf("H100") >= 0) return "H100";
  if (u.indexOf("L4") >= 0) return "L4";
  if (u.indexOf("T4") >= 0) return "T4";
  return "AUTO";
}

function formatDurationMs(startedAt?: number | null): string {
  if (!startedAt || startedAt <= 0) return "—";
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

export default function JarvisCommandCenter({
  onOpenLive,
  onOpenCloudControl,
  onOpenSettings,
  onOpenForge,
  onOpenIntegrations,
  onOpenStarkBrief,
}: JarvisCommandCenterProps) {
  const [supervisor, setSupervisor] = useState<SupervisorState>(() => getSupervisorState());
  const [engines, setEngines] = useState<ManagedEngineState[]>(() => getEnginesSnapshot());
  const [colabAuto, setColabAuto] = useState<ColabAutoState>(() => getColabAutoState());
  const [colabSummary, setColabSummary] = useState<ColabUsageSummary>(() =>
    getColabUsageSummary(store.settings.modalUrl),
  );
  const [updaterState, setUpdaterState] = useState<AutoUpdaterState>(() => getAutoUpdaterState());
  const [updateMode, setUpdateMode] = useState<"auto" | "stage" | "notify">(
    () => (store.settings.autoUpdateMode as "auto" | "stage" | "notify") || "auto",
  );
  const [gpuTarget, setGpuTarget] = useState<ColabGpuTarget>(() =>
    normalizeGpuTarget(getLastWorkingColabConfig()?.gpu),
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    () => getLastWorkingColabConfig()?.model || COLAB_AUTO_MODEL_CATALOG[0]?.id || "Qwen/Qwen2.5-14B-Instruct",
  );
  const [manualCuInput, setManualCuInput] = useState<string>("");
  const [autoStopPct, setAutoStopPct] = useState<number>(() => getColabBudgetConfig().autoStopAtPct || 0);
  const [kaggleQueue, setKaggleQueue] = useState(() => getKaggleQueueSummary());
  const [kaggleTransport, setKaggleTransport] = useState(() => getActiveKaggleTransportBadge());
  const [kaggleCredInput, setKaggleCredInput] = useState<string>("");
  const [kaggleUserInput, setKaggleUserInput] = useState<string>(
    () => getKaggleQueueSummary().auth.username || store.settings.kaggleUsername || "",
  );
  const [kaggleTemplateId, setKaggleTemplateId] = useState<string>(
    () => KAGGLE_BATCH_TEMPLATES[0]?.id || "gpu_health_probe",
  );
  const [kaggleJobTitle, setKaggleJobTitle] = useState<string>("");
  const [kaggleBusy, setKaggleBusy] = useState<boolean>(false);
  const [kaggleAvail, setKaggleAvail] = useState<string>("Sprawdzanie...");
  const [costLedger, setCostLedger] = useState(() => getGlobalCostLedgerSummary());
  const [meshSnap, setMeshSnap] = useState(() => getIntelligenceMeshSnapshot());
  const [sessionCoord, setSessionCoord] = useState(() => getSessionCoordinatorSnapshot());
  const [gpuRateInput, setGpuRateInput] = useState<string>("");
  const [boundedTestMin, setBoundedTestMin] = useState<number>(45);
  const [switchTarget, setSwitchTarget] = useState<MeshProviderId>(
    () => getSessionCoordinatorSnapshot().activeProvider || "modal",
  );
  const [meshRoutePreview, setMeshRoutePreview] = useState(() => routeWorkloadToMeshProvider("live_conversation"));

  useEffect(() => {
    const syncKaggleState = () => {
      const next = getKaggleQueueSummary();
      setKaggleQueue(next);
      setKaggleTransport(getActiveKaggleTransportBadge());
      if (next.auth.username) {
        setKaggleUserInput((prev) => prev || next.auth.username);
      }
    };
    const unsubKaggle = subscribeKaggleProvider(syncKaggleState);
    const unsubCost = subscribeGlobalCostLedger(() => {
      setCostLedger(getGlobalCostLedgerSummary());
      setMeshRoutePreview(routeWorkloadToMeshProvider("live_conversation"));
    });
    const unsubMesh = subscribeIntelligenceMesh(() => {
      setMeshSnap(getIntelligenceMeshSnapshot());
      setMeshRoutePreview(routeWorkloadToMeshProvider("live_conversation"));
    });
    const unsubCoord = subscribeSessionCoordinator(() => setSessionCoord(getSessionCoordinatorSnapshot()));
    void checkKaggleAvailability()
      .then((res) => {
        setKaggleTransport(getActiveKaggleTransportBadge());
        if (res.username) {
          setKaggleUserInput((prev) => prev || res.username);
        }
        setKaggleAvail(
          res.authenticated
            ? `Gotowy (@${res.username || "kaggle"} · ${res.authMethod}${res.backend ? ` · ${res.backend}` : ""})`
            : res.error || "Wymaga tokenu KGAT_… lub kaggle.json",
        );
      })
      .catch(() => setKaggleAvail("Sprawdź połączenie lub wklej token KGAT_…"));
    return () => {
      unsubKaggle();
      unsubCost();
      unsubMesh();
      unsubCoord();
    };
  }, []);
  const [rollbackAvailable, setRollbackAvailable] = useState<boolean>(false);
  const [debConfirmOpen, setDebConfirmOpen] = useState<boolean>(false);
  const [busyTag, setBusyTag] = useState<string>("");
  const [bridgeConfig, setBridgeConfig] = useState<HostBridgeConfig>(() => getHostBridgeConfig());
  const [bridgeRes, setBridgeRes] = useState<HostBridgeResolution | null>(null);
  const [pairOrTunnelInput, setPairOrTunnelInput] = useState<string>("");
  const [apkRelease, setApkRelease] = useState<GithubApkReleaseInfo | null>(null);
  const [browserRadar, setBrowserRadar] = useState<BrowserAwarenessSnapshot | null>(null);

  useEffect(() => {
    void probeBrowserAwarenessOnPc()
      .then((snap) => setBrowserRadar(snap))
      .catch(() => {});
    const offBridge = subscribeHostBridge((cfg) => {
      setBridgeConfig(cfg);
      setKaggleTransport(getActiveKaggleTransportBadge());
    });
    void resolveActiveHostBridge()
      .then((r) => {
        setBridgeRes(r);
        setKaggleTransport(getActiveKaggleTransportBadge());
      })
      .catch(() => {});
    return () => {
      offBridge();
    };
  }, []);

  const topology = getLiveConversationTopology();
  const lastColab = getLastWorkingColabConfig();
  const stepIdx = colabAuto.stepIndex ?? 0;

  const refreshAll = useCallback(async () => {
    setBusyTag("refresh");
    try {
      await Promise.all([
        refreshAllEnginesStatus(4000).catch(() => []),
        syncColabBalanceFromCli().catch(() => null),
        getDesktopRollbackStatus()
          .then((rb) => setRollbackAvailable(Boolean(rb?.available)))
          .catch(() => {}),
      ]);
      setColabSummary(getColabUsageSummary(store.settings.modalUrl));
    } finally {
      setBusyTag("");
    }
  }, []);

  useEffect(() => {
    const offSup = subscribeAutonomousSupervisor(setSupervisor);
    const offEng = subscribeEngineManager(setEngines);
    const offColabAuto = subscribeColabAutoState(setColabAuto);
    const offColabTel = subscribeColabTelemetry(() => {
      setColabSummary(getColabUsageSummary(store.settings.modalUrl));
    });
    const offUpd = subscribeAutoUpdater(setUpdaterState);
    void getDesktopRollbackStatus()
      .then((rb) => setRollbackAvailable(Boolean(rb?.available)))
      .catch(() => {});
    return () => {
      offSup();
      offEng();
      offColabAuto();
      offColabTel();
      offUpd();
    };
  }, []);

  const handleProfileChange = (profile: SupervisorProfile) => {
    setSupervisorAutonomyProfile(profile);
    toast(`🛡 Profil autonomii: ${profile}`);
  };

  const handleSaveManualCu = () => {
    const parsed = Number(manualCuInput.replace(",", ".").trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      toast("⚠ Wpisz prawidłową liczbę Compute Units (np. 120)");
      return;
    }
    setActualColabBalance(parsed);
    setManualCuInput("");
    setColabSummary(getColabUsageSummary(store.settings.modalUrl));
    toast(`✅ Zapisano ręczną kalibrację salda Colab: ${parsed} CU`);
  };

  const handleUpdateModeChange = (mode: "auto" | "stage" | "notify") => {
    setUpdateMode(mode);
    store.setSettings({ autoUpdateMode: mode });
    toast(
      `🔄 Tryb aktualizacji: ${
        mode === "auto"
          ? "Automatyczny"
          : mode === "stage"
            ? "Przygotuj w tle (Stage)"
            : "Tylko powiadomienia"
      }`,
    );
  };

  const colabSourceLabel =
    colabSummary.balanceSource === "cli_real"
      ? "CLI (prawdziwe)"
      : colabSummary.balanceSource === "manual"
        ? "Ręczna kalibracja"
        : colabSummary.balanceSource === "configured_budget"
          ? "Lokalna estymacja"
          : "UNKNOWN";

  const stagedDebPath =
    updaterState.stagedFilePath && updaterState.stagedFilePath.endsWith(".deb")
      ? updaterState.stagedFilePath
      : null;

  const updaterStatusText =
    updaterState.lastError ||
    (updaterState.phase === "staged"
      ? "Przygotowano w tle — gotowe do instalacji"
      : updaterState.phase === "up_to_date"
        ? "Najnowsza wersja zainstalowana"
        : "Gotowy");

  return (
    <div className="cc-page" role="region" aria-label="JARVIS Command Center">
      <header className="cc-header">
        <div>
          <h1 className="cc-title">JARVIS COMMAND CENTER 3.0</h1>
          <p className="cc-subtitle">
            Centralne zarządzanie autonomią, wszystkimi 9 silnikami AI/GPU, Google Colab Compute Units i Auto Update 3.0
          </p>
        </div>
        <div className="cc-header-actions">
          <span
            className={`cc-badge ${
              supervisor.mode === "ACTIVE" ? "ok" : supervisor.mode === "PAUSED" ? "PAUSED" : "STOPPED"
            }`}
          >
            Nadzorca: {supervisor.mode} · {supervisor.profile}
          </span>
          <span className="cc-badge ok">RiskGuard: AKTYWNY</span>
          <button type="button" className="cc-btn" disabled={busyTag === "refresh"} onClick={() => void refreshAll()}>
            {busyTag === "refresh" ? "⏳ Odświeżam…" : "🔄 Odśwież statusy"}
          </button>
          {supervisor.mode !== "PAUSED" ? (
            <button
              type="button"
              className="cc-btn warn"
              onClick={() => {
                pauseAutonomousSupervisor("Pauza z JARVIS Command Center");
                toast("⏸ Pauza autonomii");
              }}
            >
              PAUZA
            </button>
          ) : (
            <button
              type="button"
              className="cc-btn primary"
              onClick={() => {
                resumeAutonomousSupervisor();
                toast("▶ Wznowiono autonomię");
              }}
            >
              WZNÓW
            </button>
          )}
          <button
            type="button"
            className="cc-btn danger"
            onClick={() => {
              void triggerGlobalEmergencyStop({ stopAllEngines: true, reason: "Globalny STOP z Command Center" });
              toast("🛑 STOP — zatrzymano autonomię i wszystkie silniki");
            }}
          >
            STOP
          </button>
          {onOpenLive && (
            <button
              type="button"
              className="cc-btn primary"
              onClick={() => {
                void startAutonomousSupervisor();
                onOpenLive();
              }}
            >
              🎙 START JARVIS LIVE
            </button>
          )}
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              void startAutonomousSupervisor().then(() => toast("▶ Supervisor uruchomiony"));
            }}
          >
            START
          </button>
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              if (supervisor.mode === "PAUSED") {
                resumeAutonomousSupervisor();
                toast("▶ Wznowiono autonomię");
              } else {
                pauseAutonomousSupervisor();
                toast("⏸ Wstrzymano autonomię");
              }
            }}
          >
            {supervisor.mode === "PAUSED" ? "WZNÓW" : "PAUZA / WZNÓW"}
          </button>
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              void repairAutonomousSystem().then((res) => toast(`🛠 ${res.diagnostics.summary}`));
            }}
          >
            NAPRAW
          </button>
          <select
            aria-label="Docelowy dostawca Live"
            className="cc-select"
            value={switchTarget}
            onChange={(e) => setSwitchTarget(e.target.value as MeshProviderId)}
          >
            <option value="modal">modal</option>
            <option value="colab">colab</option>
            <option value="gemini">gemini</option>
            <option value="ollama">ollama</option>
            <option value="cloud-free">cloud-free</option>
            <option value="local-device">local-device</option>
          </select>
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              void switchSupervisorProvider(switchTarget).then((res) =>
                toast(res.ok ? `🔄 Aktywny dostawca: ${res.activeProvider}` : `⚠ ${res.error || "Odmowa przełączenia"}`),
              );
            }}
          >
            PRZEŁĄCZ DOSTAWCĘ
          </button>
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              void stopAutonomousSupervisor({ reason: "Ręczny STOP z Command Center" }).then(() =>
                toast("⏹ Supervisor zatrzymany"),
              );
            }}
          >
            SUPERVISOR STOP
          </button>
          <button
            type="button"
            className="cc-btn danger"
            onClick={() => {
              void triggerGlobalEmergencyStop().then(() => toast("🛑 AWARYJNY STOP wykonany"));
            }}
          >
            AWARYJNY STOP
          </button>
          {onOpenStarkBrief && (
            <button type="button" className="cc-btn primary" onClick={onOpenStarkBrief}>
              ⚡ Odprawa HUD
            </button>
          )}
          {onOpenCloudControl && (
            <button type="button" className="cc-btn" onClick={onOpenCloudControl}>
              ☁ Cloud &amp; Tailscale
            </button>
          )}
          {onOpenSettings && (
            <button type="button" className="cc-btn" onClick={onOpenSettings}>
              ⚙ Ustawienia
            </button>
          )}
        </div>
      </header>

      {/* SEKCJA 1: AUTONOMOUS SUPERVISOR */}
      <section className="cc-panel" aria-label="Autonomous Supervisor">
        <div className="cc-panel-title">
          <span>1. Autonomous Supervisor &amp; RiskGuard</span>
          <span>
            Ostatni sprawny: {supervisor.lastWorkingModels?.general?.model || lastColab?.model || "brak"}
          </span>
        </div>

        <div className="cc-btn-row" role="group" aria-label="Profil autonomii">
          {(["SAFE", "OPERATOR", "AUTONOMOUS"] as SupervisorProfile[]).map((p) => (
            <button
              key={p}
              type="button"
              className={`cc-btn ${supervisor.profile === p ? "active" : ""}`}
              aria-pressed={supervisor.profile === p}
              onClick={() => handleProfileChange(p)}
            >
              {p === "SAFE"
                ? "SAFE (tylko odczyt)"
                : p === "OPERATOR"
                  ? "OPERATOR (zatwierdzone)"
                  : "AUTONOMOUS (maks. w granicach)"}
            </button>
          ))}
        </div>

        <div className="cc-btn-row">
          <button
            type="button"
            className={`cc-btn ${supervisor.smartCuSaver ? "active" : ""}`}
            aria-pressed={supervisor.smartCuSaver}
            onClick={() => {
              const next = !supervisor.smartCuSaver;
              setSmartCuSaverEnabled(next);
              toast(next ? "🌱 Smart CU Saver włączony" : "⚡ Smart CU Saver wyłączony");
            }}
          >
            Smart CU Saver: {supervisor.smartCuSaver ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className={`cc-btn ${supervisor.autoStopIdleResources ? "active" : ""}`}
            aria-pressed={supervisor.autoStopIdleResources}
            onClick={() => {
              const next = !supervisor.autoStopIdleResources;
              setAutoStopIdleResources(next);
              toast(next ? "🌙 Auto-stop bezczynnych GPU włączony" : "🔥 Auto-stop bezczynnych GPU wyłączony");
            }}
          >
            Auto-stop bezczynnych GPU: {supervisor.autoStopIdleResources ? "ON" : "OFF"}
          </button>
          <span className="cc-badge ok">
            🛡 RiskGuard: operacje destrukcyjne, płatności, wiadomości i zmiany bezpieczeństwa wymagają zatwierdzenia
          </span>
        </div>

        <div className="cc-log-list" aria-label="Raport działań nadzorcy">
          {supervisor.actions.length === 0 ? (
            <div>Brak zarejestrowanych zdarzeń nadzorcy w tej sesji.</div>
          ) : (
            supervisor.actions.slice(0, 8).map((ev) => (
              <div key={ev.id}>
                [{new Date(ev.at).toLocaleTimeString()}] [{ev.engineId || ev.kind}] {ev.summary}
              </div>
            ))
          )}
        </div>
      </section>

      {/* SEKCJA 1B: GEMINI AI STUDIO & DARMOWA SIATKA AUTONOMII (0 USD MESH) */}
      <section className="cc-panel" aria-label="Gemini AI Studio i Darmowa Siatka Autonomii 0 USD Mesh">
        <div className="cc-panel-title">
          <span>⚡ Gemini AI Studio &amp; Darmowa Siatka Autonomii (0 USD Mesh)</span>
          <span className={`cc-badge ${store.settings.keys?.gemini?.trim() || colabAuto.phase === "ready" ? "ok" : "BUSY"}`}>
            {store.settings.keys?.gemini?.trim() ? "AI Studio GOTOWE (Flash → Flash-Lite)" : "Brak klucza AI Studio"}
          </span>
        </div>

        <div className="cc-grid-3">
          <div className="cc-card">
            <div className="cc-card-head">
              <strong>✨ Google AI Studio &amp; Multi-Key Mesh</strong>
              <span className={`cc-badge ${store.settings.keys?.gemini?.trim() ? "ok" : ""}`}>
                {store.settings.keys?.gemini?.trim() ? "SKONFIGUROWANO" : "NIEUSTAWIONE"}
              </span>
            </div>
            <div className="cc-kv-grid">
              <div>
                <span>Kaskada 429</span>
                <strong>Flash → Flash-Lite (0 USD)</strong>
              </div>
              <div>
                <span>Pula kluczy Forge</span>
                <strong>GEMINI_API_KEYS (auto-rotacja)</strong>
              </div>
            </div>
          </div>

          <div className="cc-card">
            <div className="cc-card-head">
              <strong>🆓 Darmowe &amp; Lokalne Silniki</strong>
              <span className="cc-badge ok">0 USD</span>
            </div>
            <div className="cc-kv-grid">
              <div>
                <span>Ollama / Colab GPU</span>
                <strong>
                  {store.settings.ollamaUrl?.trim() ? "Ollama ON" : "Ollama OFF"} ·{" "}
                  {colabAuto.phase === "ready" ? `Colab ${colabAuto.gpu || "GPU"}` : "Colab OFF"}
                </strong>
              </div>
              <div>
                <span>Cloud Free APIs</span>
                <strong>
                  {[
                    store.settings.keys?.groq?.trim() ? "Groq" : null,
                    store.settings.keys?.openrouter?.trim() ? "OpenRouter :free" : null,
                    store.settings.keys?.cerebras?.trim() ? "Cerebras" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "OpenRouter zero-key"}
                </strong>
              </div>
            </div>
          </div>

          <div className="cc-card">
            <div className="cc-card-head">
              <strong>🌐 Radar Ubuntu + BrowserBridge + Gemini Web</strong>
              <span className={`cc-badge ${browserRadar?.connected ? "ok" : "BUSY"}`}>
                {browserRadar ? browserRadar.session.toUpperCase() : "DESKTOP"}
              </span>
            </div>
            <div className="cc-kv-grid">
              <div>
                <span>Mostek przeglądarki</span>
                <strong>
                  {browserRadar?.connected
                    ? `${browserRadar.browser || "Połączono"} (${browserRadar.tabsCount} kart)`
                    : browserRadar?.runningBrowsers?.length
                      ? `Wykryto: ${browserRadar.runningBrowsers.map((b) => b.label).join(", ")}`
                      : "Niepodłączony"}
                </strong>
              </div>
              <div>
                <span>Stan Gemini Web</span>
                <strong>
                  {browserRadar?.geminiState === "generating"
                    ? "⚡ Generuje odpowiedź"
                    : browserRadar?.geminiState === "finished"
                      ? "✅ Zakończyło"
                      : browserRadar?.geminiState === "waiting_for_prompt"
                        ? "⏳ Oczekuje"
                        : browserRadar?.geminiState === "not_open"
                          ? "○ Nieotwarte"
                          : browserRadar?.geminiState === "unauthorized"
                            ? "🔒 Brak parowania"
                            : "⚠ Nie udało się potwierdzić"}
                </strong>
              </div>
            </div>
          </div>
        </div>

        <div className="cc-btn-row" style={{ marginTop: 10 }}>
          {onOpenForge && (
            <button type="button" className="cc-btn primary" onClick={onOpenForge}>
              ⚒ Zleć zadanie w Jarvis Forge (0 USD)
            </button>
          )}
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              const url = "https://aistudio.google.com";
              if (isDesktop()) {
                void openOnPc(url).then((msg) => toast(msg));
              } else if (typeof window !== "undefined") {
                window.open(url, "_blank", "noopener,noreferrer");
              }
            }}
          >
            ✨ Google AI Studio
          </button>
          {onOpenIntegrations && (
            <button type="button" className="cc-btn" onClick={onOpenIntegrations}>
              🔌 Paruj BrowserBridge
            </button>
          )}
          {onOpenStarkBrief && (
            <button type="button" className="cc-btn" onClick={onOpenStarkBrief}>
              ⚡ Odprawa HUD (Protokół Stark)
            </button>
          )}
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              void probeBrowserAwarenessOnPc().then((snap) => {
                setBrowserRadar(snap);
                toast(`Odświeżono radar przeglądarki (${snap.session.toUpperCase()}, Gemini: ${snap.geminiState})`);
              });
            }}
          >
            🔍 Sprawdź Gemini Web
          </button>
        </div>
      </section>

      <AutonomyOperatorDeck />

      {/* SEKCJA 2: ENGINE MANAGER (9 SILNIKÓW) */}
      <section className="cc-panel" aria-label="Engine Manager">
        <div className="cc-panel-title">
          <span>2. Engine Manager — 9 Silników i Separacja Ról Live</span>
          <span>Audio ≠ Mózg AI ≠ STT ≠ TTS</span>
        </div>

        <div className="cc-topology-strip">
          <div className="cc-topology-box">
            <small>AUDIO (Rozmowa)</small>
            <strong>{topology.audioEngineLabel}</strong>
            <div>{topology.liveEngineMode}</div>
          </div>
          <div className="cc-topology-box">
            <small>MÓZG AI (Rozumowanie)</small>
            <strong>{topology.brainLabel}</strong>
            <div>{topology.brainModel}</div>
          </div>
          <div className="cc-topology-box">
            <small>STT (Rozpoznawanie mowy)</small>
            <strong>{topology.sttEngineId}</strong>
            <div>{topology.sttModel}</div>
          </div>
          <div className="cc-topology-box">
            <small>TTS (Synteza głosu)</small>
            <strong>{topology.ttsEngineId}</strong>
            <div>{topology.ttsModel}</div>
          </div>
        </div>

        <div className="cc-engine-grid">
          {engines.map((eng) => (
            <article key={eng.id} className="cc-engine-card" data-engine-id={eng.id}>
              <div className="cc-engine-head">
                <strong>{eng.label}</strong>
                <span className={`cc-badge ${eng.status}`}>{eng.status}</span>
              </div>
              <div className="cc-engine-meta">
                <div>Model: <strong>{eng.model || "—"}</strong></div>
                <div>
                  GPU/VRAM:{" "}
                  <strong>
                    {eng.gpu
                      ? `${eng.gpu}${eng.vramTotalGb ? ` (${eng.vramUsedGb ?? "?"}/${eng.vramTotalGb} GB)` : ""}`
                      : "CPU / API"}
                  </strong>
                </div>
                <div>
                  Czas pracy: <strong>{formatDurationMs(eng.startedAt)}</strong> · Opóźnienie:{" "}
                  <strong>{eng.latencyMs != null ? `${eng.latencyMs} ms` : "—"}</strong>
                </div>
                <div>
                  Błędy: <strong>{eng.errorCount}</strong>
                  {eng.fallbackId ? ` · Zapas: ${eng.fallbackId}` : ""}
                </div>
                {eng.lastError && <div style={{ color: "#fca5a5" }}>⚠ {eng.lastError}</div>}
              </div>
              <div className="cc-btn-row" style={{ marginTop: "auto" }}>
                <button
                  type="button"
                  className="cc-btn primary"
                  disabled={eng.status === "READY" || eng.status === "STARTING"}
                  onClick={() => void startManagedEngine(eng.id)}
                >
                  START
                </button>
                <button
                  type="button"
                  className="cc-btn"
                  disabled={eng.status === "OFF"}
                  onClick={() => void stopManagedEngine(eng.id)}
                >
                  STOP
                </button>
                <button
                  type="button"
                  className="cc-btn warn"
                  onClick={() => void restartManagedEngine(eng.id)}
                >
                  RESTART
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* SEKCJA 3: GOOGLE COLAB — REAL CU BALANCE + 1-KLIK POŁĄCZENIE */}
      <div className="cc-grid-2">
        <section className="cc-panel" aria-label="Google Colab Compute Units">
          <div className="cc-panel-title">
            <span>3A. Google Colab — Prawdziwe Saldo Compute Units</span>
            <span
              className={`cc-badge ${
                colabSummary.balanceSource === "cli_real"
                  ? "ok"
                  : colabSummary.balanceSource === "unknown"
                    ? "ERROR"
                    : "BUSY"
              }`}
            >
              Źródło: {colabSourceLabel}
            </span>
          </div>

          <div className="cc-kv-grid">
            <div className="cc-kv-item">
              <span>Saldo:</span>
              <strong>{colabSummary.remainingPoolCu != null ? `${colabSummary.remainingPoolCu.toFixed(1)} CU` : "UNKNOWN"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Zużycie (CLI):</span>
              <strong>{colabSummary.realBurnRateCuPerHour != null ? `${colabSummary.realBurnRateCuPerHour.toFixed(2)} CU/h` : "— (brak z CLI)"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Pozostałe godziny:</span>
              <strong>{colabSummary.activeGpuHoursLeft != null ? `${colabSummary.activeGpuHoursLeft.toFixed(1)} h` : "—"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Aktywny GPU:</span>
              <strong>{colabSummary.activeSession?.gpu || colabAuto.gpu || lastColab?.gpu || "brak"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Aktywne runtime&apos;y:</span>
              <strong>{colabSummary.activeRuntimesCount ?? 0}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Przewidywane wyczerpanie:</span>
              <strong>{colabSummary.predictedExhaustionAt ? new Date(colabSummary.predictedExhaustionAt).toLocaleString() : "—"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Ostatnia synchronizacja:</span>
              <strong>{colabSummary.cliSyncedAt ? new Date(colabSummary.cliSyncedAt).toLocaleTimeString() : "nigdy"}</strong>
            </div>
            <div className="cc-kv-item">
              <span>Próg alarmowy:</span>
              <strong>
                {[25, 15, 10].map((pct) => (
                  <span
                    key={pct}
                    className={`cc-badge ${colabSummary.alarmThresholdTriggered != null && colabSummary.alarmThresholdTriggered <= pct ? "danger" : ""}`}
                    style={{ marginLeft: 4 }}
                  >
                    {pct}%
                  </span>
                ))}
              </strong>
            </div>
          </div>

          {(colabSummary.alarmThresholdTriggered != null || colabSummary.cliLastError) && (
            <div className="cc-badge danger" style={{ display: "flex", margin: "8px 0" }}>
              ⚠{" "}
              {colabSummary.cliLastError ||
                `Niskie saldo Colab Compute Units (próg ${colabSummary.alarmThresholdTriggered}%)`}
            </div>
          )}

          <div className="cc-btn-row">
            <button
              type="button"
              className="cc-btn primary"
              onClick={async () => {
                const res = await syncColabBalanceFromCli();
                setColabSummary(getColabUsageSummary(store.settings.modalUrl));
                toast(
                  res?.ok
                    ? `✅ Zsynchronizowano z colab usage: ${res.summary.remainingPoolCu ?? "UNKNOWN"} CU`
                    : "⚠ CLI niezalogowane lub niedostępne — stan UNKNOWN",
                );
              }}
            >
              🔄 Synchronizuj przez `colab usage`
            </button>
            <button
              type="button"
              className="cc-btn"
              onClick={() => {
                clearManualColabCalibration();
                setColabSummary(getColabUsageSummary(store.settings.modalUrl));
                toast("🧹 Wyczyszczono ręczną kalibrację (saldo CLI zachowane)");
              }}
            >
              Wyczyść ręczne dane
            </button>

            <div
              className="cc-grid-2"
              style={{ flexBasis: "100%", width: "100%", marginTop: 10 }}
              aria-label="Separacja źródeł CU Google Colab"
            >
              <div className="cc-card">
                <strong>Rzeczywiste saldo konta (CLI)</strong>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>
                  {colabSummary.envelopes.realAccountBalance.value !== null
                    ? `${colabSummary.envelopes.realAccountBalance.value.toFixed(2)} CU`
                    : "nieznane"}
                </div>
                <div className="cc-subtitle" style={{ marginTop: 4 }}>
                  {colabSummary.envelopes.realAccountBalance.stale ? "⚠ Wygasłe / nieaktualne" : "✓ Świeże"}
                  {colabSummary.envelopes.realAccountBalance.ageMs != null
                    ? ` · wiek ${Math.round(colabSummary.envelopes.realAccountBalance.ageMs / 60000)} min`
                    : ""}
                </div>
              </div>

              <div className="cc-card">
                <strong>Ręczna kalibracja · Lokalny budżet · Stawka GPU CU/h</strong>
                <div style={{ fontSize: 12, marginTop: 4, lineHeight: 1.5 }}>
                  <div>
                    Ręczna kalibracja:{" "}
                    <strong>
                      {colabSummary.envelopes.manualBalance.value !== null
                        ? `${colabSummary.envelopes.manualBalance.value.toFixed(2)} CU`
                        : "brak"}
                    </strong>
                  </div>
                  <div>
                    Lokalny budżet ochronny:{" "}
                    <strong>
                      {colabSummary.envelopes.localBudgetRemaining.value !== null
                        ? `${colabSummary.envelopes.localBudgetRemaining.value.toFixed(2)} CU`
                        : "nieograniczony lokalnie"}
                    </strong>
                    {" · "}Sesja:{" "}
                    <strong>{(colabSummary.envelopes.sessionSpent.value ?? 0).toFixed(2)} CU</strong>
                  </div>
                  <div>
                    Stawka GPU CU/h:{" "}
                    <strong>
                      {colabSummary.envelopes.activeGpuRate.value !== null
                        ? `${colabSummary.envelopes.activeGpuRate.value.toFixed(2)} CU/h`
                        : "nieznana"}
                    </strong>{" "}
                    ({colabSummary.envelopes.activeGpuRate.provenance})
                  </div>
                </div>
              </div>
            </div>

            <div
              className="cc-card"
              style={{ flexBasis: "100%", width: "100%", marginTop: 8 }}
              aria-label="Cost Gate i stawka GPU Colab"
            >
              <div style={{ fontSize: 12, marginBottom: 6 }}>
                <strong>Brak/status Cost Gate:</strong>{" "}
                {colabSummary.startGate.allowed
                  ? `✓ Odblokowany (${colabSummary.startGate.mode})`
                  : `⛔ Zablokowany — ${colabSummary.startGate.reason || "podaj stawkę GPU CU/h lub uruchom sesję testową"}`}
              </div>
              <div className="cc-btn-row" style={{ alignItems: "center" }}>
                <input
                  type="number"
                  step="0.01"
                  className="cc-input"
                  placeholder="Stawka GPU CU/h (np. 1.96)"
                  value={gpuRateInput}
                  onChange={(e) => setGpuRateInput(e.target.value)}
                  style={{ maxWidth: 190 }}
                />
                <button
                  type="button"
                  className="cc-btn"
                  onClick={() => {
                    const rate = Number(gpuRateInput);
                    if (!Number.isFinite(rate) || rate <= 0) {
                      toast("Podaj poprawną dodatnią stawkę CU/h");
                      return;
                    }
                    const gpuKey = (gpuTarget === "AUTO" ? "T4" : gpuTarget) as ColabGpuKey;
                    setColabGpuRateManual(gpuKey, rate, "Command Center");
                    setColabSummary(getColabUsageSummary(store.settings.modalUrl));
                    setGpuRateInput("");
                    toast(`💾 Zapisano stawkę ${gpuKey}: ${rate.toFixed(2)} CU/h`);
                  }}
                >
                  Zapisz stawkę GPU CU/h
                </button>
                <input
                  type="number"
                  min={15}
                  max={120}
                  className="cc-input"
                  value={boundedTestMin}
                  onChange={(e) => setBoundedTestMin(Math.max(15, Math.min(120, Number(e.target.value) || 45)))}
                  style={{ maxWidth: 80 }}
                />
                <button
                  type="button"
                  className="cc-btn primary"
                  onClick={() =>
                    void startAndConnectColabAuto({
                      gpu: gpuTarget,
                      model: selectedModel,
                      boundedTestSession: true,
                      boundedTestMaxMinutes: boundedTestMin,
                      enforceCostGate: true,
                      verifyInference: true,
                    })
                  }
                >
                  Sesja testowa {boundedTestMin} min
                </button>
              </div>
            </div>
          </div>

          <div className="cc-btn-row" style={{ alignItems: "center" }}>
            <input
              type="number"
              className="cc-input"
              placeholder="Ręczna kalibracja CU (np. 150)"
              value={manualCuInput}
              onChange={(e) => setManualCuInput(e.target.value)}
              aria-label="Ręczna kalibracja salda Colab CU"
            />
            <button type="button" className="cc-btn" onClick={handleSaveManualCu}>
              Zapisz ręcznie CU
            </button>
            <label style={{ fontSize: 11, color: "#94a3b8", display: "flex", alignItems: "center", gap: 6 }}>
              Auto-stop GPU:
              <select
                className="cc-select"
                value={autoStopPct}
                onChange={(e) => {
                  const v = Number(e.target.value) as 0 | 10 | 15 | 25;
                  setAutoStopPct(v);
                  setColabBudgetConfig({ autoStopAtPct: v });
                  toast(v ? `🛑 Auto-stop GPU ustawiony na ${v}% salda` : "Wyłączono auto-stop GPU");
                }}
              >
                <option value={0}>Wyłączony</option>
                <option value={25}>25% salda</option>
                <option value={15}>15% salda</option>
                <option value={10}>10% salda</option>
              </select>
            </label>
          </div>
        </section>

        <section className="cc-panel" aria-label="Google Colab 1-Click Connection">
          <div className="cc-panel-title">
            <span>3B. Google Colab — Połączenie 1-Klik &amp; Recovery</span>
            <span className={`cc-badge ${colabAuto.phase === "ready" ? "ok" : colabAuto.phase === "error" ? "ERROR" : "STARTING"}`}>
              {colabAuto.phase.toUpperCase()} ({colabAuto.pct}%)
            </span>
          </div>

          <div className="cc-progress">
            <div className="cc-progress-bar" style={{ width: `${Math.max(4, colabAuto.pct)}%` }} />
          </div>

          <div className="cc-btn-row">
            <select
              className="cc-select"
              value={gpuTarget}
              onChange={(e) => setGpuTarget(e.target.value as ColabGpuTarget)}
              aria-label="Docelowe GPU Colab"
            >
              <option value="AUTO">Auto GPU (preferuj L4/T4)</option>
              <option value="L4">NVIDIA L4</option>
              <option value="T4">NVIDIA T4</option>
              <option value="A100">NVIDIA A100</option>
              <option value="H100">NVIDIA H100</option>
            </select>
            <select
              className="cc-select"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              aria-label="Model dla Google Colab"
            >
              {COLAB_AUTO_MODEL_CATALOG.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>

          <div className="cc-btn-row">
            <button
              type="button"
              className="cc-btn primary"
              onClick={() =>
                void startAndConnectColabAuto({
                  gpu: gpuTarget,
                  model: selectedModel,
                  enforceCostGate: true,
                  verifyInference: true,
                })
              }
            >
              🚀 Połącz Colab (1 klik)
            </button>
            <button
              type="button"
              className="cc-btn warn"
              onClick={() => void repairColabConnectionOneClick({ verifyInference: true })}
            >
              🩺 Napraw połączenie
            </button>
            <button
              type="button"
              className="cc-btn"
              onClick={() => void recoverColabTunnelIfRuntimeAlive()}
            >
              🔁 Odzyskaj tunel
            </button>
            <button
              type="button"
              className="cc-btn danger"
              onClick={() => void stopActiveColabRuntime()}
            >
              ⏹ Zatrzymaj GPU
            </button>
          </div>

          <div style={{ fontSize: 12, margin: "6px 0", color: colabAuto.error ? "#fca5a5" : "#bae6fd" }}>
            {colabAuto.error ? `⚠ ${colabAuto.error}` : colabAuto.message}
            {colabAuto.authExpired && " — Wygasła autoryzacja Google, zaloguj ponownie."}
          </div>

          <ul className="cc-steps-list">
            {COLAB_11_STEPS.map((label, idx) => {
              const stepNum = idx + 1;
              const current = stepIdx === stepNum;
              const done = stepIdx > stepNum || colabAuto.phase === "ready";
              return (
                <li
                  key={label}
                  className={`cc-step-item ${done ? "done" : current ? "current" : ""}`}
                >
                  {done ? "✓ " : current ? "▶ " : "• "}
                  {label}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* SEKCJA 3C: KAGGLE T4x2 UNIVERSAL ENGINE (ANDROID APK + UBUNTU ZERO-CLI + MOSTEK :3230) */}
      <section className="cc-panel" aria-label="Sekcja 3C — Kaggle T4x2 Free Compute">
        <div className="cc-panel-title">
          <span>3C. Kaggle T4×2 Universal Engine (30 h/tydz. · 32 GB VRAM · Batch Only)</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <span className="cc-badge ok" title={kaggleTransport.detail}>
              {kaggleTransport.label}
            </span>
            <span
              className={`cc-badge ${
                kaggleQueue.auth.authenticated
                  ? "ok"
                  : kaggleQueue.auth.phoneVerificationRequired
                    ? "danger"
                    : "BUSY"
              }`}
            >
              {kaggleQueue.auth.authenticated
                ? `GOTOWY${kaggleQueue.auth.username ? ` @${kaggleQueue.auth.username}` : ""}`
                : kaggleQueue.auth.phoneVerificationRequired
                  ? "WYMAGA SMS"
                  : "WYMAGA KLUCZA"}
            </span>
          </div>
        </div>

        <div className="cc-grid-2">
          <div className="cc-card">
            <strong>Status &amp; limit tygodniowy GPU ($0 FREE-FIRST)</strong>
            <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.55 }}>
              <div>Tryb transportu: <strong>{kaggleTransport.detail}</strong></div>
              <div>Stan połączenia: <strong>{kaggleAvail}</strong></div>
              <div>
                Pozostała pula tygodnia:{" "}
                <strong>
                  {kaggleQueue.quota.remainingGpuHoursThisWeek.toFixed(2)} / {kaggleQueue.quota.weeklyQuotaHours} h
                </strong>{" "}
                (reset: sobota 00:00 UTC)
              </div>
              <div>
                Kolejka GPU T4×2:{" "}
                <strong>
                  {kaggleQueue.activeGpuJobsCount} / {kaggleQueue.capabilities.maxConcurrentGpuJobs}
                </strong>{" "}
                równolegle · <code>canServeLive=false</code>
              </div>
            </div>
          </div>

          <div className="cc-card">
            <strong>Klucz API 1-klik (`KGAT_…` lub `kaggle.json`)</strong>
            <div className="cc-btn-row" style={{ alignItems: "stretch" }}>
              <input
                type="password"
                className="cc-input"
                style={{ flex: "2 1 180px" }}
                placeholder="Wklej KGAT_… lub zawartość kaggle.json"
                aria-label="Token Kaggle KGAT lub kaggle.json"
                value={kaggleCredInput}
                onChange={(e) => setKaggleCredInput(e.target.value)}
              />
              <input
                type="text"
                className="cc-input"
                style={{ flex: "1 1 120px" }}
                placeholder="Kaggle username (opcj.)"
                aria-label="Nazwa użytkownika Kaggle"
                value={kaggleUserInput}
                onChange={(e) => setKaggleUserInput(e.target.value)}
              />
            </div>
            <div className="cc-btn-row">
              <button
                type="button"
                className="cc-btn primary"
                disabled={kaggleBusy}
                onClick={async () => {
                  setKaggleBusy(true);
                  try {
                    const clipText =
                      typeof navigator !== "undefined" && navigator.clipboard?.readText
                        ? await navigator.clipboard.readText().catch(() => "")
                        : "";
                    const candidate = clipText.trim() || kaggleCredInput.trim();
                    if (!candidate) {
                      toast("📋 Schowek pusty — wklej token KGAT_… lub kaggle.json w pole powyżej.");
                      return;
                    }
                    const res = await configureKaggleCredentials(candidate, {
                      username: kaggleUserInput.trim() || undefined,
                    });
                    if (res.status.username) setKaggleUserInput(res.status.username);
                    setKaggleCredInput("");
                    setKaggleTransport(getActiveKaggleTransportBadge());
                    setKaggleAvail(
                      res.status.authenticated
                        ? `Gotowy (@${res.status.username || "kaggle"} · ${res.status.authMethod})`
                        : res.message,
                    );
                    toast(res.message);
                  } finally {
                    setKaggleBusy(false);
                  }
                }}
              >
                📋 Wklej ze schowka (1-klik)
              </button>
              <button
                type="button"
                className="cc-btn"
                disabled={kaggleBusy}
                onClick={async () => {
                  setKaggleBusy(true);
                  try {
                    if (kaggleCredInput.trim()) {
                      const res = await configureKaggleCredentials(kaggleCredInput.trim(), {
                        username: kaggleUserInput.trim() || undefined,
                      });
                      if (res.status.username) setKaggleUserInput(res.status.username);
                      setKaggleCredInput("");
                      setKaggleAvail(
                        res.status.authenticated
                          ? `Gotowy (@${res.status.username || "kaggle"} · ${res.status.authMethod})`
                          : res.message,
                      );
                      toast(res.message);
                    } else {
                      if (kaggleUserInput.trim() && kaggleUserInput.trim() !== store.settings.kaggleUsername) {
                        store.setSettings({ kaggleUsername: kaggleUserInput.trim() });
                      }
                      const st = await checkKaggleAvailability();
                      setKaggleAvail(
                        st.authenticated
                          ? `Gotowy (@${st.username || "kaggle"} · ${st.authMethod})`
                          : st.error || "Brak poświadczeń",
                      );
                      toast(st.authenticated ? "✅ Kaggle T4×2 gotowy do pracy!" : `⚠ ${st.error || "Brak autoryzacji Kaggle"}`);
                    }
                  } finally {
                    setKaggleBusy(false);
                  }
                }}
              >
                💾 Zapisz &amp; Testuj GPU
              </button>
              {bridgeRes?.reachable && (
                <button
                  type="button"
                  className="cc-btn"
                  disabled={kaggleBusy}
                  onClick={async () => {
                    setKaggleBusy(true);
                    try {
                      const res = await syncKaggleCredentialsFromPairedHost();
                      if (res.status?.username) setKaggleUserInput(res.status.username);
                      setKaggleTransport(getActiveKaggleTransportBadge());
                      toast(res.message);
                    } finally {
                      setKaggleBusy(false);
                    }
                  }}
                >
                  📲 Pobierz klucz z PC
                </button>
              )}
              {(Boolean(store.settings.kaggleApiToken) || kaggleQueue.auth.authenticated) && (
                <button
                  type="button"
                  className="cc-btn danger"
                  disabled={kaggleBusy}
                  onClick={async () => {
                    await clearStoredKaggleCredentials();
                    setKaggleCredInput("");
                    setKaggleUserInput("");
                    setKaggleAvail("Wyczyszczono klucz Kaggle");
                    toast("🧹 Usunięto lokalny klucz Kaggle");
                  }}
                >
                  🧹 Wyczyść
                </button>
              )}
            </div>
          </div>
        </div>

        {(kaggleQueue.auth.phoneVerificationRequired ||
          kaggleQueue.auth.permissionWarning ||
          kaggleQueue.auth.error ||
          kaggleQueue.auth.needsUsernameHint) && (
          <div className="cc-badge danger" style={{ display: "flex", flexWrap: "wrap", margin: "8px 0" }}>
            ⚠{" "}
            {kaggleQueue.auth.error ||
              kaggleQueue.auth.permissionWarning ||
              "Uzupełnij swoje Kaggle username powyżej, ponieważ konto nie ma jeszcze utworzonych notebooków."}
          </div>
        )}

        <div className="cc-card" style={{ marginTop: 10 }}>
          <strong>Zleć zadanie Batch T4×2 (32 GB VRAM · checkpoint co krok)</strong>
          <div className="cc-btn-row" style={{ alignItems: "stretch" }}>
            <select
              className="cc-select"
              aria-label="Szablon zadania Kaggle T4x2"
              value={kaggleTemplateId}
              onChange={(e) => setKaggleTemplateId(e.target.value)}
            >
              {KAGGLE_BATCH_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="cc-input"
              style={{ flex: "1 1 200px" }}
              placeholder="Opcjonalna nazwa zadania wsadowego"
              aria-label="Tytuł zadania Kaggle"
              value={kaggleJobTitle}
              onChange={(e) => setKaggleJobTitle(e.target.value)}
            />
            <button
              type="button"
              className="cc-btn primary"
              disabled={kaggleBusy || !kaggleQueue.canSubmitNewGpuJob}
              onClick={async () => {
                setKaggleBusy(true);
                try {
                  const tpl =
                    KAGGLE_BATCH_TEMPLATES.find((t) => t.id === kaggleTemplateId) || KAGGLE_BATCH_TEMPLATES[0];
                  const title = kaggleJobTitle.trim() || tpl.defaultTitle;
                  const code = buildKaggleBatchScript({
                    taskKind: tpl.taskKind,
                    title,
                    modelId: tpl.modelId,
                    templateId: tpl.id,
                  });
                  const res = await submitKaggleJob({
                    title,
                    taskKind: tpl.taskKind,
                    username: kaggleUserInput.trim() || undefined,
                    code,
                    enableGpu: true,
                    enableInternet: true,
                    estimatedMinutes: tpl.estimatedMinutes,
                  });
                  if (res.ok && res.job) {
                    setKaggleJobTitle("");
                    toast(`🚀 Wysłano zadanie Kaggle T4×2: ${res.job.kernelSlug}`);
                  } else {
                    toast(`⚠ ${res.error || "Nie udało się wysłać zadania Kaggle"}`);
                  }
                } finally {
                  setKaggleBusy(false);
                }
              }}
            >
              🚀 Zleć zadanie Batch T4×2
            </button>
          </div>

          {kaggleQueue.recentJobs.length > 0 && (
            <div className="cc-log-list" aria-label="Lista zadań Kaggle T4x2">
              {kaggleQueue.recentJobs.slice(0, 5).map((job) => (
                <div
                  key={job.id}
                  style={{
                    padding: "6px 0",
                    borderBottom: "1px solid rgba(148, 178, 214, 0.12)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6 }}>
                    <span>
                      <strong>{job.title}</strong> ({job.kernelSlug})
                    </span>
                    <span className="cc-pill">
                      {job.status}
                      {job.checkpointStep ? ` · ckpt:${job.checkpointStep}` : ""}
                    </span>
                  </div>
                  <div className="cc-btn-row" style={{ margin: 0 }}>
                    <button
                      type="button"
                      className="cc-btn"
                      onClick={() =>
                        void pollKaggleJob(job.id).then((r) =>
                          toast(r.ok ? `🔄 Status ${job.kernelSlug}: ${r.job?.status}` : `⚠ ${r.error}`),
                        )
                      }
                    >
                      🔄 Status
                    </button>
                    <button
                      type="button"
                      className="cc-btn"
                      onClick={() =>
                        void collectKaggleJobArtifacts(job.id).then((r) =>
                          toast(
                            r.ok
                              ? `📥 Pobrano artefakty (${r.files.length})${r.result ? " + wynik JSON" : ""}`
                              : `⚠ ${r.error}`,
                          ),
                        )
                      }
                    >
                      📥 Wyniki / Checkpoint
                    </button>
                    {(job.status === "interrupted" || job.status === "error") && (
                      <button
                        type="button"
                        className="cc-btn warn"
                        onClick={() =>
                          void resumeInterruptedKaggleJob(job.id).then((r) =>
                            toast(r.ok ? `▶ Wznowiono: ${r.job?.kernelSlug}` : `⚠ ${r.error}`),
                          )
                        }
                      >
                        ▶ Wznów
                      </button>
                    )}
                  </div>
                  {(job.artifacts?.length || job.resultPreview) && (
                    <div style={{ fontSize: 11, color: "#93c5fd" }}>
                      {job.artifacts?.length ? `Artefakty: ${job.artifacts.join(", ")}` : ""}
                      {job.resultPreview ? ` · GPU: ${String(job.resultPreview.gpu || "T4x2")}` : ""}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SEKCJA 3D: INTELLIGENCE MESH & GLOBAL COST LEDGER */}
      <section className="cc-panel" aria-label="Sekcja 3D — Intelligence Mesh i Global Cost Ledger">
        <div className="cc-panel-title">
          <span>3D. Intelligence Mesh ({meshSnap.providers.length} dostawców) &amp; Global Cost Ledger</span>
          <span className="cc-badge ok">Tryb: {costLedger.mode}</span>
        </div>
        <div className="cc-btn-row" role="group" aria-label="Tryb kosztów AI">
          {(["FREE-FIRST", "QUALITY", "PREMIUM"] as CostOptimizationMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`cc-btn ${costLedger.mode === mode ? "primary" : ""}`}
              aria-pressed={costLedger.mode === mode}
              onClick={() => {
                setCostOptimizationMode(mode);
                toast(`💰 Tryb kosztów ustawiony na ${mode}`);
              }}
            >
              {mode === "FREE-FIRST" ? "FREE-FIRST ($0)" : mode}
            </button>
          ))}
        </div>
        <div className="cc-grid-2" style={{ marginBottom: 10 }}>
          <div className="cc-card">
            <strong>Budżet i izolacja kredytów Modal</strong>
            <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.55 }}>
              <div>
                Aktywny tryb: <strong>{costLedger.mode}</strong> · Dodatkowy koszt:{" "}
                <strong>${costLedger.totals.paidApiSpentUsd.toFixed(2)}</strong>
              </div>
              <div>
                Kredyty Modal Compute:{" "}
                <strong>
                  {costLedger.categories.modal_compute_credits.balance !== null
                    ? `$${costLedger.categories.modal_compute_credits.balance.toFixed(2)}`
                    : "nieznane"}
                </strong>{" "}
                (wyłącznie GPU Modal, odizolowane od zewnętrznych płatnych API)
              </div>
            </div>
          </div>
          <div className="cc-card">
            <strong>SessionCoordinator &amp; ModelRouter</strong>
            <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.55 }}>
              <div>
                Aktywny dostawca Live: <strong>{sessionCoord.activeProvider}</strong> · Faza:{" "}
                <strong>{sessionCoord.switchPhase}</strong> · Tury: <strong>{sessionCoord.turns.length}</strong>
              </div>
              <div>
                Rekomendacja Live: <strong>{meshRoutePreview.selectedProvider || "brak"}</strong> —{" "}
                {meshRoutePreview.rationale}
              </div>
            </div>
          </div>
        </div>
        <div className="cc-grid-3">
          {meshSnap.providers.map((p) => {
            const isPaidApi =
              p.costCategory === "openai_api_credits" || p.costCategory === "anthropic_api_credits";
            return (
              <div key={p.id} className="cc-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{p.label}</strong>
                  <span className="cc-pill">{p.status}</span>
                </div>
                <div className="cc-subtitle" style={{ marginTop: 4 }}>
                  {p.id} · {p.capabilities.liveVoice ? "Live OK" : "Batch Only"} · {isPaidApi ? "Paid API" : p.costCategory}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SEKCJA 4: AUTO UPDATE 3.0 & ROLLBACK */}
      <section className="cc-panel" aria-label="Auto Update 3.0">
        <div className="cc-panel-title">
          <span>4. Auto Update 3.0 — Bezpieczne Aktualizacje &amp; Rollback</span>
          <span className={`cc-badge ${updaterState.verifiedSha256 ? "ok" : ""}`}>
            SHA-256: {updaterState.verifiedSha256 ? "ZWERYFIKOWANO" : "Oczekuje"}
          </span>
        </div>

        <div className="cc-btn-row" role="group" aria-label="Tryb aktualizacji">
          {(["auto", "stage", "notify"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`cc-btn ${updateMode === m ? "active" : ""}`}
              aria-pressed={updateMode === m}
              onClick={() => handleUpdateModeChange(m)}
            >
              {m === "auto" ? "auto (Automatycznie)" : m === "stage" ? "stage (Przygotuj w tle)" : "notify (Powiadom)"}
            </button>
          ))}
        </div>

        <div className="cc-kv-grid">
          <div className="cc-kv-item">
            <span>Status:</span>
            <strong>{updaterState.phase} ({updaterState.progress?.pct ?? 0}%)</strong>
          </div>
          <div className="cc-kv-item">
            <span>Dostępna / docelowa wersja:</span>
            <strong>{updaterState.info?.latest || "aktualna"}</strong>
          </div>
          <div className="cc-kv-item">
            <span>Kopia Rollback (.bak / OTA):</span>
            <strong>{rollbackAvailable || updaterState.rollbackAvailable ? "Dostępna" : "Brak kopii"}</strong>
          </div>
          <div className="cc-kv-item">
            <span>Komunikat:</span>
            <strong>{updaterStatusText}</strong>
          </div>
        </div>

        {updaterState.requiresFullApk && (
          <div className="cc-badge danger" style={{ display: "flex", margin: "8px 0" }}>
            📱 Wymagana pełna aktualizacja natywnego APK Android (zmiana natywnego kodu / minNativeBuild)
          </div>
        )}

        <div className="cc-btn-row">
          <button
            type="button"
            className="cc-btn primary"
            onClick={() => void runAutoUpdateCycle({ manual: true, force: true })}
          >
            🔄 Sprawdź aktualizację
          </button>
          {updaterState.phase === "staged" && (
            <button
              type="button"
              className="cc-btn primary"
              onClick={() => void applyStagedUpdateNow()}
            >
              ✅ Zastosuj przygotowaną aktualizację
            </button>
          )}
          {stagedDebPath && (
            <button
              type="button"
              className="cc-btn warn"
              onClick={() => setDebConfirmOpen(true)}
            >
              📦 Zainstaluj paczkę .deb (wymaga potwierdzenia)
            </button>
          )}
          <button
            type="button"
            className="cc-btn danger"
            onClick={() => void rollbackPreviousVersionNow(false)}
          >
            ↩ Rollback do poprzedniej wersji
          </button>
        </div>

        {debConfirmOpen && stagedDebPath && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Potwierdzenie instalacji .deb"
            style={{
              margin: "10px 0",
              padding: "12px",
              borderRadius: 12,
              border: "1px solid rgba(251,191,36,0.5)",
              background: "rgba(30, 41, 59, 0.92)",
            }}
          >
            <strong>Potwierdź instalację systemową paczki .deb (`pkexec apt-get install`)</strong>
            <p style={{ fontSize: 12, margin: "6px 0" }}>Plik: {stagedDebPath}</p>
            <div className="cc-btn-row">
              <button
                type="button"
                className="cc-btn primary"
                onClick={async () => {
                  setDebConfirmOpen(false);
                  const res = await installVerifiedDebWithUserConfirmation(stagedDebPath, true);
                  toast(res.ok ? "✅ Paczka .deb zainstalowana" : `⚠ ${res.message || "Błąd instalacji .deb"}`);
                }}
              >
                Potwierdzam instalację
              </button>
              <button type="button" className="cc-btn" onClick={() => setDebConfirmOpen(false)}>
                Anuluj
              </button>
            </div>
          </div>
        )}

        <div className="cc-log-list" aria-label="Changelog aktualizacji">
          <strong>Ostatnie zmiany (Changelog):</strong>
          {updaterState.info?.releaseNotes && (
            <div>{updaterState.info.releaseNotes}</div>
          )}
          {CHANGELOG.slice(0, 3).map((entry) => (
            <div key={entry.version} style={{ marginTop: 6 }}>
              <div><strong>{entry.version}</strong> ({entry.date})</div>
              {entry.items.slice(0, 2).map((item, i) => (
                <div key={i}>• {item}</div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="cc-card" style={{ marginTop: 14 }} aria-label="Tryb Mobilny APK i Parowanie Hosta">
        <div className="cc-card-head">
          <h3 className="cc-card-title">📱 7. Android APK Autonomy &amp; Mostek Hosta (LAN / Tailscale)</h3>
          <span className={`cc-badge ${bridgeRes?.reachable ? "ok" : "warn"}`}>
            {bridgeRes?.mode ? bridgeRes.mode.toUpperCase() : bridgeConfig.activeRoute.toUpperCase()}
          </span>
        </div>

        <div className="cc-kv-grid">
          <div className="cc-kv">
            <span>Trasa aktywna</span>
            <strong>{bridgeRes?.baseUrl || bridgeConfig.lastOkUrl || "Standalone Mobile (HTTPS / Chmura)"}</strong>
          </div>
          <div className="cc-kv">
            <span>LAN / Tailscale</span>
            <strong>{[bridgeConfig.lanUrl, bridgeConfig.tailscaleUrl].filter(Boolean).join(" | ") || "Nie sparowano"}</strong>
          </div>
          <div className="cc-kv">
            <span>Wersja aplikacji</span>
            <strong>v{JARVIS_VERSION}</strong>
          </div>
          <div className="cc-kv">
            <span>Aktualizacja Ubuntu</span>
            <strong>npm run jarvis:update</strong>
          </div>
        </div>

        <div className="cc-btn-row" style={{ alignItems: "stretch" }}>
          <input
            type="text"
            className="cc-input"
            style={{ flex: "1 1 240px" }}
            placeholder="Wklej Magic Link (jarvis-live://), jarvis-colab:// lub jarvis-modal://"
            value={pairOrTunnelInput}
            onChange={(e) => setPairOrTunnelInput(e.target.value)}
          />
          <button
            type="button"
            className="cc-btn primary"
            onClick={async () => {
              const raw = pairOrTunnelInput.trim();
              if (!raw) {
                toast("Wklej link parowania lub adres tunelu.");
                return;
              }
              setBusyTag("pair");
              try {
                if (/^(?:jarvis-(?:live|ubuntu):\/\/|https?:\/\/[^/]+\/#jarvisPair=|.*\b(?:lan|ts)=)/i.test(raw)) {
                  const res = await applyHostMagicPairInput(raw, { probe: true });
                  setBridgeRes(res.resolution || null);
                  setKaggleTransport(getActiveKaggleTransportBadge());
                  if (res.ok && res.resolution?.reachable && !store.settings.kaggleApiToken) {
                    void syncKaggleCredentialsFromPairedHost().catch(() => null);
                  }
                  toast(res.ok ? `✅ ${res.message}` : `⚠ ${res.message}`);
                  if (res.ok) setPairOrTunnelInput("");
                } else {
                  const res = await connectDirectCloudTunnelOneClick(raw);
                  toast(res.ok ? `✅ ${res.message}` : `⚠ ${res.message}`);
                  if (res.ok) setPairOrTunnelInput("");
                }
                await refreshAll();
              } finally {
                setBusyTag("");
              }
            }}
          >
            {busyTag === "pair" ? "⏳ Łączenie..." : "🔗 Połącz 1-klikiem"}
          </button>
        </div>

        <div className="cc-btn-row">
          <button
            type="button"
            className="cc-btn"
            onClick={async () => {
              const r = await resolveActiveHostBridge({ forceProbe: true });
              setBridgeRes(r);
              toast(r.notice);
            }}
          >
            🛰 Wykryj trasę (LAN → Tailscale → Standalone)
          </button>
          <button
            type="button"
            className="cc-btn"
            onClick={() => {
              const link = buildHostMagicPairLink({
                lanUrl: bridgeConfig.lanUrl || store.settings.liveVoiceUrl,
                tailscaleUrl: bridgeConfig.tailscaleUrl,
                token: store.settings.liveVoiceToken,
                hostName: bridgeConfig.hostName,
                scheme: "jarvis-live",
              });
              if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(link);
                toast("📋 Skopiowano Magic Link parowania hosta");
              } else {
                toast("Wygenerowano Magic Link hosta");
              }
            }}
          >
            📋 Kopiuj Magic Link
          </button>
          <button
            type="button"
            className="cc-btn warn"
            onClick={() => {
              clearHostBridgeEndpoints();
              setBridgeRes(null);
              toast("📱 Odłączono hosta — aktywny czysty tryb Standalone Mobile.");
            }}
          >
            📴 Tryb Standalone
          </button>
        </div>

        <div className="cc-btn-row">
          <button
            type="button"
            className="cc-btn"
            onClick={async () => {
              const info = await checkGithubApkUpdate();
              setApkRelease(info);
              if (info.error) {
                toast(`⚠ ${info.error}`);
              } else if (info.updateAvailable) {
                toast(`🚀 Dostępna nowa wersja Android APK: v${info.latestVersion} (${info.tagName})`);
              } else {
                toast(`✅ Aplikacja aktualna (v${info.currentVersion}, GitHub: ${info.tagName || info.latestVersion})`);
              }
            }}
          >
            📲 Sprawdź Android APK na GitHub Releases
          </button>
          {(apkRelease?.apkUrl || apkRelease?.releaseUrl) && (
            <button
              type="button"
              className="cc-btn primary"
              onClick={() => void openLatestApkDownload(apkRelease.apkUrl || apkRelease.releaseUrl)}
            >
              ⬇ Pobierz podpisane .apk ({apkRelease.tagName || `v${apkRelease.latestVersion}`})
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
