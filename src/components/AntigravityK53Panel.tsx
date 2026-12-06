import { useCallback, useEffect, useRef, useState } from "react";
import { Cpu, Laptop, Play, RefreshCw, ShieldAlert, Square, Terminal, Wrench } from "lucide-react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { isDesktop } from "../lib/desktop";
import { copyWithToast, toast } from "../lib/toast";
import {
  ANTIGRAVITY_LAPTOP_PRESETS,
  configureAntigravityLaptopMcp,
  getAntigravityK53Status,
  runAntigravityK53,
  setupAntigravityK53,
  stopAntigravityK53,
  subscribeAntigravityK53Exit,
  subscribeAntigravityK53Output,
  type AntigravityK53Status,
} from "../lib/antigravityK53";

export default function AntigravityK53Panel({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const desktopMode = isDesktop();

  const [status, setStatus] = useState<AntigravityK53Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [allowPowerMcp, setAllowPowerMcp] = useState(false);

  const [prompt, setPrompt] = useState(ANTIGRAVITY_LAPTOP_PRESETS[0].prompt);
  const [cwd, setCwd] = useState("");
  const [model, setModel] = useState("");
  const [runningTask, setRunningTask] = useState(false);
  const [outputLog, setOutputLog] = useState("");
  const [actionNotes, setActionNotes] = useState<string[]>([]);
  const logRef = useRef<HTMLPreElement | null>(null);

  const refresh = useCallback(async () => {
    if (!desktopMode) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const s = await getAntigravityK53Status();
      setStatus(s);
    } finally {
      setLoading(false);
    }
  }, [desktopMode]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!desktopMode) return;
    const unsubOut = subscribeAntigravityK53Output((ev) => {
      const prefix = ev.stream === "stderr" ? "[stderr] " : "";
      setOutputLog((prev) => (prev + prefix + ev.chunk).slice(-48000));
    });
    const unsubExit = subscribeAntigravityK53Exit((ev) => {
      setRunningTask(false);
      if (ev.error) {
        setOutputLog((prev) => (prev + "\n[ZAKOŃCZONO Z BŁĘDEM] " + ev.error + "\n").slice(-48000));
      } else {
        setOutputLog((prev) => (prev + "\n[ZAKOŃCZONO kod=" + String(ev.code ?? 0) + "]\n").slice(-48000));
      }
      void refresh();
    });
    return () => {
      unsubOut();
      unsubExit();
    };
  }, [desktopMode, refresh]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [outputLog]);

  const handleSetupRepair = async () => {
    setBusyAction("setup");
    setActionNotes([]);
    try {
      const res = await setupAntigravityK53({
        installQemu: true,
        installCli: true,
        enableLaptopControl: true,
        allowPower: allowPowerMcp,
      });
      if (res.actions?.length) setActionNotes(res.actions);
      if (res.status) setStatus(res.status);
      else await refresh();
      if (res.ok) {
        toast("Antigravity K53 i sterowanie laptopem skonfigurowane.");
      } else {
        toast(res.manualHint || res.error || "Wymagane dodatkowe kroki w terminalu.");
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMcp = async (enable: boolean) => {
    setBusyAction("mcp");
    try {
      const res = await configureAntigravityLaptopMcp({
        enabled: enable,
        allowPower: allowPowerMcp,
      });
      await refresh();
      if (res.ok) {
        toast(enable ? "Podpięto sterowanie laptopem (MCP jarvis-laptop) do Antigravity." : "Odłączono MCP jarvis-laptop.");
      } else {
        toast(res.error || "Nie udało się zapisać konfiguracji MCP.");
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRun = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      toast("Wpisz polecenie dla Antigravity.");
      return;
    }
    setRunningTask(true);
    setOutputLog((prev) => (prev ? prev + "\n\n" : "") + "▶ $ agy -p \"" + cleanPrompt + "\"\n");
    try {
      const res = await runAntigravityK53({
        prompt: cleanPrompt,
        cwd: cwd.trim() || undefined,
        model: model.trim() || undefined,
      });
      if (!res.ok && res.error && !outputLog.includes(res.error)) {
        setOutputLog((prev) => (prev + "\n[BŁĄD] " + res.error + "\n").slice(-48000));
      } else if (res.stdout && outputLog.length < 16) {
        setOutputLog((prev) => (prev + res.stdout + "\n").slice(-48000));
      }
    } finally {
      setRunningTask(false);
      void refresh();
    }
  };

  const handleStop = async () => {
    setBusyAction("stop");
    try {
      await stopAntigravityK53();
      setRunningTask(false);
      toast("Wysłano sygnał zatrzymania Antigravity.");
      void refresh();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="modal-wrap" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Antigravity K53 — wbudowany agent i sterowanie laptopem"
        {...dialogTrap}
        style={{ maxWidth: 860 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head">
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Terminal size={18} />
            Antigravity K53 w JARVIS
          </h2>
          <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>

        <div className="panel-body">
          {!desktopMode ? (
            <div className="journal-card">
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Dostępne w aplikacji JARVIS na komputerze Ubuntu/Linux</div>
              <p className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
                Ten moduł uruchamia Google Antigravity CLI wewnątrz JARVIS-a z emulacją QEMU dla procesorów bez AVX/AES/PCLMULQDQ
                (np. ASUS K53TK AMD A6-3420M, limit RAM 768 MiB) oraz udostępnia mu narzędzia sterowania laptopem przez MCP (`jarvis-laptop`).
              </p>
            </div>
          ) : (
            <>
              <div className="journal-card" style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Cpu size={16} />
                    <strong>Kompatybilność ASUS K53TK / Linux</strong>
                    <span
                      className="chip"
                      style={{
                        borderColor: status?.k53Ready ? "var(--ok, #34d399)" : "var(--gold, #d9a400)",
                        color: status?.k53Ready ? "var(--ok, #34d399)" : "var(--gold, #d9a400)",
                      }}
                    >
                      {loading ? "Sprawdzam…" : status?.k53Ready ? "K53 GOTOWY" : "WYMAGA KONFIGURACJI"}
                    </span>
                    <span
                      className="chip"
                      style={{
                        borderColor: status?.canControlLaptop ? "var(--cyan, #6ce7ff)" : "var(--line)",
                      }}
                    >
                      <Laptop size={12} style={{ marginRight: 4 }} />
                      {status?.canControlLaptop ? "Sterowanie laptopem: ON" : "Sterowanie laptopem: OFF"}
                    </span>
                  </div>
                  <button type="button" className="chip" onClick={() => void refresh()} disabled={loading || busyAction !== null}>
                    <RefreshCw size={12} style={{ marginRight: 4 }} /> Odśwież
                  </button>
                </div>

                {status && (
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 8, display: "grid", gap: 4 }}>
                    <div>
                      <strong>CPU:</strong> {status.hardware.modelName} ({status.hardware.cores} rdzeni)
                      {status.hardware.needsQemuCompat
                        ? ` · tryb QEMU (${status.hardware.missingAgyFlags.join(", ")})`
                        : " · natywny"}
                    </div>
                    <div>
                      <strong>RAM:</strong> {status.memory.availableMB} MB wolne / {status.memory.totalMB} MB łącznie
                      {status.memory.isLowMemory4GB ? " · limit GOMEMLIMIT=768MiB, maks. 2 sesje" : ""}
                    </div>
                    <div>
                      <strong>QEMU:</strong> {status.qemuPath || "brak (`qemu-user`)"} ·{" "}
                      <strong>CLI `agy`:</strong>{" "}
                      {status.agy.installed
                        ? `${status.agy.agyPath} (${status.agy.wrapped ? "wrapper K53 aktywny" : status.agy.isElf ? "SUROWY ELF — kliknij Napraw!" : "zainstalowany"})`
                        : "brak"}
                    </div>
                    <div>
                      <strong>Mostek MCP `jarvis-laptop`:</strong>{" "}
                      {status.mcp.mcpConfigured ? "Podpięty (~/.gemini/config/mcp_config.json)" : "Niepodpięty"} ·{" "}
                      <strong>allowNonWorkspaceAccess:</strong> {status.mcp.allowNonWorkspaceAccess ? "tak" : "nie"}
                    </div>
                  </div>
                )}

                {status?.issues && status.issues.length > 0 && (
                  <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--gold, #d9a400)", fontSize: 12.5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                      <ShieldAlert size={14} /> Do zrobienia:
                    </div>
                    <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
                      {status.issues.map((iss, idx) => (
                        <li key={idx}>{iss}</li>
                      ))}
                    </ul>
                    {!status.qemuPath && (
                      <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <code>sudo apt-get update && sudo apt-get install -y qemu-user</code>
                        <button
                          type="button"
                          className="chip"
                          onClick={() => void copyWithToast("sudo apt-get update && sudo apt-get install -y qemu-user", "Skopiowano komendę QEMU")}
                        >
                          Kopiuj
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {actionNotes.length > 0 && (
                  <div style={{ marginTop: 8, fontSize: 12, color: "var(--cyan, #6ce7ff)" }}>
                    {actionNotes.map((n, idx) => (
                      <div key={idx}>• {n}</div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, padding: "8px 14px" }}
                    disabled={busyAction !== null}
                    onClick={() => void handleSetupRepair()}
                  >
                    <Wrench size={14} style={{ marginRight: 6 }} />
                    {busyAction === "setup" ? "Konfiguruję…" : "Zainstaluj / Napraw K53 + Podłącz Laptop"}
                  </button>

                  {status?.mcp.mcpConfigured ? (
                    <button
                      type="button"
                      className="chip"
                      disabled={busyAction !== null}
                      onClick={() => void handleToggleMcp(false)}
                    >
                      Odłącz MCP Laptopa
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="chip"
                      disabled={busyAction !== null}
                      onClick={() => void handleToggleMcp(true)}
                    >
                      Podepnij MCP Laptopa
                    </button>
                  )}

                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={allowPowerMcp}
                      onChange={(e) => setAllowPowerMcp(e.target.checked)}
                    />
                    Zezwól Antigravity na akcje zasilania (uśpij/restart/wyłącz)
                  </label>
                </div>
              </div>

              <div className="journal-card">
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Uruchom zadanie w Antigravity wewnątrz JARVIS-a</div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                  {ANTIGRAVITY_LAPTOP_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="chip"
                      onClick={() => setPrompt(p.prompt)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  placeholder="Wpisz zadanie dla Antigravity (np. Otwórz Firefox, sprawdź okna, napraw projekt lub wycisz dźwięk)…"
                  style={{ width: "100%", marginBottom: 8 }}
                />

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                  <input
                    type="text"
                    value={cwd}
                    onChange={(e) => setCwd(e.target.value)}
                    placeholder="Katalog roboczy (opcjonalnie, domyślnie $HOME)"
                    style={{ flex: "1 1 240px" }}
                  />
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Model (opcjonalnie)"
                    style={{ flex: "0 1 180px" }}
                  />
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ width: "auto", marginTop: 0, padding: "8px 16px" }}
                    disabled={runningTask || !status?.agy.installed}
                    onClick={() => void handleRun()}
                  >
                    <Play size={14} style={{ marginRight: 6 }} />
                    {runningTask ? "Antigravity pracuje…" : "Uruchom w Antigravity"}
                  </button>
                  {runningTask && (
                    <button
                      type="button"
                      className="chip"
                      style={{ borderColor: "var(--bad, #f87171)", color: "var(--bad, #f87171)" }}
                      onClick={() => void handleStop()}
                    >
                      <Square size={12} style={{ marginRight: 4 }} /> Zatrzymaj
                    </button>
                  )}
                  {outputLog && (
                    <button type="button" className="chip" onClick={() => setOutputLog("")}>
                      Wyczyść konsolę
                    </button>
                  )}
                </div>

                <pre
                  ref={logRef}
                  style={{
                    margin: 0,
                    padding: 10,
                    minHeight: 160,
                    maxHeight: 280,
                    overflow: "auto",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "rgba(0,0,0,0.35)",
                    fontSize: 12,
                    lineHeight: 1.45,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {outputLog || "Wyjście Antigravity K53 pojawi się tutaj na żywo…"}
                </pre>
              </div>
            </>
          )}
        </div>

        <div className="panel-foot">
          <button type="button" className="btn" onClick={onClose}>
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
}
