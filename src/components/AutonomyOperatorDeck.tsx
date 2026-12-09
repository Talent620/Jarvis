import { useCallback, useEffect, useState } from "react";
import { sanitizeFailReason } from "../lib/aiHelpers";
import {
  pauseAutonomousSupervisor,
  resumeAutonomousSupervisor,
  triggerGlobalEmergencyStop,
} from "../lib/autonomousSupervisor";
import {
  evaluateCapabilitiesSnapshot,
  type CapabilityRegistryReport,
} from "../lib/capabilityRegistry";
import { captureUnifiedContextSnapshot, type UnifiedContextSnapshot } from "../lib/contextEngine";
import { desktop } from "../lib/desktop";
import {
  acknowledgeDesktopEvent,
  getDesktopEventState,
  organizeDownloadEvent,
  refreshDesktopEvents,
  subscribeDesktopEvents,
  toggleDesktopEventRule,
  triggerDesktopEventScan,
  undoDownloadOrganize,
  type DesktopEventEngineState,
} from "../lib/desktopEventEngine";
import { getEvents, subscribeLog, type LogEvent } from "../lib/errorLog";
import {
  connectCatalogPreset,
  disconnectCatalogPreset,
  getMcpCatalogState,
  OPTIONAL_MCP_EVALUATIONS,
  probeCatalogPresetHealth,
  subscribeMcpCatalog,
  type McpCatalogServerId,
  type McpCatalogSnapshot,
} from "../lib/mcpCatalog";
import {
  createPresetMission,
  missionManager,
  type DurableMission,
} from "../lib/missionManager";
import { abortOmniPilot } from "../lib/omniPilot";
import {
  planAndRunOneCommandMission,
  runFullAutonomyUnlock,
  runJarvisWorkbench,
  runMcpEcosystemSelfTest,
  runOperatorResearchMode,
  runOperatorSelfRepair,
  runOperatorShowcaseDemo,
  runSmartClipboardCopilot,
  runSmartGuardianSweep,
} from "../lib/operatorExtensions";
import { getAutonomyProfile, subscribeToolStep, type AutonomyProfile } from "../lib/permissions";
import { store } from "../lib/store";
import { getTaskCheckpointLedgerSnapshot, type TaskExecutionCheckpoint } from "../lib/taskCheckpointLedger";
import { toast } from "../lib/toast";
import { toolDefs } from "../lib/tools";
import {
  deleteSavedWorkflow,
  getWorkflowRecorderState,
  installStarterWorkflowTemplates,
  replayWorkflowAsMission,
  startWorkflowRecording,
  stopWorkflowRecording,
  subscribeWorkflowRecorder,
  type WorkflowRecorderSnapshot,
} from "../lib/workflowRecorder";
import type { AuditEntry } from "../types";

function statusTone(status: string): "ok" | "warn" | "err" {
  if (
    status === "completed" ||
    status === "connected" ||
    status === "online" ||
    status === "available" ||
    status === "ok" ||
    status === "READY"
  ) {
    return "ok";
  }
  if (
    status === "paused" ||
    status === "waiting_approval" ||
    status === "awaiting_approval" ||
    status === "running" ||
    status === "warn" ||
    status === "info" ||
    status === "connecting" ||
    status === "DEGRADED" ||
    status === "PERMISSION_REQUIRED"
  ) {
    return "warn";
  }
  return "err";
}

function summarizeVerification(auditItems: AuditEntry[], checkpoints: TaskExecutionCheckpoint[]): Array<{
  id: string;
  tool: string;
  badge: string;
  tone: "ok" | "warn" | "err";
  detail: string;
  at: number;
}> {
  const cpByTool = new Map<string, TaskExecutionCheckpoint>();
  for (const cp of checkpoints) {
    cpByTool.set(cp.toolName, cp);
  }
  const merged = auditItems.slice(0, 6).map((a) => {
    const cp = cpByTool.get(a.tool);
    const outText = sanitizeFailReason(String(a.output || ""));
    const isUnverified = /\[UNVERIFIED\]|unverified/i.test(outText) || (cp && !cp.verified && cp.status === "completed");
    if (a.status === "denied") {
      return { id: a.id, tool: a.tool, badge: "ODRZUCONO", tone: "warn" as const, detail: outText || "Wymaga zgody", at: a.at };
    }
    if (a.status === "error" || /\[(?:FAILED|UNAVAILABLE)\]/i.test(outText)) {
      return { id: a.id, tool: a.tool, badge: "BŁĄD", tone: "err" as const, detail: outText || "Błąd wykonania", at: a.at };
    }
    if (isUnverified) {
      return { id: a.id, tool: a.tool, badge: "NIEZWERYFIKOWANO", tone: "warn" as const, detail: outText || "Wysłano bez potwierdzenia", at: a.at };
    }
    return { id: a.id, tool: a.tool, badge: "ZWERYFIKOWANO", tone: "ok" as const, detail: outText || "OK", at: a.at };
  });
  return merged;
}

