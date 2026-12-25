import { useCallback, useEffect, useRef, useState } from "react";
import { LiveSession, selectLiveVoiceTools, createLiveToolExecutor, LIVE_VOICE_STYLE, pickLiveEngine, type LiveState } from "../lib/liveVoice";
import {
  geminiLiveModelLabel,
  getCachedGeminiLiveModels,
  resolveGeminiLiveModels,
  type GeminiLiveModels,
} from "../lib/geminiCapabilities";
import { toolDefs, runTool } from "../lib/tools";
import { getAutonomyProfile, isAutoAllowedByAutonomy, isHardRiskGuardBlocked, riskOf, unlockFullOwnerAutonomy } from "../lib/permissions";
import { ConversationLoop, type LoopState } from "../lib/voiceLoop";
import { systemPrompt, resolveProvider, hasUsableBrain } from "../lib/brain";
import { desktop, isDesktop } from "../lib/desktop";
import { buildLiveDesktopCapabilityPrompt } from "../lib/desktopExecutionContract";
import { assessDesktopActionRisk } from "../lib/omniVision";
import { abortOmniPilot, getOmniHudState } from "../lib/omniPilot";
import { fetchTimeout } from "../lib/http";
import { PROVIDERS } from "../lib/providers/registry";
import { subscribeLevel } from "../lib/audioLevel";
import { coolDownKey, isCoolingDown, orderedKeys, primaryKey } from "../lib/keys";
import { memoryContextBlock, resolveNamespace } from "../lib/memoryService";
import {
  COLAB_NOTEBOOK_URL,
  JarvisLiveClient,
  acquireLiveWakeLock,
  unlockLiveAudioOnGesture,
  type LiveConfirmationTicket,
  type LiveConnState,
  type LiveDiagnostics,
  type LiveMemoryItem,
  type LiveMode,
  type LivePersona,
  type LiveTranscriptItem,
} from "../lib/jarvisLiveClient";
import {
  checkActiveColabHealth,
  connectColabFromClipboard,
  describeActiveBrain,
  getColabStatus,
  isActiveBrainColab,
  isColabConfigured,
  shortModelLabel,
  subscribeColabStatus,
  type ColabRuntimeStatus,
} from "../lib/colabConnect";
import {
  buildLiveConversationPrompt,
  autoCaptureLiveMemoryFact,
  LIVE_CONVERSATION_SPARKS,
  LIVE_PERSONA_LIST,
} from "../lib/liveConversationIntelligence";
import {
  collapseRealityFork,
  detectForkableHypothesis,
  runRealityFork,
  type RealityForkReport,
} from "../lib/omni/realityForkEngine";
import {
  playBoardroomDebateAudio,
  runBoardroomDebate,
} from "../lib/omni/boardroomDebate";
import { getOwnerVoiceLockState } from "../lib/voiceprint";
import { subscribeDuplexBargeIn } from "../lib/desktopWakeWord";
import {
  analyzePolishTurnCompleteness,
  LIVE_PACING_LIST,
  playLiveCue,
  suggestLiveFollowUps,
  type LiveTurnPacing,
} from "../lib/liveVoicePro";
import {
  DialogueDirector,
  getActiveDialogueRegister,
  subscribeDialogueRegister,
  type DialogueRegister,
} from "../lib/omni/cinemaDuplex";
import {
  getEpistemicSnapshot,
  subscribeEpistemicState,
  type EpistemicHudSnapshot,
} from "../lib/omni/trustEngine";
import {
  applyQuickModelChoice,
  enableOneClickUnfilteredFreeMode,
  fetchColabModelCatalog,
  listFreeModelPresets,
  listReadyQuickModels,
  switchColabModelLive,
  type ColabCatalogItem,
} from "../lib/modelHub";
import {
  isIncognitoActive,
  setIncognitoActive,
  subscribeIncognito,
} from "../lib/incognitoSession";
import {
  getColabUsageSummary,
  setColabCliWebBridge,
  subscribeColabTelemetry,
  type ColabUsageSummary,
} from "../lib/colabTelemetry";
import { setKaggleLiveBridge } from "../lib/kaggleProvider";
import {
  beginCoordinatorTurn,
  completeCoordinatorTurn,
  getSessionCoordinatorSnapshot,
  syncSessionToLiveServer,
  triggerEmergencyProviderFailover,
  updateCoordinatorContext,
} from "../lib/sessionCoordinator";
import {
  getEnginesSnapshot,
  getLiveConversationTopology,
  refreshAllEnginesStatus,
  startManagedEngine,
  subscribeEngineManager,
  type ManagedEngineState,
} from "../lib/engineManager";
import {
  getSupervisorState,
  pauseAutonomousSupervisor,
  resumeAutonomousSupervisor,
  setSmartCuSaverEnabled,
  subscribeAutonomousSupervisor,
  triggerGlobalEmergencyStop,
  type SupervisorState,
} from "../lib/autonomousSupervisor";
import {
  buildBridgeAuthHeaders,
  getPreferredLiveBridgeUrl,
  isLoopbackHostUrl,
  isStandaloneMobileRuntime,
  resolveActiveHostBridge,
} from "../lib/hostBridgeResolver";
import { isJarvisTailnetOrigin, privateJarvisEndpoint } from "../lib/cloudDesktopOrigin";
import { store } from "../lib/store";
import { brand } from "../lib/brand";
import { toast } from "../lib/toast";
import { acquireVoice, releaseVoice } from "../lib/voiceSession";
import { parseVoiceConsent } from "../lib/voiceConsent";
import { hasAnyInAppPopupOpen, tryResolveInAppPopupByVoice } from "../lib/voicePopupClicker";
import { runAutonomousZeroFrictionSetup, selectBestWorkingBrainOneClick } from "../lib/autoSetup";
import { probeAllConfiguredModelsLive } from "../lib/liveModelStatus";
import { ensureMicPermission } from "../lib/mic";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import ModalControlCard from "./ModalControlCard";
import ColabAutoControlCard from "./ColabAutoControlCard";
import Hologram from "./Hologram";
import AetherLivingAvatar from "./AetherLivingAvatar";
import {
  activateModalServerlessForLive,
  getModalStatus,
  hasConfiguredModalServerless,
  isCloudGpuAutoWakeAllowed,
  isModalServerlessUrl,
  keepModalWarmOnce,
  startModalWakeInBackground,
  subscribeModalStatus,
  type ModalRuntimeStatus,
} from "../lib/modalControl";
import {
  mapEngineStateToPhase,
  publishLiveState,
  registerLiveController,
} from "../lib/conversationSession";
import {
  hasColabApiCredentials,
  maybeAutoStartColabInBackground,
  repairColabConnectionOneClick,
  startAndConnectColabAuto,
  syncKeysFromGoogleAccount,
} from "../lib/colabAutoLauncher";
import type { Msg } from "../lib/providers/types";
import {
  cancelDelegatedTask,
  evaluateDelegationCostAllowance,
  getDualCortexSnapshot,
  orchestrateGpuProfileSwitch,
  subscribeDualCortexState,
} from "../lib/qwenDualCortex";
import {
  evaluateBudgetThresholds,
  getGlobalCostLedgerSummary,
  subscribeGlobalCostLedger,
} from "../lib/globalCostLedger";

type Engine = "jarvis-live" | "gemini" | "loop";
type AnyState = LiveState | LoopState | LiveConnState;

export interface LiveSyncedTurn {
  role: "user" | "assistant";
  text: string;
  model?: string;
  via?: string;
  at: number;
}

const LABEL: Record<string, string> = {
  disconnected: "Rozłączono",
  connecting: "Łączę…",
  reconnecting: "Ponawiam połączenie…",
  listening: "Słucham…",
  thinking: "Myślę…",
  speaking: "Mówię…",
  barge_in: "Przerwano — słucham…",
  closed: "Zakończono",
  error: "Błąd połączenia",
};

const MODES: LiveMode[] = ["auto", "fast", "smart", "deep"];
const SPEED_PRESETS = [0.88, 1.0, 1.12, 1.24];
const EQ_BARS = [0.35, 0.55, 0.72, 0.88, 1.0, 0.92, 0.78, 1.0, 0.78, 0.92, 1.0, 0.88, 0.72, 0.55, 0.35];

export function isModalOrDedicatedGpuPreferredForLive(
  settings: { provider?: string; modalUrl?: string; modalVoiceUrl?: string; keys?: { modal?: string }; cloudGpuWakePolicy?: "manual" | "heavy_only" | "auto" } = store.settings,
): boolean {
  const explicitPolicy = settings.cloudGpuWakePolicy;
  const colabOnline = isActiveBrainColab(settings as typeof store.settings) && getColabStatus().state === "online";
  const modalOnline = getModalStatus().state === "online";
  if (explicitPolicy === "manual" || explicitPolicy === "heavy_only") {
    if (settings.provider === "modal") {
      return modalOnline || colabOnline;
    }
    return false;
  }
  if (hasConfiguredModalServerless(settings as typeof store.settings)) {
    return settings.provider === "modal" || settings.provider === "auto" || !settings.provider;
  }
  if (settings.provider !== "modal") return false;
  return (
    isModalServerlessUrl(settings.modalUrl) ||
    isModalServerlessUrl(settings.modalVoiceUrl) ||
    colabOnline
  );
}

function pickInitialEngine(geminiKey: string): Engine {
  // Jeśli użytkownik ma podpięty Modal (Brain/Voice *.modal.run) lub aktywny dedykowany Colab GPU,
  // tryb `auto` wybiera od razu Modal-First (`loop`) zamiast uciekać po cichu do Gemini Native Audio.
  // Gdy nie ma aktywnego Modala/Colaba, AUTO wybiera Gemini Native Audio jeśli dostępny.
  const pref = store.settings.liveVoiceEngine;
  const resolvedPref = pref === "loop" && !hasUsableBrain() ? "auto" : pref;
  const modalPreferred = isModalOrDedicatedGpuPreferredForLive(store.settings);
  if (
    !geminiKey &&
    hasColabApiCredentials() &&
    resolvedPref !== "loop" &&
    resolvedPref !== "jarvis-live" &&
    !modalPreferred
  ) {
    return "gemini";
  }
  return pickLiveEngine({
    geminiKey,
    preference: resolvedPref,
    liveAccess: geminiKey ? getCachedGeminiLiveModels(geminiKey).access : "none",
    unfiltered: false,
    modalPreferred,
  });
}

