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
import QRCode from "qrcode";
import {
  Activity,
  Copy,
  Download,
  Eye,
  HelpCircle,
  Orbit,
  Play,
  QrCode,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { desktop } from "../lib/desktop";
import {
  buildEngineerMicroAppArtifactHtml,
  getBrainTelemetrySnapshot,
  refreshHardwareTelemetry,
  runEngineerEyeVision,
  subscribeBrainTelemetry,
  triggerChaosFailoverTest,
  type ChaosFailoverReport,
  type EngineerEyeResult,
  type LiveBrainTelemetrySnapshot,
} from "../lib/brainTelemetryAndChaos";
import { runShowcaseRealityChain, type RealityChainReport } from "../lib/omni/showcaseEngine";
import {
  collapseRealityFork,
  runRealityFork,
  type RealityForkReport,
} from "../lib/omni/realityForkEngine";
import {
  playBoardroomDebateAudio,
  runBoardroomDebate,
  type BoardroomDebateSession,
  type BoardroomTurn,
} from "../lib/omni/boardroomDebate";
import {
  captureLiveMicVoiceprintSample,
  enrollOwnerVoiceProfile,
  getOwnerVoiceLockState,
  runVoiceLockDemoCheck,
  setOwnerVoiceLockEnabled,
  verifySpeakerVoice,
  type OwnerVoiceLockState,
  type VoiceVerifyResult,
} from "../lib/voiceprint";
import {
  startRemoteWandSession,
  stopRemoteWandSession,
  subscribeRemoteWandEvents,
} from "../lib/omni/remoteWandBridge";
import { cycleAmbientFocusMode, describeAmbientMode, playSynapticCue } from "../lib/omni/synapticSoundscape";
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

  const [telemetry, setTelemetry] = useState<LiveBrainTelemetrySnapshot>(() => getBrainTelemetrySnapshot());
  const [chaosBusy, setChaosBusy] = useState(false);
  const [chaosReport, setChaosReport] = useState<ChaosFailoverReport | null>(() => getBrainTelemetrySnapshot().chaosLastResult);
  const [eyeBusy, setEyeBusy] = useState(false);
  const [eyeResult, setEyeResult] = useState<EngineerEyeResult | null>(null);
  const [artifactBusy, setArtifactBusy] = useState(false);
  const [artifactHandoff, setArtifactHandoff] = useState<{ url: string; qrDataUrl: string; expiresAt: number } | null>(null);
  const [forkHypothesis, setForkHypothesis] = usePersistentState(
    "showcase",
    "forkHypothesis",
    "Kurs AI dla małych firm po 299 zł z gotowymi szablonami automatyzacji",
  );
  const [forkBusy, setForkBusy] = useState(false);
  const [forkReport, setForkReport] = useState<RealityForkReport | null>(null);
  const [forkQr, setForkQr] = useState<{ url: string; qrDataUrl: string } | null>(null);
  const [boardBusy, setBoardBusy] = useState(false);
  const [boardSession, setBoardSession] = useState<BoardroomDebateSession | null>(null);
  const [activeSpeaker, setActiveSpeaker] = useState<BoardroomTurn | null>(null);
  const boardAbortRef = useRef<AbortController | null>(null);
  const [voiceLock, setVoiceLock] = useState<OwnerVoiceLockState>(() => getOwnerVoiceLockState());
  const [voiceLockCheck, setVoiceLockCheck] = useState<VoiceVerifyResult | null>(null);
  const [voiceMicBusy, setVoiceMicBusy] = useState(false);
  const [wandBusy, setWandBusy] = useState(false);
  const [wandInfo, setWandInfo] = useState<{ url: string; qrDataUrl: string; connected: boolean; eventsCount: number; clientIp?: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeBrainTelemetry((snap) => {
      setTelemetry(snap);
      if (snap.chaosLastResult) setChaosReport(snap.chaosLastResult);
    });
    void refreshHardwareTelemetry();
    const tmr = setInterval(() => {
      void refreshHardwareTelemetry();
    }, 8000);
    return () => {
      unsub();
      clearInterval(tmr);
    };
  }, []);

  const handleChaosFailover = useCallback(async () => {
    if (chaosBusy) return;
    setChaosBusy(true);
    try {
      const res = await triggerChaosFailoverTest({ cutoffDurationMs: 15_000 });
      setChaosReport(res);
      toast(res.ok ? `Chaos Failover: przełączono na ${res.failoverTargetProvider} w ${res.switchLatencyMs} ms ✓` : "Chaos Failover zakończony błędem.");
    } finally {
      setChaosBusy(false);
    }
  }, [chaosBusy]);

  const handleEngineerEye = useCallback(async () => {
    if (eyeBusy) return;
    setEyeBusy(true);
    stopSpeaking();
    try {
      const res = await runEngineerEyeVision();
      setEyeResult(res);
      if (res.ok && res.analysisText) {
        toast(`Oko Inżyniera: przeanalizowano w ${res.latencyMs} ms ✓`);
        if (voiceNarration) {
          void speak(res.analysisText, { ...store.settings, speak: true }).catch(() => {});
        }
      } else if (res.error) {
        toast(res.error);
      }
    } finally {
      setEyeBusy(false);
    }
  }, [eyeBusy, voiceNarration]);

  const handlePublishArtifactQr = useCallback(async () => {
    if (artifactBusy) return;
    setArtifactBusy(true);
    try {
      const html = buildEngineerMicroAppArtifactHtml({
        title: prompt || "Kalkulator Inżynierski PWM / MOSFET",
        supplyVoltageV: 12,
        loadCurrentA: 8,
        rdsOnMilliOhm: 17.5,
      });
      const api = desktop();
      if (api && typeof api.artifactHandoffPublish === "function") {
        const pub = await api.artifactHandoffPublish({
          title: prompt || "JARVIS Micro-App",
          html,
          ttlMs: 15 * 60_000,
        });
        if (pub.ok && pub.url) {
          const qrDataUrl = await QRCode.toDataURL(pub.url, { width: 172, margin: 1 });
          setArtifactHandoff({
            url: pub.url,
            qrDataUrl,
            expiresAt: pub.expiresAt || Date.now() + 15 * 60_000,
          });
          toast("Kuźnia Artefaktów: kod QR na smartfona gotowy ✓");
          return;
        }
        toast(pub.error || "Nie udało się opublikować artefaktu LAN.");
        return;
      }
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const localUrl = URL.createObjectURL(blob);
      const qrDataUrl = await QRCode.toDataURL(localUrl, { width: 172, margin: 1 });
      setArtifactHandoff({ url: localUrl, qrDataUrl, expiresAt: Date.now() + 15 * 60_000 });
      toast("Wygenerowano podgląd QR artefaktu (tryb przeglądarkowy).");
    } finally {
      setArtifactBusy(false);
    }
  }, [artifactBusy, prompt]);

  const handleRunRealityFork = useCallback(async () => {
    if (forkBusy) return;
    setForkBusy(true);
    setForkQr(null);
    try {
      const rep = await runRealityFork({ hypothesis: forkHypothesis });
      setForkReport(rep);
      toast(`Reality Fork: 4 przyszłości i ${rep.crowd.totalSimulated} scenariuszy w ${rep.totalMs} ms ⚡`);
    } finally {
      setForkBusy(false);
    }
  }, [forkBusy, forkHypothesis]);

  const handleCollapseForkQr = useCallback(async () => {
    if (!forkReport) return;
    const col = await collapseRealityFork(forkReport, "qr_phone");
    if (col.ok && col.url) {
      const qrDataUrl = await QRCode.toDataURL(col.url, { width: 172, margin: 1 });
      setForkQr({ url: col.url, qrDataUrl });
      toast("Kolaps QR gotowy — zeskanuj telefonem ✓");
    } else {
      toast(col.message);
    }
  }, [forkReport]);

  const handleCollapseForkGraft = useCallback(async () => {
    if (!forkReport) return;
    const col = await collapseRealityFork(forkReport, "autopoiesis_graft");
    toast(col.message);
  }, [forkReport]);

  const handleRunBoardroom = useCallback(async (autoSpeak = false, overrideTopic?: string) => {
    if (boardBusy) return;
    setBoardBusy(true);
    playSynapticCue("boardroom");
    try {
      const targetTopic = String(overrideTopic || forkHypothesis || "Kurs AI dla małych firm po 299 zł").trim();
      if (overrideTopic) setForkHypothesis(targetTopic);
      const sess = await runBoardroomDebate({ topic: targetTopic, useLiveAi: true });
      setBoardSession(sess);
      toast(`🏛 Rada Nadzorcza gotowa (${sess.turns.length} tur · ${sess.aiEnhanced ? "Live AI · " : ""}${sess.totalMs} ms)`);
      if (autoSpeak) {
        const ctrl = new AbortController();
        boardAbortRef.current = ctrl;
        void playBoardroomDebateAudio(sess, {
          signal: ctrl.signal,
          onSpeakerChange: setActiveSpeaker,
        }).finally(() => {
          boardAbortRef.current = null;
          setActiveSpeaker(null);
        });
      }
    } finally {
      setBoardBusy(false);
    }
  }, [boardBusy, forkHypothesis, setForkHypothesis]);

  const handleStartRemoteWand = useCallback(async () => {
    if (wandBusy) return;
    setWandBusy(true);
    try {
      const res = await startRemoteWandSession(30 * 60_000);
      if (res.ok && res.url) {
        const qrDataUrl = await QRCode.toDataURL(res.url, { width: 164, margin: 1 });
        setWandInfo({ url: res.url, qrDataUrl, connected: false, eventsCount: 0 });
        playSynapticCue("wand_connect");
        toast("📱 Laserowa Różdżka gotowa — zeskanuj kod QR telefonem!");
      } else {
        toast(res.error || "Nie udało się uruchomić sesji Różdżki.");
      }
    } finally {
      setWandBusy(false);
    }
  }, [wandBusy]);

  const handleStopRemoteWand = useCallback(async () => {
    await stopRemoteWandSession();
    setWandInfo(null);
    toast("Odłączono Laserową Różdżkę.");
  }, []);

  useEffect(() => {
    return subscribeRemoteWandEvents((evt) => {
      if (evt.action === "connected") {
        setWandInfo((prev) => (prev ? { ...prev, connected: true, clientIp: evt.clientIp, eventsCount: evt.eventsCount } : prev));
        playSynapticCue("wand_connect");
        toast(`📱 Telefon połączony jako Laserowa Różdżka (${evt.clientIp || "LAN"})`);
      } else if (evt.action === "stage_boardroom" && evt.topic) {
        setWandInfo((prev) => (prev ? { ...prev, eventsCount: evt.eventsCount } : prev));
        toast(`📱 Gość rzucił temat Radzie: ${evt.topic}`);
        void handleRunBoardroom(true, evt.topic);
      } else if (evt.action === "stage_eye") {
        setWandInfo((prev) => (prev ? { ...prev, eventsCount: evt.eventsCount } : prev));
        void handleEngineerEye();
      } else if (evt.action === "stage_ambient") {
        setWandInfo((prev) => (prev ? { ...prev, eventsCount: evt.eventsCount } : prev));
        const st = cycleAmbientFocusMode();
        toast(st.ambientMode === "off" ? "🔇 Tło wyłączone z pilota" : `🎵 Tryb: ${describeAmbientMode(st.ambientMode)}`);
      } else if (evt.action === "stage_stop") {
        setWandInfo((prev) => (prev ? { ...prev, eventsCount: evt.eventsCount } : prev));
        boardAbortRef.current?.abort();
        stopSpeaking();
        setActiveSpeaker(null);
        toast("🛑 Zatrzymano głos z pilota QR.");
      }
    });
  }, [handleEngineerEye, handleRunBoardroom]);

  const handleStopBoardroomAudio = useCallback(() => {
    boardAbortRef.current?.abort();
    stopSpeaking();
    setActiveSpeaker(null);
    toast("Zatrzymano debatę Rady Nadzorczej.");
  }, []);

  const handleVoiceLockDemo = useCallback((role: "owner" | "guest") => {
    const res = runVoiceLockDemoCheck(role);
    setVoiceLockCheck(res);
    setVoiceLock(getOwnerVoiceLockState());
    toast(res.ok ? `🔐 Szef zweryfikowany (${res.scorePct}%)` : `🛡 Tryb Gościa (${res.scorePct}%)`);
  }, []);

  const handleVoiceLockEnrollMic = useCallback(async () => {
    if (voiceMicBusy) return;
    setVoiceMicBusy(true);
    toast("🎙 Mów przez 2 sekundy — zapisuję odcisk Twojego głosu…");
    try {
      const sample = await captureLiveMicVoiceprintSample(2000);
      if (!sample) {
        toast("Brak dostępu do mikrofonu lub brak dźwięku.");
        return;
      }
      const next = enrollOwnerVoiceProfile([sample], "Właściciel");
      setVoiceLock(next);
      toast(`✅ Zapisano prawdziwy profil głosowy LIVE_MIC (${next.samplesCount} próbek).`);
    } finally {
      setVoiceMicBusy(false);
    }
  }, [voiceMicBusy]);

  const handleVoiceLockVerifyMic = useCallback(async () => {
    if (voiceMicBusy) return;
    setVoiceMicBusy(true);
    toast("🎙 Powiedz krótkie zdanie (2 s) — weryfikuję głos…");
    try {
      const sample = await captureLiveMicVoiceprintSample(2000);
      if (!sample) {
        toast("Brak dostępu do mikrofonu lub brak dźwięku.");
        return;
      }
      const res = verifySpeakerVoice(sample, { mode: "live_mic" });
      setVoiceLockCheck(res);
      setVoiceLock(getOwnerVoiceLockState());
      toast(res.ok ? `🔐 LIVE_MIC: Szef (${res.scorePct}%)` : `🛡 LIVE_MIC: Gość (${res.scorePct}%)`);
    } finally {
      setVoiceMicBusy(false);
    }
  }, [voiceMicBusy]);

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

      <div className="journal-card" style={{ padding: 10 }} data-testid="showcase-artifact-handoff-card">
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <Smartphone size={14} /> Kuźnia Artefaktów → QR
        </div>
        {artifactHandoff ? (
          <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
            <div style={{ textAlign: "center" }}>
              <img
                src={artifactHandoff.qrDataUrl}
                alt="Kod QR mikro-aplikacji na telefon"
                data-testid="showcase-artifact-qr-image"
                style={{ width: 156, height: 156, borderRadius: 10, border: "1px solid var(--acc-border-strong)" }}
              />
            </div>
            <div className="muted" style={{ fontSize: 10.5, wordBreak: "break-all" }}>
              {artifactHandoff.url}
            </div>
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 38 }}
              onClick={() => copyWithToast(artifactHandoff.url, "Skopiowano link artefaktu ✓")}
            >
              <Copy size={13} /> Kopiuj link LAN
            </button>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
            Wygeneruj interaktywny kalkulator PWM/MOSFET HTML i otwórz go na telefonie jednym skanem QR z jednorazowym tokenem.
          </div>
        )}
        <button
          type="button"
          className="btn primary"
          style={{ minHeight: 42, marginTop: 8, width: "100%" }}
          disabled={artifactBusy}
          onClick={() => void handlePublishArtifactQr()}
          data-testid="showcase-artifact-qr-btn"
        >
          <Smartphone size={14} /> {artifactBusy ? "Generuję QR…" : "Wyślij Artefakt na Telefon"}
        </button>
      </div>

      <div className="journal-card" style={{ padding: 10 }} data-testid="showcase-remote-wand-card">
        <div style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
          <Smartphone size={14} /> QR Laserowa Różdżka &amp; Remote Stage
        </div>
        {wandInfo ? (
          <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
            <div style={{ textAlign: "center" }}>
              <img
                src={wandInfo.qrDataUrl}
                alt="Kod QR Laserowej Różdżki na smartfon"
                data-testid="showcase-wand-qr-image"
                style={{ width: 156, height: 156, borderRadius: 10, border: "1px solid #2dd4bf" }}
              />
            </div>
            <div style={{ fontSize: 11, color: wandInfo.connected ? "#34d399" : "#94a3b8", textAlign: "center", fontWeight: 600 }}>
              {wandInfo.connected ? `● Połączono (${wandInfo.clientIp || "LAN"}) · ${wandInfo.eventsCount} zdarzeń` : "Oczekuje na skan QR telefonem…"}
            </div>
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 44, width: "100%" }}
              onClick={() => void handleStopRemoteWand()}
              data-testid="showcase-wand-stop-btn"
            >
              Odłącz pilota QR
            </button>
          </div>
        ) : (
          <>
            <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
              Zero instalacji APK: gość skanuje QR telefonem i dostaje żyroskopowy kursor `Ghost AR` oraz zdalny start Rady Nadzorczej.
            </div>
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: 44, marginTop: 8, width: "100%" }}
              disabled={wandBusy}
              onClick={() => void handleStartRemoteWand()}
              data-testid="showcase-wand-start-btn"
            >
              <QrCode size={14} /> {wandBusy ? "Uruchamiam pilota…" : "Włącz Laserową Różdżkę (QR)"}
            </button>
          </>
        )}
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
        <div className="journal-card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 10 }} data-testid="showcase-live-telemetry-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700 }}>
              <Activity size={14} /> Żywa Telemetria Mózgów &amp; Sprzętu
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11 }} data-testid="showcase-telemetry-tags">
              <span className="tag">{telemetry.activeProvider} · {telemetry.activeModel}</span>
              <span className="tag">Slot: {telemetry.keySlotLabel}</span>
              <span className="tag">TTFT: {telemetry.ttftMs !== null ? `${telemetry.ttftMs} ms` : "—"}</span>
              <span className="tag">Prędkość: {telemetry.tokensPerSec !== null ? `${telemetry.tokensPerSec} tok/s` : "—"}</span>
              <span className="tag">Colab: {telemetry.colabState}</span>
              <span className="tag">
                CPU/RAM: {telemetry.cpuPct !== null ? `${telemetry.cpuPct}%` : "—"} / {telemetry.ramUsedPct !== null ? `${telemetry.ramUsedPct}%` : "—"}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: 42, marginTop: 0, width: "auto" }}
              disabled={chaosBusy}
              onClick={() => void handleChaosFailover()}
              data-testid="showcase-chaos-failover-btn"
            >
              <Zap size={14} /> {chaosBusy ? "Przełączam węzeł…" : telemetry.chaosActive ? "⚡ Chaos Failover Aktywny (15 s)" : "⚡ Test Odporności (Chaos Failover)"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ minHeight: 42, marginTop: 0, width: "auto" }}
              disabled={eyeBusy}
              onClick={() => void handleEngineerEye()}
              data-testid="showcase-engineer-eye-btn"
            >
              <Eye size={14} /> {eyeBusy ? "Analizuję ekran…" : "👁 Oko Inżyniera (Live Vision)"}
            </button>
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 42, marginTop: 0, width: "auto" }}
              onClick={() => stopSpeaking()}
              title="Natychmiastowe przerwanie głosu (Barge-In)"
              data-testid="showcase-barge-in-btn"
            >
              <VolumeX size={14} /> Przerwij głos (Barge-In)
            </button>
          </div>

          {chaosReport && (
            <div
              style={{
                padding: "8px 10px",
                borderRadius: 8,
                background: chaosReport.ok ? "rgba(45,212,191,0.10)" : "rgba(239,68,68,0.12)",
                border: "1px solid var(--acc-border-strong)",
                fontSize: 12,
                display: "grid",
                gap: 4,
              }}
              data-testid="showcase-chaos-report"
            >
              <div>
                <b>Chaos Failover:</b> odcięto <code>{chaosReport.cutProvider}</code> ({chaosReport.cutKeySlot}) na {Math.round(chaosReport.cutoffDurationMs / 1000)} s
                {" → "}przejęto przez <b>{chaosReport.failoverTargetProvider}</b> (<code>{chaosReport.failoverTargetModel}</code>) w <b>{chaosReport.switchLatencyMs} ms</b>
              </div>
              {chaosReport.responsePreview && (
                <div className="muted" style={{ fontSize: 11.5 }}>{chaosReport.responsePreview}</div>
              )}
            </div>
          )}

          {eyeResult && (
            <div
              style={{
                padding: "10px",
                borderRadius: 8,
                background: "rgba(15,23,42,0.55)",
                border: "1px solid rgba(56,189,248,0.35)",
                display: "grid",
                gridTemplateColumns: eyeResult.imageDataUrl ? "180px 1fr" : "1fr",
                gap: 10,
                alignItems: "center",
              }}
              data-testid="showcase-engineer-eye-result"
            >
              {eyeResult.imageDataUrl && (
                <div style={{ position: "relative", borderRadius: 6, overflow: "hidden", border: "1px solid rgba(56,189,248,0.55)" }}>
                  <img
                    src={eyeResult.imageDataUrl}
                    alt="Kadr Oka Inżyniera DISPLAY=:0"
                    style={{ width: "100%", height: "auto", display: "block" }}
                  />
                  <svg
                    viewBox="0 0 100 60"
                    aria-hidden="true"
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
                  >
                    <path d="M4,12 L4,4 L16,4 M84,4 L96,4 L96,12 M4,48 L4,56 L16,56 M84,56 L96,56 L96,48" stroke="#38bdf8" strokeWidth="1.6" fill="none" />
                    <circle cx="50" cy="30" r="8" stroke="#2dd4bf" strokeWidth="1" strokeDasharray="3 2" fill="none" />
                  </svg>
                </div>
              )}
              <div style={{ fontSize: 12, display: "grid", gap: 4 }}>
                <div>
                  <b>Oko Inżyniera ({eyeResult.model})</b> · {eyeResult.latencyMs} ms
                  {eyeResult.width > 0 ? ` · ${eyeResult.width}×${eyeResult.height}` : ""}
                </div>
                <div style={{ lineHeight: 1.45 }}>
                  {eyeResult.ok ? eyeResult.analysisText : `⚠ ${eyeResult.error || "Błąd analizy obrazu."}`}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="journal-card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 8 }} data-testid="reality-fork-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={14} /> Reality Fork Engine · 4 Przyszłości &amp; 1000 Klientów
            </div>
            {forkReport && (
              <span className="tag" style={{ fontSize: 10.5 }}>
                {forkReport.domain.toUpperCase()} · {forkReport.crowd.totalSimulated} prób · {forkReport.totalMs} ms
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={forkHypothesis}
              onChange={(e) => setForkHypothesis(e.target.value)}
              placeholder="Wpisz pomysł na biznes, produkt, cenę albo układ elektroniczny…"
              aria-label="Hipoteza do rozszczepienia"
              style={{ flex: "1 1 300px" }}
            />
            <button
              type="button"
              className="btn primary"
              style={{ minHeight: 44, width: "auto" }}
              disabled={forkBusy}
              onClick={() => void handleRunRealityFork()}
              data-testid="reality-fork-run-btn"
            >
              <Zap size={14} /> {forkBusy ? "Rozszczepiam…" : "Rozszczep Rzeczywistość"}
            </button>
          </div>
          {forkReport && (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 8 }}>
                {forkReport.branches.map((br) => (
                  <div key={br.branch} style={{ padding: 9, borderRadius: 9, background: "rgba(15,23,42,0.55)", border: "1px solid var(--acc-border-subtle)", fontSize: 11.5 }}>
                    <div style={{ fontWeight: 700, color: "#5eead4" }}>{br.title}</div>
                    <div className="muted" style={{ fontSize: 10.5 }}>{br.subtitle} · {br.durationMs} ms</div>
                    <div style={{ marginTop: 4 }}>{br.summary}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button type="button" className="btn primary" style={{ minHeight: 44, width: "auto" }} onClick={() => void handleCollapseForkQr()} data-testid="reality-fork-qr-btn">
                  <Smartphone size={13} /> Kolaps → Kod QR na Telefon
                </button>
                <button type="button" className="btn ghost" style={{ minHeight: 44, width: "auto" }} onClick={() => void handleCollapseForkGraft()} data-testid="reality-fork-graft-btn">
                  <Sparkles size={13} /> Autopoiesis → Wszczep Organ
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ minHeight: 44, width: "auto" }}
                  onClick={async () => {
                    const res = await collapseRealityFork(forkReport, "save_memory");
                    toast(res.message);
                  }}
                >
                  Zapisz w pamięci
                </button>
              </div>
              {forkQr && (
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: 8, borderRadius: 9, background: "rgba(45,212,191,0.08)" }}>
                  <img src={forkQr.qrDataUrl} alt="Kod QR prototypu Reality Fork" style={{ width: 112, height: 112, borderRadius: 8 }} />
                  <div style={{ fontSize: 11, maxWidth: 320, wordBreak: "break-all" }}>
                    <b>Prototyp gotowy na telefon:</b>
                    <div className="muted" style={{ marginTop: 4 }}>{forkQr.url}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="journal-card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 8 }} data-testid="boardroom-debate-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>🏛 Rada Nadzorcza Dwóch Głosów (Marek vs Zofia)</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn primary"
                style={{ minHeight: 44, width: "auto" }}
                disabled={boardBusy}
                onClick={() => void handleRunBoardroom(true)}
                data-testid="boardroom-start-btn"
              >
                <Play size={14} /> {boardBusy ? "Zwołuję…" : "Zwołaj Debatę + Głos"}
              </button>
              {activeSpeaker && (
                <button
                  type="button"
                  className="btn"
                  style={{ minHeight: 44, width: "auto" }}
                  onClick={handleStopBoardroomAudio}
                >
                  <Square size={14} /> Stop Głosu
                </button>
              )}
            </div>
          </div>
          {boardSession && (
            <div style={{ display: "grid", gap: 6 }}>
              {boardSession.turns.map((t) => (
                <div
                  key={t.index}
                  className={`boardroom-turn-card is-${t.speaker}${activeSpeaker?.index === t.index ? " is-speaking" : ""}`}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11.5, fontWeight: 700, color: t.accentHex }}>
                    <span>{t.name} · {t.headline}</span>
                    <span className="muted" style={{ fontWeight: 400 }}>{t.voice}</span>
                  </div>
                  <div style={{ marginTop: 3 }}>{t.text}</div>
                </div>
              ))}
              <div style={{ fontSize: 12, padding: "8px 10px", borderRadius: 8, background: "rgba(45,212,191,0.09)", border: "1px solid rgba(45,212,191,0.3)" }}>
                <b>Werdykt:</b> {boardSession.finalVerdict}
                <div className="muted" style={{ marginTop: 4 }}><b>Pytanie dla Ciebie:</b> {boardSession.socraticQuestion}</div>
              </div>
            </div>
          )}
        </div>

        <div className="journal-card" style={{ padding: 12, marginBottom: 12, display: "grid", gap: 8 }} data-testid="voice-lock-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              🔐 Głosowy Zamek Szefa (Voiceprint Lock) · {voiceLock.enabled ? "WŁĄCZONY" : "WYŁĄCZONY"}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn ghost"
                style={{ minHeight: 44, width: "auto" }}
                onClick={() => {
                  const next = setOwnerVoiceLockEnabled(!voiceLock.enabled);
                  setVoiceLock(next);
                  toast(next.lastMessage);
                }}
              >
                {voiceLock.enabled ? "Wyłącz zamek" : "Włącz zamek"}
              </button>
              <button
                type="button"
                className="btn primary"
                style={{ minHeight: 44, marginTop: 0, width: "auto" }}
                disabled={voiceMicBusy}
                onClick={() => void handleVoiceLockEnrollMic()}
                data-testid="voicelock-enroll-mic-btn"
              >
                {voiceMicBusy ? "Nagrywam…" : "🎙 Zapisz mój głos (2 s)"}
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ minHeight: 44, width: "auto" }}
                disabled={voiceMicBusy}
                onClick={() => void handleVoiceLockVerifyMic()}
                data-testid="voicelock-verify-mic-btn"
              >
                🎙 Zweryfikuj mikrofonem
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ minHeight: 44, width: "auto" }}
                onClick={() => handleVoiceLockDemo("owner")}
              >
                Test Szefa (DEMO)
              </button>
              <button
                type="button"
                className="btn ghost"
                style={{ minHeight: 44, width: "auto" }}
                onClick={() => handleVoiceLockDemo("guest")}
              >
                Test Gościa (DEMO)
              </button>
            </div>
          </div>
          {voiceLockCheck && (
            <div style={{ fontSize: 12, color: voiceLockCheck.ok ? "#5eead4" : "#fcd34d" }}>
              <b>[{voiceLockCheck.mode === "demo_simulation" ? "DEMO_SIMULATION" : "LIVE_MIC"}]</b> {voiceLockCheck.message}
            </div>
          )}
        </div>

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
