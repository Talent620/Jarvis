import { useEffect, useState } from "react";
import { Cpu, Ear, Headphones, HelpCircle, Layers, Music, PanelBottom, PanelRight, Zap } from "lucide-react";
import { listAutonomousTasks, subscribeAutonomousTasks } from "../../lib/autonomousTasks";
import { useConversationSessionState } from "../../lib/conversationSession";
import { describeActiveBrain, getColabStatus } from "../../lib/colabConnect";
import { getCloudGpuWakePolicy } from "../../lib/modalControl";
import { runUnifiedBootAutoConnect, subscribeUnifiedBoot, getUnifiedBootSnapshot } from "../../lib/autoBootConnect";
import { store } from "../../lib/store";
import { toast } from "../../lib/toast";
import { anyDirty, isDirty, subscribeWorkspaceState } from "../../lib/workspaceState";
import {
  getDesktopWakeState,
  subscribeDesktopWake,
  toggleDesktopWakeWord,
} from "../../lib/desktopWakeWord";
import {
  cycleAmbientFocusMode,
  describeAmbientMode,
  getSynapticState,
  subscribeSynapticSoundscape,
} from "../../lib/omni/synapticSoundscape";
import {
  LAYOUT_PRESETS,
  setBottomPanelOpen,
  setRightPanelOpen,
  useAdaptiveLayout,
} from "../../lib/adaptiveLayout";

function readUiHeapMb(): number | null {
  try {
    const perf = performance as Performance & { memory?: { usedJSHeapSize?: number } };
    const bytes = perf?.memory?.usedJSHeapSize;
    if (typeof bytes === "number" && bytes > 0) {
      return Math.round(bytes / (1024 * 1024));
    }
  } catch {
    /* ignore */
  }
  return null;
}

function livePhaseLabel(phase: string): string {
  if (phase === "listening") return "Słucham";
  if (phase === "thinking") return "Myślę";
  if (phase === "speaking") return "Mówię";
  if (phase === "tool") return "Narzędzie";
  if (phase === "paused") return "Pauza";
  if (phase === "connecting") return "Łączę";
  if (phase === "error") return "Błąd";
  return "Czat";
}

export interface WorkspaceStatusBarProps {
  activeScreen: string | null;
  openWindowCount?: number;
  onOpenWindowManager?: () => void;
  onOpenHelp?: (moduleId: string) => void;
}

