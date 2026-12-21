import { useEffect, useRef, useState } from "react";
import { Headphones, Maximize2, Mic, MicOff, Minimize2, Move, Pause, Play, PhoneOff } from "lucide-react";
import {
  cycleDockPosition,
  endLive,
  interruptLive,
  publishLiveState,
  setLiveView,
  toggleLiveMute,
  toggleLivePause,
  useConversationSessionState,
  type LivePhase,
} from "../lib/conversationSession";
import { subscribeDuplexBargeIn } from "../lib/desktopWakeWord";
import { getActiveDialogueRegister, subscribeDialogueRegister, type DialogueRegister } from "../lib/omni/cinemaDuplex";
import { getEpistemicSnapshot, subscribeEpistemicState, type EpistemicHudSnapshot } from "../lib/omni/trustEngine";
import { getLevel, subscribeLevel } from "../lib/audioLevel";
import { desktop, isDesktop, type AudioDevicesReport } from "../lib/desktop";
import { toast } from "../lib/toast";

function phaseText(phase: LivePhase, speechActive: boolean): string {
  if (phase === "listening") return speechActive ? "Rozpoznawanie wypowiedzi…" : "Słucham";
  if (phase === "thinking") return "Myślę…";
  if (phase === "speaking") return "Odpowiadam…";
  if (phase === "tool") return "Wykonuję zadanie…";
  if (phase === "paused") return "Pauza";
  if (phase === "connecting") return "Łączę…";
  if (phase === "error") return "Błąd połączenia";
  return "Gotowy";
}

