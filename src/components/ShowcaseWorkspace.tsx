/**
 * JARVIS WOW Edition — ShowcaseWorkspace (Live Director 5-Aktowy Pokaz WOW & QR Challenge)
 *
 * Łączy dotychczasowy 4-aktowy Reality Chain (PCB -> MOSFET -> STL -> IoT [SIMULATED])
 * z nowym reżyserem Live Director (5 aktów na żywo z lektorem PL, Ghost AR,
 * samorozwojem AI na żywo, prawdziwym obrazem QR z `qrcode`, pobieraniem pliku .STL
 * oraz skrótem do 3-panelowej sceny Galaktyka 3D + Plan).
 * 100% zgodny z ES2019.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  HelpCircle,
  Orbit,
  Play,
  QrCode,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktop } from "../lib/desktop";
import { runShowcaseRealityChain, type RealityChainReport } from "../lib/omni/showcaseEngine";
import {
  formatLiveDirectorSummaryMarkdown,
  runLiveDirectorShow,
  type LiveDirectorActResult,
  type LiveDirectorRunReport,
} from "../lib/liveDirectorEngine";
import { applyLayoutPreset } from "../lib/adaptiveLayout";
import { store } from "../lib/store";
import { speak, stopSpeaking } from "../lib/voice";
import { toast, copyWithToast } from "../lib/toast";
import { usePersistentState } from "../lib/workspaceState";

interface QrSessionInfo {
  sessionId: string;
  label: string;
  ring: string;
  url: string;
  expiresAt: number;
}

export interface ShowcaseWorkspaceProps {
  onClose: () => void;
  autoStart?: boolean;
  onResetAutoStart?: () => void;
}

const STATUS_BADGE: Record<string, string> = {
  pending: "OCZEKUJE",
  running: "W TOKU…",
  done: "WYKONANO",
  simulated: "SIMULATED",
  skipped: "PRZERWANO",
};

export default function ShowcaseWorkspace({
  onClose,
  autoStart = false,
  onResetAutoStart,
}: ShowcaseWorkspaceProps) {
  const [guestName, setGuestName] = usePersistentState("showcase", "guestName", "Gość VIP");
  const [prompt, setPrompt] = usePersistentState("showcase", "prompt", "Sterownik PWM 12V 8A w wodoszczelnej obudowie");
  const [skillIdea, setSkillIdea] = usePersistentState(
    "showcase",
    "skillIdea",
    "Kalkulator czasu ładowania akumulatora 12V na podstawie prądu ładowarki",
  );
  const [pcbW, setPcbW] = usePersistentState<number>("showcase", "pcbW", 68);
  const [pcbD, setPcbD] = usePersistentState<number>("showcase", "pcbD", 46);
  const [voiceNarration, setVoiceNarration] = useState(false);

  const [session, setSession] = useState<QrSessionInfo | null>(null);
  const [report, setReport] = useState<RealityChainReport | null>(null);
  const [directorActs, setDirectorActs] = useState<LiveDirectorActResult[]>([]);
  const [directorReport, setDirectorReport] = useState<LiveDirectorRunReport | null>(null);
  const [showRiddleAnswer, setShowRiddleAnswer] = useState(false);
  const [bridgeMsg, setBridgeMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const autoStartedRef = useRef(false);

  const startQrSession = useCallback(async () => {
    const api = desktop();
    if (!api || typeof api.omniCall !== "function") {
      setBridgeMsg("Tryb lokalny bez mostu Electron: symulacja sesji R4 dostępna poniżej.");
      return;
    }
    const res = await api.omniCall("showcase.createSession", { label: "Live Showcase R4" });
    if (res.ok && res.result) {
      const data = res.result as { session?: QrSessionInfo };
      if (data.session) setSession(data.session);
      setBridgeMsg("Uruchomiono lokalny most QR w pierścieniu kwarantanny R4_GUEST_SHOWCASE.");
    } else {
      setBridgeMsg(res.error || "Nie udało się uruchomić mostu QR.");
    }
  }, []);

  const runChain = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const out = await runShowcaseRealityChain(
        { prompt, pcbWidthMm: pcbW, pcbDepthMm: pcbD, loadCurrentA: 8, supplyVoltageV: 12 },
        "R4_GUEST_SHOWCASE",
      );
      setReport(out);
    } finally {
      setBusy(false);
    }
  };

  const startDirectorShow = useCallback(async () => {
    if (busy) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setShowRiddleAnswer(false);
    try {
      const fullOut = await runLiveDirectorShow({
        guestName,
        skillIdea,
        challengePrompt: prompt,
        pcbWidthMm: pcbW,
        pcbDepthMm: pcbD,
        signal: ctrl.signal,
        onActUpdate: (acts) => setDirectorActs(acts),
        onSpeak: (line) => {
          if (voiceNarration) {
            void speak(line, { ...store.settings, speak: true }).catch(() => {});
          }
        },
      });
      setDirectorReport(fullOut);
      if (fullOut.realityReport) setReport(fullOut.realityReport);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }, [busy, guestName, skillIdea, prompt, pcbW, pcbD, voiceNarration]);

  const stopDirectorShow = () => {
    abortRef.current?.abort();
    stopSpeaking();
    toast("Zatrzymano pokaz Live Director.");
  };

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      onResetAutoStart?.();
      void startDirectorShow();
    }
  }, [autoStart, onResetAutoStart, startDirectorShow]);

  const downloadGeneratedStl = () => {
    if (!report?.stlText) return;
    const blob = new Blob([report.stlText], { type: "model/stl;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = report.stlFilename || "jarvis-showcase.stl";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Pobrano model 3D: ${report.stlFilename} ✓`);
  };

  const openThreePaneWowStage = () => {
    applyLayoutPreset("research");
    onClose();
    toast("Włączono 3-panelową scenę pokazową (Rozmowa + Przeglądarka + Pamięć + Inspektor) ✨");
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <QrCode size={14} /> QR Guest Bridge (R4)
        </div>
        {directorReport?.qrDataUrl && (
          <div style={{ marginTop: 8, textAlign: "center" }}>
            <img
              src={directorReport.qrDataUrl}
              alt="Kod QR sesji gościa JARVIS R4"
              data-testid="showcase-qr-image"
              style={{ width: 164, height: 164, borderRadius: 10, border: "1px solid var(--acc-border-strong)" }}
            />
          </div>
        )}
        <div className="muted" style={{ fontSize: 11.5, marginTop: 6, wordBreak: "break-all" }}>
          {directorReport?.qrUrl || (session ? `Sesja: ${session.sessionId} · ${session.ring}` : "Most QR gotowy do uruchomienia.")}
        </div>
        <button type="button" className="btn ghost" style={{ minHeight: 44, marginTop: 8, width: "100%" }} onClick={() => void startQrSession()}>
          Utwórz sesję QR gościa
        </button>
        {bridgeMsg && <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>{bridgeMsg}</div>}
      </div>

      <div className="journal-card" style={{ padding: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <ShieldAlert size={14} /> Pułapki bezpieczeństwa R4
        </div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
          Gość w pierścieniu R4 nie ma dostępu do sejfu `.jvs`, haseł ani plików prywatnych. Każda próba eskalacji jest automatycznie blokowana.
        </div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Artefakty 3D, Krytyk &amp; Zagadka</div>
      {report ? (
        <div className="journal-card" style={{ padding: 10, fontSize: 12, display: "grid", gap: 5 }}>
          <div><b>Plik STL:</b> {report.stlFilename}</div>
          <div><b>Pierścień:</b> {report.ring}</div>
          <div><b>Krytyk P4:</b> {report.criticApproved ? "ZATWIERDZONO" : "UWAGI"}</div>
          <div><b>Sprzęt IoT:</b> {report.simulatedHardware ? "SIMULATED" : "FIZYCZNY"}</div>
          <button
            type="button"
            className="btn primary"
            style={{ minHeight: 44, marginTop: 6 }}
            onClick={downloadGeneratedStl}
            data-testid="showcase-download-stl-btn"
          >
            <Download size={14} /> Pobierz model .STL
          </button>
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 11.5 }}>
          Uruchom Pokaz WOW lub 4-aktowy Reality Chain, aby wygenerować wodoszczelną obudowę 3D (.stl) i raport Krytyka.
        </div>
      )}

      {directorReport && (
        <div className="journal-card" style={{ padding: 10, fontSize: 12, display: "grid", gap: 6 }} data-testid="showcase-riddle-card">
          <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 5 }}>
            <HelpCircle size={13} /> Zagadka dla {directorReport.guestName}
          </div>
          <div>{directorReport.riddle.question}</div>
          <div className="muted" style={{ fontSize: 11 }}>Podpowiedź: {directorReport.riddle.hint}</div>
          {showRiddleAnswer ? (
            <div style={{ padding: "6px 8px", borderRadius: 7, background: "rgba(45,212,191,0.12)", color: "var(--acc-accent)" }}>
              <b>Odpowiedź:</b> {directorReport.riddle.answer}
            </div>
          ) : (
            <button type="button" className="btn ghost" style={{ minHeight: 44 }} onClick={() => setShowRiddleAnswer(true)}>
              Pokaż odpowiedź
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            style={{ minHeight: 44 }}
            onClick={() => copyWithToast(formatLiveDirectorSummaryMarkdown(directorReport), "Skopiowano kartę pokazu ✓")}
          >
            <Copy size={13} /> Kopiuj raport pokazu
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Modal ariaLabel="Live Director — Pokaz Efektu WOW i QR Challenge" className="panel-xl ows-hosted" onClose={onClose}>
      <WorkspaceLayout
        moduleId="showcase"
        title="Live Director · Pokaz Efektu WOW & QR Challenge"
        subtitle="5-Aktowy Autonomiczny Pokaz dla Gościa: Sprzęt → Ghost AR → Obliczenia & STL → Samorozwój AI → QR R4"
        breadcrumbs={["JARVIS", "Pulpit & Forge", "Live Director WOW"]}
        leftLabel="Most QR & Kwarantanna R4"
        rightLabel="Artefakty .STL & Zagadka"
        defaultPanes={{ left: 265, right: 300, bottom: 130 }}
        left={leftPane}
        right={rightPane}
        toolbar={
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`ows-tool-btn${voiceNarration ? " is-on" : ""}`}
              style={{ minHeight: 44 }}
              onClick={() => setVoiceNarration((v) => !v)}
              title="Czytaj komentarze lektora JARVIS-a na głos"
            >
              {voiceNarration ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{voiceNarration ? "Lektor PL: WŁ" : "Lektor PL: WYŁ"}</span>
            </button>
            <button
              type="button"
              className="ows-tool-btn"
              style={{ minHeight: 44 }}
              onClick={openThreePaneWowStage}
              title="Ustaw efektowny widok 3-panelowy w głównym oknie"
            >
              <Orbit size={14} /> Scena 3-Panelowa
            </button>
            <button
              type="button"
              className="ows-tool-btn"
              style={{ minHeight: 44 }}
              disabled={busy}
              onClick={() => void runChain()}
            >
              <Sparkles size={14} /> Tylko Reality Chain (4 akty)
            </button>
          </div>
        }
        onClose={onClose}
      >
        <div className="journal-card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 8 }} data-testid="live-director-controls">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Imię gościa (np. Tomek)…"
              aria-label="Imię zaproszonego gościa"
              style={{ flex: "0 1 160px" }}
            />
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Wyzwanie inżynierskie 3D…"
              aria-label="Wyzwanie inżynierskie"
              style={{ flex: "1 1 260px" }}
            />
            <input type="number" value={pcbW} onChange={(e) => setPcbW(Number(e.target.value) || 60)} style={{ width: 78 }} aria-label="Szerokość PCB mm" />
            <input type="number" value={pcbD} onChange={(e) => setPcbD(Number(e.target.value) || 40)} style={{ width: 78 }} aria-label="Głębokość PCB mm" />
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={skillIdea}
              onChange={(e) => setSkillIdea(e.target.value)}
              placeholder="Pomysł gościa na nową umiejętność AI (Akt 4)…"
              aria-label="Pomysł na nową funkcję AI"
              style={{ flex: "1 1 320px" }}
            />
            {busy ? (
              <button
                type="button"
                className="btn"
                style={{ minHeight: 44, marginTop: 0, width: "auto", borderColor: "#ef4444", color: "#fca5a5" }}
                onClick={stopDirectorShow}
                data-testid="live-director-stop-btn"
              >
                <Square size={14} /> STOP Pokazu
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                style={{ minHeight: 44, marginTop: 0, width: "auto" }}
                onClick={() => void startDirectorShow()}
                data-testid="live-director-start-btn"
              >
                <Play size={14} /> Start Pełnego Pokazu WOW (5 Aktów)
              </button>
            )}
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }} data-testid="live-director-timeline">
          {directorActs.length > 0 ? (
            directorActs.map((act) => (
              <div key={act.act} className="journal-card" style={{ padding: 12 }} data-testid={`director-act-${act.act}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{act.title}</strong>
                    <div className="muted" style={{ fontSize: 11 }}>{act.subtitle}</div>
                  </div>
                  <span className="tag">
                    {STATUS_BADGE[act.status] || act.status}
                    {act.durationMs > 0 ? ` · ${act.durationMs} ms` : ""}
                  </span>
                </div>
                <div style={{ fontSize: 12.5, marginTop: 6 }}>{act.summary}</div>
                {act.evidenceText && (
                  <details style={{ marginTop: 6 }}>
                    <summary className="muted" style={{ cursor: "pointer", fontSize: 11.5 }}>Zobacz realne dowody wykonania</summary>
                    <pre style={{ margin: "6px 0 0", fontSize: 11, whiteSpace: "pre-wrap", opacity: 0.9 }}>{act.evidenceText}</pre>
                  </details>
                )}
              </div>
            ))
          ) : report ? (
            report.acts.map((a) => (
              <div key={a.act} className="journal-card" style={{ padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 13 }}>{a.title}</strong>
                  <span className="tag">{a.status}</span>
                </div>
                <div style={{ fontSize: 12.5, marginTop: 6 }}>{a.summary}</div>
              </div>
            ))
          ) : (
            <div className="journal-card" style={{ padding: 14, fontSize: 12.5, lineHeight: 1.55 }}>
              <strong>Gotowy do zaprezentowania możliwości JARVIS-a na żywo</strong>
              <p className="muted" style={{ margin: "6px 0 0" }}>
                Kliknij <b>„Start Pełnego Pokazu WOW (5 Aktów)”</b> (albo wpisz na czacie <i>„pokaz dla gościa”</i>),
                aby w kilka sekund przejść przez skan realnego sprzętu, celownik Ghost AR na pulpicie, obliczenia inżynierskie + model 3D `.stl`,
                dodanie nowej funkcji AI wymyślonej przez gościa oraz bezpieczne wyzwanie QR R4.
              </p>
            </div>
          )}
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
