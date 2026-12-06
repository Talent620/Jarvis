import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Headphones, Laptop, Play, Radio, RefreshCw, ShieldAlert, Smartphone, Square } from "lucide-react";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import {
  detectLocalPeerRole,
  disableHeadsetCommandMode,
  enableHeadsetCommandMode,
  fetchDualCortexState,
  getLatestDualCortexSnapshot,
  pushCrossDeviceHandoff,
  sendDualCortexCommand,
  subscribeDualCortexEvents,
  triggerDualCortexEmergencyStop,
  type DualCortexDropItem,
  type DualCortexStateSnapshot,
  type DualCortexStepEvent,
} from "../lib/dualCortexClient";
import { toast } from "../lib/toast";

const QUICK_COMMANDS = [
  "Ogarnij ten błąd co wyskoczył na Ubuntu",
  "Przerzuć to co mam teraz otwarte na kompie na telefon",
  "Znajdź w plikach ten ostatni projekt i odpal go",
  "Pokaż otwarte okna na Ubuntu",
  "Odpisz mu na WhatsAppie, że zaraz będę",
];

export default function DualCortexCockpit({
  onClose,
  onOpenQrPair,
  onOpenLiveVoice,
}: {
  onClose: () => void;
  onOpenQrPair?: () => void;
  onOpenLiveVoice?: () => void;
}) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const initial = getLatestDualCortexSnapshot();

  const [state, setState] = useState<DualCortexStateSnapshot | null>(initial.state);
  const [steps, setSteps] = useState<DualCortexStepEvent[]>(initial.steps);
  const [lastHandoff, setLastHandoff] = useState<DualCortexDropItem | null>(initial.lastHandoff);
  const [loading, setLoading] = useState(false);
  const [headsetActive, setHeadsetActive] = useState(false);
  const [commandInput, setCommandInput] = useState(QUICK_COMMANDS[0]);
  const [handoffText, setHandoffText] = useState("");
  const [lastSummary, setLastSummary] = useState("");
  const localRole = detectLocalPeerRole();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await fetchDualCortexState(true);
      if (snap) setState(snap);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeDualCortexEvents((snap, st, handoff) => {
      if (snap) setState(snap);
      setSteps(st);
      setLastHandoff(handoff);
    });
    void refresh();
    return () => {
      unsub();
    };
  }, [refresh]);

  const toggleHeadsetMode = async () => {
    if (headsetActive) {
      disableHeadsetCommandMode();
      setHeadsetActive(false);
      toast("Wyłączono tryb pilota słuchawek Bluetooth.");
      return;
    }
    const res = await enableHeadsetCommandMode({
      onToggleMute: () => toast("Przycisk Play na słuchawkach — przełącznik mikrofonu gotowy."),
      onBargeIn: () => toast("Przycisk Pause na słuchawkach — Barge-In gotowy."),
      onEmergencyStop: () => {
        void triggerDualCortexEmergencyStop().then((r) => toast(r.summary));
      },
    });
    setHeadsetActive(true);
    toast(
      res.wakeLock
        ? "Tryb Słuchawek + WakeLock aktywny (ekran telefonu nie uśnie)."
        : "Tryb pilota słuchawek Bluetooth aktywny.",
    );
  };

  const handleRunCommand = async (rawCmd?: string) => {
    const cmd = (rawCmd ?? commandInput).trim();
    if (!cmd) {
      toast("Wpisz polecenie głosowe/tekstowe dla Ubuntu lub Androida.");
      return;
    }
    setLoading(true);
    try {
      const res = await sendDualCortexCommand(cmd);
      const msg = res.result?.spokenSummary || (res.ok ? "Wykonano polecenie." : res.error || "Nie udało się wykonać polecenia (sprawdź czy działa JARVIS Live :3230).");
      setLastSummary(msg);
      toast(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleHandoff = async (target: "android" | "ubuntu") => {
    const val = handoffText.trim() || state?.ubuntu?.clipboard || state?.ubuntu?.activeWindow?.title || "";
    if (!val) {
      toast("Wpisz link/tekst lub skopiuj coś do schowka przed transferem.");
      return;
    }
    const res = await pushCrossDeviceHandoff({
      value: val,
      title: `Transfer (${localRole})`,
      targetDevice: target,
    });
    if (res.ok) {
      setHandoffText("");
      toast(target === "android" ? "Wysłano na telefon Android." : "Wysłano na komputer Ubuntu.");
    } else {
      toast(res.error || "Błąd transferu między urządzeniami.");
    }
  };

  const handleEmergencyStop = async () => {
    const res = await triggerDualCortexEmergencyStop();
    setLastSummary(res.summary);
    toast(res.summary);
  };

  return (
    <div className="modal-wrap" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Dual-Cortex — Sterowanie Ubuntu i Androidem"
        {...dialogTrap}
        style={{ maxWidth: 900 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head">
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Radio size={18} />
            Dual-Cortex: Ubuntu + Android
          </h2>
          <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>

        <div className="panel-body">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, padding: "8px 14px", background: headsetActive ? "rgba(52, 211, 153, 0.16)" : undefined }}
              onClick={() => void toggleHeadsetMode()}
            >
              <Headphones size={14} style={{ marginRight: 6 }} />
              {headsetActive ? "Tryb Słuchawek: AKTYWNY" : "Włącz Tryb Słuchawek + WakeLock"}
            </button>

            {onOpenLiveVoice && (
              <button type="button" className="chip" onClick={() => { onClose(); onOpenLiveVoice(); }}>
                Rozmowa Live
              </button>
            )}

            {onOpenQrPair && (
              <button type="button" className="chip" onClick={() => { onClose(); onOpenQrPair(); }}>
                Paruj Telefon QR / LAN
              </button>
            )}

            <button type="button" className="chip" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={12} style={{ marginRight: 4 }} /> Odśwież radar
            </button>

            <button
              type="button"
              className="chip"
              style={{ marginLeft: "auto", borderColor: "var(--bad, #f87171)", color: "var(--bad, #f87171)", fontWeight: 600 }}
              onClick={() => void handleEmergencyStop()}
            >
              <Square size={12} style={{ marginRight: 4 }} /> AWARYJNY STOP
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginBottom: 12 }}>
            <div className="journal-card">
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 6 }}>
                <Laptop size={15} /> Kora Ubuntu ({state?.ubuntu.sessionType || "niepołączono"})
              </div>
              <div className="muted" style={{ fontSize: 12.5, display: "grid", gap: 4 }}>
                <div><strong>Audio:</strong> {state?.ubuntu.audioBackend || "brak"} · Słuchawki: {state?.ubuntu.headsetConnected ? "podpięte" : "nie wykryto"}</div>
                <div><strong>Aktywne okno:</strong> {state?.ubuntu.activeWindow?.title || "brak"}</div>
                <div><strong>Otwarte okna:</strong> {state?.ubuntu.openWindows?.length ?? 0}</div>
                {state?.ubuntu.lastError && (
                  <div style={{ color: "var(--gold, #d9a400)" }}>
                    <ShieldAlert size={12} style={{ marginRight: 4 }} />
                    {state.ubuntu.lastError}
                  </div>
                )}
              </div>
            </div>

            <div className="journal-card">
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 6 }}>
                <Smartphone size={15} /> Kora Android ({state?.android.connected ? state.android.transport : "offline"})
              </div>
              <div className="muted" style={{ fontSize: 12.5, display: "grid", gap: 4 }}>
                <div><strong>Urządzenie:</strong> {state?.android.peer?.deviceName || state?.android.adbDevices?.[0]?.model || "brak aktywnego telefonu"}</div>
                <div><strong>Aktywna apka:</strong> {state?.android.peer?.activeApp || "—"}</div>
                <div><strong>Bateria / ADB:</strong> {state?.android.peer?.batteryPct != null ? `${state.android.peer.batteryPct}%` : "—"} · ADB: {state?.android.adbDevices?.length ?? 0}</div>
                <div><strong>Rola tego ekranu:</strong> {localRole}</div>
              </div>
            </div>
          </div>

          <div className="journal-card" style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 6 }}>
              <ArrowLeftRight size={15} /> Błyskawiczny Transfer Ubuntu ↔ Telefon
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                value={handoffText}
                onChange={(e) => setHandoffText(e.target.value)}
                placeholder="Wklej URL lub tekst (puste = użyj aktualnego schowka / okna Ubuntu)…"
                style={{ flex: "1 1 260px" }}
              />
              <button type="button" className="chip" onClick={() => void handleHandoff("android")}>
                Przerzuć na Telefon
              </button>
              <button type="button" className="chip" onClick={() => void handleHandoff("ubuntu")}>
                Przerzuć na Ubuntu
              </button>
            </div>
            {lastHandoff && (
              <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                Ostatni transfer ({lastHandoff.sourceDevice} → {lastHandoff.targetDevice}): {lastHandoff.value.slice(0, 100)}
              </div>
            )}
          </div>

          <div className="journal-card" style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Rozkaz Naturalny Dual-Cortex</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {QUICK_COMMANDS.map((q) => (
                <button key={q} type="button" className="chip" onClick={() => setCommandInput(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Np. czekaj, nie to okno, to drugie..."
                style={{ flex: "1 1 280px" }}
              />
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, padding: "8px 16px" }}
                disabled={loading}
                onClick={() => void handleRunCommand()}
              >
                <Play size={14} style={{ marginRight: 6 }} />
                Wykonaj
              </button>
            </div>
            {lastSummary && (
              <div style={{ marginTop: 8, fontSize: 13, color: "var(--cyan, #6ce7ff)" }}>
                {lastSummary}
              </div>
            )}
          </div>

          <div className="journal-card">
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Oś czasu pętli Obserwacja → Akcja → Weryfikacja</div>
            {steps.length === 0 ? (
              <div className="muted" style={{ fontSize: 12.5 }}>Brak wykonanych kroków w tej sesji.</div>
            ) : (
              <div style={{ display: "grid", gap: 4, maxHeight: 170, overflowY: "auto", fontSize: 12 }}>
                {steps.map((s, idx) => (
                  <div key={idx} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                    <span className="chip" style={{ fontSize: 10.5, borderColor: s.ok ? "var(--ok, #34d399)" : "var(--bad, #f87171)" }}>
                      {s.phase}
                    </span>
                    <span>{s.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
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