export default function LiveDock() {
  const session = useConversationSessionState();
  const [speechActive, setSpeechActive] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [audioDevices, setAudioDevices] = useState<AudioDevicesReport | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [dialogueReg, setDialogueReg] = useState<DialogueRegister>(() => getActiveDialogueRegister());
  const [epistemic, setEpistemic] = useState<EpistemicHudSnapshot>(() => getEpistemicSnapshot());

  useEffect(() => {
    const unsubReg = subscribeDialogueRegister((r) => setDialogueReg(r));
    const unsubEp = subscribeEpistemicState((s) => setEpistemic(s));
    return () => {
      unsubReg();
      unsubEp();
    };
  }, []);

  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const levelRef = useRef<number>(getLevel());
  const speechRef = useRef<boolean>(false);

  const isVisible = session.active && session.view !== "full";

  useEffect(() => {
    if (!isVisible) {
      setShowAudioMenu(false);
      return;
    }
    let rafId = 0;
    const draw = () => {
      rafId = 0;
      const el = meterFillRef.current;
      if (el) {
        const clamped = session.muted || session.paused ? 0 : Math.max(0.04, Math.min(1, levelRef.current));
        el.style.transform = `scaleX(${clamped.toFixed(3)})`;
      }
    };
    const schedule = () => {
      if (!rafId && typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(draw);
      } else if (!rafId) {
        draw();
      }
    };

    const unsub = subscribeLevel((v) => {
      levelRef.current = v;
      const nextSpeech = !session.muted && !session.paused && v > 0.08;
      if (nextSpeech !== speechRef.current) {
        speechRef.current = nextSpeech;
        setSpeechActive(nextSpeech);
      }
      schedule();
    });

    schedule();
    const unsubBargeIn = subscribeDuplexBargeIn(() => {
      interruptLive();
      publishLiveState({ phase: "listening" });
    });
    return () => {
      unsub();
      unsubBargeIn();
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    };
  }, [isVisible, session.muted, session.paused]);

  if (!isVisible) return null;

  const canAudioSwitch = isDesktop() && Boolean(desktop()?.audioDevices && desktop()?.audioSetDevice);

  const loadAudioDevices = async () => {
    const d = desktop();
    if (!d?.audioDevices) return;
    setAudioBusy(true);
    try {
      const rep = await d.audioDevices();
      setAudioDevices(rep);
    } catch {
      toast("⚠ Nie udało się odczytać urządzeń audio.");
    } finally {
      setAudioBusy(false);
    }
  };

  const selectDevice = async (kind: "source" | "sink", id: string, name: string) => {
    const d = desktop();
    if (!d?.audioSetDevice) return;
    setAudioBusy(true);
    try {
      const res = await d.audioSetDevice({ kind, target: id });
      if (res.ok) {
        toast(`🎧 Przełączono ${kind === "source" ? "mikrofon" : "wyjście"}: ${name}`);
        await loadAudioDevices();
      } else {
        toast(`⚠ ${res.error || "Nie udało się przełączyć urządzenia audio."}`);
      }
    } finally {
      setAudioBusy(false);
    }
  };

  if (session.view === "mini") {
    return (
      <div
        className={`jld-root jld-pos-${session.dockPosition} jld-mini`}
        role="region"
        aria-label="JARVIS Live Dock"
      >
        <button
          type="button"
          className={`jld-mini-btn is-${session.phase}`}
          onClick={() => setLiveView("dock")}
          title={`JARVIS Live: ${phaseText(session.phase, speechActive)} — kliknij, aby rozwinąć`}
          aria-label={`Rozwiń JARVIS Live Dock (${phaseText(session.phase, speechActive)})`}
        >
          <span className={`jld-dot is-${session.phase}`} aria-hidden="true" />
          {session.muted ? (
            <MicOff size={18} strokeWidth={2.1} />
          ) : session.paused ? (
            <Pause size={18} strokeWidth={2.1} />
          ) : (
            <Mic size={18} strokeWidth={2.1} />
          )}
        </button>
      </div>
    );
  }

  const subText =
    session.phase === "error"
      ? session.lastError || session.detail || "Problem z połączeniem"
      : session.detail || session.modelLabel || session.engine || "Live Voice";

  return (
    <aside
      className={`jld-root jld-pos-${session.dockPosition} jld-card`}
      role="region"
      aria-label="JARVIS Live Dock"
    >
      <div className="jld-head">
        <div className="jld-brand">
          <span className={`jld-dot is-${session.phase}`} aria-hidden="true" />
          <span className="jld-title">JARVIS LIVE</span>
          <span className="jld-mic-badge" title={session.muted ? "Mikrofon wyciszony" : "Mikrofon aktywny"}>
            {session.muted ? "🔇 Wyciszony" : "🎙 Aktywny"}
          </span>
        </div>
        <div className="jld-head-tools">
          {canAudioSwitch && (
            <button
              type="button"
              className={`jld-ico-btn ${showAudioMenu ? "is-on" : ""}`}
              onClick={() => {
                const next = !showAudioMenu;
                setShowAudioMenu(next);
                if (next) void loadAudioDevices();
              }}
              title="Wybierz mikrofon lub głośnik (Jabra / USB)"
              aria-label="Urządzenia audio"
            >
              <Headphones size={14} strokeWidth={2} />
            </button>
          )}
          <button
            type="button"
            className="jld-ico-btn"
            onClick={() => cycleDockPosition()}
            title="Zmień położenie docka"
            aria-label="Zmień położenie docka"
          >
            <Move size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="jld-ico-btn"
            onClick={() => setLiveView("mini")}
            title="Zwiń do trybu mini"
            aria-label="Zwiń do trybu mini"
          >
            <Minimize2 size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="jld-ico-btn"
            onClick={() => setLiveView("full")}
            title="Otwórz pełny widok Rozmowy Live"
            aria-label="Pełny widok"
          >
            <Maximize2 size={14} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className="jld-status-row">
        <span className="jld-phase-label" aria-live="polite">
          {phaseText(session.phase, speechActive)}
        </span>
        {session.mode === "hybrid" && <span className="jld-mode-tag">Hybryda</span>}
        <span
          className="jld-mode-tag"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 10,
            letterSpacing: "0.04em",
            opacity: 0.92,
          }}
          title={epistemic.detail ? `Stan epistemiczny: ${epistemic.state} — ${epistemic.detail}` : `Rejestr dialogu: ${dialogueReg} | Stan: ${epistemic.state}`}
        >
          <span
            aria-hidden="true"
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              backgroundColor:
                epistemic.color === "emerald" ? "#10b981" : epistemic.color === "crimson" ? "#ef4444" : "#f59e0b",
              display: "inline-block",
            }}
          />
          {dialogueReg === "triage" ? "⚡ TRIAGE" : dialogueReg === "late_night" ? "🌙 NOCNY" : "⚔ SPARRING"}
        </span>
      </div>

      <div className="jld-meta" title={subText}>
        {subText}
      </div>

      <div className="jld-meter-track" aria-hidden="true">
        <div ref={meterFillRef} className={`jld-meter-fill is-${session.phase}`} />
      </div>

      <div className="jld-actions">
        <button
          type="button"
          className={`jld-btn ${session.muted ? "is-warn" : ""}`}
          onClick={() => toggleLiveMute()}
        >
          {session.muted ? <MicOff size={13} /> : <Mic size={13} />}
          <span>{session.muted ? "Odcisz" : "Wycisz"}</span>
        </button>
        <button
          type="button"
          className={`jld-btn ${session.paused ? "is-on" : ""}`}
          onClick={() => toggleLivePause()}
        >
          {session.paused ? <Play size={13} /> : <Pause size={13} />}
          <span>{session.paused ? "Wznów" : "Pauza"}</span>
        </button>
        <button
          type="button"
          className="jld-btn is-danger"
          onClick={() => endLive()}
        >
          <PhoneOff size={13} />
          <span>Zakończ</span>
        </button>
      </div>

      {showAudioMenu && canAudioSwitch && (
        <div className="jld-audio-pop" role="dialog" aria-label="Urządzenia audio">
          <div className="jld-audio-head">
            <span>🎧 Urządzenia audio</span>
            <button type="button" className="jld-ico-btn" onClick={() => void loadAudioDevices()} disabled={audioBusy}>
              ↻
            </button>
          </div>
          {audioBusy && !audioDevices ? (
            <div className="jld-audio-empty">Wykrywam urządzenia…</div>
          ) : !audioDevices?.ok ? (
            <div className="jld-audio-empty">{audioDevices?.error || "Brak danych audio."}</div>
          ) : (
            <div className="jld-audio-lists">
              <div className="jld-audio-sec">Mikrofony</div>
              {(audioDevices.microphones || []).map((m) => (
                <button
                  key={`src:${m.id}`}
                  type="button"
                  className={`jld-audio-item ${m.isDefault ? "is-def" : ""}`}
                  disabled={audioBusy}
                  onClick={() => void selectDevice("source", m.id, m.name)}
                >
                  {m.isDefault ? "★ " : ""}{m.name}
                </button>
              ))}
              <div className="jld-audio-sec">Głośniki / Słuchawki</div>
              {(audioDevices.sinks || []).map((s) => (
                <button
                  key={`snk:${s.id}`}
                  type="button"
                  className={`jld-audio-item ${s.isDefault ? "is-def" : ""}`}
                  disabled={audioBusy}
                  onClick={() => void selectDevice("sink", s.id, s.name)}
                >
                  {s.isDefault ? "★ " : ""}{s.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
