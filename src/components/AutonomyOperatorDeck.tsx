import { useCallback, useEffect, useState } from "react";
import {
  pauseAutonomousSupervisor,
  resumeAutonomousSupervisor,
  triggerGlobalEmergencyStop,
} from "../lib/autonomousSupervisor";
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
import {
  connectCatalogPreset,
  disconnectCatalogPreset,
  getMcpCatalogState,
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
import { toast } from "../lib/toast";
import {
  deleteSavedWorkflow,
  getWorkflowRecorderState,
  replayWorkflowAsMission,
  startWorkflowRecording,
  stopWorkflowRecording,
  subscribeWorkflowRecorder,
  type WorkflowRecorderSnapshot,
} from "../lib/workflowRecorder";

function statusTone(status: string): "ok" | "warn" | "err" {
  if (status === "completed" || status === "connected" || status === "online" || status === "available" || status === "ok") {
    return "ok";
  }
  if (status === "paused" || status === "waiting_approval" || status === "running" || status === "warn" || status === "info" || status === "connecting") {
    return "warn";
  }
  return "err";
}

export function AutonomyOperatorDeck() {
  const [ctxSnap, setCtxSnap] = useState<UnifiedContextSnapshot | null>(null);
  const [missions, setMissions] = useState<DurableMission[]>(() => missionManager.list());
  const [eventState, setEventState] = useState<DesktopEventEngineState>(() => getDesktopEventState());
  const [mcpState, setMcpState] = useState<McpCatalogSnapshot>(() => getMcpCatalogState());
  const [wfState, setWfState] = useState<WorkflowRecorderSnapshot>(() => getWorkflowRecorderState());
  const [previewImgUrl, setPreviewImgUrl] = useState<string>("");
  const [previewNote, setPreviewNote] = useState<string>("");
  const [wfNameInput, setWfNameInput] = useState<string>("");
  const [busyKey, setBusyKey] = useState<string>("");

  const reloadSnapshot = useCallback(async () => {
    setBusyKey("ctx");
    try {
      const snap = await captureUnifiedContextSnapshot();
      setCtxSnap(snap);
    } finally {
      setBusyKey("");
    }
  }, []);

  useEffect(() => {
    const offMissions = missionManager.subscribe(setMissions);
    const offEvents = subscribeDesktopEvents(setEventState);
    const offMcp = subscribeMcpCatalog(setMcpState);
    const offWf = subscribeWorkflowRecorder(setWfState);
    void missionManager.hydrateFromDisk();
    void refreshDesktopEvents();
    void reloadSnapshot();
    return () => {
      offMissions();
      offEvents();
      offMcp();
      offWf();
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
      toast("⏹ STOP: przerwano bieżące misje i ruch pulpitu.");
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

  return (
    <section className="cc-panel cc-operator-deck" aria-label="Centrum Operatora JARVIS">
      <div className="cc-panel-title">
        <span>1B. Centrum Operatora — Live Context, Misje, Zdarzenia, Workflow i MCP</span>
        <span className="cc-badge ok">Świadomość + Kontrola</span>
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

      {/* Siatka 2x2: Event Engine + Workflow Recorder & Specjalistyczne MCP */}
      <div className="cc-grid-2">
        <div className="cc-subcard" aria-label="Event Engine">
          <div className="cc-subcard-head">
            <strong>Event Engine — Reagowanie na zdarzenia ($0)</strong>
            <button
              type="button"
              className="cc-btn"
              onClick={() => void triggerDesktopEventScan()}
            >
              Skanuj teraz
            </button>
          </div>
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
                {eventState.events.slice(0, 4).map((ev) => {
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

        <div className="cc-subcard" aria-label="Workflow Recorder i MCP">
          <div className="cc-subcard-head">
            <strong>Workflow Recorder &amp; Specjalistyczne MCP</strong>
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
              {wfState.procedures.slice(0, 3).map((proc) => (
                <div key={proc.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{proc.name}</strong>
                    <span className="cc-badge ok">{proc.steps.length} kroków</span>
                  </div>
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

          <div className="cc-list-stack">
            {mcpState.servers.map((srv) => {
              const isConn = srv.status === "connected";
              return (
                <div key={srv.id} className="cc-row-card">
                  <div className="cc-row-head">
                    <strong>{srv.title}</strong>
                    <span className={`cc-badge ${statusTone(srv.status)}`}>
                      {srv.status} · {srv.toolsCount} narz.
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
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