export function AutonomyOperatorDeck() {
  const [ctxSnap, setCtxSnap] = useState<UnifiedContextSnapshot | null>(null);
  const [capReport, setCapReport] = useState<CapabilityRegistryReport | null>(null);
  const [missions, setMissions] = useState<DurableMission[]>(() => missionManager.list());
  const [eventState, setEventState] = useState<DesktopEventEngineState>(() => getDesktopEventState());
  const [mcpState, setMcpState] = useState<McpCatalogSnapshot>(() => getMcpCatalogState());
  const [wfState, setWfState] = useState<WorkflowRecorderSnapshot>(() => getWorkflowRecorderState());
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [activeBrain, setActiveBrain] = useState<string>(() => `${store.settings.provider || "auto"} · ${store.settings.model || "domyślny"}`);
  const [autonomyProfile, setAutonomyProfileState] = useState<AutonomyProfile>(() => getAutonomyProfile());
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>(() => store.data.audit.slice(0, 6));
  const [checkpoints, setCheckpoints] = useState<TaskExecutionCheckpoint[]>(() => getTaskCheckpointLedgerSnapshot().checkpoints);
  const [appErrors, setAppErrors] = useState<LogEvent[]>(() => getEvents(30).filter((e) => e.level === "error").slice(0, 4));
  const [previewImgUrl, setPreviewImgUrl] = useState<string>("");
  const [previewNote, setPreviewNote] = useState<string>("");
  const [wfNameInput, setWfNameInput] = useState<string>("");
  const [oneCmdInput, setOneCmdInput] = useState<string>("");
  const [researchInput, setResearchInput] = useState<string>("");
  const [wowOutputTitle, setWowOutputTitle] = useState<string>("");
  const [wowOutputText, setWowOutputText] = useState<string>("");
  const [showOptionalMcp, setShowOptionalMcp] = useState<boolean>(false);
  const [busyKey, setBusyKey] = useState<string>("");

  const reloadSnapshot = useCallback(async () => {
    setBusyKey("ctx");
    try {
      const snap = await captureUnifiedContextSnapshot();
      setCtxSnap(snap);
      const rep = await evaluateCapabilitiesSnapshot(snap);
      setCapReport(rep);
    } finally {
      setBusyKey("");
    }
  }, []);

  useEffect(() => {
    const offMissions = missionManager.subscribe(setMissions);
    const offEvents = subscribeDesktopEvents(setEventState);
    const offMcp = subscribeMcpCatalog(setMcpState);
    const offWf = subscribeWorkflowRecorder(setWfState);
    const offStep = subscribeToolStep((toolName) => setActiveTool(toolName));
    const offStore = store.subscribe(() => {
      setActiveBrain(`${store.settings.provider || "auto"} · ${store.settings.model || "domyślny"}`);
      setAutonomyProfileState(getAutonomyProfile());
      setAuditEntries(store.data.audit.slice(0, 6));
      try {
        setCheckpoints(getTaskCheckpointLedgerSnapshot().checkpoints);
      } catch {
        /* ignore */
      }
    });
    const offLog = subscribeLog(() => {
      setAppErrors(getEvents(30).filter((e) => e.level === "error").slice(0, 4));
    });
    void missionManager.hydrateFromDisk();
    void refreshDesktopEvents();
    void reloadSnapshot();
    return () => {
      offMissions();
      offEvents();
      offMcp();
      offWf();
      offStep();
      offStore();
      offLog();
    };
  }, [reloadSnapshot]);

  const handlePauseOperator = () => {
    pauseAutonomousSupervisor("Przycisk PAUZA w Centrum Operatora.");
    const count = missionManager.pauseAll("Wstrzymano przez operatora.");
    toast(count > 0 ? `⏸ Wstrzymano misje (${count})` : "⏸ Nadzorca autonomii wstrzymany");
  };

  const handleStopOperator = async () => {
    setBusyKey("stop");
    try {
      await triggerGlobalEmergencyStop({ stopAllEngines: false, reason: "Operator STOP w Centrum Dowodzenia." });
      missionManager.stopAll("Operator STOP.");
      toast("⏹ STOP: przerwano bieżące misje, procesy tmux i ruch pulpitu.");
    } finally {
      setBusyKey("");
    }
  };

  const handleResumeOperator = async () => {
    resumeAutonomousSupervisor();
    const paused = missions.find((m) => m.status === "paused");
    if (paused) {
      setBusyKey(`resume:${paused.id}`);
      try {
        await missionManager.startOrResume(paused.id);
        toast(`▶ Wznowiono misję: ${paused.title}`);
      } finally {
        setBusyKey("");
      }
    } else {
      toast("▶ Wznowiono tryb gotowości operatora.");
    }
  };

  const handleTakeoverControl = async () => {
    setBusyKey("takeover");
    try {
      abortOmniPilot();
      pauseAutonomousSupervisor("Użytkownik przejął sterowanie myszą i klawiaturą.");
      missionManager.pauseAll("Użytkownik przejął sterowanie.");
      toast("🖐 Oddano sterowanie użytkownikowi — pilot zatrzymany, misje w pauzie.");
    } finally {
      setBusyKey("");
    }
  };

  const handlePreviewDesktop = async () => {
    setBusyKey("preview");
    setPreviewNote("");
    try {
      const d = desktop();
      if (!d?.screenshotDetailed && !d?.screenshot) {
        setPreviewNote("Podgląd pulpitu dostępny wyłącznie w aplikacji desktopowej Electron (Ubuntu/Windows).");
        return;
      }
      if (d.screenshotDetailed) {
        const res = await d.screenshotDetailed();
        if (res.ok && res.data) {
          setPreviewImgUrl(`data:${res.mediaType || "image/png"};base64,${res.data}`);
          setPreviewNote(`Ekran ${res.screenWidth || "?"}x${res.screenHeight || "?"} · kursor (${res.cursorX ?? "?"}, ${res.cursorY ?? "?"})`);
          return;
        }
        setPreviewNote(
          res.error === "err:wayland-portal-permission"
            ? "Wayland wymaga akceptacji okna XDG Desktop Portal (ScreenCast), aby pokazać podgląd."
            : `Nie udało się pobrać podglądu: ${res.error || "błąd"}`,
        );
        return;
      }
      const raw = await d.screenshot!();
      if (raw && !raw.startsWith("err")) {
        setPreviewImgUrl(`data:image/png;base64,${raw}`);
      } else {
        setPreviewNote(`Nie udało się pobrać podglądu: ${raw}`);
      }
    } finally {
      setBusyKey("");
    }
  };

  const handleRunPresetMission = async (preset: "prepare_jarvis_workspace" | "diagnose_desktop_health") => {
    setBusyKey(`preset:${preset}`);
    try {
      const created = createPresetMission(preset);
      await missionManager.startOrResume(created.id);
      void reloadSnapshot();
      toast(`▶ Uruchomiono misję: ${created.title}`);
    } finally {
      setBusyKey("");
    }
  };

  const handleRunOneCommandMission = async () => {
    const cmd = oneCmdInput.trim();
    if (!cmd) {
      toast("Wpisz cel misji po polsku (np. Sprawdź kondycję systemu i sesje tmux).");
      return;
    }
    setBusyKey("one-cmd");
    try {
      const m = await planAndRunOneCommandMission(cmd, { autoStart: true });
      setOneCmdInput("");
      setWowOutputTitle(`Misja One-Command (${m.status})`);
      setWowOutputText(
        `${m.title}\n` +
        m.steps.map((s) => `• [${s.status}] ${s.title} (${s.tool})${s.resultText ? `: ${s.resultText.slice(0, 120)}` : ""}`).join("\n"),
      );
      void reloadSnapshot();
      toast(`🎯 Misja „${m.title}”: ${m.status}`);
    } finally {
      setBusyKey("");
    }
  };

  const handleRunWorkbench = async () => {
    setBusyKey("workbench");
    try {
      const res = await runJarvisWorkbench();
      setWowOutputTitle("JARVIS Workbench — Stanowisko pracy");
      setWowOutputText(res.summary);
      setCtxSnap(res.afterCtx);
      setCapReport(res.capabilities);
      toast("🛠 JARVIS Workbench sprawdził stanowisko pracy.");
    } finally {
      setBusyKey("");
    }
  };

  const handleRunSmartGuardian = async () => {
    setBusyKey("guardian");
    try {
      const res = await runSmartGuardianSweep({ scanDesktop: true });
      setWowOutputTitle(`Smart Guardian (${res.verdictLevel.toUpperCase()})`);
      setWowOutputText(res.summary);
      toast(res.verdictText);
    } finally {
      setBusyKey("");
    }
  };

  const handleRunResearch = async () => {
    const q = researchInput.trim() || "JARVIS Wayland XDG Desktop Portal RemoteDesktop";
    setBusyKey("research");
    try {
      const res = await runOperatorResearchMode(q, { readTopPages: 1 });
      setWowOutputTitle(`Research Mode: ${res.query}`);
      setWowOutputText(res.markdownReport);
      toast(`🔬 Research: zebrano ${res.sources.length} źródeł.`);
    } finally {
      setBusyKey("");
    }
  };

  const handleRunSelfRepair = async (explicitError?: string) => {
    setBusyKey("self-repair");
    try {
      const res = await runOperatorSelfRepair({ errorText: explicitError, level: "full" });
      setWowOutputTitle("Self-Repair — Diagnoza i naprawa");
      setWowOutputText(`${res.summary}\n${res.steps.join("\n")}${res.moduleHints ? `\n\n${res.moduleHints}` : ""}`);
      void reloadSnapshot();
      toast(res.ok ? "🩹 Self-Repair zakończony pomyślnie." : "⚠ Self-Repair wykrył element wymagający uwagi.");
    } finally {
      setBusyKey("");
    }
  };

  const handleRunClipboardCopilot = async () => {
    setBusyKey("clipboard");
    try {
      const res = await runSmartClipboardCopilot();
      setWowOutputTitle(`Schowek Copilot (${res.kind})`);
      setWowOutputText(`Podgląd: ${res.sanitizedPreview}\n\nAnaliza: ${res.insight}\nSugestia: ${res.suggestedAction}`);
      toast("📋 Przeanalizowano zawartość schowka.");
    } finally {
      setBusyKey("");
    }
  };

  const handleRunMcpSelfTest = async (id?: McpCatalogServerId) => {
    setBusyKey(id ? `mcp-test:${id}` : "mcp-selftest");
    try {
      if (id) {
        const probe = await probeCatalogPresetHealth(id);
        setWowOutputTitle(`Zero-Port MCP Self-Test (${id}@${probe.pinnedVersion})`);
        setWowOutputText(
          probe.ok
            ? `✅ Połączenie stdio JSON-RPC sprawne\nLatencja: ${probe.latencyMs} ms\nNarzędzi: ${probe.toolsCount} (schematy OK)\nPrzykłady: ${probe.sampleTools.join(", ")}`
            : `❌ Błąd MCP ${id}: ${probe.error || "nieznany błąd"} (${probe.latencyMs} ms)`,
        );
        toast(probe.ok ? `🔍 MCP ${id}: OK (${probe.latencyMs} ms)` : `⚠ MCP ${id}: ${probe.error}`);
      } else {
        const res = await runMcpEcosystemSelfTest();
        setWowOutputTitle("Zero-Port MCP Ecosystem Self-Test");
        setWowOutputText(res.summary);
        toast(res.ok ? "🔍 MCP Self-Test OK" : "⚠ Część serwerów MCP wymaga połączenia na desktopie");
      }
    } finally {
      setBusyKey("");
    }
  };

  const handleFullUnlock = async () => {
    setBusyKey("full-unlock");
    try {
      const res = await runFullAutonomyUnlock({ connectDesktopMcp: true });
      setAutonomyProfileState("UNRESTRICTED");
      setWowOutputTitle("🔓 Pełne Odblokowanie Autonomii JARVIS (100%)");
      setWowOutputText(res.summary);
      void reloadSnapshot();
      toast(`🔓 Odblokowano 100% autonomii (${res.builtInToolsCount + res.connectedMcpToolsCount} narzędzi)`);
    } finally {
      setBusyKey("");
    }
  };

  const handleRunShowcaseDemo = async () => {
    setBusyKey("showcase");
    try {
      const res = await runOperatorShowcaseDemo({
        goal: oneCmdInput.trim() || undefined,
        speakOut: false,
      });
      setWowOutputTitle("🎬 Pokaz Popisowy JARVIS (Show-Off Demo)");
      setWowOutputText(res.markdownReport);
      void reloadSnapshot();
      toast(`🎬 Pokaz zakończony (${res.durationMs} ms · ${res.totalToolsCount} narz.)`);
    } finally {
      setBusyKey("");
    }
  };

  const handleToggleMcp = async (id: McpCatalogServerId, connected: boolean) => {
    setBusyKey(`mcp:${id}`);
    try {
      if (connected) {
        await disconnectCatalogPreset(id);
        toast(`Rozłączono MCP: ${id}`);
      } else {
        const res = await connectCatalogPreset(id);
        toast(res.ok ? `✅ Połączono MCP: ${id} (${res.tools.length} narzędzi)` : `⚠ ${res.error || "Nie udało się połączyć"}`);
      }
      void reloadSnapshot();
    } finally {
      setBusyKey("");
    }
  };

  const runningMission = missions.find((m) => m.status === "running");
  const runningStep = runningMission?.steps.find((s) => s.status === "running");
  const currentWorkText = activeTool
    ? `Narzędzie: ${activeTool}`
    : runningStep
      ? `${runningMission?.title}: ${runningStep.title}`
      : busyKey
        ? `Operacja: ${busyKey}`
        : "Gotowy (czuwanie)";

  const connectedMcpServers = mcpState.servers.filter((s) => s.status === "connected");
  const connectedToolsTotal = connectedMcpServers.reduce((acc, s) => acc + s.toolsCount, 0);
  const pendingApprovalList = missions.flatMap((m) =>
    m.steps
      .filter((s) => s.status === "waiting_approval")
      .map((s) => ({ mission: m, step: s })),
  );
  const verifiedFeed = summarizeVerification(auditEntries, checkpoints);

  return (
    <section className="cc-panel cc-operator-deck" aria-label="Centrum Operatora JARVIS">
      <div className="cc-panel-title">
        <span>1B. Centrum Operatora — Live Context, Misje, Zdarzenia, Workflow i MCP</span>
        <span className={`cc-badge ${autonomyProfile === "UNRESTRICTED" ? "ok" : "warn"}`}>
          {autonomyProfile === "UNRESTRICTED" ? `UNRESTRICTED 100% · ${toolDefs.length + connectedToolsTotal} narz.` : `${autonomyProfile} · ${toolDefs.length + connectedToolsTotal} narz.`}
        </span>
      </div>

      {/* 1. Pasek żywego statusu: Co JARVIS robi, jaki model, MCP i oczekujące zgody */}
      <div className="cc-live-strip" aria-label="Żywy status operatora">
        <div className="cc-topology-box">
          <small>CO JARVIS TERAZ ROBI</small>
          <strong>{currentWorkText}</strong>
        </div>
        <div className="cc-topology-box">
          <small>AKTYWNY MODEL / MÓZG</small>
          <strong>{activeBrain}</strong>
        </div>
        <div className="cc-topology-box">
          <small>POŁĄCZONE MCP (PRZYPIĘTE)</small>
          <strong>{connectedMcpServers.length}/{mcpState.servers.length} · {connectedToolsTotal} narz.</strong>
        </div>
        <div className="cc-topology-box">
          <small>OCZEKUJĄCE ZGODY / BŁĘDY</small>
          <strong>{pendingApprovalList.length} zgód · {appErrors.length} błędów</strong>
        </div>
      </div>

      {/* Pasek Operatora (cele dotykowe min. 44px) */}
      <div className="cc-operator-bar" role="toolbar" aria-label="Sterowanie operatorem JARVIS">
        <button type="button" className="cc-btn cc-btn-tall warn" onClick={handlePauseOperator}>
          ⏸ PAUZA
        </button>
        <button
          type="button"
          className="cc-btn cc-btn-tall danger"
          disabled={busyKey === "stop"}
          onClick={() => void handleStopOperator()}
        >
          ⏹ STOP
        </button>
        <button
          type="button"
          className="cc-btn cc-btn-tall primary"
          onClick={() => void handleResumeOperator()}
        >
          ▶ KONTYNUUJ
        </button>
        <button
          type="button"
          className="cc-btn cc-btn-tall"
          disabled={busyKey === "preview"}
          onClick={() => void handlePreviewDesktop()}
        >
          👁 PODGLĄD PULPITU
        </button>
        <button
          type="button"
          className="cc-btn cc-btn-tall warn"
          disabled={busyKey === "takeover"}
          onClick={() => void handleTakeoverControl()}
        >
          🖐 PRZEJMIJ STEROWANIE
        </button>
      </div>

      {(previewImgUrl || previewNote) && (
        <div className="cc-subcard">
          <div className="cc-subcard-head">
            <strong>Podgląd pulpitu</strong>
            <button
              type="button"
              className="cc-btn"
              onClick={() => {
                setPreviewImgUrl("");
                setPreviewNote("");
              }}
            >
              Zamknij
            </button>
          </div>
          {previewNote && <div className="cc-hint">{previewNote}</div>}
          {previewImgUrl && (
            <img src={previewImgUrl} alt="Podgląd pulpitu operatora" className="cc-preview-img" />
          )}
        </div>
      )}

      {/* 2. Szybkie rozszerzenia WOW + One-Command Missions + Research Mode */}
      <div className="cc-subcard" aria-label="Szybkie akcje operatora WOW">
        <div className="cc-subcard-head">
          <strong>Szybkie akcje WOW — Workbench, One-Command Mission, Research, Self-Repair</strong>
          <span className="cc-badge ok">Gotowość: {capReport ? `${capReport.readyCount}/${capReport.totalCount}` : "…"}</span>
        </div>
        <div className="cc-btn-row">
          <input
            type="text"
            className="cc-input"
            aria-label="Polecenie misji 1-komendą"
            placeholder="Misja 1-komendą (np. Sprawdź kondycję, sesje tmux i Pobrane)…"
            value={oneCmdInput}
            onChange={(e) => setOneCmdInput(e.target.value)}
          />
          <button
            type="button"
            className="cc-btn primary"
            disabled={busyKey === "one-cmd"}
            onClick={() => void handleRunOneCommandMission()}
          >
            🎯 Uruchom Misję
          </button>
          <input
            type="text"
            className="cc-input"
            aria-label="Zapytanie Research Mode"
            placeholder="Temat Research Mode (np. Wayland RemoteDesktop)…"
            value={researchInput}
            onChange={(e) => setResearchInput(e.target.value)}
          />
          <button
            type="button"
            className="cc-btn"
            disabled={busyKey === "research"}
            onClick={() => void handleRunResearch()}
          >
            🔬 Research Mode
          </button>
        </div>
        <div className="cc-btn-row">
          <button
            type="button"
            className="cc-btn primary"
            disabled={busyKey === "full-unlock"}
            onClick={() => void handleFullUnlock()}
          >
            🔓 Odblokuj 100% Autonomii
          </button>
          <button
            type="button"
            className="cc-btn primary"
            disabled={busyKey === "showcase"}
            onClick={() => void handleRunShowcaseDemo()}
          >
            🎬 Pokaz Popisowy (Show-Off Demo)
          </button>
          <button type="button" className="cc-btn primary" disabled={busyKey === "workbench"} onClick={() => void handleRunWorkbench()}>
            🛠 Jarvis Workbench
          </button>
          <button type="button" className="cc-btn" disabled={busyKey === "guardian"} onClick={() => void handleRunSmartGuardian()}>
            🛡 Smart Guardian
          </button>
          <button type="button" className="cc-btn warn" disabled={busyKey === "self-repair"} onClick={() => void handleRunSelfRepair()}>
            🩹 Self-Repair
          </button>
          <button type="button" className="cc-btn" disabled={busyKey === "clipboard"} onClick={() => void handleRunClipboardCopilot()}>
            📋 Schowek Copilot
          </button>
          <button type="button" className="cc-btn" disabled={busyKey === "mcp-selftest"} onClick={() => void handleRunMcpSelfTest()}>
            🔍 Self-Test MCP
          </button>
        </div>

        {capReport && (
          <div className="cc-cap-grid" aria-label="Capability Registry">
            {capReport.capabilities.map((cap) => (
              <div key={cap.id} className="cc-cap-pill" title={`${cap.detail}${cap.fixHint ? ` · Naprawa: ${cap.fixHint}` : ""}`}>
                <span>{cap.label}</span>
                <span className={`cc-badge ${statusTone(cap.status)}`}>{cap.status}</span>
              </div>
            ))}
          </div>
        )}

        {wowOutputText && (
          <div className="cc-row-card">
            <div className="cc-row-head">
              <strong>{wowOutputTitle || "Raport operatora"}</strong>
              <button type="button" className="cc-btn" onClick={() => { setWowOutputText(""); setWowOutputTitle(""); }}>
                Zamknij
              </button>
            </div>
            <pre className="cc-output-pre">{wowOutputText}</pre>
          </div>
        )}
      </div>

      {/* Kolejka kroków czekających na zatwierdzenie */}
      {pendingApprovalList.length > 0 && (
        <div className="cc-subcard" aria-label="Oczekujące zatwierdzenia">
          <div className="cc-subcard-head">
            <strong>Działania czekające na zatwierdzenie ({pendingApprovalList.length})</strong>
            <span className="cc-badge warn">Wymagana decyzja</span>
          </div>
          <div className="cc-list-stack">
            {pendingApprovalList.map(({ mission, step }) => (
              <div key={`${mission.id}:${step.id}`} className="cc-row-card">
                <div className="cc-row-head">
                  <strong>{mission.title} → {step.title}</strong>
                  <span className="cc-badge warn">{step.tool}</span>
                </div>
                <div className="cc-btn-row">
                  <button
                    type="button"
                    className="cc-btn ok"
                    onClick={() => {
                      missionManager.approveStep(mission.id, step.id);
                      void missionManager.startOrResume(mission.id);
                    }}
                  >
                    ✅ Zatwierdź i kontynuuj
                  </button>
                  <button
                    type="button"
                    className="cc-btn danger"
                    onClick={() => missionManager.rejectStep(mission.id, step.id)}
                  >
                    ✖ Odrzuć
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Siatka 2x2: Context Snapshot + Mission Control */}
      <div className="cc-grid-2">
        <div className="cc-subcard" aria-label="Context Engine">
          <div className="cc-subcard-head">
            <strong>Context Engine — Stan systemu ($0)</strong>
            <button
              type="button"
              className="cc-btn"
              disabled={busyKey === "ctx"}
              onClick={() => void reloadSnapshot()}
            >
              Odśwież stan
            </button>
          </div>
          {ctxSnap ? (
            <div className="cc-kv-grid">
              <div className="cc-kv-item">
                <span>Sesja / Platforma</span>
                <strong>{ctxSnap.session} ({ctxSnap.platform})</strong>
              </div>
              <div className="cc-kv-item">
                <span>Aktywne okno</span>
                <strong>{ctxSnap.activeWindow?.title || "brak / niedostępne"}</strong>
              </div>
              <div className="cc-kv-item">
                <span>Okna / Monitory</span>
                <strong>
                  {ctxSnap.windowsCount} ok. · {ctxSnap.monitorCount} mon.
                  {ctxSnap.activeWorkspace !== null ? ` · Pulpit ${ctxSnap.activeWorkspace + 1}/${ctxSnap.workspaceCount || "?"}` : ""}
                </strong>
              </div>
              <div className="cc-kv-item">
                <span>Trwałe sesje tmux</span>
                <strong>{ctxSnap.tmuxAvailable ? `${ctxSnap.terminalSessions.length} sesji` : "tmux niedostępny"}</strong>
              </div>
              <div className="cc-kv-item">
                <span>Audio / Dysk</span>
                <strong>
                  {ctxSnap.audio.available ? `${ctxSnap.audio.backend} ${ctxSnap.audio.percent ?? "?"}%` : "brak"} · wolne {ctxSnap.diskFreePercent !== null ? `${ctxSnap.diskFreePercent}%` : "?"}
                </strong>
              </div>
              <div className="cc-kv-item">
                <span>Ollama / Agent :3230</span>
                <strong>{ctxSnap.ollama.status} ({ctxSnap.ollama.modelsCount}) · {ctxSnap.jarvisAgent}</strong>
              </div>
              <div className="cc-kv-item">
                <span>Wayland Portal / Bridge</span>
                <strong>{ctxSnap.xdgPortal} / {ctxSnap.gnomeBridge}</strong>
              </div>
              <div className="cc-kv-item">
                <span>BrowserBridge</span>
                <strong>{ctxSnap.browser.connected ? (ctxSnap.browser.activeTitle || ctxSnap.browser.activeUrl || "połączony") : "rozłączony"}</strong>
              </div>
            </div>
          ) : (
            <div className="cc-hint">Pobieranie kontekstu środowiska…</div>
          )}
        </div>

        <div className="cc-subcard" aria-label="Mission Control">
          <div className="cc-subcard-head">
            <strong>Mission Control — Trwałe misje</strong>
            <div className="cc-btn-row">
              <button
                type="button"
                className="cc-btn primary"
                disabled={busyKey === "preset:prepare_jarvis_workspace"}
                onClick={() => void handleRunPresetMission("prepare_jarvis_workspace")}
              >
                ▶ Przygotuj środowisko JARVIS
              </button>
              <button
                type="button"
                className="cc-btn"
                disabled={busyKey === "preset:diagnose_desktop_health"}
                onClick={() => void handleRunPresetMission("diagnose_desktop_health")}
              >
                🩺 Diagnostyka
              </button>
            </div>
          </div>
          {missions.length === 0 ? (
            <div className="cc-hint">Brak aktywnych misji. Uruchom preset albo zleć misję głosowo.</div>
          ) : (
            <div className="cc-list-stack">
              {missions.slice(0, 4).map((m) => {
                const done = m.steps.filter((s) => s.status === "completed").length;
                const pendingStep = m.steps.find((s) => s.status === "waiting_approval");
                return (
                  <div key={m.id} className="cc-row-card">
                    <div className="cc-row-head">
                      <strong>{m.title}</strong>
                      <span className={`cc-badge ${statusTone(m.status)}`}>
                        {m.status} · {done}/{m.steps.length}
                      </span>
                    </div>
                    {m.verificationSummary && <div className="cc-hint">{m.verificationSummary}</div>}
                    <div className="cc-btn-row">
                      {m.status === "paused" && (
                        <button
                          type="button"
                          className="cc-btn primary"
                          onClick={() => void missionManager.startOrResume(m.id)}
                        >
                          Wznów
                        </button>
                      )}
                      {pendingStep && (
                        <button
                          type="button"
                          className="cc-btn ok"
                          onClick={() => {
                            missionManager.approveStep(m.id, pendingStep.id);
                            void missionManager.startOrResume(m.id);
                          }}
                        >
                          Zatwierdź krok: {pendingStep.title}
                        </button>
                      )}
                      {m.status !== "completed" && m.status !== "cancelled" && (
                        <button
                          type="button"
                          className="cc-btn danger"
                          onClick={() => missionManager.stop(m.id)}
                        >
                          Zatrzymaj
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Siatka 2x2: Historia narzędzi & Weryfikacja + Smart Guardian & Radar błędów */}
      <div className="cc-grid-2">
        <div className="cc-subcard" aria-label="Wywołania narzędzi i weryfikacja">
          <div className="cc-subcard-head">
            <strong>Wywołane narzędzia &amp; Weryfikacja rezultatów</strong>
            <span className="cc-badge ok">{verifiedFeed.length} ost.</span>
          </div>
          {verifiedFeed.length === 0 ? (
            <div className="cc-hint">Brak wywołanych narzędzi w tej sesji — po pierwszym zadaniu zobaczysz tu dowód weryfikacji.</div>
          ) : (
            <div className="cc-list-stack">
              {verifiedFeed.map((item) => (
                <div key={item.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{item.tool}</strong>
                    <span className={`cc-badge ${item.tone}`}>{item.badge}</span>
                  </div>
                  <div className="cc-hint">{item.detail.slice(0, 140)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cc-subcard" aria-label="Smart Guardian i wykryte błędy">
          <div className="cc-subcard-head">
            <strong>Event Engine &amp; Radar Błędów ({appErrors.length})</strong>
            <div className="cc-btn-row">
              <button type="button" className="cc-btn" onClick={() => void triggerDesktopEventScan()}>
                Skanuj teraz
              </button>
              <button
                type="button"
                className="cc-btn warn"
                disabled={busyKey === "self-repair"}
                onClick={() => void handleRunSelfRepair(appErrors[0]?.message)}
              >
                🩹 Napraw
              </button>
            </div>
          </div>
          {appErrors.length > 0 && (
            <div className="cc-list-stack">
              {appErrors.slice(0, 2).map((err, i) => (
                <div key={`${err.at}_${i}`} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>Błąd [{err.scope}]</strong>
                    <span className="cc-badge err">ERROR</span>
                  </div>
                  <div className="cc-hint">{err.message.slice(0, 140)}</div>
                </div>
              ))}
            </div>
          )}
          {!eventState.available ? (
            <div className="cc-hint">Silnik zdarzeń lokalnych działa w aplikacji desktopowej Electron (Pobrane, dysk, Ollama, :3230).</div>
          ) : (
            <>
              <div className="cc-btn-row">
                {eventState.rules.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`cc-btn ${r.enabled ? "primary" : ""}`}
                    onClick={() => void toggleDesktopEventRule(r.id, !r.enabled)}
                  >
                    {r.enabled ? "✓" : "○"} {r.title}
                  </button>
                ))}
              </div>
              <div className="cc-list-stack">
                {eventState.events.slice(0, 3).map((ev) => {
                  const fileName = typeof ev.payload?.fileName === "string" ? ev.payload.fileName : "";
                  const category = typeof ev.payload?.category === "string" ? ev.payload.category : undefined;
                  return (
                    <div key={ev.id} className="cc-row-card">
                      <div className="cc-row-head">
                        <strong>{ev.title}</strong>
                        <span className={`cc-badge ${statusTone(ev.severity)}`}>{ev.severity}</span>
                      </div>
                      <div className="cc-hint">{ev.detail}</div>
                      <div className="cc-btn-row">
                        {ev.kind === "download_new" && fileName && (
                          <button
                            type="button"
                            className="cc-btn primary"
                            onClick={() => void organizeDownloadEvent(fileName, category)}
                          >
                            {ev.suggestedAction || "Uporządkuj"}
                          </button>
                        )}
                        {!ev.acknowledged && (
                          <button type="button" className="cc-btn" onClick={() => void acknowledgeDesktopEvent(ev.id)}>
                            OK
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {eventState.undoableMoves.length > 0 && (
                  <button
                    type="button"
                    className="cc-btn warn"
                    onClick={() => {
                      const last = eventState.undoableMoves[eventState.undoableMoves.length - 1];
                      if (last) void undoDownloadOrganize(last.undoId);
                    }}
                  >
                    ↩ Cofnij ostatnie przeniesienie ({eventState.undoableMoves[eventState.undoableMoves.length - 1]?.fileName})
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Siatka 2x2: Teach Jarvis Workflow Recorder & Przypięte Serwery MCP */}
      <div className="cc-grid-2">
        <div className="cc-subcard" aria-label="Teach Jarvis Workflow Recorder">
          <div className="cc-subcard-head">
            <strong>Teach Jarvis — Nagrywanie procedur</strong>
            <button
              type="button"
              className="cc-btn"
              onClick={() => {
                const res = installStarterWorkflowTemplates();
                toast(res.added > 0 ? `✅ Dodano ${res.added} szablony Teach Jarvis` : "Szablony są już wgrane.");
              }}
            >
              + Szablony startowe
            </button>
          </div>

          <div className="cc-btn-row">
            <input
              type="text"
              className="cc-input"
              placeholder="Nazwa procedury (np. Wydanie JARVIS)…"
              value={wfNameInput}
              onChange={(e) => setWfNameInput(e.target.value)}
            />
            {!wfState.recording ? (
              <button
                type="button"
                className="cc-btn primary"
                onClick={() => {
                  startWorkflowRecording(wfNameInput || "Nowa procedura");
                  toast("⏺ Nagrywanie sekwencji narzędzi rozpoczęte.");
                }}
              >
                ⏺ Nagraj workflow
              </button>
            ) : (
              <button
                type="button"
                className="cc-btn danger"
                onClick={() => {
                  const res = stopWorkflowRecording();
                  toast(res.ok ? `✅ Zapisano procedurę: ${res.procedure?.name}` : `⚠ ${res.error}`);
                }}
              >
                ⏹ Zapisz ({wfState.recording.steps.length} kr.)
              </button>
            )}
          </div>

          {wfState.procedures.length > 0 && (
            <div className="cc-list-stack">
              {wfState.procedures.slice(0, 4).map((proc) => (
                <div key={proc.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{proc.name}</strong>
                    <span className="cc-badge ok">{proc.steps.length} kroków</span>
                  </div>
                  <div className="cc-hint">{proc.steps.map((s) => s.tool).join(" → ")}</div>
                  <div className="cc-btn-row">
                    <button
                      type="button"
                      className="cc-btn primary"
                      onClick={() => void replayWorkflowAsMission(proc.id, {}, { autoStart: true })}
                    >
                      ▶ Odtwórz
                    </button>
                    <button type="button" className="cc-btn" onClick={() => deleteSavedWorkflow(proc.id)}>
                      Usuń
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cc-subcard" aria-label="Specjalistyczne Serwery MCP">
          <div className="cc-subcard-head">
            <strong>Ekosystem MCP (przypięte wersje, zero @latest)</strong>
            <button type="button" className="cc-btn" onClick={() => setShowOptionalMcp((v) => !v)}>
              {showOptionalMcp ? "Ukryj audyt opcjonalnych" : "Audyt bezpieczeństwa MCP"}
            </button>
          </div>
          <div className="cc-list-stack">
            {mcpState.servers.map((srv) => {
              const isConn = srv.status === "connected";
              return (
                <div key={srv.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{srv.title} <small>({srv.pinnedVersion} · {srv.license})</small></strong>
                    <span className={`cc-badge ${statusTone(srv.status)}`}>
                      {srv.status} · {srv.toolsCount} narz.{srv.lastLatencyMs ? ` · ${srv.lastLatencyMs} ms` : ""}
                    </span>
                  </div>
                  <div className="cc-hint">{srv.description}{srv.lastError ? ` · Błąd: ${srv.lastError}` : ""}</div>
                  <div className="cc-btn-row">
                    <button
                      type="button"
                      className={`cc-btn ${isConn ? "warn" : "primary"}`}
                      disabled={busyKey === `mcp:${srv.id}` || !mcpState.desktopAvailable}
                      onClick={() => void handleToggleMcp(srv.id, isConn)}
                    >
                      {isConn ? "Rozłącz" : "Połącz MCP"}
                    </button>
                    <button
                      type="button"
                      className="cc-btn"
                      disabled={busyKey === `mcp-test:${srv.id}` || !mcpState.desktopAvailable}
                      onClick={() => void handleRunMcpSelfTest(srv.id)}
                    >
                      🔍 Testuj
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {showOptionalMcp && (
            <div className="cc-list-stack">
              {OPTIONAL_MCP_EVALUATIONS.map((opt) => (
                <div key={opt.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{opt.packageSpec}</strong>
                    <span className="cc-badge warn">{opt.decision}</span>
                  </div>
                  <div className="cc-hint">{opt.rationale} · {opt.securityNotes}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