export default function WorkspaceStatusBar({
  activeScreen,
  openWindowCount = 1,
  onOpenWindowManager,
  onOpenHelp,
}: WorkspaceStatusBarProps) {
  const layout = useAdaptiveLayout();
  const live = useConversationSessionState();
  const [tasks, setTasks] = useState(() => listAutonomousTasks());
  const [heapMb, setHeapMb] = useState<number | null>(() => readUiHeapMb());
  const [bootSnap, setBootSnap] = useState(() => getUnifiedBootSnapshot());
  const [soundState, setSoundState] = useState(() => getSynapticState());
  const [wakeState, setWakeState] = useState(() => getDesktopWakeState());
  const [, setWorkspaceTick] = useState(0);

  useEffect(() => {
    const offTasks = subscribeAutonomousTasks(setTasks);
    const offWs = subscribeWorkspaceState(() => setWorkspaceTick((n) => n + 1));
    const offStore = store.subscribe(() => setWorkspaceTick((n) => n + 1));
    const offBoot = subscribeUnifiedBoot(setBootSnap);
    const offSound = subscribeSynapticSoundscape(setSoundState);
    const offWake = subscribeDesktopWake(setWakeState);
    const timer = setInterval(() => setHeapMb(readUiHeapMb()), 15_000);
    return () => {
      offTasks();
      offWs();
      offStore();
      offBoot();
      offSound();
      offWake();
      clearInterval(timer);
    };
  }, []);

  const activeTasks = tasks.filter(
    (t) => t.status === "RUNNING" || t.status === "PLANNING" || t.status === "RETRYING" || t.status === "VERIFYING",
  ).length;
  const gpuPolicy = getCloudGpuWakePolicy(store.settings);
  const gpuBadge = gpuPolicy === "manual" ? "GPU MANUAL" : gpuPolicy === "heavy_only" ? "GPU HEAVY" : "GPU AUTO";
  const dirtyNow = activeScreen ? isDirty(activeScreen) : anyDirty();
  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  const brainLabel = describeActiveBrain(isOnline, getColabStatus(), store.settings).shortText;
  const presetName = LAYOUT_PRESETS.find((p) => p.id === layout.preset)?.shortLabel || "Custom";

  return (
    <footer className="ows-statusbar" role="status" aria-label="Pasek stanu JARVIS">
      <div className="ows-sb-group">
        <button
          type="button"
          className={`ows-sb-pill-ready${bootSnap.allConnected ? "" : " is-warn"}`}
          data-testid="statusbar-autoconnect-pill"
          onClick={() => {
            toast("Odświeżam połączenia API, zgód i integracji…");
            void runUnifiedBootAutoConnect().then((s) => {
              toast(s.allConnected ? `⚡ Wszystko podłączone (${s.activeBrainSummary})` : `Sprawdzono: ${s.activeBrainSummary}`);
            });
          }}
          title={`API: ${bootSnap.activeBrainSummary} · Zgody: ${bootSnap.autonomyProfile} · Drive: ${bootSnap.driveStatus} · Integracje: ${bootSnap.integrationsSummary} · Głos PL: gotowy`}
        >
          <Zap size={11} aria-hidden="true" />
          <span>{bootSnap.allConnected ? "Wszystko podłączone" : "Połącz wszystko"}</span>
        </button>
        <span className="ows-sb-sep" aria-hidden="true">·</span>
        <span className="ows-sb-item">
          <Cpu size={12} aria-hidden="true" />
          <span>Mózg: {bootSnap.initialized ? bootSnap.activeBrainSummary : brainLabel}</span>
        </span>
        <span className="ows-sb-sep" aria-hidden="true">·</span>
        <span className="ows-sb-item">{gpuBadge}</span>
        <span className="ows-sb-sep" aria-hidden="true">·</span>
        <span className={`ows-sb-item${live.active ? " is-live" : ""}`}>
          <Headphones size={12} aria-hidden="true" />
          <span>{live.active ? `Live: ${livePhaseLabel(live.phase)}` : "Tryb: Czat"}</span>
        </span>
        <span className="ows-sb-sep" aria-hidden="true">·</span>
        <span className="ows-sb-item">Układ: {presetName}</span>
      </div>

      <div className="ows-sb-group">
        <button
          type="button"
          className={`acc-sb-btn${wakeState.enabled ? " is-on" : ""}`}
          data-testid="statusbar-wakeword-btn"
          onClick={() => {
            const next = toggleDesktopWakeWord();
            toast(
              next.enabled
                ? next.error
                  ? `Nasłuch „Hej Jarvis”: ${next.error}`
                  : "👂 Słucham w tle — powiedz „Hej Jarvis”!"
                : "Wyłączono nasłuch „Hej Jarvis”.",
            );
          }}
          title="Włącz / wyłącz pasywny nasłuch słowa-klucza „Hej Jarvis” (z auto-pauzą podczas TTS i Live)"
        >
          <Ear size={12} aria-hidden="true" />
          <span>{wakeState.enabled ? "Nasłuch: WŁ" : "Hej Jarvis"}</span>
        </button>
        <button
          type="button"
          className={`acc-sb-btn${soundState.ambientMode !== "off" ? " is-on" : ""}`}
          data-testid="statusbar-ambient-btn"
          onClick={() => {
            const next = cycleAmbientFocusMode();
            const label = describeAmbientMode(next.ambientMode);
            toast(next.ambientMode === "off" ? "🔇 Tło akustyczne wyłączone" : `🎵 Tryb skupienia: ${label}${next.ducked ? " (auto-ducking)" : ""}`);
          }}
          title="Przełącz tło akustyczne WebAudio (40 Hz Gamma / Szum aksamitny / Głęboki kosmos z auto-duckingiem)"
        >
          <Music size={12} aria-hidden="true" />
          <span>{soundState.ambientMode === "off" ? "Skupienie" : describeAmbientMode(soundState.ambientMode)}</span>
        </button>
        <button
          type="button"
          className={`acc-sb-btn${layout.bottomOpen ? " is-on" : ""}`}
          onClick={() => setBottomPanelOpen(!layout.bottomOpen)}
          title="Pokaż / ukryj dolny panel (Ctrl+J)"
        >
          <PanelBottom size={12} aria-hidden="true" />
          <span>Dolny panel</span>
        </button>
        <button
          type="button"
          className={`acc-sb-btn${layout.rightOpen ? " is-on" : ""}`}
          onClick={() => setRightPanelOpen(!layout.rightOpen)}
          title="Pokaż / ukryj prawy panel kontekstowy (Ctrl+Shift+I)"
        >
          <PanelRight size={12} aria-hidden="true" />
          <span>Inspektor</span>
        </button>
        {onOpenWindowManager && (
          <button
            type="button"
            className="acc-sb-btn"
            data-testid="statusbar-windows-btn"
            onClick={onOpenWindowManager}
            title="Zarządzaj otwartymi oknami JARVIS i modułów"
          >
            <Layers size={12} aria-hidden="true" />
            <span>Okna: {openWindowCount}</span>
          </button>
        )}
        {onOpenHelp && (
          <button
            type="button"
            className="acc-sb-btn"
            onClick={() => onOpenHelp(activeScreen || "chat")}
            title="Jak używać? (F1)"
          >
            <HelpCircle size={12} aria-hidden="true" />
            <span>Pomoc</span>
          </button>
        )}
        <span className="ows-sb-sep" aria-hidden="true">·</span>
        <span className="ows-sb-item">
          <Layers size={12} aria-hidden="true" />
          <span>Zadania w tle: {activeTasks}</span>
        </span>
        {heapMb !== null && (
          <>
            <span className="ows-sb-sep" aria-hidden="true">·</span>
            <span className="ows-sb-item">Sterta UI: {heapMb} MB</span>
          </>
        )}
        {dirtyNow && (
          <>
            <span className="ows-sb-sep" aria-hidden="true">·</span>
            <span className="ows-sb-item is-dirty">● Szkic niezapisany</span>
          </>
        )}
      </div>
    </footer>
  );
}