export default function LiveOverlay({
  onClose,
  onOpenSettings,
  recentMessages,
  onSyncTranscript,
  minimized = false,
  onMinimize,
}: {
  onClose: () => void;
  onOpenSettings?: () => void;
  recentMessages?: { role: "user" | "assistant"; text: string; channel?: "text" | "voice" }[];
  onSyncTranscript?: (turns: LiveSyncedTurn[]) => void;
  minimized?: boolean;
  onMinimize?: () => void;
}) {
  const geminiKey = primaryKey("gemini");
  const preferredLiveBridgeUrl = getPreferredLiveBridgeUrl();
  const configuredLiveVoiceUrl = preferredLiveBridgeUrl || (!isStandaloneMobileRuntime() ? "http://127.0.0.1:3230" : "");
  const liveVoiceUrl = isJarvisTailnetOrigin() && (!configuredLiveVoiceUrl || isLoopbackHostUrl(configuredLiveVoiceUrl))
    ? privateJarvisEndpoint("/api/live") || configuredLiveVoiceUrl
    : configuredLiveVoiceUrl;
  const [liveAvatar, setLiveAvatar] = useState<"living" | "hologram" | "orb">(() => {
    try {
      const saved = localStorage.getItem("jarvis.avatar.mode");
      if (saved === "hologram" || saved === "orb" || saved === "living") return saved;
      return "living";
    } catch {
      return "living";
    }
  });

  const [engine, setEngine] = useState<Engine>(() => pickInitialEngine(geminiKey));
  const [geminiLiveLabel, setGeminiLiveLabel] = useState<string>(() =>
    geminiLiveModelLabel(getCachedGeminiLiveModels(primaryKey("gemini")).primary),
  );
  const [geminiTtfaMs, setGeminiTtfaMs] = useState<number | null>(null);
  const [liveServerAvailable, setLiveServerAvailable] = useState(false);
  const [state, setState] = useState<AnyState>("connecting");
  const [detail, setDetail] = useState("");
  const [caption, setCaption] = useState("");
  const [camOn, setCamOn] = useState(false);
  const [camFacing, setCamFacing] = useState<"environment" | "user">("environment");
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [bargePulse, setBargePulse] = useState(false);
  const [liveMode, setLiveMode] = useState<LiveMode>(store.settings.liveVoiceMode || "auto");
  const [persona, setPersona] = useState<LivePersona>(store.settings.liveVoicePersona || "natural");
  const [unfilteredLive, setUnfilteredLive] = useState<boolean>(() =>
    pickInitialEngine(geminiKey) === "gemini" ? false : Boolean(store.settings.unfilteredLocal),
  );
  const [pacing, setPacing] = useState<LiveTurnPacing>(store.settings.liveVoicePacing || "balanced");
  const [handsFreeBargeIn, setHandsFreeBargeIn] = useState<boolean>(store.settings.liveVoiceBargeIn !== false);
  const [earcons, setEarcons] = useState<boolean>(store.settings.liveVoiceEarcons !== false);
  const [syncChat, setSyncChat] = useState<boolean>(store.settings.liveVoiceSyncChat !== false);
  const [colabVoice, setColabVoice] = useState<"pl-PL-MarekNeural" | "pl-PL-ZofiaNeural">(
    store.settings.colabTtsVoice === "pl-PL-ZofiaNeural" ? "pl-PL-ZofiaNeural" : "pl-PL-MarekNeural",
  );
  const [voiceRate, setVoiceRate] = useState<number>(Number(store.settings.voiceRate || 1.0));
  const [showStudioDrawer, setShowStudioDrawer] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [thinkingElapsedMs, setThinkingElapsedMs] = useState(0);

  const [transcript, setTranscript] = useState<LiveTranscriptItem[]>([]);
  const [oracleRoomMode, setOracleRoomMode] = useState(false);
  const [oracleFork, setOracleFork] = useState<RealityForkReport | null>(null);
  const oracleLastHypRef = useRef("");
  const [diagnostics, setDiagnostics] = useState<LiveDiagnostics | null>(null);
  const [loopMetrics, setLoopMetrics] = useState<{
    model?: string;
    via?: string;
    ttftMs?: number;
    ttfaMs?: number;
    totalMs?: number;
    ttsEngine?: string;
    fellBack?: boolean;
  } | null>(null);
  const [colabStatus, setColabStatus] = useState<ColabRuntimeStatus>(() => getColabStatus());
  const [modalStatus, setModalStatus] = useState<ModalRuntimeStatus>(() => getModalStatus());
  const [colabSummary, setColabSummary] = useState<ColabUsageSummary>(() => getColabUsageSummary(store.settings.modalUrl));
  const [colabBalanceCu, setColabBalanceCu] = useState<number | null>(() => getColabUsageSummary(store.settings.modalUrl).remainingPoolCu);
  const [managedEngines, setManagedEngines] = useState<ManagedEngineState[]>(() => getEnginesSnapshot());
  const [supervisor, setSupervisor] = useState<SupervisorState>(() => getSupervisorState());
  const [pendingModelSwitchLabel, setPendingModelSwitchLabel] = useState("");
  const [colabActionBusy, setColabActionBusy] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [pickerGpuTab, setPickerGpuTab] = useState<"modal" | "colab">(() =>
    isActiveBrainColab(store.settings) && getColabStatus().state === "online" ? "colab" : "modal",
  );
  const [colabModels, setColabModels] = useState<ColabCatalogItem[]>([]);
  const [modelSwitchBusy, setModelSwitchBusy] = useState("");
  const [confirmation, setConfirmation] = useState<LiveConfirmationTicket | null>(null);
  const [sessionAutonomyFull, setSessionAutonomyFull] = useState(true);
  const [incognitoOn, setIncognitoOn] = useState<boolean>(() => isIncognitoActive());
  const [conversationStance, setConversationStance] = useState<"companion_debate" | "execute_now">("companion_debate");
  const stanceRef = useRef<"companion_debate" | "execute_now">("companion_debate");
  const [showMemory, setShowMemory] = useState(false);
  const [memories, setMemories] = useState<LiveMemoryItem[]>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState("");
  const [hybridInput, setHybridInput] = useState("");
  const [dualCortex, setDualCortex] = useState(() => getDualCortexSnapshot());
  const [costSummary, setCostSummary] = useState(() => getGlobalCostLedgerSummary());
  const [gpuSwitchingBusy, setGpuSwitchingBusy] = useState(false);
  const [epistemicHud, setEpistemicHud] = useState<EpistemicHudSnapshot>(() => getEpistemicSnapshot());
  const [dialogueRegister, setDialogueRegister] = useState<DialogueRegister>(() => getActiveDialogueRegister());
  const dialogueDirectorRef = useRef<DialogueDirector | null>(null);

  useEffect(() => {
    const unsubCortex = subscribeDualCortexState(setDualCortex);
    const unsubLedger = subscribeGlobalCostLedger(() => {
      setCostSummary(getGlobalCostLedgerSummary());
    });
    const unsubEpistemic = subscribeEpistemicState(setEpistemicHud);
    const unsubRegister = subscribeDialogueRegister(setDialogueRegister);
    const unsubIncognito = subscribeIncognito(setIncognitoOn);
    return () => {
      unsubCortex();
      unsubLedger();
      unsubEpistemic();
      unsubRegister();
      unsubIncognito();
    };
  }, []);

  useEffect(() => {
    // Deterministyczna aktualizacja rejestru Cinema-Duplex na podstawie aktualnej wypowiedzi i pory dnia
    let latestAssistantText = "";
    for (let i = transcript.length - 1; i >= 0; i--) {
      const item = transcript[i];
      if (item && item.role === "assistant" && item.text.trim()) {
        latestAssistantText = item.text;
        break;
      }
    }
    const dir = dialogueDirectorRef.current || (dialogueDirectorRef.current = new DialogueDirector());
    const directive = dir.selectDirective({
      userText: caption || latestAssistantText || "",
      hourLocal: new Date().getHours(),
    });
    setDialogueRegister(directive.register);
  }, [caption, transcript]);

  const liveClientRef = useRef<JarvisLiveClient | null>(null);
  const liveRef = useRef<LiveSession | null>(null);
  const loopRef = useRef<ConversationLoop | null>(null);
  const startEngineRef = useRef<(which: Engine) => void>(() => undefined);
  const pendingTurnSwitchRef = useRef<{ label: string; fn: () => void | Promise<void> } | null>(null);
  const reachedLive = useRef(false);
  const nativeFailed = useRef(false);
  const geminiKeyTriesRef = useRef(0);
  const geminiSyncRetryRef = useRef(false);
  const coreRef = useRef<HTMLDivElement>(null);
  const eqBarsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const transcriptBoxRef = useRef<HTMLDivElement>(null);
  const genRef = useRef(0);
  const bargeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncedCountRef = useRef(0);
  const geminiAstTurnRef = useRef<{ id: string; text: string } | null>(null);
  const geminiUserTurnRef = useRef<{ id: string; text: string } | null>(null);
  const confirmationRef = useRef<LiveConfirmationTicket | null>(null);
  const voiceConsentDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLivePopupUtteranceRef = useRef<string>("");
  confirmationRef.current = confirmation;

  // Uniwersalna kamera wizyjna dla trybu `loop` (Colab Vision: Dolphin v1.2 / Qwen3-VL / Gemma-3, OpenAI, Claude)
  const loopCamStreamRef = useRef<MediaStream | null>(null);
  const loopCamVideoRef = useRef<HTMLVideoElement | null>(null);
  const loopCamCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const personaRef = useRef<LivePersona>(persona);
  const unfilteredRef = useRef<boolean>(unfilteredLive);
  const mutedRef = useRef<boolean>(muted);
  const stateRef = useRef<AnyState>(state);
  const engineRef = useRef<Engine>(engine);
  const modeRef = useRef<LiveMode>(liveMode);
  const camOnRef = useRef(camOn);
  const bargeInRef = useRef(handsFreeBargeIn);
  const earconsRef = useRef(earcons);
  const colabVoiceRef = useRef(colabVoice);
  const transcriptRef = useRef(transcript);
  const syncChatRef = useRef(syncChat);
  const lastInteractionAtRef = useRef<number>(Date.now());
  personaRef.current = persona;
  unfilteredRef.current = unfilteredLive;
  mutedRef.current = muted;
  stateRef.current = state;
  engineRef.current = engine;
  modeRef.current = liveMode;
  camOnRef.current = camOn;
  bargeInRef.current = handsFreeBargeIn;
  earconsRef.current = earcons;
  colabVoiceRef.current = colabVoice;
  transcriptRef.current = transcript;
  syncChatRef.current = syncChat;

  const queueOrRunModelSwitch = useCallback((label: string, fn: () => void | Promise<void>) => {
    if (stateRef.current === "speaking" || stateRef.current === "thinking") {
      pendingTurnSwitchRef.current = { label, fn };
      setPendingModelSwitchLabel(label);
      toast(`⏳ Zmienię model na ${label} po zakończeniu tury…`);
      return;
    }
    pendingTurnSwitchRef.current = null;
    setPendingModelSwitchLabel("");
    void fn();
  }, []);

  useEffect(() => {
    if (
      (state === "listening" || state === "disconnected" || state === "closed" || state === "barge_in") &&
      pendingTurnSwitchRef.current
    ) {
      const queued = pendingTurnSwitchRef.current;
      pendingTurnSwitchRef.current = null;
      setPendingModelSwitchLabel("");
      void queued.fn();
    }
  }, [state]);

  // Stoper czasu myślenia na żywo (jak tylko ruszy mowa → wyłącza się)
  useEffect(() => {
    if (state !== "thinking") {
      setThinkingElapsedMs(0);
      return;
    }
    lastInteractionAtRef.current = Date.now();
    const t0 = Date.now();
    const iv = setInterval(() => setThinkingElapsedMs(Date.now() - t0), 100);
    return () => clearInterval(iv);
  }, [state]);

  useEffect(() => {
    const refreshBal = () => {
      const nextSum = getColabUsageSummary(getColabStatus().endpoint || store.settings.modalUrl);
      setColabSummary(nextSum);
      setColabBalanceCu(nextSum.remainingPoolCu);
    };
    const off = subscribeColabStatus((st) => {
      setColabStatus(st);
      refreshBal();
      // Colab GPU właśnie wstał → odśwież pętlę po błędzie. Trwającej rozmowy Gemini Native Audio NIE przerywamy
      // (mowa↔mowa jest płynniejsza niż STT→Colab→TTS); na Colab przełącza jawny wybór silnika.
      if (
        st.state === "online" &&
        isActiveBrainColab(store.settings) &&
        engineRef.current === "loop" &&
        stateRef.current === "error"
      ) {
        setEngine("loop");
        startEngineRef.current("loop");
        void fetchColabModelCatalog(4500).then(setColabModels);
        toast(`🚀 Colab GPU gotowy (${st.gpu || "GPU"}) — Rozmowa na żywo działa na Colab!`);
      }
    });
    const offModal = subscribeModalStatus(setModalStatus);
    const offTel = subscribeColabTelemetry(refreshBal);
    const offEngines = subscribeEngineManager(setManagedEngines);
    const offSup = subscribeAutonomousSupervisor(setSupervisor);
    void refreshAllEnginesStatus(2200).catch(() => {});

    const hasModal = hasConfiguredModalServerless(store.settings) || isModalServerlessUrl(store.settings.modalVoiceUrl);
    const modalActive =
      hasModal &&
      store.settings.provider === "modal" &&
      !isActiveBrainColab(store.settings);
    const allowVoiceGpuWake = isCloudGpuAutoWakeAllowed("voice", store.settings);
    if (modalActive) {
      if (allowVoiceGpuWake) {
        void startModalWakeInBackground();
      }
    } else if (isActiveBrainColab(store.settings)) {
      void checkActiveColabHealth(6500, { silent: true }).then((st) => {
        if (st.state !== "online") {
          if (hasConfiguredModalServerless(store.settings)) {
            const activated = activateModalServerlessForLive();
            if (activated.ok && engineRef.current === "loop") {
              startEngineRef.current("loop");
              toast(`⚡ Colab offline — Rozmowa na żywo działa na Modal 72B (${shortModelLabel(activated.model)})`);
            }
          }
          if (allowVoiceGpuWake && store.settings.colabAutoStart) {
            void maybeAutoStartColabInBackground("live-open");
          }
        }
      });
    } else {
      if (allowVoiceGpuWake && hasConfiguredModalServerless(store.settings) && store.settings.provider === "auto") {
        void startModalWakeInBackground();
      }
      if (allowVoiceGpuWake && store.settings.colabAutoStart) {
        void maybeAutoStartColabInBackground("live-open");
      }
    }

    const iv = setInterval(() => {
      if (isActiveBrainColab(store.settings) && document.visibilityState === "visible" && stateRef.current !== "thinking") {
        void checkActiveColabHealth(8000, { silent: true });
      }
    }, 20_000);
    // Delikatny keep-alive Modal WYŁĄCZNIE gdy aktywnie rozmawiamy na Modal (< 180 s bezczynności)
    const modalWarmIv = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        stateRef.current !== "thinking" &&
        engineRef.current === "loop" &&
        store.settings.provider === "modal" &&
        !isActiveBrainColab(store.settings) &&
        Date.now() - lastInteractionAtRef.current < 180_000 &&
        (hasConfiguredModalServerless(store.settings) || isModalServerlessUrl(store.settings.modalVoiceUrl))
      ) {
        void keepModalWarmOnce();
      }
    }, 45_000);
    return () => {
      off();
      offModal();
      offTel();
      offEngines();
      offSup();
      clearInterval(iv);
      clearInterval(modalWarmIv);
    };
  }, []);

  useEffect(() => {
    lastInteractionAtRef.current = Date.now();
    const box = transcriptBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [transcript]);

  // Podświadomość Sali (Oracle): w tle wyłapuje pomysł/dylemat i rozszczepia 4 przyszłości bez przerywania rozmówcom
  useEffect(() => {
    if (!oracleRoomMode || transcript.length === 0) return;
    const latestUser = [...transcript].reverse().find((t) => t.role === "user" && t.text.trim().length >= 18);
    if (!latestUser) return;
    const text = latestUser.text.trim();
    if (text === oracleLastHypRef.current) return;
    const det = detectForkableHypothesis(text);
    if (!det.detected || det.confidence < 0.65) return;
    oracleLastHypRef.current = text;
    let cancelled = false;
    void runRealityFork({ hypothesis: det.hypothesis, domain: det.domain, targetPricePln: det.suggestedPricePln }).then((rep) => {
      if (!cancelled) setOracleFork(rep);
    }).catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [oracleRoomMode, transcript]);

  // 60 fps wizualizacja Orbu + 15-słupkowego equalizera głosowego bez re-renderów Reacta!
  useEffect(() => {
    let phase = 0;
    return subscribeLevel((v) => {
      const clamped = Math.max(0, Math.min(1, v));
      const el = coreRef.current;
      if (el) {
        el.style.transform = `scale(${(1 + clamped * 0.52).toFixed(3)})`;
        el.style.filter = `brightness(${(1 + clamped * 0.85).toFixed(2)})`;
      }
      phase += 0.35;
      const bars = eqBarsRef.current;
      for (let i = 0; i < EQ_BARS.length; i++) {
        const b = bars[i];
        if (!b) continue;
        const wave = 0.65 + 0.35 * Math.sin(phase + i * 0.72);
        const h = Math.round(5 + clamped * 34 * EQ_BARS[i] * wave);
        b.style.height = `${h}px`;
        b.style.opacity = clamped > 0.03 ? "1" : "0.42";
      }
    });
  }, []);

  const flashBargeIn = useCallback(() => {
    setBargePulse(true);
    if (bargeTimerRef.current) clearTimeout(bargeTimerRef.current);
    bargeTimerRef.current = setTimeout(() => setBargePulse(false), 950);
  }, []);

  useEffect(() => {
    return subscribeDuplexBargeIn(() => {
      ctrlHandlersRef.current.interrupt();
      flashBargeIn();
      setState("listening");
    });
  }, [flashBargeIn]);

  const stopLoopCamera = useCallback(() => {
    try {
      loopCamStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    loopCamStreamRef.current = null;
    if (loopCamVideoRef.current) loopCamVideoRef.current.srcObject = null;
    setCamOn(false);
    camOnRef.current = false;
  }, []);

  const captureLoopCameraFrame = useCallback((): { data: string; mediaType: string } | null => {
    if (!camOnRef.current || !loopCamVideoRef.current) return null;
    const v = loopCamVideoRef.current;
    if (!v.videoWidth || !v.videoHeight) return null;
    const c = loopCamCanvasRef.current || document.createElement("canvas");
    loopCamCanvasRef.current = c;
    const targetW = Math.min(640, v.videoWidth);
    const targetH = Math.round((targetW * v.videoHeight) / v.videoWidth);
    c.width = targetW;
    c.height = targetH;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, targetW, targetH);
    const dataUrl = c.toDataURL("image/jpeg", 0.72);
    const data = dataUrl.split(",")[1];
    return data ? { data, mediaType: "image/jpeg" } : null;
  }, []);

  const startLoopCamera = useCallback(async (facing: "environment" | "user" = camFacing) => {
    stopLoopCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } },
    });
    loopCamStreamRef.current = stream;
    setCamOn(true);
    camOnRef.current = true;
    playLiveCue("vision", earconsRef.current);
    // Podłącz strumień do elementu <video> po wyrenderowaniu klatki podglądu
    setTimeout(() => {
      const v = loopCamVideoRef.current;
      if (v && loopCamStreamRef.current === stream) {
        v.srcObject = stream;
        void v.play().catch(() => {});
      }
    }, 30);
    loopRef.current?.setSystemSuffix(
      buildLiveConversationPrompt({
        persona: personaRef.current,
        mode: modeRef.current,
        compact: isActiveBrainColab(store.settings),
        cameraActive: true,
      }),
    );
  }, [camFacing, stopLoopCamera]);

  const toggleCamera = async () => {
    if (engine === "gemini") {
      const s = liveRef.current;
      if (!s) return;
      if (camOn) {
        s.stopCamera();
        setCamOn(false);
      } else {
        try {
          await s.startCamera(camFacing);
          setCamOn(true);
        } catch {
          setDetail("Brak dostępu do kamery. Zezwól na kamerę w ustawieniach aplikacji.");
        }
      }
      return;
    }
    if (camOn) {
      stopLoopCamera();
      loopRef.current?.setSystemSuffix(
        buildLiveConversationPrompt({
          persona: personaRef.current,
          mode: modeRef.current,
          compact: isActiveBrainColab(store.settings),
          cameraActive: false,
        }),
      );
    } else {
      try {
        await startLoopCamera(camFacing);
        toast("📷 Kamera wizyjna aktywna — powiedz „spójrz na to” albo zadaj pytanie!");
      } catch {
        setDetail("Brak dostępu do kamery. Zezwól na kamerę w ustawieniach urządzenia.");
      }
    }
  };

  const flipCamera = async () => {
    const next: "environment" | "user" = camFacing === "environment" ? "user" : "environment";
    setCamFacing(next);
    if (!camOn) return;
    if (engine === "gemini" && liveRef.current) {
      liveRef.current.stopCamera();
      await liveRef.current.startCamera(next).catch(() => {});
      return;
    }
    await startLoopCamera(next).catch(() => {});
  };

  const stopAll = () => {
    genRef.current++;
    if (voiceConsentDebounceRef.current) {
      clearTimeout(voiceConsentDebounceRef.current);
      voiceConsentDebounceRef.current = null;
    }
    lastLivePopupUtteranceRef.current = "";
    stopLoopCamera();
    if (isDesktop()) abortOmniPilot();
    setConfirmation(null);
    liveClientRef.current?.disconnect();
    liveClientRef.current = null;
    liveRef.current?.stop();
    liveRef.current = null;
    loopRef.current?.stop();
    loopRef.current = null;
  };

  const syncNewTurnsToChat = useCallback((silent = false) => {
    if (!onSyncTranscript || !syncChatRef.current) return 0;
    const all = transcriptRef.current.filter(
      (item) => (item.role === "user" || item.role === "assistant") && item.text.trim().length > 0,
    );
    const fresh = all.slice(syncedCountRef.current);
    if (!fresh.length) return 0;
    syncedCountRef.current = all.length;
    onSyncTranscript(
      fresh.map((t) => ({
        role: t.role === "assistant" ? "assistant" : "user",
        text: t.text.trim(),
        model: t.model,
        at: t.at || Date.now(),
      })),
    );
    const snap = getSessionCoordinatorSnapshot();
    const existingCount = snap.turns.length;
    if (all.length > existingCount) {
      for (const item of fresh) {
        if (item.role === "user") {
          beginCoordinatorTurn({ role: "user", text: item.text.trim(), turnId: item.id, now: item.at });
        } else {
          completeCoordinatorTurn(item.id, item.text.trim(), { now: item.at });
        }
      }
    }
    if (!silent) toast(`💾 Zapisano ${fresh.length} wypowiedzi z rozmowy na żywo w czacie.`);
    return fresh.length;
  }, [onSyncTranscript]);

  const refreshMemories = async (query = memoryQuery) => {
    const cli = liveClientRef.current;
    if (!cli) return;
    const list = await cli.listMemories(query).catch(() => []);
    setMemories(list);
  };

  const currentLoopPrompt = (
    p: LivePersona = personaRef.current,
    m: LiveMode = modeRef.current,
    cam: boolean = camOnRef.current,
    unf: boolean = unfilteredRef.current,
    st: "companion_debate" | "execute_now" = stanceRef.current,
  ) =>
    buildLiveConversationPrompt({
      persona: p,
      mode: m,
      compact: isActiveBrainColab(store.settings),
      cameraActive: cam,
      unfiltered: unf,
      stance: st,
    });

  const startEngine = (which: Engine) => {
    stopAll();
    void unlockLiveAudioOnGesture();
    const myGen = genRef.current;
    setCaption("");
    setDetail("");
    setState("connecting");
    updateCoordinatorContext({ activeProvider: which === "gemini" ? "gemini" : isModalServerlessUrl(store.settings.modalUrl) ? "modal" : isActiveBrainColab(store.settings) ? "colab" : "ollama" });

    if (which === "jarvis-live") {
      if (!liveVoiceUrl) {
        const nextFallback: Engine = primaryKey("gemini") ? "gemini" : "loop";
        updateCoordinatorContext({ activeProvider: nextFallback === "gemini" ? "gemini" : isActiveBrainColab(store.settings) ? "colab" : isModalServerlessUrl(store.settings.modalUrl) ? "modal" : "cloud-free" });
        setEngine(nextFallback);
        setDetail("Tryb Standalone Mobile — połączenie chmurowe / lokalne bez serwera :3230.");
        startEngine(nextFallback);
        return;
      }
      const cli = new JarvisLiveClient(
        {
          onState: (s, d) => {
            if (genRef.current !== myGen) return;
            setState(s);
            if (d !== undefined) setDetail(d);
            if (s === "barge_in") flashBargeIn();
          },
          onTranscript: (items) => {
            if (genRef.current !== myGen) return;
            setTranscript(items);
            const last = items[items.length - 1];
            if (last) {
              setCaption(last.text.slice(-300));
              if (last.role === "user" && last.text.trim()) {
                beginCoordinatorTurn({ role: "user", text: last.text.trim(), turnId: last.id, now: last.at });
              } else if (last.role === "assistant" && last.text.trim()) {
                completeCoordinatorTurn(last.id, last.text.trim(), { now: last.at });
              }
              if (last.role === "user" && last.text.trim() && hasAnyInAppPopupOpen()) {
                const sig = `${last.id}:${last.text.trim()}`;
                if (lastLivePopupUtteranceRef.current !== sig) {
                  lastLivePopupUtteranceRef.current = sig;
                  void tryResolveInAppPopupByVoice(last.text)
                    .then((res) => {
                      if (res.handled && res.message) toast(`✓ ${res.message}`);
                    })
                    .catch(() => {});
                }
              }
            }
          },
          onDiagnostics: (diag) => {
            if (genRef.current !== myGen) return;
            setDiagnostics(diag);
          },
          onConfirmation: (ticket) => {
            if (genRef.current !== myGen) return;
            setConfirmation(ticket);
          },
          onMemorySaved: (saved) => {
            if (genRef.current !== myGen) return;
            if (saved.length) toast(`🧠 Zapamiętano: ${saved[0].content.slice(0, 72)}`);
          },
          onBargeIn: () => {
            if (genRef.current !== myGen) return;
            flashBargeIn();
          },
          onAutonomyModeChanged: (info) => {
            if (genRef.current !== myGen) return;
            setSessionAutonomyFull(info.unrestricted);
            toast(info.unrestricted ? "⚡ Autonomia sesji: Pełna (bariery aktywne)" : "🛡 Autonomia sesji: Tryb bezpieczny");
          },
          onUiAction: (action) => {
            if (genRef.current !== myGen) return;
            if (action.type === "open_module_window" && action.moduleId) {
              void import("../lib/windowRegistry").then(({ openModuleSmart }) => {
                void openModuleSmart(String(action.moduleId), {
                  forceSeparate: true,
                  fallbackInCurrentWindow: () => {},
                });
              }).catch(() => {});
            }
          },
          onStanceChanged: (nextStance) => {
            if (genRef.current !== myGen) return;
            stanceRef.current = nextStance;
            setConversationStance(nextStance);
            toast(nextStance === "execute_now" ? "⚡ Tryb: Tylko Działaj (zero dyskusji)" : "💬 Tryb: Swobodna rozmowa i dyskusja");
          },
          onIncognitoChanged: (en) => {
            if (genRef.current !== myGen) return;
            setIncognitoActive(en);
            setIncognitoOn(en);
            if (en) setTranscript([]);
            toast(en ? "🕶 Tryb Incognito aktywny — zero pamięci i zapisu" : "💾 Tryb Incognito wyłączony — pamięć wróciła");
          },
        },
        {
          baseUrl: liveVoiceUrl,
          token: store.settings.liveVoiceToken || "",
          mode: modeRef.current,
          persona: personaRef.current,
        },
      );
      liveClientRef.current = cli;
      cli.setMuted(mutedRef.current);
      void cli.connect().catch((err) => {
        if (genRef.current !== myGen) return;
        setState("error");
        setDetail(err instanceof Error ? err.message : "Nie udało się połączyć z JARVIS Live (:3230).");
      });
      return;
    }

    if (which === "gemini") {
      setGeminiTtfaMs(null);
      let activeGemKey = primaryKey("gemini");
      if (!activeGemKey && !hasColabApiCredentials()) {
        setState("error");
        setDetail("Tryb Gemini Live wymaga klucza Gemini lub połączenia konta Google. Możesz użyć trybu GPU / Model poniżej.");
        return;
      }
      void (async () => {
        if (!activeGemKey && hasColabApiCredentials()) {
          setDetail("Synchronizuję klucz Gemini Live z konta Google…");
          await syncKeysFromGoogleAccount({ silent: true, force: true }).catch(() => null);
          if (genRef.current !== myGen) return;
          activeGemKey = primaryKey("gemini");
          if (!activeGemKey) {
            if (hasUsableBrain()) {
              setEngine("loop");
              toast("⚠ Nie znaleziono klucza Gemini na koncie — przełączono na tryb GPU / Model.");
              startEngine("loop");
              return;
            }
            setState("error");
            setDetail("Połącz konto Google w panelu Colab lub wklej klucz Gemini w ⚙.");
            return;
          }
        }
        // Potwierdzenie dostępu do modeli Live (lista /models dla klucza) równolegle z pamięcią —
        // z cache natychmiast; bez cache czekamy maks. 1.8 s, potem próbujemy modeli domyślnych.
        const cachedModels = getCachedGeminiLiveModels(activeGemKey);
        const modelsPromise: Promise<GeminiLiveModels> =
          cachedModels.access === "unknown"
            ? Promise.race([
                resolveGeminiLiveModels(activeGemKey),
                new Promise<GeminiLiveModels>((resolve) => setTimeout(() => resolve(cachedModels), 1800)),
              ])
            : Promise.resolve(cachedModels);
        let mem0Block = "";
        try {
          const ns = resolveNamespace(store.settings.activeProjectId);
          mem0Block = await memoryContextBlock("Rozmowa głosowa na żywo z użytkownikiem.", ns);
        } catch {
          /* brak pamięci → czysty prompt */
        }
        const liveModels = await modelsPromise;
        if (genRef.current !== myGen) return;
        if (liveModels.access === "none") {
          coolDownKey("gemini", activeGemKey);
          if (!geminiSyncRetryRef.current && hasColabApiCredentials()) {
            geminiSyncRetryRef.current = true;
            await syncKeysFromGoogleAccount({ silent: true, force: true }).catch(() => null);
            if (genRef.current !== myGen) return;
            startEngine("gemini");
            return;
          }
          const freshNext = orderedKeys("gemini").find((k) => k !== activeGemKey && !isCoolingDown("gemini", k));
          if (freshNext && geminiKeyTriesRef.current < 4) {
            geminiKeyTriesRef.current += 1;
            startEngine("gemini");
            return;
          }
          if (hasUsableBrain()) {
            setEngine("loop");
            toast("🔄 Ten klucz Gemini nie ma dostępu do modeli rozmowy na żywo — rozmawiamy przez aktywny mózg (STT → model → głos).");
            startEngine("loop");
            return;
          }
        }
        const liveModelName = !nativeFailed.current ? liveModels.primary : liveModels.fallback;
        const liveModelLabel = geminiLiveModelLabel(liveModelName);
        setGeminiLiveLabel(liveModelLabel);
        const liveTools = selectLiveVoiceTools(toolDefs, riskOf, {
          allowOutbound: true,
          desktop: isDesktop(),
        });
        const rawLiveRunTool = createLiveToolExecutor({
          runTool,
          riskOf,
          isAutoAllowedByAutonomy,
          isHardRiskGuardBlocked,
          assessDesktopActionRisk,
        });
        const liveRunTool: typeof rawLiveRunTool = async (name, args) => {
          publishLiveState({ phase: "tool", detail: `Wykonuję: ${name}` });
          return rawLiveRunTool(name, args);
        };
        const popupAcceptHint = "\n\nKLIKANIE WYSKAKUJĄCYCH OKIEN GŁOSEM: jeśli podczas rozmowy wyskoczy jakiekolwiek okno i użytkownik powie „potwierdzam”, „akceptuj”, „zatwierdź”, „zaakceptuj” lub „kliknij akceptuj”, natychmiast wywołaj narzędzie voice_confirm_popup (decision: \"accept\"). Dla „anuluj” wywołaj decision: \"cancel\".";
        const fullAutonomyHint =
          (getAutonomyProfile() === "UNRESTRICTED" || getAutonomyProfile() === "FULL") && !store.settings.requireConsentAlways
            ? "\n\nTRYB PEŁNYCH UPRAWNIEŃ AKTYWNY: gdy użytkownik prosi o wykonanie akcji (SMS, telefon, pulpit, system, pliki, przeglądarka, nawigacja, kalendarz, smart home lub e-mail), wywołaj narzędzie OD RAZU bez wcześniejszego dopytywania, a potem potwierdź krótko wynik (np. „Zrobione”). Zablokowane pozostają wyłącznie pola haseł i numery alarmowe."
            : "";
        let desktopCapabilitiesHint = "";
        const deskBridge = desktop();
        if (isDesktop() && deskBridge?.desktopDiagnose) {
          const diag = await Promise.race([
            deskBridge.desktopDiagnose().catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 400)),
          ]);
          if (genRef.current !== myGen) return;
          const capText = buildLiveDesktopCapabilityPrompt(diag);
          if (capText) desktopCapabilitiesHint = `\n\n${capText}`;
        }
        const useNative = !nativeFailed.current;
        reachedLive.current = false;
        geminiAstTurnRef.current = null;
        geminiUserTurnRef.current = null;
        const recentChatCtxLines = (Array.isArray(recentMessages) ? recentMessages : [])
          .filter((m) => (m.role === "user" || m.role === "assistant") && m.text.trim())
          .slice(-8)
          .map((m) => `${m.role === "assistant" ? "JARVIS" : "Ty"}: ${m.text.trim().replace(/\s+/g, " ").slice(0, 240)}`);
        const recentChatBlock = recentChatCtxLines.length
          ? `\n\nOSTATNI KONTEKST ROZMOWY Z CZATU (kontynuuj naturalnie ten wątek!):\n${recentChatCtxLines.join("\n")}`
          : "";
        const session = new LiveSession(
          activeGemKey,
          `${systemPrompt({ mem0Block, voiceMode: true, compactLocal: true })}\n\n${LIVE_VOICE_STYLE}${desktopCapabilitiesHint}${fullAutonomyHint}${popupAcceptHint}\n\n${currentLoopPrompt()}${recentChatBlock}`,
          (s, d) => {
            if (genRef.current !== myGen) return;
            if (s === "listening") {
              reachedLive.current = true;
              geminiKeyTriesRef.current = 0;
              geminiSyncRetryRef.current = false;
            }
            if (s === "error" && !reachedLive.current) {
              if (activeGemKey) coolDownKey("gemini", activeGemKey);
              if (!geminiSyncRetryRef.current && hasColabApiCredentials()) {
                // Zapisany klucz jest nieważny — raz pobierz świeże klucze z konta Google i spróbuj ponownie.
                geminiSyncRetryRef.current = true;
                toast("🔑 Klucz Gemini nie działa — pobieram świeże klucze z konta Google…");
                syncKeysFromGoogleAccount({ silent: true, force: true })
                  .catch(() => null)
                  .then(() => {
                    if (genRef.current !== myGen) return;
                    startEngine("gemini");
                  });
                return;
              }
              const freshNext = orderedKeys("gemini").find((k) => k !== activeGemKey && !isCoolingDown("gemini", k));
              if (freshNext && geminiKeyTriesRef.current < 4) {
                geminiKeyTriesRef.current += 1;
                toast("🔄 Klucz Gemini odrzucony lub limit — przełączam na kolejny klucz z puli…");
                startEngine("gemini");
                return;
              }
              if (useNative && !nativeFailed.current) {
                nativeFailed.current = true;
                toast("🔄 Główny model Gemini Live niedostępny — przełączam na zapasowy snapshot…");
                startEngine("gemini");
                return;
              }
              // Oba modele Gemini Live WebSocket odrzucone — płynnie przełączamy na lokalny silnik
              // `jarvis-live` (:3230, z Ollamą + NVIDIA + Gemini SSE + gemini CLI), a dopiero gdy niedostępny → `loop`!
              if (liveServerAvailable || !isStandaloneMobileRuntime()) {
                const probeUrl = (liveVoiceUrl || "http://127.0.0.1:3230").replace(/\/+$/, "");
                void fetchTimeout(`${probeUrl}/api/health`, {}, 1200)
                  .then((r) => {
                    if (genRef.current !== myGen) return;
                    if (r.ok) {
                      setLiveServerAvailable(true);
                      setEngine("jarvis-live");
                      toast("🔄 Gemini Live WS niedostępny — przełączam płynnie na lokalny silnik Jarvis Live (:3230)!");
                      startEngine("jarvis-live");
                    } else if (hasUsableBrain()) {
                      setEngine("loop");
                      toast("🔄 Gemini Live WS niedostępny — przełączono automatycznie na rozmowę głosową (PL)!");
                      startEngine("loop");
                    } else {
                      setState("error");
                      setDetail(d || "Nie udało się połączyć z Gemini Live ani lokalnym serwerem głosowym.");
                    }
                  })
                  .catch(() => {
                    if (genRef.current !== myGen) return;
                    if (hasUsableBrain()) {
                      setEngine("loop");
                      toast("🔄 Gemini Live WS niedostępny — przełączono automatycznie na rozmowę głosową (PL)!");
                      startEngine("loop");
                    } else {
                      setState("error");
                      setDetail(d || "Nie udało się połączyć z Gemini Live ani lokalnym serwerem głosowym.");
                    }
                  });
                return;
              }
              if (hasUsableBrain()) {
                setEngine("loop");
                toast("🔄 Gemini Live WS niedostępny — przełączono automatycznie na rozmowę głosową (Modal / Colab / Gemini PL)!");
                startEngine("loop");
                return;
              }
            }
            setState(s);
            if (d !== undefined) setDetail(d);
          },
          (t) => {
            if (genRef.current !== myGen) return;
            geminiUserTurnRef.current = null;
            const cur = geminiAstTurnRef.current;
            const sep = cur?.text && !/[\s\n]$/.test(cur.text) && !/^[,.;:!?…]/.test(t) ? " " : "";
            const nextText = cur ? `${cur.text}${sep}${t}` : t;
            const id = cur?.id || `gl_a_${Date.now()}`;
            geminiAstTurnRef.current = { id, text: nextText };
            setCaption(nextText.slice(-300));
            setTranscript((prev) => {
              const idx = prev.findIndex((item) => item.id === id);
              const nextItem: LiveTranscriptItem = {
                id,
                role: "assistant",
                text: nextText,
                model: liveModelLabel,
                mode: modeRef.current.toUpperCase(),
                at: Date.now(),
              };
              if (idx >= 0) {
                const copy = prev.slice();
                copy[idx] = nextItem;
                return copy;
              }
              return [...prev.slice(-39), nextItem];
            });
          },
          liveTools,
          liveRunTool,
          store.settings.geminiVoice?.trim() || "Charon",
          liveModelName,
          useNative,
          (userUtterance) => {
            if (genRef.current !== myGen) return;
            geminiAstTurnRef.current = null;
            if (!userUtterance.trim()) return;
            // Transkrypcja przychodzi kawałkami (czasem w połowie słowa) — sklejamy je 1:1 w JEDNĄ wypowiedź.
            const curU = geminiUserTurnRef.current;
            const nextU = curU ? `${curU.text}${userUtterance}` : userUtterance.replace(/^\s+/, "");
            const idU = curU?.id || `gl_u_${Date.now()}`;
            geminiUserTurnRef.current = { id: idU, text: nextU };
            setCaption(`🗣 ${nextU.slice(-300)}`);
            if (
              isDesktop() &&
              getOmniHudState().active &&
              /^(?:stop|stoj|stój|zatrzymaj|zatrzymaj sie|zatrzymaj się|przerwij|anuluj|dosyc|dosyć|wystarczy|pauza|koniec)(?:[\s!.,]+(?:jarvis|natychmiast|teraz|wszystko|to))?[!.\s]*$/i.test(
                nextU.trim(),
              )
            ) {
              abortOmniPilot();
              liveRef.current?.interrupt();
            }
            if (voiceConsentDebounceRef.current) {
              clearTimeout(voiceConsentDebounceRef.current);
              voiceConsentDebounceRef.current = null;
            }
            if (confirmationRef.current || hasAnyInAppPopupOpen()) {
              const snapshot = nextU.trim();
              voiceConsentDebounceRef.current = setTimeout(() => {
                voiceConsentDebounceRef.current = null;
                if (genRef.current !== myGen) return;
                const verdict = parseVoiceConsent(snapshot);
                if (confirmationRef.current && (verdict === "yes" || verdict === "no")) {
                  liveClientRef.current?.confirmTool(confirmationRef.current.confirmationId, verdict === "yes");
                  toast(verdict === "yes" ? "✓ Potwierdzono głosem" : "✕ Anulowano głosem");
                  return;
                }
                if (hasAnyInAppPopupOpen()) {
                  void tryResolveInAppPopupByVoice(snapshot)
                    .then((res) => {
                      if (res.handled && res.message) toast(`✓ ${res.message}`);
                    })
                    .catch(() => {});
                }
              }, 260);
            }
            setTranscript((prev) => {
              const idx = prev.findIndex((item) => item.id === idU);
              const item: LiveTranscriptItem = { id: idU, role: "user", text: nextU.trim(), at: Date.now() };
              if (idx >= 0) {
                const copy = prev.slice();
                copy[idx] = item;
                return copy;
              }
              return [...prev.slice(-39), item];
            });
            try { if (!isIncognitoActive()) autoCaptureLiveMemoryFact(nextU.trim()); } catch { /* ignore */ }
          },
          () => {
            if (genRef.current !== myGen) return;
            geminiAstTurnRef.current = null;
            geminiUserTurnRef.current = null;
          },
          {
            pacing: store.settings.liveVoicePacing || "balanced",
            turnDetector: analyzePolishTurnCompleteness,
            // Druga próba (po odrzuceniu głównego modelu) = minimalny, maksymalnie zgodny setup.
            safeConfig: !useNative,
            onMetrics: (m) => {
              if (genRef.current !== myGen) return;
              if (m.ttfaMs) setGeminiTtfaMs(m.ttfaMs);
            },
            onToolCancel: () => {
              if (isDesktop()) abortOmniPilot();
            },
          },
        );
        liveRef.current = session;
        session.setMuted(mutedRef.current);
        session.start().catch(() => {
          if (genRef.current !== myGen) return;
          if (!reachedLive.current) {
            if (liveServerAvailable) {
              setEngine("jarvis-live");
              toast("🔄 Gemini Live WS niedostępny — przełączam na lokalny silnik Jarvis Live (:3230)!");
              startEngine("jarvis-live");
              return;
            }
            if (hasUsableBrain()) {
              setEngine("loop");
              toast("🔄 Gemini Live WS niedostępny — przełączono automatycznie na rozmowę głosową!");
              startEngine("loop");
              return;
            }
          }
          setState("error");
        });
      })();
      return;
    }

    if (!hasUsableBrain()) {
      setState("error");
      setDetail("Wybierz silnik rozmowy poniżej: uruchom Google Colab GPU, wykryj lokalną Ollamę, włącz model w urządzeniu (0 zł) lub dodaj klucz API.");
      return;
    }

    const loop = new ConversationLoop(
      (s, d) => {
        if (genRef.current !== myGen) return;
        setState(s);
        if (d !== undefined) setDetail(d);
      },
      (t) => {
        if (genRef.current !== myGen) return;
        setCaption(t);
      },
      undefined,
      currentLoopPrompt(),
      undefined,
      {
        progressiveTts: true,
        persona: personaRef.current,
        handsFreeBargeIn: bargeInRef.current,
        earcons: earconsRef.current,
        captureFrame: captureLoopCameraFrame,
        maxSpokenSentences: 12,
        maxSpokenChars: 1800,
        onStanceChanged: (nextStance) => {
          if (genRef.current !== myGen) return;
          stanceRef.current = nextStance;
          setConversationStance(nextStance);
          toast(nextStance === "execute_now" ? "⚡ Tryb: Tylko Działaj (zero dyskusji)" : "💬 Tryb: Swobodna rozmowa i dyskusja");
        },
        onBargeIn: () => {
          if (genRef.current !== myGen) return;
          flashBargeIn();
        },
        onVoiceIntent: (intent) => {
          if (genRef.current !== myGen) return;
          if (intent.type === "switch_voice") {
            setColabVoice(intent.voice);
            toast(`🎙 Głos zmieniony na ${/zofia/i.test(intent.voice) ? "Zofię" : "Marka"}`);
          } else if (intent.type === "adjust_speed") {
            setVoiceRate(Number(store.settings.voiceRate || 1.0));
          } else if (intent.type === "switch_persona") {
            setPersona(intent.persona);
            personaRef.current = intent.persona;
            loopRef.current?.setSystemSuffix(currentLoopPrompt(intent.persona, modeRef.current, camOnRef.current));
          } else if (intent.type === "set_pacing") {
            setPacing(intent.pacing);
          } else if (intent.type === "toggle_unfiltered") {
            setUnfilteredLive(intent.enabled);
            unfilteredRef.current = intent.enabled;
            loopRef.current?.setSystemSuffix(currentLoopPrompt(personaRef.current, modeRef.current, camOnRef.current, intent.enabled));
            toast(intent.enabled ? "🔓 Tryb 18+ bez filtra aktywny" : "🔒 Tryb standardowy aktywny");
          } else if (intent.type === "volume_control") {
            toast(`🔊 ${intent.reply}`);
          } else if (intent.type === "switch_provider") {
            toast(`🧠 ${intent.reply}`);
          } else if (intent.type === "set_autonomy") {
            toast(`⚡ ${intent.reply}`);
          } else if (intent.type === "toggle_background") {
            toast(`🌙 ${intent.reply}`);
          } else if (intent.type === "flashlight_control") {
            toast(`🔦 ${intent.reply}`);
          } else if (intent.type === "read_sms_now") {
            toast(`💬 ${intent.reply}`);
          } else if (intent.type === "open_app_now") {
            toast(`📱 ${intent.reply}`);
          } else if (intent.type === "phone_search_now") {
            toast(`🔎 ${intent.reply}`);
          } else if (intent.type === "rollback_settings") {
            toast(`↩ ${intent.reply}`);
          } else if (intent.type === "quick_task_add") {
            toast(`✅ ${intent.reply}`);
          } else if (intent.type === "remember_fact") {
            toast(`🧠 Zapamiętano: ${intent.fact.slice(0, 72)}`);
          }
        },
        onStatus: (statusMsg) => {
          if (genRef.current !== myGen) return;
          setDetail(statusMsg || "");
        },
        onTurn: (turn) => {
          if (genRef.current !== myGen) return;
          setTranscript((prev) => {
            const idx = prev.findIndex((item) => item.id === turn.id);
            const nextItem: LiveTranscriptItem = {
              id: turn.id,
              role: turn.role,
              text: turn.hasVision && turn.role === "user" ? `📷 ${turn.text}` : turn.text,
              interrupted: turn.interrupted,
              model: turn.model ? shortModelLabel(turn.model) : undefined,
              mode: modeRef.current.toUpperCase(),
              at: Date.now(),
            };
            if (idx >= 0) {
              const copy = prev.slice();
              copy[idx] = nextItem;
              return copy;
            }
            return [...prev.slice(-39), nextItem];
          });
        },
        onMetrics: (m) => {
          if (genRef.current !== myGen) return;
          setLoopMetrics({
            model: m.model,
            via: m.via,
            ttftMs: m.ttftMs,
            ttfaMs: m.ttfaMs,
            totalMs: m.totalMs,
            ttsEngine: m.ttsEngine,
            fellBack: m.fellBack,
          });
        },
      },
    );
    loop.setVoiceOverride(colabVoiceRef.current);
    // Przekaż bieżący transkrypt (lub historię z czatu) przy starcie lub przełączeniu silnika — zero utraty kontekstu!
    const liveTurns: Msg[] = transcriptRef.current
      .filter((t) => (t.role === "user" || t.role === "assistant") && t.text.trim())
      .slice(-14)
      .map((t) => ({ role: t.role === "assistant" ? "assistant" : "user", content: t.text.trim() }));
    if (liveTurns.length > 0) {
      loop.seedHistory(liveTurns);
    } else if (Array.isArray(recentMessages) && recentMessages.length > 0) {
      const seed: Msg[] = recentMessages
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.text.trim())
        .slice(-14)
        .map((m) => ({ role: m.role, content: m.text.trim().slice(0, 700) }));
      if (seed.length > 0) loop.seedHistory(seed);
    }
    loopRef.current = loop;
    loop.setMuted(mutedRef.current);
    loop.start();
  };
  startEngineRef.current = startEngine;

  useEffect(() => {
    let cancelled = false;
    let releaseWakeLock: (() => Promise<void>) | null = null;
    void acquireLiveWakeLock().then((wl) => {
      if (cancelled) void wl.release();
      else releaseWakeLock = wl.release;
    });
    const onFirstGesture = () => {
      void unlockLiveAudioOnGesture();
    };
    window.addEventListener("pointerdown", onFirstGesture, { once: true, passive: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });

    startEngine(engine);

    const hydrateLiveServer = async (targetBaseUrl: string, explicitTok?: string) => {
      if (!targetBaseUrl) return;
      const configuredTok = explicitTok ?? store.settings.liveVoiceToken ?? "";
      let resolvedTok = configuredTok;
      if (!resolvedTok && !isStandaloneMobileRuntime() && isLoopbackHostUrl(targetBaseUrl)) {
        try {
          const sessResp = await fetchTimeout(`${targetBaseUrl}/api/session`, {
            headers: { "X-Live-Client": "jarvis-ui" },
          }, 3000);
          const sessData = (await sessResp.json().catch(() => null)) as { ok?: boolean; token?: string } | null;
          if (sessResp.ok && sessData?.ok && sessData.token) {
            resolvedTok = sessData.token;
          }
        } catch {
          /* ignore */
        }
      }
      if (cancelled) return;
      setColabCliWebBridge({ baseUrl: targetBaseUrl, token: resolvedTok });
      setKaggleLiveBridge({ baseUrl: targetBaseUrl, token: resolvedTok });

      const modalBrainUrl = String(store.settings.modalUrl || "").trim();
      const modalVoice = String(store.settings.modalVoiceUrl || "").trim();
      if ((isModalServerlessUrl(modalBrainUrl) || modalVoice) && !isActiveBrainColab(store.settings)) {
        await fetchTimeout(`${targetBaseUrl}/api/modal/connect`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...buildBridgeAuthHeaders(resolvedTok, false),
          },
          body: JSON.stringify({
            brainUrl: modalBrainUrl,
            voiceUrl: modalVoice,
            token: store.settings.keys?.modal || "",
            model: store.settings.model || "",
            ttsVoice: store.settings.colabTtsVoice || "pl-PL-MarekNeural",
            verify: false,
          }),
        }, 8000).catch(() => {});
        updateCoordinatorContext({ activeProvider: "modal" });
      }
      await syncSessionToLiveServer(targetBaseUrl, resolvedTok).catch(() => {});
    };

    const probeAndRouteBridge = async (isReconnect = false) => {
      const bridgeApi = isDesktop() ? desktop() : null;
      if (bridgeApi && !isReconnect && typeof bridgeApi.ensureLocalLive === "function") {
        await bridgeApi.ensureLocalLive("http://127.0.0.1:3230").catch(() => null);
      }
      const bridgeRes = await resolveActiveHostBridge({ forceProbe: true }).catch(() => null);
      if (cancelled || !bridgeRes) return;
      if (bridgeRes.reachable && bridgeRes.baseUrl) {
        setLiveServerAvailable(true);
        void hydrateLiveServer(bridgeRes.baseUrl, bridgeRes.token);
        const preserveExplicitGemini =
          engineRef.current === "gemini" &&
          !isReconnect &&
          stateRef.current !== "error" &&
          stateRef.current !== "closed";
        if (
          !preserveExplicitGemini &&
          (engineRef.current !== "jarvis-live" ||
            isReconnect ||
            stateRef.current === "error" ||
            stateRef.current === "disconnected" ||
            stateRef.current === "closed")
        ) {
          if (liveClientRef.current) {
            liveClientRef.current.setBaseUrlAndToken(bridgeRes.baseUrl, bridgeRes.token);
          }
          setEngine("jarvis-live");
          startEngineRef.current("jarvis-live");
        }
        return;
      }

      setLiveServerAvailable(false);
      if (engineRef.current === "jarvis-live") {
        stopAll();
        await triggerEmergencyProviderFailover({
          reason: "host_bridge_unreachable",
          failedProvider: "ollama",
        }).catch(() => {});
        if (cancelled) return;
        const fallbackEngine: Engine = primaryKey("gemini") ? "gemini" : "loop";
        setEngine(fallbackEngine);
        setDetail("Host PC poza zasięgiem — płynne przełączenie na tryb Standalone Mobile.");
        startEngineRef.current(fallbackEngine);
      }
    };

    if (liveVoiceUrl || isStandaloneMobileRuntime()) {
      void probeAndRouteBridge(false);
    }

    const handleOnline = () => {
      if (cancelled) return;
      void probeAndRouteBridge(true);
    };
    const handleVisibility = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (engineRef.current === "jarvis-live" || isStandaloneMobileRuntime()) {
        void probeAndRouteBridge(stateRef.current === "error" || stateRef.current === "disconnected");
      }
    };
    const handleOffline = () => {
      if (cancelled) return;
      if (engineRef.current === "jarvis-live") {
        setDetail("Utracono sieć — czekam na automatyczne wznowienie sesji…");
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (releaseWakeLock) void releaseWakeLock();
      if (bargeTimerRef.current) clearTimeout(bargeTimerRef.current);
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchEngine = (which: Engine) => {
    const applySwitch = () => {
      geminiKeyTriesRef.current = 0;
      geminiSyncRetryRef.current = false;
      if (which === "gemini") {
        nativeFailed.current = false;
        setUnfilteredLive(false);
        unfilteredRef.current = false;
      }
      // Ręczny wybór silnika w działającej rozmowie = preferencja na kolejne otwarcia (bez nadpisywania gemini na auto).
      if (stateRef.current !== "error" && stateRef.current !== "closed") {
        store.setSettings({ liveVoiceEngine: which });
      }
      setEngine(which);
      startEngine(which);
    };
    const label = which === "gemini" ? (geminiLiveLabel || "Gemini Live") : which === "jarvis-live" ? "JARVIS Live" : "JARVIS Loop";
    queueOrRunModelSwitch(label, applySwitch);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    liveClientRef.current?.setMuted(next);
    liveRef.current?.setMuted(next);
    loopRef.current?.setMuted(next);
  };

  const handlePrimaryVoiceButton = () => {
    if (engine === "jarvis-live") {
      if (state === "speaking" || state === "thinking") {
        liveClientRef.current?.sendBargeIn();
        flashBargeIn();
        return;
      }
      if (state === "error" || state === "closed" || state === "disconnected") {
        startEngine("jarvis-live");
        return;
      }
      toggleMute();
      return;
    }
    if (engine === "loop") {
      if (state === "speaking" || state === "thinking") {
        loopRef.current?.interrupt();
        flashBargeIn();
        return;
      }
      if (state === "error" || state === "closed") {
        startEngine("loop");
        return;
      }
      toggleMute();
      return;
    }
    if (state === "speaking") {
      if (isDesktop() && getOmniHudState().active) abortOmniPilot();
      liveRef.current?.interrupt();
      flashBargeIn();
      return;
    }
    if (state === "error" || state === "closed") {
      if (engine === "gemini" && hasUsableBrain()) {
        setEngine("loop");
        startEngine("loop");
      } else {
        startEngine(engine);
      }
    } else {
      toggleMute();
    }
  };

  const handleModeChange = (m: LiveMode) => {
    setLiveMode(m);
    modeRef.current = m;
    store.setSettings({ liveVoiceMode: m });
    liveClientRef.current?.setMode(m);
    const nextPrompt = currentLoopPrompt(personaRef.current, m, camOnRef.current);
    liveRef.current?.updateLiveDirective(nextPrompt);
    loopRef.current?.setSystemSuffix(nextPrompt);
  };

  const handlePersonaChange = (p: LivePersona) => {
    setPersona(p);
    personaRef.current = p;
    store.setSettings({ liveVoicePersona: p });
    liveClientRef.current?.setPersona(p);
    loopRef.current?.setPersona(p);
    const nextPrompt = currentLoopPrompt(p, modeRef.current, camOnRef.current);
    liveRef.current?.updateLiveDirective(nextPrompt);
    loopRef.current?.setSystemSuffix(nextPrompt);
    const meta = LIVE_PERSONA_LIST.find((x) => x.id === p);
    if (meta) toast(`${meta.badge} Tryb rozmowy: ${meta.label}`);
  };

  const handleToggleUnfilteredLive = () => {
    const next = !unfilteredLive;
    setUnfilteredLive(next);
    unfilteredRef.current = next;
    if (next) {
      const res = enableOneClickUnfilteredFreeMode();
      loopRef.current?.setSystemSuffix(currentLoopPrompt(personaRef.current, modeRef.current, camOnRef.current, true));
      if (engine === "gemini") {
        setEngine("loop");
        startEngine("loop");
      }
      toast(res.message);
    } else {
      store.setSettings({ unfilteredLocal: false });
      loopRef.current?.setSystemSuffix(currentLoopPrompt(personaRef.current, modeRef.current, camOnRef.current, false));
      if (engine === "loop" && primaryKey("gemini")) {
        setEngine("gemini");
        startEngine("gemini");
      }
      toast("🔒 Tryb standardowy przywrócony");
    }
  };

  const handlePacingChange = (p: LiveTurnPacing) => {
    setPacing(p);
    store.setSettings({ liveVoicePacing: p });
    const prof = LIVE_PACING_LIST.find((x) => x.id === p);
    if (prof) toast(`${prof.badge} Rytm pauz: ${prof.label} (${prof.hint})`);
  };

  const handleVoiceChange = (voice: "pl-PL-MarekNeural" | "pl-PL-ZofiaNeural") => {
    setColabVoice(voice);
    colabVoiceRef.current = voice;
    store.setSettings({ colabTtsVoice: voice });
    loopRef.current?.setVoiceOverride(voice);
    toast(`🎙 Głos Colab Neural PL: ${/zofia/i.test(voice) ? "Zofia (kobiecy)" : "Marek (męski)"}`);
  };

  const handleSpeedChange = (rate: number) => {
    setVoiceRate(rate);
    store.setSettings({ voiceRate: rate });
    toast(`⚡ Tempo głosu: ${rate.toFixed(2)}×`);
  };

  const handleToggleBargeIn = () => {
    const next = !handsFreeBargeIn;
    setHandsFreeBargeIn(next);
    bargeInRef.current = next;
    store.setSettings({ liveVoiceBargeIn: next });
    loopRef.current?.setHandsFreeBargeIn(next);
    toast(next ? "🎙 Przerywanie głosem (Hands-Free Barge-In) włączone" : "✋ Przerywanie tylko przyciskiem");
  };

  const handleToggleEarcons = () => {
    const next = !earcons;
    setEarcons(next);
    earconsRef.current = next;
    store.setSettings({ liveVoiceEarcons: next });
    loopRef.current?.setEarcons(next);
    if (next) playLiveCue("listening", true);
  };

  const handleQuickConnectColab = async () => {
    if (colabActionBusy) return;
    setColabActionBusy(true);
    try {
      const res = await connectColabFromClipboard();
      if (res.ok) {
        toast(`🚀 ${res.message}`);
        if (engine !== "loop" && engine !== "jarvis-live") {
          setEngine("loop");
          startEngine("loop");
        } else if (engine === "loop") {
          startEngine("loop");
        }
      } else {
        toast(`⚠ ${res.message}`);
      }
    } finally {
      setColabActionBusy(false);
    }
  };

  const handleQuickSend = (text: string, opts?: { withCameraFrame?: boolean }) => {
    const txt = text.trim();
    if (!txt) return;
    if (engine === "jarvis-live" && liveClientRef.current) {
      liveClientRef.current.sendTextTurn(txt);
    } else if (engine === "loop" && loopRef.current) {
      const image = opts?.withCameraFrame ? captureLoopCameraFrame() || undefined : undefined;
      loopRef.current.say(txt, image ? { image } : undefined);
    } else if (engine === "gemini" && liveRef.current && reachedLive.current && !opts?.withCameraFrame) {
      setCaption(`🗣 ${txt}`);
      setTranscript((prev) => [
        ...prev.slice(-39),
        { id: `gl_u_${Date.now()}`, role: "user", text: txt, at: Date.now() },
      ]);
      liveRef.current.sendText(txt);
    } else if (engine === "gemini") {
      setEngine("loop");
      startEngine("loop");
      setTimeout(() => loopRef.current?.say(txt), 120);
    }
  };

  const handleHybridSend = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = hybridInput.trim();
    if (!txt) return;
    setHybridInput("");
    handleQuickSend(txt);
  };

  const close = () => {
    syncNewTurnsToChat(false);
    stopAll();
    releaseVoice("live");
    onClose();
  };

  const minimizeToDock = () => {
    syncNewTurnsToChat(true);
    if (onMinimize) onMinimize();
  };

  useEscape(onMinimize ? minimizeToDock : close, !minimized);
  const dialogTrap = useModalFocusTrap(!minimized);

  // Publikuj stan silnika i wyciszenia do globalnego ConversationSessionManager
  useEffect(() => {
    publishLiveState({
      active: true,
      phase: paused ? "paused" : mapEngineStateToPhase(state),
      muted,
      paused,
      engine,
      modelLabel:
        engine === "jarvis-live"
          ? diagnostics?.model || "JARVIS Live"
          : engine === "gemini"
            ? geminiLiveLabel || "Gemini Live"
            : loopMetrics?.model || "Pętla AI",
      detail,
      lastError: state === "error" ? detail || "Błąd połączenia Live" : "",
    });
  }, [state, paused, muted, engine, detail, geminiLiveLabel, diagnostics?.model, loopMetrics?.model]);

  // Synchronizuj tury głosowe do wspólnego czatu w czasie rzeczywistym na każdej granicy tury
  useEffect(() => {
    if ((state === "listening" || state === "barge_in") && syncChatRef.current && transcript.length > 0) {
      syncNewTurnsToChat(true);
    }
  }, [state, transcript.length, syncNewTurnsToChat]);

  // Przekazuj kontekst z czatu tekstowego do aktywnego silnika Live (wspólny mózg tekst <-> głos)
  const lastTextCtxSigRef = useRef("");
  useEffect(() => {
    if (!Array.isArray(recentMessages) || !recentMessages.length) return;
    const textTurns = recentMessages
      .filter((m) => m.channel !== "voice" && m.text && m.text.trim())
      .slice(-6);
    if (!textTurns.length) return;
    const sig = textTurns.map((m) => `${m.role}:${m.text.slice(0, 60)}`).join("|");
    if (sig === lastTextCtxSigRef.current) return;
    lastTextCtxSigRef.current = sig;
    const ctxBlock =
      "\n\nKontekst z czatu tekstowego (ta sama rozmowa):\n" +
      textTurns.map((m) => `${m.role === "user" ? "Ty" : "JARVIS"}: ${m.text.trim().slice(0, 300)}`).join("\n");
    const combined = `${currentLoopPrompt()}${ctxBlock}`;
    try { liveRef.current?.updateLiveDirective(combined); } catch { /* ignore */ }
    try { loopRef.current?.setSystemSuffix(combined); } catch { /* ignore */ }
  }, [recentMessages]);

  // Rejestracja kontrolera sesji w ConversationSessionManager
  const ctrlHandlersRef = useRef({
    setMuted: (next: boolean) => {
      setMuted(next);
      mutedRef.current = next;
      liveClientRef.current?.setMuted(next);
      liveRef.current?.setMuted(next);
      loopRef.current?.setMuted(next);
    },
    interrupt: () => {
      if (engineRef.current === "jarvis-live") {
        liveClientRef.current?.sendBargeIn();
        flashBargeIn();
      } else if (engineRef.current === "loop") {
        loopRef.current?.interrupt();
        flashBargeIn();
      } else {
        if (isDesktop() && getOmniHudState().active) abortOmniPilot();
        liveRef.current?.interrupt();
        flashBargeIn();
      }
    },
    pause: () => {
      setPaused(true);
      ctrlHandlersRef.current.interrupt();
      ctrlHandlersRef.current.setMuted(true);
    },
    resume: () => {
      setPaused(false);
      ctrlHandlersRef.current.setMuted(false);
    },
    end: () => {
      close();
    },
    sendText: (txt: string) => {
      handleQuickSend(txt);
      return true;
    },
  });
  ctrlHandlersRef.current = {
    setMuted: (next: boolean) => {
      setMuted(next);
      mutedRef.current = next;
      liveClientRef.current?.setMuted(next);
      liveRef.current?.setMuted(next);
      loopRef.current?.setMuted(next);
    },
    interrupt: () => {
      if (engineRef.current === "jarvis-live") {
        liveClientRef.current?.sendBargeIn();
        flashBargeIn();
      } else if (engineRef.current === "loop") {
        loopRef.current?.interrupt();
        flashBargeIn();
      } else {
        if (isDesktop() && getOmniHudState().active) abortOmniPilot();
        liveRef.current?.interrupt();
        flashBargeIn();
      }
    },
    pause: () => {
      setPaused(true);
      ctrlHandlersRef.current.interrupt();
      ctrlHandlersRef.current.setMuted(true);
    },
    resume: () => {
      setPaused(false);
      ctrlHandlersRef.current.setMuted(false);
    },
    end: () => {
      close();
    },
    sendText: (txt: string) => {
      handleQuickSend(txt);
      return true;
    },
  };

  useEffect(() => {
    return registerLiveController({
      setMuted: (n) => ctrlHandlersRef.current.setMuted(n),
      pause: () => ctrlHandlersRef.current.pause(),
      resume: () => ctrlHandlersRef.current.resume(),
      interrupt: () => ctrlHandlersRef.current.interrupt(),
      end: () => ctrlHandlersRef.current.end(),
      sendText: (t) => ctrlHandlersRef.current.sendText(t),
    });
  }, []);

  useEffect(() => {
    acquireVoice("live", stopAll);
    return () => releaseVoice("live");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const orbClass = bargePulse
    ? "barge"
    : state === "speaking"
      ? "speaking"
      : state === "listening"
        ? "listening"
        : "thinking";
  const failed = state === "error" || state === "closed";

  const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
  const activeBrain = describeActiveBrain(onlineNow, colabStatus);
  const topology = getLiveConversationTopology(engine);
  const activeEngineMeta = managedEngines.find((m) =>
    engine === "gemini"
      ? m.id === "gemini-live"
      : engine === "jarvis-live"
        ? m.id === "jarvis-live"
        : activeBrain.isColab
          ? m.id === "colab"
          : m.id === "modal",
  );
  const providerLabel = (() => {
    if (engine === "gemini") return "GEMINI LIVE";
    if (engine === "jarvis-live") return "JARVIS LIVE :3230";
    if (activeBrain.isColab) return activeBrain.providerBadge.toUpperCase();
    const r = resolveProvider();
    if (r) return PROVIDERS[r.provider].label.toUpperCase();
    if (store.settings.ollamaUrl?.trim()) return "OLLAMA";
    if (store.settings.webllmEnabled) return "WEBLLM";
    return "MODEL AI";
  })();

  const displayedModel =
    engine === "jarvis-live"
      ? shortModelLabel(diagnostics?.model || topology.brainModel)
      : engine === "gemini"
        ? geminiLiveLabel || topology.brainModel || "Gemini Live"
        : shortModelLabel(loopMetrics?.model || activeBrain.modelFull);

  const displayedLatency =
    state === "thinking" && thinkingElapsedMs > 0
      ? `${(thinkingElapsedMs / 1000).toFixed(1)} s…`
      : engine === "jarvis-live"
        ? diagnostics?.totalFirstAudioMs
          ? `TTFA ${diagnostics.totalFirstAudioMs} ms`
          : diagnostics?.ttftMs
            ? `TTFT ${diagnostics.ttftMs} ms`
            : "—"
        : engine === "gemini"
          ? geminiTtfaMs
            ? `TTFA ${geminiTtfaMs} ms`
            : "AUDIO LIVE"
          : loopMetrics?.ttfaMs
            ? `TTFA ${loopMetrics.ttfaMs} ms`
            : loopMetrics?.ttftMs
              ? `TTFT ${loopMetrics.ttftMs} ms`
              : colabStatus.latencyMs && activeBrain.isColab
                ? `ping ${colabStatus.latencyMs} ms`
                : "—";

  const liveFallbackProvider =
    engine === "loop" && loopMetrics?.fellBack && loopMetrics?.via
      ? PROVIDERS[loopMetrics.via as keyof typeof PROVIDERS]?.label || loopMetrics.via
      : null;

  const connLabel =
    engine === "jarvis-live"
      ? diagnostics?.connection === "reconnecting"
        ? "Łączę…"
        : failed
          ? "Offline"
          : "Full-Duplex"
      : engine === "gemini"
        ? geminiLiveLabel || "Gemini Live"
        : liveFallbackProvider
          ? `↪ Zapasowy: ${liveFallbackProvider}`
          : activeBrain.isColab
            ? colabStatus.state === "offline"
              ? "Colab offline"
              : colabStatus.state === "checking"
                ? "Colab…"
                : `Colab ${colabStatus.gpu ? colabStatus.gpu.replace(/NVIDIA\s*/i, "") : "GPU"}`
            : providerLabel;

  const connOk = !failed && !liveFallbackProvider && !(engine === "loop" && activeBrain.isColab && colabStatus.state === "offline");
  const gpuLabelText =
    colabStatus.gpu && (activeBrain.isColab || colabStatus.state === "online")
      ? `${colabStatus.gpu.replace(/NVIDIA\s*/i, "")}${colabStatus.vramGb ? ` · ${colabStatus.vramUsedGb ?? "?"}/${colabStatus.vramGb} GB VRAM` : ""}`
      : activeEngineMeta?.gpu
        ? `${activeEngineMeta.gpu}${activeEngineMeta.vramTotalGb ? ` · ${activeEngineMeta.vramUsedGb ?? "?"}/${activeEngineMeta.vramTotalGb} GB` : ""}`
        : modalStatus.activeModel && isModalServerlessUrl(store.settings.modalUrl)
          ? `Modal GPU (${shortModelLabel(modalStatus.activeModel)})`
          : "CPU / Chmura";
  const ttftDisplay =
    engine === "jarvis-live"
      ? diagnostics?.ttftMs != null
        ? `${diagnostics.ttftMs} ms`
        : "—"
      : loopMetrics?.ttftMs != null
        ? `${loopMetrics.ttftMs} ms`
        : "—";
  const ttfaDisplay =
    engine === "jarvis-live"
      ? diagnostics?.totalFirstAudioMs != null
        ? `${diagnostics.totalFirstAudioMs} ms`
        : "—"
      : engine === "gemini"
        ? geminiTtfaMs != null
          ? `${geminiTtfaMs} ms`
          : "<1 s Live"
        : loopMetrics?.ttfaMs != null
          ? `${loopMetrics.ttfaMs} ms`
          : "—";
  const colabBalanceText =
    colabSummary.balanceSource === "unknown" && colabSummary.remainingPoolCu == null
      ? "Brak danych"
      : `${colabSummary.remainingPoolCu != null ? colabSummary.remainingPoolCu.toFixed(1) : "—"} CU (${
          colabSummary.balanceSource === "cli_real" ? "CLI" : colabSummary.balanceSource === "manual" ? "Ręczne" : "Estymacja"
        }${colabSummary.activeGpuHoursLeft != null ? ` · ~${colabSummary.activeGpuHoursLeft.toFixed(1)} h` : ""})`;
  const readyEnginesCount = managedEngines.filter((m) => m.status === "READY" || m.status === "BUSY").length;

  const sparks = LIVE_CONVERSATION_SPARKS[persona] || LIVE_CONVERSATION_SPARKS.natural;
  const activePersonaMeta = LIVE_PERSONA_LIST.find((p) => p.id === persona) || LIVE_PERSONA_LIST[0];
  const lastAssistantItem = [...transcript].reverse().find((t) => t.role === "assistant" && t.text.trim());
  const followUps = lastAssistantItem && state === "listening" ? suggestLiveFollowUps(lastAssistantItem.text, persona) : [];
  const unsyncedTurnsCount = Math.max(
    0,
    transcript.filter((t) => (t.role === "user" || t.role === "assistant") && t.text.trim()).length - syncedCountRef.current,
  );

  return (
    <div
      className="sheet live"
      aria-hidden={minimized || undefined}
      style={minimized ? { display: "none" } : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        {...dialogTrap}
        className="live-inner live-studio live-studio-v2"
        role="dialog"
        aria-modal="true"
        aria-label="Rozmowa na żywo"
      >
        {/* Górny, ultraczysty pasek HUD (status + 1-klik przełącznik Gemini Live / Modal / Colab GPU + Studio) */}
        <div className="live-hud-top">
          <div className="live-hud-left" style={{ flexWrap: "wrap", gap: 5 }}>
            <span className={`live-badge ${connOk ? "ok" : "warn"}`}>● {connLabel}</span>
            <button
              type="button"
              className={`live-badge clickable ${engine === "gemini" && !failed ? "ok" : ""}`}
              title="Rozmowa na żywo Gemini Native Audio (mowa↔mowa <1 s)"
              onClick={() => {
                if (primaryKey("gemini")) {
                  queueOrRunModelSwitch(geminiLiveLabel || "Gemini Live", () => {
                    switchEngine("gemini");
                    toast(`🎙 Rozmowa na żywo: ${geminiLiveLabel}`);
                  });
                } else if (hasColabApiCredentials()) {
                  toast("🔑 Pobieram klucz Gemini Live z połączonego konta Google…");
                  setEngine("gemini");
                  startEngine("gemini");
                } else {
                  setShowModelPicker(true);
                  setShowStudioDrawer(false);
                  toast("🔑 Połącz konto Google poniżej lub wklej klucz Gemini, aby włączyć Gemini Live.");
                }
              }}
            >
              🎙 {engine === "gemini" ? geminiLiveLabel : "Gemini Live"}
            </button>
            <button
              type="button"
              className={`live-badge clickable ${engine === "loop" && isModalServerlessUrl(store.settings.modalUrl) && !liveFallbackProvider ? "ok" : ""}`}
              title="Włącz lub wybudź Modal 72B (+ Polski głos)"
              onClick={() => {
                setLoopMetrics(null);
                if (hasConfiguredModalServerless(store.settings)) {
                  const modalModel = modalStatus.activeModel || "Qwen/Qwen2.5-72B-Instruct-AWQ";
                  queueOrRunModelSwitch(`Modal ${shortModelLabel(modalModel)}`, () => {
                    activateModalServerlessForLive();
                    setEngine("loop");
                    startEngine("loop");
                    toast(`⚡ Rozmowa na żywo: Modal 72B (${shortModelLabel(modalModel)})`);
                  });
                } else {
                  setPickerGpuTab("modal");
                  setShowModelPicker(true);
                  setShowStudioDrawer(false);
                  toast("⚡ Wklej klucz Modal poniżej i kliknij Włącz Modal 72B (1 klik).");
                }
              }}
            >
              {modalStatus.state === "waking" ? `⏳ Modal ${modalStatus.pct || 20}%` : "⚡ Modal 72B"}
            </button>
            {(isColabConfigured() || hasColabApiCredentials()) && (
              <button
                type="button"
                className={`live-badge clickable ${engine === "loop" && activeBrain.isColab && !liveFallbackProvider ? "ok" : ""}`}
                title="Przełącz Rozmowę na żywo bezpośrednio na Twój Google Colab GPU (lub uruchom go w tle)"
                onClick={() => {
                  setLoopMetrics(null);
                  if (isColabConfigured()) {
                    const colabModel = colabStatus.model || store.settings.model || "dphn/Dolphin-Mistral-24B-Venice-Edition";
                    queueOrRunModelSwitch(`Colab ${shortModelLabel(colabModel)}`, () => {
                      store.setSettings({ provider: "modal", model: colabModel, freeMode: false });
                      setEngine("loop");
                      startEngine("loop");
                      if (colabStatus.state === "offline" && hasColabApiCredentials()) {
                        toast("🚀 Wybudzam Google Colab GPU w tle…");
                        void startAndConnectColabAuto();
                      } else {
                        toast(`🚀 Rozmowa na żywo: Google Colab GPU (${shortModelLabel(colabModel)})`);
                      }
                    });
                  } else if (hasColabApiCredentials()) {
                    toast("🚀 Uruchamiam Google Colab GPU w tle — przełączę głos automatycznie!");
                    void startAndConnectColabAuto();
                  } else {
                    setPickerGpuTab("colab");
                    setShowModelPicker(true);
                  }
                }}
              >
                🚀 Colab
              </button>
            )}
            <span className="live-badge" title="Czas do pierwszego dźwięku (TTFA) / tokenu (TTFT)">
              ⏱ {displayedLatency}
            </span>
          </div>
          <div className="live-hud-right">
            {onMinimize && (
              <button
                type="button"
                className="live-badge clickable"
                onClick={minimizeToDock}
                title="Zwiń do kompaktowego Live Docka — rozmowa działa dalej w tle"
              >
                ⤓ Do docka
              </button>
            )}
            <button
              type="button"
              className={`live-badge clickable ${liveAvatar === "living" ? "ok" : ""}`}
              onClick={() => {
                const next = liveAvatar === "living" ? "hologram" : liveAvatar === "hologram" ? "orb" : "living";
                setLiveAvatar(next);
                try {
                  localStorage.setItem("jarvis.avatar.mode", next);
                } catch {
                  /* ignore */
                }
              }}
              aria-pressed={liveAvatar === "living"}
              title="Przełącz awatar rozmowy: Postać HD AETHER, Hologram 3D albo Kula Orb"
            >
              {liveAvatar === "living" ? "✨ Postać HD" : liveAvatar === "hologram" ? "👤 Hologram 3D" : "◉ Orb"}
            </button>
            <button
              type="button"
              className="live-badge clickable"
              title="Przełącz model na żywo (Modal 72B / Colab GPU / chmura / lokalny)"
              onClick={() => {
                const next = !showModelPicker;
                setShowModelPicker(next);
                if (next) setShowStudioDrawer(false);
                if (next && (activeBrain.isColab || isColabConfigured())) {
                  void fetchColabModelCatalog(4500).then(setColabModels);
                }
              }}
            >
              🧠 {modelSwitchBusy ? `⏳ ${modelSwitchBusy}…` : displayedModel}
              {(diagnostics?.fellBack || loopMetrics?.fellBack) ? " (zapas)" : ""} ▾
            </button>
            <button
              type="button"
              className={`live-badge clickable ${showStudioDrawer ? "ok" : ""}`}
              onClick={() => {
                const next = !showStudioDrawer;
                setShowStudioDrawer(next);
                if (next) setShowModelPicker(false);
              }}
              aria-expanded={showStudioDrawer}
              title="Ustawienia Studia Live: głos Marek/Zofia, tempo, rytm pauz, barge-in, pamięć"
            >
              🎛 Studio
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={onClose}
              aria-label="Zamknij rozmowę na żywo"
              title="Zakończ i zamknij rozmowę na żywo (Esc)"
              style={{ borderColor: "rgba(248,113,113,0.45)", color: "#fecaca" }}
            >
              ✕ Zamknij
            </button>
          </div>
        </div>

        {/* LIVE COMMAND CENTER — pełna separacja Audio / Mózg AI / STT / TTS + 9 szybkich akcji */}
        <section
          className="live-command-center"
          role="region"
          aria-label="Live Command Center"
          style={{
            margin: "6px 0",
            padding: "8px 10px",
            borderRadius: 12,
            border: "1px solid rgba(56,189,248,0.22)",
            background: "rgba(15,23,42,0.58)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px", alignItems: "center", justifyContent: "space-between" }}>
            <span><strong>Audio:</strong> {topology.audioEngineLabel} ({topology.liveEngineMode})</span>
            <span><strong>Mózg AI:</strong> {topology.brainLabel} · {shortModelLabel(topology.brainModel)}</span>
            <span><strong>STT:</strong> {topology.sttEngineId} · {topology.sttModel}</span>
            <span><strong>TTS:</strong> {topology.ttsEngineId} · {topology.ttsModel}</span>
            <span><strong>GPU/VRAM:</strong> {gpuLabelText}</span>
            <span><strong>Prędkość:</strong> {colabStatus.tokensPerSec ? `${colabStatus.tokensPerSec.toFixed(1)} tok/s` : activeEngineMeta?.latencyMs != null ? `RTT ${activeEngineMeta.latencyMs} ms` : "—"}</span>
            <span><strong>TTFT / TTFA:</strong> {ttftDisplay} / {ttfaDisplay}</span>
            <span><strong>Mikrofon:</strong> {muted ? "Wyciszony" : (state === "listening" || state === "speaking") ? "Aktywny" : state === "error" ? "Brak dostępu / błąd" : "Gotowość…"}</span>
            <span><strong>Rozmowa:</strong> {supervisor.mode === "PAUSED" ? "PAUZA" : supervisor.mode === "STOPPED" ? "STOP" : state}</span>
            <span><strong>Połączenie:</strong> {connLabel} ({readyEnginesCount}/{managedEngines.length} silników)</span>
            <span><strong>Saldo Colab:</strong> {colabBalanceText}</span>
          </div>

          {pendingModelSwitchLabel && (
            <div
              role="status"
              style={{
                padding: "4px 8px",
                borderRadius: 8,
                background: "rgba(250,204,21,0.16)",
                border: "1px solid rgba(250,204,21,0.35)",
                color: "#fde68a",
              }}
            >
              ⏳ Kolejka przełączenia na granicy tury: <strong>{pendingModelSwitchLabel}</strong> (uruchomi się po zakończeniu odpowiedzi)
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            <button
              type="button"
              className="live-badge clickable"
              onClick={() => {
                void startManagedEngine("jarvis-live");
                switchEngine("jarvis-live");
              }}
            >
              URUCHOM JARVIS LIVE
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={() => {
                stopAll();
                setState("closed");
                setDetail("Zatrzymano sesję Live");
                toast("⏹ Zatrzymano sesję Live");
              }}
            >
              ZATRZYMAJ
            </button>
            <button
              type="button"
              className={`live-badge clickable ${supervisor.mode === "PAUSED" ? "warn" : ""}`}
              onClick={() => {
                pauseAutonomousSupervisor("Pauza z Live Command Center");
                if (isDesktop()) abortOmniPilot();
                if (!muted) toggleMute();
                loopRef.current?.interrupt();
                liveRef.current?.interrupt();
                liveClientRef.current?.sendBargeIn();
                toast("⏸ Pauza autonomii i mikrofonu");
              }}
            >
              PAUZA
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={() => {
                resumeAutonomousSupervisor();
                if (muted) toggleMute();
                if (state === "closed" || state === "disconnected") startEngine(engine);
                toast("▶ Wznowiono rozmowę i autonomię");
              }}
            >
              WZNÓW
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={() => {
                setShowModelPicker((v) => !v);
                setShowStudioDrawer(false);
                if (activeBrain.isColab || isColabConfigured()) {
                  void fetchColabModelCatalog(4500).then(setColabModels);
                }
              }}
            >
              ZMIEŃ MODEL
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={() => {
                setPickerGpuTab((prev) => (prev === "colab" ? "modal" : "colab"));
                setShowModelPicker(true);
                setShowStudioDrawer(false);
              }}
            >
              ZMIEŃ GPU
            </button>
            <button
              type="button"
              className="live-badge clickable"
              onClick={async () => {
                toast("🩺 Naprawiam połączenie…");
                await refreshAllEnginesStatus(3500);
                if (activeBrain.isColab || isColabConfigured()) {
                  const res = await repairColabConnectionOneClick();
                  toast(res.message);
                  if (res.ok && engine === "loop") startEngine("loop");
                } else {
                  startEngine(engine);
                }
              }}
            >
              NAPRAW POŁĄCZENIE
            </button>
            <button
              type="button"
              className={`live-badge clickable ${supervisor.smartCuSaver ? "ok" : ""}`}
              aria-pressed={supervisor.smartCuSaver}
              onClick={() => {
                const next = !supervisor.smartCuSaver;
                setSmartCuSaverEnabled(next);
                toast(next ? "🌱 Smart CU Saver włączony (proste pytania na darmowe silniki)" : "⚡ Smart CU Saver wyłączony");
              }}
            >
              OSZCZĘDZAJ CU {supervisor.smartCuSaver ? "(ON)" : "(OFF)"}
            </button>
            <button
              type="button"
              className="live-badge clickable warn"
              onClick={() => {
                stopAll();
                setState("closed");
                setDetail("Zatrzymano awaryjnie wszystkie silniki");
                void triggerGlobalEmergencyStop({
                  stopAllEngines: true,
                  reason: "STOP WSZYSTKICH SILNIKÓW z Live Command Center",
                });
                toast("🛑 Zatrzymano wszystkie silniki");
              }}
            >
              STOP WSZYSTKICH SILNIKÓW
            </button>
          </div>
        </section>

        {modalStatus.state === "waking" && (
          <div
            role="status"
            aria-live="polite"
            style={{
              width: "100%",
              maxWidth: 520,
              padding: "6px 10px",
              borderRadius: 10,
              background: "rgba(250, 204, 21, 0.12)",
              border: "1px solid rgba(250, 204, 21, 0.35)",
              fontSize: 11.5,
              color: "#fef08a",
              display: "grid",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>⚡ Modal 72B budzi się ({modalStatus.pct || 20}%) — za chwilę odpowie</span>
              <span style={{ opacity: 0.85 }}>{modalStatus.elapsedSec != null ? `${modalStatus.elapsedSec} s` : ""}</span>
            </div>
            <div style={{ width: "100%", height: 4, borderRadius: 99, background: "rgba(148,163,184,0.22)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${Math.max(12, Math.min(100, modalStatus.pct || 20))}%`,
                  height: "100%",
                  background: "linear-gradient(90deg, #38bdf8, #22c55e)",
                  transition: "width 0.4s ease",
                }}
              />
            </div>
          </div>
        )}

        {/* 4 szybkie style rozmowy + 1-klik 18+ bez filtra — zawsze pod kciukiem */}
        <div className="live-persona-strip" role="group" aria-label="Styl rozmowy na żywo">
          {LIVE_PERSONA_LIST.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`live-pill persona ${persona === p.id ? "active" : ""}`}
              onClick={() => handlePersonaChange(p.id)}
              title={p.tagline}
            >
              {p.badge} {p.label}
            </button>
          ))}
          <button
            type="button"
            className={`live-pill persona ${conversationStance === "execute_now" ? "active" : ""}`}
            style={{ minHeight: 38 }}
            onClick={() => {
              const next: "companion_debate" | "execute_now" =
                conversationStance === "execute_now" ? "companion_debate" : "execute_now";
              stanceRef.current = next;
              setConversationStance(next);
              liveClientRef.current?.setStance(next);
              loopRef.current?.setStance(next);
              const nextPrompt = currentLoopPrompt(personaRef.current, modeRef.current, camOnRef.current, unfilteredRef.current, next);
              liveRef.current?.updateLiveDirective(nextPrompt);
              loopRef.current?.setSystemSuffix(nextPrompt);
              toast(next === "execute_now" ? "⚡ Tryb: Tylko Działaj (zero dyskusji)" : "💬 Tryb: Swobodna rozmowa i dyskusja");
            }}
            aria-pressed={conversationStance === "execute_now"}
            data-testid="live-stance-toggle"
            title="Przełącz: Swobodna dyskusja (pamięć, pytania, luźne tematy) albo Tylko Działaj (natychmiastowe wykonanie bez dyskusji)"
          >
            {conversationStance === "execute_now" ? "⚡ Tylko Działaj" : "💬 Dyskusja"}
          </button>
          <button
            type="button"
            className={`live-pill persona ${unfilteredLive ? "active" : ""}`}
            style={{ minHeight: 38 }}
            onClick={handleToggleUnfilteredLive}
            aria-pressed={unfilteredLive}
            title="Przełącz tryb 18+ bez cenzury w rozmowie na żywo (priorytet Colab / OpenRouter Dolphin / Ollama)"
          >
            {unfilteredLive ? "🔓 18+" : "🔒 18+"}
          </button>
          <button
            type="button"
            className={`live-pill persona ${incognitoOn ? "active" : ""}`}
            style={{ minHeight: 38 }}
            onClick={() => {
              const next = !incognitoOn;
              setIncognitoActive(next);
              setIncognitoOn(next);
              liveClientRef.current?.setIncognito(next);
              if (next) setTranscript([]);
              toast(next ? "🕶 Tryb Incognito: ZERO pamięci i ZERO zapisu" : "💾 Incognito wyłączone — pamięć znów aktywna");
            }}
            aria-pressed={incognitoOn}
            data-testid="live-incognito-toggle"
            title="Tryb Incognito: rozmowa tylko w RAM, zero zapisu do historii, pamięci ani Dysku Google"
          >
            {incognitoOn ? "🕶 Incognito WŁ" : "🕶 Incognito"}
          </button>
          <button
            type="button"
            className={`live-pill persona ${oracleRoomMode ? "active" : ""}`}
            onClick={() => {
              setOracleRoomMode((v) => {
                const next = !v;
                if (!next) setOracleFork(null);
                toast(next ? "🧠 Podświadomość Sali WŁĄCZONA — analizuję hipotezy w tle" : "Podświadomość Sali wyłączona");
                return next;
              });
            }}
            aria-pressed={oracleRoomMode}
            data-testid="live-oracle-mode-btn"
            title="Podświadomość Sali (Oracle): słucha rozmowy w tle i automatycznie uruchamia 4 gałęzie Reality Fork + 1000 klientów"
          >
            🧠 Oracle
          </button>
          <button
            type="button"
            className="live-pill persona"
            onClick={() => {
              const latestUser = [...transcriptRef.current].reverse().find((t) => t.role === "user" && t.text.trim().length >= 8);
              const topic = latestUser?.text?.trim() || "Kurs AI dla małych firm po 299 zł";
              toast("🏛 Zwołuję Radę Nadzorczą (Marek vs Zofia)…");
              void runBoardroomDebate({ topic, useLiveAi: true }).then((sess) => {
                setOracleFork(sess.forkReport);
                void playBoardroomDebateAudio(sess).catch(() => {});
              });
            }}
            data-testid="live-boardroom-btn"
            title="Zwołaj dwugłosową Radę Nadzorczą (Marek Strateg vs Zofia Audytor)"
          >
            🏛 Rada
          </button>
          <button
            type="button"
            className={`live-pill persona ${getOwnerVoiceLockState().enabled ? "active" : ""}`}
            onClick={() => {
              const st = getOwnerVoiceLockState();
              toast(st.enabled ? `🔐 Zamek Szefa aktywny (${st.ownerName})` : "🔓 Tryb właściciela bez zamka głosowego");
            }}
            data-testid="live-voicelock-pill"
            title="Status Głosowego Zamka Szefa (Voiceprint Lock)"
          >
            {getOwnerVoiceLockState().enabled ? "🔐 Szef" : "🔓 Szef"}
          </button>
        </div>

        {/* Szuflada wyboru modelu (wysuwana 1 klikiem z HUD: 1-klik najlepszy model + Modal 72B + Colab + chmura) */}
        {showModelPicker && (
          <div className="live-drawer-panel" role="region" aria-label="Szybki wybór modelu w rozmowie na żywo">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <button
                type="button"
                className="btn primary"
                style={{ flex: "1 1 160px", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
                disabled={colabActionBusy}
                onClick={async () => {
                  setColabActionBusy(true);
                  toast("✨ Sprawdzam wszystkie modele i wybieram najlepszy działający…");
                  try {
                    const res = await selectBestWorkingBrainOneClick();
                    toast(res.summary);
                    if (res.ok) {
                      setLoopMetrics(null);
                      setShowModelPicker(false);
                      setEngine("loop");
                      startEngine("loop");
                    }
                  } finally {
                    setColabActionBusy(false);
                  }
                }}
              >
                {colabActionBusy ? "⏳ Sprawdzam…" : "✨ Ustaw najlepszy (1 klik)"}
              </button>
              <button
                type="button"
                className="btn"
                style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "7px 11px", fontSize: 12 }}
                disabled={colabActionBusy}
                onClick={async () => {
                  setColabActionBusy(true);
                  try {
                    const snap = await probeAllConfiguredModelsLive(4500, { deepCloudCheck: true });
                    const okCount = snap.items.filter((x) => x.state === "online" || x.state === "sleeping").length;
                    const errItems = snap.items.filter((x) => x.state === "error" || x.state === "offline");
                    toast(
                      errItems.length
                        ? `🩺 Działa: ${okCount}/${snap.items.length}. Problemy: ${errItems.map((e) => `${e.label} (${e.detail || e.state})`).join(", ")}`
                        : `🩺 Wszystkie modele gotowe (${okCount}/${snap.items.length})!`,
                    );
                  } finally {
                    setColabActionBusy(false);
                  }
                }}
              >
                🩺 Sprawdź stan
              </button>
            </div>

            {activeBrain.isColab && colabStatus.state === "online" && (
              <>
                <div className="brain-section-label">🚀 Przełącz model na żywo na Google Colab GPU</div>
                <div className="brain-model-chips">
                  {colabModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`brain-model-chip ${m.active ? "active" : ""}`}
                      disabled={!m.fits || Boolean(modelSwitchBusy)}
                      title={`${m.tagline} (~${m.estVramGb} GB VRAM)${m.fits ? "" : " — wymaga mocniejszego GPU"}`}
                      onClick={() => {
                        if (m.active || !m.fits) return;
                        setShowModelPicker(false);
                        queueOrRunModelSwitch(m.label, async () => {
                          setModelSwitchBusy(m.label);
                          toast(`⏳ Przełączam Colab GPU na ${m.label} (~30 s)…`);
                          const res = await switchColabModelLive(m.id);
                          setModelSwitchBusy("");
                          toast(res.message);
                          if (res.ok) {
                            void fetchColabModelCatalog(4500).then(setColabModels);
                          }
                        });
                      }}
                    >
                      {m.badge} {m.label}{m.uncensored ? " 🔓" : ""}{m.fits ? "" : " 🔒"}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="brain-section-label">🆓 Darmowe modele (0,00 PLN) · Wybierz 1 klikiem</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }} data-testid="live-free-models-picker">
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 38, padding: "6px 11px", fontSize: 12 }}
                data-testid="live-unfiltered-incognito-btn"
                onClick={() => {
                  const res = enableOneClickUnfilteredFreeMode({ withIncognito: true });
                  setUnfilteredLive(true);
                  unfilteredRef.current = true;
                  setIncognitoOn(true);
                  setTranscript([]);
                  liveClientRef.current?.setIncognito(true);
                  loopRef.current?.setSystemSuffix(currentLoopPrompt(personaRef.current, modeRef.current, camOnRef.current, true));
                  setShowModelPicker(false);
                  if (engine === "gemini") {
                    setEngine("loop");
                    startEngine("loop");
                  }
                  toast(res.message);
                }}
              >
                🔓 18+ + 🕶 Incognito (1 klik)
              </button>
              {listFreeModelPresets().map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  className={`brain-model-chip ${store.settings.provider === fp.provider && store.settings.model === fp.model ? "active" : ""}`}
                  style={{ minHeight: 38, padding: "5px 10px", opacity: fp.availableNow ? 1 : 0.72 }}
                  title={fp.notePl}
                  onClick={() => {
                    toast(applyQuickModelChoice({ provider: fp.provider, model: fp.model, label: fp.label }, { wakeGpu: false }));
                    if (fp.uncensored) {
                      setUnfilteredLive(true);
                      unfilteredRef.current = true;
                    }
                    setShowModelPicker(false);
                    if (engine === "gemini") {
                      setEngine("loop");
                      startEngine("loop");
                    }
                  }}
                >
                  {fp.badge} {fp.label}{fp.availableNow ? "" : " (dodaj)"}
                </button>
              ))}
            </div>

            <div className="brain-section-label">✨ Wybierz, kto odpowiada (1 klik)</div>
            <div className="brain-model-chips">
              {(Boolean(primaryKey("gemini")) || hasColabApiCredentials()) && (
                <button
                  type="button"
                  className={`brain-model-chip ${engine === "gemini" ? "active" : ""}`}
                  style={{ minHeight: 44, padding: "6px 11px" }}
                  onClick={() => {
                    setShowModelPicker(false);
                    queueOrRunModelSwitch(geminiLiveLabel || "Gemini Live", () => {
                      if (primaryKey("gemini")) {
                        switchEngine("gemini");
                        toast(`🎙 Aktywny silnik: ${geminiLiveLabel}`);
                      } else {
                        toast("🔑 Pobieram klucz Gemini Live z połączonego konta Google…");
                        setEngine("gemini");
                        startEngine("gemini");
                      }
                    });
                  }}
                >
                  {engine === "gemini" ? "✓ " : ""}🎙 Gemini Live (Native Audio · &lt;1 s)
                </button>
              )}
              {listReadyQuickModels().map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className={`brain-model-chip ${q.active ? "active" : ""}`}
                  style={{ minHeight: 44, padding: "6px 11px" }}
                  onClick={() => {
                    setShowModelPicker(false);
                    queueOrRunModelSwitch(q.label, () => {
                      toast(applyQuickModelChoice(q));
                      setLoopMetrics(null);
                      if (engine !== "loop" && engine !== "jarvis-live") {
                        setEngine("loop");
                        startEngine("loop");
                      }
                    });
                  }}
                >
                  {q.active ? "✓ " : ""}{q.badge} {q.label}
                </button>
              ))}
            </div>

            {/* Szybkie sterowanie Modal 72B lub Colab GPU bezpośrednio w rozmowie na żywo */}
            <div style={{ display: "flex", gap: 6, marginTop: 10, marginBottom: 6 }}>
              <button
                type="button"
                className={`brain-model-chip ${pickerGpuTab === "modal" ? "active" : ""}`}
                style={{ flex: 1, minHeight: 44, justifyContent: "center", fontSize: 12 }}
                onClick={() => setPickerGpuTab("modal")}
              >
                {pickerGpuTab === "modal" ? "✓ " : ""}⚡ Modal GPU (72B)
              </button>
              <button
                type="button"
                className={`brain-model-chip ${pickerGpuTab === "colab" ? "active" : ""}`}
                style={{ flex: 1, minHeight: 44, justifyContent: "center", fontSize: 12 }}
                onClick={() => setPickerGpuTab("colab")}
              >
                {pickerGpuTab === "colab" ? "✓ " : ""}🚀 Colab GPU
              </button>
            </div>
            {pickerGpuTab === "modal" ? (
              <ModalControlCard
                compact
                onConnected={() => {
                  if (engineRef.current === "gemini") return;
                  setLoopMetrics(null);
                  setShowModelPicker(false);
                  setEngine("loop");
                  startEngine("loop");
                }}
              />
            ) : (
              <ColabAutoControlCard
                compact
                onConnected={() => {
                  if (engineRef.current === "gemini") return;
                  setLoopMetrics(null);
                  setShowModelPicker(false);
                  setEngine("loop");
                  startEngine("loop");
                  void fetchColabModelCatalog(4500).then(setColabModels);
                }}
              />
            )}
          </div>
        )}

        {/* Szuflada Studia Live (wszystkie zaawansowane ustawienia bez zaśmiecania głównego ekranu!) */}
        {showStudioDrawer && (
          <div className="live-drawer-panel live-studio-drawer" role="region" aria-label="Panel ustawień Live Studio">
            <div className="live-studio-grid">
              <div>
                <div className="brain-section-label">🎯 Głębokość odpowiedzi</div>
                <div className="live-mode-pills">
                  {MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`live-pill ${liveMode === m ? "active" : ""}`}
                      onClick={() => handleModeChange(m)}
                    >
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="brain-section-label">⏱ Cierpliwość pauz (nie przerywaj w połowie myśli)</div>
                <div className="live-mode-pills">
                  {LIVE_PACING_LIST.map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      className={`live-pill ${pacing === pf.id ? "active" : ""}`}
                      onClick={() => handlePacingChange(pf.id)}
                      title={pf.hint}
                    >
                      {pf.badge} {pf.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="brain-section-label">🎙 Głos neuronowy PL & tempo</div>
                <div className="live-mode-pills">
                  <button
                    type="button"
                    className={`live-pill ${colabVoice === "pl-PL-MarekNeural" ? "active" : ""}`}
                    onClick={() => handleVoiceChange("pl-PL-MarekNeural")}
                  >
                    👨 Marek PL
                  </button>
                  <button
                    type="button"
                    className={`live-pill ${colabVoice === "pl-PL-ZofiaNeural" ? "active" : ""}`}
                    onClick={() => handleVoiceChange("pl-PL-ZofiaNeural")}
                  >
                    👩 Zofia PL
                  </button>
                  {SPEED_PRESETS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      className={`live-pill ${Math.abs(voiceRate - spd) < 0.04 ? "active" : ""}`}
                      onClick={() => handleSpeedChange(spd)}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="brain-section-label">⚙ Komfort i ciągłość rozmowy</div>
                <div className="live-mode-pills">
                  <button
                    type="button"
                    className={`live-pill ${handsFreeBargeIn ? "active" : ""}`}
                    onClick={handleToggleBargeIn}
                    title="Przerywaj JARVIS-owi samą mową bez dotykania ekranu"
                  >
                    {handsFreeBargeIn ? "🎙 Barge-In: Głos" : "✋ Barge-In: Przycisk"}
                  </button>
                  <button
                    type="button"
                    className={`live-pill ${earcons ? "active" : ""}`}
                    onClick={handleToggleEarcons}
                    title="Subtelne sygnały dźwiękowe startu nasłuchu i przerwania"
                  >
                    {earcons ? "🔔 Dźwięki: ON" : "🔕 Dźwięki: OFF"}
                  </button>
                  <button
                    type="button"
                    className={`live-pill ${syncChat ? "active" : ""}`}
                    onClick={() => {
                      const next = !syncChat;
                      setSyncChat(next);
                      syncChatRef.current = next;
                      store.setSettings({ liveVoiceSyncChat: next });
                    }}
                    title="Automatycznie zapisuj wypowiedzi z rozmowy na żywo w głównym czacie"
                  >
                    {syncChat ? "💾 Zapis do czatu: ON" : "💾 Zapis do czatu: OFF"}
                  </button>
                </div>
              </div>
            </div>

            <div className="live-secondary-controls" style={{ marginTop: 10 }}>
              {(!activeBrain.isColab || colabStatus.state === "offline") && (
                <button
                  type="button"
                  className="btn live-colab-btn"
                  disabled={colabActionBusy}
                  onClick={() => void handleQuickConnectColab()}
                >
                  {colabActionBusy ? "⏳ Łączę Colab…" : "🚀 Połącz Colab (1 klik)"}
                </button>
              )}
              {activeBrain.isColab && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void checkActiveColabHealth(5000).then((st) =>
                        toast(
                          st.state === "online"
                            ? `🟢 Colab GPU działa (${st.gpu || "GPU"} · ${st.latencyMs} ms)`
                            : `🔴 ${st.error || "Colab nie odpowiada"}`,
                        ),
                      )
                    }
                  >
                    🔄 Sprawdź Colab (saldo {colabBalanceCu ?? "nieznane"} CU)
                  </button>
                </>
              )}
              {!activeBrain.isColab && (
                <a
                  className="btn"
                  href={COLAB_NOTEBOOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                >
                  ↗ Otwórz Colab
                </a>
              )}
              {engine !== "jarvis-live" && (
                <button type="button" className="btn" onClick={() => switchEngine("jarvis-live")}>
                  ⚡ Live WS {liveServerAvailable ? "(online)" : "(:3230)"}
                </button>
              )}
              {engine !== "loop" && (
                <button type="button" className="btn" onClick={() => switchEngine("loop")}>
                  🎙 Tryb GPU / Model
                </button>
              )}
              {engine !== "gemini" && (Boolean(primaryKey("gemini")) || hasColabApiCredentials()) && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (primaryKey("gemini")) {
                      switchEngine("gemini");
                    } else {
                      toast("🔑 Pobieram klucz Gemini Live z połączonego konta Google…");
                      setEngine("gemini");
                      startEngine("gemini");
                    }
                  }}
                >
                  ⚡ Gemini Live
                </button>
              )}
              {engine === "jarvis-live" && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const next = !showMemory;
                    setShowMemory(next);
                    if (next) void refreshMemories();
                  }}
                >
                  🧠 Pamięć ({diagnostics?.memoriesCount ?? memories.length})
                </button>
              )}
            </div>
            <ColabAutoControlCard
              compact
              onConnected={() => {
                if (engineRef.current === "gemini") return;
                if (engine !== "loop" && engine !== "jarvis-live") {
                  setEngine("loop");
                  startEngine("loop");
                }
              }}
            />
            <ModalControlCard
              compact
              onConnected={() => {
                if (engineRef.current === "gemini") return;
                if (engine !== "loop" && engine !== "jarvis-live") {
                  setEngine("loop");
                  startEngine("loop");
                }
              }}
            />
          </div>
        )}

        {/* SCENA GŁÓWNA: Kinowy Orb / Hologram 3D + Podgląd Kamery PiP + 15-słupkowy Equalizer Live */}
        <div className="live-stage">
          <div className="brand" style={{ textAlign: "center", marginBottom: 4 }}>
            {brand()}
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              {activePersonaMeta.badge} {activePersonaMeta.label}
              {loopMetrics?.ttsEngine ? ` · 🔊 ${loopMetrics.ttsEngine}` : ""}
              {activeBrain.isColab && colabStatus.tokensPerSec ? ` · ⚡ ${colabStatus.tokensPerSec} tok/s` : ""}
            </div>
          </div>

          {/* Pasek Cinema-Duplex Stage HUD: aktywny rejestr dialogu i status epistemiczny */}
          <div className="slw-live-duplex-hud" role="status" aria-label="Status silnika Cinema-Duplex">
            <span className="slw-duplex-chip is-core">CINEMA-DUPLEX 2.0</span>
            <span className="slw-duplex-chip is-register">
              {dialogueRegister === "triage" ? "⚡ TRIAGE" : dialogueRegister === "late_night" ? "🌙 NOCNY" : "⚔ SPARRING"}
            </span>
            <span
              className="slw-duplex-chip is-epistemic"
              title={epistemicHud.detail || `Stan epistemiczny: ${epistemicHud.state}`}
            >
              <span
                aria-hidden="true"
                className={`jld-epistemic-dot is-${epistemicHud.color === "emerald" ? "emerald" : epistemicHud.color === "crimson" ? "crimson" : "amber"}`}
              />
              <span>
                {epistemicHud.state === "verified" ? "Dowód zweryfikowany" : epistemicHud.state === "falsified" ? "Hipoteza obalona" : "Hipoteza robocza"}
              </span>
            </span>
          </div>

          <div className="live-orb-stage">
            {liveAvatar === "living" ? (
              <div style={{ width: "min(94vw, 460px)", margin: "2px auto" }}>
                <AetherLivingAvatar
                  state={
                    state === "speaking"
                      ? "speaking"
                      : state === "listening"
                        ? "listening"
                        : state === "thinking"
                          ? "thinking"
                          : "idle"
                  }
                  speechText={caption || lastAssistantItem?.text || ""}
                  persona={persona}
                  label={
                    muted
                      ? "Mikrofon wyciszony"
                      : !hasUsableBrain() && state === "error"
                        ? "Gotowy do konfiguracji silnika"
                        : state === "thinking" && thinkingElapsedMs > 0
                          ? `Myślę… (${(thinkingElapsedMs / 1000).toFixed(1)} s)`
                          : LABEL[state] || state
                  }
                  onActivate={handlePrimaryVoiceButton}
                />
              </div>
            ) : liveAvatar === "hologram" ? (
              <div style={{ width: "min(92vw, 390px)", margin: "4px auto" }}>
                <Hologram
                  state={
                    state === "speaking"
                      ? "speaking"
                      : state === "listening"
                        ? "listening"
                        : state === "thinking"
                          ? "thinking"
                          : "idle"
                  }
                  label={
                    muted
                      ? "Mikrofon wyciszony"
                      : !hasUsableBrain() && state === "error"
                        ? "Gotowy do konfiguracji silnika"
                        : state === "thinking" && thinkingElapsedMs > 0
                          ? `Myślę… (${(thinkingElapsedMs / 1000).toFixed(1)} s)`
                          : LABEL[state] || state
                  }
                  onActivate={handlePrimaryVoiceButton}
                />
              </div>
            ) : (
              <div
                className="orb-wrap live-orb-wrap"
                style={{ transform: "scale(1.36)", margin: "12px 0", cursor: "pointer" }}
                onClick={handlePrimaryVoiceButton}
                title={state === "speaking" || state === "thinking" ? "Kliknij, aby przerwać" : "Kliknij, aby wyciszyć / wznowić"}
              >
                <div className={`orb ${orbClass}`}>
                  <div className="ring r1" />
                  <div className="ring r2" />
                  <div className="ring r3" />
                  <div className="core" ref={coreRef} />
                </div>
              </div>
            )}

            {/* Pływający podgląd kamery PiP (działa na Colab Vision + Cloud Vision!) */}
            {camOn && engine !== "gemini" && (
              <div className="live-cam-pip" aria-label="Podgląd kamery wizyjnej na żywo">
                <video ref={loopCamVideoRef} muted playsInline autoPlay className="live-cam-video" />
                <div className="live-cam-actions">
                  <button
                    type="button"
                    className="live-cam-btn"
                    title="Przełącz kamerę przód/tył"
                    onClick={() => void flipCamera()}
                  >
                    🔄
                  </button>
                  <button
                    type="button"
                    className="live-cam-btn"
                    title="Opisz od razu co widać w kamerze"
                    onClick={() => handleQuickSend("Spójrz przez kamerę i powiedz krótko, co widzisz.", { withCameraFrame: true })}
                  >
                    📸
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 15-słupkowy equalizer 60 fps reagujący w czasie rzeczywistym na głos */}
          <div className={`live-eq ${orbClass}`} aria-hidden="true">
            {EQ_BARS.map((_, i) => (
              <span
                key={i}
                className="live-eq-bar"
                ref={(el) => {
                  eqBarsRef.current[i] = el;
                }}
              />
            ))}
          </div>

          {liveAvatar === "orb" && (
            <div className="orb-status" style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }} aria-live="polite">
              {muted
                ? "🔇 Mikrofon wyciszony"
                : !hasUsableBrain() && state === "error"
                  ? "Gotowy do konfiguracji — wybierz silnik rozmowy"
                  : state === "thinking" && thinkingElapsedMs > 0
                    ? `Myślę… (${(thinkingElapsedMs / 1000).toFixed(1)} s)`
                    : LABEL[state] || state}
            </div>
          )}

          {state === "speaking" && handsFreeBargeIn && !muted && engine === "loop" && (
            <div className="live-barge-hint">🎙 Mów w dowolnej chwili — przerwę natychmiast</div>
          )}

          {caption && (
            <p className="live-subtitle-karaoke" aria-live="polite">
              {caption}
            </p>
          )}

          {/* Szybkie akcje przyjaciela, samorozwoju i pełnej autonomii */}
          <div className="sn-companion-bar" role="group" aria-label="Szybkie akcje przyjaciela JARVIS">
            <button
              type="button"
              className="sn-companion-pill"
              onClick={() => handleQuickSend("Opowiedz mi krótką, fascynującą ciekawostkę z kosmosu, mózgu albo elektroniki i zapytaj o moje zdanie.")}
            >
              🌌 Ciekawostka
            </button>
            <button
              type="button"
              className="sn-companion-pill"
              onClick={() => handleQuickSend("Rzuć mi krótką zagadkę logiczną bez podawania rozwiązania od razu.")}
            >
              🧩 Zagadka
            </button>
            <button
              type="button"
              className="sn-companion-pill"
              onClick={() => handleQuickSend("Chcę dodać Ci nową funkcję albo skill. Zapytaj mnie, co dokładnie ma robić.")}
            >
              🛠 Dodaj funkcję
            </button>
            <button
              type="button"
              className="sn-companion-pill"
              onClick={() => handleQuickSend("Dokończ myśl, którą przerwałem.")}
            >
              ↩ Dokończ myśl
            </button>
            <button
              type="button"
              className="sn-companion-pill"
              onClick={() => {
                const res = unlockFullOwnerAutonomy();
                toast(`🔓 Pełna autonomia właściciela (${res.autonomyProfile}) włączona!`);
              }}
            >
              🔓 Pełna autonomia
            </button>
          </div>
        </div>

        {/* Spokojny kreator startowy (gdy brak klucza/silnika) albo 1-klik auto-naprawa przy usterce połączenia */}
        {detail && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, maxWidth: 520, margin: "4px auto 0" }}>
            <p
              className="muted"
              style={{
                textAlign: "center",
                margin: 0,
                fontSize: 12.5,
                color: state === "error" && hasUsableBrain() ? "var(--danger, #ff6b6b)" : undefined,
              }}
            >
              {detail}
            </p>
            {(() => {
              const unconfigured = !hasUsableBrain() && state === "error";
              if (unconfigured) {
                return (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "8px 14px", fontSize: 12, minHeight: 44 }}
                      disabled={colabActionBusy}
                      onClick={async () => {
                        if (hasColabApiCredentials()) {
                          setColabActionBusy(true);
                          toast("🚀 Uruchamiam i łączę Google Colab GPU z wnętrza JARVIS-a…");
                          try {
                            const out = await startAndConnectColabAuto();
                            toast(out.message);
                            if (out.ok) {
                              setEngine("loop");
                              startEngine("loop");
                            }
                          } finally {
                            setColabActionBusy(false);
                          }
                        } else {
                          const clip = await connectColabFromClipboard();
                          if (clip.ok) {
                            toast(`🚀 ${clip.message}`);
                            setEngine("loop");
                            startEngine("loop");
                          } else {
                            setShowStudioDrawer(true);
                            toast("Otwarto panel Studio — zaloguj Google Colab 1 klikiem lub wklej URL tunelu.");
                          }
                        }
                      }}
                    >
                      🚀 Uruchom / Połącz Colab GPU
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ width: "auto", marginTop: 0, padding: "8px 14px", fontSize: 12, minHeight: 44 }}
                      onClick={async () => {
                        toast("✨ Szukam lokalnej Ollamy i dostępnych silników…");
                        const res = await runAutonomousZeroFrictionSetup();
                        toast(res.summary);
                        startEngine("loop");
                      }}
                    >
                      ✨ Wykryj lokalną Ollamę
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ width: "auto", marginTop: 0, padding: "8px 14px", fontSize: 12, minHeight: 44 }}
                      onClick={async () => {
                        store.setSettings({ localStt: true });
                        const res = await runAutonomousZeroFrictionSetup({ allowWebllmFallback: true });
                        toast(res.summary);
                        setEngine("loop");
                        startEngine("loop");
                      }}
                    >
                      📱 Start w urządzeniu (0 zł)
                    </button>
                    {onOpenSettings && (
                      <button
                        type="button"
                        className="btn"
                        style={{ width: "auto", marginTop: 0, padding: "8px 14px", fontSize: 12, minHeight: 44 }}
                        onClick={() => {
                          close();
                          onOpenSettings();
                        }}
                      >
                        ⚙ Dodaj klucz API
                      </button>
                    )}
                  </div>
                );
              }

              const needsStt = /rozpoznawani|whisper|stt/i.test(detail) && !store.settings.localStt;
              const needsMic = /mikrofon|uprawnieni|not-allowed|odmow/i.test(detail);
              const needsColab = /colab|trycloudflare|wygas/i.test(detail);
              const needsBrain = state === "error" || /brak.*(?:m[oó]zg|klucz|model)|nie odpowiada/i.test(detail);
              if (!needsStt && !needsMic && !needsColab && !needsBrain) return null;
              return (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                  {needsStt && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12, minHeight: 44 }}
                      onClick={() => {
                        store.setSettings({ localStt: true });
                        toast("🎙 Włączono darmowy Whisper w urządzeniu — wznawiam nasłuch…");
                        startEngine(engine);
                      }}
                    >
                      🎙 Włącz darmowy Whisper (0 zł) i wznów
                    </button>
                  )}
                  {needsMic && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12, minHeight: 44 }}
                      onClick={async () => {
                        const ok = await ensureMicPermission();
                        if (ok) {
                          toast("🎙 Mikrofon odblokowany — wznawiam…");
                          startEngine(engine);
                        } else {
                          toast("⚠ Zezwól na mikrofon w ustawieniach przeglądarki lub Androida.");
                        }
                      }}
                    >
                      🔓 Odblokuj mikrofon i wznów
                    </button>
                  )}
                  {needsColab && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12, minHeight: 44 }}
                      onClick={() => void handleQuickConnectColab()}
                    >
                      🚀 Połącz Colab (1 klik)
                    </button>
                  )}
                  {needsBrain && (
                    <>
                      <button
                        type="button"
                        className="btn primary"
                        style={{ width: "auto", marginTop: 0, padding: "8px 13px", fontSize: 12, minHeight: 44 }}
                        disabled={colabActionBusy}
                        onClick={async () => {
                          setColabActionBusy(true);
                          toast("✨ Sprawdzam działające modele i wznawiam rozmowę…");
                          try {
                            const res = await selectBestWorkingBrainOneClick();
                            toast(res.summary);
                            setEngine("loop");
                            startEngine("loop");
                          } finally {
                            setColabActionBusy(false);
                          }
                        }}
                      >
                        {colabActionBusy ? "⏳ Naprawiam…" : "✨ Napraw i wznów (1 klik)"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ width: "auto", marginTop: 0, padding: "8px 13px", fontSize: 12, minHeight: 44 }}
                        onClick={() => {
                          if (hasConfiguredModalServerless(store.settings)) {
                            const res = activateModalServerlessForLive();
                            setEngine("loop");
                            startEngine("loop");
                            toast(`⚡ Rozmowa na żywo: Modal 72B (${shortModelLabel(res.model)})`);
                            return;
                          }
                          setPickerGpuTab("modal");
                          setShowModelPicker(true);
                          setShowStudioDrawer(false);
                        }}
                      >
                        ⚡ Włącz Modal 72B
                      </button>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Pasek Dual-Brain: GEMINI LIVE (Cortex A — głos) + QWEN CORTEX (Cortex B — delegacja i kod) */}
        {(() => {
          const activeDelegatedTask = dualCortex.activeTasks.find(
            (t) =>
              t.state === "PLANNING" ||
              t.state === "VALIDATING" ||
              t.state === "READY" ||
              t.state === "RUNNING" ||
              t.state === "VERIFYING" ||
              t.state === "WAITING_FOR_USER",
          );
          const budgetEval = evaluateBudgetThresholds({ now: costSummary.updatedAt || undefined });
          const geminiRateLimits = costSummary.totals.geminiRateLimitEvents ?? 0;
          const geminiPaidSpent = costSummary.totals.geminiApiSpentUsd ?? 0;
          const cacheLabelMap: Record<string, string> = {
            drive_staged_local: "Drive → NVMe OK",
            hf_direct: "HF Direct",
            not_staged: "Cache niegotowy",
            unknown: "Cache niesprawdzony",
          };
          const handleSwitchQwenProfile = (targetProfile: "NORMAL" | "DEEP") => {
            if (gpuSwitchingBusy) return;
            queueOrRunModelSwitch(`Qwen ${targetProfile}`, async () => {
              setGpuSwitchingBusy(true);
              try {
                const out = await orchestrateGpuProfileSwitch(
                  targetProfile,
                  {
                    getCurrentRuntime: () => ({
                      gpuClass: dualCortex.qwenCortex.gpuClass,
                      vramGb: dualCortex.qwenCortex.vramGb,
                      modelId: dualCortex.qwenCortex.modelId,
                      supportsHotSwap: isColabConfigured(),
                      supportsProgrammaticGpuSwitch: false,
                    }),
                    checkCostGate: () => evaluateDelegationCostAllowance("colab"),
                    hotSwapSameGpu: isColabConfigured() ? (modelId) => switchColabModelLive(modelId) : undefined,
                    onNotifyUser: (msg) => toast(msg),
                  },
                );
                toast(out.message);
              } finally {
                setGpuSwitchingBusy(false);
              }
            });
          };
          return (
            <div
              className="live-dual-cortex-strip"
              role="region"
              aria-label="Dual-Brain Status Strip"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                margin: "8px auto",
                maxWidth: 680,
                padding: "8px 10px",
                borderRadius: 12,
                background: "rgba(18, 24, 38, 0.72)",
                border: "1px solid rgba(148, 163, 184, 0.24)",
                fontSize: 12,
              }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <span className={`live-badge ${dualCortex.voiceBrain.state === "rate_limited" ? "warn" : "ok"}`}>
                    🎙 GEMINI LIVE · {dualCortex.voiceBrain.state.toUpperCase()}
                  </span>
                  <span
                    className={`live-badge ${
                      dualCortex.qwenCortex.connectionState === "CONNECTED"
                        ? "ok"
                        : dualCortex.qwenCortex.connectionState === "BUDGET_BLOCKED"
                          ? "warn"
                          : ""
                    }`}
                  >
                    🧠 QWEN CORTEX · {dualCortex.qwenCortex.activeProfile} ({dualCortex.qwenCortex.gpuClass === "UNSUPPORTED_GPU" ? "GPU lokalne <21 GB" : dualCortex.qwenCortex.gpuClass}) ·{" "}
                    {dualCortex.qwenCortex.connectionState === "OFFLINE" ? "Wyłączony" : dualCortex.qwenCortex.connectionState}
                  </span>
                  <span className="muted" style={{ fontSize: 11 }}>
                    {cacheLabelMap[dualCortex.qwenCortex.cacheSource] || dualCortex.qwenCortex.cacheSource} ·{" "}
                    {dualCortex.qwenCortex.hardwareVerificationStatus === "UNVERIFIED_NEEDS_LIVE_GPU" ? "Wymaga testu GPU" : dualCortex.qwenCortex.hardwareVerificationStatus}
                  </span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button
                    type="button"
                    className={`live-badge clickable ${dualCortex.qwenCortex.activeProfile === "NORMAL" ? "ok" : ""}`}
                    style={{ minHeight: 44, padding: "6px 12px" }}
                    disabled={gpuSwitchingBusy}
                    onClick={() => void handleSwitchQwenProfile("NORMAL")}
                  >
                    {gpuSwitchingBusy ? "⏳…" : "NORMAL (L4)"}
                  </button>
                  <button
                    type="button"
                    className={`live-badge clickable ${dualCortex.qwenCortex.activeProfile === "DEEP" ? "ok" : ""}`}
                    style={{ minHeight: 44, padding: "6px 12px" }}
                    disabled={gpuSwitchingBusy}
                    onClick={() => void handleSwitchQwenProfile("DEEP")}
                  >
                    {gpuSwitchingBusy ? "⏳…" : "DEEP (A100)"}
                  </button>
                </div>
              </div>
              {activeDelegatedTask && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingTop: 4,
                    borderTop: "1px solid rgba(148, 163, 184, 0.16)",
                  }}
                >
                  <span>
                    ⚙ <strong>{activeDelegatedTask.state}</strong> ({activeDelegatedTask.progress.pct}%):{" "}
                    {activeDelegatedTask.progress.currentStep || activeDelegatedTask.plan?.goal || activeDelegatedTask.taskId}
                  </span>
                  <button
                    type="button"
                    className="live-badge clickable warn"
                    style={{ minHeight: 44, padding: "6px 12px" }}
                    onClick={() => {
                      if (cancelDelegatedTask(activeDelegatedTask.taskId)) {
                        toast("⏹ Anulowano zadanie delegowane Qwen");
                      }
                    }}
                  >
                    Anuluj
                  </button>
                </div>
              )}
              {(budgetEval.level !== "ok" || geminiRateLimits > 0 || geminiPaidSpent > 0) && (
                <div
                  className="muted"
                  style={{
                    fontSize: 11,
                    color: budgetEval.level === "hard_stop" ? "#fca5a5" : "#fde68a",
                  }}
                >
                  💳 {budgetEval.message || "Monitor budżetu aktywny"}
                  {geminiRateLimits > 0 ? ` · Gemini 429: ${geminiRateLimits}` : ""}
                  {geminiPaidSpent > 0 ? ` · Gemini Paid: $${geminiPaidSpent.toFixed(3)}` : ""}
                </div>
              )}
            </div>
          );
        })()}

        {/* Karta twardego potwierdzenia dla niebezpiecznych akcji */}
        {confirmation && (
          <div className="live-confirm-card" role="alertdialog" aria-label="Potwierdzenie akcji bezpieczeństwa">
            <div className="live-confirm-title">
              🛡 Wymagane potwierdzenie ({confirmation.risk.toUpperCase()})
              <span style={{ marginLeft: 8, fontSize: 11, opacity: 0.85, fontWeight: 400 }}>
                {sessionAutonomyFull ? "· Autonomia: Pełna" : "· Tryb bezpieczny"}
              </span>
            </div>
            <p className="live-confirm-body">{confirmation.summary}</p>
            <p className="muted" style={{ margin: "2px 0 6px", fontSize: 11.5 }}>
              Powiedz „tak, potwierdzam” / „pozwalam” albo „nie, anuluj”.
            </p>
            <div className="live-confirm-actions">
              <button
                type="button"
                className="btn live-btn-danger"
                onClick={() => liveClientRef.current?.confirmTool(confirmation.confirmationId, true)}
              >
                ✅ Potwierdź wykonanie
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => liveClientRef.current?.confirmTool(confirmation.confirmationId, false)}
              >
                ❌ Odrzuć / Anuluj
              </button>
            </div>
          </div>
        )}

        {oracleFork && (
          <div
            data-testid="live-oracle-fork-banner"
            style={{
              margin: "6px 0",
              padding: "8px 10px",
              borderRadius: 10,
              background: "rgba(13, 28, 48, 0.92)",
              border: "1px solid rgba(45, 212, 191, 0.45)",
              fontSize: 11.5,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div style={{ flex: "1 1 220px" }}>
              <b style={{ color: "#5eead4" }}>⚡ Rozszczepiłem 4 przyszłości ({oracleFork.crowd.totalSimulated} prób)</b>
              <div className="muted" style={{ fontSize: 10.5 }}>{oracleFork.winningSummary}</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="live-mini-link"
                onClick={() => {
                  void collapseRealityFork(oracleFork, "qr_phone").then((col) => {
                    toast(col.url ? `QR gotowy: ${col.url}` : col.message);
                  });
                }}
              >
                QR Telefon
              </button>
              <button
                type="button"
                className="live-mini-link"
                onClick={() => {
                  void collapseRealityFork(oracleFork, "save_memory").then((col) => toast(col.message));
                }}
              >
                Zapisz
              </button>
              <button type="button" className="live-mini-link" onClick={() => setOracleFork(null)}>
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Transkrypcja na żywo + szybkie kopiowanie / zapis do czatu */}
        {(engine === "jarvis-live" || engine === "loop" || engine === "gemini") && transcript.length > 0 ? (
          <div className="live-transcript-wrap">
            <div className="live-transcript-head">
              <button
                type="button"
                className="live-mini-link"
                onClick={() => setShowTranscript((v) => !v)}
              >
                {showTranscript ? "▾ Ukryj zapis" : `▸ Pokaż zapis (${transcript.length})`}
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                {lastAssistantItem && (
                  <button
                    type="button"
                    className="live-mini-link"
                    onClick={() => {
                      void navigator.clipboard?.writeText(lastAssistantItem.text).then(() => toast("📋 Skopiowano ostatnią odpowiedź."));
                    }}
                  >
                    📋 Kopiuj
                  </button>
                )}
                {onSyncTranscript && unsyncedTurnsCount > 0 && (
                  <button
                    type="button"
                    className="live-mini-link ok"
                    onClick={() => { syncNewTurnsToChat(false); }}
                  >
                    💾 Do czatu ({unsyncedTurnsCount})
                  </button>
                )}
              </div>
            </div>
            {showTranscript && (
              <div className="live-transcript" ref={transcriptBoxRef} aria-live="polite">
                {transcript.slice(-10).map((item) => (
                  <div key={item.id} className={`live-msg ${item.role}`}>
                    <span className="live-msg-who">
                      {item.role === "user" ? "Ty" : `JARVIS${item.model ? ` (${item.model})` : ""}`}:
                    </span>{" "}
                    <span>{item.text}</span>
                    {item.interrupted && <em className="live-interrupted-tag"> [przerwano]</em>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Iskry rozmowy na starcie — 1 klik, żeby ruszyć żywą dyskusję */
          <div className="live-sparks" aria-label="Tematy na start rozmowy">
            {sparks.map((sp) => (
              <button
                key={sp.label}
                type="button"
                className="live-spark-chip"
                onClick={() => handleQuickSend(sp.prompt)}
              >
                {sp.label}
              </button>
            ))}
          </div>
        )}

        {/* Kontekstowe propozycje dalszego ciągu po odpowiedzi JARVIS-a */}
        {followUps.length > 0 && (
          <div className="live-sparks live-followups" aria-label="Szybkie dopytania">
            {followUps.map((fu) => (
              <button
                key={fu.label}
                type="button"
                className="live-spark-chip followup"
                onClick={() => handleQuickSend(fu.prompt)}
              >
                {fu.label}
              </button>
            ))}
          </div>
        )}

        {/* Wysuwane hybrydowe pole tekstowe (nie zajmuje ekranu, gdy rozmawiasz tylko głosem) */}
        {showKeyboard && (engine === "jarvis-live" || engine === "loop" || engine === "gemini") && (
          <form className="live-hybrid-form" onSubmit={handleHybridSend}>
            <input
              type="text"
              autoFocus
              value={hybridInput}
              onChange={(e) => setHybridInput(e.target.value)}
              placeholder="Wpisz lub doklej coś równolegle z mikrofonem (np. kod, link, pytanie)…"
              aria-label="Polecenie tekstowe w trybie Live"
            />
            <button type="submit" className="btn primary" style={{ width: "auto" }}>
              Wyślij
            </button>
          </form>
        )}

        {/* Szuflada pamięci długoterminowej (dla JARVIS Live WS) */}
        {engine === "jarvis-live" && showMemory && (
          <div className="live-memory-panel" aria-label="Pamięć długoterminowa JARVIS Live">
            <div className="live-memory-head">
              <strong>Pamięć długoterminowa (SQLite)</strong>
              <input
                type="search"
                value={memoryQuery}
                onChange={(e) => {
                  setMemoryQuery(e.target.value);
                  void refreshMemories(e.target.value);
                }}
                placeholder="Szukaj we wspomnieniach…"
              />
            </div>
            {memories.length === 0 ? (
              <p className="muted" style={{ fontSize: 12, margin: "8px 0" }}>
                Brak zapisanych wspomnień. Powiedz „Zapamiętaj, że…” aby dodać ustalenie.
              </p>
            ) : (
              <ul className="live-memory-list">
                {memories.map((mem) => (
                  <li key={mem.id} className="live-memory-item">
                    <span className="live-mem-cat">{mem.category}</span>
                    {editingMemId === mem.id ? (
                      <div className="live-mem-edit">
                        <input
                          type="text"
                          value={editingMemText}
                          onChange={(e) => setEditingMemText(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn"
                          onClick={async () => {
                            await liveClientRef.current?.updateMemory(mem.id, editingMemText);
                            setEditingMemId(null);
                            void refreshMemories();
                          }}
                        >
                          Zapisz
                        </button>
                      </div>
                    ) : (
                      <span className="live-mem-text">{mem.content}</span>
                    )}
                    <div className="live-mem-btns">
                      <button
                        type="button"
                        title="Edytuj"
                        onClick={() => {
                          setEditingMemId(mem.id);
                          setEditingMemText(mem.content);
                        }}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        title="Usuń"
                        onClick={async () => {
                          await liveClientRef.current?.deleteMemory(mem.id);
                          void refreshMemories();
                        }}
                      >
                        🗑
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Ergonomiczny dolny Dock Live Studio 2.0 (jak ChatGPT Live, ale z uniwersalną kamerą, klawiaturą i zapisem do czatu!) */}
        <div className="live-dock" role="toolbar" aria-label="Sterowanie rozmową na żywo">
          <button
            type="button"
            className={`live-dock-icon ${camOn ? "active" : ""}`}
            onClick={() => void toggleCamera()}
            disabled={failed}
            aria-pressed={camOn}
            title={camOn ? "Wyłącz kamerę wizyjną" : "Włącz kamerę wizyjną (Colab Vision / Gemini)"}
          >
            📷
          </button>

          <button
            type="button"
            className={`live-dock-icon ${showKeyboard ? "active" : ""}`}
            onClick={() => setShowKeyboard((v) => !v)}
            aria-pressed={showKeyboard}
            title="Klawiatura hybrydowa (pisz równolegle z rozmową)"
          >
            💬
          </button>

          <button
            type="button"
            className={`btn live-big-talk live-dock-main ${
              state === "speaking" || state === "thinking" ? "interrupt" : muted ? "muted" : "active"
            }`}
            onClick={handlePrimaryVoiceButton}
          >
            {state === "speaking" || state === "thinking"
              ? "✋ Przerwij"
              : failed
                ? "↻ Połącz ponownie"
                : muted
                  ? "🎙 Wznów"
                  : "🎙 Słucham"}
          </button>

          <button
            type="button"
            className={`live-dock-icon ${muted ? "danger" : ""}`}
            onClick={toggleMute}
            aria-pressed={muted}
            title={muted ? "Odcisz mikrofon" : "Wycisz mikrofon (Mute)"}
          >
            {muted ? "🔇" : "🎙"}
          </button>

          <button
            type="button"
            className="live-dock-icon close"
            onClick={close}
            title="Zakończ rozmowę i zapisz transkrypcję w czacie"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
